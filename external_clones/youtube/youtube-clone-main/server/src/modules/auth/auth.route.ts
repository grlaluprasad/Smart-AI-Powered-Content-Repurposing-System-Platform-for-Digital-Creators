import express from "express";
import { processRequestBody } from "zod-express-middleware";
import { loginHandler, logoutHandler, sessionHandler } from "./auth.controller";
import { loginSchema } from "./auth.schema";

const router = express.Router();

router.post("/", processRequestBody(loginSchema.body), loginHandler);
router.post("/logout", logoutHandler);
router.get("/session", sessionHandler);

export default router;
