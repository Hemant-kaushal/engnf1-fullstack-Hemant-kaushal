import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { query } from "@/lib/db";
import { handleApiError } from "@/lib/errors";
import {
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
} from "@/lib/triage";

export async function GET(req: NextRequest) {
  try {
    await requireAuth(req);

    const [catRes, priRes, statusRes, summaryRes] = await Promise.all([
      query<{ category: string; count: string }>(
        "SELECT category, COUNT(*)::text AS count FROM tickets GROUP BY category"
      ),
      query<{ priority: string; count: string }>(
        "SELECT priority, COUNT(*)::text AS count FROM tickets GROUP BY priority"
      ),
      query<{ status: string; count: string }>(
        "SELECT status, COUNT(*)::text AS count FROM tickets GROUP BY status"
      ),
      query<{ total: string; reviewed: string; agreed: string }>(
        `SELECT
           COUNT(*)::text AS total,
           COUNT(*) FILTER (WHERE is_reviewed = TRUE)::text AS reviewed,
           COUNT(*) FILTER (WHERE category = auto_category)::text AS agreed
         FROM tickets`
      ),
    ]);

    const byCategory = Object.fromEntries(
      TICKET_CATEGORIES.map((c) => [c, 0])
    ) as Record<(typeof TICKET_CATEGORIES)[number], number>;
    for (const row of catRes.rows) {
      if (row.category in byCategory) {
        byCategory[row.category as keyof typeof byCategory] = Number(row.count);
      }
    }

    const byPriority = Object.fromEntries(
      TICKET_PRIORITIES.map((p) => [p, 0])
    ) as Record<(typeof TICKET_PRIORITIES)[number], number>;
    for (const row of priRes.rows) {
      if (row.priority in byPriority) {
        byPriority[row.priority as keyof typeof byPriority] = Number(row.count);
      }
    }

    const byStatus = Object.fromEntries(
      TICKET_STATUSES.map((s) => [s, 0])
    ) as Record<(typeof TICKET_STATUSES)[number], number>;
    for (const row of statusRes.rows) {
      if (row.status in byStatus) {
        byStatus[row.status as keyof typeof byStatus] = Number(row.count);
      }
    }

    const total = Number(summaryRes.rows[0].total);
    const reviewedCount = Number(summaryRes.rows[0].reviewed);
    const agreed = Number(summaryRes.rows[0].agreed);
    const modelAgreementRate =
      total === 0 ? 0 : Math.round((agreed / total) * 1000) / 10;

    return NextResponse.json(
      {
        byCategory,
        byPriority,
        byStatus,
        reviewedCount,
        modelAgreementRate,
      },
      { status: 200 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
