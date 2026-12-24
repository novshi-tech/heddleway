import { parseServices, type ServiceConfig } from "../config";
import { registryFor } from "../registry";
import { forgetRegistry, getDirectory, type Directory } from "../services";
import type { OAuthClient } from "../upstream-oauth";
import type { Session } from "./session";

// What admins do to the deployment's services, for the admin API (admin-api.ts, which checks who is asking).

export function audit(user: Session, action: string, service: string, fields: string[] = []): void {
  console.log(JSON.stringify({ type: "admin", admin: user.sub, action, service, fields }));
}

/** Why something an admin asked for was not done, for the admin. */
export interface Problem {
  problem: string;
  status: number;
}

// Checks a definition the same way SERVICES is checked, plus what only admins may not do.
function check(directory: Directory, name: string, config: ServiceConfig, creating: boolean): string | null {
  if (directory.sources[name] === "catalog") return `「${name}」は組み込みのサービスと同じ識別子です。別の識別子を指定してください。`;
  if (creating && Object.hasOwn(directory.registry.services, name)) return `「${name}」は登録済みです。`;
  try {
    parseServices({ [name]: config });
  } catch (error) {
    return `定義を保存できませんでした: ${(error as Error).message}`;
  }
  return null;
}

/** Stores what an admin entered: a new service, or a new definition of one they registered before. */
export async function storeService(env: Env, user: Session, name: string, creating: boolean, config: ServiceConfig, entered: OAuthClient): Promise<Problem | null> {
  forgetRegistry();
  const directory = await getDirectory(env);
  const previous = Object.hasOwn(directory.registry.services, name) ? directory.registry.services[name] : null;
  if (!creating && !previous) return { problem: "サービスが見つかりません。", status: 404 };
  const problem = check(directory, name, config, creating);
  if (problem) return { problem, status: 400 };

  // undefined keeps the stored client; null drops it when the service is no longer OAuth.
  let client: OAuthClient | null | undefined = null;
  if (config.auth.type === "oauth2" || config.auth.type === "client_credentials") {
    const stored = directory.registry.clients[name];
    if (!entered.id) return { problem: "クライアント ID を入力してください。", status: 400 };
    if (entered.secret) client = entered;
    else if (stored && stored.id === entered.id) client = undefined;
    else return { problem: "クライアントシークレットを入力してください。", status: 400 };
  }

  await registryFor(env).put(name, config, client, user.sub);
  forgetRegistry();
  const changed = previous
    ? Object.keys({ ...previous.config, ...config }).filter(
        (k) => JSON.stringify((previous.config as unknown as Record<string, unknown>)[k]) !== JSON.stringify((config as unknown as Record<string, unknown>)[k]),
      )
    : Object.keys(config);
  audit(user, creating ? "create" : "update", name, client ? [...changed, "client"] : changed);
  return null;
}

/** false when there is no such service. */
export async function removeRegistered(env: Env, user: Session, name: string): Promise<boolean> {
  if (!(await registryFor(env).remove(name))) return false;
  forgetRegistry();
  audit(user, "delete", name);
  return true;
}
