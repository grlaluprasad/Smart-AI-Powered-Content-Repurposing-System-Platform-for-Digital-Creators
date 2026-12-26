"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  Wand2,
  Gauge,
  Move,
  Pipette,
  Sticker,
  SlidersHorizontal,
  AudioWaveform,
  Plus,
  Trash2,
  Keyboard,
  RotateCcw,
} from "lucide-react";

// ===================== TYPES & PRESETS =====================

export type TransitionPresetId =
  | "none"
  | "crossfade"
  | "dip-black"
  | "slide-left"
  | "slide-right"
  | "zoom-in"
  | "zoom-out"
  | "wipe"
  | "flash";

export const TRANSITION_PRESETS: Array<{ id: TransitionPresetId; name: string; tag: string }> = [
  { id: "none", name: "None", tag: "Hard cut" },
  { id: "crossfade", name: "Crossfade", tag: "Smooth" },
  { id: "dip-black", name: "Dip to Black", tag: "Cinema" },
  { id: "slide-left", name: "Slide Left", tag: "Push" },
  { id: "slide-right", name: "Slide Right", tag: "Push" },
  { id: "zoom-in", name: "Zoom In", tag: "Dynamic" },
  { id: "zoom-out", name: "Zoom Out", tag: "Reveal" },
  { id: "wipe", name: "Linear Wipe", tag: "Clean" },
  { id: "flash", name: "White Flash", tag: "Beat" },
];

export type SpeedCurveId = "normal" | "montage" | "hero" | "bullet" | "jump-cut" | "flash-in" | "flash-out";

export const SPEED_CURVES: Array<{ id: SpeedCurveId; name: string; points: number[] }> = [
  { id: "normal", name: "Normal (1x)", points: [1, 1, 1, 1, 1] },
  { id: "montage", name: "Montage", points: [0.8, 2.2, 0.7, 2.4, 1.0] },
  { id: "hero", name: "Hero", points: [2.2, 0.5, 0.45, 0.55, 2.2] },
  { id: "bullet", name: "Bullet", points: [2.5, 0.4, 0.4, 1.6, 2.5] },
  { id: "jump-cut", name: "Jump Cut", points: [1.0, 2.6, 0.6, 2.6, 1.0] },
  { id: "flash-in", name: "Flash In", points: [3.0, 1.8, 1.0, 0.9, 0.8] },
  { id: "flash-out", name: "Flash Out", points: [0.8, 0.9, 1.2, 2.0, 3.0] },
];

export type KeyframePresetId =
  | "none"
  | "ken-burns-in"
  | "ken-burns-out"
  | "pan-left"
  | "pan-right"
  | "pop-in"
  | "slow-float";

export const KEYFRAME_PRESETS: Array<{ id: KeyframePresetId; name: string; desc: string }> = [
  { id: "none", name: "Static", desc: "No camera motion" },
  { id: "ken-burns-in", name: "Zoom In", desc: "1.0x to 1.18x" },
  { id: "ken-burns-out", name: "Zoom Out", desc: "1.18x to 1.0x" },
  { id: "pan-left", name: "Pan Left", desc: "Smooth track" },
  { id: "pan-right", name: "Pan Right", desc: "Smooth track" },
  { id: "pop-in", name: "Pop In", desc: "Quick punch entry" },
  { id: "slow-float", name: "Slow Float", desc: "Subtle drift" },
];

export type BlendModeId = "source-over" | "screen" | "multiply" | "overlay" | "soft-light" | "hard-light";

export const BLEND_MODES: Array<{ id: BlendModeId; name: string }> = [
  { id: "source-over", name: "Normal" },
  { id: "screen", name: "Screen" },
  { id: "multiply", name: "Multiply" },
  { id: "overlay", name: "Overlay" },
  { id: "soft-light", name: "Soft Light" },
  { id: "hard-light", name: "Hard Light" },
];

export interface StickerItem {
  id: string;
  label: string;
  sublabel?: string;
  style: "subscribe" | "lower-third" | "live" | "chapter" | "callout" | "rating";
  start: number;
  end: number;
  xPct: number; // 0-100
  yPct: number; // 0-100
  scale: number;
  accentColor: string;
}

export const STICKER_TEMPLATES: Array<Omit<StickerItem, "id" | "start" | "end">> = [
  { label: "SUBSCRIBE", sublabel: "New video weekly", style: "subscribe", xPct: 50, yPct: 82, scale: 1, accentColor: "#ef4444" },
  { label: "HOST NAME", sublabel: "Creator & Editor", style: "lower-third", xPct: 26, yPct: 78, scale: 1, accentColor: "#f59e0b" },
  { label: "LIVE NOW", style: "live", xPct: 18, yPct: 12, scale: 1, accentColor: "#ef4444" },
  { label: "CHAPTER 01", sublabel: "Key Breakdown", style: "chapter", xPct: 50, yPct: 14, scale: 1, accentColor: "#f59e0b" },
  { label: "WATCH THIS", style: "callout", xPct: 72, yPct: 30, scale: 1, accentColor: "#eab308" },
  { label: "5.0 / 5.0", sublabel: "Verified Pick", style: "rating", xPct: 50, yPct: 24, scale: 1, accentColor: "#22c55e" },
];

export interface CapCutFxState {
  transitionIn: TransitionPresetId;
  transitionOut: TransitionPresetId;
  transitionDuration: number; // seconds
  speedCurve: SpeedCurveId;
  keyframePreset: KeyframePresetId;
  chromaEnabled: boolean;
  chromaColor: string; // hex
  chromaSimilarity: number; // 0-100
  chromaSmoothness: number; // 0-100
  blendMode: BlendModeId;
  beautySmooth: number; // 0-100 (subtle soften)
  beautyClarity: number; // 0-100 (contrast bump)
  audioFadeIn: number; // seconds
  audioFadeOut: number; // seconds
  vocalEnhance: boolean;
  noiseReduction: boolean;
  beatSyncEnabled: boolean;
  beatBpm: number;
  stickers: StickerItem[];
  freezeFrameAt: number | null;
}

export const DEFAULT_CAPCUT_FX: CapCutFxState = {
  transitionIn: "crossfade",
  transitionOut: "none",
  transitionDuration: 0.6,
  speedCurve: "normal",
  keyframePreset: "none",
  chromaEnabled: false,
  chromaColor: "#00ff00",
  chromaSimilarity: 32,
  chromaSmoothness: 18,
  blendMode: "source-over",
  beautySmooth: 0,
  beautyClarity: 0,
  audioFadeIn: 0.4,
  audioFadeOut: 0.6,
  vocalEnhance: false,
  noiseReduction: false,
  beatSyncEnabled: true,
  beatBpm: 120,
  stickers: [],
  freezeFrameAt: null,
};

// ===================== CANVAS MATH HELPERS =====================

export function evaluateSpeedCurve(curveId: SpeedCurveId, t01: number): number {
  const curve = SPEED_CURVES.find((c) => c.id === curveId) || SPEED_CURVES[0];
  const pts = curve.points;
  const clamped = Math.max(0, Math.min(1, t01));
  const pos = clamped * (pts.length - 1);
  const idx = Math.floor(pos);
  const frac = pos - idx;
  const a = pts[idx];
  const b = pts[Math.min(pts.length - 1, idx + 1)];
  return a + (b - a) * frac;
}

export function evaluateKeyframe(
  presetId: KeyframePresetId,
  t01: number
): { scale: number; offsetX: number; offsetY: number } {
  const t = Math.max(0, Math.min(1, t01));
  // Smooth ease-in-out
  const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

  switch (presetId) {
    case "ken-burns-in":
      return { scale: 1 + ease * 0.18, offsetX: 0, offsetY: 0 };
    case "ken-burns-out":
      return { scale: 1.18 - ease * 0.18, offsetX: 0, offsetY: 0 };
    case "pan-left":
      return { scale: 1.14, offsetX: (0.5 - ease) * 0.08, offsetY: 0 };
    case "pan-right":
      return { scale: 1.14, offsetX: (ease - 0.5) * 0.08, offsetY: 0 };
    case "pop-in": {
      const p = Math.min(1, t * 5);
      const pop = 1 + Math.sin(p * Math.PI) * 0.08 + (p < 1 ? (1 - p) * -0.14 : 0);
      return { scale: Math.max(0.85, pop), offsetX: 0, offsetY: 0 };
    }
    case "slow-float":
      return {
        scale: 1.06,
        offsetX: Math.sin(t * Math.PI * 2) * 0.015,
        offsetY: Math.cos(t * Math.PI * 2) * 0.015,
      };
    default:
      return { scale: 1, offsetX: 0, offsetY: 0 };
  }
}

export function drawCapCutSticker(
  ctx: CanvasRenderingContext2D,
  sticker: StickerItem,
  targetW: number,
  targetH: number
) {
  const x = (sticker.xPct / 100) * targetW;
  const y = (sticker.yPct / 100) * targetH;
  const baseFont = Math.round(targetW * 0.032 * sticker.scale);

  ctx.save();
  ctx.translate(x, y);

  if (sticker.style === "subscribe") {
    const padX = Math.round(baseFont * 1.1);
    const h = Math.round(baseFont * 2.2);
    ctx.font = `700 ${baseFont}px sans-serif`;
    const w = Math.max(baseFont * 6, ctx.measureText(sticker.label).width + padX * 2);
    ctx.fillStyle = sticker.accentColor;
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, h * 0.25);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(sticker.label, 0, 1);
  } else if (sticker.style === "lower-third") {
    const h = Math.round(baseFont * 2.7);
    const w = Math.round(targetW * 0.44 * sticker.scale);
    ctx.fillStyle = "rgba(15, 15, 18, 0.88)";
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, 10);
    ctx.fill();
    ctx.fillStyle = sticker.accentColor;
    ctx.fillRect(-w / 2, -h / 2, Math.max(6, Math.round(targetW * 0.008)), h);
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${Math.round(baseFont * 0.95)}px sans-serif`;
    ctx.fillText(sticker.label, -w / 2 + baseFont * 0.8, -h / 2 + baseFont * 0.45);
    if (sticker.sublabel) {
      ctx.fillStyle = "rgba(212, 212, 216, 0.9)";
      ctx.font = `400 ${Math.round(baseFont * 0.65)}px sans-serif`;
      ctx.fillText(sticker.sublabel, -w / 2 + baseFont * 0.8, -h / 2 + baseFont * 1.55);
    }
  } else if (sticker.style === "live") {
    const h = Math.round(baseFont * 1.6);
    const w = Math.round(baseFont * 5.2);
    ctx.fillStyle = "rgba(15, 15, 18, 0.85)";
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, h / 2);
    ctx.fill();
    ctx.fillStyle = sticker.accentColor;
    ctx.beginPath();
    ctx.arc(-w / 2 + baseFont * 0.85, 0, Math.max(4, baseFont * 0.22), 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.font = `700 ${Math.round(baseFont * 0.72)}px monospace`;
    ctx.textAlign = "left";
    ctx.textBaseline = "middle";
    ctx.fillText(sticker.label, -w / 2 + baseFont * 1.4, 1);
  } else {
    const h = Math.round(baseFont * (sticker.sublabel ? 2.4 : 1.7));
    ctx.font = `700 ${Math.round(baseFont * 0.85)}px sans-serif`;
    const w = Math.max(baseFont * 5, ctx.measureText(sticker.label).width + baseFont * 1.6);
    ctx.fillStyle = "rgba(15, 15, 18, 0.86)";
    ctx.strokeStyle = sticker.accentColor;
    ctx.lineWidth = Math.max(2, Math.round(targetW * 0.003));
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, 10);
    ctx.fill();
    ctx.stroke();
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = sticker.accentColor;
    ctx.fillText(sticker.label, 0, sticker.sublabel ? -baseFont * 0.35 : 0);
    if (sticker.sublabel) {
      ctx.fillStyle = "#f4f4f5";
      ctx.font = `500 ${Math.round(baseFont * 0.58)}px sans-serif`;
      ctx.fillText(sticker.sublabel, 0, baseFont * 0.48);
    }
  }

  ctx.restore();
}

export function drawTransitionOverlay(
  ctx: CanvasRenderingContext2D,
  fx: CapCutFxState,
  elapsedInClip: number,
  remainingInClip: number,
  targetW: number,
  targetH: number
) {
  const dur = Math.max(0.15, fx.transitionDuration);

  const renderPhase = (preset: TransitionPresetId, progress01: number, isOut: boolean) => {
    if (preset === "none") return;
    const p = Math.max(0, Math.min(1, progress01));
    const alpha = isOut ? p : 1 - p;

    ctx.save();
    if (preset === "crossfade" || preset === "dip-black") {
      ctx.fillStyle = `rgba(0, 0, 0, ${alpha * (preset === "dip-black" ? 1 : 0.72)})`;
      ctx.fillRect(0, 0, targetW, targetH);
    } else if (preset === "flash") {
      ctx.fillStyle = `rgba(255, 255, 255, ${alpha * 0.9})`;
      ctx.fillRect(0, 0, targetW, targetH);
    } else if (preset === "wipe") {
      ctx.fillStyle = "#09090b";
      const w = targetW * alpha;
      ctx.fillRect(isOut ? targetW - w : 0, 0, w, targetH);
    } else if (preset === "slide-left") {
      ctx.fillStyle = "rgba(9, 9, 11, 0.92)";
      ctx.fillRect(isOut ? targetW * (1 - p) : -targetW * p, 0, targetW, targetH);
    } else if (preset === "slide-right") {
      ctx.fillStyle = "rgba(9, 9, 11, 0.92)";
      ctx.fillRect(isOut ? -targetW * (1 - p) : targetW * p, 0, targetW, targetH);
    }
    ctx.restore();
  };

  if (fx.transitionIn !== "none" && elapsedInClip >= 0 && elapsedInClip < dur) {
    renderPhase(fx.transitionIn, elapsedInClip / dur, false);
  }
  if (fx.transitionOut !== "none" && remainingInClip >= 0 && remainingInClip < dur) {
    renderPhase(fx.transitionOut, 1 - remainingInClip / dur, true);
  }
}

export function applyChromaKeyOverlay(
  ctx: CanvasRenderingContext2D,
  targetW: number,
  targetH: number,
  hexColor: string,
  similarity: number,
  smoothness: number
) {
  // Parse target hex
  const clean = hexColor.replace("#", "");
  if (clean.length !== 6) return;
  const kr = parseInt(clean.slice(0, 2), 16);
  const kg = parseInt(clean.slice(2, 4), 16);
  const kb = parseInt(clean.slice(4, 6), 16);

  try {
    const frame = ctx.getImageData(0, 0, targetW, targetH);
    const data = frame.data;
    const thresh = (similarity / 100) * 260;
    const soft = Math.max(1, (smoothness / 100) * 120);

    for (let i = 0; i < data.length; i += 4) {
      const dr = data[i] - kr;
      const dg = data[i + 1] - kg;
      const db = data[i + 2] - kb;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      if (dist < thresh) {
        data[i + 3] = 0;
      } else if (dist < thresh + soft) {
        data[i + 3] = Math.round(((dist - thresh) / soft) * 255);
      }
    }
    ctx.putImageData(frame, 0, 0);
  } catch {
    // Ignore tainted canvas errors gracefully
  }
}

// ===================== PRO PANEL UI =====================

interface CapCutProPanelProps {
  fx: CapCutFxState;
  onChange: (patch: Partial<CapCutFxState>) => void;
  currentTime: number;
  duration: number;
  onOpenShortcuts: () => void;
  onReset: () => void;
}

type ProSection = "transitions" | "speed" | "keyframes" | "chroma" | "stickers" | "audio";

export function CapCutProPanel({
  fx,
  onChange,
  currentTime,
  duration,
  onOpenShortcuts,
  onReset,
}: CapCutProPanelProps) {
  const [section, setSection] = useState<ProSection>("transitions");
  const [customStickerText, setCustomStickerText] = useState("");

  const addSticker = (tpl: Omit<StickerItem, "id" | "start" | "end">) => {
    const start = Number(currentTime.toFixed(1));
    const end = Number(Math.min(duration || 60, start + 5).toFixed(1));
    const item: StickerItem = {
      ...tpl,
      id: `stk-${Date.now()}-${Math.floor(Math.random() * 999)}`,
      label: customStickerText.trim() || tpl.label,
      start,
      end,
    };
    onChange({ stickers: [...fx.stickers, item] });
    setCustomStickerText("");
  };

  const removeSticker = (id: string) => {
    onChange({ stickers: fx.stickers.filter((s) => s.id !== id) });
  };

  const sections: Array<{ id: ProSection; label: string; icon: any }> = [
    { id: "transitions", label: "Trans.", icon: Wand2 },
    { id: "speed", label: "Curve", icon: Gauge },
    { id: "keyframes", label: "Motion", icon: Move },
    { id: "chroma", label: "Cutout", icon: Pipette },
    { id: "stickers", label: "Stickers", icon: Sticker },
    { id: "audio", label: "Audio+", icon: AudioWaveform },
  ];

  return (
    <div className="space-y-3 border-t border-border pt-3">
      <div className="flex items-center justify-between">
        <span className="flex items-center gap-1.5 text-[11px] font-semibold text-foreground">
          <SlidersHorizontal className="h-3.5 w-3.5 text-primary" />
          CapCut Pro Tools
        </span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onOpenShortcuts}
            className="inline-flex items-center gap-1 rounded border border-border bg-secondary/60 px-1.5 py-0.5 text-[10px] text-muted-foreground hover:text-foreground"
            title="Keyboard shortcuts"
          >
            <Keyboard className="h-3 w-3" /> Keys
          </button>
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center rounded border border-border bg-secondary/60 p-1 text-muted-foreground hover:text-foreground"
            title="Reset Pro FX"
          >
            <RotateCcw className="h-3 w-3" />
          </button>
        </div>
      </div>

      {/* Compact section switcher */}
      <div className="grid grid-cols-3 gap-1">
        {sections.map((s) => {
          const Icon = s.icon;
          const active = section === s.id;
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => setSection(s.id)}
              className={cn(
                "flex items-center justify-center gap-1 rounded-md border px-2 py-1.5 text-[10px] font-medium transition-colors",
                active
                  ? "border-primary bg-primary/15 text-primary"
                  : "border-border bg-secondary/40 text-muted-foreground hover:text-foreground"
              )}
            >
              <Icon className="h-3 w-3 shrink-0" />
              <span>{s.label}</span>
            </button>
          );
        })}
      </div>

      {/* TRANSITIONS */}
      {section === "transitions" && (
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label className="text-[11px] text-muted-foreground">Transition In</Label>
            <div className="grid grid-cols-3 gap-1">
              {TRANSITION_PRESETS.map((tr) => (
                <button
                  key={tr.id}
                  type="button"
                  onClick={() => onChange({ transitionIn: tr.id })}
                  className={cn(
                    "rounded border px-1.5 py-1.5 text-left transition-colors",
                    fx.transitionIn === tr.id
                      ? "border-primary bg-primary/15 text-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  )}
                >
                  <p className="truncate text-[10px] font-medium">{tr.name}</p>
                  <p className="text-[9px] text-muted-foreground">{tr.tag}</p>
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-1.5">
            <Label className="text-[11px] text-muted-foreground">Transition Out</Label>
            <select
              value={fx.transitionOut}
              onChange={(e) => onChange({ transitionOut: e.target.value as TransitionPresetId })}
              className="h-8 w-full rounded-md border border-border bg-secondary/40 px-2 text-xs text-foreground"
            >
              {TRANSITION_PRESETS.map((tr) => (
                <option key={tr.id} value={tr.id}>
                  {tr.name} ({tr.tag})
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-muted-foreground">Duration</span>
              <span className="font-mono text-foreground">{fx.transitionDuration.toFixed(1)}s</span>
            </div>
            <input
              type="range"
              min={0.2}
              max={2.0}
              step={0.1}
              value={fx.transitionDuration}
              onChange={(e) => onChange({ transitionDuration: Number(e.target.value) })}
              className="w-full accent-amber-500"
            />
          </div>
        </div>
      )}

      {/* SPEED RAMPING CURVES */}
      {section === "speed" && (
        <div className="space-y-2.5">
          <Label className="text-[11px] text-muted-foreground">Speed Curve Preset</Label>
          <div className="space-y-1.5">
            {SPEED_CURVES.map((c) => {
              const active = fx.speedCurve === c.id;
              return (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onChange({ speedCurve: c.id })}
                  className={cn(
                    "flex w-full items-center justify-between rounded-md border px-2.5 py-2 text-left transition-colors",
                    active
                      ? "border-primary bg-primary/15 text-foreground"
                      : "border-border bg-card text-muted-foreground hover:text-foreground"
                  )}
                >
                  <span className="text-[11px] font-medium">{c.name}</span>
                  {/* Mini SVG curve preview */}
                  <svg width="56" height="18" viewBox="0 0 56 18" className="shrink-0">
                    <polyline
                      fill="none"
                      stroke={active ? "#f59e0b" : "currentColor"}
                      strokeWidth="1.75"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      points={c.points
                        .map((v, i) => `${(i / (c.points.length - 1)) * 52 + 2},${16 - Math.min(3, v) * 4.5}`)
                        .join(" ")}
                    />
                  </svg>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* KEYFRAMES & MOTION */}
      {section === "keyframes" && (
        <div className="space-y-2.5">
          <Label className="text-[11px] text-muted-foreground">Camera Keyframe Motion</Label>
          <div className="grid grid-cols-2 gap-1.5">
            {KEYFRAME_PRESETS.map((k) => (
              <button
                key={k.id}
                type="button"
                onClick={() => onChange({ keyframePreset: k.id })}
                className={cn(
                  "rounded-md border p-2 text-left transition-colors",
                  fx.keyframePreset === k.id
                    ? "border-primary bg-primary/15 text-foreground"
                    : "border-border bg-card text-muted-foreground hover:text-foreground"
                )}
              >
                <p className="text-[11px] font-medium">{k.name}</p>
                <p className="text-[9px] text-muted-foreground">{k.desc}</p>
              </button>
            ))}
          </div>

          <div className="space-y-1.5 pt-2 border-t border-border">
            <Label className="text-[11px] text-muted-foreground">Blend Mode</Label>
            <select
              value={fx.blendMode}
              onChange={(e) => onChange({ blendMode: e.target.value as BlendModeId })}
              className="h-8 w-full rounded-md border border-border bg-secondary/40 px-2 text-xs text-foreground"
            >
              {BLEND_MODES.map((m) => (
                <option key={m.id} value={m.id}>{m.name}</option>
              ))}
            </select>
          </div>
        </div>
      )}

      {/* CHROMA KEY (GREEN SCREEN) & RETOUCH */}
      {section === "chroma" && (
        <div className="space-y-3">
          <div className="flex items-center justify-between rounded-md border border-border bg-secondary/40 px-2.5 py-2">
            <div>
              <p className="text-[11px] font-medium text-foreground">Chroma Key (Cutout)</p>
              <p className="text-[10px] text-muted-foreground">Remove solid background color</p>
            </div>
            <Switch
              checked={fx.chromaEnabled}
              onCheckedChange={(v) => onChange({ chromaEnabled: v })}
            />
          </div>

          {fx.chromaEnabled && (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <Label className="text-[11px] text-muted-foreground">Key Color</Label>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onChange({ chromaColor: "#00ff00" })}
                    className="h-5 w-5 rounded border border-border bg-green-500"
                    title="Green screen"
                  />
                  <button
                    type="button"
                    onClick={() => onChange({ chromaColor: "#0055ff" })}
                    className="h-5 w-5 rounded border border-border bg-blue-600"
                    title="Blue screen"
                  />
                  <input
                    type="color"
                    value={fx.chromaColor}
                    onChange={(e) => onChange({ chromaColor: e.target.value })}
                    className="h-6 w-8 cursor-pointer rounded border border-border bg-transparent"
                  />
                </div>
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-muted-foreground">Similarity</span>
                  <span className="font-mono">{fx.chromaSimilarity}%</span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={85}
                  value={fx.chromaSimilarity}
                  onChange={(e) => onChange({ chromaSimilarity: Number(e.target.value) })}
                  className="w-full accent-amber-500"
                />
              </div>
              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-muted-foreground">Edge Smoothness</span>
                  <span className="font-mono">{fx.chromaSmoothness}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={80}
                  value={fx.chromaSmoothness}
                  onChange={(e) => onChange({ chromaSmoothness: Number(e.target.value) })}
                  className="w-full accent-amber-500"
                />
              </div>
            </div>
          )}

          <div className="space-y-2 border-t border-border pt-2">
            <p className="text-[11px] font-medium text-foreground">Beauty & Retouch</p>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-muted-foreground">Soft Smooth</span>
                <span className="font-mono">{fx.beautySmooth}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={fx.beautySmooth}
                onChange={(e) => onChange({ beautySmooth: Number(e.target.value) })}
                className="w-full accent-amber-500"
              />
            </div>
            <div className="space-y-1">
              <div className="flex justify-between text-[11px]">
                <span className="text-muted-foreground">Clarity</span>
                <span className="font-mono">{fx.beautyClarity}%</span>
              </div>
              <input
                type="range"
                min={0}
                max={100}
                value={fx.beautyClarity}
                onChange={(e) => onChange({ beautyClarity: Number(e.target.value) })}
                className="w-full accent-amber-500"
              />
            </div>
          </div>
        </div>
      )}

      {/* STICKERS & CALLOUTS */}
      {section === "stickers" && (
        <div className="space-y-2.5">
          <Input
            value={customStickerText}
            onChange={(e) => setCustomStickerText(e.target.value)}
            placeholder="Optional custom label..."
            className="h-7 text-xs"
          />
          <div className="grid grid-cols-2 gap-1.5">
            {STICKER_TEMPLATES.map((tpl) => (
              <button
                key={tpl.style}
                type="button"
                onClick={() => addSticker(tpl)}
                className="flex items-center justify-between rounded-md border border-border bg-card px-2 py-1.5 text-left text-[10px] hover:border-primary/60 hover:bg-primary/5"
              >
                <span className="truncate font-medium text-foreground">{tpl.label}</span>
                <Plus className="h-3 w-3 shrink-0 text-primary" />
              </button>
            ))}
          </div>

          {fx.stickers.length > 0 && (
            <div className="space-y-1.5 border-t border-border pt-2">
              <p className="text-[10px] font-medium text-muted-foreground">
                Active Stickers ({fx.stickers.length})
              </p>
              {fx.stickers.map((s) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between rounded border border-border bg-secondary/40 px-2 py-1 text-[10px]"
                >
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{s.label}</p>
                    <p className="font-mono text-[9px] text-muted-foreground">
                      {s.start.toFixed(1)}s – {s.end.toFixed(1)}s
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => removeSticker(s.id)}
                    className="p-1 text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* AUDIO STUDIO PRO */}
      {section === "audio" && (
        <div className="space-y-3">
          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-muted-foreground">Fade In</span>
              <span className="font-mono">{fx.audioFadeIn.toFixed(1)}s</span>
            </div>
            <input
              type="range"
              min={0}
              max={5}
              step={0.1}
              value={fx.audioFadeIn}
              onChange={(e) => onChange({ audioFadeIn: Number(e.target.value) })}
              className="w-full accent-amber-500"
            />
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-[11px]">
              <span className="text-muted-foreground">Fade Out</span>
              <span className="font-mono">{fx.audioFadeOut.toFixed(1)}s</span>
            </div>
            <input
              type="range"
              min={0}
              max={5}
              step={0.1}
              value={fx.audioFadeOut}
              onChange={(e) => onChange({ audioFadeOut: Number(e.target.value) })}
              className="w-full accent-amber-500"
            />
          </div>

          <div className="flex items-center justify-between text-[11px]">
            <span className="text-foreground">Vocal Enhance</span>
            <Switch checked={fx.vocalEnhance} onCheckedChange={(v) => onChange({ vocalEnhance: v })} />
          </div>
          <div className="flex items-center justify-between text-[11px]">
            <span className="text-foreground">Noise Reduction</span>
            <Switch checked={fx.noiseReduction} onCheckedChange={(v) => onChange({ noiseReduction: v })} />
          </div>
          <div className="space-y-1.5 border-t border-border pt-2">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-foreground">Beat Sync Markers</span>
              <Switch checked={fx.beatSyncEnabled} onCheckedChange={(v) => onChange({ beatSyncEnabled: v })} />
            </div>
            {fx.beatSyncEnabled && (
              <div className="flex justify-between text-[11px]">
                <span className="text-muted-foreground">Tempo</span>
                <span className="font-mono">{fx.beatBpm} BPM</span>
              </div>
            )}
            {fx.beatSyncEnabled && (
              <input
                type="range"
                min={70}
                max={180}
                value={fx.beatBpm}
                onChange={(e) => onChange({ beatBpm: Number(e.target.value) })}
                className="w-full accent-amber-500"
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}

// ===================== KEYBOARD SHORTCUTS MODAL =====================

export function CapCutShortcutsModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const shortcuts = [
    { key: "Space", desc: "Play / Pause preview" },
    { key: "S / Ctrl+B", desc: "Split active clip at playhead" },
    { key: "← / →", desc: "Step backward / forward 1 second" },
    { key: "M", desc: "Mute / unmute audio" },
    { key: "Ctrl+Z", desc: "Undo last timeline edit" },
    { key: "Ctrl+Y", desc: "Redo timeline edit" },
    { key: "Delete", desc: "Delete selected clip (when multiple)" },
  ];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-base">
            <Keyboard className="h-4 w-4 text-primary" />
            Editor Keyboard Shortcuts
          </DialogTitle>
          <DialogDescription className="text-xs">
            CapCut-style shortcuts for rapid timeline editing.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-2 py-2">
          {shortcuts.map((s) => (
            <div key={s.key} className="flex items-center justify-between rounded-md border border-border bg-secondary/40 px-3 py-2 text-xs">
              <span className="text-foreground">{s.desc}</span>
              <span className="keycap">{s.key}</span>
            </div>
          ))}
        </div>
        <div className="flex justify-end">
          <Button size="sm" variant="outline" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
