import { RefreshCw } from "lucide-react";
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { shortWhen } from "@/lib/format";

/** The one line at the top of a screen: its title, then its search, filters and actions. */
export function ScreenHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex min-h-11 flex-none flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b px-3 py-1.5">
      <h1 className="text-[15px] font-bold">{title}</h1>
      {children}
    </header>
  );
}

/** At the end of the line: how old the data is, and reading it again. */
export function Refresh({ at, busy, onClick }: { at: string | undefined; busy: boolean; onClick: () => void }) {
  return (
    <>
      <span className="ml-auto text-xs text-muted">{at && `最終更新 ${shortWhen(at)}`}</span>
      <button type="button" aria-label="再読み込み" onClick={onClick} className="-m-2 grid size-11 cursor-pointer place-items-center rounded-md text-muted hover:bg-surface md:m-0 md:size-7">
        <RefreshCw aria-hidden size={15} className={cn(busy && "animate-spin")} />
      </button>
    </>
  );
}
