import { queryOptions } from "@tanstack/react-query";
import { api, keptQuery } from "@/lib/api";

// The Worker's src/web/settings-api.ts. Times are in milliseconds.

const PATH = "/settings";
export const SETTINGS = "settings";

export interface Connection {
  id: string;
  service: string;
  name: string;
  /** Which account it is at the service, or "" where the service does not say. */
  account: string;
  /** The user signed in at the service; otherwise typed in a key. */
  signIn: boolean;
  createdAt: number;
  usedAt: number | null;
  /** The service no longer accepts it. */
  broken: boolean;
  /** Another connection of the user is for the same service, from before one per service. */
  extra: boolean;
}

export interface Available {
  service: string;
  name: string;
  provider: string;
  signIn: boolean;
  fields: { name: string; label: string; secret: boolean }[];
}

export interface Feature {
  name: string;
  displayName: string;
  about: string;
  enabled: boolean;
}

export interface Connections {
  connections: Connection[];
  builtin: { service: string; name: string }[];
  available: Available[];
  features: Feature[];
}

export interface AllowedApp {
  id: string;
  name: string;
  host: string;
  createdAt: number;
}

export interface LocalService {
  id: string;
  name: string;
  strict: boolean;
  createdAt: number;
  connected: boolean;
  connectedAt: number | null;
  disconnectedAt: number | null;
  version: string | null;
  callback: string[];
}

export interface LocalServices {
  pairing: boolean;
  callable: { service: string; name: string }[] | null;
  services: LocalService[];
}

export interface Plugin {
  name: string;
  version: string;
  description: string;
  dependencies: string[];
  uploaded: boolean;
}

export interface Agent {
  url: string;
  host: string;
  name: string;
  command: string;
  marketplace: string[];
  plugins: Plugin[];
  skills: { uploaded: boolean; builtin: boolean | null };
}

const query = <T>(name: string) => queryOptions({ queryKey: [SETTINGS, name], ...keptQuery(`${SETTINGS}:${name}`, () => api<T>(`${PATH}/${name}`)) });

export const connectionsQuery = query<Connections>("connections");
export const appsQuery = query<{ apps: AllowedApp[] }>("grants");
export const localServicesQuery = query<LocalServices>("local-services");
export const agentQuery = query<Agent>("agent");

const post = <T = unknown>(path: string, body: unknown = {}) => api<T>(`${PATH}/${path}`, body);

export const addConnection = (service: string, values: Record<string, string>) => post("connections", { service, values });
export const deleteConnection = (id: string) => post(`connections/${id}/delete`);
export const disableFeature = (name: string) => post(`consents/${name}/disable`);
export const revokeApp = (id: string) => post(`grants/${id}/revoke`);
export const saveCallback = (id: string, callback: string[]) => post(`local-services/${id}`, { callback });
export const deleteLocalService = (id: string) => post(`local-services/${id}/delete`);
export const saveBuiltinSkills = (builtinSkills: boolean) => post("agent", { builtinSkills });

/** Leaves the app for the service's sign-in, which comes back to 接続・連携. `credential`: reconnects that one. */
export async function signInTo(service: string, credential?: string): Promise<void> {
  const { location: to } = await post<{ location: string }>("connections/start", { service, credential });
  location.assign(to);
}
