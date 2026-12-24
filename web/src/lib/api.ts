import { queryOptions } from "@tanstack/react-query";
import { currentUser, keep, kept } from "./kept";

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

/**
 * The Worker understood the request and said no (gone, not allowed now): sending it again changes nothing.
 * `reason`: what to tell the user, when the Worker says it in words.
 */
export class Refused extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly reason?: string,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, body?: unknown): Promise<T> {
  const user = currentUser();
  const headers: Record<string, string> = { accept: "application/json" };
  if (user) headers["x-user"] = encodeURIComponent(user);
  if (body !== undefined) headers["content-type"] = "application/json";
  const text = JSON.stringify(body);
  // keepalive: a write goes out even while the page is closing. Browsers refuse it for a body over 64 KB (an uploaded file).
  const response = await fetch(`/ui/api${path}`, body === undefined ? { headers } : { method: "POST", headers, body: text, keepalive: text.length < 16_000 });
  if (response.status === 401) throw new SignedOut("signed out");
  const refusal = response.status >= 400 && response.status < 500 ? ((await response.json().catch(() => null)) as { error?: string; message?: string } | null) : null;
  if (response.status === 409 && refusal?.error === "user_changed") {
    // Someone else signed in from another tab: this page is not theirs.
    location.reload();
    throw new SignedOut("another user signed in");
  }
  if (response.status >= 400 && response.status < 500) throw new Refused(`${path}: ${response.status}`, response.status, refusal?.message);
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response.json() as Promise<T>;
}

/** Shows what this device kept from the last time at once, and replaces it when the answer arrives (docs/adr/0017, decision 7). */
export function keptQuery<T>(name: string, read: () => Promise<T>) {
  return {
    queryFn: async () => {
      const data = await read();
      keep(name, data);
      return data;
    },
    initialData: () => kept<T>(name),
    initialDataUpdatedAt: 0,
  };
}

export const meQuery = queryOptions({ queryKey: ["me"], ...keptQuery("me", () => api<Me>("/me")), staleTime: 5 * 60_000 });
