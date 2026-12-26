"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  LayoutDashboard, Sparkles, UploadCloud, FileText, Workflow, Clapperboard, Scissors, Image as ImageIcon,
  LayoutTemplate, FolderOpen, BarChart3, History, Crown, CreditCard, Settings,
  ShieldCheck, ChevronsLeft, Send, Instagram,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { Logo } from "@/components/shared/logo";
import { useAppStore } from "@/store/useAppStore";
import { NAV_ITEMS, NAV_ITEMS_BOTTOM } from "@/lib/constants";

const ICONS: Record<string, any> = {
  LayoutDashboard, Sparkles, UploadCloud, FileText, Workflow, Clapperboard, Scissors, ImageIcon,
  LayoutTemplate, FolderOpen, BarChart3, History, Crown, CreditCard, Settings, ShieldCheck, Send, Instagram,
};

function NavLink({ item, collapsed }: { item: { label: string; href: string; icon: string }; collapsed: boolean }) {
  const pathname = usePathname();
  const active = pathname === item.href;
  const Icon = ICONS[item.icon];
  return (
    <Link
      href={item.href}
      className={cn(
        "group relative flex h-9 items-center gap-2.5 rounded-lg px-3 text-xs font-medium transition-colors duration-150 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
        active
          ? "bg-primary text-primary-foreground"
          : "text-muted-foreground hover:bg-secondary hover:text-foreground"
      )}
    >
      <Icon className={cn("h-4 w-4 shrink-0 stroke-[1.6]", active ? "text-primary-foreground" : "text-muted-foreground group-hover:text-foreground")} />
      {!collapsed && <span className="truncate">{item.label}</span>}
      {collapsed && (
        <span className="pointer-events-none absolute left-full z-50 ml-2 whitespace-nowrap rounded-md border border-border bg-card px-2 py-1 text-xs text-foreground opacity-0 shadow-sm transition-opacity group-hover:opacity-100">
          {item.label}
        </span>
      )}
    </Link>
  );
}

export function Sidebar() {
  const { sidebarCollapsed, toggleSidebar, user } = useAppStore();

  return (
    <aside
      className={cn(
        "sticky top-0 hidden h-screen shrink-0 flex-col border-r border-border bg-card transition-[width] duration-150 lg:flex",
        sidebarCollapsed ? "w-[68px]" : "w-[240px]"
      )}
    >
      <div className={cn("flex h-14 items-center justify-between border-b border-border px-4", sidebarCollapsed && "justify-center px-0")}>
        <Link href="/" className="focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring rounded-md">
          <Logo showWordmark={!sidebarCollapsed} />
        </Link>
        {!sidebarCollapsed && (
          <span className="inline-flex items-center gap-1.5 rounded-md border border-border bg-secondary/60 px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            local
          </span>
        )}
      </div>

      <nav className="no-scrollbar flex-1 space-y-6 overflow-y-auto px-3 py-4">
        <div className="space-y-1">
          {!sidebarCollapsed && (
            <p className="px-3 pb-1 text-xs font-medium text-muted-foreground">Workspace</p>
          )}
          <div className="space-y-1">
            {NAV_ITEMS.map((item) => (
              <NavLink key={item.href} item={item} collapsed={sidebarCollapsed} />
            ))}
          </div>
        </div>

        <div className="space-y-1 border-t border-border pt-4">
          {!sidebarCollapsed && (
            <p className="px-3 pb-1 text-xs font-medium text-muted-foreground">Studio &amp; Settings</p>
          )}
          <div className="space-y-1">
            {NAV_ITEMS_BOTTOM.map((item) => {
              if (item.href === "/admin" && !user.isAdmin) {
                return null;
              }
              return <NavLink key={item.href} item={item} collapsed={sidebarCollapsed} />;
            })}
          </div>
        </div>
      </nav>

      <button
        type="button"
        onClick={toggleSidebar}
        className="flex h-11 items-center justify-center gap-2 border-t border-border text-xs text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <ChevronsLeft className={cn("h-4 w-4 stroke-[1.6] transition-transform", sidebarCollapsed && "rotate-180")} />
        {!sidebarCollapsed && <span>Collapse</span>}
      </button>
    </aside>
  );
}
