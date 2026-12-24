import { AlertDialog } from "@base-ui/react/alert-dialog";
import { type ReactNode, useState } from "react";
import { Button } from "@/components/ui/button";
import { DialogActions, DialogBox } from "@/components/ui/dialog";
import { useAction } from "@/lib/use-action";

export interface Question {
  title: string;
  text: ReactNode;
  /** The button that does it. */
  action: string;
  run: () => Promise<unknown>;
}

/** Asks before what cannot be undone (docs/adr/0017, decision 6). The box names what it is about, and stays open until the answer is in. */
export function Confirm({ question, onClose }: { question: Question | null; onClose: () => void }) {
  // Kept while the box fades out, after the question itself is gone.
  const [last, setLast] = useState(question);
  if (question && question !== last) setLast(question);
  const shown = question ?? last;
  const { busy, error, run, reset } = useAction();
  const close = () => {
    reset();
    onClose();
  };
  return (
    <AlertDialog.Root open={question !== null} onOpenChange={(open) => !open && !busy && close()}>
      {shown && (
        <DialogBox className="w-[min(420px,calc(100vw-24px))] overflow-y-auto p-4">
          <AlertDialog.Title className="font-bold">{shown.title}</AlertDialog.Title>
          <AlertDialog.Description className="mt-2">{shown.text}</AlertDialog.Description>
          {error && (
            <p role="alert" className="mt-2 text-danger">
              {error}
            </p>
          )}
          <DialogActions>
            <Button disabled={busy} onClick={close}>
              キャンセル
            </Button>
            <Button variant="danger" disabled={busy} onClick={() => run(shown.run, close)}>
              {shown.action}
            </Button>
          </DialogActions>
        </DialogBox>
      )}
    </AlertDialog.Root>
  );
}
