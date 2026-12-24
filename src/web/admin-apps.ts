import {
  AppDefinitionError,
  checkExamples,
  getApp,
  parseAppDefinition,
  type AppDefinition,
  type AppPort,
  type ExampleResult,
} from "../apps";
import { publicUrl } from "../config";
import { registryFor } from "../registry";
import { signToken, verifyToken } from "../tokens";
import { audit, type Problem } from "./admin";
import type { Session } from "./session";

// Apps (docs/adr/0008, decision 1): the admin enters the URL of an app's client metadata
// document, reads what the gateway found there, and approves it. What is stored is the
// definition the admin was shown, carried in a signed token, not a second fetch.
// Registering is a person's action on the admin screen only; no tool registers an app.

const MAX_DOCUMENT_BYTES = 64 * 1024;
const FETCH_TIMEOUT_MS = 10_000;
const APPROVAL_TTL_SECONDS = 15 * 60;

async function fetchDocument(clientId: string): Promise<unknown> {
  let url: URL;
  try {
    url = new URL(clientId);
  } catch {
    throw new AppDefinitionError("URL として読めません");
  }
  if (url.protocol !== "https:" || url.hash || url.username || url.password) throw new AppDefinitionError("https の URL(# や認証情報を含まないもの)を入れてください");
  let response: Response;
  try {
    // Workers support no redirect: "error"; a redirect is refused below, so the URL read is the client ID.
    response = await fetch(url, { headers: { accept: "application/json" }, redirect: "manual", signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
  } catch {
    throw new AppDefinitionError("文書を取得できませんでした");
  }
  if (response.status >= 300 && response.status < 400) throw new AppDefinitionError("文書の URL がリダイレクトしました。クライアント ID そのものの URL を入れてください");
  if (!response.ok) throw new AppDefinitionError(`文書を取得できませんでした(HTTP ${response.status})`);
  const bytes = await response.arrayBuffer();
  if (bytes.byteLength > MAX_DOCUMENT_BYTES) throw new AppDefinitionError("文書が大きすぎます(64 KB まで)");
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new AppDefinitionError("文書が JSON として読めません");
  }
}

const portKey = (p: AppPort) => `${p.service} ${p.method} ${p.path}`;

export interface AppPreview {
  definition: AppDefinition;
  existing: AppDefinition | null;
  /** Another app holds the name. */
  conflict: boolean;
  examples: ExampleResult[];
  /** What the document says now, signed: approving stores this and not a second fetch. null when it cannot be approved. */
  approval: string | null;
}

/** Reads the app's document and compares it with the registration there is. */
export async function readApp(env: Env, user: Session, clientId: string): Promise<AppPreview | Problem> {
  let definition: AppDefinition;
  try {
    definition = parseAppDefinition(await fetchDocument(clientId), clientId);
  } catch (e) {
    if (e instanceof AppDefinitionError) return { problem: e.message, status: 400 };
    throw e;
  }
  const existing = (await getApp(env, definition.name))?.definition ?? null;
  const conflict = existing !== null && existing.clientId !== clientId;
  const examples = checkExamples(definition);
  const blocked = conflict || examples.some((r) => r.expected !== r.actual);
  const approval = blocked ? null : (await signToken(env.SIGNING_KEY, publicUrl(env), "appdef", user.sub, { definition }, APPROVAL_TTL_SECONDS)).token;
  return { definition, existing, conflict, examples, approval };
}

/** Registers the definition the admin saw. */
export async function approveApp(env: Env, user: Session, approval: string): Promise<Problem | { definition: AppDefinition }> {
  const claims = await verifyToken<{ definition?: AppDefinition }>(env.SIGNING_KEY, publicUrl(env), "appdef", approval);
  if (!claims?.definition || claims.sub !== user.sub) return { problem: "承認の有効期限が切れました。再度読み込んでください。", status: 400 };
  const { definition } = claims;
  const existing = await getApp(env, definition.name);
  if (existing && existing.definition.clientId !== definition.clientId) return { problem: `「${definition.name}」は、別のクライアント ID で登録済みです。`, status: 409 };
  await registryFor(env).putApp({ definition, approvedAt: Date.now(), approvedBy: user.sub });
  audit(user, existing ? "update_app" : "register_app", definition.name, definition.ports.map(portKey));
  return { definition };
}

/** false when there is no such app. */
export async function removeApp(env: Env, user: Session, name: string): Promise<boolean> {
  if (!(await registryFor(env).removeApp(name))) return false;
  audit(user, "delete_app", name);
  return true;
}
