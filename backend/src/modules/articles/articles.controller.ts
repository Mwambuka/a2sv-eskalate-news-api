import type { RequestHandler } from "express";
import { ok, fail, paginated, created } from "../../common/response.js";
import { trackRead } from "../../utils/read-tracker.js";
import {
  createArticleSchema,
  updateArticleSchema,
  myArticlesQuerySchema,
  publicArticlesQuerySchema,
} from "./articles.validation.js";
import * as articlesService from "./articles.service.js";

export const getArticleById: RequestHandler = async (req, res) => {
  const article = await articlesService.getArticleById(req.params["id"] as string);
  // Send response first, then fire read tracking — response latency is never affected
  ok(res, "Article retrieved successfully", article);
  trackRead(article.id, req.user?.id ?? null, req);
};

export const listPublicArticles: RequestHandler = async (req, res) => {
  const parsed = publicArticlesQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    fail(res, 400, "Invalid query parameters", parsed.error.issues.map((i) => i.message));
    return;
  }
  const { page, pageSize } = parsed.data;
  const { items, total } = await articlesService.getPublicArticles(parsed.data);
  paginated(res, "Articles retrieved successfully", items, page, pageSize, total);
};

export const createArticle: RequestHandler = async (req, res) => {
  const parsed = createArticleSchema.safeParse(req.body);
  if (!parsed.success) {
    fail(res, 400, "Validation failed", parsed.error.issues.map((i) => i.message));
    return;
  }
  // requireAuth + requireRole("AUTHOR") guarantee req.user is set
  const article = await articlesService.createArticle(req.user!.id, parsed.data);
  created(res, "Article created successfully", article);
};

export const getMyArticles: RequestHandler = async (req, res) => {
  const parsed = myArticlesQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    fail(res, 400, "Invalid query parameters", parsed.error.issues.map((i) => i.message));
    return;
  }
  const { page, pageSize, includeDeleted } = parsed.data;
  const { items, total } = await articlesService.getMyArticles(
    req.user!.id,
    page,
    pageSize,
    includeDeleted,
  );
  paginated(res, "Articles retrieved successfully", items, page, pageSize, total);
};

export const updateArticle: RequestHandler = async (req, res) => {
  const parsed = updateArticleSchema.safeParse(req.body);
  if (!parsed.success) {
    fail(res, 400, "Validation failed", parsed.error.issues.map((i) => i.message));
    return;
  }
  const article = await articlesService.updateArticle(
    req.params["id"] as string,
    req.user!.id,
    parsed.data,
  );
  ok(res, "Article updated successfully", article);
};

export const deleteArticle: RequestHandler = async (req, res) => {
  const article = await articlesService.deleteArticle(
    req.params["id"] as string,
    req.user!.id,
  );
  ok(res, "Article deleted successfully", article);
};
