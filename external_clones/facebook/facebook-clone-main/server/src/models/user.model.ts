import mongoose, { Document, Schema } from "mongoose";
import crypto from "crypto";

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt:${salt}:${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = (stored || "").split(":");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const [, salt, hash] = parts;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return (
    candidate.length === expected.length &&
    crypto.timingSafeEqual(candidate, expected)
  );
}

export interface IUser extends Document {
  name: string;
  username: string;
  email: string;
  password: string;
  bio: string;
  location: string;
  work: string;
  avatarPath?: string;
  coverPath?: string;
  createdAt: Date;
  updatedAt: Date;
  comparePassword(password: string): boolean;
}

const UserSchema = new Schema<IUser>(
  {
    name: { type: String, required: true, trim: true, maxlength: 100 },
    username: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 50,
    },
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      maxlength: 160,
    },
    password: { type: String, required: true },
    bio: { type: String, default: "", maxlength: 400 },
    location: { type: String, default: "", maxlength: 120 },
    work: { type: String, default: "", maxlength: 120 },
    avatarPath: { type: String, default: "" },
    coverPath: { type: String, default: "" },
  },
  { timestamps: true }
);

UserSchema.pre("save", function (next) {
  if (this.isModified("password") || this.isNew) {
    if (!this.password.startsWith("scrypt:")) {
      this.password = hashPassword(this.password);
    }
  }
  next();
});

UserSchema.methods.comparePassword = function (password: string): boolean {
  return verifyPassword(password, this.password);
};

export const UserModel: mongoose.Model<IUser> =
  (mongoose.models.User as mongoose.Model<IUser>) || mongoose.model<IUser>("User", UserSchema);
