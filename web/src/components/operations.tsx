import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Confirm, type Question } from "@/components/ui/confirm";
import { cn } from "@/lib/cn";

export type Ask = (question: Omit<Question, "run">, work: () => Promise<unknown>, done: string) => void;

/** What a settings screen does to the server's data: asking first where it cannot be undone, reading the data again, and saying what was done. */
export function useOperations(queries: string[]) {
  const client = useQueryClient();
  const [said, setSaid] = useState("");
  const [question, setQuestion] = useState<Question | null>(null);
  /** After a change: what it did, in place of what an earlier one did, and the new state. */
  const changed = (what: string) => {
    setSaid(what);
    return Promise.all(queries.map((key) => client.invalidateQueries({ queryKey: [key] })));
  };
  const ask: Ask = (q, work, done) => setQuestion({ ...q, run: async () => void (await work(), await changed(done)) });
  return { said, clear: () => setSaid(""), changed, ask, confirm: <Confirm question={question} onClose={() => setQuestion(null)} /> };
}

/** Under a screen's header: what the last operation led to. */
export function ResultLine({ text, failed, onClose }: { text: string; failed?: boolean; onClose: () => void }) {
  if (!text) return null;
  return (
    <p role={failed ? "alert" : "status"} className={cn("flex flex-none items-center gap-3 border-b bg-surface px-3 py-1.5", failed && "text-danger")}>
      <span className="min-w-0 flex-1">{text}</span>
      <Button onClick={onClose}>閉じる</Button>
    </p>
  );
}
