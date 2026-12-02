export type UserRole = "USER" | "ADMIN";
export type TicketCategory =
  | "BILLING"
  | "BUG"
  | "FEATURE_REQUEST"
  | "LOGIN"
  | "DELIVERY";
export type TicketPriority = "LOW" | "MEDIUM" | "HIGH" | "URGENT";
export type TicketStatus = "OPEN" | "IN_PROGRESS" | "RESOLVED" | "CLOSED";
export type ResourceType = "ROOM" | "LAB" | "EQUIPMENT";
export type BookingStatus = "PENDING" | "APPROVED" | "REJECTED" | "CANCELLED";

export interface UserDTO {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  createdAt: string;
}

export interface TicketDTO {
  id: string;
  externalId: string;
  subject: string;
  body: string;
  autoCategory: TicketCategory;
  category: TicketCategory;
  isHumanOverride: boolean;
  priority: TicketPriority;
  status: TicketStatus;
  assigneeId: string | null;
  isReviewed: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TicketEventDTO {
  id: string;
  ticketId: string;
  field: "category" | "priority" | "status" | "assigneeId";
  oldValue: string | null;
  newValue: string | null;
  actor: string;
  createdAt: string;
}

export interface ResourceDTO {
  id: string;
  name: string;
  type: ResourceType;
  capacity: number;
  description: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface BookingDTO {
  id: string;
  resourceId: string;
  userId: string;
  ticketId: string | null;
  startTime: string;
  endTime: string;
  purpose: string;
  status: BookingStatus;
  decisionNote: string | null;
  createdAt: string;
  resourceName?: string;
  resourceType?: ResourceType;
  userName?: string;
  userEmail?: string;
}

export function mapUserRow(row: Record<string, unknown>): UserDTO {
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    role: row.role as UserRole,
    createdAt: new Date(row.created_at as string | Date).toISOString(),
  };
}

export function mapTicketRow(row: Record<string, unknown>): TicketDTO {
  return {
    id: String(row.id),
    externalId: String(row.external_id),
    subject: String(row.subject),
    body: String(row.body),
    autoCategory: row.auto_category as TicketCategory,
    category: row.category as TicketCategory,
    isHumanOverride: Boolean(row.is_human_override),
    priority: row.priority as TicketPriority,
    status: row.status as TicketStatus,
    assigneeId: row.assignee_id ? String(row.assignee_id) : null,
    isReviewed: Boolean(row.is_reviewed),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
    updatedAt: new Date(row.updated_at as string | Date).toISOString(),
  };
}

export function mapTicketEventRow(row: Record<string, unknown>): TicketEventDTO {
  return {
    id: String(row.id),
    ticketId: String(row.ticket_id),
    field: row.field as TicketEventDTO["field"],
    oldValue: row.old_value !== null && row.old_value !== undefined ? String(row.old_value) : null,
    newValue: row.new_value !== null && row.new_value !== undefined ? String(row.new_value) : null,
    actor: String(row.actor),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
  };
}

export function mapResourceRow(row: Record<string, unknown>): ResourceDTO {
  return {
    id: String(row.id),
    name: String(row.name),
    type: row.type as ResourceType,
    capacity: Number(row.capacity),
    description:
      row.description !== null && row.description !== undefined
        ? String(row.description)
        : null,
    isActive: Boolean(row.is_active),
    createdAt: new Date(row.created_at as string | Date).toISOString(),
  };
}

export function mapBookingRow(row: Record<string, unknown>): BookingDTO {
  const dto: BookingDTO = {
    id: String(row.id),
    resourceId: String(row.resource_id),
    userId: String(row.user_id),
    ticketId: row.ticket_id ? String(row.ticket_id) : null,
    startTime: new Date(row.start_time as string | Date).toISOString(),
    endTime: new Date(row.end_time as string | Date).toISOString(),
    purpose: String(row.purpose),
    status: row.status as BookingStatus,
    decisionNote:
      row.decision_note !== null && row.decision_note !== undefined
        ? String(row.decision_note)
        : null,
    createdAt: new Date(row.created_at as string | Date).toISOString(),
  };
  if (row.resource_name !== undefined) dto.resourceName = String(row.resource_name);
  if (row.resource_type !== undefined) dto.resourceType = row.resource_type as ResourceType;
  if (row.user_name !== undefined) dto.userName = String(row.user_name);
  if (row.user_email !== undefined) dto.userEmail = String(row.user_email);
  return dto;
}
