// What the app keeps on this device between visits, per user. Signing out clears it (Clear-Site-Data
// on /logout), and starting as another user drops what the previous one left.

// Change it when the kept data's shape changes, so that an old copy is not read as the new one.
const PREFIX = "kept-1:";

/** The user the Worker served this page for, or null under `npm run dev`, where nothing is kept. */
export function currentUser(): string | null {
  return document.querySelector<HTMLMetaElement>('meta[name="user"]')?.content || null;
}

const keyOf = (user: string, name: string) => `${PREFIX}${encodeURIComponent(user)}:${name}`;

export function kept<T>(name: string): T | undefined {
  const user = currentUser();
  if (!user) return undefined;
  try {
    const text = localStorage.getItem(keyOf(user, name));
    return text === null ? undefined : (JSON.parse(text) as T);
  } catch {
    return undefined;
  }
}

export function keep(name: string, data: unknown): void {
  const user = currentUser();
  if (!user) return;
  try {
    localStorage.setItem(keyOf(user, name), JSON.stringify(data));
  } catch {
    // Full or blocked storage: the next visit starts from the server.
  }
}

export function dropOthers(): void {
  const user = currentUser();
  const own = user === null ? null : keyOf(user, "");
  try {
    for (const key of Object.keys(localStorage)) if (key.startsWith("kept-") && (own === null || !key.startsWith(own))) localStorage.removeItem(key);
  } catch {
    // Blocked storage holds nothing to drop.
  }
}
