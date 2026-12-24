import { Menu as Base } from "@base-ui/react/menu";
import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

export const Menu = Base.Root;
export const MenuTrigger = Base.Trigger;

export function MenuContent({ children, side = "top", align = "start" }: Pick<ComponentProps<typeof Base.Positioner>, "side" | "align" | "children">) {
  return (
    <Base.Portal>
      <Base.Positioner side={side} align={align} sideOffset={6} className="z-20">
        <Base.Popup className="min-w-52 rounded-lg border bg-background p-1 shadow-lg outline-none">{children}</Base.Popup>
      </Base.Positioner>
    </Base.Portal>
  );
}

export function MenuItem({ className, ...props }: ComponentProps<typeof Base.Item>) {
  return (
    <Base.Item
      className={cn("flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-md px-2.5 text-foreground no-underline outline-none data-highlighted:bg-selected md:min-h-8", className)}
      {...props}
    />
  );
}
