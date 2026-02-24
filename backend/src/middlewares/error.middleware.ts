import type { ErrorRequestHandler } from "express";
import { fail } from "../common/response.js";

/**
 * Central error handler. Must be registered last (after all routes).
 * Never leaks stack traces or internal error details to the client.
 */
export const errorHandler: ErrorRequestHandler = (err, _req, res, _next) => {
  // 4xx errors are expected — surface their message and optional errors array
  if (isHttpError(err) && err.statusCode >= 400 && err.statusCode < 500) {
    const errors = Array.isArray(err.errors) ? err.errors : [err.message];
    fail(res, err.statusCode, err.message, errors);
    return;
  }

  // Everything else is unexpected — never leak details
  fail(res, 500, "Internal Server Error", ["Internal Server Error"]);
};

interface HttpError {
  statusCode: number;
  message: string;
  errors?: unknown;
}

function isHttpError(err: unknown): err is HttpError {
  return (
    typeof err === "object" &&
    err !== null &&
    typeof (err as Record<string, unknown>)["statusCode"] === "number" &&
    typeof (err as Record<string, unknown>)["message"] === "string"
  );
}
