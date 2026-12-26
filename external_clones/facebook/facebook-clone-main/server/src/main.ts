import cookieParser from "cookie-parser";
import cors from "cors";
import express from "express";
import helmet from "helmet";
import mongoose from "mongoose";
import { deserializeUser } from "./middleware/auth";
import authRoute from "./routes/auth.route";
import integrationRoute from "./routes/integration.route";
import postRoute from "./routes/post.route";
import userRoute from "./routes/user.route";
import { ensureUploadDirs } from "./utils/media";

const PORT = Number(process.env.PORT) || 5000;
const MONGODB_URI =
  process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/facebook-clone";
const CORS_ORIGIN = process.env.CORS_ORIGIN || "http://localhost:3003";

const allowedOrigins = Array.from(
  new Set([
    CORS_ORIGIN,
    "http://localhost:3003",
    "http://127.0.0.1:3003",
    "http://localhost:3000",
    "http://127.0.0.1:3000",
  ])
);

const app = express();

ensureUploadDirs();

app.use(cookieParser());
app.use(express.json({ limit: "2mb" }));
app.use(
  cors({
    origin: (origin, cb) => {
      if (!origin || allowedOrigins.includes(origin)) return cb(null, true);
      return cb(new Error("CORS origin blocked"));
    },
    credentials: true,
  })
);
app.use(
  helmet({
    crossOriginResourcePolicy: { policy: "cross-origin" },
  })
);
app.use(deserializeUser);

app.get("/api/health", (_req, res) => {
  res.json({ status: "ok", service: "facebook-clone", db: "facebook-clone" });
});

app.use("/api/auth", authRoute);
app.use("/api/users", userRoute);
app.use("/api/posts", postRoute);
app.use("/api/integrations/v1", integrationRoute);

async function start() {
  try {
    await mongoose.connect(MONGODB_URI);
    console.log(`[facebook-clone] Connected to MongoDB (${MONGODB_URI})`);
    app.listen(PORT, () => {
      console.log(`[facebook-clone] API server running on http://localhost:${PORT}`);
    });
  } catch (err) {
    console.error("[facebook-clone] Failed to start:", err);
    process.exit(1);
  }
}

start();
