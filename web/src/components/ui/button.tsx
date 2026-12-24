import { cva, type VariantProps } from "class-variance-authority";
import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

// 28px on a wide screen, 44px where a finger presses it.
export const buttonVariants = cva(
  "inline-flex h-11 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border px-4 text-sm font-semibold no-underline disabled:opacity-50 md:h-7 md:px-3 md:text-xs",
  {
    variants: {
      variant: {
        primary: "border-primary bg-primary text-primary-foreground hover:opacity-90",
        secondary: "border-input bg-background text-foreground hover:bg-surface",
        danger: "border-danger bg-background text-danger hover:bg-surface",
      },
    },
    defaultVariants: { variant: "secondary" },
  },
);

export function Button({ variant, className, ...props }: ComponentProps<"button"> & VariantProps<typeof buttonVariants>) {
  return <button type="button" className={cn(buttonVariants({ variant }), className)} {...props} />;
}
