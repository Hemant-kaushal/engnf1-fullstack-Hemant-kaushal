import bcrypt from "bcryptjs";
import { SignJWT, jwtVerify } from "jose";
import { NextRequest } from "next/server";
import { query } from "./db";
import { ApiError } from "./errors";
import { mapUserRow, UserDTO, UserRole } from "./mappers";

const BCRYPT_ROUNDS = 10;

function getJwtSecret(): Uint8Array {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 16) {
    throw new Error("JWT_SECRET must be configured with at least 16 characters.");
  }
  return new TextEncoder().encode(secret);
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, BCRYPT_ROUNDS);
}

export async function verifyPassword(
  password: string,
  hash: string
): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export async function signAccessToken(user: {
  id: string;
  email: string;
  role: UserRole;
}): Promise<string> {
  return new SignJWT({
    email: user.email,
    role: user.role,
  })
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(user.id)
    .setIssuedAt()
    .setExpirationTime("24h")
    .sign(getJwtSecret());
}

export async function verifyAccessToken(token: string): Promise<{
  userId: string;
  email: string;
  role: UserRole;
}> {
  const { payload } = await jwtVerify(token, getJwtSecret());
  if (!payload.sub || !payload.email || !payload.role) {
    throw new ApiError(401, "UNAUTHENTICATED", "Invalid authentication token");
  }
  return {
    userId: payload.sub,
    email: String(payload.email),
    role: payload.role as UserRole,
  };
}

export async function requireAuth(req: NextRequest): Promise<UserDTO> {
  const authHeader = req.headers.get("authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    throw new ApiError(401, "UNAUTHENTICATED", "Authentication token required");
  }
  const token = authHeader.slice(7).trim();
  if (!token) {
    throw new ApiError(401, "UNAUTHENTICATED", "Authentication token required");
  }

  let claims: { userId: string };
  try {
    claims = await verifyAccessToken(token);
  } catch {
    throw new ApiError(401, "UNAUTHENTICATED", "Invalid or expired token");
  }

  const res = await query(
    "SELECT id, name, email, role, created_at FROM users WHERE id = $1 LIMIT 1",
    [claims.userId]
  );
  if (res.rowCount === 0) {
    throw new ApiError(401, "UNAUTHENTICATED", "Account no longer exists");
  }
  return mapUserRow(res.rows[0]);
}

export async function requireAdmin(req: NextRequest): Promise<UserDTO> {
  const user = await requireAuth(req);
  if (user.role !== "ADMIN") {
    throw new ApiError(403, "FORBIDDEN", "Administrator privileges required");
  }
  return user;
}
