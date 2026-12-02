import { z } from "zod";
import { ApiError } from "./errors";

export const registerSchema = z.object({
  name: z
    .string()
    .trim()
    .min(2, "Name must be between 2 and 50 characters")
    .max(50, "Name must be between 2 and 50 characters"),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .email("Valid email address is required")
    .max(254, "Email must be at most 254 characters"),
  password: z
    .string()
    .min(8, "Password must be between 8 and 64 characters")
    .max(64, "Password must be between 8 and 64 characters")
    .refine((val) => /[a-zA-Z]/.test(val) && /[0-9]/.test(val), {
      message: "Password must contain at least 1 letter and 1 digit",
    }),
});

export const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email("Valid email is required"),
  password: z.string().min(1, "Password is required"),
});

export const createResourceSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "Resource name must be between 3 and 60 characters")
    .max(60, "Resource name must be between 3 and 60 characters"),
  type: z.enum(["ROOM", "LAB", "EQUIPMENT"]),
  capacity: z
    .number()
    .int("Capacity must be an integer")
    .min(1, "Capacity must be between 1 and 500")
    .max(500, "Capacity must be between 1 and 500"),
  description: z
    .string()
    .trim()
    .max(300, "Description must be at most 300 characters")
    .nullable()
    .optional(),
});

export const patchResourceSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(3, "Resource name must be between 3 and 60 characters")
      .max(60, "Resource name must be between 3 and 60 characters")
      .optional(),
    type: z.enum(["ROOM", "LAB", "EQUIPMENT"]).optional(),
    capacity: z
      .number()
      .int("Capacity must be an integer")
      .min(1, "Capacity must be between 1 and 500")
      .max(500, "Capacity must be between 1 and 500")
      .optional(),
    description: z
      .string()
      .trim()
      .max(300, "Description must be at most 300 characters")
      .nullable()
      .optional(),
    isActive: z.boolean().optional(),
  })
  .refine(
    (data) =>
      data.name !== undefined ||
      data.type !== undefined ||
      data.capacity !== undefined ||
      data.description !== undefined ||
      data.isActive !== undefined,
    { message: "At least one resource field must be provided" }
  );

export const createBookingSchema = z.object({
  resourceId: z.string().uuid("resourceId must be a valid UUID"),
  startTime: z.string().min(1, "startTime is required"),
  endTime: z.string().min(1, "endTime is required"),
  purpose: z
    .string()
    .trim()
    .min(5, "Purpose must be between 5 and 200 characters")
    .max(200, "Purpose must be between 5 and 200 characters"),
  ticketId: z.string().uuid("ticketId must be a valid UUID").nullable().optional(),
});

export const rejectBookingSchema = z.object({
  note: z
    .string()
    .trim()
    .min(5, "Rejection note must be between 5 and 200 characters")
    .max(200, "Rejection note must be between 5 and 200 characters"),
});

const ISO_UTC_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/;

export function parseIsoTimestamp(raw: string, fieldName: string): Date {
  if (!ISO_UTC_REGEX.test(raw)) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `${fieldName} must be a valid ISO 8601 timestamp`
    );
  }
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      `${fieldName} is not a valid date`
    );
  }
  return date;
}

/**
 * Validates SlotSync time & 30-min grid rules (B1–B4).
 */
export function validateBookingWindow(
  startRaw: string,
  endRaw: string,
  now: Date = new Date()
): { start: Date; end: Date } {
  const start = parseIsoTimestamp(startRaw, "startTime");
  const end = parseIsoTimestamp(endRaw, "endTime");

  for (const [label, d] of [
    ["startTime", start],
    ["endTime", end],
  ] as const) {
    if (
      d.getUTCSeconds() !== 0 ||
      d.getUTCMilliseconds() !== 0 ||
      (d.getUTCMinutes() !== 0 && d.getUTCMinutes() !== 30)
    ) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        `${label} must fall on 00 or 30 minutes (UTC) with 0 seconds and 0 milliseconds`
      );
    }
  }

  const diffMinutes = (end.getTime() - start.getTime()) / 60_000;
  if (diffMinutes < 30 || diffMinutes > 240) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "Booking duration must be between 30 and 240 minutes inclusive"
    );
  }

  if (start.getTime() <= now.getTime()) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "startTime must be in the future"
    );
  }

  const maxAhead = new Date(now.getTime() + 30 * 24 * 60 * 60 * 1000);
  if (start.getTime() > maxAhead.getTime()) {
    throw new ApiError(
      400,
      "VALIDATION_ERROR",
      "startTime cannot be more than 30 days in the future"
    );
  }

  return { start, end };
}

export function parsePagination(
  searchParams: URLSearchParams,
  defaultLimit = 10,
  maxLimit = 100
): { page: number; limit: number; offset: number } {
  const pageRaw = searchParams.get("page");
  const limitRaw = searchParams.get("limit");

  let page = 1;
  if (pageRaw !== null) {
    if (!/^\d+$/.test(pageRaw) || Number(pageRaw) < 1) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        "page must be a positive integer"
      );
    }
    page = Number(pageRaw);
  }

  let limit = defaultLimit;
  if (limitRaw !== null) {
    if (
      !/^\d+$/.test(limitRaw) ||
      Number(limitRaw) < 1 ||
      Number(limitRaw) > maxLimit
    ) {
      throw new ApiError(
        400,
        "VALIDATION_ERROR",
        `limit must be an integer between 1 and ${maxLimit}`
      );
    }
    limit = Number(limitRaw);
  }

  return { page, limit, offset: (page - 1) * limit };
}
