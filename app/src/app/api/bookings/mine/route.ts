import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { query } from "@/lib/db";
import { ApiError, handleApiError, paginatedResponse } from "@/lib/errors";
import { mapBookingRow } from "@/lib/mappers";
import { parsePagination } from "@/lib/validation";

const VALID_BOOKING_STATUSES = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
] as const;

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuth(req);
    const sp = req.nextUrl.searchParams;

    const status = sp.get("status");
    const { page, limit, offset } = parsePagination(sp, 10, 100);

    const conditions: string[] = ["b.user_id = $1"];
    const params: unknown[] = [user.id];

    if (status !== null && status !== "") {
      if (
        !VALID_BOOKING_STATUSES.includes(
          status as (typeof VALID_BOOKING_STATUSES)[number]
        )
      ) {
        throw new ApiError(
          400,
          "VALIDATION_ERROR",
          `Invalid booking status: ${status}`
        );
      }
      params.push(status);
      conditions.push(`b.status = $${params.length}`);
    }

    const whereClause = `WHERE ${conditions.join(" AND ")}`;

    const countRes = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM bookings b ${whereClause}`,
      params
    );
    const total = Number(countRes.rows[0].count);

    const listParams = [...params, limit, offset];
    const dataRes = await query(
      `SELECT b.id, b.resource_id, b.user_id, b.ticket_id, b.start_time, b.end_time,
              b.purpose, b.status, b.decision_note, b.created_at,
              r.name AS resource_name, r.type AS resource_type
       FROM bookings b
       JOIN resources r ON r.id = b.resource_id
       ${whereClause}
       ORDER BY b.created_at DESC, b.id DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    return paginatedResponse(
      dataRes.rows.map(mapBookingRow),
      page,
      limit,
      total
    );
  } catch (err) {
    return handleApiError(err);
  }
}
