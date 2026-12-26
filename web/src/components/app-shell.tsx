import { Link } from "@tanstack/react-router";
import { Ellipsis, Search } from "lucide-react";
import { type ReactNode, useState } from "react";
import { AccountMenu } from "@/components/account-menu";
import { type Find, Palette } from "@/components/palette";
import { Tooltip, TooltipProvider } from "@/components/ui/tooltip";
import type { Me } from "@/lib/api";
import { cn } from "@/lib/cn";
import { type Screen, screensFor } from "@/screens";

const OPEN_KEY = "menu-open";

/** A strip of icons on the left of a wide screen (docs/adr/0017, decision 4), tabs at the bottom of a phone. */
export function AppShell({ me, useFind, children }: { me: Me; useFind: Find; children: ReactNode }) {
  const screens = screensFor(me);
  const [searching, setSearching] = useState(false);
  return (
    <TooltipProvider>
      <div className="flex min-h-dvh md:h-dvh">
        <Sidebar me={me} screens={screens} onSearch={() => setSearching(true)} />
        <main className="relative flex min-w-0 flex-1 flex-col pb-[calc(3.5rem+env(safe-area-inset-bottom))] md:overflow-clip md:pb-0">{children}</main>
        <Tabs me={me} screens={screens} />
        <Palette screens={screens} useFind={useFind} open={searching} onOpenChange={setSearching} />
      </div>
    </TooltipProvider>
  );
}

const SEARCH_KEYS = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl+K";

const itemClass = "flex h-[30px] items-center gap-2 rounded-md px-[7px] whitespace-nowrap text-foreground no-underline hover:bg-selected";

function Sidebar({ me, screens, onSearch }: { me: Me; screens: Screen[]; onSearch: () => void }) {
  const [open, setOpen] = useState(() => localStorage.getItem(OPEN_KEY) === "1");
  const toggle = () => {
    localStorage.setItem(OPEN_KEY, open ? "0" : "1");
    setOpen(!open);
  };
  return (
    <nav aria-label="メイン" className={cn("relative hidden flex-none flex-col gap-0.5 overflow-y-auto border-r bg-surface px-1.5 py-[7px] md:flex", open ? "w-48" : "w-11")}>
      <Tooltip label="メニューを広げる" disabled={open}>
        <button type="button" onClick={toggle} aria-expanded={open} aria-label="メニュー名の表示" className="mb-1 flex h-[30px] cursor-pointer items-center gap-2 px-[3px]">
          <span aria-hidden className="grid size-[25px] flex-none place-items-center rounded-md bg-brand font-bold text-white">H</span>
          {open && <span className="font-bold">Heddleway</span>}
        </button>
      </Tooltip>
      <Tooltip label={`検索と移動 ${SEARCH_KEYS}`} disabled={open}>
        <button type="button" onClick={onSearch} aria-label="検索と移動" className={cn(itemClass, "mb-1 w-full flex-none cursor-pointer")}>
          <Search aria-hidden size={17} className="flex-none" />
          {open && (
            <>
              検索
              <kbd className="ml-auto font-sans text-xs text-muted">{SEARCH_KEYS}</kbd>
            </>
          )}
        </button>
      </Tooltip>
      {screens.map((s, i) => (
        <div key={s.path} className={cn(i > 0 && screens[i - 1]!.section !== s.section && "mt-1.5 border-t pt-1.5")}>
          <Tooltip label={s.label} disabled={open}>
            <Link to={s.path} aria-label={s.label} className={itemClass} activeProps={{ className: "bg-selected font-bold text-primary" }}>
              <s.icon aria-hidden size={17} className="flex-none" />
              {open && s.label}
            </Link>
          </Tooltip>
        </div>
      ))}
      <div className="mt-auto">
        <AccountMenu
          me={me}
          trigger={
            <button type="button" aria-label="アカウント" className={cn(itemClass, "w-full cursor-pointer px-[3px]")}>
              <span aria-hidden className="grid size-[25px] flex-none place-items-center rounded-full bg-selected text-xs font-bold">{[...me.user.name][0]}</span>
              {open && <span className="truncate">{me.user.name}</span>}
            </button>
          }
        />
      </div>
    </nav>
  );
}

const tabClass = "flex h-14 min-w-0 flex-1 cursor-pointer flex-col items-center justify-center gap-0.5 text-[11px] text-muted no-underline";

function Tabs({ me, screens }: { me: Me; screens: Screen[] }) {
  return (
    <nav aria-label="タブ" className="fixed inset-x-0 bottom-0 z-10 flex border-t bg-background pb-[env(safe-area-inset-bottom)] md:hidden">
      {screens
        .filter((s) => s.section !== "管理")
        .map((s) => (
          <Link key={s.path} to={s.path} className={tabClass} activeProps={{ className: "font-bold text-primary" }}>
            <s.icon aria-hidden size={20} />
            {s.label}
          </Link>
        ))}
      <AccountMenu
        me={me}
        align="end"
        screens={screens.filter((s) => s.section === "管理")}
        trigger={
          <button type="button" className={tabClass}>
            <Ellipsis aria-hidden size={20} />
            その他
          </button>
        }
      />
    </nav>
  );
}
