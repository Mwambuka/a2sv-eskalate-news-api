# News API

A production-ready REST API for a news platform with article lifecycle management, role-based access control, and a background analytics engine.

---

## Overview

| Concern | Solution |
|---|---|
| HTTP layer | Express 5 |
| Database | PostgreSQL 16 via Prisma 6 |
| Caching / dedup | Redis 7 (ioredis) |
| Background jobs | BullMQ |
| Validation | Zod 4 |
| Password hashing | Argon2 |
| Authentication | JWT (Bearer tokens) |
| Language | TypeScript 5 (strict, `nodenext` modules) |

**Why these choices:**

- **Express 5** — native async error propagation means unhandled promise rejections in route handlers reach the central error middleware without `try/catch` wrappers.
- **Prisma 6** — type-safe query builder with migration tooling; `prisma-client-js` generates into `node_modules/@prisma/client` (the standard location), and `postinstall` ensures the client is always regenerated after `npm install`.
- **Argon2** — memory-hard algorithm; significantly harder to brute-force than bcrypt and recommended by OWASP for new systems.
- **BullMQ + Redis** — durable, retryable job queue for analytics aggregation. Failures are retried with exponential back-off without blocking the HTTP layer.
- **Zod 4** — schemas are defined once and TypeScript types are inferred from them, eliminating redundant type declarations.

---

## Prerequisites

- Node.js ≥ 18
- Docker (for the database and Redis)

---

## Setup

All source code and configuration lives in the `backend/` directory. Run every command from there unless noted otherwise.

### 1. Start infrastructure

```bash
cd backend
docker compose up -d
```

This starts **PostgreSQL 16** on `localhost:5432` and **Redis 7** on `localhost:6379`.

### 2. Configure environment

Copy the example file and fill in your values:

```bash
cp .env.example backend/.env
```

A working `.env` for local development:

```dotenv
DATABASE_URL="postgresql://postgres:postgres@localhost:5432/news_api?schema=public"
JWT_SECRET="dev_secret_change_me"
JWT_EXPIRES_IN="24h"
REDIS_URL="redis://localhost:6379"
TZ="GMT"
PORT=3000
```

> **Production:** replace `JWT_SECRET` with a cryptographically random value (e.g. `openssl rand -hex 32`) and set `NODE_ENV=production`.

### 3. Install dependencies

```bash
cd backend
npm install
```

### 4. Run database migrations

```bash
cd backend
npx prisma migrate dev
```

This creates all tables, indexes, and enums defined in `prisma/schema.prisma`.

---

## Running

```bash
cd backend

# Development (tsx watch — hot reload, full ESM support)
npm run dev

# Production
npm run build && npm start

# Tests
npm test
```

---

## Endpoint Reference

All responses share a common envelope:

```jsonc
// Success
{ "Success": true,  "Message": "...", "Object": { ... },  "Errors": null }
// Failure
{ "Success": false, "Message": "...", "Object": null, "Errors": ["..."] }
// Paginated success
{ "Success": true, "Message": "...", "Object": [...],
  "PageNumber": 1, "PageSize": 10, "TotalSize": 42, "Errors": null }
```

### Auth

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/auth/signup` | — | Register. Body: `name`, `email`, `password`, `role` (`"author"` \| `"reader"`) |
| `POST` | `/auth/login` | — | Login. Returns `{ token, user }` |

**Validation rules:**
- `name` — letters and spaces only
- `password` — min 8 chars, must contain upper, lower, digit, and special character
- `role` — `"author"` maps to `AUTHOR`; `"reader"` maps to `READER`

### Articles — public

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/articles` | optional | List published articles. Query: `page`, `pageSize`, `category` (exact), `author` (partial, case-insensitive), `q` (title search) |
| `GET` | `/articles/:id` | optional | Get a single published article. Returns `404` if not found or unpublished; `410 Gone` if soft-deleted |

### Articles — author only

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/articles` | AUTHOR | Create an article. Body: `title` (max 150), `content` (min 50 chars), `category`, `status` (`"DRAFT"` \| `"PUBLISHED"`, default `"DRAFT"`) |
| `GET` | `/articles/me` | AUTHOR | List own articles. Query: `page`, `pageSize`, `includeDeleted` (`"true"` to include soft-deleted) |
| `PUT` | `/articles/:id` | AUTHOR | Partial update (any subset of create fields). Returns `403` if not the owner |
| `DELETE` | `/articles/:id` | AUTHOR | Soft-delete. Returns `403` if not the owner |

### Author dashboard

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/author/dashboard` | AUTHOR | Paginated article list enriched with `totalViews` aggregated from `DailyAnalytics` |

### Analytics

| Method | Path | Auth | Description |
|---|---|---|---|
| `POST` | `/analytics/run` | AUTHOR | Enqueue a daily aggregation job. Optional query param: `date=YYYY-MM-DD` (defaults to today UTC). Returns the BullMQ job ID |

**Running an aggregation manually:**

```bash
# Aggregate today's reads
curl -X POST http://localhost:3000/analytics/run \
  -H "Authorization: Bearer <token>"

# Aggregate a specific past date
curl -X POST "http://localhost:3000/analytics/run?date=2024-06-01" \
  -H "Authorization: Bearer <token>"
```

The worker reads all `ReadLog` entries in the given UTC day, groups them by `articleId`, and upserts a `DailyAnalytics` row (incrementing `viewCount` on conflict). Retries up to 3 times with exponential back-off on failure.

---

## Design Notes

### RBAC

Role is embedded in the JWT payload (`role: "AUTHOR" | "READER"`). The `requireRole` middleware enforces it per route. READERs can consume public content; only AUTHORs can publish and view analytics.

### Soft delete

Articles are never hard-deleted. `deletedAt` is set to the current timestamp. The API distinguishes:
- `404 Not Found` — article never existed or is still a draft
- `410 Gone` — article existed but has been removed

### UTC-only analytics

The analytics worker computes day boundaries in pure UTC (`TZ=GMT` in `.env` keeps Node.js and PostgreSQL aligned). Aggregating in local time would produce inconsistent counts when the server timezone changes.

### Non-blocking read tracking

`GET /articles/:id` sends the HTTP response **before** recording the read:

```
ok(res, "Article retrieved successfully", article);  // response sent
trackRead(article.id, req.user?.id ?? null, req);    // fire-and-forget
```

Response latency is never affected by Redis or database write speed.

### Read deduplication

Each read is deduplicated with a 10-second Redis window using an atomic `SET … NX EX` command:

| Reader | Redis key |
|---|---|
| Authenticated user | `read:{articleId}:{userId}` |
| Guest | `read:{articleId}:{sha256(ip + User-Agent)}` |

If the key already exists the write is skipped; only unique reads within the window create a `ReadLog` row. Analytics failures are silently swallowed — analytics loss is preferable to crashing article responses.

---

## Trade-offs

| Decision | What was chosen | What was given up |
|---|---|---|
| **In-process BullMQ worker** | Worker runs inside the same `node dist/index.js` process, keeping deployment to a single binary | A dedicated worker process would survive server restarts independently; in-process means an unhandled crash can kill both |
| **Argon2 over bcrypt** | Memory-hard hashing; stronger against GPU brute-force | Slightly higher per-request CPU cost; not available in all hosting environments without native binaries |
| **Soft delete only** | `deletedAt` flag; distinguishes `404` vs `410 Gone` semantics | Table grows unbounded; queries need `WHERE deletedAt IS NULL` guards on every list endpoint |
| **UTC-only analytics** | Day boundaries computed in pure UTC; `TZ=GMT` in env keeps Node and Postgres aligned | Clients in non-UTC timezones see "yesterday" and "today" aligned to UTC midnight, not their local midnight |
| **Read deduplication via Redis** | 10-second window prevents double-counting rapid refreshes; atomic `SET NX EX` is lock-free | Redis restart loses the dedup window for that interval; very-high-throughput sites would need a longer-lived bloom filter |
| **No soft-delete cascade** | Soft-deleted articles are excluded from public listing; `ReadLog` and `DailyAnalytics` rows are kept | Historical analytics remain queryable; the dashboard `totalViews` includes pre-deletion reads (arguably correct) |
| **ESM + NodeNext** | Modern module format; explicit `.js` extensions in imports match the compiled output exactly | `ts-node-dev` doesn't support ESM cleanly; replaced with `tsx` for dev and `tsc` + `node` for production |

---

## Project Structure

```
your-repo/
├── README.md                     # This file
├── .env.example                  # Environment variable template
├── .gitignore
└── backend/
    ├── index.ts                  # Server entry point (listen + worker bootstrap)
    ├── package.json
    ├── tsconfig.json
    ├── docker-compose.yml        # PostgreSQL 16 + Redis 7
    ├── prisma/
    │   └── schema.prisma         # Data models + migrations
    ├── src/
    │   ├── app.ts                # Express app (no listen — imported by index & tests)
    │   ├── config/env.ts         # Validated environment variables
    │   ├── db/
    │   │   ├── prisma.ts         # Shared PrismaClient instance
    │   │   └── redis.ts          # Shared ioredis client
    │   ├── common/
    │   │   ├── app-error.ts      # AppError class (statusCode + errors[])
    │   │   └── response.ts       # ok / created / fail / paginated helpers
    │   ├── middlewares/
    │   │   ├── auth.middleware.ts    # requireAuth / optionalAuth
    │   │   ├── rbac.middleware.ts    # requireRole
    │   │   ├── error.middleware.ts   # Central error handler
    │   │   └── notfound.middleware.ts
    │   ├── modules/
    │   │   ├── auth/             # signup, login
    │   │   ├── articles/         # full article lifecycle
    │   │   ├── analytics/        # POST /analytics/run
    │   │   └── author/           # GET /author/dashboard
    │   ├── queues/
    │   │   ├── analytics.queue.ts    # BullMQ Queue + enqueueDailyAggregation
    │   │   └── analytics.worker.ts   # BullMQ Worker + upsert logic
    │   └── utils/
    │       └── read-tracker.ts   # Redis dedup + ReadLog creation
    └── tests/
        ├── auth.test.ts
        ├── articles.test.ts
        ├── analytics.test.ts
        └── author.test.ts
```
