"use client";
import { useEffect, useState, useCallback } from "react";
import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/dashboard/stat-card";
import { ContentAreaChart, ContentDonutChart } from "@/components/dashboard/charts";
import { ActivityFeed } from "@/components/dashboard/activity-feed";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import Link from "next/link";
import {
  FileText,
  Clapperboard,
  ImageIcon,
  HardDrive,
  Zap,
  Timer,
  Gauge,
  ShieldCheck,
  Plus,
  UploadCloud,
  RefreshCw,
} from "lucide-react";

import { useAppStore } from "@/store/useAppStore";
import { dashboardApi } from "@/lib/api";

interface DashboardStatsData {
  content_generated: number;
  videos_generated: number;
  images_generated: number;
  storage_used_bytes: number;
  storage_used_formatted: string;
  credits_remaining: number | null;
  avg_processing_time_seconds: number | null;
  content_quality_score: number | null;
  total_content: number;
  active_jobs: number;
  completed_today: number;
  weekly_data: Array<{ name: string; value: number }>;
  platform_split: Array<{ name: string; value: number }>;
  recent_activity: Array<{
    id: string;
    type: "upload" | "generate" | "video" | "image";
    title: string;
    time: string;
    platform?: string;
  }>;
}

export default function DashboardPage() {
  const { setMetrics } = useAppStore();
  const [stats, setStats] = useState<DashboardStatsData | null>(null);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [apiError, setApiError] = useState<string | null>(null);

  const fetchDashboardStats = useCallback(async () => {
    setIsLoading(true);
    setApiError(null);
    const start = performance.now();
    try {
      const res = await dashboardApi.getStats();
      const duration = Math.round(performance.now() - start);
      setLatencyMs(duration);

      if (res.data?.data) {
        const data: DashboardStatsData = res.data.data;
        setStats(data);
        // Sync real values into global app store
        setMetrics({
          contentGenerated: data.content_generated,
          videosGenerated: data.videos_generated,
          imagesGenerated: data.images_generated,
          storageUsedGb: Number((data.storage_used_bytes / (1024 * 1024 * 1024)).toFixed(2)),
          creditsRemaining: data.credits_remaining ?? 0,
          activities: data.recent_activity || [],
        });
      }
    } catch (err) {
      const duration = Math.round(performance.now() - start);
      setLatencyMs(duration);
      setApiError("Could not reach the backend API. Showing cached or default values.");
      console.error("Failed to load live dashboard statistics:", err);
    } finally {
      setIsLoading(false);
    }
  }, [setMetrics]);

  useEffect(() => {
    fetchDashboardStats();

    const handleFocus = () => {
      fetchDashboardStats();
    };
    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        fetchDashboardStats();
      }
    };

    window.addEventListener("focus", handleFocus);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      window.removeEventListener("focus", handleFocus);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, [fetchDashboardStats]);

  // Real Calculated Metrics
  const contentCount = stats ? stats.content_generated.toLocaleString() : "0";
  const videoCount = stats ? stats.videos_generated.toLocaleString() : "0";
  const imageCount = stats ? stats.images_generated.toLocaleString() : "0";
  const storageStr = stats?.storage_used_formatted || "0 MB";

  // Credits: real balance if implemented; otherwise "Not configured"
  const creditsStr =
    stats?.credits_remaining !== null && stats?.credits_remaining !== undefined
      ? stats.credits_remaining.toLocaleString()
      : "Not configured";

  // Average Processing Time: real job calculations; otherwise "Not available"
  const avgProcessingTimeStr =
    stats?.avg_processing_time_seconds !== null && stats?.avg_processing_time_seconds !== undefined
      ? `${stats.avg_processing_time_seconds}s`
      : "Not available";

  // API Latency: actual measured request duration
  const latencyStr = latencyMs !== null ? `${latencyMs}ms` : "Measuring...";

  // Content Quality Score: real scoring method if exists; otherwise "Not measured"
  const qualityScoreStr =
    stats?.content_quality_score !== null && stats?.content_quality_score !== undefined
      ? `${stats.content_quality_score}/100`
      : "Not measured";

  // Weekly data from real records
  const weeklyData =
    stats?.weekly_data && stats.weekly_data.length > 0
      ? stats.weekly_data
      : [
          { name: "Mon", value: 0 },
          { name: "Tue", value: 0 },
          { name: "Wed", value: 0 },
          { name: "Thu", value: 0 },
          { name: "Fri", value: 0 },
          { name: "Sat", value: 0 },
          { name: "Sun", value: 0 },
        ];

  // Platform split — normalized to supported publishing platforms (Instagram, YouTube & Facebook)
  const platformSplitMap: Record<string, number> = {};
  (stats?.platform_split || []).forEach((item) => {
    const key = (item.name || "").trim().toLowerCase();
    if (key.includes("instagram") || key === "ig" || key.includes("reel")) {
      platformSplitMap["Instagram"] = (platformSplitMap["Instagram"] || 0) + item.value;
    } else if (key.includes("youtube") || key === "yt" || key.includes("short")) {
      platformSplitMap["YouTube"] = (platformSplitMap["YouTube"] || 0) + item.value;
    } else if (key.includes("facebook") || key === "fb") {
      platformSplitMap["Facebook"] = (platformSplitMap["Facebook"] || 0) + item.value;
    }
  });
  const platformSplit = Object.entries(platformSplitMap)
    .map(([name, value]) => ({ name, value }))
    .sort((a, b) => b.value - a.value);

  const totalPlatformItems = platformSplit.reduce((acc, p) => acc + p.value, 0);

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Workspace"
        title="Overview"
        description="Current activity across your media and repurposing pipeline"
        actions={
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={fetchDashboardStats}
              disabled={isLoading}
              className="h-8 gap-1.5 text-xs"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${isLoading ? "animate-spin" : ""}`} />
              Sync
            </Button>
            <Button variant="outline" size="sm" asChild className="h-8 text-xs">
              <Link href="/upload">
                <UploadCloud className="mr-1.5 h-3.5 w-3.5" /> Upload
              </Link>
            </Button>
            <Button size="sm" asChild className="h-8 text-xs">
              <Link href="/generate">
                <Plus className="mr-1.5 h-3.5 w-3.5" /> Generate
              </Link>
            </Button>
          </div>
        }
      />

      {apiError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-2.5 text-xs text-destructive"
        >
          <span>{apiError}</span>
          <Button
            variant="outline"
            size="sm"
            onClick={fetchDashboardStats}
            disabled={isLoading}
            className="h-7 border-destructive/30 text-xs text-destructive hover:bg-destructive/10"
          >
            Retry
          </Button>
        </div>
      )}

      {/* Primary Metrics (Real DB Data) */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          index={0}
          label="Content generated"
          value={contentCount}
          delta={stats ? `${stats.completed_today} today` : undefined}
          icon={FileText}
        />
        <StatCard
          index={1}
          label="Videos generated"
          value={videoCount}
          icon={Clapperboard}
        />
        <StatCard
          index={2}
          label="Images generated"
          value={imageCount}
          icon={ImageIcon}
        />
        <StatCard
          index={3}
          label="Storage used"
          value={storageStr}
          icon={HardDrive}
        />
      </div>

      {/* Secondary Operational Metrics */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <StatCard
          index={4}
          label="Avg. processing time"
          value={avgProcessingTimeStr}
          icon={Timer}
        />
        <StatCard
          index={5}
          label="API latency"
          value={latencyStr}
          icon={Gauge}
        />
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ContentAreaChart
            data={weeklyData}
            title="Weekly production"
            description="Daily volume of generated assets"
          />
        </div>
        <ContentDonutChart
          data={
            platformSplit.length > 0
              ? platformSplit
              : [
                  { name: "Instagram", value: 0 },
                  { name: "YouTube", value: 0 },
                  { name: "Facebook", value: 0 },
                ]
          }
          title="Platform distribution"
          description="Supported destinations (Instagram, YouTube & Facebook)"
          centerLabel={totalPlatformItems.toLocaleString()}
        />
      </div>

      {/* Recent Activity and Quick Actions */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <ActivityFeed />
        </div>
        <Card className="flex flex-col justify-between">
          <CardHeader>
            <CardTitle>Quick actions</CardTitle>
            <CardDescription>Direct shortcuts to creation tools</CardDescription>
          </CardHeader>
          <CardContent className="space-y-2">
            <Link
              href="/upload"
              className="flex items-center justify-between rounded-md border border-border p-3 transition-colors hover:bg-secondary text-xs font-medium"
            >
              <span className="flex items-center gap-2">
                <UploadCloud className="h-4 w-4 text-muted-foreground" /> Upload video or audio
              </span>
              <Plus className="h-3.5 w-3.5 text-muted-foreground" />
            </Link>
            <Link
              href="/ai-video"
              className="flex items-center justify-between rounded-md border border-border p-3 text-xs font-medium transition-colors hover:bg-secondary"
            >
              <span className="flex items-center gap-2">
                <Clapperboard className="h-4 w-4 text-muted-foreground" /> AI Video Studio
              </span>
              <Plus className="h-3.5 w-3.5 text-muted-foreground" />
            </Link>
            <Link
              href="/templates"
              className="flex items-center justify-between rounded-md border border-border p-3 text-xs font-medium transition-colors hover:bg-secondary"
            >
              <span className="flex items-center gap-2">
                <FileText className="h-4 w-4 text-muted-foreground" /> Browse templates
              </span>
              <Plus className="h-3.5 w-3.5 text-muted-foreground" />
            </Link>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
