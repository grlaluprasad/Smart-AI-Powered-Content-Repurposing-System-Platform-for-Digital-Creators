"use client";
import { create } from "zustand";
import { persist } from "zustand/middleware";

export interface LibraryItem {
  id: string;
  title: string;
  type: "video" | "image" | "text" | "audio";
  platform: string;
  status: "completed" | "processing" | "draft";
  date: string;
  gradient: string;
  previewUrl?: string;
  content?: string;
  duration?: string;
  ratio?: string;
  tags?: string[];
}

interface LibraryState {
  items: LibraryItem[];
  addItem: (item: Omit<LibraryItem, "id" | "date">) => void;
  deleteItem: (id: string) => void;
}

const INITIAL_LIBRARY_ITEMS: LibraryItem[] = [
  {
    id: "lib-1",
    title: "Q3 Product Launch Recap",
    type: "video",
    platform: "YouTube",
    status: "completed",
    date: "Aug 2",
    gradient: "from-red-500 to-orange-400",
    previewUrl: "https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?auto=format&fit=crop&w=800&q=80",
    duration: "0:45",
    ratio: "16:9",
    content: "Full video recap covering feature announcements, live audience feedback, and the Q4 product roadmap rollout.",
    tags: ["Product", "Launch", "YouTube"],
  },
  {
    id: "lib-2",
    title: "Behind the Scenes Reel (Vertical Short)",
    type: "video",
    platform: "Instagram",
    status: "completed",
    date: "Aug 1",
    gradient: "from-pink-500 to-purple-500",
    previewUrl: "https://images.unsplash.com/photo-1574717024653-61fd2cf4d44d?auto=format&fit=crop&w=800&q=80",
    duration: "0:30",
    ratio: "9:16",
    content: "30-second high-energy vertical reel showing behind the scenes editing process, studio setup, and creator bloopers.",
    tags: ["Reel", "Shorts", "Instagram"],
  },
  {
    id: "lib-3",
    title: "Creator Workflow Highlight Clip",
    type: "video",
    platform: "Facebook",
    status: "completed",
    date: "Jul 31",
    gradient: "from-blue-600 to-indigo-500",
    duration: "1:00",
    ratio: "16:9",
    content: "Highlight clip formatted for the Facebook Clone feed and Watch tab with clear opening hook and caption.",
    tags: ["Facebook", "Video", "Repurposed"],
  },
  {
    id: "lib-4",
    title: "Customer Story Carousel Post",
    type: "image",
    platform: "Instagram",
    status: "draft",
    date: "Jul 28",
    gradient: "from-emerald-500 to-teal-500",
    content: "Slide 1: How creators repurpose one pillar video.\nSlide 2: Format for Instagram, YouTube, and Facebook.\nSlide 3: Publish from one dashboard.",
    tags: ["Carousel", "Instagram", "Draft"],
  },
];

export const useLibraryStore = create<LibraryState>()(
  persist(
    (set) => ({
      items: INITIAL_LIBRARY_ITEMS,
      addItem: (item) =>
        set((s) => ({
          items: [
            {
              ...item,
              id: `lib-${Date.now()}`,
              date: "Today",
            },
            ...s.items,
          ],
        })),
      deleteItem: (id) =>
        set((s) => ({
          items: s.items.filter((i) => i.id !== id),
        })),
    }),
    {
      name: "repurpose-library-store-v4",
    }
  )
);
