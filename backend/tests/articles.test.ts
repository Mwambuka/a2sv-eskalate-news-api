/**
 * Articles endpoint tests
 * Covers every HTTP endpoint under /articles:
 *   POST   /articles          – create (AUTHOR only)
 *   PUT    /articles/:id      – update (AUTHOR, owner only)
 *   DELETE /articles/:id      – soft-delete (AUTHOR, owner only)
 *   GET    /articles          – public paginated feed
 *   GET    /articles/:id      – public detail (200 / 404 / 410)
 *   GET    /articles/me       – author's own articles (with includeDeleted)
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

// JWT mock: verify always decodes to author-id-1 / AUTHOR by default.
// Individual tests that need a different identity call mockReturnValueOnce.
jest.mock("jsonwebtoken", () => ({
  sign: jest.fn().mockReturnValue("mock.jwt.token"),
  verify: jest.fn().mockReturnValue({ sub: "author-id-1", role: "AUTHOR" }),
}));

// Mock read-tracker so we can assert it was called without worrying about the
// async Redis chain inside it.
jest.mock("../src/utils/read-tracker.js", () => ({
  trackRead: jest.fn(),
}));

// ── imports ───────────────────────────────────────────────────────────────────

import request from "supertest";
import app from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
import { trackRead } from "../src/utils/read-tracker.js";

// Typed shorthand for the mocked prisma object
const db = prisma as {
  article: {
    create: jest.Mock;
    findMany: jest.Mock;
    count: jest.Mock;
    findUnique: jest.Mock;
    update: jest.Mock;
  };
};

const mockTrackRead = trackRead as jest.Mock;

// Any non-empty string is accepted by the mocked jwt.verify
const AUTH_HEADER = "Bearer mock-token";

// ── POST /articles ─────────────────────────────────────────────────────────────

describe("POST /articles", () => {
  beforeEach(() => jest.clearAllMocks());

  it("returns 201 with the created article when called by an AUTHOR", async () => {
    const now = new Date("2024-06-01T00:00:00.000Z");
    db.article.create.mockResolvedValueOnce({
      id: "art-1",
      title: "Breaking News",
      content: "This is a long enough content string for the validation to pass easily here.",
      category: "Tech",
      status: "DRAFT",
      authorId: "author-id-1",
      createdAt: now,
      deletedAt: null,
    });

    const res = await request(app)
      .post("/articles")
      .set("Authorization", AUTH_HEADER)
      .send({
        title: "Breaking News",
        content: "This is a long enough content string for the validation to pass easily here.",
        category: "Tech",
      });

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      Success: true,
      Message: "Article created successfully",
      Errors: null,
    });
    expect(res.body.Object).toMatchObject({
      id: "art-1",
      title: "Breaking News",
      category: "Tech",
      status: "DRAFT",
    });
    // ARTICLE_SELECT includes deletedAt so authors can see soft-delete state
    expect(res.body.Object.deletedAt).toBeNull();
  });

  it("returns 401 when no auth token is provided", async () => {
    const res = await request(app)
      .post("/articles")
      .send({ title: "Test", content: "Content here long enough.", category: "Tech" });

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ Success: false, Object: null });
  });

  it("returns 400 when title exceeds 150 characters", async () => {
    const res = await request(app)
      .post("/articles")
      .set("Authorization", AUTH_HEADER)
      .send({
        title: "A".repeat(151),
        content: "This content is definitely long enough to pass the fifty character minimum.",
        category: "Tech",
      });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ Success: false, Object: null });
    expect(res.body.Errors).toEqual(
      expect.arrayContaining([expect.stringContaining("150")]),
    );
  });

  it("returns 400 when content is shorter than 50 characters", async () => {
    const res = await request(app)
      .post("/articles")
      .set("Authorization", AUTH_HEADER)
      .send({ title: "Valid Title", content: "Too short.", category: "Tech" });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ Success: false, Object: null });
    expect(res.body.Errors).toEqual(
      expect.arrayContaining([expect.stringContaining("50")]),
    );
  });
});

// ── PUT /articles/:id ──────────────────────────────────────────────────────────

describe("PUT /articles/:id", () => {
  beforeEach(() => jest.clearAllMocks());

  it("returns 200 with the updated article when the author owns it", async () => {
    const now = new Date("2024-06-01T00:00:00.000Z");

    db.article.findUnique.mockResolvedValueOnce({
      id: "art-1",
      authorId: "author-id-1",
      deletedAt: null,
      title: "Old Title",
      content: "Old content that is long enough to pass validation easily here.",
      category: "Tech",
      status: "DRAFT",
    });
    db.article.update.mockResolvedValueOnce({
      id: "art-1",
      title: "Updated Title",
      content: "Old content that is long enough to pass validation easily here.",
      category: "Tech",
      status: "PUBLISHED",
      authorId: "author-id-1",
      createdAt: now,
      deletedAt: null,
    });

    const res = await request(app)
      .put("/articles/art-1")
      .set("Authorization", AUTH_HEADER)
      .send({ title: "Updated Title", status: "PUBLISHED" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      Success: true,
      Errors: null,
    });
    expect(res.body.Object).toMatchObject({
      id: "art-1",
      title: "Updated Title",
      status: "PUBLISHED",
    });
  });

  it("returns 403 when the requester is not the article owner", async () => {
    // Requester is author-id-1 (from jwt mock), but article belongs to someone else
    db.article.findUnique.mockResolvedValueOnce({
      id: "art-owned-by-other",
      authorId: "different-author-id",
      deletedAt: null,
      title: "Other Author Article",
      content: "...",
      category: "Tech",
      status: "PUBLISHED",
    });

    const res = await request(app)
      .put("/articles/art-owned-by-other")
      .set("Authorization", AUTH_HEADER)
      .send({ title: "New Title" });

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({
      Success: false,
      Object: null,
    });
    expect(res.body.Errors).toEqual(["Forbidden"]);
  });

  it("returns 404 when the article does not exist", async () => {
    db.article.findUnique.mockResolvedValueOnce(null);

    const res = await request(app)
      .put("/articles/nonexistent-id")
      .set("Authorization", AUTH_HEADER)
      .send({ title: "New Title" });

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ Success: false, Object: null });
  });
});

// ── DELETE /articles/:id ───────────────────────────────────────────────────────

describe("DELETE /articles/:id", () => {
  beforeEach(() => jest.clearAllMocks());

  it("soft-deletes the article and returns 200 when the author owns it", async () => {
    const now = new Date("2024-06-01T00:00:00.000Z");

    db.article.findUnique.mockResolvedValueOnce({
      id: "art-1",
      authorId: "author-id-1",
      deletedAt: null,
      title: "My Article",
      content: "Content here.",
      category: "Tech",
      status: "PUBLISHED",
    });
    db.article.update.mockResolvedValueOnce({
      id: "art-1",
      title: "My Article",
      content: "Content here.",
      category: "Tech",
      status: "PUBLISHED",
      authorId: "author-id-1",
      createdAt: now,
      deletedAt: new Date("2024-06-02T00:00:00.000Z"),
    });

    const res = await request(app)
      .delete("/articles/art-1")
      .set("Authorization", AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      Success: true,
      Errors: null,
    });
    // Soft delete: row is NOT removed — deletedAt is set
    expect(res.body.Object.deletedAt).not.toBeNull();
  });

  it("returns 403 when the requester does not own the article", async () => {
    db.article.findUnique.mockResolvedValueOnce({
      id: "art-other",
      authorId: "different-author-id",
      deletedAt: null,
      title: "Other Article",
      content: "Content here.",
      category: "Tech",
      status: "PUBLISHED",
    });

    const res = await request(app)
      .delete("/articles/art-other")
      .set("Authorization", AUTH_HEADER);

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ Success: false, Object: null });
    expect(res.body.Errors).toEqual(["Forbidden"]);
  });

  it("returns 404 when the article does not exist", async () => {
    db.article.findUnique.mockResolvedValueOnce(null);

    const res = await request(app)
      .delete("/articles/nonexistent-id")
      .set("Authorization", AUTH_HEADER);

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ Success: false, Object: null });
  });
});

// ── GET /articles (public feed) ────────────────────────────────────────────────

describe("GET /articles", () => {
  beforeEach(() => jest.clearAllMocks());

  it("returns a paginated list with correct metadata when filters are applied", async () => {
    const now = new Date("2024-06-01T00:00:00.000Z");
    const items = Array.from({ length: 5 }, (_, i) => ({
      id: `art-${i + 1}`,
      title: `Tech Article ${i + 1}`,
      content: `Content ${i + 1}`,
      category: "Tech",
      status: "PUBLISHED",
      createdAt: now,
      author: { id: "author-id-1", name: "Alice Author" },
    }));

    db.article.count.mockResolvedValueOnce(50);
    db.article.findMany.mockResolvedValueOnce(items);

    const res = await request(app)
      .get("/articles")
      .query({ page: "2", pageSize: "5", category: "Tech" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      Success: true,
      PageNumber: 2,
      PageSize: 5,
      TotalSize: 50,
      Errors: null,
    });
    expect(res.body.Object).toHaveLength(5);
    expect(res.body.Object[0]).toMatchObject({ id: "art-1", category: "Tech" });
  });

  it("defaults to page 1 and pageSize 10 when no query params are given", async () => {
    db.article.count.mockResolvedValueOnce(3);
    db.article.findMany.mockResolvedValueOnce([]);

    const res = await request(app).get("/articles");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      Success: true,
      PageNumber: 1,
      PageSize: 10,
    });
  });
});

// ── GET /articles/:id ──────────────────────────────────────────────────────────

describe("GET /articles/:id", () => {
  beforeEach(() => jest.clearAllMocks());

  it("returns 200 and triggers read tracking for a published article", async () => {
    const now = new Date("2024-06-01T00:00:00.000Z");
    db.article.findUnique.mockResolvedValueOnce({
      id: "art-pub-1",
      title: "Published Article",
      content: "Article content here.",
      category: "Science",
      status: "PUBLISHED",
      createdAt: now,
      deletedAt: null,
      author: { id: "author-id-1", name: "Alice Author" },
    });

    const res = await request(app).get("/articles/art-pub-1");

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      Success: true,
      Errors: null,
    });
    expect(res.body.Object).toMatchObject({
      id: "art-pub-1",
      title: "Published Article",
      status: "PUBLISHED",
    });
    // deletedAt must be stripped from the public response
    expect(res.body.Object).not.toHaveProperty("deletedAt");

    // trackRead must have been called with the article id and null readerId
    // (no Authorization header → guest read)
    expect(mockTrackRead).toHaveBeenCalledWith(
      "art-pub-1",
      null,
      expect.any(Object),
    );
  });

  it("returns 404 when the article does not exist", async () => {
    db.article.findUnique.mockResolvedValueOnce(null);

    const res = await request(app).get("/articles/nonexistent-id");

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ Success: false, Object: null });
    expect(res.body.Errors).toEqual(["Article not found"]);
  });

  it("returns 410 Gone when the article has been soft-deleted", async () => {
    db.article.findUnique.mockResolvedValueOnce({
      id: "art-deleted",
      title: "Removed Article",
      content: "Article content here.",
      category: "Tech",
      status: "PUBLISHED",
      createdAt: new Date("2024-05-01T00:00:00.000Z"),
      deletedAt: new Date("2024-06-01T00:00:00.000Z"),
      author: { id: "author-id-1", name: "Alice Author" },
    });

    const res = await request(app).get("/articles/art-deleted");

    expect(res.status).toBe(410);
    expect(res.body).toMatchObject({ Success: false, Object: null });
    expect(res.body.Errors).toEqual(["News article no longer available"]);
  });

  it("returns 404 for an unpublished (draft) article on the public endpoint", async () => {
    db.article.findUnique.mockResolvedValueOnce({
      id: "art-draft",
      title: "Draft Article",
      content: "Draft content here.",
      category: "Tech",
      status: "DRAFT",
      createdAt: new Date("2024-05-01T00:00:00.000Z"),
      deletedAt: null,
      author: { id: "author-id-1", name: "Alice Author" },
    });

    const res = await request(app).get("/articles/art-draft");

    expect(res.status).toBe(404);
    expect(res.body).toMatchObject({ Success: false, Object: null });
  });
});

// ── GET /articles/me ──────────────────────────────────────────────────────────

describe("GET /articles/me", () => {
  beforeEach(() => jest.clearAllMocks());

  it("returns a paginated list of the author's own articles (Draft + Published)", async () => {
    const now = new Date("2024-06-01T00:00:00.000Z");
    const articles = [
      {
        id: "art-1",
        title: "My Draft",
        content: "Draft content here.",
        category: "Tech",
        status: "DRAFT",
        authorId: "author-id-1",
        createdAt: now,
        deletedAt: null,
      },
      {
        id: "art-2",
        title: "My Published",
        content: "Published content here.",
        category: "Tech",
        status: "PUBLISHED",
        authorId: "author-id-1",
        createdAt: now,
        deletedAt: null,
      },
    ];

    db.article.count.mockResolvedValueOnce(2);
    db.article.findMany.mockResolvedValueOnce(articles);

    const res = await request(app)
      .get("/articles/me")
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

    const statuses = res.body.Object.map((a: { status: string }) => a.status);
    expect(statuses).toContain("DRAFT");
    expect(statuses).toContain("PUBLISHED");
  });

  it("includes soft-deleted articles when includeDeleted=true is passed", async () => {
    const now = new Date("2024-06-01T00:00:00.000Z");
    const deletedAt = new Date("2024-06-02T00:00:00.000Z");
    const articles = [
      {
        id: "art-deleted",
        title: "Deleted Article",
        content: "Content here.",
        category: "Tech",
        status: "PUBLISHED",
        authorId: "author-id-1",
        createdAt: now,
        deletedAt,
      },
    ];

    db.article.count.mockResolvedValueOnce(1);
    db.article.findMany.mockResolvedValueOnce(articles);

    const res = await request(app)
      .get("/articles/me")
      .set("Authorization", AUTH_HEADER)
      .query({ includeDeleted: "true" });

    expect(res.status).toBe(200);
    expect(res.body.Object).toHaveLength(1);
    expect(res.body.Object[0].deletedAt).not.toBeNull();
  });

  it("returns 401 when no auth token is provided", async () => {
    const res = await request(app).get("/articles/me");

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ Success: false, Object: null });
  });
});
