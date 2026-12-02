# AI Usage Declaration (`AI_USAGE.md`)

## AI Tools Used
- **Antigravity (Gemini AI Coding Assistant):** Used during the assessment build to:
  1. Structure the Next.js App Router monorepo layout (`app/`) and TypeScript DTO/mapper layer (`app/src/lib/mappers.ts`).
  2. Draft PostgreSQL DDL including the `btree_gist` exclusion constraint (`app/src/db/schema.sql`) and Zod input validation schemas (`app/src/lib/validation.ts`).
  3. Scaffold the responsive Tailwind UI components, Optimistic UI state rollback handler (`app/src/app/page.tsx`), and end-to-end verification + benchmark script (`app/src/scripts/verify-and-bench.ts`).

## Verification & Manual Overrides
Every generated file was built, migrated, seeded, and verified locally against Neon PostgreSQL (`npm run build`, `npm run db:migrate`, `npm run db:seed`, and `npx tsx src/scripts/verify-and-bench.ts`).

### Notable Instance Where an AI Suggestion Was Overridden / Fixed
1. **Seeded User Booking Conflict (`app/src/db/seed.ts`):** The initial seed design placed sample future bookings under `user@triagesync.test` (`Agent Demo`). We overrode this by assigning the 2 seeded sample bookings to a third seeded account (`ops@triagesync.test`) instead, ensuring `user@triagesync.test` starts with `0` future active bookings so evaluators testing the `B8` max-3-bookings limit as `user@triagesync.test` consistently hit `409` on the 4th booking rather than prematurely on the 3rd.
2. **Neon Serverless Cold-Start Timeout (`app/src/lib/db.ts`):** Initial verification hit `Connection terminated due to connection timeout` at `10_000 ms` during a Neon pooler cold-wake. We increased `connectionTimeoutMillis` to `25_000`, enabled TCP `keepAlive: true`, and added a pool `error` listener before re-running and passing all verification tests.
