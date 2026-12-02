import { NextResponse } from "next/server";
import { ZodError } from "zod";

export type ErrorCode =
  | "VALIDATION_ERROR"
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT";

export class ApiError extends Error {
  public readonly status: number;
  public readonly code: ErrorCode;

  constructor(status: number, code: ErrorCode, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export function isValidUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value
  );
}

export function errorResponse(status: number, code: ErrorCode, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

export function handleApiError(err: unknown) {
  if (err instanceof ApiError) {
    return errorResponse(err.status, err.code, err.message);
  }
  if (err instanceof ZodError) {
    const first = err.issues[0];
    const msg = first
      ? `${first.path.join(".") || "input"}: ${first.message}`
      : "Invalid request payload";
    return errorResponse(400, "VALIDATION_ERROR", msg);
  }
  if (err instanceof SyntaxError) {
    return errorResponse(400, "VALIDATION_ERROR", "Malformed JSON request body");
  }
  console.error("Unhandled API error:", err);
  return NextResponse.json(
    { error: { code: "INTERNAL_ERROR", message: "Internal server error" } },
    { status: 500 }
  );
}

export function paginatedResponse<T>(
  data: T[],
  page: number,
  pageSize: number,
  total: number
) {
  const totalPages = total === 0 ? 0 : Math.ceil(total / pageSize);
  return NextResponse.json({
    data,
    page,
    pageSize,
    total,
    totalPages,
  });
}
