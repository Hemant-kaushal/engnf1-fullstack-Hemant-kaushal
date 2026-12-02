"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  FileUp,
  History,
  Inbox,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import {
  TicketCategory,
  TicketDTO,
  TicketEventDTO,
  TicketPriority,
  TicketStatus,
} from "@/lib/mappers";
import {
  formatLocalDateTime,
  priorityBadgeClass,
  statusBadgeClass,
} from "@/lib/ui-helpers";

interface StatsData {
  byCategory: Record<TicketCategory, number>;
  byPriority: Record<TicketPriority, number>;
  byStatus: Record<TicketStatus, number>;
  reviewedCount: number;
  modelAgreementRate: number;
}

interface PaginatedTickets {
  data: TicketDTO[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

const SAMPLE_IMPORT_JSON = JSON.stringify(
  {
    tickets: [
      {
        externalId: "seed-tkt-002",
        subject: "Production down: API gateway throwing 500 error (Updated)",
        body: "Refund and payment error added to test human-override protection on re-import.",
      },
      {
        externalId: "feed-live-901",
        subject: "My package has not arrived in Berlin hub",
        body: "Tracking number shows stuck at transit facility for 4 days.",
      },
    ],
  },
  null,
  2
);

export default function TriageQueuePage() {
  const { user, loading: authLoading } = useAuth();

  const [tickets, setTickets] = useState<TicketDTO[]>([]);
  const [stats, setStats] = useState<StatsData | null>(null);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);

  const [statusFilter, setStatusFilter] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [priorityFilter, setPriorityFilter] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [debouncedQ, setDebouncedQ] = useState("");

  const [listLoading, setListLoading] = useState(true);
  const [listError, setListError] = useState<string | null>(null);

  // Detail Panel & Optimistic UI State
  const [selectedTicket, setSelectedTicket] = useState<TicketDTO | null>(null);
  const [ticketEvents, setTicketEvents] = useState<TicketEventDTO[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [patchError, setPatchError] = useState<string | null>(null);
  const [patchPending, setPatchPending] = useState(false);

  // Re-Import Feed Modal
  const [importOpen, setImportOpen] = useState(false);
  const [importJson, setImportJson] = useState(SAMPLE_IMPORT_JSON);
  const [importLoading, setImportLoading] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<{
    importedCount: number;
    updatedCount: number;
    skippedOverrideCount: number;
    total: number;
  } | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQ(searchInput);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchStats = useCallback(async () => {
    if (!user) return;
    try {
      const data = await apiFetch<StatsData>("/api/stats");
      setStats(data);
    } catch {
      // Non-blocking stats refresh
    }
  }, [user]);

  const fetchTickets = useCallback(async () => {
    if (!user) return;
    setListLoading(true);
    setListError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      params.set("limit", "10");
      if (statusFilter) params.set("status", statusFilter);
      if (categoryFilter) params.set("category", categoryFilter);
      if (priorityFilter) params.set("priority", priorityFilter);
      if (debouncedQ.trim()) params.set("q", debouncedQ.trim());

      const res = await apiFetch<PaginatedTickets>(
        `/api/tickets?${params.toString()}`
      );
      setTickets(res.data);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } catch (err) {
      setListError(
        err instanceof ApiClientError ? err.message : "Failed to load tickets"
      );
    } finally {
      setListLoading(false);
    }
  }, [user, page, statusFilter, categoryFilter, priorityFilter, debouncedQ]);

  useEffect(() => {
    if (!user) return;
    const t = setTimeout(() => {
      void fetchStats();
      void fetchTickets();
    }, 0);
    return () => clearTimeout(t);
  }, [user, fetchStats, fetchTickets]);

  async function openTicketDetail(ticket: TicketDTO) {
    setSelectedTicket(ticket);
    setTicketEvents([]);
    setPatchError(null);
    setDetailLoading(true);
    try {
      const res = await apiFetch<{
        ticket: TicketDTO;
        events: TicketEventDTO[];
      }>(`/api/tickets/${ticket.id}`);
      setSelectedTicket(res.ticket);
      setTicketEvents(res.events);
    } catch (err) {
      setPatchError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to load ticket audit history"
      );
    } finally {
      setDetailLoading(false);
    }
  }

  async function handleOptimisticPatch(
    patch: Partial<{
      category: TicketCategory;
      priority: TicketPriority;
      status: TicketStatus;
    }>
  ) {
    if (!selectedTicket || !user) return;
    setPatchError(null);

    const prevTicket = selectedTicket;
    const prevTickets = tickets;

    const categoryChanged =
      patch.category !== undefined && patch.category !== prevTicket.category;
    const statusLeftOpen =
      prevTicket.status === "OPEN" &&
      patch.status !== undefined &&
      patch.status !== "OPEN";

    const optimisticTicket: TicketDTO = {
      ...prevTicket,
      ...patch,
      isHumanOverride: prevTicket.isHumanOverride || categoryChanged,
      isReviewed: prevTicket.isReviewed || categoryChanged || statusLeftOpen,
      updatedAt: new Date().toISOString(),
    };

    // Instant Optimistic UI update across detail panel and table list
    setSelectedTicket(optimisticTicket);
    setTickets((curr) =>
      curr.map((t) => (t.id === prevTicket.id ? optimisticTicket : t))
    );
    setPatchPending(true);

    try {
      const res = await apiFetch<{
        ticket: TicketDTO;
        events: TicketEventDTO[];
      }>(`/api/tickets/${prevTicket.id}`, {
        method: "PATCH",
        headers: {
          "X-Agent": user.email,
        },
        body: JSON.stringify(patch),
      });

      setSelectedTicket(res.ticket);
      setTicketEvents(res.events);
      setTickets((curr) =>
        curr.map((t) => (t.id === prevTicket.id ? res.ticket : t))
      );
      void fetchStats();
    } catch (err) {
      // Roll back optimistic state immediately on server error
      setSelectedTicket(prevTicket);
      setTickets(prevTickets);
      setPatchError(
        err instanceof ApiClientError
          ? `Update rejected (${err.code}): ${err.message}. Changes rolled back.`
          : "Network or server error while saving changes. Rolled back."
      );
    } finally {
      setPatchPending(false);
    }
  }

  async function handleImportFeed(e: React.FormEvent) {
    e.preventDefault();
    setImportError(null);
    setImportResult(null);

    let parsedPayload: unknown;
    try {
      parsedPayload = JSON.parse(importJson);
    } catch {
      setImportError("Invalid JSON syntax.");
      return;
    }

    setImportLoading(true);
    try {
      const res = await apiFetch<{
        importedCount: number;
        updatedCount: number;
        skippedOverrideCount: number;
        total: number;
      }>("/api/tickets/import", {
        method: "POST",
        body: JSON.stringify(parsedPayload),
      });
      setImportResult(res);
      void fetchTickets();
      void fetchStats();
    } catch (err) {
      setImportError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to import ticket feed"
      );
    } finally {
      setImportLoading(false);
    }
  }

  if (authLoading || !user) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
      </div>
    );
  }

  const totalTicketsInStats = stats
    ? Object.values(stats.byStatus).reduce((a, b) => a + b, 0)
    : 0;

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      {/* Header */}
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Support Triage Queue
          </h1>
          <p className="text-sm text-slate-600">
            Review auto-classified tickets, override categories safely, and
            inspect immutable audit trails.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              void fetchTickets();
              void fetchStats();
            }}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Refresh
          </button>
          <button
            type="button"
            onClick={() => {
              setImportError(null);
              setImportResult(null);
              setImportOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-indigo-700"
          >
            <FileUp className="h-3.5 w-3.5" />
            Re-Import Feed
          </button>
        </div>
      </div>

      {/* Top Stats Strip */}
      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">Total Tickets</div>
          <div className="mt-1 text-2xl font-bold text-slate-900">
            {stats ? totalTicketsInStats : "—"}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Open: {stats?.byStatus.OPEN ?? "—"} · In Progress:{" "}
            {stats?.byStatus.IN_PROGRESS ?? "—"}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">
            Reviewed Tickets
          </div>
          <div className="mt-1 text-2xl font-bold text-indigo-600">
            {stats ? stats.reviewedCount : "—"}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Resolved: {stats?.byStatus.RESOLVED ?? "—"} · Closed:{" "}
            {stats?.byStatus.CLOSED ?? "—"}
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">
            Model Agreement Rate
          </div>
          <div className="mt-1 text-2xl font-bold text-emerald-600">
            {stats ? `${stats.modelAgreementRate}%` : "—"}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Agent category == autoCategory
          </div>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-xs">
          <div className="text-xs font-medium text-slate-500">
            Urgent / High Priority
          </div>
          <div className="mt-1 text-2xl font-bold text-rose-600">
            {stats
              ? stats.byPriority.URGENT + stats.byPriority.HIGH
              : "—"}
          </div>
          <div className="mt-1 text-[11px] text-slate-500">
            Urgent: {stats?.byPriority.URGENT ?? "—"} · High:{" "}
            {stats?.byPriority.HIGH ?? "—"}
          </div>
        </div>
      </div>

      {/* Dynamic Filter Bar */}
      <div className="mb-5 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-2 lg:grid-cols-5">
        <div className="relative lg:col-span-2">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search subject or body (safe q filter)..."
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-200"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          aria-label="Filter by status"
        >
          <option value="">All Statuses</option>
          <option value="OPEN">OPEN</option>
          <option value="IN_PROGRESS">IN_PROGRESS</option>
          <option value="RESOLVED">RESOLVED</option>
          <option value="CLOSED">CLOSED</option>
        </select>

        <select
          value={categoryFilter}
          onChange={(e) => {
            setCategoryFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          aria-label="Filter by category"
        >
          <option value="">All Categories</option>
          <option value="BILLING">BILLING</option>
          <option value="BUG">BUG</option>
          <option value="FEATURE_REQUEST">FEATURE_REQUEST</option>
          <option value="LOGIN">LOGIN</option>
          <option value="DELIVERY">DELIVERY</option>
        </select>

        <select
          value={priorityFilter}
          onChange={(e) => {
            setPriorityFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          aria-label="Filter by priority"
        >
          <option value="">All Priorities</option>
          <option value="URGENT">URGENT</option>
          <option value="HIGH">HIGH</option>
          <option value="MEDIUM">MEDIUM</option>
          <option value="LOW">LOW</option>
        </select>
      </div>

      {/* Queue List */}
      {listError ? (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{listError}</span>
        </div>
      ) : listLoading ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white py-16 text-sm text-slate-500">
          <Loader2 className="mb-2 h-6 w-6 animate-spin text-indigo-600" />
          Loading triage queue...
        </div>
      ) : tickets.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white py-16 text-center">
          <Inbox className="mb-2 h-8 w-8 text-slate-400" />
          <p className="text-sm font-semibold text-slate-700">
            No tickets match your filters
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Try clearing search filters or importing a new ticket feed.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Ticket</th>
                  <th className="px-4 py-3">Category</th>
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tickets.map((t) => (
                  <tr
                    key={t.id}
                    onClick={() => void openTicketDetail(t)}
                    className={`cursor-pointer transition hover:bg-indigo-50/40 ${
                      selectedTicket?.id === t.id ? "bg-indigo-50/70" : ""
                    }`}
                  >
                    <td className="max-w-md px-4 py-3">
                      <div className="flex items-center gap-2">
                        <span className="truncate font-semibold text-slate-900">
                          {t.subject}
                        </span>
                      </div>
                      <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono text-[11px]">
                          {t.externalId}
                        </span>
                        {t.isReviewed && (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-700">
                            <CheckCircle2 className="h-3 w-3" />
                            Reviewed
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <div className="flex flex-col gap-1">
                        <span className="inline-flex w-fit items-center rounded-md border border-slate-200 bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-800">
                          {t.category}
                        </span>
                        {t.isHumanOverride && (
                          <span className="text-[10px] font-semibold text-amber-700">
                            Override (auto: {t.autoCategory})
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${priorityBadgeClass(
                          t.priority
                        )}`}
                      >
                        {t.priority}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      <span
                        className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(
                          t.status
                        )}`}
                      >
                        {t.status}
                      </span>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                      {formatLocalDateTime(t.updatedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Pagination */}
          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
            <span>
              Showing page <strong>{page}</strong> of{" "}
              <strong>{Math.max(1, totalPages)}</strong> ({total} total tickets)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-md border border-slate-300 bg-white px-3 py-1 font-medium hover:bg-slate-50 disabled:opacity-40"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-md border border-slate-300 bg-white px-3 py-1 font-medium hover:bg-slate-50 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Ticket Detail & Audit Slide-Over */}
      {selectedTicket && (
        <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/50">
          <div className="flex h-full w-full max-w-lg flex-col bg-white shadow-2xl">
            <div className="flex items-start justify-between border-b border-slate-200 px-5 py-4">
              <div className="min-w-0 pr-4">
                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <span className="font-mono">{selectedTicket.externalId}</span>
                  {selectedTicket.isHumanOverride && (
                    <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800">
                      Human Override
                    </span>
                  )}
                  {selectedTicket.isReviewed && (
                    <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-800">
                      Reviewed
                    </span>
                  )}
                </div>
                <h2 className="mt-1 break-words text-base font-bold text-slate-900">
                  {selectedTicket.subject}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setSelectedTicket(null)}
                className="rounded-md p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                aria-label="Close detail panel"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-5 overflow-y-auto p-5">
              {patchError && (
                <div className="flex items-start gap-2 rounded-lg border border-red-300 bg-red-50 p-3 text-xs font-medium text-red-800">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{patchError}</span>
                </div>
              )}

              <div className="rounded-lg border border-slate-200 bg-slate-50 p-3.5">
                <div className="mb-1 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                  Ticket Body (XSS-Safe Escaped Text)
                </div>
                <p className="whitespace-pre-wrap break-words text-sm text-slate-800">
                  {selectedTicket.body}
                </p>
              </div>

              <div className="rounded-lg border border-slate-200 p-4">
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wide text-slate-700">
                    Optimistic Agent Review Controls
                  </h3>
                  {patchPending && (
                    <span className="inline-flex items-center gap-1 text-[11px] text-indigo-600">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Syncing...
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Category (Auto: {selectedTicket.autoCategory})
                    </label>
                    <select
                      value={selectedTicket.category}
                      onChange={(e) =>
                        void handleOptimisticPatch({
                          category: e.target.value as TicketCategory,
                        })
                      }
                      className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
                    >
                      <option value="BILLING">BILLING</option>
                      <option value="BUG">BUG</option>
                      <option value="FEATURE_REQUEST">FEATURE_REQUEST</option>
                      <option value="LOGIN">LOGIN</option>
                      <option value="DELIVERY">DELIVERY</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Priority
                    </label>
                    <select
                      value={selectedTicket.priority}
                      onChange={(e) =>
                        void handleOptimisticPatch({
                          priority: e.target.value as TicketPriority,
                        })
                      }
                      className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
                    >
                      <option value="LOW">LOW</option>
                      <option value="MEDIUM">MEDIUM</option>
                      <option value="HIGH">HIGH</option>
                      <option value="URGENT">URGENT</option>
                    </select>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px] font-medium text-slate-600">
                      Status
                    </label>
                    <select
                      value={selectedTicket.status}
                      onChange={(e) =>
                        void handleOptimisticPatch({
                          status: e.target.value as TicketStatus,
                        })
                      }
                      className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium"
                    >
                      <option value="OPEN">OPEN</option>
                      <option value="IN_PROGRESS">IN_PROGRESS</option>
                      <option value="RESOLVED">RESOLVED</option>
                      <option value="CLOSED">CLOSED</option>
                    </select>
                  </div>
                </div>
              </div>

              {/* Immutable Audit Trail */}
              <div>
                <div className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-slate-700">
                  <History className="h-3.5 w-3.5" />
                  Audit Trail (ticket_events)
                </div>
                {detailLoading ? (
                  <div className="flex items-center gap-2 py-4 text-xs text-slate-500">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Loading audit events...
                  </div>
                ) : ticketEvents.length === 0 ? (
                  <p className="rounded-lg border border-dashed border-slate-200 p-4 text-center text-xs text-slate-500">
                    No agent modifications recorded yet.
                  </p>
                ) : (
                  <ul className="space-y-2">
                    {ticketEvents.map((ev) => (
                      <li
                        key={ev.id}
                        className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"
                      >
                        <div className="flex items-center justify-between font-medium text-slate-800">
                          <span>
                            Updated <code>{ev.field}</code>:{" "}
                            <span className="line-through text-slate-400">
                              {ev.oldValue ?? "null"}
                            </span>{" "}
                            →{" "}
                            <span className="text-indigo-700">
                              {ev.newValue ?? "null"}
                            </span>
                          </span>
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-[11px] text-slate-500">
                          <Clock className="h-3 w-3" />
                          <span>{ev.actor}</span>
                          <span>·</span>
                          <span>{formatLocalDateTime(ev.createdAt)}</span>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Re-Import Feed Modal */}
      {importOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-xl rounded-xl bg-white p-6 shadow-xl">
            <div className="mb-4 flex items-center justify-between">
              <h2 className="text-lg font-bold text-slate-900">
                Idempotent Ticket Feed Import
              </h2>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleImportFeed} className="space-y-4">
              <p className="text-xs text-slate-600">
                Posts to <code>POST /api/tickets/import</code>. Existing tickets
                with <code>isHumanOverride = true</code> keep their human
                category untouched.
              </p>

              <textarea
                rows={10}
                value={importJson}
                onChange={(e) => setImportJson(e.target.value)}
                className="w-full rounded-lg border border-slate-300 p-3 font-mono text-xs focus:border-indigo-500 focus:outline-none"
              />

              {importError && (
                <div className="rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
                  {importError}
                </div>
              )}

              {importResult && (
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
                  Imported: <strong>{importResult.importedCount}</strong> ·
                  Updated: <strong>{importResult.updatedCount}</strong> ·
                  Skipped (Human Override):{" "}
                  <strong>{importResult.skippedOverrideCount}</strong> · Total:{" "}
                  <strong>{importResult.total}</strong>
                </div>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setImportOpen(false)}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Close
                </button>
                <button
                  type="submit"
                  disabled={importLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {importLoading && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Run Import
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
