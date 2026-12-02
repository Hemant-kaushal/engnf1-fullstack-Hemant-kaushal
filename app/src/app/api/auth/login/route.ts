import { NextRequest, NextResponse } from "next/server";
import { signAccessToken, verifyPassword } from "@/lib/auth";
import { query } from "@/lib/db";
import { ApiError, handleApiError } from "@/lib/errors";
import { mapUserRow } from "@/lib/mappers";
import { loginSchema } from "@/lib/validation";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { email, password } = loginSchema.parse(body);

    const res = await query(
      `SELECT id, name, email, password_hash, role, created_at
       FROM users
       WHERE LOWER(email) = LOWER($1)
       LIMIT 1`,
      [email]
    );
    if (res.rowCount === 0) {
      throw new ApiError(401, "UNAUTHENTICATED", "Invalid email or password");
    }

    const row = res.rows[0];
    const valid = await verifyPassword(password, String(row.password_hash));
    if (!valid) {
      throw new ApiError(401, "UNAUTHENTICATED", "Invalid email or password");
    }

    const user = mapUserRow(row);
    const token = await signAccessToken({
      id: user.id,
      email: user.email,
      role: user.role,
    });

    return NextResponse.json({ token, user }, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
