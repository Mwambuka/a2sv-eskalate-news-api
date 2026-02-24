/**
 * Analytics endpoint tests
 * Covers every case for POST /analytics/run:
 *   – 200: AUTHOR triggers aggregation (no date param)
 *   – 200: AUTHOR triggers aggregation (with a specific valid date)
 *   – 400: invalid date format
 *   – 401: no auth token
 *   – 403: READER role (not authorised)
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

// JWT mock: verify always decodes to AUTHOR by default.
// The READER test overrides this with mockReturnValueOnce.
jest.mock("jsonwebtoken", () => ({
  sign: jest.fn().mockReturnValue("mock.jwt.token"),
  verify: jest.fn().mockReturnValue({ sub: "author-id-1", role: "AUTHOR" }),
}));

jest.mock("../src/utils/read-tracker.js", () => ({
  trackRead: jest.fn(),
}));

// ── imports ───────────────────────────────────────────────────────────────────

import request from "supertest";
import jwt from "jsonwebtoken";
import app from "../src/app.js";
import { enqueueDailyAggregation } from "../src/queues/analytics.queue.js";

const mockEnqueue = enqueueDailyAggregation as jest.Mock;
const AUTH_HEADER = "Bearer mock-token";

// ── POST /analytics/run ───────────────────────────────────────────────────────

describe("POST /analytics/run", () => {
  beforeEach(() => jest.clearAllMocks());

  it("returns 200 with a job ID when triggered by an AUTHOR (no date param)", async () => {
    mockEnqueue.mockResolvedValueOnce("mock-job-id");

    const res = await request(app)
      .post("/analytics/run")
      .set("Authorization", AUTH_HEADER);

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      Success: true,
      Errors: null,
    });
    expect(res.body.Object).toHaveProperty("jobId", "mock-job-id");
    expect(mockEnqueue).toHaveBeenCalledTimes(1);
  });

  it("returns 200 and passes the date to the queue when a valid date is provided", async () => {
    mockEnqueue.mockResolvedValueOnce("mock-job-id");

    const res = await request(app)
      .post("/analytics/run")
      .set("Authorization", AUTH_HEADER)
      .query({ date: "2024-06-01" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      Success: true,
      Errors: null,
    });
    expect(res.body.Object).toMatchObject({ jobId: "mock-job-id", date: "2024-06-01" });
    expect(mockEnqueue).toHaveBeenCalledWith("2024-06-01");
  });

  it("returns 400 when the date format is invalid", async () => {
    const res = await request(app)
      .post("/analytics/run")
      .set("Authorization", AUTH_HEADER)
      .query({ date: "not-a-date" });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ Success: false, Object: null });
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("returns 400 when the date is a structurally valid string but an impossible calendar date", async () => {
    const res = await request(app)
      .post("/analytics/run")
      .set("Authorization", AUTH_HEADER)
      .query({ date: "2024-13-01" }); // month 13 does not exist

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ Success: false, Object: null });
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("returns 401 when no auth token is provided", async () => {
    const res = await request(app).post("/analytics/run");

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ Success: false, Object: null });
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it("returns 403 when the authenticated user has the READER role", async () => {
    // Override default AUTHOR identity for this test only
    (jwt.verify as jest.Mock).mockReturnValueOnce({ sub: "reader-id-1", role: "READER" });

    const res = await request(app)
      .post("/analytics/run")
      .set("Authorization", AUTH_HEADER);

    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ Success: false, Object: null });
    expect(mockEnqueue).not.toHaveBeenCalled();
  });
});
