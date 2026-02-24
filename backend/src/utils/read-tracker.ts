import { createHash } from "node:crypto";
import type { Request } from "express";
import { redis } from "../db/redis.js";
import { prisma } from "../db/prisma.js";

const READ_TTL_SECONDS = 10;

/**
 * Derive a stable, opaque fingerprint from the guest's IP and User-Agent.
 * SHA-256 is used purely as a fast, collision-resistant hash — not for security.
 */
function guestFingerprint(req: Request): string {
  const ip = req.ip ?? req.socket.remoteAddress ?? "unknown";
  const ua = req.headers["user-agent"] ?? "unknown";
  return createHash("sha256").update(`${ip}:${ua}`).digest("hex");
}

function buildKey(articleId: string, readerId: string | null, req: Request): string {
  const subject = readerId !== null ? readerId : guestFingerprint(req);
  return `read:${articleId}:${subject}`;
}

/**
 * Record a read hit, guarded by a short Redis dedup window.
 *
 * - Logged-in user  →  key "read:{articleId}:{userId}"      TTL 10 s
 * - Guest           →  key "read:{articleId}:{fingerprint}" TTL 10 s
 *
 * Uses SET … NX EX (atomic): returns "OK" when the key was freshly set,
 * null when it already existed (duplicate within the window — skip log).
 *
 * Intentionally fire-and-forget: the caller must NOT await this.
 * All failures are silently swallowed — analytics loss is preferable to
 * blocking or crashing the article response.
 */
export function trackRead(articleId: string, readerId: string | null, req: Request): void {
  const key = buildKey(articleId, readerId, req);

  void redis
    .set(key, "1", "EX", READ_TTL_SECONDS, "NX")
    .then((result) => {
      // null → key already existed → duplicate within TTL window, skip
      if (result === null) return;
      return prisma.readLog.create({ data: { articleId, readerId } });
    })
    .catch(() => undefined);
}
