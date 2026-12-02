import { NextRequest, NextResponse } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { withTransaction } from "@/lib/db";
import { ApiError, handleApiError, isValidUuid } from "@/lib/errors";
import { mapBookingRow } from "@/lib/mappers";
import { rejectBookingSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ id: string }> };

export async function PATCH(req: NextRequest, context: RouteContext) {
  try {
    await requireAdmin(req);
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new ApiError(404, "NOT_FOUND", "Booking not found");
    }

    const existsRes = await withTransaction(async (client) => {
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

      const rawBody = await req.json();
      const { note } = rejectBookingSchema.parse(rawBody);

      const row = existingRes.rows[0];
      if (new Date(row.start_time as string | Date).getTime() <= Date.now()) {
        throw new ApiError(
          409,
          "CONFLICT",
          "Cannot reject a booking whose startTime has already passed"
        );
      }

      if (row.status !== "PENDING") {
        throw new ApiError(
          409,
          "CONFLICT",
          `Cannot reject booking in ${String(row.status)} status`
        );
      }

      const updRes = await client.query(
        `UPDATE bookings
         SET status = 'REJECTED', decision_note = $1
         WHERE id = $2
         RETURNING id, resource_id, user_id, ticket_id, start_time, end_time,
                   purpose, status, decision_note, created_at`,
        [note, id]
      );
      return mapBookingRow(updRes.rows[0]);
    });

    return NextResponse.json(existsRes, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
