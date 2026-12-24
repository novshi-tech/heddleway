import { builtinNames, MAX_PLUGIN_BYTES, readManifest } from "../plugins";
import { registryFor } from "../registry";
import { audit, type Problem } from "./admin";
import type { Session } from "./session";

// The plugins admins add for everyone, for the admin API (admin-api.ts).

/** Checks and stores a plugin's zip; the same name again replaces it. */
export async function storePlugin(env: Env, user: Session, zip: ArrayBuffer): Promise<Problem | { name: string }> {
  if (zip.byteLength === 0) return { problem: "zip ファイルを選択してください。", status: 400 };
  if (zip.byteLength > MAX_PLUGIN_BYTES) return { problem: "zip ファイルのサイズが上限(2 MB)を超えています。", status: 400 };
  const manifest = await readManifest(new Uint8Array(zip));
  if (typeof manifest === "string") return { problem: manifest, status: 400 };
  if (builtinNames().has(manifest.name)) return { problem: `「${manifest.name}」は組み込みのプラグインと同じ名前です。`, status: 400 };
  await registryFor(env).putPlugin({ ...manifest, size: zip.byteLength, updatedBy: user.sub }, zip);
  audit(user, "upload_plugin", manifest.name, [manifest.version]);
  return { name: manifest.name };
}

/** false when there is no such plugin. */
export async function removePlugin(env: Env, user: Session, name: string): Promise<boolean> {
  if (!(await registryFor(env).removePlugin(name))) return false;
  audit(user, "delete_plugin", name);
  return true;
}
