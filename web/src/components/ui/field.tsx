import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

// 28px on a wide screen, 44px where a finger presses it. 16px text on a phone keeps iOS from zooming in.
const field = "h-11 min-w-0 rounded-md border border-input bg-background px-2.5 text-base text-foreground placeholder:text-muted md:h-7 md:px-2 md:text-xs";

export function Input({ className, ...props }: ComponentProps<"input">) {
  return <input className={cn(field, className)} {...props} />;
}

export function Select({ className, ...props }: ComponentProps<"select">) {
  return <select className={cn(field, className)} {...props} />;
}

/** The label is the pressable area, so that a small box is easy to hit. */
export function Check({ label, className, ...props }: { label: string } & Omit<ComponentProps<"input">, "type">) {
  return (
    <label className={cn("grid flex-none cursor-pointer place-items-center", className)}>
      <input type="checkbox" aria-label={label} className="size-4 accent-primary md:size-3.5" {...props} />
    </label>
  );
}
