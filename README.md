# TriageSync — Support Triage & SlotSync Resource Booking

## 1. Overview
**TriageSync** is a full-stack support ticket auto-triage, immutable audit trail, and race-safe 30-minute resource-slot scheduling platform built from scratch for the ENGN-F1 Full Stack Assessment.

Core capabilities:
- **Deterministic Auto-Triage & Idempotent Feed Import** (`POST /api/tickets/import`) with human-override protection.
- **Agent Review & Audit Trail** (`PATCH /api/tickets/:id`) with `ticket_events` logging, Optimistic UI updates + automatic rollback on server error, and XSS-safe rendering.
- **Race-Safe SlotSync Resource Booking** (`POST /api/bookings`) backed by PostgreSQL `btree_gist` exclusion constraints and transaction locking to guarantee zero double-bookings under concurrent load.

---

## 2. Live Links
- **Live Web App (HTTPS):** _Deploy `app/` on Vercel and paste URL here before submission (e.g., `https://triagesync-hemant.vercel.app`)_
- **API Base URL:** `<LIVE_URL>/api`
- **Public GitHub Repository:** `https://github.com/Hemant-kaushal/engnf1-fullstack-Hemant-kaushal`

---

## 3. Seeded Credentials
| Role | Name | Email | Password |
| :--- | :--- | :--- | :--- |
| `ADMIN` | Admin Lead | `admin@triagesync.test` | `Admin@123` |
| `USER` | Agent Demo | `user@triagesync.test` | `User@123` |
| `USER` | Ops Specialist | `ops@triagesync.test` | `Analyst@123` |

*(Public `/api/auth/register` always creates `USER` accounts; `ADMIN` accounts exist only via the idempotent seed script.)*

---

## 4. Tech Stack
- **Framework:** Next.js 16.4.6 (App Router, TypeScript) — combined frontend + REST API (`app/` monorepo structure)
- **Styling & Icons:** Tailwind CSS v4, `lucide-react`
- **Database:** Hosted PostgreSQL on **Neon** (`pg` driver, raw parameterized SQL, `btree_gist` + `pg_trgm`)
- **Auth & Validation:** `bcryptjs` (cost 10), `jose` (HS256 JWT, 24h expiry), `zod`
- **Hosting:** Vercel (App + API Routes) & Neon (PostgreSQL)

---

## 5. Folder Structure
This repository uses the combined `app/` monorepo structure (with root documentation and environment templates):

```text
.
├── .env.example                 # Required environment variables (dummy values)
├── .gitignore                   # Ignores node_modules, .next, .env files
├── README.md                    # Project overview, setup, schema & API docs
├── SOLUTION.md                  # Architecture trace, concurrency, benchmarks & roadmap
├── AI_USAGE.md                  # AI assistant usage & verification log
└── app/                         # Combined Next.js App Router frontend & REST API
    ├── next.config.ts           # Security headers (nosniff, DENY, Referrer-Policy)
    ├── package.json
    └── src/
        ├── app/
        │   ├── api/             # 21 REST API route handlers (/api/*)
        │   ├── admin/           # Admin console (resources CRUD, bookings approval, analytics)
        │   ├── bookings/        # My Bookings with status filter & cancel modal
        │   ├── login/           # Login page with quick-fill demo credentials
        │   ├── register/        # Public USER registration page
        │   ├── resources/       # Resource directory & [id] 30-min slot availability + booking
        │   └── page.tsx         # Triage Queue, dynamic filters, import modal & Optimistic UI
        ├── components/          # AuthProvider & responsive Navbar
        ├── db/
        │   ├── schema.sql       # PostgreSQL DDL, constraints, and indexes
        │   ├── migrate.ts       # Schema migration runner
        │   └── seed.ts          # Idempotent seed script
        ├── lib/                 # DB pool, auth, triage classifier, validation, mappers, errors
        └── scripts/
            └── verify-and-bench.ts  # E2E API, 12-request race test & latency benchmark
```

---

## 6. Local Setup & Idempotent Seed Command

1. **Configure environment variables:**
   ```bash
   cp .env.example app/.env
   # Edit app/.env with your Neon DATABASE_URL and a strong JWT_SECRET
   ```
2. **Install dependencies:**
   ```bash
   cd app
   npm install
   ```
3. **Run PostgreSQL schema migration:**
   ```bash
   npm run db:migrate
   ```
4. **Run idempotent seed script** *(safe to run multiple times; creates zero duplicates)*:
   ```bash
   npm run db:seed
   ```
5. **Start local development or production build:**
   ```bash
   npm run dev      # http://localhost:3000
   # or:
   npm run build && npm run start
   ```
6. **Run automated E2E + 12-request concurrency verification:**
   ```bash
   npx tsx src/scripts/verify-and-bench.ts
   ```

---

## 7. Database Schema
Defined in `app/src/db/schema.sql`:
- **`users`**: `id` (UUID PK), `name`, `email` (unique `LOWER(email)`), `password_hash`, `role` (`USER | ADMIN`), `created_at`.
- **`tickets`**: `id` (UUID PK), `external_id` (unique), `subject`, `body`, `auto_category` (immutable model prediction), `category`, `is_human_override`, `priority`, `status`, `assignee_id` (FK -> `users`), `is_reviewed`, `created_at`, `updated_at`.
- **`ticket_events`**: `id` (UUID PK), `ticket_id` (FK -> `tickets`), `field` (`category | priority | status | assigneeId`), `old_value`, `new_value`, `actor`, `created_at`.
- **`resources`**: `id` (UUID PK), `name` (unique `LOWER(name)`), `type` (`ROOM | LAB | EQUIPMENT`), `capacity` (1–500), `description`, `is_active`, `created_at`.
- **`bookings`**: `id` (UUID PK), `resource_id` (FK -> `resources`), `user_id` (FK -> `users`), `ticket_id` (nullable FK -> `tickets`), `start_time`, `end_time`, `purpose`, `status` (`PENDING | APPROVED | REJECTED | CANCELLED`), `decision_note`, `created_at`, plus `EXCLUDE USING gist (resource_id WITH =, tstzrange(start_time, end_time, '[)') WITH &&) WHERE (status IN ('PENDING', 'APPROVED'))`.

---

## 8. API Summary (21 Endpoints)
All errors follow `{ error: { code, message } }`; paginated lists return `{ data, page, pageSize, total, totalPages }`.

| # | Method & Path | Access | Summary |
| :--- | :--- | :--- | :--- |
| 1 | `POST /api/auth/register` | Public | Register `USER` account (`201 { user }`, `409` duplicate email) |
| 2 | `POST /api/auth/login` | Public | Authenticate & issue 24h JWT (`200 { token, user }`) |
| 3 | `GET /api/auth/me` | Logged in | Return authenticated profile (`200 { user }`) |
| 4 | `POST /api/tickets/import` | Logged in | Idempotent auto-triage import preserving human overrides |
| 5 | `GET /api/tickets` | Logged in | Combined AND filters (`status, category, priority, q`) + pagination |
| 6 | `GET /api/tickets/:id` | Logged in | Ticket detail + `ticket_events` audit history |
| 7 | `PATCH /api/tickets/:id` | Logged in | Update fields, set human override & reviewed flag, log `ticket_events` |
| 8 | `GET /api/stats` | Logged in | Counts by category/priority/status, `reviewedCount`, `modelAgreementRate` |
| 9 | `GET /api/resources` | Logged in | Filterable resources (`search, type, minCapacity, page`), active-only for `USER` |
| 10 | `GET /api/resources/:id` | Logged in | Resource details (`404` for inactive when `USER`) |
| 11 | `POST /api/resources` | `ADMIN` | Create resource (`201`, `409` duplicate name) |
| 12 | `PATCH /api/resources/:id` | `ADMIN` | Update resource fields or toggle `isActive` |
| 13 | `GET /api/resources/:id/availability` | Logged in | Booked `PENDING`/`APPROVED` intervals in `[from, to]` (max 7d) |
| 14 | `POST /api/bookings` | Logged in | Race-safe 30-min slot booking (`201` winner, `409` conflict/limit) |
| 15 | `GET /api/bookings/mine` | Logged in | Current user's bookings with `status` filter |
| 16 | `GET /api/bookings/:id` | Owner/`ADMIN` | Single booking (`403` for non-owner `USER`) |
| 17 | `GET /api/bookings` | `ADMIN` | Filter all bookings by `status, resourceId, from, to, page` |
| 18 | `PATCH /api/bookings/:id/cancel` | Owner | Cancel future `PENDING`/`APPROVED` booking (`403` non-owner, `409` invalid) |
| 19 | `PATCH /api/bookings/:id/approve` | `ADMIN` | Approve future `PENDING` booking (`409` if past or non-`PENDING`) |
| 20 | `PATCH /api/bookings/:id/reject` | `ADMIN` | Reject future `PENDING` booking with required `note` (`5–200` chars) |
| 21 | `GET /api/admin/stats` | `ADMIN` | `activeResources`, `bookingsByStatus`, `topResources`, `ticketStats` |

---

## 9. Completed Features Checklist
- [x] Monorepo `app/` setup with `.gitignore`, `.env.example`, `README.md`, `SOLUTION.md`, `AI_USAGE.md`
- [x] Idempotent seed script (`admin@triagesync.test`, `user@triagesync.test`, 8 resources, 18 tickets including XSS payloads & reviewed tickets)
- [x] All 21 REST endpoints adhering to Section 7 status codes and error/pagination contracts
- [x] Deterministic auto-triage (`T-B1`), human-override protection (`T-B2`), `ticket_events` audit log (`T-B3`), injection-safe `ILIKE` escaping (`T-B4`)
- [x] 30-min UTC slot validation (`B1–B4`), max-3 future bookings (`B8`), atomic GiST exclusion race safety verified with 12 concurrent requests (`B6`)
- [x] Responsive UI (`375px`, `768px`, `1280px`) with instant Optimistic UI rollback on `PATCH` error, XSS-safe rendering, local timezone display, and Admin Operations console

---

## 10. Known Limitations
- **Cross-tab real-time updates:** Ticket queue and stats update immediately via Optimistic UI on edits and on filter/refresh actions rather than SSE/WebSocket push across concurrent browser sessions.
- **Per-ticket import loop:** `POST /api/tickets/import` executes row-by-row queries inside a single DB transaction (`app/src/app/api/tickets/import/route.ts`), which is fast for typical webhook batches (`<= 50` tickets) but slower over high-RTT WAN links for 250+ ticket batches.
- **Admin ticket assignee selector:** The API supports `assigneeId` updates and audit logging via `PATCH /api/tickets/:id`, while the UI drawer exposes `category`, `priority`, and `status` controls directly.
