import { NextRequest, NextResponse } from "next/server";
import { hashPassword } from "@/lib/auth";
import { query } from "@/lib/db";
import { ApiError, handleApiError } from "@/lib/errors";
import { mapUserRow } from "@/lib/mappers";
import { registerSchema } from "@/lib/validation";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { name, email, password } = registerSchema.parse(body);

    const existing = await query(
      "SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1",
      [email]
    );
    if (existing.rowCount && existing.rowCount > 0) {
      throw new ApiError(409, "CONFLICT", "An account with this email already exists");
    }

    const passwordHash = await hashPassword(password);
    try {
      const inserted = await query(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, LOWER($2), $3, 'USER')
         RETURNING id, name, email, role, created_at`,
        [name, email, passwordHash]
      );
      return NextResponse.json(
        { user: mapUserRow(inserted.rows[0]) },
        { status: 201 }
      );
    } catch (dbErr: unknown) {
      if (
        typeof dbErr === "object" &&
        dbErr !== null &&
        "code" in dbErr &&
        (dbErr as { code?: string }).code === "23505"
      ) {
        throw new ApiError(409, "CONFLICT", "An account with this email already exists");
      }
      throw dbErr;
    }
  } catch (err) {
    return handleApiError(err);
  }
}
