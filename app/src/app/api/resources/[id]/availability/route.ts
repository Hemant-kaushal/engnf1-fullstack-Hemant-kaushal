import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { query } from "@/lib/db";
import { ApiError, handleApiError, isValidUuid } from "@/lib/errors";
import { parseIsoTimestamp } from "@/lib/validation";

type RouteContext = { params: Promise<{ id: string }> };

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export async function GET(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuth(req);
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new ApiError(404, "NOT_FOUND", "Resource not found");
    }

    const resCheck = await query<{ id: string; is_active: boolean }>(
      "SELECT id, is_active FROM resources WHERE id = $1 LIMIT 1",
      [id]
    );
    if (resCheck.rowCount === 0) {
      throw new ApiError(404, "NOT_FOUND", "Resource not found");
    }
    if (user.role !== "ADMIN" && !resCheck.rows[0].is_active) {
      throw new ApiError(404, "NOT_FOUND", "Resource not found");
    }

    const sp = req.nextUrl.searchParams;
    const fromRaw = sp.get("from");
    const toRaw = sp.get("to");
    if (!fromRaw || !toRaw) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Both from and to ISO UTC query parameters are required"
      );
    }

    const fromDate = parseIsoTimestamp(fromRaw, "from");
    const toDate = parseIsoTimestamp(toRaw, "to");
    const diffMs = toDate.getTime() - fromDate.getTime();
    if (diffMs <= 0) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "to timestamp must be strictly after from timestamp"
      );
    }
    if (diffMs > SEVEN_DAYS_MS) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "Availability query range cannot exceed 7 days"
      );
    }

    const slotsRes = await query<{
      start_time: Date | string;
      end_time: Date | string;
      status: string;
    }>(
      `SELECT start_time, end_time, status
       FROM bookings
       WHERE resource_id = $1
         AND status IN ('PENDING', 'APPROVED')
         AND start_time < $2
         AND end_time > $3
       ORDER BY start_time ASC`,
      [id, toDate.toISOString(), fromDate.toISOString()]
    );

    return NextResponse.json(
      {
        resourceId: id,
        from: fromDate.toISOString(),
        to: toDate.toISOString(),
        bookings: slotsRes.rows.map((row) => ({
          startTime: new Date(row.start_time).toISOString(),
          endTime: new Date(row.end_time).toISOString(),
          status: row.status,
        })),
      },
      { status: 200 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}
