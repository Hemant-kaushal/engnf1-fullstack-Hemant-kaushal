# TriageSync — Architecture & Engineering Solution (`SOLUTION.md`)

## Part A: System Architecture & Ticket Flow Trace

### Architecture Diagram
```text
+-------------------------------------------------------------------+
| Browser Client (React / Next.js App Router UI)                    |
|  - Local timezone display | Optimistic UI w/ snapshot rollback    |
+---------------------------------+---------------------------------+
                                  | HTTPS JSON + Bearer JWT + X-Agent
                                  v
+-------------------------------------------------------------------+
| Next.js REST API Layer (app/src/app/api/*)                        |
|  - Auth & RBAC: requireAuth() / requireAdmin() (src/lib/auth.ts)  |
|  - Validation: Zod schemas + UTC slot checks (src/lib/validation) |
|  - Classifier: classifyTicket() (src/lib/triage.ts)               |
+---------------------------------+---------------------------------+
                                  | Parameterized SQL + ACID Tx
                                  v
+-------------------------------------------------------------------+
| Neon Hosted PostgreSQL (src/lib/db.ts, src/db/schema.sql)         |
|  - users, tickets, ticket_events, resources, bookings             |
|  - EXCLUDE USING gist (resource_id, tstzrange) for slot safety    |
|  - GIN pg_trgm index on tickets (subject, body)                   |
+-------------------------------------------------------------------+
```

### Function-by-Function Trace: Imported Ticket to Dashboard
1. **Auth & Payload Parse:** `POST` handler in `app/src/app/api/tickets/import/route.ts` calls `requireAuth(req)` (`app/src/lib/auth.ts`) to verify the `Bearer` JWT via `jose` and load the caller from `users`. It then validates `{ tickets: [...] }` using `importTicketsPayloadSchema` (`app/src/lib/triage.ts`).
2. **Deterministic Classification:** Inside `withTransaction()` (`app/src/lib/db.ts`), for each unseen `externalId`, `classifyTicket(subject, body)` (`app/src/lib/triage.ts`) evaluates lowercase keyword tiers (`BILLING` → `LOGIN` → `DELIVERY` → `BUG` → `FEATURE_REQUEST`; priority `URGENT` → `HIGH` → `MEDIUM`) and inserts `auto_category` (immutable) and `category`.
3. **Dashboard Query & Stats:** When the Triage Queue (`app/src/app/page.tsx`) loads, `fetchStats()` calls `GET /api/stats` (`app/src/app/api/stats/route.ts`) and `fetchTickets()` calls `GET /api/tickets` (`app/src/app/api/tickets/route.ts`). Search string `q` is sanitized with `escapeLikePattern()` (`%`, `_`, `\` escaped) and bound via `$n` parameters.
4. **Optimistic Agent Review & Audit Trail:** Changing `category`, `priority`, or `status` in the Ticket Detail Panel invokes `handleOptimisticPatch()` (`app/src/app/page.tsx`), immediately updating React state while sending `PATCH /api/tickets/:id` (`app/src/app/api/tickets/[id]/route.ts`) with `X-Agent`. On error, `handleOptimisticPatch()` restores `prevTicket` and `prevTickets` and renders a red rollback banner. On success, the server inserts one row per changed field into `ticket_events`.

### Definition of `isReviewed`
A ticket is marked **`isReviewed = true`** when an agent takes an explicit triage action via `PATCH /api/tickets/:id`:
1. The agent changes `category` (`category !== existing.category`), **or**
2. The agent transitions `status` out of `'OPEN'` (`existing.status === 'OPEN' && nextStatus !== 'OPEN'`).
Once `isReviewed` becomes `true`, it remains `true` on subsequent updates.

---

## Part B: Concurrency (`B6`) & Idempotent Human-Override (`T-B2`) Design

### 1. Atomic Race-Safe Resource Slot Booking (`B6`)
Evaluators fire 10+ simultaneous `POST /api/bookings` requests for the exact same `(resourceId, startTime, endTime)`. To guarantee **exactly one `201`** and **`409 Conflict` for all others** with zero deadlocks or phantom locks:
- **Deterministic Lock Ordering (`app/src/app/api/bookings/route.ts`):** Every booking transaction acquires row locks in a fixed global order: `SELECT id FROM users WHERE id = $1 FOR UPDATE` → `SELECT id, is_active FROM resources WHERE id = $1 FOR UPDATE`. Locking the user first serializes concurrent requests by the same user (making the max-3 future bookings check `B8` race-free), and locking the resource serializes slot checks for that resource without deadlocks.
- **Database Exclusion Constraint (`app/src/db/schema.sql`):** Even if two independent transactions bypass application locks, PostgreSQL enforces:
  ```sql
  CONSTRAINT excl_booking_slot_overlap EXCLUDE USING gist (
      resource_id WITH =,
      tstzrange(start_time, end_time, '[)') WITH &&
  ) WHERE (status IN ('PENDING', 'APPROVED'))
  ```
  The half-open `[)` range permits back-to-back bookings (`10:00–10:30` and `10:30–11:00`) while rejecting any partial or full overlap with SQLSTATE `23P01`, which `POST /api/bookings` maps to `409 CONFLICT`.
- **Verification Result:** Running `app/src/scripts/verify-and-bench.ts` with 12 simultaneous `POST /api/bookings` calls produced `201=1, 409=11`.

### 2. Idempotent Re-Import & Human-Override Protection (`T-B2`)
- `tickets.external_id` has a `UNIQUE` index. Inside `POST /api/tickets/import` (`app/src/app/api/tickets/import/route.ts`), each item locks any existing ticket row via `SELECT ... FROM tickets WHERE external_id = $1 FOR UPDATE`.
- If `is_human_override === true`: `category` (and `auto_category`) are **never** touched by re-import—even if `subject`/`body` changed—and `skippedOverrideCount` is incremented.
- If `is_human_override === false` and `subject`/`body` changed: `classifyTicket()` updates `category` and `priority` (keeping `auto_category` immutable as the original predicted category per Section 6.2).

---

## Part C: Measure First, Then Optimise (`GET /api/tickets?limit=100` on 500+ Tickets)

We populated **520+ tickets** in Neon PostgreSQL (`ap-southeast-1`) and ran `app/src/scripts/verify-and-bench.ts` averaging 5 warm iterations against the production Next.js server (`next start`):

| Measurement Stage | `GET /api/tickets?limit=100` (avg) | `GET /api/tickets?q=diagnostic&limit=100` (avg) |
| :--- | :--- | :--- |
| **Before** (No `pg_trgm` GIN index, sequential `COUNT` + `SELECT`) | **423.1 ms** | **416.8 ms** |
| **After Step 1** (Added `pg_trgm` GIN index `idx_tickets_subject_body_trgm` + `ANALYZE`) | **406.1 ms** (-17.0 ms) | **399.4 ms** (-17.4 ms) |
| **After Step 2** (Parallelized `COUNT(*)` + `SELECT` via `Promise.all` on fresh pool) | **1092.5 ms** *(cold 2nd TLS connection)* | **1019.2 ms** |

### Key Finding & Engineering Trade-Off
- **Why measuring first mattered:** Adding the `pg_trgm` GIN index only shaved ~17 ms off end-to-end API latency (~4%) because on 520 rows, **95%+ of the 420 ms latency was network round-trip time (RTT ~135 ms/query)** between the local Next.js server and Neon in `ap-southeast-1` (`requireAuth` DB lookup → `COUNT(*)` → `SELECT`). When deploying Vercel in `sin1` (Singapore, co-located with Neon `ap-southeast-1`), each DB round-trip drops from ~135 ms to ~2–5 ms, making the `pg_trgm` index impact dominate at larger table sizes.
- **Cold-pool observation:** Switching `COUNT(*)` + `SELECT` to `Promise.all` opens a second concurrent TCP/TLS connection from `pg.Pool`; until the second connection warms up, TLS handshake + SCRAM auth to Neon added ~650 ms in the short 5-iteration benchmark.
- **Index Trade-Off:** The `idx_tickets_subject_body_trgm` (`gin_trgm_ops`) index accelerates arbitrary substring `ILIKE '%...%'` queries (`T-B4`) without sequential scans as tickets grow to 50k+, at the trade-off of **~2–3× larger index storage** and **slightly higher CPU/WAL cost on `INSERT` and `UPDATE`**.

---

## Part D: What We Would Improve With One More Day
1. **Set-Based Bulk Upsert for Ticket Imports (`app/src/app/api/tickets/import/route.ts:15-73`):** Replace the per-ticket `SELECT ... FOR UPDATE` + `INSERT`/`UPDATE` loop with a single parameterized `UNNEST` CTE + `INSERT ... ON CONFLICT (external_id) DO UPDATE ... WHERE tickets.is_human_override = FALSE` so importing 500 tickets executes in 1 DB round-trip instead of 500+.
2. **Single-Round-Trip Ticket Listing + Keyset Pagination (`app/src/app/api/tickets/route.ts:68-100`):** Combine `COUNT(*) OVER()` (or keyset cursor `(created_at, id)`) into one SQL query and cache active user metadata briefly to cut DB round-trips per page load from 3 to 1.
3. **Server-Sent Events (SSE) Live Queue Refresh (`app/src/app/page.tsx:100-140`):** Stream ticket triage updates to connected agents via SSE instead of manual/on-action refresh.
