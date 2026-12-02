import "dotenv/config";
import { hashPassword } from "../lib/auth";
import { pool, withTransaction } from "../lib/db";
import { TicketCategory, TicketPriority, TicketStatus } from "../lib/mappers";
import { classifyTicket } from "../lib/triage";

interface SeedTicketInput {
  externalId: string;
  subject: string;
  body: string;
  priorityOverride?: TicketPriority;
  categoryOverride?: TicketCategory;
  status?: TicketStatus;
  isReviewed?: boolean;
  isHumanOverride?: boolean;
  assignedToAdmin?: boolean;
}

const SEED_RESOURCES = [
  {
    name: "War Room Alpha",
    type: "ROOM",
    capacity: 12,
    description: "Primary incident triage bridge room with dual 4K wallboards.",
    isActive: true,
  },
  {
    name: "Briefing Room Beta",
    type: "ROOM",
    capacity: 8,
    description: "Quiet video conference room for customer escalation calls.",
    isActive: true,
  },
  {
    name: "Hardware Diagnostics Lab A",
    type: "LAB",
    capacity: 6,
    description: "ESD-safe workbench lab with oscilloscope and packet capture rig.",
    isActive: true,
  },
  {
    name: "Firmware Burn-In Lab B",
    type: "LAB",
    capacity: 4,
    description: "Thermal chamber and automated device regression test bench.",
    isActive: true,
  },
  {
    name: "Legacy QA Lab (Decommissioned)",
    type: "LAB",
    capacity: 4,
    description: "Currently offline for power distribution upgrade.",
    isActive: false,
  },
  {
    name: "Fluke Packet Analyzer Kit",
    type: "EQUIPMENT",
    capacity: 1,
    description: "Portable 10GbE inline tap and wire-speed packet diagnostic kit.",
    isActive: true,
  },
  {
    name: "Load Generator Rig X1",
    type: "EQUIPMENT",
    capacity: 2,
    description: "Dedicated bare-metal load replay unit for burst simulation.",
    isActive: true,
  },
  {
    name: "Spare Fiber Splicer (Maintenance)",
    type: "EQUIPMENT",
    capacity: 1,
    description: "Out for annual optical calibration.",
    isActive: false,
  },
] as const;

const SEED_TICKETS: SeedTicketInput[] = [
  {
    externalId: "seed-tkt-001",
    subject: "Duplicate invoice charge on monthly billing cycle",
    body: "Customer was charged twice for invoice #INV-9021 and requests an immediate refund.",
    status: "IN_PROGRESS",
    isReviewed: true,
  },
  {
    externalId: "seed-tkt-002",
    subject: "Production down: API gateway throwing 500 error",
    body: "Urgent crash across eu-central-1 edge nodes with unhandled exception on checkout.",
    status: "IN_PROGRESS",
    isReviewed: true,
    categoryOverride: "BUG",
    isHumanOverride: true,
  },
  {
    externalId: "seed-tkt-003",
    subject: "2FA locked out after password reset",
    body: "Account owner cannot sign in because hardware token prompt loops after password update.",
    status: "OPEN",
  },
  {
    externalId: "seed-tkt-004",
    subject: "My package has not arrived despite tracking update",
    body: "Shipping carrier marked delivery complete yesterday, but the hardware package is missing.",
    status: "OPEN",
  },
  {
    externalId: "seed-tkt-005",
    subject: "Add CSV export button to analytics dashboard",
    body: "Operations leads want scheduled weekly CSV downloads for audit reporting.",
    priorityOverride: "LOW",
    status: "OPEN",
  },
  {
    externalId: "seed-tkt-006",
    subject: "<script>alert('xss-subject')</script> Urgent payment failure",
    body: "Raw payload test: <img src=x onerror=alert('xss-body')> Payment webhook failed with 500.",
    status: "OPEN",
  },
  {
    externalId: "seed-tkt-007",
    subject: "Invoice PDF fails to render tax breakdown",
    body: "Enterprise billing contact needs corrected VAT invoice for Q4 payment reconciliation.",
    status: "RESOLVED",
    isReviewed: true,
  },
  {
    externalId: "seed-tkt-008",
    subject: "SSO login redirect loop on Safari",
    body: "Users attempting to sign in via SAML SSO hit repeated login prompts after 2FA.",
    status: "OPEN",
  },
  {
    externalId: "seed-tkt-009",
    subject: "Replacement router delivery delayed at customs",
    body: "Tracking number #TRK-4481 shows shipping hold; branch installation scheduled tomorrow.",
    status: "OPEN",
  },
  {
    externalId: "seed-tkt-010",
    subject: "Mobile app crash when uploading diagnostics",
    body: "iOS client throws null pointer exception and becomes broken on >5MB log files.",
    status: "OPEN",
  },
  {
    externalId: "seed-tkt-011",
    subject: "Dark mode theme preference per workspace",
    body: "Night-shift NOC engineers request persistent dark theme across triage dashboards.",
    priorityOverride: "LOW",
    status: "CLOSED",
    isReviewed: true,
    categoryOverride: "FEATURE_REQUEST",
    isHumanOverride: false,
  },
  {
    externalId: "seed-tkt-012",
    subject: "Refund needed for cancelled hardware lease",
    body: "Returned lab switch last week; billing portal still shows pending charge.",
    status: "OPEN",
  },
  {
    externalId: "seed-tkt-013",
    subject: "Production down: telemetry collector socket leak",
    body: "Urgent memory exhaustion after 500 error burst on telemetry ingest pods.",
    status: "IN_PROGRESS",
    isReviewed: true,
    assignedToAdmin: true,
  },
  {
    externalId: "seed-tkt-014",
    subject: "Locked out of admin console after IP change",
    body: "Security engineer cannot sign in from backup ISP; 2FA recovery code rejected.",
    status: "OPEN",
  },
  {
    externalId: "seed-tkt-015",
    subject: "Package arrived with damaged optical transceiver",
    body: "Delivery box was crushed in transit; need replacement SFP+ module shipped urgently.",
    categoryOverride: "DELIVERY",
    isHumanOverride: true,
    status: "IN_PROGRESS",
    isReviewed: true,
  },
  {
    externalId: "seed-tkt-016",
    subject: "Webhook retry exponential backoff configuration",
    body: "Allow tenants to customize webhook retry intervals from 30s to 15m.",
    priorityOverride: "LOW",
    status: "OPEN",
  },
  {
    externalId: "seed-tkt-017",
    subject: "Unexpected payment decline on corporate card",
    body: "Auto-renewal charge failed despite valid card limit; invoice overdue warning triggered.",
    status: "OPEN",
  },
  {
    externalId: "seed-tkt-018",
    subject: "Exception when filtering tickets with % and _ chars",
    body: "Support agent reported broken query error when searching special SQL characters.",
    status: "OPEN",
  },
];

async function seed() {
  console.log("Running idempotent seed for TriageSync...");

  await withTransaction(async (client) => {
    const adminHash = await hashPassword("Admin@123");
    const userHash = await hashPassword("User@123");
    const analystHash = await hashPassword("Analyst@123");

    // 1. Seed Users (idempotent via LOWER(email) lookup)
    async function upsertUser(
      name: string,
      email: string,
      passwordHash: string,
      role: "USER" | "ADMIN"
    ): Promise<string> {
      const existing = await client.query<{ id: string }>(
        "SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1",
        [email]
      );
      if (existing.rowCount && existing.rows[0]) {
        await client.query(
          "UPDATE users SET name = $1, password_hash = $2, role = $3 WHERE id = $4",
          [name, passwordHash, role, existing.rows[0].id]
        );
        return existing.rows[0].id;
      }
      const inserted = await client.query<{ id: string }>(
        "INSERT INTO users (name, email, password_hash, role) VALUES ($1, LOWER($2), $3, $4) RETURNING id",
        [name, email, passwordHash, role]
      );
      return inserted.rows[0].id;
    }

    const adminId = await upsertUser(
      "Admin Lead",
      "admin@triagesync.test",
      adminHash,
      "ADMIN"
    );
    await upsertUser("Agent Demo", "user@triagesync.test", userHash, "USER");
    const secondaryUserId = await upsertUser(
      "Ops Specialist",
      "ops@triagesync.test",
      analystHash,
      "USER"
    );

    // 2. Seed Resources (idempotent via LOWER(name))
    const resourceIds: Record<string, string> = {};
    for (const r of SEED_RESOURCES) {
      const existing = await client.query<{ id: string }>(
        "SELECT id FROM resources WHERE LOWER(name) = LOWER($1) LIMIT 1",
        [r.name]
      );
      if (existing.rowCount && existing.rows[0]) {
        resourceIds[r.name] = existing.rows[0].id;
      } else {
        const ins = await client.query<{ id: string }>(
          `INSERT INTO resources (name, type, capacity, description, is_active)
           VALUES ($1, $2, $3, $4, $5)
           RETURNING id`,
          [r.name, r.type, r.capacity, r.description, r.isActive]
        );
        resourceIds[r.name] = ins.rows[0].id;
      }
    }

    // 3. Seed Tickets (idempotent via external_id)
    const ticketIds: Record<string, string> = {};
    for (const t of SEED_TICKETS) {
      const { autoCategory, priority } = classifyTicket(t.subject, t.body);
      const finalCategory = t.categoryOverride ?? autoCategory;
      const finalPriority = t.priorityOverride ?? priority;
      const finalStatus = t.status ?? "OPEN";
      const isReviewed = t.isReviewed ?? false;
      const isHumanOverride = t.isHumanOverride ?? false;
      const assigneeId = t.assignedToAdmin ? adminId : null;

      const existing = await client.query<{ id: string }>(
        "SELECT id FROM tickets WHERE external_id = $1 LIMIT 1",
        [t.externalId]
      );
      if (existing.rowCount && existing.rows[0]) {
        ticketIds[t.externalId] = existing.rows[0].id;
      } else {
        const ins = await client.query<{ id: string }>(
          `INSERT INTO tickets (
             external_id, subject, body, auto_category, category,
             is_human_override, priority, status, assignee_id, is_reviewed
           ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
           RETURNING id`,
          [
            t.externalId,
            t.subject,
            t.body,
            autoCategory,
            finalCategory,
            isHumanOverride,
            finalPriority,
            finalStatus,
            assigneeId,
            isReviewed,
          ]
        );
        const ticketId = ins.rows[0].id;
        ticketIds[t.externalId] = ticketId;

        if (isReviewed) {
          await client.query(
            `INSERT INTO ticket_events (ticket_id, field, old_value, new_value, actor)
             VALUES ($1, 'status', 'OPEN', $2, 'admin@triagesync.test')`,
            [ticketId, finalStatus]
          );
        }
        if (isHumanOverride) {
          await client.query(
            `INSERT INTO ticket_events (ticket_id, field, old_value, new_value, actor)
             VALUES ($1, 'category', $2, $3, 'admin@triagesync.test')`,
            [ticketId, autoCategory, finalCategory]
          );
        }
      }
    }

    // 4. Seed 2 sample future bookings on secondary user (leaves user@triagesync.test at 0 active bookings)
    const tomorrowBase = new Date();
    tomorrowBase.setUTCDate(tomorrowBase.getUTCDate() + 2);
    tomorrowBase.setUTCHours(10, 0, 0, 0);

    const slot1Start = new Date(tomorrowBase.getTime());
    const slot1End = new Date(tomorrowBase.getTime() + 60 * 60_000);
    const slot2Start = new Date(tomorrowBase.getTime() + 2 * 60 * 60_000);
    const slot2End = new Date(tomorrowBase.getTime() + 3 * 60 * 60_000);

    const labId = resourceIds["Hardware Diagnostics Lab A"];
    const roomId = resourceIds["War Room Alpha"];

    const existingBookingCount = await client.query<{ count: string }>(
      "SELECT COUNT(*)::text AS count FROM bookings WHERE user_id = $1",
      [secondaryUserId]
    );
    if (Number(existingBookingCount.rows[0].count) === 0 && labId && roomId) {
      await client.query(
        `INSERT INTO bookings (resource_id, user_id, ticket_id, start_time, end_time, purpose, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'APPROVED')`,
        [
          labId,
          secondaryUserId,
          ticketIds["seed-tkt-002"] ?? null,
          slot1Start.toISOString(),
          slot1End.toISOString(),
          "Reproduce eu-central-1 gateway 500 spike on bench rig",
        ]
      );
      await client.query(
        `INSERT INTO bookings (resource_id, user_id, ticket_id, start_time, end_time, purpose, status)
         VALUES ($1, $2, $3, $4, $5, $6, 'PENDING')`,
        [
          roomId,
          secondaryUserId,
          ticketIds["seed-tkt-013"] ?? null,
          slot2Start.toISOString(),
          slot2End.toISOString(),
          "Post-incident triage review for telemetry socket leak",
        ]
      );
    }
  });

  console.log("Seed completed idempotently.");
}

seed()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
