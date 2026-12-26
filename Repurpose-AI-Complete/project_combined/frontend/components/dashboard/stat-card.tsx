"use client";
import { cn } from "@/lib/utils";
import { ArrowUpRight, ArrowDownRight, LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";

export function StatCard({
  label,
  value,
  delta,
  trend = "up",
  icon: Icon,
}: {
  label: string;
  value: string;
  delta?: string;
  trend?: "up" | "down";
  icon?: LucideIcon;
  gradient?: string;
  index?: number;
}) {
  return (
    <Card className="p-4 transition-colors duration-150 hover:border-foreground/20">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">
          {label}
        </span>
        {Icon && (
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-secondary text-muted-foreground">
            <Icon className="h-3.5 w-3.5 stroke-[1.6]" />
          </span>
        )}
      </div>
      <div className="mt-3 flex items-baseline justify-between gap-2">
        <p className="font-display text-2xl font-semibold tracking-tight text-foreground tabular-nums sm:text-[26px]">
          {value}
        </p>
        {delta && (
          <span
            className={cn(
              "inline-flex items-center gap-0.5 text-[11px] font-medium tabular-nums",
              trend === "up" ? "text-success" : "text-destructive"
            )}
          >
            {trend === "up" ? (
              <ArrowUpRight className="h-3 w-3 stroke-[1.8]" />
            ) : (
              <ArrowDownRight className="h-3 w-3 stroke-[1.8]" />
            )}
            {delta}
          </span>
        )}
      </div>
    </Card>
  );
}
