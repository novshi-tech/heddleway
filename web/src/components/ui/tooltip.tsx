import { Tooltip as Base } from "@base-ui/react/tooltip";
import type { ReactElement, ReactNode } from "react";

export const TooltipProvider = Base.Provider;

/** Names an icon-only control for people who look at it; the control still carries its own accessible name. */
export function Tooltip({ label, disabled, children }: { label: ReactNode; disabled?: boolean; children: ReactElement }) {
  return (
    <Base.Root disabled={disabled}>
      <Base.Trigger render={children} />
      <Base.Portal>
        <Base.Positioner side="right" sideOffset={8} className="z-20">
          <Base.Popup className="rounded-md bg-foreground px-2 py-1 text-xs text-background">{label}</Base.Popup>
        </Base.Positioner>
      </Base.Portal>
    </Base.Root>
  );
}
