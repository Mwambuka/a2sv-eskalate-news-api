import type { RequestHandler } from "express";
import { fail } from "../common/response.js";

export const notFound: RequestHandler = (req, res) => {
  fail(res, 404, `Cannot ${req.method} ${req.path}`, [`Cannot ${req.method} ${req.path}`]);
};
