import type { ReactNode } from "react";

/** A short message in the middle of an otherwise empty screen, with what to do next. */
export function Message({ children, action }: { children: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-16 text-center">
      <p className="text-muted">{children}</p>
      {action}
    </div>
  );
}
