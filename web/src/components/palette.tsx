import { useNavigate } from "@tanstack/react-router";
import { type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState } from "react";
import { Dialog, DialogBox } from "@/components/ui/dialog";
import { cn } from "@/lib/cn";
import type { Screen } from "@/screens";

// ⌘K (Ctrl+K): search and go (docs/adr/0017, decision 6).

export interface Hit {
  key: string;
  icon: ReactNode;
  label: string;
  note?: string;
  go: () => void;
}

/** What a feature finds for the text. A hook, so that it reads through the app's queries. */
export type Find = (text: string, enabled: boolean) => { hits: Hit[]; busy: boolean };

export function Palette({ screens, useFind, open, onOpenChange }: { screens: Screen[]; useFind: Find; open: boolean; onOpenChange: (open: boolean) => void }) {
  useEffect(() => {
    const press = (event: globalThis.KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.isComposing) return;
      event.preventDefault();
      onOpenChange(true);
    };
    addEventListener("keydown", press);
    return () => removeEventListener("keydown", press);
  }, [onOpenChange]);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogBox aria-label="検索と移動">
        <Search screens={screens} useFind={useFind} close={() => onOpenChange(false)} />
      </DialogBox>
    </Dialog>
  );
}

function Search({ screens, useFind, close }: { screens: Screen[]; useFind: Find; close: () => void }) {
  const [text, setText] = useState("");
  const [at, setAt] = useState(0);
  const navigate = useNavigate();
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  const q = text.trim();
  const found = useFind(q, q !== "");
  const hits: Hit[] = [
    ...screens.filter((s) => s.label.toLowerCase().includes(q.toLowerCase())).map((s) => ({ key: s.path, icon: <s.icon aria-hidden size={15} />, label: s.label, note: "画面", go: () => void navigate({ to: s.path }) })),
    ...found.hits,
  ];
  const chosen = Math.min(at, hits.length - 1);
  useEffect(() => {
    // Braces: newer browsers return a promise here, which React would call as the cleanup.
    list.current?.querySelector("[aria-selected=true]")?.scrollIntoView?.({ block: "nearest" });
  }, [chosen]);
  const go = (hit: Hit | undefined) => {
    if (!hit) return;
    close();
    hit.go();
  };
  const press = (event: KeyboardEvent) => {
    // Enter that settles a Japanese conversion is not a choice.
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown") setAt(Math.min(chosen + 1, hits.length - 1));
    else if (event.key === "ArrowUp") setAt(Math.max(chosen - 1, 0));
    else if (event.key === "Enter") go(hits[chosen]);
    else return;
    event.preventDefault();
  };
  return (
    <>
      <input
        role="combobox"
        aria-label="検索と移動"
        aria-expanded
        aria-controls={id}
        aria-activedescendant={hits[chosen] && `${id}-${chosen}`}
        placeholder="トピック・リスト・画面を検索"
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          setAt(0);
        }}
        onKeyDown={press}
        className="h-12 flex-none border-b bg-background px-4 text-base outline-none placeholder:text-muted"
      />
      <ul ref={list} id={id} role="listbox" aria-label="候補" className="relative min-h-0 overflow-y-auto p-1">
        {hits.map((h, i) => (
          <li
            key={h.key}
            id={`${id}-${i}`}
            role="option"
            aria-selected={i === chosen}
            onMouseMove={() => setAt(i)}
            onClick={() => go(h)}
            className={cn("flex min-h-11 cursor-pointer items-center gap-2 rounded-md px-3 md:min-h-8", i === chosen && "bg-selected")}
          >
            <span className="flex-none text-muted">{h.icon}</span>
            <span className="min-w-0 flex-1 truncate">{h.label}</span>
            {h.note && <span className="max-w-40 flex-none truncate text-xs text-muted">{h.note}</span>}
          </li>
        ))}
      </ul>
      <p role="status" className="flex-none px-4 pb-2 text-xs text-muted empty:hidden">
        {found.busy ? "検索しています…" : hits.length === 0 ? "該当する項目はありません。" : ""}
      </p>
    </>
  );
}
