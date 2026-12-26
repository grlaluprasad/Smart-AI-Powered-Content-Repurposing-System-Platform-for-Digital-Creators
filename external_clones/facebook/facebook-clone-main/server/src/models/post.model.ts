import mongoose, { Document, Schema } from "mongoose";
import { customAlphabet } from "nanoid";

const nanoid = customAlphabet("1234567890abcdefghijklmnopqrstuvwxyz", 10);

export interface IComment {
  _id: mongoose.Types.ObjectId;
  author: mongoose.Types.ObjectId;
  text: string;
  createdAt: Date;
}

export interface IPost extends Document {
  postId: string;
  author: mongoose.Types.ObjectId;
  postType: "text" | "image" | "video";
  title: string;
  content: string;
  mediaPath?: string;
  mediaMime?: string;
  thumbnailPath?: string;
  duration?: number;
  privacy: "public" | "friends" | "private";
  likes: string[];
  shares: number;
  comments: IComment[];
  idempotencyKey?: string;
  source: "web" | "repurpose_ai";
  createdAt: Date;
  updatedAt: Date;
}

const CommentSchema = new Schema<IComment>(
  {
    author: { type: Schema.Types.ObjectId, ref: "User", required: true },
    text: { type: String, required: true, trim: true, maxlength: 1000 },
    createdAt: { type: Date, default: Date.now },
  },
  { _id: true }
);

const PostSchema = new Schema<IPost>(
  {
    postId: {
      type: String,
      unique: true,
      required: true,
      default: () => nanoid(),
      index: true,
    },
    author: { type: Schema.Types.ObjectId, ref: "User", required: true, index: true },
    postType: {
      type: String,
      enum: ["text", "image", "video"],
      default: "text",
      index: true,
    },
    title: { type: String, default: "", maxlength: 180 },
    content: { type: String, default: "", maxlength: 5000 },
    mediaPath: { type: String, default: "" },
    mediaMime: { type: String, default: "" },
    thumbnailPath: { type: String, default: "" },
    duration: { type: Number, default: 0 },
    privacy: {
      type: String,
      enum: ["public", "friends", "private"],
      default: "public",
    },
    likes: { type: [String], default: [] },
    shares: { type: Number, default: 0 },
    comments: { type: [CommentSchema], default: [] },
    idempotencyKey: { type: String, sparse: true, index: true },
    source: {
      type: String,
      enum: ["web", "repurpose_ai"],
      default: "web",
    },
  },
  { timestamps: true }
);

export const PostModel: mongoose.Model<IPost> =
  (mongoose.models.Post as mongoose.Model<IPost>) || mongoose.model<IPost>("Post", PostSchema);
