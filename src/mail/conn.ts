// A line-oriented TCP connection for IMAP and SMTP (docs/adr/0016). Bytes are kept as
// "binary strings" (one char per byte, 0-255) so that literals and 8-bit headers pass
// through untouched; src/mail/mime.ts turns them into text.

export type TlsMode = "implicit" | "starttls" | "none";

export interface Conn {
  readLine(): Promise<string>;
  readBytes(n: number): Promise<string>;
  write(data: string | Uint8Array): Promise<void>;
  // Upgrades the connection to TLS (STARTTLS) and returns the upgraded one.
  startTls(): Promise<Conn>;
  close(): Promise<void>;
}

export type Dial = (host: string, port: number, tls: TlsMode) => Promise<Conn>;

const READ_TIMEOUT_MS = 30_000;

export class MailConnectionError extends Error {}

export function toBinary(bytes: Uint8Array): string {
  let out = "";
  for (let i = 0; i < bytes.length; i += 0x8000) out += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return out;
}

export function fromBinary(text: string): Uint8Array {
  const bytes = new Uint8Array(text.length);
  for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i) & 0xff;
  return bytes;
}

// Buffers a byte stream and hands it out by line (CRLF) or by count.
export class StreamConn implements Conn {
  private buffer = "";
  private reader: ReadableStreamDefaultReader<Uint8Array>;
  private writer: WritableStreamDefaultWriter<Uint8Array>;

  constructor(
    readable: ReadableStream<Uint8Array>,
    writable: WritableStream<Uint8Array>,
    private readonly upgrade: () => Promise<Conn> = () => Promise.reject(new MailConnectionError("STARTTLS is not available")),
    private readonly onClose: () => Promise<void> = async () => {},
  ) {
    this.reader = readable.getReader();
    this.writer = writable.getWriter();
  }

  private async fill(): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new MailConnectionError("the mail server did not answer in time")), READ_TIMEOUT_MS);
    });
    try {
      const { value, done } = await Promise.race([this.reader.read(), timeout]);
      if (done) throw new MailConnectionError("the mail server closed the connection");
      this.buffer += toBinary(value);
    } finally {
      if (timer !== undefined) clearTimeout(timer as unknown as number);
    }
  }

  async readLine(): Promise<string> {
    let end: number;
    while ((end = this.buffer.indexOf("\r\n")) === -1) await this.fill();
    const line = this.buffer.slice(0, end);
    this.buffer = this.buffer.slice(end + 2);
    return line;
  }

  async readBytes(n: number): Promise<string> {
    while (this.buffer.length < n) await this.fill();
    const out = this.buffer.slice(0, n);
    this.buffer = this.buffer.slice(n);
    return out;
  }

  async write(data: string | Uint8Array): Promise<void> {
    await this.writer.write(typeof data === "string" ? new TextEncoder().encode(data) : data);
  }

  async startTls(): Promise<Conn> {
    this.reader.releaseLock();
    this.writer.releaseLock();
    return this.upgrade();
  }

  async close(): Promise<void> {
    try {
      this.reader.releaseLock();
      this.writer.releaseLock();
    } catch {
      // Already released by startTls.
    }
    await this.onClose().catch(() => {});
  }
}
