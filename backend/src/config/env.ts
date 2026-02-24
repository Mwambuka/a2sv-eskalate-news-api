/// <reference types="node" />
import "dotenv/config";

function requireEnv(key: string): string {
  const val = process.env[key];
  if (val === undefined || val === "") {
    throw new Error(`Missing required environment variable: ${key}`);
  }
  return val;
}

export const env = {
  DATABASE_URL: requireEnv("DATABASE_URL"),
  JWT_SECRET: requireEnv("JWT_SECRET"),
  JWT_EXPIRES_IN: process.env["JWT_EXPIRES_IN"] ?? "7d",
  REDIS_URL: requireEnv("REDIS_URL"),
  NODE_ENV: process.env["NODE_ENV"] ?? "development",
} as const;
