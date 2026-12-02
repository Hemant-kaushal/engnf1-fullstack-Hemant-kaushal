import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, requireAuth } from "@/lib/auth";
import { query } from "@/lib/db";
import { ApiError, handleApiError, paginatedResponse } from "@/lib/errors";
import { mapResourceRow } from "@/lib/mappers";
import { escapeLikePattern } from "@/lib/triage";
import { createResourceSchema, parsePagination } from "@/lib/validation";

const VALID_TYPES = ["ROOM", "LAB", "EQUIPMENT"] as const;

export async function GET(req: NextRequest) {
  try {
    const user = await requireAuth(req);
    const sp = req.nextUrl.searchParams;

    const search = sp.get("search");
    const type = sp.get("type");
    const minCapacityRaw = sp.get("minCapacity");
    const { page, limit, offset } = parsePagination(sp, 10, 100);

    const conditions: string[] = [];
    const params: unknown[] = [];

    if (user.role !== "ADMIN") {
      conditions.push("is_active = TRUE");
    }

    if (type !== null && type !== "") {
      if (!VALID_TYPES.includes(type as (typeof VALID_TYPES)[number])) {
        throw new ApiError(400, "VALIDATION_ERROR", `Invalid resource type: ${type}`);
      }
      params.push(type);
      conditions.push(`type = $${params.length}`);
    }

    if (minCapacityRaw !== null && minCapacityRaw !== "") {
      if (!/^\d+$/.test(minCapacityRaw) || Number(minCapacityRaw) < 1) {
        throw new ApiError(
          400,
          "VALIDATION_ERROR",
          "minCapacity must be a positive integer"
        );
      }
      params.push(Number(minCapacityRaw));
      conditions.push(`capacity >= $${params.length}`);
    }

    if (search !== null && search.trim() !== "") {
      const escaped = `%${escapeLikePattern(search.trim())}%`;
      params.push(escaped);
      conditions.push(
        `(name ILIKE $${params.length} ESCAPE '\\' OR COALESCE(description, '') ILIKE $${params.length} ESCAPE '\\')`
      );
    }

    const whereClause =
      conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    const countRes = await query<{ count: string }>(
      `SELECT COUNT(*)::text AS count FROM resources ${whereClause}`,
      params
    );
    const total = Number(countRes.rows[0].count);

    const listParams = [...params, limit, offset];
    const dataRes = await query(
      `SELECT id, name, type, capacity, description, is_active, created_at
       FROM resources
       ${whereClause}
       ORDER BY name ASC, id ASC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length}`,
      listParams
    );

    return paginatedResponse(
      dataRes.rows.map(mapResourceRow),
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
    await requireAdmin(req);
    const body = await req.json();
    const { name, type, capacity, description } = createResourceSchema.parse(body);

    const existing = await query(
      "SELECT id FROM resources WHERE LOWER(name) = LOWER($1) LIMIT 1",
      [name]
    );
    if (existing.rowCount && existing.rowCount > 0) {
      throw new ApiError(
        409,
        "CONFLICT",
        "A resource with this name already exists"
      );
    }

    try {
      const ins = await query(
        `INSERT INTO resources (name, type, capacity, description)
         VALUES ($1, $2, $3, $4)
         RETURNING id, name, type, capacity, description, is_active, created_at`,
        [name, type, capacity, description ?? null]
      );
      return NextResponse.json(mapResourceRow(ins.rows[0]), { status: 201 });
    } catch (dbErr: unknown) {
      if (
        typeof dbErr === "object" &&
        dbErr !== null &&
        "code" in dbErr &&
        (dbErr as { code?: string }).code === "23505"
      ) {
        throw new ApiError(
          409,
          "CONFLICT",
          "A resource with this name already exists"
        );
      }
      throw dbErr;
    }
  } catch (err) {
    return handleApiError(err);
  }
}
