import { NextRequest, NextResponse } from "next/server";
import { requireAdmin, requireAuth } from "@/lib/auth";
import { query } from "@/lib/db";
import { ApiError, handleApiError, isValidUuid } from "@/lib/errors";
import { mapResourceRow } from "@/lib/mappers";
import { patchResourceSchema } from "@/lib/validation";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuth(req);
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new ApiError(404, "NOT_FOUND", "Resource not found");
    }

    const res = await query(
      `SELECT id, name, type, capacity, description, is_active, created_at
       FROM resources WHERE id = $1 LIMIT 1`,
      [id]
    );
    if (res.rowCount === 0) {
      throw new ApiError(404, "NOT_FOUND", "Resource not found");
    }

    const resource = mapResourceRow(res.rows[0]);
    if (user.role !== "ADMIN" && !resource.isActive) {
      throw new ApiError(404, "NOT_FOUND", "Resource not found");
    }

    return NextResponse.json(resource, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest, context: RouteContext) {
  try {
    await requireAdmin(req);
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new ApiError(404, "NOT_FOUND", "Resource not found");
    }

    const existingRes = await query(
      `SELECT id, name, type, capacity, description, is_active, created_at
       FROM resources WHERE id = $1 LIMIT 1`,
      [id]
    );
    if (existingRes.rowCount === 0) {
      throw new ApiError(404, "NOT_FOUND", "Resource not found");
    }

    const body = await req.json();
    const updates = patchResourceSchema.parse(body);

    const existing = existingRes.rows[0];
    const nextName = updates.name ?? String(existing.name);
    const nextType = updates.type ?? String(existing.type);
    const nextCapacity = updates.capacity ?? Number(existing.capacity);
    const nextDescription =
      updates.description !== undefined
        ? updates.description
        : (existing.description as string | null);
    const nextIsActive =
      updates.isActive !== undefined
        ? updates.isActive
        : Boolean(existing.is_active);

    if (updates.name !== undefined) {
      const dup = await query(
        "SELECT id FROM resources WHERE LOWER(name) = LOWER($1) AND id <> $2 LIMIT 1",
        [nextName, id]
      );
      if (dup.rowCount && dup.rowCount > 0) {
        throw new ApiError(
          409,
          "CONFLICT",
          "A resource with this name already exists"
        );
      }
    }

    try {
      const upd = await query(
        `UPDATE resources
         SET name = $1, type = $2, capacity = $3, description = $4, is_active = $5
         WHERE id = $6
         RETURNING id, name, type, capacity, description, is_active, created_at`,
        [nextName, nextType, nextCapacity, nextDescription, nextIsActive, id]
      );
      return NextResponse.json(mapResourceRow(upd.rows[0]), { status: 200 });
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
