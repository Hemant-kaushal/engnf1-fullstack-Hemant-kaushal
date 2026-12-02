export function formatLocalDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatLocalTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function priorityBadgeClass(priority: string): string {
  switch (priority) {
    case "URGENT":
      return "bg-red-100 text-red-800 border-red-200";
    case "HIGH":
      return "bg-orange-100 text-orange-800 border-orange-200";
    case "MEDIUM":
      return "bg-amber-100 text-amber-800 border-amber-200";
    case "LOW":
    default:
      return "bg-slate-100 text-slate-700 border-slate-200";
  }
}

export function statusBadgeClass(status: string): string {
  switch (status) {
    case "OPEN":
    case "PENDING":
      return "bg-sky-100 text-sky-800 border-sky-200";
    case "IN_PROGRESS":
      return "bg-indigo-100 text-indigo-800 border-indigo-200";
    case "RESOLVED":
    case "APPROVED":
      return "bg-emerald-100 text-emerald-800 border-emerald-200";
    case "REJECTED":
      return "bg-rose-100 text-rose-800 border-rose-200";
    case "CLOSED":
    case "CANCELLED":
    default:
      return "bg-slate-100 text-slate-600 border-slate-200";
  }
}
