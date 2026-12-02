import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { query } from "@/lib/db";
import { handleApiError } from "@/lib/errors";

const BOOKING_STATUSES = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
] as const;

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req);

    const [activeRes, bookingsStatusRes, topResourcesRes, ticketStatsRes] =
      await Promise.all([
        query<{ count: string }>(
          "SELECT COUNT(*)::text AS count FROM resources WHERE is_active = TRUE"
        ),
        query<{ status: string; count: string }>(
          "SELECT status, COUNT(*)::text AS count FROM bookings GROUP BY status"
        ),
        query<{
          id: string;
          name: string;
          type: string;
          booking_count: string;
        }>(
          `SELECT r.id, r.name, r.type, COUNT(b.id)::text AS booking_count
           FROM resources r
           LEFT JOIN bookings b ON b.resource_id = r.id
           GROUP BY r.id, r.name, r.type
           ORDER BY COUNT(b.id) DESC, r.name ASC
           LIMIT 3`
        ),
        query<{
          total: string;
          open_count: string;
          reviewed_count: string;
          override_count: string;
          agreed_count: string;
        }>(
          `SELECT
             COUNT(*)::text AS total,
             COUNT(*) FILTER (WHERE status = 'OPEN')::text AS open_count,
             COUNT(*) FILTER (WHERE is_reviewed = TRUE)::text AS reviewed_count,
             COUNT(*) FILTER (WHERE is_human_override = TRUE)::text AS override_count,
             COUNT(*) FILTER (WHERE category = auto_category)::text AS agreed_count
           FROM tickets`
        ),
      ]);

    const bookingsByStatus = Object.fromEntries(
      BOOKING_STATUSES.map((s) => [s, 0])
    ) as Record<(typeof BOOKING_STATUSES)[number], number>;
    for (const row of bookingsStatusRes.rows) {
      if (row.status in bookingsByStatus) {
        bookingsByStatus[row.status as keyof typeof bookingsByStatus] = Number(
          row.count
        );
      }
    }

    const t = ticketStatsRes.rows[0];
    const totalTickets = Number(t.total);
    const agreedTickets = Number(t.agreed_count);
    const modelAgreementRate =
      totalTickets === 0
        ? 0
        : Math.round((agreedTickets / totalTickets) * 1000) / 10;

    return NextResponse.json(
      {
        activeResources: Number(activeRes.rows[0].count),
        bookingsByStatus,
        topResources: topResourcesRes.rows.map((r) => ({
          id: r.id,
          name: r.name,
          type: r.type,
          bookingCount: Number(r.booking_count),
        })),
        ticketStats: {
          total: totalTickets,
          open: Number(t.open_count),
          reviewedCount: Number(t.reviewed_count),
          overrideCount: Number(t.override_count),
          modelAgreementRate,
        },
      },
      { status: 200 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
