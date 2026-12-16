// Reading and writing Internet messages (RFC 5322, MIME: RFC 2045-2047, RFC 2231) for the mail
// adapter (docs/adr/0016). Input messages are binary strings (src/mail/conn.ts).
import { fromBinary, toBinary } from "./conn";

export type Headers = Map<string, string[]>;

export interface Part {
  // IMAP-style part number: "1", "2", "1.2". A message that is not multipart has the single part "1".
  id: string;
  type: string;
  params: Record<string, string>;
  disposition: string | null;
  filename: string | null;
  encoding: string;
  body: string;
  headers: Headers;
}

export function splitMessage(raw: string): { head: string; body: string } {
  const m = raw.match(/\r?\n\r?\n/);
  if (!m || m.index === undefined) return { head: raw, body: "" };
  return { head: raw.slice(0, m.index), body: raw.slice(m.index + m[0].length) };
}

export function parseHeaders(head: string): Headers {
  const headers: Headers = new Map();
  const unfolded = head.replace(/\r?\n[ \t]+/g, " ");
  for (const line of unfolded.split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon <= 0) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    headers.set(name, [...(headers.get(name) ?? []), value]);
  }
  return headers;
}

export function header(headers: Headers, name: string): string | null {
  return headers.get(name)?.[0] ?? null;
}

// Text in the given charset. Unknown charsets and broken bytes fall back to UTF-8 with replacement.
export function decodeText(bytes: Uint8Array, charset: string | undefined): string {
  const label = (charset || "utf-8").trim().toLowerCase();
  try {
    return new TextDecoder(label === "x-sjis" ? "shift_jis" : label).decode(bytes);
  } catch {
    return new TextDecoder("utf-8").decode(bytes);
  }
}

// RFC 2047 encoded words; raw 8-bit header bytes are read as UTF-8.
export function decodeWords(value: string): string {
  const words = /=\?([^?]+)\?([BbQq])\?([^?]*)\?=/g;
  const decoded = value.replace(/(=\?[^?]+\?[BbQq]\?[^?]*\?=)\s+(?==\?)/g, "$1").replace(words, (_, charset: string, enc: string, text: string) => {
    const bytes =
      enc.toUpperCase() === "B"
        ? fromBinary(safeAtob(text))
        : fromBinary(text.replace(/_/g, " ").replace(/=([0-9A-Fa-f]{2})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16))));
    // Marks the decoded text so the 8-bit pass below leaves it alone.
    return `\u0001${decodeText(bytes, charset.split("*")[0])}\u0002`;
  });
  return decoded.replace(/[^\u0001\u0002]+|\u0001[^\u0002]*\u0002/g, (run) =>
    run.startsWith("\u0001") ? run.slice(1, -1) : /[\x80-\xff]/.test(run) ? decodeText(fromBinary(run), "utf-8") : run,
  );
}

function safeAtob(text: string): string {
  try {
    return atob(text.replace(/[^A-Za-z0-9+/=]/g, ""));
  } catch {
    return "";
  }
}

// "text/plain; charset=utf-8; name*=UTF-8''%E8%A6%8B.pdf" -> type and parameters (RFC 2231 included).
export function parseParams(value: string | null): { value: string; params: Record<string, string> } {
  if (!value) return { value: "", params: {} };
  const parts: string[] = [];
  let current = "";
  let quoted = false;
  for (const c of value) {
    if (c === '"') quoted = !quoted;
    if (c === ";" && !quoted) {
      parts.push(current);
      current = "";
    } else current += c;
  }
  parts.push(current);
  const params: Record<string, string> = {};
  const continued: Record<string, { index: number; text: string; encoded: boolean }[]> = {};
  for (const part of parts.slice(1)) {
    const eq = part.indexOf("=");
    if (eq === -1) continue;
    const key = part.slice(0, eq).trim().toLowerCase();
    let val = part.slice(eq + 1).trim();
    if (val.startsWith('"') && val.endsWith('"')) val = val.slice(1, -1).replace(/\\(.)/g, "$1");
    const m = key.match(/^([^*]+)\*(\d+)?(\*)?$/);
    if (m) {
      (continued[m[1]] ??= []).push({ index: Number(m[2] ?? 0), text: val, encoded: m[3] === "*" || (m[2] === undefined && key.endsWith("*")) });
    } else params[key] = val;
  }
  for (const [name, pieces] of Object.entries(continued)) {
    pieces.sort((a, b) => a.index - b.index);
    let charset = "utf-8";
    let bytes = "";
    pieces.forEach((p, i) => {
      let text = p.text;
      if (p.encoded) {
        if (i === 0) {
          const q = text.match(/^([^']*)'[^']*'(.*)$/);
          if (q) {
            charset = q[1] || "utf-8";
            text = q[2];
          }
        }
        bytes += text.replace(/%([0-9A-Fa-f]{2})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16)));
      } else bytes += text;
    });
    params[name] = decodeText(fromBinary(bytes), charset);
  }
  return { value: parts[0].trim().toLowerCase(), params };
}

export function decodeTransfer(body: string, encoding: string): Uint8Array {
  const enc = encoding.toLowerCase();
  if (enc === "base64") return fromBinary(safeAtob(body));
  if (enc === "quoted-printable") {
    return fromBinary(body.replace(/=\r?\n/g, "").replace(/=([0-9A-Fa-f]{2})/g, (_m, h: string) => String.fromCharCode(parseInt(h, 16))));
  }
  return fromBinary(body);
}

// The leaf parts of a message, numbered as IMAP numbers them.
export function parseParts(raw: string): { headers: Headers; parts: Part[] } {
  const { head, body } = splitMessage(raw);
  const headers = parseHeaders(head);
  const parts: Part[] = [];
  walk(headers, body, "", parts);
  return { headers, parts };
}

function walk(headers: Headers, body: string, prefix: string, out: Part[]): void {
  const ct = parseParams(header(headers, "content-type") ?? "text/plain; charset=us-ascii");
  const type = ct.value || "text/plain";
  if (type.startsWith("multipart/") && ct.params.boundary) {
    const children = splitMultipart(body, ct.params.boundary);
    children.forEach((child, i) => {
      const { head, body: childBody } = splitMessage(child);
      const id = prefix ? `${prefix}.${i + 1}` : String(i + 1);
      walk(parseHeaders(head), childBody, id, out);
    });
    return;
  }
  const disposition = parseParams(header(headers, "content-disposition"));
  const rawName = disposition.params.filename ?? ct.params.name ?? null;
  out.push({
    id: prefix || "1",
    type,
    params: ct.params,
    disposition: disposition.value || null,
    filename: rawName === null ? null : decodeWords(rawName),
    encoding: (header(headers, "content-transfer-encoding") ?? "7bit").toLowerCase(),
    body,
    headers,
  });
}

function splitMultipart(body: string, boundary: string): string[] {
  const delimiter = `--${boundary}`;
  const lines = body.split(/\r?\n/);
  const parts: string[] = [];
  let current: string[] | null = null;
  for (const line of lines) {
    if (line.startsWith(delimiter)) {
      if (current) parts.push(current.join("\r\n"));
      current = line.startsWith(`${delimiter}--`) ? null : [];
      if (!current) break;
      continue;
    }
    current?.push(line);
  }
  return parts;
}

export function isAttachment(part: Part): boolean {
  if (part.disposition === "attachment") return true;
  if (part.type === "message/rfc822") return true;
  if (part.filename) return true;
  return !part.type.startsWith("text/") && !part.type.startsWith("multipart/");
}

export function partText(part: Part): string {
  return decodeText(decodeTransfer(part.body, part.encoding), part.params.charset);
}

// The readable body: the first text/plain part, else the first text/html as text.
export function bodyText(parts: Part[]): string {
  const plain = parts.find((p) => p.type === "text/plain" && !isAttachment(p));
  if (plain) return partText(plain);
  const html = parts.find((p) => p.type === "text/html" && !isAttachment(p));
  return html ? htmlToText(partText(html)) : "";
}

export function htmlToText(html: string): string {
  return html
    .replace(/<(script|style|head)[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|li|h[1-6]|blockquote)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "・")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, n: string) => String.fromCodePoint(Number(n)))
    .replace(/&amp;/g, "&")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// "Name <a@example.com>, b@example.com" -> addresses with names. Commas inside quotes are kept.
export interface Address {
  name: string | null;
  address: string;
}

export function parseAddresses(value: string | null): Address[] {
  if (!value) return [];
  const decoded = decodeWords(value);
  const items: string[] = [];
  let current = "";
  let quoted = false;
  let angle = false;
  for (const c of decoded) {
    if (c === '"') quoted = !quoted;
    if (c === "<") angle = true;
    if (c === ">") angle = false;
    if (c === "," && !quoted && !angle) {
      items.push(current);
      current = "";
    } else current += c;
  }
  items.push(current);
  const out: Address[] = [];
  for (const item of items) {
    const m = item.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
    if (m) out.push({ name: m[1].replace(/^"|"$/g, "").trim() || null, address: m[2].trim() });
    else if (item.trim()) out.push({ name: null, address: item.trim() });
  }
  return out;
}

// --- Writing ---

function needsEncoding(text: string): boolean {
  return /[^\x20-\x7e]/.test(text);
}

// RFC 2047 B-encoding in UTF-8, cut on character boundaries so each word stays short.
export function encodeWords(text: string): string {
  if (!needsEncoding(text)) return text;
  const words: string[] = [];
  let chunk = "";
  for (const c of text) {
    if (new TextEncoder().encode(chunk + c).length > 45) {
      words.push(chunk);
      chunk = "";
    }
    chunk += c;
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${btoa(toBinary(new TextEncoder().encode(w)))}?=`).join("\r\n ");
}

export function formatAddress(a: Address): string {
  if (!a.name) return a.address;
  const name = needsEncoding(a.name) ? encodeWords(a.name) : /[(),.:;<>@[\]\\"]/.test(a.name) ? `"${a.name.replace(/["\\]/g, "\\$&")}"` : a.name;
  return `${name} <${a.address}>`;
}

function base64Lines(bytes: Uint8Array): string {
  return (btoa(toBinary(bytes)).match(/.{1,76}/g) ?? []).join("\r\n");
}

export interface OutgoingAttachment {
  filename: string;
  contentType: string;
  content: Uint8Array;
}

export interface Outgoing {
  from: Address;
  to: Address[];
  cc: Address[];
  subject: string;
  text: string;
  attachments: OutgoingAttachment[];
  inReplyTo?: string;
  references?: string;
  messageId: string;
  date: Date;
}

export function formatDate(date: Date): string {
  const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  const p = (n: number) => String(n).padStart(2, "0");
  return `${days[date.getUTCDay()]}, ${date.getUTCDate()} ${months[date.getUTCMonth()]} ${date.getUTCFullYear()} ${p(date.getUTCHours())}:${p(date.getUTCMinutes())}:${p(date.getUTCSeconds())} +0000`;
}

// The message as bytes, with CRLF line ends. Bcc never goes into the headers.
export function buildMessage(m: Outgoing): Uint8Array {
  const lines = [
    `From: ${formatAddress(m.from)}`,
    ...(m.to.length ? [`To: ${m.to.map(formatAddress).join(", ")}`] : []),
    ...(m.cc.length ? [`Cc: ${m.cc.map(formatAddress).join(", ")}`] : []),
    `Subject: ${encodeWords(m.subject)}`,
    `Date: ${formatDate(m.date)}`,
    `Message-ID: ${m.messageId}`,
    ...(m.inReplyTo ? [`In-Reply-To: ${m.inReplyTo}`] : []),
    ...(m.references ? [`References: ${m.references}`] : []),
    "MIME-Version: 1.0",
  ];
  const text = new TextEncoder().encode(m.text.replace(/\r?\n/g, "\r\n"));
  const textPart = ["Content-Type: text/plain; charset=UTF-8", "Content-Transfer-Encoding: base64", "", base64Lines(text)];
  let body: string[];
  if (!m.attachments.length) {
    body = textPart;
  } else {
    const boundary = `=_hw_${crypto.randomUUID()}`;
    body = [`Content-Type: multipart/mixed; boundary="${boundary}"`, "", `--${boundary}`, ...textPart];
    for (const a of m.attachments) {
      const name = needsEncoding(a.filename) ? `filename*=UTF-8''${encodeURIComponent(a.filename)}` : `filename="${a.filename.replace(/["\\]/g, "")}"`;
      body.push(`--${boundary}`, `Content-Type: ${a.contentType}`, "Content-Transfer-Encoding: base64", `Content-Disposition: attachment; ${name}`, "", base64Lines(a.content));
    }
    body.push(`--${boundary}--`);
  }
  // Headers are ASCII by now; the body lines are base64. The message is plain ASCII.
  return new TextEncoder().encode([...lines, ...body].join("\r\n") + "\r\n");
}
