"use client";
import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap text-sm font-medium transition-[background-color,color,border-color,box-shadow,transform] duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-background disabled:pointer-events-none disabled:opacity-40 active:scale-[0.98]",
  {
    variants: {
      variant: {
        default:
          "leaf-radius-sm bg-primary text-primary-foreground shadow-sm hover:opacity-90",
        secondary:
          "rounded-lg bg-secondary text-secondary-foreground hover:bg-muted border border-border",
        outline:
          "leaf-radius-sm border border-primary/30 bg-card hover:bg-secondary hover:border-primary/50 text-foreground",
        ghost:
          "rounded-lg hover:bg-secondary text-muted-foreground hover:text-foreground",
        destructive:
          "rounded-lg bg-destructive text-destructive-foreground hover:bg-destructive/90 shadow-sm",
        glass:
          "rounded-lg bg-card/80 backdrop-blur-md text-foreground hover:bg-secondary border border-border",
        link:
          "text-primary underline-offset-4 hover:underline p-0 h-auto",
      },
      size: {
        default: "h-9 px-4 py-2",
        sm: "h-8 px-3 text-xs",
        lg: "h-11 px-6 text-sm",
        icon: "h-9 w-9 shrink-0 rounded-lg",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
