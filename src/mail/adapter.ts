// The mail adapter (docs/adr/0016): answers the gateway's forwarded request as if it were an
// upstream HTTP API, speaking IMAP and SMTP behind it. The gateway has already injected
// `Authorization: Basic` with the user's address and app password.
import type { MailConfig } from "../config";
import { fromBinary, MailConnectionError, toBinary, type Dial } from "./conn";
import { Imap, ImapError, quote, type Arg, type Token } from "./imap";
import {
  bodyText,
  buildMessage,
  decodeTransfer,
  decodeWords,
  header,
  isAttachment,
  parseAddresses,
  parseHeaders,
  parseParts,
  type Address,
  type OutgoingAttachment,
} from "./mime";
import { SmtpError, sendMail } from "./smtp";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const LIST_HEADERS = "FROM TO CC DATE SUBJECT MESSAGE-ID IN-REPLY-TO REFERENCES CONTENT-TYPE";
const ADDRESS = /^[^\s<>"(),;:\\[\]]+@[^\s<>"(),;:\\[\]]+$/;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const json = (body: unknown, status = 200) => Response.json(body, { status });

export function mailFetcher(config: MailConfig, dial: Dial): typeof fetch {
  return (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    try {
      return await handle(request, config, dial);
    } catch (e) {
      if (e instanceof HttpError) return json({ error: e.message }, e.status);
      if (e instanceof ImapError && e.kind === "auth") return json({ error: "the mail server refused the user name or app password" }, 401);
      if (e instanceof SmtpError && e.isAuth) return json({ error: "the mail server refused the user name or app password for sending" }, 401);
      if (e instanceof ImapError || e instanceof SmtpError) return json({ error: `the mail server refused the request: ${e.message}` }, 502);
      if (e instanceof MailConnectionError) return json({ error: e.message }, 502);
      throw e;
    }
  }) as typeof fetch;
}

function credentials(request: Request): { user: string; password: string } {
  const value = request.headers.get("authorization") ?? "";
  if (!value.startsWith("Basic ")) throw new HttpError(401, "missing credentials");
  const decoded = new TextDecoder().decode(fromBinary(atob(value.slice(6))));
  const colon = decoded.indexOf(":");
  return { user: decoded.slice(0, colon), password: decoded.slice(colon + 1) };
}

// Tries to sign in once, for the connections page (docs/adr/0016 4). Returns an error message or null.
export async function checkMailLogin(config: MailConfig, dial: Dial, user: string, password: string): Promise<string | null> {
  try {
    const imap = await Imap.open(dial, config.imap.host, config.imap.port, config.imap.tls ?? "implicit");
    try {
      await imap.login(user, password);
    } finally {
      await imap.logout();
    }
    return null;
  } catch (e) {
    if (e instanceof ImapError && e.kind === "auth") return "メールのサーバーが、メールアドレスかアプリ用パスワードを受け付けませんでした。";
    if (e instanceof Error) return `メールのサーバーにつながりませんでした: ${e.message}`;
    throw e;
  }
}

async function withImap<T>(config: MailConfig, dial: Dial, request: Request, run: (imap: Imap) => Promise<T>): Promise<T> {
  const { user, password } = credentials(request);
  const imap = await Imap.open(dial, config.imap.host, config.imap.port, config.imap.tls ?? "implicit");
  try {
    await imap.login(user, password);
    return await run(imap);
  } finally {
    await imap.logout();
  }
}

async function handle(request: Request, config: MailConfig, dial: Dial): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, "");
  const method = request.method;
  const q = url.searchParams;
  let m: RegExpMatchArray | null;

  if (path === "/mail/mailboxes" && method === "GET") {
    return json({ mailboxes: await withImap(config, dial, request, mailboxes) });
  }
  if (path === "/mail/messages" && method === "GET") {
    return json(await withImap(config, dial, request, (imap) => list(imap, q)));
  }
  if (path === "/mail/messages" && method === "POST") {
    const input = await readJson(request);
    return json(await send(request, config, dial, input), 201);
  }
  if (path === "/mail/drafts" && method === "POST") {
    const input = await readJson(request);
    return json(await draft(request, config, dial, input), 201);
  }
  if ((m = path.match(/^\/mail\/messages\/([^/]+)$/))) {
    const id = parseId(m[1]);
    if (method === "GET") return json(await withImap(config, dial, request, (imap) => message(imap, id)));
    if (method === "PATCH") {
      const input = await readJson(request);
      await withImap(config, dial, request, (imap) => setFlags(imap, id, input));
      return new Response(null, { status: 204 });
    }
  }
  if ((m = path.match(/^\/mail\/messages\/([^/]+)\/move$/)) && method === "POST") {
    const id = parseId(m[1]);
    const input = await readJson(request);
    const target = typeof input.mailbox === "string" ? input.mailbox : "";
    if (!target) throw new HttpError(400, "mailbox is required");
    await withImap(config, dial, request, async (imap) => {
      await openFor(imap, id, true);
      await imap.move(id.uid, target);
    });
    return new Response(null, { status: 204 });
  }
  if ((m = path.match(/^\/mail\/messages\/([^/]+)\/raw$/)) && method === "GET") {
    const id = parseId(m[1]);
    const raw = await withImap(config, dial, request, (imap) => fetchRaw(imap, id));
    return new Response(fromBinary(raw), { headers: { "content-type": "message/rfc822" } });
  }
  if ((m = path.match(/^\/mail\/messages\/([^/]+)\/attachments\/([0-9.]+)$/)) && method === "GET") {
    const id = parseId(m[1]);
    const partId = m[2];
    const raw = await withImap(config, dial, request, (imap) => fetchRaw(imap, id));
    const part = parseParts(raw).parts.find((p) => p.id === partId);
    if (!part) throw new HttpError(404, "no such attachment");
    const filename = part.filename ?? (part.type === "message/rfc822" ? "message.eml" : "attachment");
    return new Response(part.type === "message/rfc822" ? fromBinary(part.body) : decodeTransfer(part.body, part.encoding), {
      headers: {
        "content-type": part.type,
        "content-disposition": `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
      },
    });
  }
  throw new HttpError(404, `no such mail endpoint: ${method} ${path}`);
}

async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const value = await request.json();
    if (value && typeof value === "object" && !Array.isArray(value)) return value as Record<string, unknown>;
  } catch {
    // Falls through.
  }
  throw new HttpError(400, "the body must be a JSON object");
}

// --- Ids: mailbox, UIDVALIDITY and UID in one string ---

export interface MessageId {
  mailbox: string;
  validity: number;
  uid: number;
}

export function formatId(id: MessageId): string {
  return `${btoa(toBinary(new TextEncoder().encode(id.mailbox))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}.${id.validity}.${id.uid}`;
}

export function parseId(value: string): MessageId {
  const m = value.match(/^([A-Za-z0-9_-]*)\.(\d+)\.(\d+)$/);
  if (!m) throw new HttpError(400, `invalid message id: ${value}`);
  const b64 = m[1].replace(/-/g, "+").replace(/_/g, "/");
  const mailbox = new TextDecoder().decode(fromBinary(atob(b64.padEnd(Math.ceil(b64.length / 4) * 4, "="))));
  return { mailbox, validity: Number(m[2]), uid: Number(m[3]) };
}

async function openFor(imap: Imap, id: MessageId, write = false): Promise<void> {
  const validity = await imap.open(id.mailbox, write);
  if (validity !== id.validity) throw new HttpError(404, "the message is gone (the mailbox was renewed)");
}

async function fetchRaw(imap: Imap, id: MessageId): Promise<string> {
  await openFor(imap, id);
  const items = (await imap.fetch([id.uid], "(UID BODY.PEEK[])")).get(id.uid);
  const raw = items?.get("BODY");
  if (typeof raw !== "string") throw new HttpError(404, "no such message");
  return raw;
}

// --- Mailboxes ---

const ROLES: [string, string][] = [
  ["\\Sent", "sent"],
  ["\\Drafts", "drafts"],
  ["\\Trash", "trash"],
  ["\\Junk", "junk"],
  ["\\Archive", "archive"],
  ["\\All", "all"],
  ["\\Flagged", "flagged"],
];
const ROLE_NAMES: Record<string, RegExp> = {
  sent: /^(sent|sent messages|sent items|送信済み.*)$/i,
  drafts: /^(drafts|下書き)$/i,
  trash: /^(trash|deleted messages|deleted items|ゴミ箱|ごみ箱)$/i,
  junk: /^(junk|spam|迷惑メール)$/i,
  archive: /^(archive|アーカイブ)$/i,
};

export function roleOf(name: string, flags: string[]): string | null {
  if (name.toUpperCase() === "INBOX") return "inbox";
  for (const [flag, role] of ROLES) if (flags.some((f) => f.toLowerCase() === flag.toLowerCase())) return role;
  const leaf = name.split(/[/.]/).pop() ?? name;
  for (const [role, re] of Object.entries(ROLE_NAMES)) if (re.test(leaf)) return role;
  return null;
}

async function mailboxes(imap: Imap) {
  const out = [];
  for (const box of await imap.list()) {
    if (box.flags.some((f) => /^\\(Noselect|NonExistent)$/i.test(f))) continue;
    const counts = await imap.status(box.name);
    out.push({ name: box.name, role: roleOf(box.name, box.flags), ...counts });
  }
  return out;
}

async function findRole(imap: Imap, role: string): Promise<string | null> {
  const boxes = await imap.list();
  return boxes.find((b) => roleOf(b.name, b.flags) === role)?.name ?? null;
}

// --- Listing and reading ---

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function imapDate(value: string): string {
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) throw new HttpError(400, `invalid date: ${value}`);
  return `${d.getUTCDate()}-${MONTHS[d.getUTCMonth()]}-${d.getUTCFullYear()}`;
}

export function searchCriteria(q: URLSearchParams): Arg[] {
  const criteria: Arg[] = [];
  const text = (key: string, keyword: string) => {
    const v = q.get(key);
    if (v) criteria.push({ raw: keyword }, quote(v));
  };
  text("q", "TEXT");
  text("from", "FROM");
  text("to", "TO");
  text("subject", "SUBJECT");
  if (q.get("since")) criteria.push({ raw: "SINCE" }, { raw: imapDate(q.get("since")!) });
  if (q.get("before")) criteria.push({ raw: "BEFORE" }, { raw: imapDate(q.get("before")!) });
  if (q.get("unseen") === "true" || q.get("unseen") === "1") criteria.push({ raw: "UNSEEN" });
  return criteria;
}

async function resolveMailbox(imap: Imap, q: URLSearchParams): Promise<string> {
  const value = q.get("mailbox");
  if (!value) return "INBOX";
  if (/^(inbox|sent|drafts|trash|junk|archive|all|flagged)$/.test(value)) {
    if (value === "inbox") return "INBOX";
    const found = await findRole(imap, value);
    if (!found) throw new HttpError(404, `no mailbox for ${value}`);
    return found;
  }
  return value;
}

function flagsOf(token: Token | undefined): string[] {
  return Array.isArray(token) ? (token.filter((t) => typeof t === "string") as string[]) : [];
}

function addressList(value: string | null) {
  return parseAddresses(value).map((a) => ({ name: a.name, address: a.address }));
}

function summary(mailbox: string, validity: number, uid: number, items: Map<string, Token>) {
  const head = typeof items.get("BODY") === "string" ? (items.get("BODY") as string) : "";
  const headers = parseHeaders(head);
  const flags = flagsOf(items.get("FLAGS"));
  const contentType = (header(headers, "content-type") ?? "").toLowerCase();
  const internal = items.get("INTERNALDATE");
  const date = header(headers, "date") ?? (typeof internal === "string" ? internal : null);
  const parsedDate = date ? new Date(date) : null;
  return {
    id: formatId({ mailbox, validity, uid }),
    mailbox,
    uid,
    message_id: header(headers, "message-id"),
    date: parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : date,
    from: addressList(header(headers, "from"))[0] ?? null,
    to: addressList(header(headers, "to")),
    cc: addressList(header(headers, "cc")),
    subject: decodeWords(header(headers, "subject") ?? ""),
    seen: flags.some((f) => f.toLowerCase() === "\\seen"),
    flagged: flags.some((f) => f.toLowerCase() === "\\flagged"),
    has_attachments: contentType.startsWith("multipart/mixed") || contentType.startsWith("multipart/related"),
    size: Number(items.get("RFC822.SIZE") ?? 0),
    in_reply_to: header(headers, "in-reply-to"),
    references: (header(headers, "references") ?? "").split(/\s+/).filter(Boolean),
  };
}

async function list(imap: Imap, q: URLSearchParams) {
  const mailbox = await resolveMailbox(imap, q);
  const limit = Math.min(Math.max(Number(q.get("limit") ?? DEFAULT_LIMIT) || DEFAULT_LIMIT, 1), MAX_LIMIT);
  const cursor = q.get("cursor") ? Number(q.get("cursor")) : Infinity;
  const validity = await imap.open(mailbox);
  const uids = (await imap.search(searchCriteria(q))).filter((u) => u < cursor).sort((a, b) => b - a);
  const page = uids.slice(0, limit);
  const fetched = await imap.fetch(page, `(UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[HEADER.FIELDS (${LIST_HEADERS})])`);
  const messages = page.filter((uid) => fetched.has(uid)).map((uid) => summary(mailbox, validity, uid, fetched.get(uid)!));
  return { mailbox, messages, next: uids.length > limit ? String(page[page.length - 1]) : null };
}

async function message(imap: Imap, id: MessageId) {
  await openFor(imap, id);
  const items = (await imap.fetch([id.uid], "(UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[])")).get(id.uid);
  const raw = items?.get("BODY");
  if (!items || typeof raw !== "string") throw new HttpError(404, "no such message");
  const { headers, parts } = parseParts(raw);
  const headItems = new Map(items);
  headItems.set("BODY", raw.slice(0, raw.search(/\r?\n\r?\n/) === -1 ? raw.length : raw.search(/\r?\n\r?\n/)));
  return {
    ...summary(id.mailbox, id.validity, id.uid, headItems),
    reply_to: addressList(header(headers, "reply-to")),
    text: bodyText(parts),
    attachments: parts
      .filter(isAttachment)
      .map((p) => ({ part: p.id, filename: p.filename, content_type: p.type, size: p.type === "message/rfc822" ? p.body.length : decodeTransfer(p.body, p.encoding).length })),
  };
}

async function setFlags(imap: Imap, id: MessageId, input: Record<string, unknown>): Promise<void> {
  await openFor(imap, id, true);
  for (const [key, flag] of [
    ["seen", "\\Seen"],
    ["flagged", "\\Flagged"],
  ] as const) {
    if (typeof input[key] === "boolean") await imap.store(id.uid, input[key] ? "+" : "-", [flag]);
  }
}

// --- Writing ---

function addresses(value: unknown, field: string): Address[] {
  if (value === undefined || value === null) return [];
  const items = Array.isArray(value) ? value : [value];
  const out: Address[] = [];
  for (const item of items) {
    if (typeof item !== "string") throw new HttpError(400, `${field} must be addresses as strings`);
    for (const a of parseAddresses(item)) {
      if (!ADDRESS.test(a.address)) throw new HttpError(400, `invalid address in ${field}: ${a.address}`);
      out.push(a);
    }
  }
  return out;
}

function attachments(value: unknown): OutgoingAttachment[] {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value)) throw new HttpError(400, "attachments must be a list");
  return value.map((a, i) => {
    const item = a as Record<string, unknown>;
    if (typeof item.filename !== "string" || typeof item.content_base64 !== "string") {
      throw new HttpError(400, `attachments[${i}] needs filename and content_base64`);
    }
    let content: Uint8Array;
    try {
      content = fromBinary(atob(item.content_base64.replace(/\s+/g, "")));
    } catch {
      throw new HttpError(400, `attachments[${i}].content_base64 is not base64`);
    }
    const contentType = typeof item.content_type === "string" && /^[\w.+-]+\/[\w.+-]+$/.test(item.content_type) ? item.content_type : "application/octet-stream";
    return { filename: item.filename.replace(/[\r\n]/g, " "), contentType, content };
  });
}

interface Composed {
  bytes: Uint8Array;
  from: Address;
  recipients: string[];
  messageId: string;
}

async function compose(imap: Imap, user: string, input: Record<string, unknown>, requireTo: boolean): Promise<Composed> {
  let to = addresses(input.to, "to");
  const cc = addresses(input.cc, "cc");
  const bcc = addresses(input.bcc, "bcc");
  let subject = typeof input.subject === "string" ? input.subject.replace(/[\r\n]+/g, " ") : "";
  let inReplyTo: string | undefined;
  let references: string | undefined;
  if (typeof input.reply_to === "string") {
    const original = await fetchRaw(imap, parseId(input.reply_to));
    const headers = parseHeaders(original.slice(0, original.search(/\r?\n\r?\n/) === -1 ? original.length : original.search(/\r?\n\r?\n/)));
    const messageId = header(headers, "message-id");
    if (messageId) {
      inReplyTo = messageId;
      references = [...(header(headers, "references") ?? "").split(/\s+/).filter(Boolean), messageId].join(" ");
    }
    if (!to.length) to = parseAddresses(header(headers, "reply-to") ?? header(headers, "from"));
    if (!subject) {
      const original = decodeWords(header(headers, "subject") ?? "");
      subject = /^re:/i.test(original) ? original : `Re: ${original}`;
    }
  }
  if (requireTo && !to.length && !cc.length && !bcc.length) throw new HttpError(400, "to is required");
  if (typeof input.text !== "string") throw new HttpError(400, "text is required");
  const fromName = typeof input.from_name === "string" ? input.from_name.replace(/[\r\n]/g, " ") : null;
  const from: Address = { name: fromName, address: user };
  const domain = user.split("@")[1] ?? "heddleway.invalid";
  const messageId = `<${crypto.randomUUID()}@${domain}>`;
  const bytes = buildMessage({
    from,
    to,
    cc,
    subject,
    text: input.text,
    attachments: attachments(input.attachments),
    inReplyTo,
    references,
    messageId,
    date: new Date(),
  });
  return { bytes, from, recipients: [...to, ...cc, ...bcc].map((a) => a.address), messageId };
}

async function send(request: Request, config: MailConfig, dial: Dial, input: Record<string, unknown>) {
  const { user, password } = credentials(request);
  return withImap(config, dial, request, async (imap) => {
    const composed = await compose(imap, user, input, true);
    await sendMail(
      dial,
      { host: config.smtp.host, port: config.smtp.port, tls: config.smtp.tls ?? "implicit" },
      { user, password },
      { from: composed.from.address, to: composed.recipients },
      composed.bytes,
    );
    let saved: string | null = null;
    if (!config.saves_sent) {
      saved = await findRole(imap, "sent");
      if (saved) await imap.append(saved, ["\\Seen"], composed.bytes);
    }
    return { message_id: composed.messageId, recipients: composed.recipients, saved_to: config.saves_sent ? "sent" : saved };
  });
}

async function draft(request: Request, config: MailConfig, dial: Dial, input: Record<string, unknown>) {
  const { user } = credentials(request);
  return withImap(config, dial, request, async (imap) => {
    const composed = await compose(imap, user, input, false);
    const drafts = await findRole(imap, "drafts");
    if (!drafts) throw new HttpError(404, "no drafts mailbox");
    await imap.append(drafts, ["\\Draft", "\\Seen"], composed.bytes);
    return { message_id: composed.messageId, mailbox: drafts };
  });
}
