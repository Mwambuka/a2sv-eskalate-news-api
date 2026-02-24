import { Queue } from "bullmq";
import { Redis } from "ioredis";
import { env } from "../config/env.js";

export const ANALYTICS_QUEUE_NAME = "analytics";

export type DailyAggregationJobData = {
  /** Calendar date to aggregate, YYYY-MM-DD in UTC */
  date: string;
};

// Queue connections must not use blocking commands, but maxRetriesPerRequest: null
// is required by BullMQ for all connections it manages.
const connection = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
});

export const analyticsQueue = new Queue<DailyAggregationJobData>(ANALYTICS_QUEUE_NAME, {
  connection,
  defaultJobOptions: {
    attempts: 3,
    backoff: { type: "exponential", delay: 5000 },
    removeOnComplete: 100,
    removeOnFail: 200,
  },
});

/** Returns today's date in YYYY-MM-DD using UTC calendar fields. */
function todayUTC(): string {
  const now = new Date();
  const y = now.getUTCFullYear();
  const m = String(now.getUTCMonth() + 1).padStart(2, "0");
  const d = String(now.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Enqueue a daily-aggregation job for the given UTC date.
 * Defaults to today (UTC) when no date is supplied.
 */
export async function enqueueDailyAggregation(date?: string): Promise<string> {
  const targetDate = date ?? todayUTC();
  const job = await analyticsQueue.add("daily-aggregation", { date: targetDate });
  return job.id ?? targetDate;
}
