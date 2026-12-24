import { queryOptions } from "@tanstack/react-query";
import { api } from "@/lib/api";

// The Worker's src/web/admin-api.ts. Nothing of it is kept on the device.

export const ADMIN = "admin";

export interface HeaderField {
  name: string;
  label: string;
  prefix?: string;
}

/** What an admin can enter; the Worker's ServiceConfig has more. */
export type Auth =
  | { type: "headers"; headers: HeaderField[] }
  | { type: "basic"; username?: string; username_label?: string; password_label?: string }
  | { type: "oauth2"; authorization_url: string; token_url: string; scope?: string; authorize_params?: Record<string, string>; client_auth?: "basic" | "post" }
  | { type: "client_credentials"; token_url: string; scope?: string };

export interface Config {
  display_name?: string;
  provider?: string;
  base_url: string;
  auth: Auth;
}

export interface Service {
  service: string;
  name: string;
  provider: string;
  baseUrl: string;
  auth: Auth["type"] | "identity";
  source: "catalog" | "admin" | "config";
  /** false: the OAuth client is not set yet, so users do not see it. */
  ready: boolean;
  /** The shared client it uses (`Client.name`). */
  client: string | null;
  /** What an admin entered here, even while the deployment's settings win over it. */
  entered: { config: Config; clientId: string } | null;
}

export interface Client {
  name: string;
  services: string[];
  state: "secret" | "admin" | "unset";
  id: string;
}

export interface Services {
  callbackUrl: string;
  services: Service[];
  clients: Client[];
}

export interface Port {
  service: string;
  serviceName: string;
  method: string;
  path: string;
}

export interface AppDefinition {
  name: string;
  displayName: string;
  clientId: string;
  description: string;
  ports: Port[];
}

export interface AppPreview {
  definition: AppDefinition;
  existing: AppDefinition | null;
  /** Another app holds the name. */
  conflict: boolean;
  examples: { example: string; expected: boolean; actual: boolean }[];
  /** Approves the definition as shown; null when it cannot be approved. */
  approval: string | null;
}

export interface Plugin {
  name: string;
  version: string;
  description: string;
  dependencies: string[];
  uploaded: { at: number; size: number } | null;
}

export interface LocalServices {
  pairing: boolean;
  callback: boolean;
  services: { id: string; name: string; owner: string; createdAt: number; connected: boolean; connectedAt: number | null; disconnectedAt: number | null }[];
}

const query = <T>(name: string) => queryOptions({ queryKey: [ADMIN, name], queryFn: () => api<T>(`/admin/${name}`) });

export const servicesQuery = query<Services>("services");
export const appsQuery = query<{ apps: (AppDefinition & { approvedAt: number })[] }>("apps");
export const pluginsQuery = query<{ plugins: Plugin[] }>("plugins");
export const localServicesQuery = query<LocalServices>("local-services");

const post = <T = unknown>(path: string, body: unknown = {}) => api<T>(`/admin/${path}`, body);

export interface Entry {
  config: Config;
  clientId: string;
  /** "" keeps the stored one. */
  clientSecret: string;
}
/** `service`: the ID of a new one; the existing one is named by `path`. */
export const saveService = (entry: Entry, service: { add: string } | { path: string }) => ("add" in service ? post("services", { ...entry, service: service.add }) : post(`services/${service.path}`, entry));
export const deleteService = (service: string) => post(`services/${service}/delete`);
export const saveClient = (name: string, clientId: string, clientSecret: string) => post(`clients/${name}`, { clientId, clientSecret });
export const deleteClient = (name: string) => post(`clients/${name}/delete`);
export const readApp = (clientId: string) => post<AppPreview>("app-preview", { clientId });
export const approveApp = (approval: string) => post<{ name: string }>("apps", { approval });
export const deleteApp = (name: string) => post(`apps/${name}/delete`);
export const deletePlugin = (name: string) => post(`plugins/${name}/delete`);
export const deleteLocalService = (id: string) => post(`local-services/${id}/delete`);

export async function uploadPlugin(file: File) {
  const url = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
  return post<{ name: string }>("plugins", { zip: url.slice(url.indexOf(",") + 1) });
}
