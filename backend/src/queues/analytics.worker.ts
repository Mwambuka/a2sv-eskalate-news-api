import { Worker } from "bullmq";
import type { Job } from "bullmq";
import { Redis } from "ioredis";
import { env } from "../config/env.js";
import { prisma } from "../db/prisma.js";
import { ANALYTICS_QUEUE_NAME } from "./analytics.queue.js";
import type { DailyAggregationJobData } from "./analytics.queue.js";

// Workers use blocking Redis commands (BLPOP-style); they must have their own
// connection and maxRetriesPerRequest: null.
const connection = new Redis(env.REDIS_URL, {
  maxRetriesPerRequest: null,
  enableReadyCheck: false,
});

async function processJob(job: Job<DailyAggregationJobData>): Promise<void> {
  const { date } = job.data;

  // ── UTC day boundary ────────────────────────────────────────────────────────
  // startOfDay  = YYYY-MM-DDT00:00:00.000Z
  // endOfDay    = (YYYY-MM-DD+1)T00:00:00.000Z  (exclusive upper bound)
  const startOfDay = new Date(`${date}T00:00:00.000Z`);
  const endOfDay = new Date(startOfDay);
  endOfDay.setUTCDate(endOfDay.getUTCDate() + 1);

  // ── Aggregate ReadLog entries for this UTC day ──────────────────────────────
  const counts = await prisma.readLog.groupBy({
    by: ["articleId"],
    where: { readAt: { gte: startOfDay, lt: endOfDay } },
    _count: { id: true },
  });

  if (counts.length === 0) {
    console.log(`[analytics] no reads for ${date}, skipping upserts`);
    return;
  }

  // ── Upsert DailyAnalytics rows atomically ───────────────────────────────────
  // The @@unique([articleId, date]) constraint is named articleId_date by Prisma.
  // Using $transaction keeps all upserts in one round-trip; if any fails the
  // whole batch rolls back so we never end up with a partial day's data.
  await prisma.$transaction(
    counts.map((row) =>
      prisma.dailyAnalytics.upsert({
        where: {
          articleId_date: { articleId: row.articleId, date: startOfDay },
        },
        create: {
          articleId: row.articleId,
          viewCount: row._count.id,
          date: startOfDay,
        },
        update: {
          // Re-running for the same date replaces the count (idempotent).
          viewCount: row._count.id,
        },
      }),
    ),
  );

  console.log(
    `[analytics] date=${date} articles=${counts.length} reads=${counts.reduce((s, r) => s + r._count.id, 0)}`,
  );
}

// ── Worker instance ─────────────────────────────────────────────────────────
// Instantiating the Worker starts processing immediately.
export const analyticsWorker = new Worker<DailyAggregationJobData>(
  ANALYTICS_QUEUE_NAME,
  processJob,
  { connection },
);

analyticsWorker.on("completed", (job) => {
  console.log(`[analytics] job ${job.id} completed (date=${job.data.date})`);
});

analyticsWorker.on("failed", (job, err) => {
  console.error(`[analytics] job ${job?.id ?? "unknown"} failed: ${err.message}`);
});
