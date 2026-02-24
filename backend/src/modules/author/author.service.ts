import { prisma } from "../../db/prisma.js";

export async function getDashboard(authorId: string, page: number, pageSize: number) {
  const where = { authorId, deletedAt: null };

  // ── Round-trip 1: count + paginate articles (parallel) ──────────────────────
  const [total, articles] = await Promise.all([
    prisma.article.count({ where }),
    prisma.article.findMany({
      where,
      select: { id: true, title: true, status: true, category: true, createdAt: true },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
  ]);

  if (articles.length === 0) {
    return { items: [], total };
  }

  // ── Round-trip 2: sum viewCount for this page's articles only ───────────────
  // groupBy + _sum avoids loading every individual DailyAnalytics row; Postgres
  // returns one pre-aggregated row per article instead.
  const articleIds = articles.map((a) => a.id);
  const viewCounts = await prisma.dailyAnalytics.groupBy({
    by: ["articleId"],
    where: { articleId: { in: articleIds } },
    _sum: { viewCount: true },
  });

  // Map<articleId, totalViews> for O(1) merge
  const viewMap = new Map(
    viewCounts.map((v) => [v.articleId, v._sum.viewCount ?? 0]),
  );

  const items = articles.map((article) => ({
    id: article.id,
    title: article.title,
    status: article.status,
    category: article.category,
    createdAt: article.createdAt,
    totalViews: viewMap.get(article.id) ?? 0,
  }));

  return { items, total };
}
