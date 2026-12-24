import { useState } from "react";
import { Button } from "@/components/ui/button";

/** Something to paste elsewhere, with a button that copies it. */
export function CopyText({ label, text, hideLabel }: { label: string; text: string; hideLabel?: boolean }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Not allowed to: the text is there to select.
    }
  };
  return (
    <div className="min-w-0">
      {!hideLabel && <p className="mb-1 text-xs text-muted">{label}</p>}
      <div className="flex min-w-0 items-center gap-1.5">
        <code className="min-w-0 flex-1 overflow-x-auto rounded-md border bg-surface px-2 py-1 text-xs whitespace-pre select-all">{text}</code>
        <Button onClick={copy} aria-label={`${label}をコピー`}>
          <span aria-live="polite">{copied ? "コピー済み" : "コピー"}</span>
        </Button>
      </div>
    </div>
  );
}
