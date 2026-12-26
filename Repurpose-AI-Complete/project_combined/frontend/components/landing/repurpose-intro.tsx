"use client";

import { useEffect, useState } from "react";
import { motion, AnimatePresence, useReducedMotion } from "framer-motion";

interface RepurposeIntroProps {
  onComplete: () => void;
}

const WORD = "Repurpose".split("");

export function RepurposeIntro({ onComplete }: RepurposeIntroProps) {
  const prefersReduced = useReducedMotion();
  const [visible, setVisible] = useState(true);

  useEffect(() => {
    if (prefersReduced) {
      setVisible(false);
      onComplete();
      return;
    }

    const timer = window.setTimeout(() => {
      setVisible(false);
      onComplete();
    }, 2350);

    return () => window.clearTimeout(timer);
  }, [prefersReduced, onComplete]);

  const handleSkip = () => {
    setVisible(false);
    onComplete();
  };

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key="repurpose-intro-overlay"
          initial={{ y: 0, opacity: 1 }}
          exit={{
            y: "-100%",
            opacity: 0.98,
            transition: { duration: 0.72, ease: [0.76, 0, 0.24, 1] },
          }}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center overflow-hidden bg-[#111113] text-white"
          aria-label="Repurpose.ai opening animation"
        >
          {/* Minimal camera viewfinder corner brackets */}
          <div aria-hidden="true" className="pointer-events-none fixed inset-6 sm:inset-10">
            <span className="absolute left-0 top-0 h-5 w-5 border-l border-t border-white/20" />
            <span className="absolute right-0 top-0 h-5 w-5 border-r border-t border-white/20" />
            <span className="absolute bottom-0 left-0 h-5 w-5 border-b border-l border-white/20" />
            <span className="absolute bottom-0 right-0 h-5 w-5 border-b border-r border-white/20" />
          </div>

          {/* Center Logo + Staggered Wordmark */}
          <div className="relative flex flex-col items-center px-6 text-center">
            {/* Animated Film-Frame Logo Mark */}
            <motion.svg
              viewBox="0 0 64 64"
              fill="none"
              className="mb-6 h-16 w-16 sm:h-20 sm:w-20"
              initial={{ scale: 0.72, opacity: 0 }}
              animate={{ scale: 1, opacity: 1 }}
              transition={{ duration: 0.55, ease: [0.22, 1, 0.36, 1] }}
              aria-hidden="true"
            >
              <motion.rect
                x="4"
                y="8"
                width="56"
                height="48"
                rx="14"
                fill="#B84A2D"
                initial={{ pathLength: 0, fillOpacity: 0 }}
                animate={{ pathLength: 1, fillOpacity: 1 }}
                transition={{ duration: 0.65, ease: [0.22, 1, 0.36, 1] }}
              />
              {[18, 29, 40].map((y, idx) => (
                <motion.rect
                  key={y}
                  x="14"
                  y={y}
                  width="6"
                  height="6"
                  rx="1.5"
                  fill="#FFFFFF"
                  initial={{ scale: 0, opacity: 0 }}
                  animate={{ scale: 1, opacity: 0.92 }}
                  transition={{ delay: 0.25 + idx * 0.08, duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
                />
              ))}
              <motion.path
                d="M28 20L46 32L28 44V20Z"
                fill="#FFFFFF"
                initial={{ scale: 0.4, opacity: 0, x: -4 }}
                animate={{ scale: 1, opacity: 1, x: 0 }}
                transition={{ delay: 0.42, duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
              />
            </motion.svg>

            {/* Staggered Wordmark Reveal */}
            <div className="flex items-baseline overflow-hidden">
              {WORD.map((char, i) => (
                <motion.span
                  key={`${char}-${i}`}
                  initial={{ y: "110%", opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  transition={{
                    delay: 0.38 + i * 0.042,
                    duration: 0.48,
                    ease: [0.22, 1, 0.36, 1],
                  }}
                  className="font-display text-4xl font-semibold tracking-[-0.03em] text-white sm:text-6xl md:text-7xl"
                >
                  {char}
                </motion.span>
              ))}
              <motion.span
                initial={{ y: "110%", opacity: 0 }}
                animate={{ y: 0, opacity: 1 }}
                transition={{
                  delay: 0.82,
                  duration: 0.48,
                  ease: [0.22, 1, 0.36, 1],
                }}
                className="font-serifEditorial italic text-4xl font-normal text-[#DF7457] sm:text-6xl md:text-7xl"
              >
                .ai
              </motion.span>
            </div>

            {/* Quiet Tagline */}
            <motion.p
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 1.05, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
              className="mt-4 font-mono text-[11px] uppercase tracking-[0.26em] text-zinc-400 sm:text-xs"
            >
              Video Editing &bull; Motion &bull; Local AI
            </motion.p>

            {/* Minimal Progress Sweep Line */}
            <div className="mt-8 h-[2px] w-48 overflow-hidden rounded-full bg-white/10 sm:w-56">
              <motion.div
                className="h-full origin-left bg-[#DF7457]"
                initial={{ scaleX: 0 }}
                animate={{ scaleX: 1 }}
                transition={{ duration: 1.95, ease: [0.22, 1, 0.36, 1] }}
              />
            </div>
          </div>

          {/* Subtle Skip Button */}
          <button
            type="button"
            onClick={handleSkip}
            className="fixed bottom-8 right-8 rounded-full border border-white/15 bg-white/5 px-4 py-1.5 font-mono text-[11px] uppercase tracking-[0.14em] text-zinc-300 transition-colors hover:border-white/30 hover:bg-white/10 hover:text-white"
          >
            Skip intro
          </button>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
