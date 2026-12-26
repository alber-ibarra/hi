# Panel de Instagram Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A private panel where each of ~5 Instagram accounts has its own queue of Reels, published automatically on its own timetable.

**Architecture:** One Cloudflare Worker serves a Preact app and a Hono API. D1 holds accounts and posts, R2 holds videos, and a one-minute cron advances a per-post state machine (`queued → processing → published | failed`).

**Tech Stack:** TypeScript, Hono, Preact, Vite, Wrangler (D1, R2, Cron), Vitest with `@cloudflare/vitest-pool-workers`, Playwright for the walk-through.

**Spec:** `docs/superpowers/specs/2026-12-26-panel-instagram-design.md`

## Global Constraints

- All user-facing copy and error messages in Spanish.
- Reels only: MP4 or MOV, max 300 MB (300_000_000 bytes), 3 s to 15 min; caption max 2200 characters.
- Uploads in 10 MiB parts (Cloudflare free request limit is 100 MB).
- A slot or date more than 60 minutes late is never published automatically.
- Video file deleted 3 days after publishing; the row stays.
- Secrets: `ADMIN_PASSWORD` (min 12 chars), `APP_SECRET` (min 32), `IG_APP_ID`, `IG_APP_SECRET`. Never store Instagram passwords.
- Graph API `v25.0`, scopes `instagram_business_basic,instagram_business_content_publish`.

## Review Focus

1. Two cron runs overlap: the post is published once (Task 4).
2. `media_publish` times out but Instagram did publish: no duplicate (Task 4).
3. A slot arrives while a freshly uploaded video has no caption: it is skipped, not published bare (Task 4).
4. iPhone files (`IMG_1.MOV`, empty MIME type) are accepted; a renamed `.txt` is rejected (Task 5).
5. Clock changes: 12:00 local stays 12:00 local on both sides (Task 1).

---

### Task 1: Scaffold and timetable maths

**Files:** Create `package.json`, `tsconfig.json`, `wrangler.jsonc`, `vite.config.ts`, `vitest.config.ts`, `.gitignore`, `src/shared/types.ts`, `src/worker/schedule.ts`; Test `test/schedule.test.ts`

**Interfaces — Produces:**
- `Schedule = { days: number[]; times: string[]; timezone: string }` (0 = Sunday, `"HH:MM"`)
- `parseSchedule(input: unknown): Schedule` (throws `UserError`)
- `nextSlots(s: Schedule, after: number, count: number): number[]` (strictly after, ms)
- `lastSlot(s: Schedule, after: number, until: number): number | null` (latest in `(after, until]`)

- [ ] Write failing tests: 12:00 and 19:00 daily in `America/Mexico_City`; only chosen weekdays; DST in `Europe/Madrid` around 2027-03-28 and 2027-10-31 keeps 12:00 local; nonexistent 02:30 yields one slot; `lastSlot` returns only the newest of several; empty timetable returns `[]`/`null`; bad time, day or timezone rejected; times sorted and de-duplicated.
- [ ] Run `npx vitest run test/schedule.test.ts`, expect FAIL.
- [ ] Implement with `Intl.DateTimeFormat` offsets. Run, expect PASS. Commit.

### Task 2: Storage, crypto and session

**Files:** Create `src/worker/env.ts`, `src/worker/db.ts`, `src/worker/crypto.ts`, `src/worker/auth.ts`, `src/worker/index.ts`; Test `test/auth.test.ts`

**Interfaces — Produces:**
- `ensureSchema(db: D1Database): Promise<void>` creating `accounts`, `posts`, `settings`, `login_attempts`
- `missingConfig(env: Env): string[]`
- `encrypt(secret, text): Promise<string>`, `decrypt(secret, data): Promise<string>`, `sign(secret, text): Promise<string>`, `safeEqual(a, b): Promise<boolean>`
- Routes `GET /api/session`, `POST /api/login`, `POST /api/logout`; middleware `requireSession`, `sameOrigin`

- [ ] Write failing tests: wrong password 401; right password sets a cookie that opens `/api/state`; tampered or expired cookie 401; 8 failures from one IP in 15 minutes gives 429; cross-origin POST 403; missing secrets are listed by name; encrypt/decrypt round-trips and fails with another key.
- [ ] Run, expect FAIL. Implement. Run, expect PASS. Commit.

### Task 3: Instagram client and account linking

**Files:** Create `src/worker/instagram.ts`, `src/worker/accounts.ts`; Test `test/instagram.test.ts`, `test/accounts.test.ts`

**Interfaces — Produces:**
- `class Instagram(env)` with `authorizeUrl(redirectUri, state)`, `exchangeCode(code, redirectUri): Promise<{token, expiresAt}>`, `refresh(token): Promise<{token, expiresAt}>`, `profile(token): Promise<{id, username, name, picture, accountType}>`, `createReel(id, token, {videoUrl, caption}): Promise<string>`, `containerStatus(containerId, token): Promise<{code, detail}>`, `publish(id, token, containerId): Promise<string>`, `permalink(mediaId, token): Promise<string | null>`
- `class InstagramError { kind: 'auth' | 'limit' | 'rejected' | 'transient'; message }` with Spanish messages
- `IG_BASE_URL` env override sends every call to one host
- Routes `GET /api/instagram/connect`, `GET /api/instagram/callback`, `GET /api/state`, `GET|PATCH|DELETE /api/accounts/:id`

- [ ] Write failing tests: state mismatch rejected; cancelled login returns to the panel with a message; linking stores an encrypted token; linking again updates the same row and marks it connected; account ids kept as strings; code 190 is `auth`, 5xx and network errors are `transient`; deleting an account removes its pending videos from R2.
- [ ] Run, expect FAIL. Implement. Run, expect PASS. Commit.

### Task 4: Publisher

**Files:** Create `src/worker/publisher.ts`, `src/worker/media.ts`; Test `test/publisher.test.ts`

**Interfaces — Produces:**
- `tick(env: Env, now: number): Promise<void>` called by `scheduled`
- `startNow(env, postId, now): Promise<void>`, `advance(env, postId, now): Promise<void>`
- `mediaUrl(env, postId, now): Promise<string>` and `GET|HEAD /media/:exp/:sig/:file` with Range support

- [ ] Write failing tests: slot publishes only the first ready video of that account; other accounts untouched; missing caption skipped unless `noCaption`; dated video does not use a slot; paused and disconnected accounts skip slots; slot 61 minutes late skipped; date 61 minutes late fails with a message; two concurrent ticks publish once; publish timeout then `PUBLISHED` status gives one publish; container `ERROR` fails with message; code 190 marks the account disconnected while another account still publishes; retry after failure publishes; token older than 7 days refreshed; file removed 3 days after publishing; unsigned or expired media URL 403.
- [ ] Run, expect FAIL. Implement: claim a post by updating `locked_until`; set `publish_attempted_at` before calling publish; always read container status before publishing. Run, expect PASS. Commit.

### Task 5: Uploads and queue editing

**Files:** Create `src/worker/posts.ts`; Test `test/posts.test.ts`

**Interfaces — Produces:** `POST /api/accounts/:id/posts`, `PUT /api/posts/:id/parts/:n`, `POST /api/posts/:id/complete`, `PATCH|DELETE /api/posts/:id`, `POST /api/posts/:id/publish`, `GET /api/posts/:id/video`, `PUT /api/accounts/:id/order`

- [ ] Write failing tests: two-part upload round-trips byte for byte; `IMG_1.MOV` with empty type accepted; text renamed to `.mp4` rejected at completion and removed; over 300 MB rejected; caption of 2201 characters rejected; past date rejected; reorder changes which goes first and ignores ids from another account; a published or processing video cannot be edited; delete removes the file.
- [ ] Run, expect FAIL. Implement. Run, expect PASS. Commit.

### Task 6: Web app

**Files:** Create `index.html`, `src/web/main.tsx`, `src/web/api.ts`, `src/web/uploads.ts`, `src/web/format.ts`, `src/web/components/*.tsx`, `src/web/styles.css`

- [ ] Build: login, missing-configuration screen with the exact redirect address to copy, account sidebar, account view (timetable editor, queue, in progress, errors, published). Uploads continue when switching accounts; leaving the page mid-upload warns.
- [ ] Run `npm run build` and `npm run typecheck`, expect no errors. Commit.

### Task 7: Walk-through and guide

**Files:** Create `scripts/fake-instagram.mjs`, `scripts/walkthrough.mjs`, `README.md`

- [ ] Against `wrangler dev` and a simulated Instagram that downloads the video, drive the real UI: log in, connect two accounts, upload different videos to each, set a timetable, publish, see each video land in its own account; screenshots at desktop and phone width.
- [ ] Write the Spanish guide: deploy on Cloudflare, create the Meta app, add accounts as testers, connect.
- [ ] Commit and push.
