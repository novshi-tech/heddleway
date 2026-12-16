import { describe, expect, it } from "vitest";
import { parseServices, type MailConfig } from "../src/config";
import { fromBinary, toBinary, type Conn, type Dial } from "../src/mail/conn";
import { decodeMailboxName, encodeMailboxName, tokenize } from "../src/mail/imap";
import { bodyText, buildMessage, decodeWords, parseAddresses, parseParts } from "../src/mail/mime";
import { checkMailLogin, formatId, mailFetcher, parseId, roleOf } from "../src/mail/adapter";
import { dataBlock } from "../src/mail/smtp";

const bin = (text: string) => toBinary(new TextEncoder().encode(text));
const b64 = (text: string) => btoa(bin(text));

// ISO-2022-JP bytes of "見積のお願い" (ESC $ B ... ESC ( B), as many Japanese mailers still send.
const ISO2022_SUBJECT_BYTES = [0x1b, 0x24, 0x42, 0x38, 0x2b, 0x40, 0x51, 0x24, 0x4e, 0x24, 0x2a, 0x34, 0x6a, 0x24, 0x24, 0x1b, 0x28, 0x42];

describe("mime", () => {
  it("decodes encoded words in UTF-8 and ISO-2022-JP", () => {
    const iso = btoa(String.fromCharCode(...ISO2022_SUBJECT_BYTES));
    expect(decodeWords(`=?ISO-2022-JP?B?${iso}?=`)).toBe("見積のお願い");
    expect(decodeWords(`=?UTF-8?B?${b64("見積")}?= =?UTF-8?B?${b64("のお願い")}?=`)).toBe("見積のお願い");
    expect(decodeWords("=?utf-8?Q?caf=C3=A9_au_lait?=")).toBe("café au lait");
    expect(decodeWords(bin("生の UTF-8"))).toBe("生の UTF-8");
  });

  it("reads multipart messages, picks the text, and numbers the attachments", () => {
    const raw = bin(
      [
        "From: =?UTF-8?B?" + b64("山田") + "?= <yamada@example.com>",
        "Subject: test",
        'Content-Type: multipart/mixed; boundary="b1"',
        "",
        "--b1",
        'Content-Type: multipart/alternative; boundary="b2"',
        "",
        "--b2",
        "Content-Type: text/plain; charset=UTF-8",
        "Content-Transfer-Encoding: quoted-printable",
        "",
        "=E3=81=93=E3=82=93=E3=81=AB=E3=81=A1=E3=81=AF",
        "--b2",
        "Content-Type: text/html; charset=UTF-8",
        "",
        "<p>html</p>",
        "--b2--",
        "--b1",
        "Content-Type: application/pdf",
        "Content-Disposition: attachment; filename*=UTF-8''%E8%A6%8B%E7%A9%8D.pdf",
        "Content-Transfer-Encoding: base64",
        "",
        btoa("%PDF-1.4"),
        "--b1--",
      ].join("\r\n"),
    );
    const { headers, parts } = parseParts(raw);
    expect(parts.map((p) => p.id)).toEqual(["1.1", "1.2", "2"]);
    expect(bodyText(parts)).toBe("こんにちは");
    expect(parts[2].filename).toBe("見積.pdf");
    expect(parseAddresses(headers.get("from")![0])).toEqual([{ name: "山田", address: "yamada@example.com" }]);
  });

  it("falls back to the HTML part as text", () => {
    const raw = bin(["Content-Type: text/html; charset=UTF-8", "", "<html><body><p>一行目</p><p>二行目&amp;</p></body></html>"].join("\r\n"));
    expect(bodyText(parseParts(raw).parts)).toBe("一行目\n二行目&");
  });

  it("writes a message that reads back the same", () => {
    const bytes = buildMessage({
      from: { name: "並木", address: "me@example.com" },
      to: [{ name: null, address: "you@example.com" }],
      cc: [],
      subject: "お見積りの件について、ご確認をお願いいたします",
      text: "本文です。\n2 行目",
      attachments: [{ filename: "見積.pdf", contentType: "application/pdf", content: new Uint8Array([1, 2, 3]) }],
      messageId: "<m1@example.com>",
      inReplyTo: "<orig@example.com>",
      date: new Date("2026-12-16T00:00:00Z"),
    });
    const raw = toBinary(bytes);
    expect(raw).not.toMatch(/[^\x00-\x7f]/);
    const { headers, parts } = parseParts(raw);
    expect(decodeWords(headers.get("subject")![0])).toBe("お見積りの件について、ご確認をお願いいたします");
    expect(headers.get("in-reply-to")).toEqual(["<orig@example.com>"]);
    expect(bodyText(parts)).toBe("本文です。\r\n2 行目");
    expect(parts[1].filename).toBe("見積.pdf");
  });
});

describe("imap", () => {
  it("tokenizes a FETCH response with a literal", () => {
    const tokens = tokenize(["* 1 FETCH (UID 42 FLAGS (\\Seen) BODY[HEADER.FIELDS (FROM SUBJECT)] ", { literal: "Subject: hi\r\n\r\n" }, ")"]);
    expect(tokens).toEqual(["*", "1", "FETCH", ["UID", "42", "FLAGS", ["\\Seen"], "BODY[HEADER.FIELDS (FROM SUBJECT)]", "Subject: hi\r\n\r\n"]]);
    expect(tokenize(['* OK [UIDVALIDITY 7] "quoted \\" string" NIL'])).toEqual(["*", "OK", "[UIDVALIDITY 7]", 'quoted " string', null]);
  });

  it("encodes mailbox names in modified UTF-7", () => {
    expect(encodeMailboxName("送信済み")).toBe("&kAFP4W4IMH8-");
    expect(decodeMailboxName("&kAFP4W4IMH8-")).toBe("送信済み");
    expect(decodeMailboxName("A&-B")).toBe("A&B");
  });

  it("finds roles from SPECIAL-USE flags and names", () => {
    expect(roleOf("INBOX", [])).toBe("inbox");
    expect(roleOf("Sent Messages", ["\\Sent"])).toBe("sent");
    expect(roleOf("Deleted Messages", [])).toBe("trash");
  });

  it("round-trips message ids", () => {
    const id = { mailbox: "送信済み", validity: 7, uid: 12 };
    expect(parseId(formatId(id))).toEqual(id);
  });
});

describe("smtp", () => {
  it("dot-stuffs the data", () => {
    expect(toBinary(dataBlock(new TextEncoder().encode("a\n.b\r\n")))).toBe("a\r\n..b\r\n.\r\n");
  });
});

// --- A fake mail server behind the adapter ---

interface Stored {
  uid: number;
  flags: string[];
  raw: string;
}

const PASSWORD = "abcd-efgh-ijkl-mnop";
const USER = "me@example.com";

function fixture(): Record<string, Stored[]> {
  const mail = (uid: number, subject: string, from: string, text: string, flags: string[] = []): Stored => ({
    uid,
    flags,
    raw: bin(
      [
        `From: ${from}`,
        `To: ${USER}`,
        `Subject: =?UTF-8?B?${b64(subject)}?=`,
        `Date: Tue, ${uid} Dec 2026 09:00:00 +0900`,
        `Message-ID: <m${uid}@example.com>`,
        "Content-Type: text/plain; charset=UTF-8",
        "Content-Transfer-Encoding: base64",
        "",
        b64(text),
      ].join("\r\n"),
    ),
  });
  return {
    INBOX: [mail(1, "古いお知らせ", "news@example.com", "お知らせ", ["\\Seen"]), mail(2, "見積のお願い", "client <client@example.com>", "見積をお願いします"), mail(3, "日程", "client@example.com", "来週で")],
    "Sent Messages": [],
    Drafts: [],
  };
}

const FLAGS: Record<string, string> = { "Sent Messages": "\\Sent", Drafts: "\\Drafts" };

// Answers the IMAP commands the adapter sends, on an in-memory connection.
class FakeImap {
  boxes = fixture();
  selected = "";
  private out = "";
  private pending: { line: string; parts: (string | { literal: string })[] } | null = null;
  private literal: { size: number; parts: (string | { literal: string })[] } | null = null;
  private input = "";

  conn(): Conn {
    this.out = "* OK fake IMAP ready\r\n";
    const self = this;
    return {
      async readLine() {
        const end = self.out.indexOf("\r\n");
        if (end === -1) throw new Error("fake IMAP has nothing to say");
        const line = self.out.slice(0, end);
        self.out = self.out.slice(end + 2);
        return line;
      },
      async readBytes(n: number) {
        const s = self.out.slice(0, n);
        self.out = self.out.slice(n);
        return s;
      },
      async write(data: string | Uint8Array) {
        self.input += typeof data === "string" ? bin(data) : toBinary(data);
        self.drain();
      },
      async startTls() {
        return this;
      },
      async close() {},
    };
  }

  private drain(): void {
    for (;;) {
      if (this.literal) {
        if (this.input.length < this.literal.size) return;
        this.literal.parts.push({ literal: this.input.slice(0, this.literal.size) });
        this.input = this.input.slice(this.literal.size);
        this.pending = { line: "", parts: this.literal.parts };
        this.literal = null;
      }
      const end = this.input.indexOf("\r\n");
      if (end === -1) return;
      const line = this.input.slice(0, end);
      this.input = this.input.slice(end + 2);
      const parts = this.pending?.parts ?? [];
      this.pending = null;
      const m = line.match(/\{(\d+)\}$/);
      if (m) {
        parts.push(line.slice(0, -m[0].length));
        this.literal = { size: Number(m[1]), parts };
        this.out += "+ go ahead\r\n";
        continue;
      }
      parts.push(line);
      this.answer(tokenize(parts));
    }
  }

  private answer(tokens: unknown[]): unknown {
    const [tag, cmd, ...args] = tokens as string[];
    const ok = (text = "done") => (this.out += `${tag} OK ${text}\r\n`);
    const send = (line: string) => (this.out += `${line}\r\n`);
    const name = String(cmd).toUpperCase();
    if (name === "LOGIN") {
      if (args[0] !== USER || args[1] !== PASSWORD) return send(`${tag} NO [AUTHENTICATIONFAILED] Authentication failed.`);
      return ok();
    }
    if (name === "CAPABILITY") {
      send("* CAPABILITY IMAP4rev1 MOVE UIDPLUS");
      return ok();
    }
    if (name === "LOGOUT") {
      send("* BYE");
      return ok();
    }
    if (name === "LIST") {
      for (const box of Object.keys(this.boxes)) send(`* LIST (\\HasNoChildren${FLAGS[box] ? ` ${FLAGS[box]}` : ""}) "/" "${box}"`);
      return ok();
    }
    if (name === "STATUS") {
      const box = this.boxes[args[0]];
      send(`* STATUS "${args[0]}" (MESSAGES ${box.length} UNSEEN ${box.filter((m) => !m.flags.includes("\\Seen")).length})`);
      return ok();
    }
    if (name === "EXAMINE" || name === "SELECT") {
      if (!this.boxes[args[0]]) return send(`${tag} NO no such mailbox`);
      this.selected = args[0];
      send(`* ${this.boxes[args[0]].length} EXISTS`);
      send("* OK [UIDVALIDITY 7] UIDs valid");
      return ok();
    }
    if (name === "APPEND") {
      const box = this.boxes[args[0]];
      const raw = args[args.length - 1];
      box.push({ uid: (box.at(-1)?.uid ?? 0) + 1, flags: (args[1] as unknown as string[]) ?? [], raw });
      return ok();
    }
    if (name === "UID") {
      const sub = String(args[0]).toUpperCase();
      const box = this.boxes[this.selected];
      if (sub === "SEARCH") {
        let found = box;
        const rest = args.slice(1).filter((a) => a !== "CHARSET" && a !== "UTF-8");
        for (let i = 0; i < rest.length; i++) {
          if (rest[i] === "UNSEEN") found = found.filter((m) => !m.flags.includes("\\Seen"));
          if (rest[i] === "FROM") {
            const v = rest[++i];
            found = found.filter((m) => m.raw.includes(v));
          }
          if (rest[i] === "TEXT") {
            const v = rest[++i];
            found = found.filter((m) => new TextDecoder().decode(fromBinary(atob(m.raw.split("\r\n\r\n")[1]))).includes(new TextDecoder().decode(fromBinary(v))));
          }
        }
        send(`* SEARCH ${found.map((m) => m.uid).join(" ")}`.trimEnd());
        return ok();
      }
      if (sub === "FETCH") {
        const uids = String(args[1]).split(",").map(Number);
        const items = JSON.stringify(args[2]);
        box.forEach((m, i) => {
          if (!uids.includes(m.uid)) return;
          const headerOnly = items.includes("HEADER.FIELDS");
          const body = headerOnly ? m.raw.split("\r\n\r\n")[0] + "\r\n\r\n" : m.raw;
          const key = headerOnly ? "BODY[HEADER.FIELDS (FROM)]" : "BODY[]";
          this.out += `* ${i + 1} FETCH (UID ${m.uid} FLAGS (${m.flags.join(" ")}) RFC822.SIZE ${m.raw.length} ${key} {${body.length}}\r\n${body})\r\n`;
        });
        return ok();
      }
      if (sub === "STORE") {
        const m = box.find((x) => x.uid === Number(args[1]))!;
        const flags = args[3] as unknown as string[];
        m.flags = String(args[2]).startsWith("+") ? [...new Set([...m.flags, ...flags])] : m.flags.filter((f) => !flags.includes(f));
        return ok();
      }
      if (sub === "MOVE") {
        const i = box.findIndex((x) => x.uid === Number(args[1]));
        const [m] = box.splice(i, 1);
        this.boxes[args[2]].push(m);
        return ok();
      }
    }
    send(`${tag} BAD unknown command ${name}`);
  }
}

// Answers SMTP on an in-memory connection and keeps what was sent.
class FakeSmtp {
  sent: { from: string; to: string[]; data: string }[] = [];
  tls = false;

  // An implicit TLS connection is encrypted from the start.
  conn(implicit = false): Conn {
    if (implicit) this.tls = true;
    let out = "220 fake SMTP\r\n";
    let input = "";
    let inData = false;
    let from = "";
    let to: string[] = [];
    const self = this;
    const answer = (line: string) => {
      if (/^EHLO/i.test(line)) out += "250-fake\r\n250-STARTTLS\r\n250 AUTH PLAIN LOGIN\r\n";
      else if (line === "STARTTLS") out += "220 go\r\n";
      else if (line.startsWith("AUTH PLAIN ")) {
        const [, user, password] = new TextDecoder().decode(fromBinary(atob(line.slice(11)))).split("\0");
        out += user === USER && password === PASSWORD && self.tls ? "235 ok\r\n" : "535 bad credentials\r\n";
      } else if (line.startsWith("MAIL FROM:")) {
        from = line.slice(11, -1);
        out += "250 ok\r\n";
      } else if (line.startsWith("RCPT TO:")) {
        to.push(line.slice(9, -1));
        out += "250 ok\r\n";
      } else if (line === "DATA") {
        inData = true;
        out += "354 go\r\n";
      } else if (line === "QUIT") out += "221 bye\r\n";
      else out += "500 what\r\n";
    };
    const conn: Conn = {
      async readLine() {
        const end = out.indexOf("\r\n");
        if (end === -1) throw new Error("fake SMTP has nothing to say");
        const line = out.slice(0, end);
        out = out.slice(end + 2);
        return line;
      },
      async readBytes() {
        throw new Error("not used");
      },
      async write(data: string | Uint8Array) {
        input += typeof data === "string" ? bin(data) : toBinary(data);
        for (;;) {
          if (inData) {
            const end = input.indexOf("\r\n.\r\n");
            if (end === -1) return;
            self.sent.push({ from, to, data: input.slice(0, end + 2) });
            input = input.slice(end + 5);
            inData = false;
            to = [];
            out += "250 queued\r\n";
            continue;
          }
          const end = input.indexOf("\r\n");
          if (end === -1) return;
          const line = input.slice(0, end);
          input = input.slice(end + 2);
          answer(line);
        }
      },
      async startTls() {
        self.tls = true;
        return conn;
      },
      async close() {},
    };
    return conn;
  }
}

const CONFIG: MailConfig = { imap: { host: "imap.example.com", port: 993 }, smtp: { host: "smtp.example.com", port: 587, tls: "starttls" } };

function setup(password = PASSWORD, config: MailConfig = CONFIG) {
  const imap = new FakeImap();
  const smtp = new FakeSmtp();
  const dialed: string[] = [];
  const dial: Dial = async (host, port, tls) => {
    dialed.push(`${host}:${port} ${tls}`);
    return host === "imap.example.com" ? imap.conn() : smtp.conn(tls === "implicit");
  };
  const fetcher = mailFetcher(config, dial);
  const auth = `Basic ${btoa(bin(`${USER}:${password}`))}`;
  const call = (method: string, path: string, body?: unknown) =>
    fetcher(`https://mail.adapter.invalid${path}`, {
      method,
      headers: { authorization: auth, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
    });
  return { imap, smtp, dial, dialed, call };
}

describe("mail adapter", () => {
  it("lists mailboxes with roles and counts", async () => {
    const { call } = setup();
    const res = await call("GET", "/mail/mailboxes");
    expect(res.status).toBe(200);
    expect((await res.json()) as unknown).toEqual({
      mailboxes: [
        { name: "INBOX", role: "inbox", messages: 3, unseen: 2 },
        { name: "Sent Messages", role: "sent", messages: 0, unseen: 0 },
        { name: "Drafts", role: "drafts", messages: 0, unseen: 0 },
      ],
    });
  });

  it("lists messages newest first, with pages, and searches in Japanese", async () => {
    const { call } = setup();
    const first = (await (await call("GET", "/mail/messages?limit=2")).json()) as { messages: { uid: number; subject: string; from: unknown }[]; next: string };
    expect(first.messages.map((m) => m.uid)).toEqual([3, 2]);
    expect(first.messages[1].subject).toBe("見積のお願い");
    expect(first.messages[1].from).toEqual({ name: "client", address: "client@example.com" });
    const second = (await (await call("GET", `/mail/messages?limit=2&cursor=${first.next}`)).json()) as { messages: { uid: number }[]; next: string | null };
    expect(second.messages.map((m) => m.uid)).toEqual([1]);
    expect(second.next).toBeNull();
    const found = (await (await call("GET", `/mail/messages?q=${encodeURIComponent("見積")}`)).json()) as { messages: { uid: number }[] };
    expect(found.messages.map((m) => m.uid)).toEqual([2]);
    const unseen = (await (await call("GET", "/mail/messages?unseen=true")).json()) as { messages: { uid: number }[] };
    expect(unseen.messages.map((m) => m.uid)).toEqual([3, 2]);
  });

  it("reads one message and marks it seen", async () => {
    const { call, imap } = setup();
    const list = (await (await call("GET", "/mail/messages")).json()) as { messages: { id: string; uid: number }[] };
    const id = list.messages.find((m) => m.uid === 2)!.id;
    const one = (await (await call("GET", `/mail/messages/${id}`)).json()) as { text: string; subject: string; attachments: unknown[] };
    expect(one.text).toBe("見積をお願いします");
    expect(one.attachments).toEqual([]);
    expect((await call("PATCH", `/mail/messages/${id}`, { seen: true })).status).toBe(204);
    expect(imap.boxes.INBOX.find((m) => m.uid === 2)!.flags).toContain("\\Seen");
  });

  it("sends a reply over SMTP with STARTTLS and files it in the sent mailbox", async () => {
    const { call, smtp, imap } = setup();
    const list = (await (await call("GET", "/mail/messages")).json()) as { messages: { id: string; uid: number }[] };
    const id = list.messages.find((m) => m.uid === 2)!.id;
    const res = await call("POST", "/mail/messages", { reply_to: id, text: "承知しました。" });
    expect(res.status).toBe(201);
    expect(smtp.sent).toHaveLength(1);
    expect(smtp.sent[0].from).toBe(USER);
    expect(smtp.sent[0].to).toEqual(["client@example.com"]);
    const { headers } = parseParts(smtp.sent[0].data);
    expect(decodeWords(headers.get("subject")![0])).toBe("Re: 見積のお願い");
    expect(headers.get("in-reply-to")).toEqual(["<m2@example.com>"]);
    expect(imap.boxes["Sent Messages"]).toHaveLength(1);
  });

  it("sends over implicit TLS when the SMTP server names no tls, as on port 465", async () => {
    const { call, smtp, dialed } = setup(PASSWORD, { ...CONFIG, smtp: { host: "smtp.example.com", port: 465 } });
    const res = await call("POST", "/mail/messages", { to: "client@example.com", subject: "テスト", text: "本文" });
    expect(res.status).toBe(201);
    expect(smtp.sent).toHaveLength(1);
    expect(dialed).toContain("smtp.example.com:465 implicit");
  });

  it("puts a draft in the drafts mailbox without sending", async () => {
    const { call, smtp, imap } = setup();
    const res = await call("POST", "/mail/drafts", { to: "client@example.com", subject: "見積書", text: "添付します", attachments: [{ filename: "見積.pdf", content_type: "application/pdf", content_base64: btoa("%PDF") }] });
    expect(res.status).toBe(201);
    expect(smtp.sent).toHaveLength(0);
    expect(imap.boxes.Drafts).toHaveLength(1);
    expect(parseParts(imap.boxes.Drafts[0].raw).parts[1].filename).toBe("見積.pdf");
  });

  it("refuses bad input and a wrong app password", async () => {
    const { call } = setup();
    expect((await call("POST", "/mail/messages", { to: "bad address", text: "x" })).status).toBe(400);
    expect((await call("POST", "/mail/messages", { text: "x" })).status).toBe(400);
    expect((await call("GET", "/mail/nothing")).status).toBe(404);
    const wrong = setup("wrong");
    const res = await wrong.call("GET", "/mail/mailboxes");
    expect(res.status).toBe(401);
  });

  it("checks the sign-in when the account is saved", async () => {
    const { dial } = setup();
    expect(await checkMailLogin(CONFIG, dial, USER, PASSWORD)).toBeNull();
    expect(await checkMailLogin(CONFIG, dial, USER, "wrong")).toMatch(/アプリ用パスワード/);
  });
});

describe("mail services", () => {
  it("parses a mail service and needs basic auth", () => {
    const services = parseServices({ icloud: { mail: CONFIG, auth: { type: "basic" } } });
    expect(services.icloud.mail).toEqual(CONFIG);
    expect(services.icloud.base_url).toBe("https://mail.adapter.invalid");
    expect(() => parseServices({ x: { mail: CONFIG, auth: { type: "headers", headers: [{ name: "x", label: "x" }] } } })).toThrow(/basic/);
    expect(() => parseServices({ x: { mail: { ...CONFIG, imap: { host: "bad host", port: 993 } }, auth: { type: "basic" } } })).toThrow(/host/);
  });
});
