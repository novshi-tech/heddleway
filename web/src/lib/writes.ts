import { Refused, SignedOut } from "./api";

// The user's operations (docs/adr/0017, decision 6): the screen shows the outcome at once, a notice offers
// to undo it, and the requests go out one at a time. What can be reversed is sent right away and reversed on
// undo; what cannot is held until the notice goes away or the page is left.

/** How long a notice stays, and so how long an operation can be undone. */
export const NOTICE_MS = 7000;

export interface Write<P> {
  /** What the screens show differently until the server's data says the same. */
  patch: P;
  send: () => Promise<unknown>;
  /** The opposite request. Without it the write is held while it can be undone. */
  revert?: () => Promise<unknown>;
}

interface Job<P> extends Write<P> {
  state: "held" | "queued" | "sending" | "sent";
}

export interface Notice {
  text: string;
  tone: "info" | "error";
  undoable: boolean;
  signIn: boolean;
}

export interface WritesState<P> {
  patches: readonly P[];
  notice: Notice | null;
}

/** What to finish before signing out: a held write would find the session gone. */
export const beforeSignOut = new Set<() => Promise<void>>();

/** How long to wait before asking for the server's data again when that failed. */
const REFRESH_AGAIN_MS = 15_000;

export class Writes<P> {
  private jobs: Job<P>[] = [];
  /** The jobs the notice is about, also after their patches are gone: they can still be undone. */
  private latest: Job<P>[] = [];
  private notice: Notice | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private refreshes = 0;
  private reverts: (() => Promise<unknown>)[] = [];
  private listeners = new Set<() => void>();
  private snapshot: WritesState<P> = { patches: [], notice: null };

  /** `refresh` reads the server's data again and resolves when it has arrived. */
  constructor(private readonly refresh: () => Promise<unknown>) {}

  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
  state = () => this.snapshot;

  do(text: string, writes: Write<P>[]): void {
    this.release();
    if (writes.length === 0) return this.show({ text, tone: "info", undoable: false, signIn: false });
    const jobs = writes.map((w): Job<P> => ({ ...w, state: w.revert ? "queued" : "held" }));
    this.jobs.push(...jobs);
    this.latest = jobs;
    this.show({ text, tone: "info", undoable: true, signIn: false });
    void this.run();
  }

  undo(): void {
    if (!this.notice?.undoable) return;
    for (const job of this.latest) if ((job.state === "sending" || job.state === "sent") && job.revert) this.reverts.push(job.revert);
    this.drop(this.latest);
    this.latest = [];
    this.show(null);
    void this.run();
  }

  /** Closes the notice, and with it the chance to undo. */
  dismiss(): void {
    this.release();
    this.show(null);
  }

  /** Resolves when nothing is waiting to be sent, for a step that depends on it. */
  flush = async (): Promise<void> => {
    this.release();
    while (this.running) await new Promise((r) => setTimeout(r, 50));
  };

  /** The page is going away: send everything that is still here now, without waiting for turns. */
  leave = (): void => {
    for (const job of this.jobs) {
      if (job.state !== "held" && job.state !== "queued") continue;
      job.state = "sent";
      job.send().catch(() => {});
    }
    for (const revert of this.reverts.splice(0)) revert().catch(() => {});
  };

  private release(): void {
    for (const job of this.jobs) if (job.state === "held") job.state = "queued";
    if (this.notice?.undoable) {
      this.notice = { ...this.notice, undoable: false };
      this.publish();
    }
    void this.run();
  }

  private async run(): Promise<void> {
    if (this.running) return;
    this.running = true;
    let wrote = false;
    try {
      for (;;) {
        const job = this.jobs.find((j) => j.state === "queued");
        const revert = job ? undefined : this.reverts.shift();
        if (!job && !revert) break;
        wrote = true;
        if (job) job.state = "sending";
        try {
          await (job ? job.send() : revert!());
          if (job) job.state = "sent";
        } catch (error) {
          this.fail(error, job);
        }
      }
    } finally {
      this.running = false;
    }
    if (wrote) void this.settle();
  }

  // Once the server's data holds what was sent, its patches are no longer needed. Until then they stay: older
  // data would bring the decided rows back. A later round takes over from one it overtook.
  private async settle(): Promise<void> {
    const round = ++this.refreshes;
    const sent = this.jobs.filter((j) => j.state === "sent");
    const fresh = await this.refresh().then(
      () => true,
      () => false,
    );
    if (round !== this.refreshes) return;
    if (fresh) this.drop(sent);
    else setTimeout(() => round === this.refreshes && void this.settle(), REFRESH_AGAIN_MS);
  }

  private fail(error: unknown, job: Job<P> | undefined): void {
    // One that was refused brings only itself back. When the server cannot be reached, nothing after it is sent either.
    const lost = error instanceof Refused ? (job ? [job] : []) : this.jobs.filter((j) => j === job || j.state === "queued" || j.state === "held");
    this.drop(lost);
    this.latest = this.latest.filter((j) => !lost.includes(j));
    const signIn = error instanceof SignedOut;
    const text = signIn ? "サインインの有効期限が切れたため、保存できませんでした。" : error instanceof Refused ? "他の場所で変更されたため、保存できませんでした。" : "保存できませんでした。もう一度操作してください。";
    this.show({ text, tone: "error", undoable: false, signIn });
  }

  private drop(jobs: Job<P>[]): void {
    this.jobs = this.jobs.filter((j) => !jobs.includes(j));
    this.publish();
  }

  private show(notice: Notice | null): void {
    clearTimeout(this.timer);
    this.notice = notice;
    if (notice && notice.tone === "info") this.timer = setTimeout(() => this.dismiss(), NOTICE_MS);
    this.publish();
  }

  private publish(): void {
    this.snapshot = { patches: this.jobs.map((j) => j.patch), notice: this.notice };
    for (const listener of this.listeners) listener();
  }
}
