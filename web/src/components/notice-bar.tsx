import type { Notice } from "@/lib/writes";

/** What the last operation did, with a way back while there is one. */
export function NoticeBar({ notice, onUndo, onClose }: { notice: Notice | null; onUndo: () => void; onClose: () => void }) {
  const button = "h-11 flex-none cursor-pointer px-3 font-bold text-background underline-offset-2 hover:underline md:h-8";
  return (
    <div role="status" className="pointer-events-none fixed inset-x-3 bottom-[calc(4.25rem+env(safe-area-inset-bottom))] z-30 flex justify-center md:bottom-4">
      {notice && (
        <div className="pointer-events-auto flex max-w-full items-center rounded-lg bg-foreground py-0.5 pl-3.5 text-background shadow-lg">
          <span className="min-w-0 py-1.5">{notice.text}</span>
          {notice.undoable && (
            <button type="button" className={button} onClick={onUndo}>
              元に戻す
            </button>
          )}
          {notice.signIn && (
            <a className={`${button} grid place-items-center`} href={`/login?next=${encodeURIComponent(location.pathname + location.search)}`}>
              サインイン
            </a>
          )}
          <button type="button" className={button} onClick={onClose}>
            閉じる
          </button>
        </div>
      )}
    </div>
  );
}
