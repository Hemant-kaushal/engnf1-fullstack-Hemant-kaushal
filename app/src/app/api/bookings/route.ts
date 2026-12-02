import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, requireAuth } from "@/lib/auth";
import { query, withTransaction } from "@/lib/db";
import {
  ApiError,
  handleApiError,
  isValidUuid,
  paginatedResponse,
} from "@/lib/errors";
import { mapBookingRow } from "@/lib/mappers";
import {
  createBookingSchema,
  parseIsoTimestamp,
  parsePagination,
  validateBookingWindow,
} from "@/lib/validation";

const VALID_BOOKING_STATUSES = [
  "PENDING",
  "APPROVED",
  "REJECTED",
  "CANCELLED",
] as const;

export async function GET(req: NextRequest) {
  try {
    await requireAdmin(req);
    const sp = req.nextUrl.searchParams;

    const status = sp.get("status");
    const resourceId = sp.get("resourceId");
    const fromRaw = sp.get("from");
    const toRaw = sp.get("to");
    const { page, limit, offset } = parsePagination(sp, 10, 100);

    const conditions: string[] = [];
    const params: unknown[] = [];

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

    if (resourceId !== null && resourceId !== "") {
      if (!isValidUuid(resourceId)) {
        throw new ApiError(
          400,
          "VALIDATION_ERROR",
          "resourceId must be a valid UUID"
        );
      }
      params.push(resourceId);
      conditions.push(`b.resource_id = $${params.length}`);
    }

    let fromDate: Date | null = null;
    let toDate: Date | null = null;
    if (fromRaw !== null && fromRaw !== "") {
      fromDate = parseIsoTimestamp(fromRaw, "from");
    }
    if (toRaw !== null && toRaw !== "") {
      toDate = parseIsoTimestamp(toRaw, "to");
    }
    if (fromDate && toDate && toDate.getTime() <= fromDate.getTime()) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "to timestamp must be strictly after from timestamp"
      );
    }
    if (toDate) {
      params.push(toDate.toISOString());
      conditions.push(`b.start_time < $${params.length}`);
    }
    if (fromDate) {
      params.push(fromDate.toISOString());
      conditions.push(`b.end_time > $${params.length}`);
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const countRes = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM bookings b ${whereClause}`,
      params
    );
    const total = Number(countRes.rows[0].count);

    const listParams = [...params, limit, offset];
    const dataRes = await query(
      `SELECT b.id, b.resource_id, b.user_id, b.ticket_id, b.start_time, b.end_time,
              b.purpose, b.status, b.decision_note, b.created_at,
              r.name AS resource_name, r.type AS resource_type,
              u.name AS user_name, u.email AS user_email
       FROM bookings b
       JOIN resources r ON r.id = b.resource_id
       JOIN users u ON u.id = b.user_id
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

export async function POST(req: NextRequest) {
  try {
    const user = await requireAuth(req);
    const rawBody = await req.json();
    const parsed = createBookingSchema.parse(rawBody);
    const { start, end } = validateBookingWindow(
      parsed.startTime,
      parsed.endTime
    );

    const booking = await withTransaction(async (client) => {
      // Strict lock order: users -> resources -> bookings prevents deadlocks
      await client.query("SELECT id FROM users WHERE id = $1 FOR UPDATE", [
        user.id,
      ]);

      const resourceRes = await client.query<{
        id: string;
        is_active: boolean;
      }>(
        "SELECT id, is_active FROM resources WHERE id = $1 FOR UPDATE",
        [parsed.resourceId]
      );
      if (resourceRes.rowCount === 0) {
        throw new ApiError(404, "NOT_FOUND", "Resource not found");
      }

      if (parsed.ticketId) {
        const ticketRes = await client.query(
          "SELECT id FROM tickets WHERE id = $1 LIMIT 1",
          [parsed.ticketId]
        );
        if (ticketRes.rowCount === 0) {
          throw new ApiError(404, "NOT_FOUND", "Referenced ticket not found");
        }
      }

      if (!resourceRes.rows[0].is_active) {
        throw new ApiError(
          409,
          "CONFLICT",
          "Bookings are only allowed on active resources"
        );
      }

      const activeCountRes = await client.query<{ count: string }>(
        `SELECT COUNT(*)::text AS count
         FROM bookings
         WHERE user_id = $1
           AND status IN ('PENDING', 'APPROVED')
           AND start_time > NOW()`,
        [user.id]
      );
      if (Number(activeCountRes.rows[0].count) >= 3) {
        throw new ApiError(
          409,
          "CONFLICT",
          "Maximum of 3 future PENDING or APPROVED bookings per user reached"
        );
      }

      const overlapRes = await client.query(
        `SELECT id
         FROM bookings
         WHERE resource_id = $1
           AND status IN ('PENDING', 'APPROVED')
           AND start_time < $2
           AND end_time > $3
         LIMIT 1`,
        [parsed.resourceId, end.toISOString(), start.toISOString()]
      );
      if (overlapRes.rowCount && overlapRes.rowCount > 0) {
        throw new ApiError(
          409,
          "CONFLICT",
          "Requested time slot overlaps with an existing booking"
        );
      }

      try {
        const ins = await client.query(
          `INSERT INTO bookings (
             resource_id, user_id, ticket_id, start_time, end_time, purpose, status
           ) VALUES ($1, $2, $3, $4, $5, $6, 'PENDING')
           RETURNING id, resource_id, user_id, ticket_id, start_time, end_time,
                     purpose, status, decision_note, created_at`,
          [
            parsed.resourceId,
            user.id,
            parsed.ticketId ?? null,
            start.toISOString(),
            end.toISOString(),
            parsed.purpose,
          ]
        );
        return mapBookingRow(ins.rows[0]);
      } catch (dbErr: unknown) {
        if (
          typeof dbErr === "object" &&
          dbErr !== null &&
          "code" in dbErr &&
          (dbErr as { code?: string }).code === "23P01"
        ) {
          throw new ApiError(
            409,
            "CONFLICT",
            "Requested time slot overlaps with an existing booking"
          );
        }
        throw dbErr;
      }
    });

    return NextResponse.json(booking, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
