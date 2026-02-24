/**
 * Auth endpoint tests
 * Covers every case for POST /auth/signup and POST /auth/login:
 *   signup  – success (201), duplicate email (409), validation failures (400)
 *   login   – success (200), wrong password (401), unknown user (401)
 *
 * All infrastructure (Prisma, Redis, argon2, JWT) is mocked so no real DB or
 * network connections are needed.
 */

// ── mocks (hoisted before any import by Jest) ─────────────────────────────────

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

jest.mock("jsonwebtoken", () => ({
  sign: jest.fn().mockReturnValue("mock.jwt.token"),
  verify: jest.fn().mockReturnValue({ sub: "user-id-1", role: "AUTHOR" }),
}));

// ── imports (run after mocks are applied) ────────────────────────────────────

import request from "supertest";
import app from "../src/app.js";
import { prisma } from "../src/db/prisma.js";
import argon2 from "argon2";

// Typed shorthand for the mocked prisma object
const db = prisma as {
  user: { findUnique: jest.Mock; create: jest.Mock };
};

// ── fixtures ─────────────────────────────────────────────────────────────────

const validSignup = {
  name: "Alice Author",
  email: "alice@example.com",
  password: "Password1!",
  role: "author",
};

const mockUser = {
  id: "user-id-1",
  name: "Alice Author",
  email: "alice@example.com",
  role: "AUTHOR",
  createdAt: new Date("2024-01-01T00:00:00.000Z"),
};

// ── POST /auth/signup ─────────────────────────────────────────────────────────

describe("POST /auth/signup", () => {
  beforeEach(() => jest.clearAllMocks());

  it("returns 201 and the new user (no passwordHash) on success", async () => {
    db.user.findUnique.mockResolvedValueOnce(null); // no duplicate
    db.user.create.mockResolvedValueOnce(mockUser);

    const res = await request(app).post("/auth/signup").send(validSignup);

    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({
      Success: true,
      Message: "Account created successfully",
      Errors: null,
    });
    expect(res.body.Object).toMatchObject({
      id: "user-id-1",
      name: "Alice Author",
      email: "alice@example.com",
      role: "AUTHOR",
    });
    expect(res.body.Object).not.toHaveProperty("passwordHash");
  });

  it("returns 409 when the email is already registered", async () => {
    db.user.findUnique.mockResolvedValueOnce({ id: "existing", email: "alice@example.com" });

    const res = await request(app).post("/auth/signup").send(validSignup);

    expect(res.status).toBe(409);
    expect(res.body).toMatchObject({ Success: false, Object: null });
    expect(res.body.Errors).toEqual(["Email already exists"]);
  });

  it("returns 400 when required fields are missing", async () => {
    const res = await request(app).post("/auth/signup").send({});

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ Success: false, Object: null });
    expect(res.body.Errors.length).toBeGreaterThan(0);
  });

  it("returns 400 when the password does not meet strength requirements", async () => {
    const res = await request(app)
      .post("/auth/signup")
      .send({ ...validSignup, password: "weakpass" });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ Success: false, Object: null });
    expect(res.body.Errors).toEqual(
      expect.arrayContaining([expect.stringContaining("uppercase")]),
    );
  });

  it("returns 400 when the name contains digits or special characters", async () => {
    const res = await request(app)
      .post("/auth/signup")
      .send({ ...validSignup, name: "Alice123" });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ Success: false, Object: null });
    expect(res.body.Errors).toEqual(
      expect.arrayContaining([expect.stringContaining("alphabetic")]),
    );
  });

  it("returns 400 when the email is not a valid email address", async () => {
    const res = await request(app)
      .post("/auth/signup")
      .send({ ...validSignup, email: "not-an-email" });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ Success: false, Object: null });
  });

  it("returns 400 when the role is not 'author' or 'reader'", async () => {
    const res = await request(app)
      .post("/auth/signup")
      .send({ ...validSignup, role: "admin" });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ Success: false, Object: null });
  });
});

// ── POST /auth/login ──────────────────────────────────────────────────────────

describe("POST /auth/login", () => {
  beforeEach(() => jest.clearAllMocks());

  it("returns 200 with token and user on valid credentials", async () => {
    db.user.findUnique.mockResolvedValueOnce({
      ...mockUser,
      passwordHash: "hashed-password",
    });

    const res = await request(app)
      .post("/auth/login")
      .send({ email: "alice@example.com", password: "Password1!" });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      Success: true,
      Message: "Login successful",
      Errors: null,
    });
    expect(res.body.Object).toHaveProperty("token", "mock.jwt.token");
    expect(res.body.Object.user).toMatchObject({
      id: "user-id-1",
      name: "Alice Author",
      email: "alice@example.com",
      role: "AUTHOR",
    });
    expect(res.body.Object.user).not.toHaveProperty("passwordHash");
  });

  it("returns 401 when the user does not exist", async () => {
    db.user.findUnique.mockResolvedValueOnce(null);

    const res = await request(app)
      .post("/auth/login")
      .send({ email: "nobody@example.com", password: "Password1!" });

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ Success: false, Object: null });
    expect(res.body.Errors).toEqual(["Invalid email or password"]);
  });

  it("returns 401 when the password does not match", async () => {
    // Override the default verify mock to simulate a bad password
    (argon2.verify as jest.Mock).mockResolvedValueOnce(false);

    db.user.findUnique.mockResolvedValueOnce({
      ...mockUser,
      passwordHash: "hashed-password",
    });

    const res = await request(app)
      .post("/auth/login")
      .send({ email: "alice@example.com", password: "WrongPass1!" });

    expect(res.status).toBe(401);
    expect(res.body).toMatchObject({ Success: false, Object: null });
    expect(res.body.Errors).toEqual(["Invalid email or password"]);
  });

  it("returns 400 when the email field is missing", async () => {
    const res = await request(app)
      .post("/auth/login")
      .send({ password: "Password1!" });

    expect(res.status).toBe(400);
    expect(res.body).toMatchObject({ Success: false, Object: null });
  });
});
