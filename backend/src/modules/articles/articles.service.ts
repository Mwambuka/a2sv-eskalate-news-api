import { prisma } from "../../db/prisma.js";
import { AppError } from "../../common/app-error.js";
import type { CreateArticleInput, UpdateArticleInput, PublicArticlesQuery } from "./articles.validation.js";

// Public listing: includes author name, omits soft-delete implementation detail
const PUBLIC_ARTICLE_SELECT = {
  id: true,
  title: true,
  content: true,
  category: true,
  status: true,
  createdAt: true,
  author: {
    select: { id: true, name: true },
  },
} as const;

// Fields returned for every article response — no internal fields leaked
const ARTICLE_SELECT = {
  id: true,
  title: true,
  content: true,
  category: true,
  status: true,
  authorId: true,
  createdAt: true,
  deletedAt: true,
} as const;

export async function createArticle(authorId: string, data: CreateArticleInput) {
  return prisma.article.create({
    data: {
      title: data.title,
      content: data.content,
      category: data.category,
      status: data.status ?? "DRAFT",
      authorId,
    },
    select: ARTICLE_SELECT,
  });
}

export async function getMyArticles(
  authorId: string,
  page: number,
  pageSize: number,
  includeDeleted: boolean,
) {
  const where = includeDeleted
    ? { authorId }
    : { authorId, deletedAt: null };

  const [total, items] = await Promise.all([
    prisma.article.count({ where }),
    prisma.article.findMany({
      where,
      select: ARTICLE_SELECT,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return { items, total };
}

export async function updateArticle(
  articleId: string,
  authorId: string,
  data: UpdateArticleInput,
) {
  const article = await prisma.article.findUnique({ where: { id: articleId } });

  if (!article || article.deletedAt !== null) {
    throw new AppError(404, "Article not found", ["Article not found"]);
  }
  if (article.authorId !== authorId) {
    throw new AppError(403, "Forbidden", ["Forbidden"]);
  }

  // Build update payload with only the fields that were explicitly provided
  const updateData: {
    title?: string;
    content?: string;
    category?: string;
    status?: "DRAFT" | "PUBLISHED";
  } = {};
  if (data.title !== undefined) updateData.title = data.title;
  if (data.content !== undefined) updateData.content = data.content;
  if (data.category !== undefined) updateData.category = data.category;
  if (data.status !== undefined) updateData.status = data.status;

  return prisma.article.update({
    where: { id: articleId },
    data: updateData,
    select: ARTICLE_SELECT,
  });
}

export async function getPublicArticles(query: PublicArticlesQuery) {
  const { page, pageSize, category, author, q } = query;

  // Base conditions are hard-coded and never negotiable
  const where: {
    status: "PUBLISHED";
    deletedAt: null;
    category?: string;
    author?: { name: { contains: string; mode: "insensitive" } };
    title?: { contains: string; mode: "insensitive" };
  } = { status: "PUBLISHED", deletedAt: null };

  // Each filter is only added when the caller supplied a value, so omitting a
  // param leaves the field completely absent from the WHERE clause (no dead
  // "= anything" conditions that would confuse the query planner).
  if (category !== undefined) where.category = category;
  if (author !== undefined) where.author = { name: { contains: author, mode: "insensitive" } };
  if (q !== undefined) where.title = { contains: q, mode: "insensitive" };

  const [total, items] = await Promise.all([
    prisma.article.count({ where }),
    prisma.article.findMany({
      where,
      select: PUBLIC_ARTICLE_SELECT,
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  return { items, total };
}

export async function getArticleById(articleId: string) {
  // Fetch with deletedAt so we can distinguish 410 from 404
  const raw = await prisma.article.findUnique({
    where: { id: articleId },
    select: {
      id: true,
      title: true,
      content: true,
      category: true,
      status: true,
      createdAt: true,
      deletedAt: true,          // needed for the 410 check, stripped before returning
      author: { select: { id: true, name: true } },
    },
  });

  if (!raw) {
    throw new AppError(404, "Article not found", ["Article not found"]);
  }
  if (raw.deletedAt !== null) {
    throw new AppError(410, "News article no longer available", [
      "News article no longer available",
    ]);
  }
  if (raw.status !== "PUBLISHED") {
    // Don't reveal that the article exists as a draft
    throw new AppError(404, "Article not found", ["Article not found"]);
  }

  const { deletedAt: _omit, ...article } = raw;
  return article;
}

export async function deleteArticle(articleId: string, authorId: string) {
  const article = await prisma.article.findUnique({ where: { id: articleId } });

  if (!article || article.deletedAt !== null) {
    throw new AppError(404, "Article not found", ["Article not found"]);
  }
  if (article.authorId !== authorId) {
    throw new AppError(403, "Forbidden", ["Forbidden"]);
  }

  return prisma.article.update({
    where: { id: articleId },
    data: { deletedAt: new Date() },
    select: ARTICLE_SELECT,
  });
}
