"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useEffect, useRef, useCallback } from "react";
import {
  motion,
  AnimatePresence,
  useScroll,
  useTransform,
  useInView,
  useReducedMotion,
  useMotionValueEvent,
} from "framer-motion";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useAppStore } from "@/store/useAppStore";
import { authApi, userApi, extractApiErrorMessage } from "@/lib/api";
import { RepurposeIntro } from "@/components/landing/repurpose-intro";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import {
  Check,
  Play,
  Pause,
  Menu,
  X,
  ArrowUpRight,
  Film,
  Sparkles,
  Heart,
  ThumbsUp,
  MessageCircle,
  CheckCircle2,
  Video,
  Scissors,
  Wand2,
  Instagram,
  Linkedin,
  Youtube,
  Twitter,
  Eye,
  EyeOff,
  LogOut,
} from "lucide-react";

/* ==================== PALETTE & DATA ==================== */

const WINE = "#B84A2D";
const WINE_LIGHT = "#D46B4C";
const LEAF_RADIUS = "rounded-tl-[26px] rounded-bl-[26px] rounded-tr-[26px] rounded-br-[8px]";

const NAV_LINKS = [
  { label: "ABOUT", href: "#about" },
  { label: "WORK", href: "#work" },
  { label: "SERVICES", href: "#services" },
  { label: "PROCESS", href: "#process" },
  { label: "CONTACT", href: "#contact" },
];

const CHAPTER_IDS = ["hero", "work", "about", "services", "process", "testimonial", "pricing", "contact"];

const SHOWCASE_REELS = [
  {
    id: "reel-1",
    title: "Wildlife Cut",
    genre: "Documentary",
    src: "/videos/lion_flow.webm",
    meta: "16:9 · 24 FPS · Graded",
    href: "/video-editor",
    rotateY: 16,
    translateY: 36,
    scale: 0.92,
  },
  {
    id: "reel-2",
    title: "Forest Mood",
    genre: "Cinematic",
    src: "/videos/forest_flow.webm",
    meta: "9:16 · LUT Teal",
    href: "/video-editor",
    rotateY: 8,
    translateY: 14,
    scale: 0.96,
  },
  {
    id: "reel-3",
    title: "Ocean Motion",
    genre: "Hero Reel",
    src: "/videos/ocean_flow.webm",
    meta: "9:16 · 60 FPS · Captions",
    href: "/video-editor",
    rotateY: 0,
    translateY: 0,
    scale: 1.04,
  },
  {
    id: "reel-4",
    title: "Nature Flow",
    genre: "Travel Cut",
    src: "/videos/nature_flow.webm",
    meta: "1:1 · Speed Curve",
    href: "/video-editor",
    rotateY: -8,
    translateY: 14,
    scale: 0.96,
  },
  {
    id: "reel-5",
    title: "Studio Master",
    genre: "Social Reel",
    src: "/videos/lion_flow.webm",
    meta: "9:16 · Auto Cut",
    href: "/upload",
    rotateY: -16,
    translateY: 36,
    scale: 0.92,
  },
];

const SERVICES = [
  {
    title: "Video Editor",
    subtitle: "CapCut-grade timeline, transitions, speed curves, chroma key, and live canvas preview.",
    href: "/video-editor",
    video: "/videos/ocean_flow.webm",
    tag: "Multi-Track NLE",
  },
  {
    title: "Video Summarizer",
    subtitle: "Local Faster-Whisper transcripts and Ollama Qwen chapter breakdowns with zero API bills.",
    href: "/video-summarizer",
    video: "/videos/forest_flow.webm",
    tag: "Local AI",
  },
  {
    title: "Shorts Clipper",
    subtitle: "Condense long lectures and interviews into frame-accurate 9:16 vertical cuts.",
    href: "/upload",
    video: "/videos/lion_flow.webm",
    tag: "9:16 Reframe",
  },
  {
    title: "Content Studio",
    subtitle: "Turn one master transcript into platform-ready posts for YouTube, Reels, LinkedIn, and X.",
    href: "/generate",
    video: "/videos/nature_flow.webm",
    tag: "Multi-Platform",
  },
];

const PROCESS_STEPS = [
  { num: "1", title: "Brief & Upload", desc: "Drop a local video, audio file, or paste a public YouTube link directly into your workspace." },
  { num: "2", title: "Transcribe", desc: "Faster-Whisper indexes every sentence locally with word-level timestamps and language detection." },
  { num: "3", title: "Edit & Style", desc: "Cut dead air, apply speed ramps, transitions, chroma key cutout, stickers, and animated captions." },
  { num: "4", title: "Summarize", desc: "Local Ollama builds structured chapters, highlights, action items, and platform copy." },
  { num: "5", title: "Deliver", desc: "Export 9:16 vertical reels, MP4 masters, SRT captions, TXT notes, and PDF summaries." },
];

const PRICING_TIERS = [
  {
    id: "free",
    name: "Local Free",
    price: "$0.00",
    period: "/ Always",
    tagline: "Full local studio on your own machine",
    features: [
      "Local Faster-Whisper transcription",
      "Ollama Qwen 2.5 video summarization",
      "CapCut-grade multi-track Video Editor",
      "Transitions, speed curves & keyframes",
      "Chroma key cutout & sticker overlays",
      "9:16, 16:9 & 1:1 smart reframing",
      "Zero external API billing required",
    ],
    ctaHref: "/video-editor",
    ctaLabel: "Open Studio Free",
  },
  {
    id: "pro",
    name: "Creator Pro",
    price: "$19.00",
    period: "/ Month",
    tagline: "For daily YouTube & Reels creators",
    features: [
      "Everything in Local Free",
      "Batch Shorts clipping queue",
      "Saved cloud project backups",
      "Custom brand LUTs & caption presets",
      "Priority GPU render profiles",
      "Multi-language subtitle exports",
      "Dedicated creator workflow templates",
    ],
    ctaHref: "/register",
    ctaLabel: "Start Creator Pro",
  },
  {
    id: "studio",
    name: "Studio Team",
    price: "$49.00",
    period: "/ Month",
    tagline: "For agencies & post-production teams",
    features: [
      "Everything in Creator Pro",
      "Shared workspace & asset library",
      "Role-based review & approval links",
      "Custom watermark & lower-third kits",
      "Multi-platform publishing calendar",
      "Analytics & output audit dashboard",
      "Priority support & custom integrations",
    ],
    ctaHref: "/register",
    ctaLabel: "Launch Studio Team",
  },
];

const TOOL_CONSTELLATION = [
  { label: "Pr", bg: "#2B1442", color: "#E9A8FF", x: "-38%", y: "-26%", delay: 0 },
  { label: "Ae", bg: "#1B1638", color: "#A5A6FF", x: "36%", y: "-30%", delay: 0.4 },
  { label: "CC", bg: "#111113", color: "#FFFFFF", x: "-46%", y: "4%", delay: 0.8 },
  { label: "FF", bg: "#162A1D", color: "#6EE7A0", x: "45%", y: "8%", delay: 0.2 },
  { label: "9:16", bg: "#B84A2D", color: "#FBF0EA", x: "-34%", y: "34%", delay: 0.6 },
  { label: "LUT", bg: "#3A2212", color: "#F5B883", x: "33%", y: "36%", delay: 1.0 },
  { label: "SRT", bg: "#1E293B", color: "#93C5FD", x: "-14%", y: "-42%", delay: 0.5 },
  { label: "AI", bg: "#6E2B19", color: "#F5D5C8", x: "18%", y: "-40%", delay: 0.9 },
  { label: "4K", bg: "#18181B", color: "#F59E0B", x: "0%", y: "34%", delay: 0.3 },
];

const PROOF_CHIPS = [
  { label: "Project Completed", icon: CheckCircle2 },
  { label: "Video delivered", icon: Video },
  { label: "Timeline synced", icon: Scissors },
  { label: "Effects rendered", icon: Wand2 },
];

const MARQUEE_ITEMS = [
  "Multi-track NLE",
  "Faster-Whisper STT",
  "Ollama Qwen 2.5",
  "9:16 Smart Reframe",
  "Chroma Key Cutout",
  "Speed Curves & Keyframes",
  "Animated SRT Captions",
  "Zero API Billing",
  "100% Local & Private",
];

/* ==================== HELPERS ==================== */

function WatermarkHeading({ word, className = "" }: { word: string; className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={`pointer-events-none select-none overflow-hidden text-center leading-none ${className}`}
    >
      <span className="font-display block text-[19vw] font-semibold uppercase tracking-[-0.04em] text-[#B84A2D]/[0.16] dark:text-[#DF7457]/[0.14] sm:text-[15vw] lg:text-[13.5rem]">
        {word}
      </span>
    </div>
  );
}

function AnimatedCounter({ target, suffix = "+" }: { target: number; suffix?: string }) {
  const ref = useRef<HTMLSpanElement | null>(null);
  const inView = useInView(ref, { once: true, amount: 0.5 });
  const prefersReduced = useReducedMotion();
  const [value, setValue] = useState(0);

  useEffect(() => {
    if (!inView) return;
    if (prefersReduced) {
      setValue(target);
      return;
    }
    const duration = 1100;
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      setValue(Math.round(target * eased));
      if (t < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [inView, target, prefersReduced]);

  return (
    <span ref={ref} className="tabular-nums">
      {value}
      {suffix}
    </span>
  );
}

function StudioMark({ className = "h-7 w-7" }: { className?: string }) {
  return (
    <svg viewBox="0 0 36 36" fill="none" className={className} aria-hidden="true">
      <rect x="2" y="4" width="32" height="28" rx="9" fill={WINE} />
      <rect x="8" y="9.5" width="4" height="4" rx="1" fill="#FBF6F0" fillOpacity="0.85" />
      <rect x="8" y="16" width="4" height="4" rx="1" fill="#FBF6F0" fillOpacity="0.85" />
      <rect x="8" y="22.5" width="4" height="4" rx="1" fill="#FBF6F0" fillOpacity="0.85" />
      <path d="M16 11.5L26 18L16 24.5V11.5Z" fill="#FBF6F0" />
    </svg>
  );
}

/* ==================== MAIN COMPONENT ==================== */

export function RivokStudioLanding() {
  const router = useRouter();
  const { toast } = useToast();
  const prefersReduced = useReducedMotion();
  const { user, setUser, addRegisteredUser, logout } = useAppStore();

  const [mounted, setMounted] = useState(false);
  const [introDone, setIntroDone] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const handleIntroComplete = useCallback(() => setIntroDone(true), []);
  const [activeTierId, setActiveTierId] = useState<string>("free");
  const [motionPlaying, setMotionPlaying] = useState(true);
  const [autoFilmTour, setAutoFilmTour] = useState(false);
  const [activeChapter, setActiveChapter] = useState(0);
  const [previewReel, setPreviewReel] = useState<(typeof SHOWCASE_REELS)[number] | null>(null);

  // Auth Dialog State
  const [authOpen, setAuthOpen] = useState(false);
  const [authTab, setAuthTab] = useState<"login" | "register">("login");
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [loginEmail, setLoginEmail] = useState("");
  const [loginPassword, setLoginPassword] = useState("");
  const [regName, setRegName] = useState("");
  const [regEmail, setRegEmail] = useState("");
  const [regPassword, setRegPassword] = useState("");

  const videoRefs = useRef<(HTMLVideoElement | null)[]>([]);
  const tourRef = useRef<number | null>(null);
  const aboutRef = useRef<HTMLElement | null>(null);

  // Scroll-linked parallax for About floating thumbnails
  const { scrollYProgress: aboutProgress } = useScroll({
    target: aboutRef,
    offset: ["start end", "end start"],
  });
  const leftThumbY = useTransform(aboutProgress, [0, 1], [34, -34]);
  const rightThumbY = useTransform(aboutProgress, [0, 1], [-28, 36]);

  // Global scroll progress for film-reel chapter tracking & hero parallax
  const { scrollYProgress: pageProgress } = useScroll();
  const heroY = useTransform(pageProgress, [0, 0.18], [0, -48]);
  const heroOpacity = useTransform(pageProgress, [0, 0.18], [1, 0.35]);
  useMotionValueEvent(pageProgress, "change", (v) => {
    const idx = Math.min(CHAPTER_IDS.length - 1, Math.max(0, Math.round(v * (CHAPTER_IDS.length - 1))));
    setActiveChapter(idx);
  });

  useEffect(() => {
    setMounted(true);
  }, []);

  // WCAG 2.2.2 Pause/Play control for looping reels
  useEffect(() => {
    videoRefs.current.forEach((el) => {
      if (!el) return;
      if (motionPlaying && !prefersReduced) {
        el.play().catch(() => {});
      } else {
        el.pause();
      }
    });
  }, [motionPlaying, prefersReduced]);

  const jumpToChapter = useCallback(
    (index: number) => {
      const safe = Math.max(0, Math.min(CHAPTER_IDS.length - 1, index));
      const el = document.getElementById(CHAPTER_IDS[safe]);
      if (el) {
        el.scrollIntoView({ behavior: prefersReduced ? "auto" : "smooth", block: "start" });
        setActiveChapter(safe);
      }
    },
    [prefersReduced]
  );

  // Optional auto-scrolling "Play Film" tour from first section to last section
  useEffect(() => {
    if (!autoFilmTour) {
      if (tourRef.current) window.clearInterval(tourRef.current);
      return;
    }
    let idx = activeChapter >= CHAPTER_IDS.length - 1 ? 0 : activeChapter;
    if (activeChapter >= CHAPTER_IDS.length - 1) jumpToChapter(0);

    tourRef.current = window.setInterval(() => {
      idx += 1;
      if (idx >= CHAPTER_IDS.length) {
        setAutoFilmTour(false);
        if (tourRef.current) window.clearInterval(tourRef.current);
        return;
      }
      jumpToChapter(idx);
    }, 3200);

    return () => {
      if (tourRef.current) window.clearInterval(tourRef.current);
    };
  }, [autoFilmTour, jumpToChapter]);

  const isLoggedIn =
    mounted && Boolean(user && user.email && user.id !== "usr-guest" && user.name !== "Guest User");
  const activeTier = PRICING_TIERS.find((t) => t.id === activeTierId) || PRICING_TIERS[0];

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!loginEmail.trim() || !loginPassword) {
      toast({ title: "Credentials required", description: "Enter email and password.", variant: "destructive" });
      return;
    }
    setSubmitting(true);
    try {
      const res = await authApi.login({ email: loginEmail.trim(), password: loginPassword.trim() });
      const token = res.data?.data?.access_token;
      let profile: any = null;
      if (token && typeof window !== "undefined") {
        localStorage.setItem("access_token", token);
        const me = await userApi.getProfile();
        profile = me.data?.data;
      }
      const role = (profile?.role || "user").toLowerCase();
      const name = profile?.name || loginEmail.split("@")[0];
      setUser({
        id: profile?.id ? String(profile.id) : `usr-${Date.now()}`,
        name,
        email: loginEmail.trim(),
        role: role === "admin" ? "admin" : "user",
        isAdmin: role === "admin",
        plan: profile?.plan || "Pro",
        status: "Active",
      });
      setAuthOpen(false);
      toast({ title: "Signed in", description: `Welcome back, ${name}`, variant: "success" });
      router.push(role === "admin" ? "/admin" : "/dashboard");
    } catch (err: any) {
      toast({ title: "Sign in failed", description: extractApiErrorMessage(err, "Invalid email or password."), variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regName.trim() || !regEmail.includes("@") || regPassword.length < 6) {
      toast({ title: "Check details", description: "Name, valid email, and 6+ char password required.", variant: "destructive" });
      return;
    }
    setSubmitting(true);
    try {
      const res = await authApi.register({ name: regName.trim(), email: regEmail.trim(), password: regPassword.trim() });
      const token = res.data?.data?.access_token;
      if (token && typeof window !== "undefined") localStorage.setItem("access_token", token);
      const newUser = {
        id: res.data?.data?.id ? String(res.data.data.id) : String(Date.now()),
        name: regName.trim(),
        email: regEmail.trim(),
        role: "user" as const,
        isAdmin: false,
        plan: "Pro",
        status: "Active" as const,
        joinedAt: "Today",
      };
      setUser(newUser);
      addRegisteredUser(newUser);
      setAuthOpen(false);
      toast({ title: "Account created", description: `Welcome, ${regName}`, variant: "success" });
      router.push("/dashboard");
    } catch (err: any) {
      toast({ title: "Registration failed", description: extractApiErrorMessage(err, "Could not create account."), variant: "destructive" });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="relative min-h-screen overflow-x-clip bg-[#FBF6F0] text-[#1F1A17] antialiased transition-colors duration-200 selection:bg-[#B84A2D]/15 selection:text-[#B84A2D] dark:bg-[#0D0D0F] dark:text-[#F4F4F5] dark:selection:bg-[#DF7457]/25 dark:selection:text-[#F4F4F5]">
      {/* Opening Logo & Text Hero Animation -> Smooth Curtain Transition to Landing */}
      <RepurposeIntro onComplete={handleIntroComplete} />

      {/* Top hairline scroll progress bar */}
      <div
        aria-hidden="true"
        className="studio-scroll-bar fixed left-0 top-0 z-50 h-[2px] w-full"
        style={{ backgroundColor: WINE }}
      />

      {/* Right-edge subtle film chapter dots */}
      <nav
        aria-label="Page chapters"
        className="fixed right-3 top-1/2 z-40 hidden -translate-y-1/2 flex-col items-center gap-2 xl:flex"
      >
        <button
          type="button"
          onClick={() => setAutoFilmTour((v) => !v)}
          aria-label={autoFilmTour ? "Pause automatic page reel" : "Play automatic page reel"}
          className="mb-1 flex h-6 w-6 items-center justify-center rounded-full border border-[#B84A2D]/25 bg-white/90 text-[#B84A2D] shadow-sm transition-colors hover:bg-[#B84A2D] hover:text-white dark:border-[#DF7457]/35 dark:bg-[#16161A]/90 dark:text-[#DF7457]"
        >
          {autoFilmTour ? <Pause className="h-2.5 w-2.5" /> : <Play className="ml-0.5 h-2.5 w-2.5" />}
        </button>
        {CHAPTER_IDS.map((id, i) => (
          <button
            key={id}
            type="button"
            onClick={() => {
              setAutoFilmTour(false);
              jumpToChapter(i);
            }}
            aria-label={`Jump to ${id}`}
            className="group p-1"
          >
            <span
              className="block rounded-full transition-all duration-200"
              style={{
                width: activeChapter === i ? 6 : 5,
                height: activeChapter === i ? 18 : 5,
                backgroundColor: activeChapter === i ? WINE : "rgba(184,74,45, 0.25)",
              }}
            />
          </button>
        ))}
      </nav>

      {/* ==================== FLOATING ASYMMETRIC NAVBAR ==================== */}
      <header className="fixed inset-x-0 top-4 z-40 px-4 sm:px-6">
        <div
          className={`mx-auto flex h-14 max-w-5xl items-center justify-between border border-[#E8DDD2] bg-white/95 px-3 pl-4 shadow-[0_12px_36px_-14px_rgba(184,74,45,0.18)] backdrop-blur-md transition-colors duration-200 dark:border-zinc-800 dark:bg-[#16161A]/95 dark:shadow-[0_12px_36px_-14px_rgba(0,0,0,0.6)] sm:h-16 sm:px-4 sm:pl-5 ${LEAF_RADIUS}`}
        >
          <Link href="/" className="flex items-center gap-2.5 focus:outline-none">
            <StudioMark className="h-7 w-7 sm:h-8 sm:w-8" />
            <span className="font-display text-sm font-semibold tracking-tight text-[#1F1A17] dark:text-zinc-100 sm:text-base">
              Repurpose<span className="font-serifEditorial italic font-normal text-[#B84A2D] dark:text-[#DF7457]">.ai</span>
            </span>
          </Link>

          <nav className="hidden items-center gap-6 md:flex">
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="group relative inline-block h-4 overflow-hidden text-[11px] font-medium uppercase tracking-[0.14em] text-[#B84A2D]/85 hover:text-[#B84A2D] dark:text-zinc-300 dark:hover:text-[#DF7457]"
              >
                <span className="block transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-y-full">
                  {item.label}
                </span>
                <span
                  aria-hidden="true"
                  className="block text-[#B84A2D] transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-y-full dark:text-[#DF7457]"
                >
                  {item.label}
                </span>
              </a>
            ))}
          </nav>

          <div className="flex items-center gap-2">
            <ThemeToggle />

            {isLoggedIn ? (
              <Link
                href="/dashboard"
                className={`hidden h-9 items-center gap-1.5 bg-[#B84A2D] px-4 text-[11px] font-medium uppercase tracking-[0.12em] text-white transition-colors hover:bg-[#963820] sm:inline-flex ${LEAF_RADIUS}`}
              >
                Workspace
              </Link>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setAuthTab("login");
                  setAuthOpen(true);
                }}
                className="hidden text-[11px] font-medium uppercase tracking-[0.12em] text-[#B84A2D]/80 transition-colors hover:text-[#B84A2D] dark:text-zinc-300 dark:hover:text-white sm:inline-block sm:px-2"
              >
                Log in
              </button>
            )}

            <Link
              href="/video-editor"
              className={`hidden h-9 items-center gap-1.5 bg-[#B84A2D] px-4 text-[11px] font-medium uppercase tracking-[0.12em] text-white transition-colors hover:bg-[#963820] sm:inline-flex ${LEAF_RADIUS}`}
            >
              Start a Project
            </Link>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((v) => !v)}
              aria-label="Toggle menu"
              className="flex h-9 w-9 items-center justify-center rounded-full text-[#B84A2D] hover:bg-[#B84A2D]/5 dark:text-zinc-200 dark:hover:bg-zinc-800 md:hidden"
            >
              {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
            </button>
          </div>
        </div>

        {/* Mobile Dropdown Menu */}
        <AnimatePresence>
          {mobileMenuOpen && (
            <motion.div
              initial={{ opacity: 0, y: -8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2 }}
              className="mx-auto mt-2 max-w-5xl rounded-2xl border border-[#E8DDD2] bg-white p-4 shadow-lg dark:border-zinc-800 dark:bg-[#16161A] md:hidden"
            >
              <div className="flex flex-col gap-2">
                {NAV_LINKS.map((item) => (
                  <a
                    key={item.href}
                    href={item.href}
                    onClick={() => setMobileMenuOpen(false)}
                    className="rounded-lg px-3 py-2 text-xs font-medium uppercase tracking-[0.14em] text-[#B84A2D] hover:bg-[#FBF6F0] dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    {item.label}
                  </a>
                ))}
                <div className="mt-2 grid grid-cols-2 gap-2 border-t border-[#E8DDD2] pt-3 dark:border-zinc-800">
                  <button
                    type="button"
                    onClick={() => {
                      setMobileMenuOpen(false);
                      setAuthOpen(true);
                    }}
                    className="rounded-lg border border-[#B84A2D]/25 py-2 text-xs font-medium text-[#B84A2D] dark:border-zinc-700 dark:text-zinc-200"
                  >
                    {isLoggedIn ? "Account" : "Log in"}
                  </button>
                  <Link
                    href="/video-editor"
                    onClick={() => setMobileMenuOpen(false)}
                    className={`flex items-center justify-center bg-[#B84A2D] py-2 text-xs font-medium text-white ${LEAF_RADIUS}`}
                  >
                    Open Editor
                  </Link>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </header>

      {/* ==================== 1. HERO SECTION ==================== */}
      <section id="hero" className="relative flex min-h-[78vh] flex-col items-center justify-center px-4 pb-12 pt-36 text-center sm:pt-44">
        {/* Soft blush/mauve ambient shadow wash */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute left-1/2 top-0 -z-0 h-[560px] w-[960px] max-w-full -translate-x-1/2 rounded-full opacity-70 blur-[110px]"
          style={{
            background: "radial-gradient(circle, rgba(212,140,110, 0.28) 0%, rgba(251,246,240, 0) 70%)",
          }}
        />

        <motion.div
          initial={prefersReduced ? false : { opacity: 0, y: 18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.7, ease: [0.22, 1, 0.36, 1] }}
          style={prefersReduced ? undefined : { y: heroY, opacity: heroOpacity }}
          className="relative z-10 mx-auto max-w-4xl"
        >
          <p className="mb-5 text-[11px] font-medium uppercase tracking-[0.22em] text-[#B84A2D]/75 dark:text-[#DF7457]/85 sm:text-xs">
            Video Editing &bull; Motion &bull; Post Production
          </p>

          <h1 className="font-display text-4xl font-medium tracking-[-0.03em] text-[#1F1A17] dark:text-zinc-100 sm:text-6xl md:text-[4.6rem] md:leading-[1.06]">
            We Turn Raw Footage
            <br />
            Into{" "}
            <span className="font-serifEditorial italic font-normal text-[#B84A2D] dark:text-[#DF7457] sm:text-[1.12em]">
              Visual Stories.
            </span>
          </h1>

          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (isLoggedIn) {
                  router.push("/dashboard");
                } else {
                  setAuthTab("login");
                  setAuthOpen(true);
                }
              }}
              className={`inline-flex h-12 items-center gap-2 border border-[#B84A2D] bg-[#B84A2D] px-7 text-xs font-medium uppercase tracking-[0.14em] text-white shadow-[4px_4px_0_0_rgba(31,26,23,0.16)] transition-[background-color,transform,box-shadow] duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:bg-[#963820] hover:shadow-[6px_6px_0_0_rgba(31,26,23,0.2)] dark:shadow-[4px_4px_0_0_rgba(0,0,0,0.5)] ${LEAF_RADIUS}`}
            >
              {isLoggedIn ? "Open Workspace" : "Sign In"}
            </button>

            <Link
              href="/video-editor"
              className={`inline-flex h-12 items-center gap-2 border border-[#B84A2D]/55 bg-white/85 px-7 text-xs font-medium uppercase tracking-[0.14em] text-[#B84A2D] shadow-[4px_4px_0_0_rgba(184,74,45,0.16)] transition-[background-color,color,transform,box-shadow] duration-200 hover:-translate-x-0.5 hover:-translate-y-0.5 hover:bg-[#B84A2D] hover:text-white hover:shadow-[6px_6px_0_0_rgba(184,74,45,0.22)] dark:border-[#DF7457]/50 dark:bg-[#16161A] dark:text-[#DF7457] dark:hover:bg-[#B84A2D] dark:hover:text-white ${LEAF_RADIUS}`}
            >
              Start a Project
            </Link>

            <button
              type="button"
              onClick={() => setAutoFilmTour((v) => !v)}
              className="inline-flex h-12 items-center gap-2 px-4 text-xs font-medium uppercase tracking-[0.12em] text-[#1F1A17]/75 transition-colors hover:text-[#B84A2D] dark:text-zinc-300 dark:hover:text-[#DF7457]"
            >
              {autoFilmTour ? <Pause className="h-3.5 w-3.5 text-[#B84A2D] dark:text-[#DF7457]" /> : <Play className="h-3.5 w-3.5 text-[#B84A2D] dark:text-[#DF7457]" />}
              {autoFilmTour ? "Pause Film Tour" : "Watch Film Tour"}
            </button>
          </div>

          {!isLoggedIn && introDone && (
            <p className="mt-4 text-xs text-[#1F1A17]/65 dark:text-zinc-400">
              New to Repurpose.ai?{" "}
              <button
                type="button"
                onClick={() => {
                  setAuthTab("register");
                  setAuthOpen(true);
                }}
                className="font-medium text-[#B84A2D] underline underline-offset-4 hover:opacity-80 dark:text-[#DF7457]"
              >
                Create a free account
              </button>
            </p>
          )}

          <div className="mt-6 flex items-center justify-center gap-4">
            <button
              type="button"
              onClick={() => setMotionPlaying((v) => !v)}
              aria-label={motionPlaying ? "Pause showcase videos" : "Play showcase videos"}
              className="inline-flex items-center gap-1.5 rounded-full border border-[#E8DDD2] bg-white/80 px-3 py-1 text-[11px] text-[#B84A2D]/75 transition-colors hover:border-[#B84A2D]/30 hover:text-[#B84A2D] dark:border-zinc-800 dark:bg-[#16161A] dark:text-zinc-300 dark:hover:border-zinc-600 dark:hover:text-white"
            >
              {motionPlaying ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
              {motionPlaying ? "Pause reels" : "Play reels"}
            </button>
          </div>
        </motion.div>
      </section>

      {/* ==================== 2. CURVED 5-CARD VIDEO SHOWCASE (#work) ==================== */}
      <section id="work" className="relative mx-auto max-w-[1440px] px-4 pb-24 pt-2 sm:px-6">
        <div
          className="grid grid-cols-2 items-start gap-3 sm:grid-cols-3 lg:flex lg:justify-center lg:gap-4"
          style={{ perspective: "1400px" }}
        >
          {SHOWCASE_REELS.map((reel, idx) => (
            <motion.button
              key={reel.id}
              type="button"
              onClick={() => setPreviewReel(reel)}
              initial={prefersReduced ? false : { opacity: 0, y: 28 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.55, delay: idx * 0.06, ease: [0.22, 1, 0.36, 1] }}
              whileHover={prefersReduced ? undefined : { y: -8, scale: 1.03 }}
              className={`group relative overflow-hidden rounded-[22px] border border-[#E8DDD2] bg-[#1F1A17] text-left shadow-[0_24px_50px_-20px_rgba(184,74,45,0.22)] lg:w-[220px] xl:w-[248px] ${
                idx === 2 ? "col-span-2 sm:col-span-1" : ""
              }`}
              style={{
                aspectRatio: "9 / 14",
                transform: prefersReduced
                  ? undefined
                  : `translateY(${reel.translateY}px) rotateY(${reel.rotateY}deg) scale(${reel.scale})`,
              }}
            >
              <video
                ref={(el) => {
                  videoRefs.current[idx] = el;
                }}
                src={reel.src}
                autoPlay
                loop
                muted
                playsInline
                className="h-full w-full object-cover opacity-90 transition-transform duration-500 group-hover:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-transparent to-black/10" />
              <div className="absolute left-3 right-3 top-3 flex items-center justify-between">
                <span className="rounded-full bg-white/85 px-2.5 py-0.5 text-[10px] font-medium text-[#B84A2D] backdrop-blur-sm dark:bg-[#16161A]/85 dark:text-[#DF7457]">
                  {reel.genre}
                </span>
                <span className="rounded bg-black/55 px-1.5 py-0.5 font-mono text-[9px] tabular-nums text-white/85 backdrop-blur-sm">
                  00:0{idx + 1}:1{idx * 2}
                </span>
              </div>
              <div className="absolute inset-x-3 bottom-3 flex items-end justify-between text-white">
                <div>
                  <p className="font-display text-sm font-medium leading-tight">{reel.title}</p>
                  <p className="font-mono text-[10px] text-white/75">{reel.meta}</p>
                </div>
                <span className="flex h-7 w-7 items-center justify-center rounded-full bg-white/20 backdrop-blur-sm transition-colors group-hover:bg-[#B84A2D]">
                  <Play className="ml-0.5 h-3 w-3 fill-white text-white" />
                </span>
              </div>
            </motion.button>
          ))}
        </div>

        {/* Kinetic Filmstrip Marquee */}
        <div
          aria-hidden="true"
          className="relative mt-20 overflow-hidden border-y border-[#E8DDD2] py-4 dark:border-zinc-800/80"
        >
          <motion.div
            animate={motionPlaying && !prefersReduced ? { x: ["0%", "-50%"] } : undefined}
            transition={{ duration: 28, repeat: Infinity, ease: "linear" }}
            className="flex w-max items-center gap-8 pr-8"
          >
            {[...MARQUEE_ITEMS, ...MARQUEE_ITEMS].map((item, i) => (
              <span
                key={`${item}-${i}`}
                className="flex shrink-0 items-center gap-8 font-mono text-[11px] uppercase tracking-[0.2em] text-[#1F1A17]/55 dark:text-zinc-400"
              >
                <span>{item}</span>
                <span className="h-1.5 w-1.5 rounded-full bg-[#B84A2D]/60 dark:bg-[#DF7457]/60" />
              </span>
            ))}
          </motion.div>
        </div>
      </section>

      {/* ==================== 3. ABOUT / MANIFESTO SECTION ==================== */}
      <section
        id="about"
        ref={aboutRef}
        className="relative mx-auto max-w-6xl overflow-hidden px-4 py-28 text-center sm:px-6 md:py-36"
      >
        {/* Tilted floating edge thumbnail — LEFT */}
        <motion.div
          style={prefersReduced ? undefined : { y: leftThumbY, rotate: -9 }}
          className="pointer-events-none absolute -left-14 top-16 hidden w-40 overflow-hidden rounded-2xl border border-[#E8DDD2] bg-white p-1.5 shadow-[0_24px_50px_-16px_rgba(184,74,45,0.22)] dark:border-zinc-800 dark:bg-[#16161A] dark:shadow-[0_24px_50px_-16px_rgba(0,0,0,0.65)] lg:block xl:-left-10 xl:w-44"
        >
          <video
            src="/videos/forest_flow.webm"
            autoPlay={motionPlaying && !prefersReduced}
            loop
            muted
            playsInline
            className="aspect-[4/5] w-full rounded-xl object-cover"
          />
        </motion.div>

        {/* Tilted floating edge thumbnail — RIGHT */}
        <motion.div
          style={prefersReduced ? undefined : { y: rightThumbY, rotate: 9 }}
          className="pointer-events-none absolute -right-14 bottom-12 hidden w-40 overflow-hidden rounded-2xl border border-[#E8DDD2] bg-white p-1.5 shadow-[0_24px_50px_-16px_rgba(184,74,45,0.22)] dark:border-zinc-800 dark:bg-[#16161A] dark:shadow-[0_24px_50px_-16px_rgba(0,0,0,0.65)] lg:block xl:-right-10 xl:w-44"
        >
          <video
            src="/videos/nature_flow.webm"
            autoPlay={motionPlaying && !prefersReduced}
            loop
            muted
            playsInline
            className="aspect-[4/5] w-full rounded-xl object-cover"
          />
        </motion.div>

        <div className="relative z-10 mx-auto max-w-2xl px-6 lg:px-10">
          <p className="mb-6 text-[11px] font-medium uppercase tracking-[0.2em] text-[#B84A2D]/75 dark:text-[#DF7457]/85">
            More Than Editing. We Tell Stories
          </p>
          <h2 className="font-display text-2xl font-normal leading-[1.42] tracking-[-0.02em] text-[#1F1A17] dark:text-zinc-100 sm:text-4xl md:text-[2.6rem] md:leading-[1.36]">
            Great editing isn&rsquo;t just cutting clips. It&rsquo;s knowing the{" "}
            <span className="font-serifEditorial italic text-[#B84A2D] dark:text-[#DF7457]">Right Moments</span>, shaping{" "}
            <span className="font-serifEditorial italic text-[#B84A2D] dark:text-[#DF7457]">Emotion</span>, and turning
            raw recordings into a{" "}
            <span className="font-serifEditorial italic text-[#B84A2D] dark:text-[#DF7457]">Story Worth Watching.</span>
          </h2>
        </div>
      </section>

      {/* ==================== 4. SERVICES SECTION (WATERMARK + 4 STADIUM CARDS) ==================== */}
      <section id="services" className="relative mx-auto max-w-[1440px] px-4 py-16 sm:px-6 md:py-24">
        <WatermarkHeading word="SERVICE" className="-mb-10 sm:-mb-16 md:-mb-24" />

        <div className="relative z-10 mx-auto grid max-w-6xl grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {SERVICES.map((svc, i) => (
            <motion.div
              key={svc.title}
              initial={prefersReduced ? false : { opacity: 0, y: 24 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.2 }}
              transition={{ duration: 0.5, delay: i * 0.08, ease: [0.22, 1, 0.36, 1] }}
            >
              <Link
                href={svc.href}
                className="group relative block aspect-[3/4.6] overflow-hidden rounded-[999px] border border-[#E8DDD2] bg-[#1F1A17] shadow-[0_24px_50px_-24px_rgba(184,74,45,0.28)]"
              >
                <video
                  src={svc.video}
                  autoPlay={motionPlaying && !prefersReduced}
                  loop
                  muted
                  playsInline
                  className="h-full w-full object-cover opacity-85 transition-transform duration-700 group-hover:scale-105"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-[#261610]/90 via-[#261610]/25 to-transparent transition-colors duration-300 group-hover:bg-[#261610]/65" />

                {/* Top-center maroon arrow revealed on hover */}
                <span className="absolute left-1/2 top-7 flex h-10 w-10 -translate-x-1/2 -translate-y-2 items-center justify-center rounded-full bg-[#B84A2D] text-white opacity-0 shadow-md transition-all duration-300 group-hover:translate-y-0 group-hover:opacity-100">
                  <ArrowUpRight className="h-4 w-4" />
                </span>

                {/* Vertical rotated editorial title revealed on hover */}
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 flex items-center justify-center font-display text-lg font-semibold uppercase tracking-[0.22em] text-white/95 opacity-0 transition-opacity duration-300 group-hover:opacity-100"
                  style={{ writingMode: "vertical-rl", transform: "rotate(180deg)" }}
                >
                  {svc.title}
                </span>

                <div className="absolute inset-x-0 bottom-0 flex flex-col items-center p-6 pb-10 text-center text-white transition-opacity duration-300 group-hover:opacity-0">
                  <span className="mb-2 rounded-full border border-white/25 bg-white/10 px-2.5 py-0.5 font-mono text-[10px] tracking-wider backdrop-blur-sm">
                    {svc.tag}
                  </span>
                  <h3 className="font-display text-lg font-medium">{svc.title}</h3>
                  <p className="mt-1.5 max-w-[190px] text-[11px] leading-relaxed text-white/80">
                    {svc.subtitle}
                  </p>
                </div>
              </Link>
            </motion.div>
          ))}
        </div>

        {/* Kinetic Filmstrip Marquee */}
        <div
          aria-hidden="true"
          className="relative mt-20 overflow-hidden border-y border-[#E8DDD2] py-4 dark:border-zinc-800/80"
        >
          <motion.div
            animate={motionPlaying && !prefersReduced ? { x: ["0%", "-50%"] } : undefined}
            transition={{ duration: 28, repeat: Infinity, ease: "linear" }}
            className="flex w-max items-center gap-8 pr-8"
          >
            {[...MARQUEE_ITEMS, ...MARQUEE_ITEMS].map((item, i) => (
              <span
                key={`${item}-${i}`}
                className="flex shrink-0 items-center gap-8 font-mono text-[11px] uppercase tracking-[0.2em] text-[#1F1A17]/55 dark:text-zinc-400"
              >
                <span>{item}</span>
                <span className="h-1.5 w-1.5 rounded-full bg-[#B84A2D]/60 dark:bg-[#DF7457]/60" />
              </span>
            ))}
          </motion.div>
        </div>
      </section>

      {/* ==================== 5. PROCESS SECTION (5-STEP DASHED TIMELINE) ==================== */}
      <section id="process" className="relative mx-auto max-w-[1440px] px-4 py-20 sm:px-6 md:py-28">
        <WatermarkHeading word="PROCESS" className="-mb-6 sm:-mb-12 md:-mb-16" />

        <div className="relative z-10 mx-auto max-w-6xl">
          {/* Full-width horizontal dashed connector line (desktop) */}
          <div
            aria-hidden="true"
            className="absolute left-0 right-0 top-[7px] hidden border-t border-dashed border-[#B84A2D]/30 dark:border-[#DF7457]/30 lg:block"
          />
          {/* Animated NLE Playhead Scrubber */}
          {motionPlaying && !prefersReduced && (
            <motion.div
              aria-hidden="true"
              animate={{ left: ["0%", "100%"] }}
              transition={{ duration: 7.5, repeat: Infinity, ease: "linear" }}
              className="pointer-events-none absolute -top-2 hidden -translate-x-1/2 flex-col items-center lg:flex"
            >
              <span className="h-2.5 w-2.5 rotate-45 rounded-[2px] bg-[#B84A2D] shadow-sm dark:bg-[#DF7457]" />
              <span className="h-12 w-[1.5px] bg-gradient-to-b from-[#B84A2D]/80 to-transparent dark:from-[#DF7457]/80" />
            </motion.div>
          )}

          <div className="grid grid-cols-1 gap-10 sm:grid-cols-2 lg:grid-cols-5 lg:gap-6">
            {PROCESS_STEPS.map((step, i) => (
              <motion.div
                key={step.num}
                initial={prefersReduced ? false : { opacity: 0, y: 18 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.25 }}
                transition={{ duration: 0.48, delay: i * 0.08 }}
                className="relative flex flex-col items-start lg:items-center lg:text-center"
              >
                {/* Burgundy node dot */}
                <span
                  aria-hidden="true"
                  className="hidden h-3.5 w-3.5 rounded-full border-2 border-[#FBF6F0] shadow-sm lg:block"
                  style={{ backgroundColor: WINE }}
                />
                {/* Vertical dashed connector */}
                <span
                  aria-hidden="true"
                  className="hidden h-12 border-l border-dashed border-[#B84A2D]/30 lg:block"
                />

                {/* Oversized translucent mauve numeral behind copy */}
                <div className="relative mt-2 w-full pt-8 lg:pt-10">
                  <span
                    aria-hidden="true"
                    className="pointer-events-none absolute -top-2 left-0 font-display text-[88px] font-semibold leading-none lg:left-1/2 lg:-translate-x-1/2 lg:text-[112px]"
                    style={{
                      backgroundImage:
                        "linear-gradient(180deg, rgba(212,107,76, 0.26) 0%, rgba(251,246,240, 0) 92%)",
                      WebkitBackgroundClip: "text",
                      backgroundClip: "text",
                      color: "transparent",
                    }}
                  >
                    {step.num}
                  </span>
                  <div className="relative z-10">
                    <h3 className="font-display text-base font-semibold text-[#1F1A17] dark:text-zinc-100">{step.title}</h3>
                    <p className="mt-2 text-xs leading-relaxed text-[#1F1A17]/65 dark:text-zinc-400">{step.desc}</p>
                  </div>
                </div>
              </motion.div>
            ))}
          </div>
        </div>
      </section>

      {/* ==================== 6. TESTIMONIAL & ORBIT PROOF ==================== */}
      <section id="testimonial" className="relative mx-auto max-w-[1440px] px-4 py-20 text-center sm:px-6 md:py-28">
        <WatermarkHeading word="TESTIMONIAL" className="-mb-10 sm:-mb-16 md:-mb-24" />

        <div className="relative z-10 mx-auto max-w-4xl">
          {/* Concentric Orbit Rings */}
          <div className="relative mx-auto flex h-[300px] w-full max-w-[540px] items-center justify-center sm:h-[340px]">
            <motion.div
              animate={motionPlaying && !prefersReduced ? { rotate: 360 } : undefined}
              transition={{ duration: 42, repeat: Infinity, ease: "linear" }}
              className="absolute h-[280px] w-[280px] rounded-full border border-dashed border-[#B84A2D]/20 dark:border-[#DF7457]/25 sm:h-[320px] sm:w-[320px]"
            />
            <motion.div
              animate={motionPlaying && !prefersReduced ? { rotate: -360 } : undefined}
              transition={{ duration: 30, repeat: Infinity, ease: "linear" }}
              className="absolute h-[200px] w-[200px] rounded-full border border-[#B84A2D]/16 dark:border-[#DF7457]/20 sm:h-[225px] sm:w-[225px]"
            />
            <div className="absolute h-[120px] w-[120px] rounded-full border border-[#B84A2D]/25 dark:border-[#DF7457]/30 sm:h-[135px] sm:w-[135px]" />

            {/* Floating reaction chips */}
            <motion.div
              animate={motionPlaying && !prefersReduced ? { y: [-4, 4, -4] } : undefined}
              transition={{ duration: 4.2, repeat: Infinity, ease: "easeInOut" }}
              className="absolute left-6 top-12 flex items-center gap-1.5 rounded-full border border-[#E8DDD2] bg-white px-3 py-1 text-[11px] font-medium text-[#B84A2D] shadow-sm dark:border-zinc-800 dark:bg-[#16161A] dark:text-[#DF7457] sm:left-16"
            >
              <Sparkles className="h-3 w-3" /> 12 New Clips
            </motion.div>

            <motion.div
              animate={motionPlaying && !prefersReduced ? { y: [4, -5, 4] } : undefined}
              transition={{ duration: 4.8, repeat: Infinity, ease: "easeInOut" }}
              className="absolute right-6 top-16 flex items-center gap-1 rounded-full border border-[#E8DDD2] bg-white px-2.5 py-1 text-[11px] text-[#B84A2D] shadow-sm dark:border-zinc-800 dark:bg-[#16161A] dark:text-[#DF7457] sm:right-14"
            >
              <Heart className="h-3 w-3 fill-[#B84A2D] dark:fill-[#DF7457]" /> 98%
            </motion.div>

            <motion.div
              animate={motionPlaying && !prefersReduced ? { y: [-3, 5, -3] } : undefined}
              transition={{ duration: 5.1, repeat: Infinity, ease: "easeInOut" }}
              className="absolute bottom-14 left-10 flex items-center gap-1 rounded-full border border-[#E8DDD2] bg-white px-2.5 py-1 text-[11px] text-[#B84A2D] shadow-sm dark:border-zinc-800 dark:bg-[#16161A] dark:text-[#DF7457] sm:left-24"
            >
              <ThumbsUp className="h-3 w-3" /> Local AI
            </motion.div>

            <motion.div
              animate={motionPlaying && !prefersReduced ? { y: [3, -4, 3] } : undefined}
              transition={{ duration: 4.5, repeat: Infinity, ease: "easeInOut" }}
              className="absolute bottom-16 right-10 flex items-center gap-1 rounded-full border border-[#E8DDD2] bg-white px-2.5 py-1 text-[11px] text-[#B84A2D] shadow-sm dark:border-zinc-800 dark:bg-[#16161A] dark:text-[#DF7457] sm:right-24"
            >
              <MessageCircle className="h-3 w-3" /> Synced
            </motion.div>

            {/* Center studio emblem */}
            <div className="relative z-10 flex h-16 w-16 items-center justify-center rounded-full border border-[#E8DDD2] bg-white shadow-md dark:border-zinc-800 dark:bg-[#16161A]">
              <StudioMark className="h-9 w-9" />
            </div>
          </div>

          {/* Animated Capability Metrics */}
          <div className="mt-2 grid grid-cols-3 gap-4 sm:gap-8">
            <div>
              <p className="font-display text-3xl font-medium text-[#B84A2D] dark:text-[#DF7457] sm:text-5xl">
                <AnimatedCounter target={9} suffix="+" />
              </p>
              <p className="mt-1 text-xs uppercase tracking-[0.12em] text-[#1F1A17]/60 dark:text-zinc-400">Studio Tools</p>
            </div>
            <div>
              <p className="font-display text-3xl font-medium text-[#B84A2D] dark:text-[#DF7457] sm:text-5xl">
                <AnimatedCounter target={60} suffix=" FPS" />
              </p>
              <p className="mt-1 text-xs uppercase tracking-[0.12em] text-[#1F1A17]/60 dark:text-zinc-400">Canvas Preview</p>
            </div>
            <div>
              <p className="font-display text-3xl font-medium text-[#B84A2D] dark:text-[#DF7457] sm:text-5xl">
                <AnimatedCounter target={100} suffix="%" />
              </p>
              <p className="mt-1 text-xs uppercase tracking-[0.12em] text-[#1F1A17]/60 dark:text-zinc-400">Local &amp; Private</p>
            </div>
          </div>

          {/* Pull quote */}
          <blockquote className="mx-auto mt-14 max-w-2xl font-display text-2xl font-normal leading-snug tracking-[-0.02em] text-[#1F1A17] dark:text-zinc-100 sm:text-4xl">
            &ldquo;Repurpose Turned Our Raw Footage Into{" "}
            <span className="font-serifEditorial italic text-[#B84A2D] dark:text-[#DF7457]">Something</span>{" "}
            We&rsquo;re Proud To Share.&rdquo;
          </blockquote>

          {/* Outlined Proof Chips */}
          <div className="mt-10 flex flex-wrap items-center justify-center gap-3">
            {PROOF_CHIPS.map((chip) => {
              const Icon = chip.icon;
              return (
                <div
                  key={chip.label}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#E8DDD2] bg-white/80 px-3.5 py-2 text-xs text-[#B84A2D] dark:border-zinc-800 dark:bg-[#16161A] dark:text-[#DF7457]"
                >
                  <Icon className="h-3.5 w-3.5 stroke-[1.6]" />
                  <span>{chip.label}</span>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* ==================== 7. PRICING SECTION (WATERMARK + ASYMMETRIC SPLIT) ==================== */}
      <section id="pricing" className="relative mx-auto max-w-[1440px] px-4 py-20 sm:px-6 md:py-28">
        <WatermarkHeading word="PRICING" className="-mb-10 sm:-mb-16 md:-mb-24" />

        <div className="relative z-10 mx-auto grid max-w-5xl gap-6 lg:grid-cols-12">
          {/* Left Panel: Features Included for Active Tier */}
          <div className="flex flex-col justify-between rounded-[22px] border border-[#E8DDD2] bg-white p-7 shadow-[0_24px_60px_-28px_rgba(184,74,45,0.16)] dark:border-zinc-800 dark:bg-[#16161A] dark:shadow-none lg:col-span-6 sm:p-9">
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.16em] text-[#B84A2D]/75 dark:text-[#DF7457]">
                Features included
              </p>
              <AnimatePresence mode="wait">
                <motion.div
                  key={activeTier.id}
                  initial={prefersReduced ? false : { opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={prefersReduced ? undefined : { opacity: 0, y: -8 }}
                  transition={{ duration: 0.2 }}
                >
                  <h3 className="mt-2 font-display text-2xl font-medium text-[#1F1A17] dark:text-zinc-100">
                    {activeTier.name}{" "}
                    <span className="font-serifEditorial italic text-[#B84A2D] dark:text-[#DF7457]">{activeTier.price}</span>
                  </h3>
                  <p className="mt-1 text-xs text-[#1F1A17]/60 dark:text-zinc-400">{activeTier.tagline}</p>

                  <ul className="mt-6 space-y-3">
                    {activeTier.features.map((feat) => (
                      <li key={feat} className="flex items-start gap-2.5 text-sm text-[#1F1A17]/85 dark:text-zinc-200">
                        <Check className="mt-0.5 h-4 w-4 shrink-0 text-[#B84A2D] dark:text-[#DF7457]" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </motion.div>
              </AnimatePresence>
            </div>

            <div className="mt-8 border-t border-[#E8DDD2] pt-5 dark:border-zinc-800">
              <Link
                href={activeTier.ctaHref}
                className="inline-flex items-center gap-1.5 text-sm font-medium text-[#B84A2D] underline underline-offset-4 transition-opacity hover:opacity-75 dark:text-[#DF7457]"
              >
                {activeTier.ctaLabel} <ArrowUpRight className="h-4 w-4" />
              </Link>
            </div>
          </div>

          {/* Right Column: 3 Selectable Tier Cards */}
          <div className="flex flex-col gap-4 lg:col-span-6">
            {PRICING_TIERS.map((tier) => {
              const active = tier.id === activeTierId;
              return (
                <button
                  key={tier.id}
                  type="button"
                  onClick={() => setActiveTierId(tier.id)}
                  className={`relative flex w-full items-center justify-between overflow-hidden rounded-[20px] border p-6 text-left transition-colors duration-200 ${
                    active
                      ? "border-transparent text-white shadow-[0_18px_40px_-16px_rgba(184,74,45,0.45)]"
                      : "border-[#E8DDD2] bg-white text-[#1F1A17] hover:border-[#B84A2D]/35 dark:border-zinc-800 dark:bg-[#16161A] dark:text-zinc-100 dark:hover:border-zinc-600"
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="activeTierBg"
                      transition={{ type: "spring", stiffness: 320, damping: 32 }}
                      aria-hidden="true"
                      className="absolute inset-0 -z-0"
                      style={{
                        background: `linear-gradient(135deg, ${WINE} 0%, ${WINE_LIGHT} 100%)`,
                      }}
                    />
                  )}
                  <div className="relative z-10">
                    <div className="flex items-center gap-2.5">
                      <span
                        className={`flex h-5 w-5 items-center justify-center rounded-full border ${
                          active ? "border-white/70 bg-white/20" : "border-[#B84A2D]/30 dark:border-zinc-600"
                        }`}
                      >
                        {active && <Check className="h-3 w-3 text-white" />}
                      </span>
                      <span className="font-display text-lg font-medium">{tier.name}</span>
                    </div>
                    <p className={`mt-1 pl-7 text-xs ${active ? "text-white/80" : "text-[#1F1A17]/60 dark:text-zinc-400"}`}>
                      {tier.tagline}
                    </p>
                  </div>

                  <div className="relative z-10 text-right">
                    <p
                      className={`font-serifEditorial italic text-2xl sm:text-3xl ${
                        active ? "text-white" : "text-[#B84A2D] dark:text-[#DF7457]"
                      }`}
                    >
                      {tier.price}
                    </p>
                    <p className={`text-[11px] ${active ? "text-white/75" : "text-[#1F1A17]/55 dark:text-zinc-500"}`}>
                      {tier.period}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* ==================== 8. FINAL CTA + FLOATING TOOLS CONSTELLATION ==================== */}
      <section
        id="contact"
        className="relative flex min-h-[540px] flex-col items-center justify-center overflow-hidden px-4 py-28 text-center sm:px-6"
      >
        {/* Subtle floating creative/editing tool badges */}
        {TOOL_CONSTELLATION.map((tool) => (
          <motion.div
            key={tool.label}
            animate={motionPlaying && !prefersReduced ? { y: [-6, 6, -6] } : undefined}
            transition={{ duration: 4.5 + tool.delay, repeat: Infinity, ease: "easeInOut" }}
            aria-hidden="true"
            className="pointer-events-none hidden h-12 w-12 items-center justify-center rounded-2xl border border-[#E8DDD2] font-mono text-xs font-bold shadow-[0_14px_30px_-10px_rgba(184,74,45,0.22)] md:flex"
            style={{
              position: "absolute",
              left: `calc(50% + ${tool.x})`,
              top: `calc(50% + ${tool.y})`,
              backgroundColor: tool.bg,
              color: tool.color,
            }}
          >
            {tool.label}
          </motion.div>
        ))}

        <div className="relative z-10 max-w-2xl">
          <h2 className="font-display text-4xl font-medium tracking-[-0.03em] text-[#1F1A17] dark:text-zinc-100 sm:text-6xl sm:leading-[1.08]">
            Your Footage Deserves
            <br />a{" "}
            <span className="font-serifEditorial italic font-normal text-[#B84A2D] dark:text-[#DF7457]">Great Edit.</span>
          </h2>

          <div className="mt-9 flex flex-wrap items-center justify-center gap-3">
            <Link
              href="/video-editor"
              className={`inline-flex h-12 items-center gap-2 border border-[#B84A2D] bg-[#B84A2D] px-7 text-xs font-medium uppercase tracking-[0.14em] text-white transition-colors hover:bg-[#963820] ${LEAF_RADIUS}`}
            >
              Start a Project
            </Link>
            <Link
              href="/video-summarizer"
              className={`inline-flex h-12 items-center gap-2 border border-[#B84A2D]/35 bg-white px-7 text-xs font-medium uppercase tracking-[0.14em] text-[#B84A2D] transition-colors hover:bg-[#B84A2D]/5 dark:border-zinc-700 dark:bg-[#16161A] dark:text-zinc-200 dark:hover:border-zinc-500 ${LEAF_RADIUS}`}
            >
              Summarize Video
            </Link>
          </div>
        </div>
      </section>

      {/* ==================== 9. FOOTER ==================== */}
      <footer className="border-t border-[#E8DDD2] bg-[#F3EAE0] px-4 pb-8 pt-14 dark:border-zinc-800 dark:bg-[#111114] sm:px-6">
        <div className="mx-auto max-w-6xl">
          <div className="flex flex-col justify-between gap-10 md:flex-row">
            <div className="max-w-xs">
              <div className="flex items-center gap-2.5">
                <StudioMark className="h-8 w-8" />
                <span className="font-display text-xl font-semibold tracking-tight text-[#1F1A17] dark:text-zinc-100">
                  Repurpose
                </span>
              </div>
              <p className="mt-4 text-sm leading-relaxed text-[#1F1A17]/70 dark:text-zinc-400">
                We turn raw footage into{" "}
                <span className="font-serifEditorial italic text-[#B84A2D] dark:text-[#DF7457]">visual stories</span>{" "}
                that people remember.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-12 sm:gap-20">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#B84A2D] dark:text-[#DF7457]">
                  Quick Link
                </p>
                <ul className="mt-4 space-y-2.5 text-sm text-[#1F1A17]/75 dark:text-zinc-400">
                  <li><a href="#about" className="hover:text-[#B84A2D] dark:hover:text-white">About</a></li>
                  <li><a href="#work" className="hover:text-[#B84A2D] dark:hover:text-white">Work</a></li>
                  <li><a href="#services" className="hover:text-[#B84A2D] dark:hover:text-white">Services</a></li>
                  <li><a href="#process" className="hover:text-[#B84A2D] dark:hover:text-white">Process</a></li>
                </ul>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#B84A2D] dark:text-[#DF7457]">
                  Studio
                </p>
                <ul className="mt-4 space-y-2.5 text-sm text-[#1F1A17]/75 dark:text-zinc-400">
                  <li><Link href="/video-editor" className="hover:text-[#B84A2D] dark:hover:text-white">Video Editor</Link></li>
                  <li><Link href="/video-summarizer" className="hover:text-[#B84A2D] dark:hover:text-white">Video Summarizer</Link></li>
                  <li><Link href="/dashboard" className="hover:text-[#B84A2D] dark:hover:text-white">Dashboard</Link></li>
                  <li>
                    <button
                      type="button"
                      onClick={() => setAuthOpen(true)}
                      className="hover:text-[#B84A2D] dark:hover:text-white"
                    >
                      {isLoggedIn ? "Account" : "Log in"}
                    </button>
                  </li>
                </ul>
              </div>
            </div>
          </div>

          <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-[#E8DDD2] pt-6 text-xs text-[#1F1A17]/55 dark:border-zinc-800 dark:text-zinc-500 sm:flex-row">
            <p>&copy; 2026 Repurpose.ai Studio. Local-first creative suite.</p>
            <div className="flex items-center gap-4 text-[#B84A2D] dark:text-[#DF7457]">
              <a href="#work" aria-label="Instagram" className="hover:opacity-70"><Instagram className="h-4 w-4" /></a>
              <a href="#work" aria-label="LinkedIn" className="hover:opacity-70"><Linkedin className="h-4 w-4" /></a>
              <a href="#work" aria-label="YouTube" className="hover:opacity-70"><Youtube className="h-4 w-4" /></a>
              <a href="#work" aria-label="X" className="hover:opacity-70"><Twitter className="h-4 w-4" /></a>
            </div>
          </div>
        </div>
      </footer>

      {/* ==================== REEL PREVIEW MODAL ==================== */}
      <Dialog open={Boolean(previewReel)} onOpenChange={(o) => !o && setPreviewReel(null)}>
        <DialogContent className="max-w-lg border-[#E8DDD2] bg-[#FBF6F0] text-[#1F1A17] dark:border-zinc-800 dark:bg-[#16161A] dark:text-zinc-100">
          <DialogHeader>
            <DialogTitle className="font-display text-lg">
              {previewReel?.title}{" "}
              <span className="font-serifEditorial italic text-[#B84A2D]">({previewReel?.genre})</span>
            </DialogTitle>
            <DialogDescription className="font-mono text-xs text-[#1F1A17]/60 dark:text-zinc-400">
              {previewReel?.meta}
            </DialogDescription>
          </DialogHeader>
          {previewReel && (
            <div className="space-y-4">
              <video
                src={previewReel.src}
                controls
                autoPlay
                loop
                className="max-h-[380px] w-full rounded-xl bg-black object-cover"
              />
              <div className="flex justify-end gap-2">
                <Button variant="outline" onClick={() => setPreviewReel(null)}>
                  Close
                </Button>
                <Button asChild style={{ backgroundColor: WINE, color: "#fff" }}>
                  <Link href={previewReel.href}>Open in Editor</Link>
                </Button>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* ==================== QUICK AUTH MODAL ==================== */}
      <Dialog open={authOpen} onOpenChange={setAuthOpen}>
        <DialogContent className="max-w-md border-[#E8DDD2] bg-[#FBF6F0] text-[#1F1A17] dark:border-zinc-800 dark:bg-[#16161A] dark:text-zinc-100">
          <DialogHeader>
            <DialogTitle className="font-display text-xl">
              {isLoggedIn ? "Workspace Account" : authTab === "login" ? "Welcome back" : "Create account"}
            </DialogTitle>
            <DialogDescription className="text-xs text-[#1F1A17]/60 dark:text-zinc-400">
              {isLoggedIn ? "You are signed in to Repurpose.ai." : "Sign in to save projects, summaries, and renders."}
            </DialogDescription>
          </DialogHeader>

          {isLoggedIn ? (
            <div className="space-y-4 py-2">
              <div className="rounded-xl border border-[#E8DDD2] bg-white p-4 dark:border-zinc-800 dark:bg-[#0D0D0F]">
                <p className="text-sm font-medium">{user.name}</p>
                <p className="text-xs text-[#1F1A17]/60 dark:text-zinc-400">{user.email}</p>
              </div>
              <div className="flex gap-2">
                <Button className="flex-1" asChild style={{ backgroundColor: WINE, color: "#fff" }}>
                  <Link href="/dashboard">Go to Dashboard</Link>
                </Button>
                <Button
                  variant="outline"
                  onClick={() => {
                    logout();
                    setAuthOpen(false);
                    toast({ title: "Signed out" });
                  }}
                >
                  <LogOut className="mr-1.5 h-3.5 w-3.5" /> Out
                </Button>
              </div>
            </div>
          ) : (
            <div>
              <div className="mb-4 grid grid-cols-2 gap-1 rounded-lg border border-[#E8DDD2] bg-white p-1 text-xs font-medium dark:border-zinc-800 dark:bg-[#0D0D0F]">
                <button
                  type="button"
                  onClick={() => setAuthTab("login")}
                  className={`rounded-md py-1.5 ${authTab === "login" ? "bg-[#B84A2D] text-white" : "text-[#B84A2D] dark:text-zinc-300"}`}
                >
                  Log in
                </button>
                <button
                  type="button"
                  onClick={() => setAuthTab("register")}
                  className={`rounded-md py-1.5 ${authTab === "register" ? "bg-[#B84A2D] text-white" : "text-[#B84A2D] dark:text-zinc-300"}`}
                >
                  Sign up
                </button>
              </div>

              {authTab === "login" ? (
                <form onSubmit={handleLogin} className="space-y-3">
                  <div className="space-y-1">
                    <Label htmlFor="rv-login-email" className="text-xs">Email</Label>
                    <Input
                      id="rv-login-email"
                      type="email"
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      className="border-[#E8DDD2] bg-white text-xs dark:border-zinc-700 dark:bg-[#0D0D0F] dark:text-zinc-100"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="rv-login-pass" className="text-xs">Password</Label>
                    <div className="relative">
                      <Input
                        id="rv-login-pass"
                        type={showPass ? "text" : "password"}
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        className="border-[#E8DDD2] bg-white pr-8 text-xs dark:border-zinc-700 dark:bg-[#0D0D0F] dark:text-zinc-100"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPass((v) => !v)}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-[#1F1A17]/50"
                      >
                        {showPass ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
                      </button>
                    </div>
                  </div>
                  <Button type="submit" disabled={submitting} className="w-full" style={{ backgroundColor: WINE, color: "#fff" }}>
                    {submitting ? "Signing in..." : "Sign in"}
                  </Button>
                </form>
              ) : (
                <form onSubmit={handleRegister} className="space-y-3">
                  <div className="space-y-1">
                    <Label htmlFor="rv-reg-name" className="text-xs">Full name</Label>
                    <Input
                      id="rv-reg-name"
                      value={regName}
                      onChange={(e) => setRegName(e.target.value)}
                      className="border-[#E8DDD2] bg-white text-xs dark:border-zinc-700 dark:bg-[#0D0D0F] dark:text-zinc-100"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="rv-reg-email" className="text-xs">Email</Label>
                    <Input
                      id="rv-reg-email"
                      type="email"
                      value={regEmail}
                      onChange={(e) => setRegEmail(e.target.value)}
                      className="border-[#E8DDD2] bg-white text-xs dark:border-zinc-700 dark:bg-[#0D0D0F] dark:text-zinc-100"
                      required
                    />
                  </div>
                  <div className="space-y-1">
                    <Label htmlFor="rv-reg-pass" className="text-xs">Password</Label>
                    <Input
                      id="rv-reg-pass"
                      type={showPass ? "text" : "password"}
                      value={regPassword}
                      onChange={(e) => setRegPassword(e.target.value)}
                      className="border-[#E8DDD2] bg-white text-xs dark:border-zinc-700 dark:bg-[#0D0D0F] dark:text-zinc-100"
                      required
                    />
                  </div>
                  <Button type="submit" disabled={submitting} className="w-full" style={{ backgroundColor: WINE, color: "#fff" }}>
                    {submitting ? "Creating..." : "Create account"}
                  </Button>
                </form>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
