import express from "express";
import { processRequestBody } from "zod-express-middleware";
import requireUser from "../../middleware/requireUser";

import {
  getChannelHandler,
  getMeHandler,
  registerUserHandler,
  toggleSubscribeHandler,
} from "./user.controller";
import { registerUserSchema } from "./user.schema";

const router = express.Router();

// Strictly protected: returns the authenticated user's own profile.
router.get("/", requireUser, getMeHandler);

// Registration
router.post(
  "/",
  processRequestBody(registerUserSchema.body),
  registerUserHandler
);

// Public channel info (only non-private fields)
router.get("/:userId", getChannelHandler);

// Protected subscribe toggle
router.post("/:userId/subscribe", requireUser, toggleSubscribeHandler);

export default router;
