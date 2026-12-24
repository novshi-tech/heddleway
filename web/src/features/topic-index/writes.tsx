import { useQueryClient } from "@tanstack/react-query";
import { createContext, type ReactNode, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { NoticeBar } from "@/components/notice-bar";
import { Refused } from "@/lib/api";
import { beforeSignOut, type Write, Writes } from "@/lib/writes";
import { type Decision, FEATURE, type Now, type Op, type OpenSection, type Row, sendDecision, sendOp, type Suggestion, type Suggestions, type TeamRow, type Topic, type Topics } from "./api";

export type Patch = { type: "op"; id: string; op: Op } | { type: "decision"; key: string; decision: Decision };

export const keyOf = (s: Pick<Suggestion, "threadId" | "suggestionId">) => `${s.threadId}|${s.suggestionId}`;

const OPPOSITE: Partial<Record<Op, Op>> = { claim: "release", release: "claim", dismiss: "reopen", reopen: "dismiss" };

const OP_DONE: Record<Op, string> = {
  claim: "を担当に設定しました",
  release: "の担当を解除しました",
  acknowledge: "のアテンションを解除しました",
  dismiss: "を完了にしました",
  reopen: "を再開しました",
};
/** What can be done to several topics at once, and what to say about the ticked ones it cannot be done to here. */
const BULK = {
  dismiss: { done: "を完了にしました", elsewhere: "参照元で完了にしてください" },
  claim: { done: "を担当に設定しました", elsewhere: "参照元で担当を設定してください" },
  acknowledge: { done: "のアテンションを解除しました", elsewhere: "" },
} satisfies Partial<Record<Op, { done: string; elsewhere: string }>>;
export type BulkOp = keyof typeof BULK;

const DECIDED: Record<Decision, string> = { accepted: "承認しました", declined: "却下しました", cancel: "承認を取り消しました" };

const short = (title: string) => (title.length > 24 ? `${title.slice(0, 24)}…` : title);

const Context = createContext<Writes<Patch> | null>(null);

/** Above the screens, so that an operation and its notice outlive the screen it was made on. */
export function WritesProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [writes] = useState(
    () =>
      new Writes<Patch>(async () => {
        await client.invalidateQueries({ queryKey: [FEATURE] });
        // Still invalid: the read failed, or waits for the network. A topic that is gone has no newer data to wait for.
        const stale = client.getQueryCache().findAll({ queryKey: [FEATURE], type: "active" });
        if (stale.some((q) => q.state.isInvalidated && !(q.state.error instanceof Refused))) throw new Error("not refreshed");
      }),
  );
  useEffect(() => {
    // A phone may end a page in the background without another event: send what is held when it is hidden.
    const hidden = () => {
      if (document.visibilityState === "hidden") void writes.flush();
    };
    document.addEventListener("visibilitychange", hidden);
    addEventListener("pagehide", writes.leave);
    beforeSignOut.add(writes.flush);
    return () => {
      document.removeEventListener("visibilitychange", hidden);
      removeEventListener("pagehide", writes.leave);
      beforeSignOut.delete(writes.flush);
    };
  }, [writes]);
  const { notice } = useSyncExternalStore(writes.subscribe, writes.state);
  return (
    <Context value={writes}>
      {children}
      <NoticeBar notice={notice} onUndo={() => writes.undo()} onClose={() => writes.dismiss()} />
    </Context>
  );
}

export function useWrites() {
  const writes = useContext(Context)!;
  const { patches } = useSyncExternalStore(writes.subscribe, writes.state);
  const opWrite = (id: string, op: Op): Write<Patch> => {
    const back = OPPOSITE[op];
    return { patch: { type: "op", id, op }, send: () => sendOp(id, op), revert: back && (() => sendOp(id, back)) };
  };
  return {
    patches,
    flush: writes.flush,
    op: (topic: { id: string; title: string }, op: Op) => writes.do(`「${short(topic.title)}」${OP_DONE[op]}`, [opWrite(topic.id, op)]),
    /** `rest`: what the user ticked but this operation cannot do here. */
    opMany: (rows: { id: string }[], op: BulkOp, rest = 0) =>
      writes.do(
        rows.length === 0
          ? `選択したトピックは、${BULK[op].elsewhere}。`
          : `${rows.length} 件${BULK[op].done}${rest > 0 ? `。${rest} 件は${BULK[op].elsewhere}` : ""}`,
        rows.map((r) => opWrite(r.id, op)),
      ),
    decide: (items: Suggestion[], decision: Decision) =>
      writes.do(
        `${items.length === 1 ? "提案" : `${items.length} 件の提案`}${decision === "cancel" ? "の" : "を"}${DECIDED[decision]}`,
        items.map((s) => ({
          patch: { type: "decision", key: keyOf(s), decision },
          send: async () => {
            const { outcomes } = (await sendDecision(s, decision)) as { outcomes: { status: string }[] };
            if (outcomes[0]?.status === "failed") throw new Refused("the suggestion cannot be decided now", 409);
          },
        })),
      ),
  };
}

export function patchNow(now: Now, patches: readonly Patch[]): Now {
  if (patches.length === 0) return now;
  const s = { ...now.sections };
  let suggestions = now.suggestions;
  for (const p of patches) {
    if (p.type === "decision") {
      if (p.decision !== "cancel") suggestions = Math.max(0, suggestions - 1);
      continue;
    }
    const without = (rows: Row[]) => rows.filter((r) => r.id !== p.id);
    if (p.op === "dismiss") for (const id of Object.keys(s) as (keyof typeof s)[]) s[id] = without(s[id]);
    if (p.op === "release") s.mine = without(s.mine);
    if (p.op === "acknowledge") {
      s.attention = without(s.attention);
      s.mine = s.mine.map((r) => (r.id === p.id ? { ...r, named: false } : r));
    }
    if (p.op === "claim") {
      const row = [...s.attention, ...s.awaiting, ...s.triage].find((r) => r.id === p.id);
      s.attention = without(s.attention);
      s.awaiting = without(s.awaiting);
      s.triage = without(s.triage);
      if (row && !s.mine.some((r) => r.id === p.id)) s.mine = [...s.mine, row];
    }
  }
  return { ...now, sections: s, suggestions };
}

/** `me`: the user's name, and which lists are shared, for what taking or leaving a topic changes. */
export function patchTopics(open: Topics | undefined, done: TeamRow[], patches: readonly Patch[], me: { name: string; shared: (listId: string) => boolean }): { sections: Topics["sections"] | undefined; done: TeamRow[] } {
  if (!open) return { sections: undefined, done };
  const s = { ...open.sections };
  const names = Object.keys(s) as OpenSection[];
  const add = (section: OpenSection, row: TeamRow) => {
    s[section] = { total: s[section].total + 1, rows: [row, ...s[section].rows] };
  };
  /** Takes the row out of the section it is in. */
  const take = (id: string) => {
    for (const name of names) {
      const row = s[name].rows.find((r) => r.id === id);
      if (!row) continue;
      s[name] = { total: s[name].total - 1, rows: s[name].rows.filter((r) => r !== row) };
      return { name, row };
    }
    return null;
  };
  for (const p of patches) {
    if (p.type !== "op" || p.op === "acknowledge") continue;
    if (p.op === "reopen") {
      const row = done.find((r) => r.id === p.id);
      if (!row) continue;
      done = done.filter((r) => r !== row);
      add(row.assignees.length === 0 && me.shared(row.listId) ? "triage" : "active", { ...row, done: null });
      continue;
    }
    const taken = take(p.id);
    if (!taken) continue;
    const { name, row } = taken;
    if (p.op === "dismiss") done = [{ ...row, done: "here", dismissible: false, claimable: false }, ...done];
    if (p.op === "claim") add(name === "triage" ? "active" : name, { ...row, assignees: [me.name], claimable: false });
    if (p.op === "release") add(me.shared(row.listId) ? "triage" : name, { ...row, assignees: [], claimable: true });
  }
  return { sections: s, done };
}

export function patchTopic(topic: Topic, patches: readonly Patch[]): Topic {
  let t = topic;
  for (const p of patches) {
    if (p.type === "decision") t = { ...t, suggestions: t.suggestions.filter((s) => keyOf(s) !== p.key) };
    else if (p.id === t.id) {
      const back = OPPOSITE[p.op];
      const actions = t.actions.filter((a) => a !== p.op);
      t = { ...t, actions: back && !actions.includes(back) ? [...actions, back] : actions };
      if (p.op === "dismiss") t = { ...t, done: "here" };
      if (p.op === "reopen") t = { ...t, done: null };
    }
  }
  return t;
}

export function patchSuggestions(data: Suggestions, patches: readonly Patch[]): Suggestions {
  const decided = new Set(patches.flatMap((p) => (p.type === "decision" ? [p.key] : [])));
  const left = (items: Suggestion[]) => items.filter((s) => !decided.has(keyOf(s)));
  return decided.size === 0 ? data : { ...data, open: left(data.open), accepted: left(data.accepted) };
}
