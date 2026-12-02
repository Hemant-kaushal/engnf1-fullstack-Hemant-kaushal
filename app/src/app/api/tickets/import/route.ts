import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth";
import { withTransaction } from "@/lib/db";
import { handleApiError } from "@/lib/errors";
import { classifyTicket, importTicketsPayloadSchema } from "@/lib/triage";

export async function POST(req: NextRequest) {
  try {
    await requireAuth(req);
    const body = await req.json();
    const { tickets } = importTicketsPayloadSchema.parse(body);

    const summary = await withTransaction(async (client) => {
      let importedCount = 0;
      let updatedCount = 0;
      let skippedOverrideCount = 0;

      for (const item of tickets) {
        const existingRes = await client.query<{
          id: string;
          subject: string;
          body: string;
          is_human_override: boolean;
        }>(
          `SELECT id, subject, body, is_human_override
           FROM tickets
           WHERE external_id = $1
           FOR UPDATE`,
          [item.externalId]
        );

        if (existingRes.rowCount === 0) {
          const { autoCategory, priority } = classifyTicket(
            item.subject,
            item.body
          );
          await client.query(
            `INSERT INTO tickets (
               external_id, subject, body, auto_category, category, priority
             ) VALUES ($1, $2, $3, $4, $4, $5)`,
            [item.externalId, item.subject, item.body, autoCategory, priority]
          );
          importedCount += 1;
          continue;
        }

        const existing = existingRes.rows[0];
        const textChanged =
          existing.subject !== item.subject || existing.body !== item.body;

        if (existing.is_human_override) {
          if (textChanged) {
            await client.query(
              `UPDATE tickets
               SET subject = $1, body = $2, updated_at = NOW()
               WHERE id = $3`,
              [item.subject, item.body, existing.id]
            );
          }
          skippedOverrideCount += 1;
        } else if (textChanged) {
          const { autoCategory, priority } = classifyTicket(
            item.subject,
            item.body
          );
          await client.query(
            `UPDATE tickets
             SET subject = $1,
                 body = $2,
                 category = $3,
                 priority = $4,
                 updated_at = NOW()
             WHERE id = $5`,
            [item.subject, item.body, autoCategory, priority, existing.id]
          );
          updatedCount += 1;
        }
      }

      return {
        importedCount,
        updatedCount,
        skippedOverrideCount,
        total: tickets.length,
      };
    });

    return NextResponse.json(summary, { status: 200 });
  } catch (err) {
    return handleApiError(err);
  }
}
