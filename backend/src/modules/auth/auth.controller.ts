import type { RequestHandler } from "express";
import { ok, fail, created } from "../../common/response.js";
import { signupSchema, loginSchema } from "./auth.validation.js";
import * as authService from "./auth.service.js";

export const signup: RequestHandler = async (req, res) => {
  const parsed = signupSchema.safeParse(req.body);
  if (!parsed.success) {
    fail(res, 400, "Validation failed", parsed.error.issues.map((i) => i.message));
    return;
  }
  const user = await authService.signup(parsed.data);
  created(res, "Account created successfully", user);
};

export const login: RequestHandler = async (req, res) => {
  const parsed = loginSchema.safeParse(req.body);
  if (!parsed.success) {
    fail(res, 400, "Validation failed", parsed.error.issues.map((i) => i.message));
    return;
  }
  const result = await authService.login(parsed.data);
  ok(res, "Login successful", result);
};
