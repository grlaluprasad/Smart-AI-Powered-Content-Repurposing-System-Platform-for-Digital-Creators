import { Request, Response } from "express";
import { StatusCodes } from "http-status-codes";
import mongoose from "mongoose";
import { RegisterUserBody } from "./user.schema";
import {
  createUser,
  findPublicChannel,
  findUserById,
} from "./user.service";
import { UserModel } from "./user.model";
import { VideoModel } from "../videos/video.model";

export async function registerUserHandler(
  req: Request<{}, {}, RegisterUserBody>,
  res: Response
) {
  const { username, email, password } = req.body;

  try {
    await createUser({ username, email, password });

    return res.status(StatusCodes.CREATED).send("user created successfully");
  } catch (e: any) {
    if (e.code === 11000) {
      return res.status(StatusCodes.CONFLICT).send("User already exists");
    }

    return res.status(StatusCodes.INTERNAL_SERVER_ERROR).send(e.message);
  }
}

export async function getMeHandler(_req: Request, res: Response) {
  const tokenUser = res.locals.user;
  const dbUser = await findUserById(String(tokenUser._id));
  if (!dbUser) {
    return res.sendStatus(StatusCodes.NOT_FOUND);
  }

  return res.status(StatusCodes.OK).json({
    _id: String(dbUser._id),
    username: dbUser.username,
    email: dbUser.email,
    bio: dbUser.bio || "",
    subscribersCount: Array.isArray(dbUser.subscribers)
      ? dbUser.subscribers.length
      : 0,
    createdAt: (dbUser as any).createdAt,
  });
}

export async function getChannelHandler(req: Request, res: Response) {
  const { userId } = req.params;
  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return res.status(StatusCodes.NOT_FOUND).json({ message: "Channel not found" });
  }

  const channel = await findPublicChannel(userId);
  if (!channel) {
    return res.status(StatusCodes.NOT_FOUND).json({ message: "Channel not found" });
  }

  const requesterId = res.locals.user?._id ? String(res.locals.user._id) : null;
  const isOwner = requesterId === String(channel._id);
  const subs = Array.isArray(channel.subscribers) ? channel.subscribers : [];

  const videoCount = await VideoModel.countDocuments(
    isOwner
      ? { owner: channel._id }
      : { owner: channel._id, published: true, privacy: { $ne: "private" } }
  );

  return res.status(StatusCodes.OK).json({
    _id: String(channel._id),
    username: channel.username,
    bio: channel.bio || "",
    createdAt: (channel as any).createdAt,
    subscribersCount: subs.length,
    isSubscribed: requesterId ? subs.includes(requesterId) : false,
    isOwner,
    videoCount,
  });
}

export async function toggleSubscribeHandler(req: Request, res: Response) {
  const { userId } = req.params;
  const requesterId = String(res.locals.user._id);

  if (!mongoose.Types.ObjectId.isValid(userId)) {
    return res.status(StatusCodes.NOT_FOUND).json({ message: "Channel not found" });
  }

  if (requesterId === userId) {
    return res
      .status(StatusCodes.BAD_REQUEST)
      .json({ message: "Cannot subscribe to your own channel" });
  }

  const target = await UserModel.findById(userId);
  if (!target) {
    return res.status(StatusCodes.NOT_FOUND).json({ message: "Channel not found" });
  }

  const current = Array.isArray(target.subscribers) ? target.subscribers : [];
  const exists = current.includes(requesterId);
  target.subscribers = exists
    ? current.filter((id) => id !== requesterId)
    : [...current, requesterId];

  await target.save();

  return res.status(StatusCodes.OK).json({
    subscribed: !exists,
    subscribersCount: target.subscribers.length,
  });
}
