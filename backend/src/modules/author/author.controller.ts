import type { RequestHandler } from "express";
import { z } from "zod";
import { fail, paginated } from "../../common/response.js";
import { getDashboard } from "./author.service.js";

const dashboardQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(10),
});

export const dashboard: RequestHandler = async (req, res) => {
  const parsed = dashboardQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    fail(res, 400, "Invalid query parameters", parsed.error.issues.map((i) => i.message));
    return;
  }
  const { page, pageSize } = parsed.data;
  const { items, total } = await getDashboard(req.user!.id, page, pageSize);
  paginated(res, "Dashboard retrieved successfully", items, page, pageSize, total);
};
