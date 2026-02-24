/**
 * Author dashboard endpoint tests
 * Verifies that totalViews is correctly merged from DailyAnalytics groupBy data.
 */

// ── mocks ─────────────────────────────────────────────────────────────────────

jest.mock("../src/config/env.js", () => ({
  env: {
    JWT_SECRET: "test-secret-key",
    JWT_EXPIRES_IN: "1h",
    DATABASE_URL: "postgresql://mock",
    REDIS_URL: "redis://mock:6379",
    NODE_ENV: "test",
  },
}));

jest.mock("../src/db/prisma.js", () => ({
  prisma: {
    user: { findUnique: jest.fn(), create: jest.fn() },
    article: {
      create: jest.fn(),
      findMany: jest.fn(),
      count: jest.fn(),
      findUnique: jest.fn(),
      update: jest.fn(),
    },
    readLog: { create: jest.fn() },
    dailyAnalytics: { groupBy: jest.fn() },
  },
}));

jest.mock("../src/db/redis.js", () => ({
  redis: { set: jest.fn().mockResolvedValue("OK") },
}));

jest.mock("../src/queues/analytics.queue.js", () => ({
  enqueueDailyAggregation: jest.fn().mockResolvedValue("mock-job-id"),
  analyticsQueue: {},
  todayUTC: jest.fn().mockReturnValue("2024-01-01"),
}));

jest.mock("argon2", () => ({
  hash: jest.fn().mockResolvedValue("hashed-password"),
  verify: jest.fn().mockResolvedValue(true),
}));

// AUTHOR identity
jest.mock("jsonwebtoken", () => ({
  sign: jest.fn().mockReturnValue("mock.jwt.token"),
  verify: jest.fn().mockReturnValue({ sub: "author-id-1", role: "AUTHOR" }),
}));

jest.mock("../src/utils/read-tracker.js", () => ({
  trackRead: jest.fn(),
}));

// ── imports ───────────────────────────────────────────────────────────────────

import request from "supertest";
import app from "../src/app.js";
import { prisma } from "../src/db/prisma.js";

const db = prisma as {
  article: { count: jest.Mock; findMany: jest.Mock };
  dailyAnalytics: { groupBy: jest.Mock };
};

const AUTH_HEADER = "Bearer mock-token";

// ── tests ─────────────────────────────────────────────────────────────────────

describe("GET /author/dashboard", () => {
  beforeEach(() => jest.clearAllMocks());

  it("returns paginated articles each enriched with totalViews from DailyAnalytics", async () => {
    const now = new Date("2024-06-01T00:00:00.000Z");

    const articles = [
      { id: "art-1", title: "First Post", status: "PUBLISHED", category: "Tech", createdAt: now },
      { id: "art-2", title: "Second Post", status: "DRAFT", category: "Science", createdAt: now },
    ];

    // Round-trip 1: count + findMany
    db.article.count.mockResolvedValueOnce(2);
    db.article.findMany.mockResolvedValueOnce(articles);

    // Round-trip 2: groupBy totalViews per article
    db.dailyAnalytics.groupBy.mockResolvedValueOnce([
      { articleId: "art-1", _sum: { viewCount: 120 } },
      { articleId: "art-2", _sum: { viewCount: 45 } },
    ]);

    const res = await request(app)
      .get("/author/dashboard")
      .set("Authorization", AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      Success: true,
      PageNumber: 1,
      PageSize: 10,
      TotalSize: 2,
      Errors: null,
    });
    expect(res.body.Object).toHaveLength(2);
    expect(res.body.Object[0]).toMatchObject({ id: "art-1", totalViews: 120 });
    expect(res.body.Object[1]).toMatchObject({ id: "art-2", totalViews: 45 });
  });

  it("returns an empty list when the author has no articles", async () => {
    db.article.count.mockResolvedValueOnce(0);
    db.article.findMany.mockResolvedValueOnce([]);

    const res = await request(app)
      .get("/author/dashboard")
      .set("Authorization", AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      Success: true,
      TotalSize: 0,
    });
    expect(res.body.Object).toHaveLength(0);
    // groupBy should NOT be called when there are no articles
    expect(db.dailyAnalytics.groupBy).not.toHaveBeenCalled();
  });
});
