import { z } from "zod";
import { TicketCategory, TicketPriority, TicketStatus } from "./mappers";

export const TICKET_CATEGORIES: readonly TicketCategory[] = [
  "BILLING",
  "BUG",
  "FEATURE_REQUEST",
  "LOGIN",
  "DELIVERY",
];

export const TICKET_PRIORITIES: readonly TicketPriority[] = [
  "LOW",
  "MEDIUM",
  "HIGH",
  "URGENT",
];

export const TICKET_STATUSES: readonly TicketStatus[] = [
  "OPEN",
  "IN_PROGRESS",
  "RESOLVED",
  "CLOSED",
];

export const importTicketItemSchema = z.object({
  externalId: z.string().trim().min(1, "externalId is required").max(128),
  subject: z
    .string()
    .trim()
    .min(3, "Subject must be between 3 and 150 characters")
    .max(150, "Subject must be between 3 and 150 characters"),
  body: z
    .string()
    .trim()
    .min(5, "Body must be between 5 and 2000 characters")
    .max(2000, "Body must be between 5 and 2000 characters"),
});

export const importTicketsPayloadSchema = z.object({
  tickets: z
    .array(importTicketItemSchema)
    .min(1, "At least one ticket is required")
    .max(500, "Maximum 500 tickets per import batch"),
});

export const patchTicketSchema = z
  .object({
    category: z.enum(["BILLING", "BUG", "FEATURE_REQUEST", "LOGIN", "DELIVERY"]).optional(),
    priority: z.enum(["LOW", "MEDIUM", "HIGH", "URGENT"]).optional(),
    status: z.enum(["OPEN", "IN_PROGRESS", "RESOLVED", "CLOSED"]).optional(),
    assigneeId: z.string().uuid().nullable().optional(),
  })
  .refine(
    (data) =>
      data.category !== undefined ||
      data.priority !== undefined ||
      data.status !== undefined ||
      data.assigneeId !== undefined,
    { message: "At least one editable field must be provided" }
  );

const CATEGORY_RULES: Array<{ category: TicketCategory; keywords: string[] }> = [
  { category: "BILLING", keywords: ["refund", "invoice", "charge", "payment"] },
  {
    category: "LOGIN",
    keywords: ["password", "2fa", "sign in", "locked out", "login"],
  },
  {
    category: "DELIVERY",
    keywords: ["package", "arrived", "shipping", "tracking", "delivery"],
  },
  {
    category: "BUG",
    keywords: ["crash", "error", "500", "exception", "broken"],
  },
];

const URGENT_KEYWORDS = ["urgent", "production down", "locked out"];
const HIGH_KEYWORDS = ["error", "refund", "not arrived"];

/**
 * Deterministic rule-based auto-triage classifier (T-B1).
 * Evaluates subject + body in lowercase against keyword tiers.
 */
export function classifyTicket(
  subject: string,
  body: string
): { autoCategory: TicketCategory; priority: TicketPriority } {
  const haystack = `${subject} ${body}`.toLowerCase();

  let autoCategory: TicketCategory = "FEATURE_REQUEST";
  for (const rule of CATEGORY_RULES) {
    if (rule.keywords.some((kw) => haystack.includes(kw))) {
      autoCategory = rule.category;
      break;
    }
  }

  let priority: TicketPriority = "MEDIUM";
  if (URGENT_KEYWORDS.some((kw) => haystack.includes(kw))) {
    priority = "URGENT";
  } else if (HIGH_KEYWORDS.some((kw) => haystack.includes(kw))) {
    priority = "HIGH";
  }

  return { autoCategory, priority };
}

/**
 * Escapes SQL ILIKE wildcards (%, _, \) so user search queries are literal and injection-safe (T-B4).
 */
export function escapeLikePattern(input: string): string {
  return input.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}
