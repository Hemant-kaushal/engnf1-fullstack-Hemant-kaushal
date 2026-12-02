import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { query, withTransaction } from "@/lib/db";
import { ApiError, handleApiError, isValidUuid } from "@/lib/errors";
import { mapTicketEventRow, mapTicketRow } from "@/lib/mappers";
import { patchTicketSchema } from "@/lib/triage";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(req: NextRequest, context: RouteContext) {
  try {
    await requireAuth(req);
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new ApiError(404, "NOT_FOUND", "Ticket not found");
    }

    const ticketRes = await query(
      `SELECT id, external_id, subject, body, auto_category, category,
              is_human_override, priority, status, assignee_id, is_reviewed,
              created_at, updated_at
       FROM tickets WHERE id = $1 LIMIT 1`,
      [id]
    );
    if (ticketRes.rowCount === 0) {
      throw new ApiError(404, "NOT_FOUND", "Ticket not found");
    }

    const eventsRes = await query(
      `SELECT id, ticket_id, field, old_value, new_value, actor, created_at
       FROM ticket_events
       WHERE ticket_id = $1
       ORDER BY created_at DESC, id DESC`,
      [id]
    );

    return NextResponse.json(
      {
        ticket: mapTicketRow(ticketRes.rows[0]),
        events: eventsRes.rows.map(mapTicketEventRow),
      },
      { status: 200 }
    );
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PATCH(req: NextRequest, context: RouteContext) {
  try {
    const user = await requireAuth(req);
    const { id } = await context.params;
    if (!isValidUuid(id)) {
      throw new ApiError(404, "NOT_FOUND", "Ticket not found");
    }

    const rawBody = await req.json();
    const updates = patchTicketSchema.parse(rawBody);
    const actor = req.headers.get("x-agent")?.trim() || user.email;

    const result = await withTransaction(async (client) => {
      const existingRes = await client.query(
        `SELECT id, external_id, subject, body, auto_category, category,
                is_human_override, priority, status, assignee_id, is_reviewed,
                created_at, updated_at
         FROM tickets
         WHERE id = $1
         FOR UPDATE`,
        [id]
      );
      if (existingRes.rowCount === 0) {
        throw new ApiError(404, "NOT_FOUND", "Ticket not found");
      }

      if (updates.assigneeId !== undefined && updates.assigneeId !== null) {
        const assigneeCheck = await client.query(
          "SELECT id FROM users WHERE id = $1 LIMIT 1",
          [updates.assigneeId]
        );
        if (assigneeCheck.rowCount === 0) {
          throw new ApiError(404, "NOT_FOUND", "Assignee user not found");
        }
      }

      const existing = existingRes.rows[0];
      const changes: Array<{
        field: "category" | "priority" | "status" | "assigneeId";
        oldValue: string | null;
        newValue: string | null;
      }> = [];

      const nextCategory = updates.category ?? (existing.category as string);
      if (updates.category !== undefined && updates.category !== existing.category) {
        changes.push({
          field: "category",
          oldValue: String(existing.category),
          newValue: updates.category,
        });
      }

      const nextPriority = updates.priority ?? (existing.priority as string);
      if (updates.priority !== undefined && updates.priority !== existing.priority) {
        changes.push({
          field: "priority",
          oldValue: String(existing.priority),
          newValue: updates.priority,
        });
      }

      const nextStatus = updates.status ?? (existing.status as string);
      if (updates.status !== undefined && updates.status !== existing.status) {
        changes.push({
          field: "status",
          oldValue: String(existing.status),
          newValue: updates.status,
        });
      }

      const existingAssignee = existing.assignee_id
        ? String(existing.assignee_id)
        : null;
      const nextAssignee =
        updates.assigneeId !== undefined ? updates.assigneeId : existingAssignee;
      if (updates.assigneeId !== undefined && nextAssignee !== existingAssignee) {
        changes.push({
          field: "assigneeId",
          oldValue: existingAssignee,
          newValue: nextAssignee,
        });
      }

      const categoryChanged = changes.some((c) => c.field === "category");
      const statusLeftOpen =
        existing.status === "OPEN" && nextStatus !== "OPEN";
      const nextIsHumanOverride =
        Boolean(existing.is_human_override) || categoryChanged;
      const nextIsReviewed =
        Boolean(existing.is_reviewed) || categoryChanged || statusLeftOpen;

      let updatedRow = existing;
      if (changes.length > 0) {
        const updRes = await client.query(
          `UPDATE tickets
           SET category = $1,
               priority = $2,
               status = $3,
               assignee_id = $4,
               is_human_override = $5,
               is_reviewed = $6,
               updated_at = NOW()
           WHERE id = $7
           RETURNING id, external_id, subject, body, auto_category, category,
                     is_human_override, priority, status, assignee_id, is_reviewed,
                     created_at, updated_at`,
          [
            nextCategory,
            nextPriority,
            nextStatus,
            nextAssignee,
            nextIsHumanOverride,
            nextIsReviewed,
            id,
          ]
        );
        updatedRow = updRes.rows[0];

        for (const ch of changes) {
          await client.query(
            `INSERT INTO ticket_events (ticket_id, field, old_value, new_value, actor)
             VALUES ($1, $2, $3, $4, $5)`,
            [id, ch.field, ch.oldValue, ch.newValue, actor]
          );
        }
      }

      const eventsRes = await client.query(
        `SELECT id, ticket_id, field, old_value, new_value, actor, created_at
         FROM ticket_events
         WHERE ticket_id = $1
         ORDER BY created_at DESC, id DESC`,
        [id]
      );

      return {
        ticket: mapTicketRow(updatedRow),
        events: eventsRes.rows.map(mapTicketEventRow),
      };
    });

    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
