"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { PageHeader } from "@/components/shared/page-header";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  Search,
  Youtube,
  Instagram,
  Facebook,
  Sparkles,
  ArrowRight,
  Copy,
  Check,
  X,
  RefreshCw,
  FolderPlus,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { useLibraryStore } from "@/store/useLibraryStore";

interface TemplateItem {
  id: string;
  name: string;
  category: string;
  desc: string;
  uses: number;
  icon: any;
  gradient: string;
  promptPlaceholder: string;
  sampleTopic: string;
  generateOutput: (topic: string) => string;
}

const CATEGORIES = ["All", "YouTube", "Instagram", "Facebook"];

const TEMPLATES: TemplateItem[] = [
  {
    id: "yt-shorts-hook",
    name: "YouTube Shorts 3-Second Hook",
    category: "YouTube",
    desc: "High-retention opening lines and pacing designed to stop scrolling in the first 3 seconds.",
    uses: 4820,
    icon: Youtube,
    gradient: "from-red-500 to-orange-500",
    promptPlaceholder: "e.g. 5 AI tools that will save you 10 hours a week...",
    sampleTopic: "5 AI tools that will save you 10 hours every week",
    generateOutput: (topic) => `🎬 YOUTUBE SHORTS VIRAL SCRIPT
Topic: "${topic}"
Duration: 30-45 seconds
Aspect Ratio: 9:16 Vertical

[0:00 - 0:03] THE SCROLL-STOPPER HOOK:
"Most creators are wasting 10+ hours a week doing this manually. Here are 3 tools that change everything."
(Visual Cue: Fast zoom-in, glowing text overlay on screen)

[0:03 - 0:15] POINT 1 (THE SHOCK FACTOR):
"Tool #1 completely replaces 4 hours of tedious editing with a single prompt. If you're not using this yet, you're falling behind."

[0:15 - 0:28] POINT 2 (THE EXECUTION):
"Tool #2 automates multi-platform distribution. One upload automatically turns into an Instagram Reel, a YouTube Short, and a Facebook Video post."

[0:28 - 0:38] THE RETENTION CTA:
"Which tool do you use first? Save this Short before you forget, and follow for daily AI creator tactics."

#shorts #ai #productivity #creatoreconomy #tech`,
  },
  {
    id: "yt-chapters",
    name: "YouTube Video Chapters & SEO",
    category: "YouTube",
    desc: "Structured timestamps, searchable chapter titles, and an SEO-ranked video description.",
    uses: 3210,
    icon: Youtube,
    gradient: "from-red-600 to-rose-500",
    promptPlaceholder: "e.g. Masterclass on content automation and audience growth...",
    sampleTopic: "Masterclass on content automation and audience growth",
    generateOutput: (topic) => `📌 YOUTUBE VIDEO DESCRIPTION & CHAPTERS
Topic: "${topic}"

In this in-depth guide, we break down actionable workflows for "${topic}". Learn the step-by-step systems used by top media teams to maximize reach with minimal effort.

⏱️ TIMESTAMPS:
00:00 - The Biggest Content Bottleneck Today
01:45 - The Repurposing Pyramid Explained
04:12 - Setting Up Your Automated Pipeline
08:30 - Repurposing 1 Pillar Video into 10 Assets
12:15 - Audience Retention & Conversion Secrets
15:40 - Tools, Workflows & Free Resources

🔔 SUBSCRIBE for weekly creator breakdowns!
🌐 Free templates in the first pinned comment.`,
  },
  {
    id: "ig-carousel",
    name: "Instagram 7-Slide Value Carousel",
    category: "Instagram",
    desc: "Educational carousel layout optimized for saves, bookmarks, and direct shares.",
    uses: 5120,
    icon: Instagram,
    gradient: "from-pink-500 to-purple-500",
    promptPlaceholder: "e.g. The beginner guide to building a personal brand in 2026...",
    sampleTopic: "The beginner guide to building a personal brand in 2026",
    generateOutput: (topic) => `📸 INSTAGRAM CAROUSEL OUTLINE (7 SLIDES)
Theme: "${topic}"

SLIDE 1 (COVER):
Headline: "The Playbook for: ${topic}"
Sub: "Swipe to steal the exact system →"
Visual: Minimalist typography with gradient accent

SLIDE 2:
"Problem: Creating 1 post a day burns you out."
Key Takeaway: Build ONE pillar asset per week instead.

SLIDE 3:
"The 1-to-10 Framework:"
1 Long-Form Video =
• 3 Instagram Reels
• 1 YouTube Short
• 1 Facebook Video Post

SLIDE 4:
"Step 1: Focus on the first 3 seconds."
If your opening hook is weak, nobody sees your value.

SLIDE 5:
"Step 2: Format for the platform."
Text needs line breaks. Video needs subtitles. Graphics need contrast.

SLIDE 6 (SUMMARY CHEATSHEET):
Quick recap of the 3 rules for ${topic}.

SLIDE 7 (CTA):
"Double tap if this helped! Save this post to refer back to later. Link in bio for our free templates."`,
  },
  {
    id: "ig-reel-hook",
    name: "Instagram Reel Viral Hook & Caption",
    category: "Instagram",
    desc: "Punchy on-screen hook with engagement-optimized caption and 30 targeted hashtags.",
    uses: 4190,
    icon: Instagram,
    gradient: "from-fuchsia-500 to-pink-500",
    promptPlaceholder: "e.g. Behind the scenes editing tutorial...",
    sampleTopic: "How to edit videos 3x faster without expensive software",
    generateOutput: (topic) => `⚡ INSTAGRAM REEL SCRIPT & CAPTION

ON-SCREEN HOOK:
"Stop editing like it's 2020. Do this instead:"

CAPTION:
Most people think video editing takes 6 hours a day. It doesn't have to.

When you master "${topic}", you unlock 80% of your time back. 

Here are the 3 workflows that changed everything:
1️⃣ Auto-transcribe first, cut second.
2️⃣ Use template presets for audio leveling.
3️⃣ Batch vertical clips with AI.

Drop a 'REEL' below and I'll DM you the direct presets! 👇

.
.
#reelsinstagram #videoediting #contentcreator #creators #instagramtips #viralreels`,
  },
  {
    id: "fb-video-post",
    name: "Facebook Video Post & Hook",
    category: "Facebook",
    desc: "Scroll-stopping Facebook feed video description with shareable opening line and discussion prompt.",
    uses: 3140,
    icon: Facebook,
    gradient: "from-blue-600 to-blue-500",
    promptPlaceholder: "e.g. Behind the scenes of our latest AI creator workflow...",
    sampleTopic: "How to repurpose one video for Instagram, YouTube, and Facebook",
    generateOutput: (topic) => `📘 FACEBOOK VIDEO POST
Topic: "${topic}"

Most creators spend hours rebuilding the same post for every app.

Here is the faster way around "${topic}":
• Start with one clear source video
• Extract your strongest 30–60s highlight
• Tailor the caption for YouTube, Instagram, and Facebook

Watch through to the end and share which platform drives your best engagement!

#facebookvideo #contentcreator #repurposeai #videomarketing`,
  },
  {
    id: "fb-community-post",
    name: "Facebook Community Update",
    category: "Facebook",
    desc: "Conversational post structure built to spark comments, saves, and shares in your Facebook feed.",
    uses: 2480,
    icon: Facebook,
    gradient: "from-indigo-600 to-blue-500",
    promptPlaceholder: "e.g. Share a lesson learned from growing your creator channel...",
    sampleTopic: "3 lessons from publishing videos consistently every week",
    generateOutput: (topic) => `💬 FACEBOOK COMMUNITY POST

Quick takeaway on "${topic}":

Consistency beats perfection when you have a repeatable system.

1. Record once with clean audio.
2. Cut highlights for short-form Reels & Shorts.
3. Publish directly to Instagram, YouTube, and Facebook from one workflow.

What is your biggest bottleneck when editing videos right now? Drop it in the comments 👇`,
  },
];

export default function TemplatesPage() {
  const [activeCategory, setActiveCategory] = useState("All");
  const [searchQuery, setSearchQuery] = useState("");
  const [activeTemplate, setActiveTemplate] = useState<TemplateItem | null>(null);
  const [userTopic, setUserTopic] = useState("");
  const [generatedResult, setGeneratedResult] = useState("");
  const [isGenerating, setIsGenerating] = useState(false);
  const [copied, setCopied] = useState(false);
  const { toast } = useToast();
  const { addItem } = useLibraryStore();
  const router = useRouter();

  const filtered = TEMPLATES.filter((t) => {
    const matchesCategory = activeCategory === "All" || t.category.toLowerCase().includes(activeCategory.toLowerCase());
    const matchesSearch =
      t.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      t.desc.toLowerCase().includes(searchQuery.toLowerCase());
    return matchesCategory && matchesSearch;
  });

  const handleOpenTemplate = (template: TemplateItem) => {
    setActiveTemplate(template);
    setUserTopic(template.sampleTopic);
    setGeneratedResult(template.generateOutput(template.sampleTopic));
  };

  const handleRunGenerate = async () => {
    if (!activeTemplate) return;
    setIsGenerating(true);
    await new Promise((r) => setTimeout(r, 600));
    const output = activeTemplate.generateOutput(userTopic.trim() || activeTemplate.sampleTopic);
    setGeneratedResult(output);
    setIsGenerating(false);
    toast({
      title: "Template executed!",
      description: `Generated ready-to-publish ${activeTemplate.category} content.`,
      variant: "success",
    });
  };

  const handleCopy = () => {
    if (!generatedResult) return;
    navigator.clipboard.writeText(generatedResult);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
    toast({ title: "Copied to clipboard", variant: "success" });
  };

  const handleSaveToLibrary = () => {
    if (!activeTemplate || !generatedResult) return;
    addItem({
      title: `${activeTemplate.name} - ${userTopic.slice(0, 30)}`,
      type: "text",
      platform: activeTemplate.category,
      status: "completed",
      content: generatedResult,
      gradient: activeTemplate.gradient,
      tags: [activeTemplate.category, "Template", "Repurposed"],
    });
    toast({
      title: "Saved to Library!",
      description: "You can view, edit, and export this item in your Content Library.",
      variant: "success",
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Templates"
        title="Content templates"
        description="Battle-tested starting points tuned per platform. Pick any template to instantly run AI generation."
      />

      {/* Category Pills & Search */}
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c}
              onClick={() => setActiveCategory(c)}
              className={cn(
                "rounded-full border px-3.5 py-1.5 text-xs font-medium transition-colors",
                activeCategory === c
                  ? "border-primary bg-primary text-white shadow-sm"
                  : "border-border text-muted-foreground hover:bg-secondary hover:text-foreground"
              )}
            >
              {c}
            </button>
          ))}
        </div>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Search templates..."
            className="pl-9 text-xs h-9"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {/* Templates Grid */}
      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {filtered.map((t) => {
          const Icon = t.icon;
          return (
            <Card
              key={t.id}
              className="card-hover group cursor-pointer overflow-hidden border-border transition hover:border-primary/50"
              onClick={() => handleOpenTemplate(t)}
            >
              <div className={cn("h-20 bg-gradient-to-br transition-all group-hover:opacity-90", t.gradient)} />
              <CardContent className="p-5">
                <div className="-mt-10 mb-3 flex h-12 w-12 items-center justify-center rounded-xl border-4 border-card bg-card shadow-md">
                  <Icon className="h-5 w-5 text-foreground group-hover:text-primary transition-colors" />
                </div>
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-foreground group-hover:text-primary transition-colors">
                    {t.name}
                  </p>
                  <Badge variant="outline" className="text-[10px] uppercase">
                    {t.category}
                  </Badge>
                </div>
                <p className="mt-1.5 text-xs text-muted-foreground line-clamp-2 leading-relaxed">
                  {t.desc}
                </p>
                <div className="mt-4 flex items-center justify-between border-t border-border/60 pt-3">
                  <span className="text-[11px] text-muted-foreground font-mono">
                    {t.uses.toLocaleString()} creators
                  </span>
                  <Button
                    size="sm"
                    className="h-7 text-xs gap-1 font-semibold"
                    onClick={(e) => {
                      e.stopPropagation();
                      handleOpenTemplate(t);
                    }}
                  >
                    <Sparkles className="h-3 w-3" /> Use Template
                  </Button>
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      {/* Interactive Template Studio Modal */}
      {activeTemplate && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-md"
          onClick={() => setActiveTemplate(null)}
        >
          <div
            className="relative w-full max-w-2xl rounded-2xl border border-border bg-card shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Topbar */}
            <div className="flex items-center justify-between border-b border-border p-4 bg-secondary/30">
              <div className="flex items-center gap-2.5">
                <div
                  className={cn(
                    "flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br text-white shadow-sm",
                    activeTemplate.gradient
                  )}
                >
                  <activeTemplate.icon className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-bold text-sm text-foreground">{activeTemplate.name}</h3>
                  <p className="text-[11px] text-muted-foreground">
                    Target Platform: <span className="font-semibold text-primary">{activeTemplate.category}</span>
                  </p>
                </div>
              </div>
              <button
                onClick={() => setActiveTemplate(null)}
                className="rounded-lg p-1.5 text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                  <span>Enter Your Topic, Script, or Draft:</span>
                  <span className="text-[11px] text-muted-foreground font-normal">
                    AI will adapt it to the {activeTemplate.category} format
                  </span>
                </label>
                <div className="flex gap-2">
                  <Input
                    value={userTopic}
                    onChange={(e) => setUserTopic(e.target.value)}
                    placeholder={activeTemplate.promptPlaceholder}
                    className="text-xs h-9 flex-1"
                  />
                  <Button
                    size="sm"
                    className="h-9 gap-1.5 font-semibold text-xs shrink-0"
                    onClick={handleRunGenerate}
                    disabled={isGenerating || !userTopic.trim()}
                  >
                    {isGenerating ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5" />
                    )}
                    {isGenerating ? "Generating..." : "Run Template"}
                  </Button>
                </div>
              </div>

              {/* Generated Result Display */}
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-muted-foreground uppercase tracking-wider">
                    Generated Template Output
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-7 text-xs gap-1"
                      onClick={handleCopy}
                    >
                      {copied ? <Check className="h-3 w-3 text-success" /> : <Copy className="h-3 w-3" />}
                      {copied ? "Copied" : "Copy"}
                    </Button>
                  </div>
                </div>

                <div className="rounded-xl border border-border bg-secondary/30 p-4 font-mono text-xs whitespace-pre-wrap leading-relaxed text-foreground max-h-72 overflow-y-auto">
                  {generatedResult}
                </div>
              </div>
            </div>

            {/* Modal Footer Actions */}
            <div className="flex items-center justify-between border-t border-border p-4 bg-secondary/20">
              <Button
                variant="outline"
                size="sm"
                className="gap-1.5 text-xs"
                onClick={handleSaveToLibrary}
              >
                <FolderPlus className="h-3.5 w-3.5 text-primary" /> Save to Library
              </Button>

              <div className="flex items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="gap-1.5 text-xs"
                  onClick={() => {
                    handleCopy();
                    router.push("/generate");
                  }}
                >
                  <ArrowRight className="h-3.5 w-3.5" /> Open in Generator
                </Button>
                <Button
                  size="sm"
                  className="gap-1.5 text-xs font-semibold"
                  onClick={handleCopy}
                >
                  <Copy className="h-3.5 w-3.5" /> Copy Output
                </Button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
