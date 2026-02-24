import { Router } from "express";
import { requireAuth } from "../../middlewares/auth.middleware.js";
import { requireRole } from "../../middlewares/rbac.middleware.js";
import { dashboard } from "./author.controller.js";

const router = Router();

router.get("/dashboard", requireAuth, requireRole("AUTHOR"), dashboard);

export default router;
