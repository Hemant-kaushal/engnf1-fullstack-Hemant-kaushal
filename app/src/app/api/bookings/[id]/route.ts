import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { query } from "@/lib/db";
import { ApiError, handleApiError, isValidUuid } from "@/lib/errors";
import { mapBookingRow } from "@/lib/mappers";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuth(req);
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new ApiError(404, "NOT_FOUND", "Booking not found");
    }

    const res = await query(
      `SELECT b.id, b.resource_id, b.user_id, b.ticket_id, b.start_time, b.end_time,
              b.purpose, b.status, b.decision_note, b.created_at,
              r.name AS resource_name, r.type AS resource_type
       FROM bookings b
       JOIN resources r ON r.id = b.resource_id
       WHERE b.id = $1
       LIMIT 1`,
      [id]
    );
    if (res.rowCount === 0) {
      throw new ApiError(404, "NOT_FOUND", "Booking not found");
    }

    const booking = mapBookingRow(res.rows[0]);
    if (user.role !== "ADMIN" && booking.userId !== user.id) {
      throw new ApiError(
        403,
        "FORBIDDEN",
        "You can only view your own bookings"
      );
    }

    return NextResponse.json(booking, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
