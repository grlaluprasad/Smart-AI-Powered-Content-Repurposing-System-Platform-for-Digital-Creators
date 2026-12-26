export interface VideoOwner {
  _id: string;
  username: string;
  bio?: string;
  subscribersCount: number;
  isSubscribed: boolean;
  createdAt?: string;
}

export interface Video {
  _id: string;
  owner: VideoOwner;
  published: boolean;
  privacy: "public" | "unlisted" | "private" | string;
  videoId: string;
  createdAt: string;
  updatedAt: string;
  extension: string;
  description: string;
  title: string;
  tags: string[];
  views: number;
  duration: number | null;
  likesCount: number;
  isLiked: boolean;
  thumbnailUrl: string | null;
}

export interface ChannelProfile {
  _id: string;
  username: string;
  bio: string;
  createdAt: string;
  subscribersCount: number;
  isSubscribed: boolean;
  isOwner: boolean;
  videoCount: number;
}

export enum QueryKeys {
  me = "me",
  videos = "videos",
  myVideos = "myVideos",
  likedVideos = "likedVideos",
  subscriptions = "subscriptions",
}

export interface Me {
  _id: string;
  email: string;
  username: string;
  bio?: string;
  subscribersCount?: number;
  createdAt?: string;
}
