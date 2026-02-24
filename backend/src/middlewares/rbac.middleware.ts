import type { RequestHandler } from "express";
import { fail } from "../common/response.js";
import type { AuthUser } from "./auth.middleware.js";

export function requireRole(role: AuthUser["role"]): RequestHandler {
  return (req, res, next) => {
    if (!req.user) {
      fail(res, 401, "Unauthorized", ["Authentication required"]);
      return;
    }
    if (req.user.role !== role) {
      fail(res, 403, "Forbidden", [`Access restricted to ${role} role`]);
      return;
    }
    next();
  };
}
