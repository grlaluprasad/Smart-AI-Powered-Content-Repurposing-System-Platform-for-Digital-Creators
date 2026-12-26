"use client";
import { useState, useEffect, useRef, useMemo } from "react";
import { useRouter } from "next/navigation";
import { Menu, Search, Plus, ArrowRight, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import { useAppStore } from "@/store/useAppStore";
import { NAV_ITEMS, NAV_ITEMS_BOTTOM } from "@/lib/constants";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import Link from "next/link";

interface SearchEntry {
  label: string;
  href: string;
  group: string;
  keywords: string;
}

export function Topbar() {
  const { setMobileNavOpen, user } = useAppStore();
  const router = useRouter();
  const [query, setQuery] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const searchEntries = useMemo<SearchEntry[]>(() => {
    const workspace: SearchEntry[] = NAV_ITEMS.map((item) => ({
      label: item.label,
      href: item.href,
      group: "Workspace",
      keywords: `${item.label} ${item.href.replace("/", "")}`.toLowerCase(),
    }));
    const bottom: SearchEntry[] = NAV_ITEMS_BOTTOM.filter(
      (item) => item.href !== "/admin" || user.isAdmin
    ).map((item) => ({
      label: item.label,
      href: item.href,
      group: "System",
      keywords: `${item.label} ${item.href.replace("/", "")}`.toLowerCase(),
    }));
    return [
      ...workspace,
      ...bottom,
      { label: "Profile", href: "/profile", group: "Account", keywords: "profile account avatar" },
    ];
  }, [user.isAdmin]);

  const filteredResults = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return searchEntries.slice(0, 8);
    return searchEntries.filter(
      (item) => item.label.toLowerCase().includes(q) || item.keywords.includes(q)
    );
  }, [query, searchEntries]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const handleGlobalKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        setIsOpen(true);
      } else if (e.key === "Escape") {
        setIsOpen(false);
        inputRef.current?.blur();
      }
    };
    window.addEventListener("keydown", handleGlobalKey);
    return () => window.removeEventListener("keydown", handleGlobalKey);
  }, []);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setIsOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const navigateTo = (href: string) => {
    setIsOpen(false);
    setQuery("");
    inputRef.current?.blur();
    router.push(href);
  };

  return (
    <header className="sticky top-0 z-30 flex h-14 items-center gap-3 border-b border-border bg-card px-4 sm:px-6">
      <button
        type="button"
        className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground lg:hidden"
        onClick={() => setMobileNavOpen(true)}
        aria-label="Open menu"
      >
        <Menu className="h-5 w-5 stroke-[1.6]" />
      </button>

      <div ref={containerRef} className="relative hidden max-w-sm flex-1 md:block">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 stroke-[1.6] text-muted-foreground" aria-hidden="true" />
        <Input
          ref={inputRef}
          id="workspace-search"
          name="workspace-search"
          type="search"
          autoComplete="off"
          aria-label="Search workspace"
          aria-expanded={isOpen}
          aria-controls="workspace-search-results"
          placeholder="Search workspace"
          value={query}
          onFocus={() => setIsOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setIsOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setIsOpen(true);
              setActiveIndex((prev) => Math.min(prev + 1, Math.max(filteredResults.length - 1, 0)));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActiveIndex((prev) => Math.max(prev - 1, 0));
            } else if (e.key === "Enter" && filteredResults[activeIndex]) {
              e.preventDefault();
              navigateTo(filteredResults[activeIndex].href);
            }
          }}
          className="h-8 rounded-md border-border bg-secondary/50 pl-9 pr-12 text-xs focus-visible:bg-background"
        />
        {query ? (
          <button
            type="button"
            aria-label="Clear search"
            onClick={() => {
              setQuery("");
              inputRef.current?.focus();
            }}
            className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        ) : (
          <span className="keycap pointer-events-none absolute right-2 top-1/2 -translate-y-1/2">⌘K</span>
        )}

        {isOpen && (
          <div
            id="workspace-search-results"
            role="listbox"
            aria-label="Workspace search results"
            className="absolute left-0 right-0 top-10 z-50 max-h-72 overflow-y-auto rounded-lg border border-border bg-card p-1.5 shadow-lg"
          >
            {filteredResults.length === 0 ? (
              <p className="px-2.5 py-4 text-center text-xs text-muted-foreground">
                No pages match &ldquo;{query}&rdquo;
              </p>
            ) : (
              filteredResults.map((item, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <button
                    key={item.href}
                    type="button"
                    role="option"
                    aria-selected={isActive}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => navigateTo(item.href)}
                    className={`flex w-full items-center justify-between rounded-md px-2.5 py-2 text-left text-xs transition-colors ${
                      isActive
                        ? "bg-secondary text-foreground font-medium"
                        : "text-foreground/85 hover:bg-secondary/60"
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <span>{item.label}</span>
                      <span className="text-[11px] text-muted-foreground">{item.group}</span>
                    </span>
                    <ArrowRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      <div className="flex flex-1 items-center justify-end gap-2">
        <Button size="sm" variant="outline" className="hidden h-8 gap-1.5 rounded-md text-xs md:inline-flex" asChild>
          <Link href="/video-editor">Video Editor</Link>
        </Button>
        <Button size="sm" className="hidden h-8 gap-1.5 rounded-md text-xs sm:inline-flex" asChild>
          <Link href="/generate">
            <Plus className="h-3.5 w-3.5 stroke-[1.6]" /> New content
          </Link>
        </Button>
        <ThemeToggle />
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              aria-label="Account menu"
              className="rounded-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            >
              <Avatar className="h-8 w-8 cursor-pointer border border-border">
                <AvatarFallback className="text-xs font-medium">
                  {user.name.split(" ").map((n) => n[0]).join("")}
                </AvatarFallback>
              </Avatar>
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56 rounded-lg border border-border bg-card p-1 shadow-sm">
            <DropdownMenuLabel className="px-2 py-1.5">
              <p className="text-xs font-medium text-foreground">{user.name}</p>
              <p className="truncate text-[11px] font-normal text-muted-foreground">{user.email}</p>
            </DropdownMenuLabel>
            <DropdownMenuSeparator className="bg-border" />
            <DropdownMenuItem asChild className="rounded-md text-xs">
              <Link href="/profile">Profile</Link>
            </DropdownMenuItem>
            <DropdownMenuItem asChild className="rounded-md text-xs">
              <Link href="/settings">Settings</Link>
            </DropdownMenuItem>
            <DropdownMenuSeparator className="bg-border" />
            <DropdownMenuItem
              onClick={() => {
                if (typeof window !== "undefined") {
                  localStorage.removeItem("access_token");
                }
                router.push("/login");
              }}
              className="rounded-md text-xs text-destructive focus:text-destructive cursor-pointer"
            >
              Log out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
