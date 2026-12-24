import { registryFor } from "../registry";
import { forgetRegistry, getDirectory, type Directory } from "../services";
import type { OAuthClient } from "../upstream-oauth";
import { audit, type Problem } from "./admin";
import type { Session } from "./session";

// The OAuth clients that built-in and SERVICES services share, for the admin API (admin-api.ts).

export type ClientState = "secret" | "admin" | "unset";

export function stateOf(directory: Directory, services: string[]): ClientState {
  return directory.clientSource(services[0]) ?? "unset";
}

async function lookup(env: Env, name: string): Promise<{ directory: Directory; services: string[] } | null> {
  const directory = await getDirectory(env);
  const clients = directory.sharedClients();
  return Object.hasOwn(clients, name) ? { directory, services: clients[name] } : null;
}

/** The client of built-in and SERVICES services named `name`. An empty secret keeps the stored one. */
export async function storeClient(env: Env, user: Session, name: string, entered: OAuthClient): Promise<Problem | null> {
  forgetRegistry();
  const found = await lookup(env, name);
  if (!found) return { problem: "OAuth クライアントが見つかりません。", status: 404 };
  const { directory, services } = found;
  if (stateOf(directory, services) === "secret") return { problem: "デプロイのシークレットを使用しているため、変更できません。", status: 409 };
  const stored = Object.hasOwn(directory.registry.sharedClients, name) ? directory.registry.sharedClients[name] : undefined;
  if (!entered.id) return { problem: "クライアント ID を入力してください。", status: 400 };
  if (!entered.secret && stored?.id !== entered.id) return { problem: "クライアントシークレットを入力してください。", status: 400 };
  await registryFor(env).putSharedClient(name, { id: entered.id, secret: entered.secret || stored!.secret });
  forgetRegistry();
  audit(user, stored ? "update-client" : "create-client", name, entered.secret ? ["id", "secret"] : ["id"]);
  return null;
}

/** false when there is no such client. */
export async function removeClient(env: Env, user: Session, name: string): Promise<boolean> {
  if (!(await lookup(env, name)) || !(await registryFor(env).putSharedClient(name, null))) return false;
  forgetRegistry();
  audit(user, "delete-client", name);
  return true;
}
