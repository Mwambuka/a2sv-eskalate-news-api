import { Router } from "express";
import { requireAuth, optionalAuth } from "../../middlewares/auth.middleware.js";
import { requireRole } from "../../middlewares/rbac.middleware.js";
import {
  getArticleById,
  listPublicArticles,
  createArticle,
  getMyArticles,
  updateArticle,
  deleteArticle,
} from "./articles.controller.js";

const router = Router();

// Public — no auth required
router.get("/", listPublicArticles);

// All article lifecycle endpoints are restricted to authenticated AUTHORS
const authorOnly = [requireAuth, requireRole("AUTHOR")] as const;

router.post("/", ...authorOnly, createArticle);
router.get("/me", ...authorOnly, getMyArticles);
router.put("/:id", ...authorOnly, updateArticle);
router.delete("/:id", ...authorOnly, deleteArticle);

// /:id is declared last so /me is never shadowed by the param route
router.get("/:id", optionalAuth, getArticleById);

export default router;
