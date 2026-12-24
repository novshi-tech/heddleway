import type { ReactNode } from "react";

/** The one line at the top of a screen: its title, then its search, filters and actions. */
export function ScreenHeader({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <header className="flex min-h-11 flex-wrap items-center gap-x-2.5 gap-y-1.5 border-b px-3 py-1.5">
      <h1 className="text-[15px] font-bold">{title}</h1>
      {children}
    </header>
  );
}
