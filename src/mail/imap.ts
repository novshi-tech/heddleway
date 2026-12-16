// A small IMAP4rev1 client (RFC 3501) for the mail adapter (docs/adr/0016): one connection per
// request, the commands the adapter needs, and a parser for the responses they bring back.
// Strings are binary strings (src/mail/conn.ts).
import { fromBinary, MailConnectionError, toBinary, type Conn, type Dial, type TlsMode } from "./conn";

export type Token = string | null | Token[];
// A parsed untagged or tagged response: the tokens after "*" (or the tag).
export interface Response {
  tag: string;
  tokens: Token[];
}

export class ImapError extends Error {
  constructor(
    message: string,
    readonly kind: "auth" | "no" | "bad" = "no",
  ) {
    super(message);
  }
}

// Reads one response: a line, and the literals it announces with {n} at its end.
export async function readResponse(conn: Conn): Promise<Response> {
  const parts: (string | { literal: string })[] = [];
  for (;;) {
    const line = await conn.readLine();
    const m = line.match(/\{(\d+)\+?\}$/);
    if (!m) {
      parts.push(line);
      break;
    }
    parts.push(line.slice(0, -m[0].length));
    parts.push({ literal: await conn.readBytes(Number(m[1])) });
  }
  const tokens = tokenize(parts);
  const tag = typeof tokens[0] === "string" ? tokens[0] : "";
  return { tag, tokens: tokens.slice(1) };
}

// Splits a response into atoms, quoted strings, literals, NIL (null) and parenthesized lists.
// A response code ("[UIDVALIDITY 3]") is one token.
export function tokenize(parts: (string | { literal: string })[]): Token[] {
  const root: Token[] = [];
  const stack: Token[][] = [root];
  const push = (t: Token) => stack[stack.length - 1].push(t);
  for (const part of parts) {
    if (typeof part !== "string") {
      push(part.literal);
      continue;
    }
    let i = 0;
    while (i < part.length) {
      const c = part[i];
      if (c === " ") {
        i++;
      } else if (c === "(") {
        const list: Token[] = [];
        push(list);
        stack.push(list);
        i++;
      } else if (c === ")") {
        if (stack.length > 1) stack.pop();
        i++;
      } else if (c === '"') {
        let s = "";
        i++;
        while (i < part.length && part[i] !== '"') {
          if (part[i] === "\\" && i + 1 < part.length) i++;
          s += part[i++];
        }
        i++;
        push(s);
      } else if (c === "[") {
        // A response code: kept whole, e.g. "[UIDVALIDITY 3857529045]".
        const end = part.indexOf("]", i);
        push(part.slice(i, end === -1 ? part.length : end + 1));
        i = end === -1 ? part.length : end + 1;
      } else {
        // An atom. A bracketed section ("BODY[HEADER.FIELDS (FROM)]") stays inside it, spaces and all.
        let s = "";
        while (i < part.length) {
          const d = part[i];
          if (d === "[") {
            const close = part.indexOf("]", i);
            const stop = close === -1 ? part.length : close + 1;
            s += part.slice(i, stop);
            i = stop;
            continue;
          }
          if (d === " " || d === "(" || d === ")") break;
          s += d;
          i++;
        }
        push(s === "NIL" ? null : s);
      }
    }
  }
  return root;
}

// Quotes a string for a command; strings that cannot be quoted go as literals.
export type Arg = string | { literal: Uint8Array } | { raw: string };

export function quote(value: string): Arg {
  if (/[\r\n]/.test(value) || /[^\x20-\x7e]/.test(value)) return { literal: new TextEncoder().encode(value) };
  return { raw: `"${value.replace(/[\\"]/g, (c) => `\\${c}`)}"` };
}

export class Imap {
  private counter = 0;
  capabilities = new Set<string>();

  constructor(private conn: Conn) {}

  static async open(dial: Dial, host: string, port: number, tls: TlsMode): Promise<Imap> {
    const imap = new Imap(await dial(host, port, tls === "starttls" ? "starttls" : tls));
    const greeting = await readResponse(imap.conn);
    if (greeting.tag !== "*" || (greeting.tokens[0] !== "OK" && greeting.tokens[0] !== "PREAUTH")) {
      throw new MailConnectionError("the mail server did not greet");
    }
    if (tls === "starttls") {
      await imap.command(["STARTTLS"]);
      imap.conn = await imap.conn.startTls();
    }
    return imap;
  }

  // Sends a command and collects the untagged responses until its tagged one.
  async command(args: Arg[] | string[]): Promise<Response[]> {
    const tag = `A${++this.counter}`;
    const pieces: ({ raw: string } | { literal: Uint8Array })[] = [{ raw: tag }, ...args.map((a) => (typeof a === "string" ? { raw: a } : a))];
    let line = "";
    for (let i = 0; i < pieces.length; i++) {
      const piece = pieces[i];
      if ("raw" in piece) {
        line += (i ? " " : "") + piece.raw;
        continue;
      }
      // A synchronizing literal: announce it, wait for the go-ahead, then send the bytes.
      await this.conn.write(`${line}${i ? " " : ""}{${piece.literal.length}}\r\n`);
      for (;;) {
        const r = await readResponse(this.conn);
        if (r.tag === "+") break;
        if (r.tag === tag) throw failure(r);
      }
      await this.conn.write(piece.literal);
      line = "";
    }
    await this.conn.write(`${line}\r\n`);
    const untagged: Response[] = [];
    for (;;) {
      const r = await readResponse(this.conn);
      if (r.tag === tag) {
        if (r.tokens[0] !== "OK") throw failure(r);
        return untagged;
      }
      if (r.tag === "*") untagged.push(r);
    }
  }

  async login(user: string, password: string): Promise<void> {
    try {
      await this.command(["LOGIN", quote(user), quote(password)]);
    } catch (e) {
      if (e instanceof ImapError) throw new ImapError(e.message, "auth");
      throw e;
    }
    const caps = await this.command(["CAPABILITY"]);
    for (const r of caps) {
      if (r.tokens[0] === "CAPABILITY") for (const t of r.tokens.slice(1)) if (typeof t === "string") this.capabilities.add(t.toUpperCase());
    }
  }

  async logout(): Promise<void> {
    try {
      await this.command(["LOGOUT"]);
    } catch {
      // The connection closes anyway.
    }
    await this.conn.close();
  }

  async list(): Promise<{ name: string; flags: string[] }[]> {
    const out: { name: string; flags: string[] }[] = [];
    for (const r of await this.command(["LIST", '""', '"*"'])) {
      if (r.tokens[0] !== "LIST") continue;
      const flags = Array.isArray(r.tokens[1]) ? (r.tokens[1].filter((f) => typeof f === "string") as string[]) : [];
      const name = r.tokens[3];
      if (typeof name === "string") out.push({ name: decodeMailboxName(name), flags });
    }
    return out;
  }

  async status(mailbox: string): Promise<{ messages: number; unseen: number }> {
    const counts = { messages: 0, unseen: 0 };
    for (const r of await this.command(["STATUS", quote(encodeMailboxName(mailbox)), "(MESSAGES UNSEEN)"])) {
      if (r.tokens[0] !== "STATUS" || !Array.isArray(r.tokens[2])) continue;
      const items = r.tokens[2];
      for (let i = 0; i + 1 < items.length; i += 2) {
        if (items[i] === "MESSAGES") counts.messages = Number(items[i + 1]);
        if (items[i] === "UNSEEN") counts.unseen = Number(items[i + 1]);
      }
    }
    return counts;
  }

  // Opens a mailbox read-only (EXAMINE) or read-write (SELECT) and returns its UIDVALIDITY.
  async open(mailbox: string, write = false): Promise<number> {
    let validity = 0;
    for (const r of await this.command([write ? "SELECT" : "EXAMINE", quote(encodeMailboxName(mailbox))])) {
      for (const t of r.tokens) {
        const m = typeof t === "string" ? t.match(/^\[UIDVALIDITY (\d+)\]$/) : null;
        if (m) validity = Number(m[1]);
      }
    }
    return validity;
  }

  async search(criteria: Arg[]): Promise<number[]> {
    const utf8 = criteria.some((c) => typeof c !== "string" && "literal" in c);
    const uids: number[] = [];
    for (const r of await this.command(["UID", "SEARCH", ...(utf8 ? ["CHARSET", "UTF-8"] : []), ...(criteria.length ? criteria : ["ALL"])] as Arg[])) {
      if (r.tokens[0] === "SEARCH") for (const t of r.tokens.slice(1)) if (typeof t === "string" && /^\d+$/.test(t)) uids.push(Number(t));
    }
    return uids;
  }

  // Fetches items for a set of UIDs; returns each message's items as a map.
  async fetch(uids: number[], items: string): Promise<Map<number, Map<string, Token>>> {
    const out = new Map<number, Map<string, Token>>();
    if (!uids.length) return out;
    for (const r of await this.command(["UID", "FETCH", uids.join(","), items])) {
      if (r.tokens[1] !== "FETCH" || !Array.isArray(r.tokens[2])) continue;
      const list = r.tokens[2];
      const map = new Map<string, Token>();
      for (let i = 0; i + 1 < list.length; i += 2) {
        const key = list[i];
        // Sections come back as "BODY[...]"; the adapter asks for one section at a time.
        if (typeof key === "string") map.set(key.toUpperCase().startsWith("BODY[") ? "BODY" : key.toUpperCase(), list[i + 1]);
      }
      const uid = Number(map.get("UID"));
      if (uid) out.set(uid, map);
    }
    return out;
  }

  async store(uid: number, change: "+" | "-", flags: string[]): Promise<void> {
    await this.command(["UID", "STORE", String(uid), `${change}FLAGS.SILENT`, `(${flags.join(" ")})`]);
  }

  async move(uid: number, mailbox: string): Promise<void> {
    if (this.capabilities.has("MOVE")) {
      await this.command(["UID", "MOVE", String(uid), quote(encodeMailboxName(mailbox))]);
      return;
    }
    await this.command(["UID", "COPY", String(uid), quote(encodeMailboxName(mailbox))]);
    await this.store(uid, "+", ["\\Deleted"]);
    await this.command(this.capabilities.has("UIDPLUS") ? ["UID", "EXPUNGE", String(uid)] : ["EXPUNGE"]);
  }

  async append(mailbox: string, flags: string[], message: Uint8Array): Promise<void> {
    await this.command(["APPEND", quote(encodeMailboxName(mailbox)), `(${flags.join(" ")})`, { literal: message }]);
  }
}

function failure(r: Response): ImapError {
  const text = r.tokens
    .slice(1)
    .map((t) => (typeof t === "string" ? t : ""))
    .join(" ")
    .trim();
  if (r.tokens[0] === "NO" && /AUTHENTICATIONFAILED|AUTHORIZATIONFAILED/i.test(text)) return new ImapError(text, "auth");
  return new ImapError(text || String(r.tokens[0]), r.tokens[0] === "BAD" ? "bad" : "no");
}

// Mailbox names travel in modified UTF-7 (RFC 3501 5.1.3).
export function decodeMailboxName(name: string): string {
  return name.replace(/&([^-]*)-/g, (_, b64: string) => {
    if (!b64) return "&";
    const bytes = fromBinary(atob(b64.replace(/,/g, "/").padEnd(Math.ceil(b64.length / 4) * 4, "=")));
    let out = "";
    for (let i = 0; i + 1 < bytes.length; i += 2) out += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    return out;
  });
}

export function encodeMailboxName(name: string): string {
  return name.replace(/&|[^\x20-\x7e]+/g, (run) => {
    if (run === "&") return "&-";
    const bytes = new Uint8Array(run.length * 2);
    for (let i = 0; i < run.length; i++) {
      bytes[2 * i] = run.charCodeAt(i) >> 8;
      bytes[2 * i + 1] = run.charCodeAt(i) & 0xff;
    }
    return `&${btoa(toBinary(bytes)).replace(/=+$/, "").replace(/\//g, ",")}-`;
  });
}
