import { NextRequest } from "next/server";
import { requireAuth } from "@/lib/auth";
import { query } from "@/lib/db";
import { ApiError, handleApiError, paginatedResponse } from "@/lib/errors";
import { mapTicketRow } from "@/lib/mappers";
import {
  escapeLikePattern,
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
} from "@/lib/triage";
import { parsePagination } from "@/lib/validation";

export async function GET(req: NextRequest) {
  try {
    await requireAuth(req);
    const sp = req.nextUrl.searchParams;

    const status = sp.get("status");
    const category = sp.get("category");
    const priority = sp.get("priority");
    const q = sp.get("q");

    const { page, limit, offset } = parsePagination(sp, 10, 500);

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (status !== null && status !== "") {
      if (!TICKET_STATUSES.includes(status as (typeof TICKET_STATUSES)[number])) {
        throw new ApiError(400, "VALIDATION_ERROR", `Invalid status filter: ${status}`);
      }
      params.push(status);
      conditions.push(`status = $${params.length}`);
    }

    if (category !== null && category !== "") {
      if (
        !TICKET_CATEGORIES.includes(
          category as (typeof TICKET_CATEGORIES)[number]
        )
      ) {
        throw new ApiError(
          400,
          "VALIDATION_ERROR",
          `Invalid category filter: ${category}`
        );
      }
      params.push(category);
      conditions.push(`category = $${params.length}`);
    }

    if (priority !== null && priority !== "") {
      if (
        !TICKET_PRIORITIES.includes(
          priority as (typeof TICKET_PRIORITIES)[number]
        )
      ) {
        throw new ApiError(
          400,
          "VALIDATION_ERROR",
          `Invalid priority filter: ${priority}`
        );
      }
      params.push(priority);
      conditions.push(`priority = $${params.length}`);
    }

    if (q !== null && q.trim() !== "") {
      const escaped = `%${escapeLikePattern(q.trim())}%`;
      params.push(escaped);
      conditions.push(
        `(subject ILIKE $${params.length} ESCAPE '\\' OR body ILIKE $${params.length} ESCAPE '\\')`
      );
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const listParams = [...params, limit, offset];
    const [countRes, dataRes] = await Promise.all([
      query<{ count: string }>(
        `SELECT COUNT(*)::text AS count FROM tickets ${whereClause}`,
        params
      ),
      query(
        `SELECT id, external_id, subject, body, auto_category, category,
                is_human_override, priority, status, assignee_id, is_reviewed,
                created_at, updated_at
         FROM tickets
         ${whereClause}
         ORDER BY created_at DESC, id DESC
         LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
        listParams
      ),
    ]);
    const total = Number(countRes.rows[0].count);

    return paginatedResponse(
      dataRes.rows.map(mapTicketRow),
      page,
      limit,
      total
    );
  } catch (err) {
    return handleApiError(err);
  }
}
