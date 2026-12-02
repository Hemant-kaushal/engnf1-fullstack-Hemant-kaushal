import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { withTransaction } from "@/lib/db";
import { ApiError, handleApiError, isValidUuid } from "@/lib/errors";
import { mapBookingRow } from "@/lib/mappers";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, context: RouteContext) {
  try {
    await requireAdmin(req);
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
      if (new Date(row.start_time as string | Date).getTime() <= Date.now()) {
        throw new ApiError(
          409,
          "CONFLICT",
          "Cannot approve a booking whose startTime has already passed"
        );
      }

      if (row.status !== "PENDING") {
        throw new ApiError(
          409,
          "CONFLICT",
          `Cannot approve booking in ${String(row.status)} status`
        );
      }

      const updRes = await client.query(
        `UPDATE bookings
         SET status = 'APPROVED'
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
