import { GatewayError } from '../../src/ports/gateway';
import { LineNotReadable, type LineApi, type LineEvent, type LineEventsResult, type LineOrganization, type LineResolvedMark } from '../../src/connectors/line/api';

/** 受け口（業務システム）の LINE の原本。だれの接続で読んでも同じもの（組織に 1 つ） */
export class FakeLineStore {
  readonly events: (LineEvent & { receivedAt: string })[] = [];
  /** 対応済みの位置（1 対 1 の相手ごと。受け口と同じく、どこまで対応したかのカーソル） */
  readonly resolved = new Map<string, { upTo: string; at: string }>();
  private n = 0;

  /** 今までに届いたものを対応済みにする */
  resolve(lineUserId: string, at: string): void {
    const last = this.lastInbound(lineUserId);
    if (last) this.resolved.set(lineUserId, { upTo: FakeLineStore.cursorOf(last), at });
  }

  lastInbound(lineUserId: string) {
    return this.events.filter((e) => e.direction === 'INBOUND' && e.lineUserId === lineUserId && !e.groupId).at(-1);
  }

  /** 保存の順のカーソル（受け口と同じ形: 固定長の UTC 時刻 + '|' + ID） */
  static cursorOf(e: { receivedAt: string; id: string }): string {
    return `${new Date(e.receivedAt).toISOString()}|${e.id}`;
  }

  add(e: Partial<LineEvent> & { at: string; receivedAt?: string }): LineEvent {
    const id = e.id ?? `ev${++this.n}`;
    const { at, receivedAt, ...rest } = e;
    const event = { id, direction: 'INBOUND' as const, type: 'message', messageType: 'text', occurredAt: at, ...rest, receivedAt: receivedAt ?? at };
    this.events.push(event);
    this.events.sort((a, b) => FakeLineStore.cursorOf(a).localeCompare(FakeLineStore.cursorOf(b)));
    return event;
  }
}

/** 1 人の接続（API キー）で見た受け口 */
export class FakeLine implements LineApi {
  readable = true;
  /** ゲートウェイが一時的に落ちている */
  down = false;
  /** 印の口がまだない受け口 */
  noMarks = false;
  readonly calls: string[] = [];

  constructor(
    readonly store: FakeLineStore,
    readonly organization: LineOrganization = { id: 'org_ubs', name: 'アーバン' },
  ) {}

  async probe(): Promise<LineOrganization> {
    this.calls.push('probe');
    if (this.down) throw new GatewayError('upstream timeout', 502);
    if (!this.readable) throw new LineNotReadable('bm-next: AUTH_NOT_AUTHORIZED');
    return this.organization;
  }

  async events(opts: { after: string | null; since: string; first?: number }): Promise<LineEventsResult> {
    this.calls.push(`events ${opts.after ?? `since ${opts.since}`}`);
    if (this.down) throw new GatewayError('upstream timeout', 502);
    if (!this.readable) throw new LineNotReadable('bm-next: AUTH_NOT_AUTHORIZED');
    const from = opts.after ?? new Date(opts.since).toISOString();
    const first = opts.first ?? 100;
    const after = this.store.events.filter((e) => FakeLineStore.cursorOf(e) > from);
    const page = after.slice(0, first);
    const last = page.at(-1);
    return {
      events: page.map(({ receivedAt: _r, ...e }) => e),
      endCursor: last ? FakeLineStore.cursorOf(last) : null,
      hasMore: after.length > first,
    };
  }

  async resolvedMarks(): Promise<LineResolvedMark[]> {
    if (this.noMarks) throw new GatewayError('bm-next: The field `personConversations` does not exist', 400);
    return [...this.store.resolved].flatMap(([lineUserId, r]) => {
      const last = this.store.lastInbound(lineUserId)!;
      const cursor = FakeLineStore.cursorOf(last);
      return cursor <= r.upTo ? [{ lineUserId, lastInbound: { eventId: last.id, cursor }, resolvedAt: r.at }] : [];
    });
  }
}
