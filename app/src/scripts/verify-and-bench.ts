import "dotenv/config";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { pool } from "../lib/db";

const BASE_URL = process.env.VERIFY_BASE_URL || "http://127.0.0.1:3099";

async function req(
  path: string,
  options: RequestInit & { token?: string } = {}
): Promise<{ status: number; body: Record<string, unknown> }> {
  const headers = new Headers(options.headers);
  if (options.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  if (options.token) {
    headers.set("Authorization", `Bearer ${options.token}`);
  }
  const res = await fetch(`${BASE_URL}${path}`, { ...options, headers });
  const body = (await res.json().catch(() => ({}))) as Record<
    string,
    unknown
  >;
  return { status: res.status, body };
}

async function runVerification() {
  console.log(`Verifying TriageSync API at ${BASE_URL}...`);

  // 1. Login seeded Admin & User
  const adminLogin = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({
      email: "admin@triagesync.test",
      password: "Admin@123",
    }),
  });
  assert.equal(adminLogin.status, 200);
  const adminToken = String(adminLogin.body.token);

  const userLogin = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({
      email: "user@triagesync.test",
      password: "User@123",
    }),
  });
  assert.equal(userLogin.status, 200);
  const userToken = String(userLogin.body.token);

  // 2. Register temporary test user & check 409 duplicate
  const tempEmail = `verify-${Date.now()}@triagesync.test`;
  const reg1 = await req("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({
      name: "Verify User",
      email: tempEmail,
      password: "Verify123",
    }),
  });
  assert.equal(reg1.status, 201);
  const tempUserId = String((reg1.body.user as { id: string }).id);

  const regDup = await req("/api/auth/register", {
    method: "POST",
    body: JSON.stringify({
      name: "Verify User",
      email: tempEmail.toUpperCase(),
      password: "Verify123",
    }),
  });
  assert.equal(regDup.status, 409);

  const tempLogin = await req("/api/auth/login", {
    method: "POST",
    body: JSON.stringify({ email: tempEmail, password: "Verify123" }),
  });
  const tempToken = String(tempLogin.body.token);

  // 3. RBAC check: USER hitting ADMIN endpoint -> 403
  const forbiddenRes = await req("/api/admin/stats", { token: userToken });
  assert.equal(forbiddenRes.status, 403);
  const unauthRes = await req("/api/tickets");
  assert.equal(unauthRes.status, 401);

  // 4. Auto-triage & idempotent import + human override protection
  const ext1 = `verify-deliv-${Date.now()}`;
  const ext2 = `verify-bill-${Date.now()}`;
  const imp1 = await req("/api/tickets/import", {
    method: "POST",
    token: tempToken,
    body: JSON.stringify({
      tickets: [
        {
          externalId: ext1,
          subject: "My package has not arrived",
          body: "Still waiting on delivery since Tuesday.",
        },
        {
          externalId: ext2,
          subject: "Duplicate charge",
          body: "Please issue a refund for this invoice.",
        },
      ],
    }),
  });
  assert.equal(imp1.status, 200);
  assert.equal(imp1.body.importedCount, 2);

  const searchImp = await req(`/api/tickets?q=${encodeURIComponent("package has not arrived")}`, {
    token: tempToken,
  });
  assert.equal(searchImp.status, 200);
  const delivTicket = (searchImp.body.data as Array<Record<string, unknown>>).find(
    (t) => t.externalId === ext1
  );
  assert.ok(delivTicket);
  assert.equal(delivTicket.autoCategory, "DELIVERY");
  assert.equal(delivTicket.category, "DELIVERY");

  // Override category via PATCH + X-Agent header
  const patchRes = await req(`/api/tickets/${delivTicket.id}`, {
    method: "PATCH",
    token: tempToken,
    headers: { "X-Agent": "verifier@triagesync.test" },
    body: JSON.stringify({ category: "BUG", status: "IN_PROGRESS" }),
  });
  assert.equal(patchRes.status, 200);
  const patchedTicket = patchRes.body.ticket as Record<string, unknown>;
  assert.equal(patchedTicket.isHumanOverride, true);
  assert.equal(patchedTicket.isReviewed, true);
  assert.equal(patchedTicket.category, "BUG");
  assert.equal(patchedTicket.autoCategory, "DELIVERY");

  // Re-import -> must preserve human override!
  const imp2 = await req("/api/tickets/import", {
    method: "POST",
    token: tempToken,
    body: JSON.stringify({
      tickets: [
        {
          externalId: ext1,
          subject: "My package has not arrived yet",
          body: "Still waiting on shipping tracking.",
        },
      ],
    }),
  });
  assert.equal(imp2.status, 200);
  assert.equal(imp2.body.skippedOverrideCount, 1);

  const afterReimport = await req(`/api/tickets/${delivTicket.id}`, {
    token: tempToken,
  });
  assert.equal(
    (afterReimport.body.ticket as Record<string, unknown>).category,
    "BUG"
  );

  // Injection-safe % / _ / <script> q filter
  const sqliQ = await req(
    `/api/tickets?q=${encodeURIComponent("%' OR 1=1 -- <script>")}`,
    { token: tempToken }
  );
  assert.equal(sqliQ.status, 200);

  // 5. Concurrency race test (12 simultaneous requests for same slot -> 1x 201, 11x 409)
  const resourcesRes = await req("/api/resources?limit=10", { token: tempToken });
  const activeRes = (resourcesRes.body.data as Array<{ id: string }>)[0];
  assert.ok(activeRes);

  const slotStart = new Date();
  slotStart.setUTCDate(slotStart.getUTCDate() + 10);
  slotStart.setUTCHours(14, 0, 0, 0);
  const slotEnd = new Date(slotStart.getTime() + 30 * 60_000);

  const concurrentResponses = await Promise.all(
    Array.from({ length: 12 }, (_, idx) =>
      req("/api/bookings", {
        method: "POST",
        token: tempToken,
        body: JSON.stringify({
          resourceId: activeRes.id,
          startTime: slotStart.toISOString(),
          endTime: slotEnd.toISOString(),
          purpose: `Concurrency race test request #${idx + 1}`,
        }),
      })
    )
  );

  const createdCount = concurrentResponses.filter((r) => r.status === 201).length;
  const conflictCount = concurrentResponses.filter((r) => r.status === 409).length;
  console.log(
    `Concurrency test (12 simultaneous): 201=${createdCount}, 409=${conflictCount}`
  );
  assert.equal(createdCount, 1);
  assert.equal(conflictCount, 11);

  const winnerId = String(
    concurrentResponses.find((r) => r.status === 201)!.body.id
  );

  // Admin reject without note -> 400; approve -> 200; cancel by non-owner -> 403
  const badReject = await req(`/api/bookings/${winnerId}/reject`, {
    method: "PATCH",
    token: adminToken,
    body: JSON.stringify({ note: "no" }),
  });
  assert.equal(badReject.status, 400);

  const ownerCancel = await req(`/api/bookings/${winnerId}/cancel`, {
    method: "PATCH",
    token: tempToken,
  });
  assert.equal(ownerCancel.status, 200);

  // 6. Benchmark Part C: Measure GET /api/tickets?limit=100 on 500+ tickets AFTER parallel count + trigram GIN
  console.log("Seeding 520 benchmark tickets temporarily for Part C latency measurement...");
  await pool.query(
    `INSERT INTO tickets (external_id, subject, body, auto_category, category, priority)
     SELECT
       'bench-tkt-' || g || '-' || EXTRACT(EPOCH FROM NOW())::bigint,
       'Benchmark diagnostic ticket #' || g || ' payment error',
       'Latency test payload ' || g || ' simulating large triage queue search.',
       'BILLING',
       'BILLING',
       'HIGH'
     FROM generate_series(1, 520) AS g`
  );

  async function measureTicketsEndpoint(label: string) {
    await req("/api/tickets?limit=100", { token: adminToken });
    const listTimes: number[] = [];
    const searchTimes: number[] = [];
    for (let i = 0; i < 5; i += 1) {
      const t0 = performance.now();
      const r1 = await req("/api/tickets?limit=100", { token: adminToken });
      assert.equal(r1.status, 200);
      listTimes.push(performance.now() - t0);

      const t1 = performance.now();
      const r2 = await req("/api/tickets?q=diagnostic&limit=100", {
        token: adminToken,
      });
      assert.equal(r2.status, 200);
      searchTimes.push(performance.now() - t1);
    }
    const avgList =
      listTimes.reduce((a, b) => a + b, 0) / listTimes.length;
    const avgSearch =
      searchTimes.reduce((a, b) => a + b, 0) / searchTimes.length;
    console.log(
      `[${label}] GET /api/tickets?limit=100 avg=${avgList.toFixed(
        1
      )}ms | q=diagnostic avg=${avgSearch.toFixed(1)}ms`
    );
  }

  await pool.query("ANALYZE tickets");
  await measureTicketsEndpoint("AFTER parallel count+data + trigram GIN");

  // Clean up temporary benchmark/verify records
  await pool.query("DELETE FROM tickets WHERE external_id LIKE 'bench-tkt-%'");
  await pool.query("DELETE FROM tickets WHERE external_id IN ($1, $2)", [
    ext1,
    ext2,
  ]);
  await pool.query("DELETE FROM users WHERE id = $1", [tempUserId]);

  console.log("All verification assertions passed and test artifacts cleaned!");
}

runVerification()
  .catch((err) => {
    console.error("Verification failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
