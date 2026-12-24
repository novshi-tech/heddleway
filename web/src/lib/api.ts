import { queryOptions } from "@tanstack/react-query";

// The Worker's API for these pages (docs/adr/0017). The session cookie goes along by itself.

export interface Me {
  user: { id: string; name: string };
  organization: string;
  admin: boolean;
  /** Whether the deployment accepts tunnel connections (docs/adr/0003), so that it has local services. */
  tunnel: boolean;
  /** The deployment's features. `enabled`: the user turned it on. `home`: it is where the user starts. */
  features: { name: string; displayName: string; enabled: boolean; home: boolean }[];
}

/** The session is gone: only signing in again helps, so nothing retries it. */
export class SignedOut extends Error {}

export async function api<T>(path: string): Promise<T> {
  const response = await fetch(`/ui/api${path}`, { headers: { accept: "application/json" } });
  if (response.status === 401) throw new SignedOut("signed out");
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json() as Promise<T>;
}

export const meQuery = queryOptions({ queryKey: ["me"], queryFn: () => api<Me>("/me"), staleTime: 5 * 60_000 });
