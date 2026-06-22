# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

A Conduit backend implementation (Bun + Hono + Drizzle ORM + SQLite) living inside the RealWorld spec fork. It must pass `../specs/api/run-api-tests-hurl.sh`. The spec is the source of truth — never change files under `../specs/` to make tests pass.

## Commands

All commands run from `backend/`. Bun must be on PATH (`export PATH="$HOME/.bun/bin:$PATH"`).

```sh
bun run dev          # hot-reload dev server on :3000
bun run start        # production server

bun run db:generate  # generate SQL migration from schema changes
bun run db:migrate   # apply pending migrations
bun run db:push      # push schema directly (dev shortcut, skips migration files)
```

Run the API test suite (start the server first):
```sh
HOST=http://localhost:3000/api ../specs/api/run-api-tests-hurl.sh
```

## Architecture

**Request path:** `src/index.ts` (Hono app at `/api`) → route modules → Drizzle queries against `conduit.db`.

**Auth:** The spec uses `Authorization: Token <jwt>` (not `Bearer`). Two middleware variants in `src/middleware/auth.ts`:
- `requireAuth` — rejects unauthenticated requests with 401
- `optionalAuth` — always calls `next()`; sets `currentUserId` to `null` when no token. Guards optional-auth routes (e.g. GET /articles, GET /profiles/:username).

JWT is signed/verified with HS256. Both `sign()` and `verify()` calls must pass `"HS256"` explicitly — Hono v4 requires the `alg` parameter.

**Shared article builder:** `src/routes/articles-helper.ts` exports `buildArticle()`, which assembles the full Article response shape (tags, favoritesCount, author profile with following). Both `articles.ts` and `favorites.ts` import from it. Don't duplicate this logic.

**Error shape:** All errors must follow `{ errors: { fieldName: ["message"] } }`. Helpers in `src/lib/errors.ts`: `unprocessable` (422), `unauthorized` (401), `forbidden` (403), `notFound` (404), `conflict` (409).

**Database:** Drizzle with `drizzle-orm/bun-sqlite` at runtime (uses Bun's built-in SQLite, no driver install). Drizzle Kit CLI requires `better-sqlite3` as a dev dependency — this is the only reason it's there.

**Slug generation:** New articles use `uniqueSlug()` (appends a random suffix to avoid collisions). Updates use `toSlug()` (deterministic). Both are in `src/lib/slug.ts`.

## Key schema facts

- `created_at` / `updated_at` are stored as ISO text strings (SQLite has no native datetime type). Drizzle default is `datetime('now')`.
- Tags are a separate `tags` table joined via `article_tags`. `upsertTags()` in `articles.ts` inserts-or-ignores before linking.
- `follows`, `favorites`, `article_tags` are pure junction tables with composite PKs.
- Passwords are hashed with `Bun.password.hash()` / `Bun.password.verify()` (bcrypt by default).

## Environment variables

| Variable | Default | Notes |
|----------|---------|-------|
| `PORT` | `3000` | Server port |
| `DATABASE_URL` | `conduit.db` | SQLite file path |
| `JWT_SECRET` | `conduit-secret-change-me` | Change in production |
