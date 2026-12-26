"use client";
import { motion } from "framer-motion";
import { Logo } from "@/components/shared/logo";
import { Waveform } from "@/components/shared/waveform";
import { ReactNode } from "react";
import { ThemeToggle } from "@/components/shared/theme-toggle";
import Link from "next/link";

export function AuthShell({
  title,
  description,
  children,
  footer,
}: {
  title: string;
  description: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="min-h-screen bg-background text-foreground antialiased selection:bg-primary/20">
      <div className="grid min-h-screen lg:grid-cols-12">
        {/* Editorial Studio Left Column */}
        <div className="relative hidden flex-col justify-between overflow-hidden border-r border-border bg-card p-10 lg:col-span-5 lg:flex xl:col-span-4 xl:p-12">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-primary/10 blur-[80px]"
          />
          <div className="relative z-10">
            <Link href="/" className="inline-block focus:outline-none">
              <Logo showWordmark={true} />
            </Link>
            <div className="mt-16 space-y-6">
              <p className="text-[11px] font-medium uppercase tracking-[0.2em] text-primary/80">
                Video Editing &bull; Motion &bull; Local AI
              </p>

              <blockquote className="font-display text-3xl font-medium leading-[1.18] tracking-[-0.02em] text-foreground">
                We turn raw footage into{" "}
                <span className="font-serifEditorial italic font-normal text-primary">
                  visual stories.
                </span>
              </blockquote>

              <p className="text-sm leading-relaxed text-muted-foreground">
                Local Faster-Whisper transcription, Ollama summarization, and a CapCut-grade multi-track timeline — all in one quiet creative workspace.
              </p>

              <div className="pt-2">
                <Waveform bars={36} className="h-6 text-primary" />
              </div>
            </div>
          </div>

          <div className="relative z-10 flex items-center justify-between border-t border-border pt-6 font-mono text-[11px] text-muted-foreground">
            <span>Repurpose.ai Studio</span>
            <span className="inline-flex items-center gap-1.5 text-primary">
              <span className="h-1.5 w-1.5 rounded-full bg-primary" />
              Local Ready
            </span>
          </div>
        </div>

        {/* Auth Form Right Column */}
        <div className="flex flex-col justify-between px-4 py-8 sm:px-8 md:px-12 lg:col-span-7 lg:p-12 xl:col-span-8">
          <div className="flex items-center justify-between">
            <Link href="/" className="lg:hidden">
              <Logo showWordmark={true} />
            </Link>
            <div className="ml-auto flex items-center gap-2">
              <Link href="/" className="text-xs font-medium text-muted-foreground hover:text-primary px-2">
                Back to home
              </Link>
              <ThemeToggle />
            </div>
          </div>

          <div className="mx-auto my-auto w-full max-w-sm py-8 sm:max-w-md">
            <motion.div
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
              className="rounded-2xl border border-border bg-card p-7 shadow-[0_24px_60px_-30px_rgba(184,74,45,0.2)] sm:p-8"
            >
              <div className="mb-6">
                <h1 className="font-display text-2xl font-medium tracking-tight text-foreground">{title}</h1>
                <p className="mt-1 text-xs text-muted-foreground">{description}</p>
              </div>

              {children}

              {footer && (
                <div className="mt-6 border-t border-border pt-4 text-center text-xs text-muted-foreground">
                  {footer}
                </div>
              )}
            </motion.div>
          </div>

          <div className="text-center font-mono text-[11px] text-muted-foreground">
            <span>&copy; {new Date().getFullYear()} Repurpose.ai Studio</span>
          </div>
        </div>
      </div>
    </div>
  );
}
