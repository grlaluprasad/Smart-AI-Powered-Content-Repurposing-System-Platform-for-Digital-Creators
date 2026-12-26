"use client";

import { PageHeader } from "@/components/shared/page-header";
import { VideoSummarizerWorkspace } from "@/components/video/video-summarizer-workspace";

export default function VideoSummarizerPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="AI Understanding, Video Condensation & Notes"
        title="Video Summarizer"
        description="Upload a video/audio file or paste a public YouTube link to generate BOTH a grounded written summary (chapters, key points, moments, action items, TXT/PDF) and a shorter summarized video with optional subtitles."
      />
      <VideoSummarizerWorkspace />
    </div>
  );
}

