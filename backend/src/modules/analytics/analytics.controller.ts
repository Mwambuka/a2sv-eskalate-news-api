import type { RequestHandler } from "express";
import { z } from "zod";
import { ok, fail } from "../../common/response.js";
import { enqueueDailyAggregation } from "../../queues/analytics.queue.js";

const runSchema = z.object({
  date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be in YYYY-MM-DD format")
    .refine((d) => {
      // Reject impossible month/day combinations (e.g. month 13, Feb 30)
      const dt = new Date(`${d}T00:00:00.000Z`);
      return !isNaN(dt.getTime()) && dt.getUTCMonth() + 1 === Number(d.split("-")[1]);
    }, "Invalid calendar date")
    .optional(),
});

export const runAnalytics: RequestHandler = async (req, res) => {
  const parsed = runSchema.safeParse(req.query);
  if (!parsed.success) {
    fail(res, 400, "Validation failed", parsed.error.issues.map((i) => i.message));
    return;
  }

  const jobId = await enqueueDailyAggregation(parsed.data.date);
  ok(res, "Analytics aggregation job queued", { jobId, date: parsed.data.date ?? "today (UTC)" });
};
