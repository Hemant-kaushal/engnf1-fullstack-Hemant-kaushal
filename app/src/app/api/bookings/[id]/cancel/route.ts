import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { withTransaction } from "@/lib/db";
import { ApiError, handleApiError, isValidUuid } from "@/lib/errors";
import { mapBookingRow } from "@/lib/mappers";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuth(req);
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new ApiError(404, "NOT_FOUND", "Booking not found");
    }

    const updated = await withTransaction(async (client) => {
      const existingRes = await client.query(
        `SELECT id, resource_id, user_id, ticket_id, start_time, end_time,
                purpose, status, decision_note, created_at
         FROM bookings
         WHERE id = $1
         FOR UPDATE`,
        [id]
      );
      if (existingRes.rowCount === 0) {
        throw new ApiError(404, "NOT_FOUND", "Booking not found");
      }

      const row = existingRes.rows[0];
      if (String(row.user_id) !== user.id) {
        throw new ApiError(
          403,
          "FORBIDDEN",
          "Only the booking owner can cancel this booking"
        );
      }

      if (new Date(row.start_time as string | Date).getTime() <= Date.now()) {
        throw new ApiError(
          409,
          "CONFLICT",
          "Past or already-started bookings cannot be cancelled"
        );
      }

      if (row.status !== "PENDING" && row.status !== "APPROVED") {
        throw new ApiError(
          409,
          "CONFLICT",
          `Cannot cancel booking in ${String(row.status)} status`
        );
      }

      const updRes = await client.query(
        `UPDATE bookings
         SET status = 'CANCELLED'
         WHERE id = $1
         RETURNING id, resource_id, user_id, ticket_id, start_time, end_time,
                   purpose, status, decision_note, created_at`,
        [id]
      );
      return mapBookingRow(updRes.rows[0]);
    });

    return NextResponse.json(updated, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
