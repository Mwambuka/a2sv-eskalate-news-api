import { Redis } from "ioredis";
import { env } from "../config/env.js";

// Shared Redis client for application-level use (caching, dedup keys, etc.).
// BullMQ queue and worker keep their own dedicated connections as recommended
// by the BullMQ docs (blocking vs. non-blocking command separation).
export const redis = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
});
