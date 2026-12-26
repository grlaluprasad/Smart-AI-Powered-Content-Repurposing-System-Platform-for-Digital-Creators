"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { AnimatePresence, motion } from "framer-motion";
import { X } from "lucide-react";
import { useAppStore } from "@/store/useAppStore";
import { NAV_ITEMS, NAV_ITEMS_BOTTOM } from "@/lib/constants";
import { Logo } from "@/components/shared/logo";
import { cn } from "@/lib/utils";
import {
  LayoutDashboard, Sparkles, UploadCloud, FileText, Workflow, Clapperboard, Scissors, Image as ImageIcon,
  LayoutTemplate, FolderOpen, BarChart3, History, Crown, CreditCard, Settings, ShieldCheck, Send, Instagram,
} from "lucide-react";

const ICONS: Record<string, any> = {
  LayoutDashboard, Sparkles, UploadCloud, FileText, Workflow, Clapperboard, Scissors, ImageIcon,
  LayoutTemplate, FolderOpen, BarChart3, History, Crown, CreditCard, Settings, ShieldCheck, Send, Instagram,
};

export function MobileNav() {
  const { mobileNavOpen, setMobileNavOpen, user } = useAppStore();
  const pathname = usePathname();
  const bottomFiltered = NAV_ITEMS_BOTTOM.filter((item) => item.href !== "/admin" || user.isAdmin);
  const all = [...NAV_ITEMS, ...bottomFiltered];

  return (
    <AnimatePresence>
      {mobileNavOpen && (
        <>
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-40 bg-black/60 backdrop-blur-sm lg:hidden"
            onClick={() => setMobileNavOpen(false)}
          />
          <motion.div
            initial={{ x: "-100%" }}
            animate={{ x: 0 }}
            exit={{ x: "-100%" }}
            transition={{ duration: 0.25, ease: [0.22, 1, 0.36, 1] }}
            className="fixed left-0 top-0 z-50 h-screen w-[80%] max-w-[280px] border-r border-border bg-card p-4 lg:hidden flex flex-col justify-between"
          >
            <div>
              <div className="flex h-12 items-center justify-between border-b border-border pb-3">
                <Logo />
                <button
                  onClick={() => setMobileNavOpen(false)}
                  className="rounded-md p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
                  aria-label="Close menu"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <nav className="space-y-0.5 overflow-y-auto pt-4">
                {all.map((item) => {
                  const Icon = ICONS[item.icon];
                  const active = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      onClick={() => setMobileNavOpen(false)}
                      className={cn(
                        "flex h-9 items-center gap-2.5 rounded-md px-2.5 text-xs font-medium transition-colors",
                        active
                          ? "bg-secondary text-foreground"
                          : "text-muted-foreground hover:bg-secondary/60 hover:text-foreground"
                      )}
                    >
                      <Icon className="h-4 w-4 stroke-[1.5]" />
                      <span>{item.label}</span>
                    </Link>
                  );
                })}
              </nav>
            </div>
            <div className="border-t border-border pt-3 text-[11px] text-muted-foreground">
              Repurpose.ai Studio
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
