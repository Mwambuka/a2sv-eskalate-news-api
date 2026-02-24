import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware.js";
import { requireRole } from "../../middlewares/rbac.middleware.js";
import { runAnalytics } from "./analytics.controller.js";

const router = Router();

router.post("/run", requireAuth, requireRole("AUTHOR"), runAnalytics);

export default router;
