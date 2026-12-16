// A small SMTP submission client (RFC 5321, RFC 4954 AUTH PLAIN, RFC 3207 STARTTLS) for the
// mail adapter (docs/adr/0016). One message per connection.
import { MailConnectionError, toBinary, type Conn, type Dial, type TlsMode } from "./conn";

export class SmtpError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }

  get isAuth(): boolean {
    return this.code === 535 || this.code === 534 || this.code === 530;
  }
}

async function reply(conn: Conn): Promise<{ code: number; lines: string[] }> {
  const lines: string[] = [];
  for (;;) {
    const line = await conn.readLine();
    lines.push(line.slice(4));
    if (!/^\d{3}-/.test(line)) return { code: Number(line.slice(0, 3)), lines };
  }
}

async function expect(conn: Conn, command: string | null, ok: (code: number) => boolean): Promise<string[]> {
  if (command !== null) await conn.write(`${command}\r\n`);
  const r = await reply(conn);
  if (!ok(r.code)) throw new SmtpError(r.code, `${r.code} ${r.lines.join(" ")}`.trim());
  return r.lines;
}

const is2xx = (c: number) => c >= 200 && c < 300;

// Dot-stuffing and the terminating line (RFC 5321 4.5.2).
export function dataBlock(message: Uint8Array): Uint8Array {
  let text = toBinary(message).replace(/\r?\n/g, "\r\n");
  if (!text.endsWith("\r\n")) text += "\r\n";
  text = text.replace(/^\./gm, "..");
  const out = new Uint8Array(text.length + 3);
  for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
  out.set([0x2e, 0x0d, 0x0a], text.length);
  return out;
}

export async function sendMail(
  dial: Dial,
  server: { host: string; port: number; tls: TlsMode },
  auth: { user: string; password: string },
  envelope: { from: string; to: string[] },
  message: Uint8Array,
): Promise<void> {
  let conn = await dial(server.host, server.port, server.tls);
  try {
    await expect(conn, null, (c) => c === 220);
    let ehlo = await expect(conn, "EHLO heddleway", is2xx);
    if (server.tls === "starttls") {
      await expect(conn, "STARTTLS", (c) => c === 220);
      conn = await conn.startTls();
      ehlo = await expect(conn, "EHLO heddleway", is2xx);
    }
    if (!ehlo.some((l) => /^AUTH\b/i.test(l))) throw new MailConnectionError("the mail server offers no sign-in for sending");
    const plain = btoa(toBinary(new TextEncoder().encode(`\0${auth.user}\0${auth.password}`)));
    await expect(conn, `AUTH PLAIN ${plain}`, (c) => c === 235);
    await expect(conn, `MAIL FROM:<${envelope.from}>`, is2xx);
    for (const to of envelope.to) await expect(conn, `RCPT TO:<${to}>`, is2xx);
    await expect(conn, "DATA", (c) => c === 354);
    await conn.write(dataBlock(message));
    await expect(conn, null, is2xx);
    await conn.write("QUIT\r\n").catch(() => {});
  } finally {
    await conn.close();
  }
}
