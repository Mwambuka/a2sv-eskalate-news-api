import type { RequestHandler } from "express";
import jwt from "jsonwebtoken";
import { env } from "../config/env.js";
import { fail } from "../common/response.js";

export interface AuthUser {
  id: string;
  role: "AUTHOR" | "READER";
}

// Augment Express Request so req.user is available project-wide
declare module "express-serve-static-core" {
  interface Request {
    user?: AuthUser;
  }
}

interface JwtTokenPayload {
  sub: string;
  role: "AUTHOR" | "READER";
}

function extractToken(authHeader: string | undefined): string | null {
  if (!authHeader?.startsWith("Bearer ")) return null;
  return authHeader.slice(7);
}

function decodeToken(token: string): JwtTokenPayload | null {
  try {
    const raw = jwt.verify(token, env.JWT_SECRET);
    if (typeof raw === "string") return null;
    const p = raw as Record<string, unknown>;
    if (typeof p["sub"] !== "string" || typeof p["role"] !== "string") return null;
    return { sub: p["sub"], role: p["role"] as "AUTHOR" | "READER" };
  } catch {
    return null;
  }
}

/** Rejects the request if no valid JWT is present. */
export const requireAuth: RequestHandler = (req, res, next) => {
  const token = extractToken(req.headers.authorization);
  if (!token) {
    fail(res, 401, "Unauthorized", ["No authentication token provided"]);
    return;
  }

  const payload = decodeToken(token);
  if (!payload) {
    fail(res, 401, "Unauthorized", ["Invalid or expired token"]);
    return;
  }

  req.user = { id: payload.sub, role: payload.role };
  next();
};

/** Sets req.user when a valid token is present; continues silently if absent. */
export const optionalAuth: RequestHandler = (req, res, next) => {
  const token = extractToken(req.headers.authorization);
  if (!token) {
    next();
    return;
  }

  const payload = decodeToken(token);
  if (!payload) {
    fail(res, 401, "Unauthorized", ["Invalid or expired token"]);
    return;
  }

  req.user = { id: payload.sub, role: payload.role };
  next();
};
