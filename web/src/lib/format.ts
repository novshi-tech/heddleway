const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
const time = new Intl.DateTimeFormat("ja-JP", { hour: "numeric", minute: "2-digit" });
const day = new Intl.DateTimeFormat("ja-JP", { month: "numeric", day: "numeric" });

/** A list's column: the time today, the date before that. */
export function shortWhen(iso: string | number, now = new Date()): string {
  const at = new Date(iso);
  return sameDay(at, now) ? time.format(at) : day.format(at);
}

export function fullWhen(iso: string | number, now = new Date()): string {
  const at = new Date(iso);
  return sameDay(at, now) ? `今日 ${time.format(at)}` : `${day.format(at)} ${time.format(at)}`;
}

/** A due date: `YYYY-MM-DD`, which names a day and not a moment, or a time. */
export function dueDay(at: string): string {
  const date = /^(\d{4})-(\d{2})-(\d{2})$/.exec(at);
  return date ? `${Number(date[2])}/${Number(date[3])}` : day.format(new Date(at));
}

/** A day that may be in another year. */
export function fullDay(iso: string | number, now = new Date()): string {
  const at = new Date(iso);
  return at.getFullYear() === now.getFullYear() ? day.format(at) : `${at.getFullYear()}/${day.format(at)}`;
}
