import { Dialog as Base } from "@base-ui/react/dialog";
import { X } from "lucide-react";
import type { ComponentProps, ReactElement, ReactNode } from "react";
import { cn } from "@/lib/cn";

export const Dialog = Base.Root;

/** The dimmed page and the box over it. Its content names itself with a DialogTitle or `aria-label`. */
export function DialogBox({ className, ...props }: ComponentProps<typeof Base.Popup>) {
  return (
    <Base.Portal>
      <Base.Backdrop className="fixed inset-0 z-30 bg-black/40" />
      <Base.Popup className={cn("fixed top-[10vh] left-1/2 z-30 flex max-h-[80dvh] w-[min(560px,calc(100vw-24px))] -translate-x-1/2 flex-col overflow-hidden rounded-lg border bg-background shadow-xl outline-none", className)} {...props} />
    </Base.Portal>
  );
}

/** The box's top line: its name and a way out. */
export function DialogTop({ title }: { title: string }) {
  return (
    <div className="flex flex-none items-center border-b pl-4">
      <Base.Title className="flex-1 font-bold">{title}</Base.Title>
      <Base.Close aria-label="閉じる" className="grid size-11 cursor-pointer place-items-center text-muted">
        <X aria-hidden size={16} />
      </Base.Close>
    </div>
  );
}

export const DialogBody = ({ children }: { children: ReactNode }) => <div className="relative min-h-0 overflow-y-auto px-4 py-3">{children}</div>;

/** The buttons at the end of a box. */
export const DialogActions = ({ children }: { children: ReactNode }) => <div className="mt-4 flex flex-wrap justify-end gap-2">{children}</div>;

/** A button that opens a box with a title, something to read, and a way out. */
export function InfoDialog({ trigger, title, children }: { trigger: ReactElement; title: string; children: ReactNode }) {
  return (
    <Dialog>
      <Base.Trigger render={trigger} />
      <DialogBox>
        <DialogTop title={title} />
        <DialogBody>{children}</DialogBody>
      </DialogBox>
    </Dialog>
  );
}
