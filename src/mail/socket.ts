import { connect } from "cloudflare:sockets";
import { MailConnectionError, StreamConn, type Conn, type Dial, type TlsMode } from "./conn";

// Opens a TCP connection with Workers' socket API. "implicit" is TLS from the start (IMAP 993,
// SMTP 465); "starttls" starts in plain text and upgrades after the protocol's STARTTLS.
type Socket = ReturnType<typeof connect>;

export const dialSocket: Dial = async (host: string, port: number, tls: TlsMode): Promise<Conn> => {
  let socket: Socket;
  try {
    socket = connect({ hostname: host, port }, { secureTransport: tls === "implicit" ? "on" : tls === "starttls" ? "starttls" : "off", allowHalfOpen: false });
    await socket.opened;
  } catch (e) {
    throw new MailConnectionError(`could not connect to ${host}:${port}: ${e instanceof Error ? e.message : String(e)}`);
  }
  return wrap(socket, tls === "starttls");
};

function wrap(socket: Socket, canUpgrade: boolean): Conn {
  return new StreamConn(
    socket.readable,
    socket.writable,
    async () => {
      if (!canUpgrade) throw new MailConnectionError("STARTTLS is not available");
      return wrap(socket.startTls(), false);
    },
    () => socket.close(),
  );
}
