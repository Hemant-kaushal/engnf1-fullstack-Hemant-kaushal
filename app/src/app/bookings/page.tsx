"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  CalendarCheck,
  Loader2,
  X,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { BookingDTO } from "@/lib/mappers";
import { formatLocalDateTime, statusBadgeClass } from "@/lib/ui-helpers";

interface PaginatedBookings {
  data: BookingDTO[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export default function MyBookingsPage() {
  const { user, loading: authLoading } = useAuth();

  const [bookings, setBookings] = useState<BookingDTO[]>([]);
  const [statusFilter, setStatusFilter] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(0);

  const [cancelTarget, setCancelTarget] = useState<BookingDTO | null>(null);
  const [cancelPending, setCancelPending] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  const fetchBookings = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      if (statusFilter) params.set("status", statusFilter);
      const res = await apiFetch<PaginatedBookings>(
        `/api/bookings/mine?${params.toString()}`
      );
      setBookings(res.data);
      setTotal(res.total);
      setTotalPages(res.totalPages);
      setNowMs(Date.now());
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to load your bookings"
      );
    } finally {
      setLoading(false);
    }
  }, [user, page, statusFilter]);

  useEffect(() => {
    if (!user) return;
    const t = setTimeout(() => {
      void fetchBookings();
    }, 0);
    return () => clearTimeout(t);
  }, [user, fetchBookings]);

  async function confirmCancel() {
    if (!cancelTarget) return;
    setActionError(null);
    setCancelPending(true);
    try {
      await apiFetch(`/api/bookings/${cancelTarget.id}/cancel`, {
        method: "PATCH",
      });
      setCancelTarget(null);
      await fetchBookings();
    } catch (err) {
      setActionError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to cancel booking"
      );
    } finally {
      setCancelPending(false);
    }
  }

  if (authLoading || !user) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">My Bookings</h1>
          <p className="text-sm text-slate-600">
            Track slot requests and cancel upcoming reservations (max 3 future
            PENDING/APPROVED bookings).
          </p>
        </div>

        <select
          value={statusFilter}
          onChange={(e) => {
            setStatusFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm"
          aria-label="Filter bookings by status"
        >
          <option value="">All Statuses</option>
          <option value="PENDING">PENDING</option>
          <option value="APPROVED">APPROVED</option>
          <option value="REJECTED">REJECTED</option>
          <option value="CANCELLED">CANCELLED</option>
        </select>
      </div>

      {actionError && (
        <div className="mb-4 flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {error ? (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : loading ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white py-16 text-sm text-slate-500">
          <Loader2 className="mb-2 h-6 w-6 animate-spin text-indigo-600" />
          Loading your bookings...
        </div>
      ) : bookings.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white py-16 text-center">
          <CalendarCheck className="mb-2 h-8 w-8 text-slate-400" />
          <p className="text-sm font-semibold text-slate-700">
            No bookings found
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Visit the Resources tab to reserve a room, lab, or equipment slot.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xs">
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Resource</th>
                  <th className="px-4 py-3">Time Window (Local)</th>
                  <th className="px-4 py-3">Purpose</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {bookings.map((b) => {
                  const isFuture =
                    nowMs > 0 && new Date(b.startTime).getTime() > nowMs;
                  const canCancel =
                    isFuture &&
                    (b.status === "PENDING" || b.status === "APPROVED");
                  return (
                    <tr key={b.id}>
                      <td className="px-4 py-3">
                        <div className="font-semibold text-slate-900">
                          {b.resourceName || b.resourceId}
                        </div>
                        {b.resourceType && (
                          <div className="text-[11px] text-slate-500">
                            {b.resourceType}
                          </div>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-700">
                        <div>{formatLocalDateTime(b.startTime)}</div>
                        <div className="text-slate-500">
                          to {formatLocalDateTime(b.endTime)}
                        </div>
                      </td>
                      <td className="max-w-xs px-4 py-3 text-xs text-slate-700">
                        <p className="break-words">{b.purpose}</p>
                        {b.decisionNote && (
                          <p className="mt-1 text-[11px] font-medium text-rose-700">
                            Admin Note: {b.decisionNote}
                          </p>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <span
                          className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-semibold ${statusBadgeClass(
                            b.status
                          )}`}
                        >
                          {b.status}
                        </span>
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-right">
                        {canCancel ? (
                          <button
                            type="button"
                            onClick={() => {
                              setActionError(null);
                              setCancelTarget(b);
                            }}
                            className="inline-flex items-center gap-1 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700 hover:bg-rose-100"
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            Cancel
                          </button>
                        ) : (
                          <span className="text-xs text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="flex items-center justify-between border-t border-slate-200 px-4 py-3 text-xs text-slate-600">
            <span>
              Page <strong>{page}</strong> of{" "}
              <strong>{Math.max(1, totalPages)}</strong> ({total} bookings)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="rounded-md border border-slate-300 px-3 py-1 font-medium hover:bg-slate-50 disabled:opacity-40"
              >
                Prev
              </button>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((p) => p + 1)}
                className="rounded-md border border-slate-300 px-3 py-1 font-medium hover:bg-slate-50 disabled:opacity-40"
              >
                Next
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Cancel Confirmation Modal */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-base font-bold text-slate-900">
                Cancel Reservation?
              </h2>
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="rounded p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600">
              Are you sure you want to cancel your booking for{" "}
              <strong>
                {cancelTarget.resourceName || cancelTarget.resourceId}
              </strong>{" "}
              starting at{" "}
              <strong>{formatLocalDateTime(cancelTarget.startTime)}</strong>?
              This frees the slot for other agents.
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Keep Booking
              </button>
              <button
                type="button"
                disabled={cancelPending}
                onClick={() => void confirmCancel()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
              >
                {cancelPending && (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                )}
                Confirm Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
