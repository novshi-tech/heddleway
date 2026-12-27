import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

// How screens scroll (docs/adr/0017, decision 4). From `md` up the app is as tall as the window and
// the page itself never scrolls: a screen keeps its header in place and what is under it scrolls in
// panes. On a phone the page scrolls as a whole, and a pane is only a box.

/** A screen: its header and notes, then a Pane (or a row of them) that takes the rest of the window. */
export const Screen = ({ className, ...props }: ComponentProps<"div">) => <div className={cn("flex flex-1 flex-col md:min-h-0", className)} {...props} />;

/**
 * What scrolls. `relative` keeps absolutely positioned content (`sr-only` text, for one) inside:
 * without it, it counts toward the height of the page.
 */
export const Pane = ({ className, ...props }: ComponentProps<"div">) => <div data-pane className={cn("relative min-w-0 flex-1 md:min-h-0 md:overflow-y-auto", className)} {...props} />;
