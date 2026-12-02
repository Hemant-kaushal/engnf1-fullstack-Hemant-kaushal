"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Check,
  Loader2,
  Plus,
  Power,
  X,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { BookingDTO, ResourceDTO, ResourceType } from "@/lib/mappers";
import { formatLocalDateTime, statusBadgeClass } from "@/lib/ui-helpers";

interface AdminStats {
  activeResources: number;
  bookingsByStatus: {
    PENDING: number;
    APPROVED: number;
    REJECTED: number;
    CANCELLED: number;
  };
  topResources: Array<{
    id: string;
    name: string;
    type: string;
    bookingCount: number;
  }>;
  ticketStats: {
    total: number;
    open: number;
    reviewedCount: number;
    overrideCount: number;
    modelAgreementRate: number;
  };
}

export default function AdminPage() {
  const { user, loading: authLoading } = useAuth();

  const [stats, setStats] = useState<AdminStats | null>(null);
  const [resources, setResources] = useState<ResourceDTO[]>([]);
  const [bookings, setBookings] = useState<BookingDTO[]>([]);
  const [bookingStatusFilter, setBookingStatusFilter] = useState("");
  const [bookingResourceFilter, setBookingResourceFilter] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(0);

  // Create Resource Form
  const [newName, setNewName] = useState("");
  const [newType, setNewType] = useState<ResourceType>("LAB");
  const [newCapacity, setNewCapacity] = useState("4");
  const [newDesc, setNewDesc] = useState("");
  const [creatingResource, setCreatingResource] = useState(false);

  // Reject Note Modal
  const [rejectTarget, setRejectTarget] = useState<BookingDTO | null>(null);
  const [rejectNote, setRejectNote] = useState("");
  const [rejectPending, setRejectPending] = useState(false);

  const loadAll = useCallback(async () => {
    if (!user || user.role !== "ADMIN") return;
    setLoading(true);
    setError(null);
    try {
      const bParams = new URLSearchParams();
      bParams.set("limit", "25");
      if (bookingStatusFilter) bParams.set("status", bookingStatusFilter);
      if (bookingResourceFilter) bParams.set("resourceId", bookingResourceFilter);

      const [statsRes, resList, bookingsRes] = await Promise.all([
        apiFetch<AdminStats>("/api/admin/stats"),
        apiFetch<{ data: ResourceDTO[] }>("/api/resources?limit=50"),
        apiFetch<{ data: BookingDTO[] }>(`/api/bookings?${bParams.toString()}`),
      ]);
      setStats(statsRes);
      setResources(resList.data);
      setBookings(bookingsRes.data);
      setNowMs(Date.now());
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to load admin dashboard"
      );
    } finally {
      setLoading(false);
    }
  }, [user, bookingStatusFilter, bookingResourceFilter]);

  useEffect(() => {
    if (!user || user.role !== "ADMIN") return;
    const t = setTimeout(() => {
      void loadAll();
    }, 0);
    return () => clearTimeout(t);
  }, [user, loadAll]);

  async function handleCreateResource(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    setCreatingResource(true);
    try {
      await apiFetch("/api/resources", {
        method: "POST",
        body: JSON.stringify({
          name: newName,
          type: newType,
          capacity: Number(newCapacity),
          description: newDesc || null,
        }),
      });
      setNewName("");
      setNewDesc("");
      await loadAll();
    } catch (err) {
      setActionError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to create resource"
      );
    } finally {
      setCreatingResource(false);
    }
  }

  async function toggleResourceActive(r: ResourceDTO) {
    setActionError(null);
    try {
      await apiFetch(`/api/resources/${r.id}`, {
        method: "PATCH",
        body: JSON.stringify({ isActive: !r.isActive }),
      });
      await loadAll();
    } catch (err) {
      setActionError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to update resource status"
      );
    }
  }

  async function handleApprove(bookingId: string) {
    setActionError(null);
    try {
      await apiFetch(`/api/bookings/${bookingId}/approve`, { method: "PATCH" });
      await loadAll();
    } catch (err) {
      setActionError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to approve booking"
      );
    }
  }

  async function handleRejectSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!rejectTarget) return;
    setActionError(null);
    setRejectPending(true);
    try {
      await apiFetch(`/api/bookings/${rejectTarget.id}/reject`, {
        method: "PATCH",
        body: JSON.stringify({ note: rejectNote }),
      });
      setRejectTarget(null);
      setRejectNote("");
      await loadAll();
    } catch (err) {
      setActionError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to reject booking"
      );
    } finally {
      setRejectPending(false);
    }
  }

  if (authLoading || !user || user.role !== "ADMIN") {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-8 px-4 py-6 sm:px-6">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">
          Admin Operations & Analytics
        </h1>
        <p className="text-sm text-slate-600">
          Manage resource inventory, review booking requests, and monitor
          system metrics.
        </p>
      </div>

      {actionError && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-xs text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{actionError}</span>
        </div>
      )}

      {error ? (
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      ) : loading ? (
        <div className="flex items-center justify-center rounded-xl border border-slate-200 bg-white py-16 text-sm text-slate-500">
          <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-600" />
          Loading admin console...
        </div>
      ) : (
        <>
          {/* Analytics Dashboard */}
          {stats && (
            <section className="space-y-4">
              <div className="flex items-center gap-2 text-sm font-bold text-slate-800">
                <BarChart3 className="h-4 w-4 text-indigo-600" />
                Analytics Overview
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-xs text-slate-500">Active Resources</div>
                  <div className="mt-1 text-2xl font-bold text-slate-900">
                    {stats.activeResources}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-xs text-slate-500">
                    Bookings by Status
                  </div>
                  <div className="mt-1.5 grid grid-cols-2 gap-1 text-xs">
                    <span>PENDING: {stats.bookingsByStatus.PENDING}</span>
                    <span>APPROVED: {stats.bookingsByStatus.APPROVED}</span>
                    <span>REJECTED: {stats.bookingsByStatus.REJECTED}</span>
                    <span>CANCELLED: {stats.bookingsByStatus.CANCELLED}</span>
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-xs text-slate-500">
                    Ticket Triage Health
                  </div>
                  <div className="mt-1 text-xl font-bold text-indigo-600">
                    {stats.ticketStats.modelAgreementRate}% agreement
                  </div>
                  <div className="mt-1 text-[11px] text-slate-500">
                    Reviewed: {stats.ticketStats.reviewedCount} /{" "}
                    {stats.ticketStats.total} · Overrides:{" "}
                    {stats.ticketStats.overrideCount}
                  </div>
                </div>
                <div className="rounded-xl border border-slate-200 bg-white p-4">
                  <div className="text-xs text-slate-500">Top 3 Resources</div>
                  <ul className="mt-1.5 space-y-1 text-xs text-slate-700">
                    {stats.topResources.map((tr) => (
                      <li key={tr.id} className="flex justify-between">
                        <span className="truncate pr-2">{tr.name}</span>
                        <span className="font-semibold">{tr.bookingCount}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </section>
          )}

          {/* Admin Bookings Approval Queue */}
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <h2 className="text-base font-bold text-slate-900">
                Booking Requests ({bookings.length})
              </h2>
              <div className="flex flex-wrap gap-2">
                <select
                  value={bookingStatusFilter}
                  onChange={(e) => setBookingStatusFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                >
                  <option value="">All Statuses</option>
                  <option value="PENDING">PENDING</option>
                  <option value="APPROVED">APPROVED</option>
                  <option value="REJECTED">REJECTED</option>
                  <option value="CANCELLED">CANCELLED</option>
                </select>
                <select
                  value={bookingResourceFilter}
                  onChange={(e) => setBookingResourceFilter(e.target.value)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs"
                >
                  <option value="">All Resources</option>
                  {resources.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {bookings.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-500">
                No bookings match the selected filters.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5">Requester</th>
                      <th className="px-3 py-2.5">Resource</th>
                      <th className="px-3 py-2.5">Slot (Local)</th>
                      <th className="px-3 py-2.5">Purpose</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5 text-right">Decision</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {bookings.map((b) => {
                      const isPending = b.status === "PENDING";
                      const isFuture =
                        nowMs > 0 && new Date(b.startTime).getTime() > nowMs;
                      return (
                        <tr key={b.id}>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-slate-900">
                              {b.userName || b.userId}
                            </div>
                            <div className="text-slate-500">{b.userEmail}</div>
                          </td>
                          <td className="px-3 py-2.5 font-medium text-slate-800">
                            {b.resourceName || b.resourceId}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-slate-600">
                            {formatLocalDateTime(b.startTime)}
                          </td>
                          <td className="max-w-xs px-3 py-2.5 text-slate-700">
                            <p className="break-words">{b.purpose}</p>
                            {b.decisionNote && (
                              <p className="mt-0.5 text-[11px] text-rose-700">
                                Note: {b.decisionNote}
                              </p>
                            )}
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5">
                            <span
                              className={`inline-flex rounded-full border px-2 py-0.5 font-semibold ${statusBadgeClass(
                                b.status
                              )}`}
                            >
                              {b.status}
                            </span>
                          </td>
                          <td className="whitespace-nowrap px-3 py-2.5 text-right">
                            {isPending && isFuture ? (
                              <div className="inline-flex gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => void handleApprove(b.id)}
                                  className="inline-flex items-center gap-1 rounded bg-emerald-600 px-2.5 py-1 font-semibold text-white hover:bg-emerald-700"
                                >
                                  <Check className="h-3 w-3" />
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setRejectNote("");
                                    setRejectTarget(b);
                                  }}
                                  className="inline-flex items-center gap-1 rounded bg-rose-600 px-2.5 py-1 font-semibold text-white hover:bg-rose-700"
                                >
                                  <X className="h-3 w-3" />
                                  Reject
                                </button>
                              </div>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* Admin Resources CRUD & Active Toggle */}
          <section className="grid grid-cols-1 gap-6 lg:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
              <h2 className="mb-3 flex items-center gap-1.5 text-base font-bold text-slate-900">
                <Plus className="h-4 w-4 text-indigo-600" />
                Add Resource
              </h2>
              <form onSubmit={handleCreateResource} className="space-y-3">
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Name (3–60 chars)
                  </label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={60}
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Staging Rack C"
                    className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Type
                    </label>
                    <select
                      value={newType}
                      onChange={(e) =>
                        setNewType(e.target.value as ResourceType)
                      }
                      className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs"
                    >
                      <option value="ROOM">ROOM</option>
                      <option value="LAB">LAB</option>
                      <option value="EQUIPMENT">EQUIPMENT</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-slate-700">
                      Capacity (1–500)
                    </label>
                    <input
                      type="number"
                      required
                      min={1}
                      max={500}
                      value={newCapacity}
                      onChange={(e) => setNewCapacity(e.target.value)}
                      className="w-full rounded-lg border border-slate-300 px-3 py-1.5 text-xs"
                    />
                  </div>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-slate-700">
                    Description (optional)
                  </label>
                  <textarea
                    rows={2}
                    maxLength={300}
                    value={newDesc}
                    onChange={(e) => setNewDesc(e.target.value)}
                    className="w-full rounded-lg border border-slate-300 p-2 text-xs"
                  />
                </div>
                <button
                  type="submit"
                  disabled={creatingResource}
                  className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-indigo-600 px-3 py-2 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-60"
                >
                  {creatingResource && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Create Resource
                </button>
              </form>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
              <h2 className="mb-3 text-base font-bold text-slate-900">
                All Resources ({resources.length})
              </h2>
              <div className="overflow-x-auto">
                <table className="min-w-full divide-y divide-slate-200 text-left text-xs">
                  <thead className="bg-slate-50 font-semibold uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5">Name</th>
                      <th className="px-3 py-2.5">Type</th>
                      <th className="px-3 py-2.5">Capacity</th>
                      <th className="px-3 py-2.5">State</th>
                      <th className="px-3 py-2.5 text-right">Toggle</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {resources.map((r) => (
                      <tr key={r.id}>
                        <td className="px-3 py-2.5 font-semibold text-slate-900">
                          {r.name}
                        </td>
                        <td className="px-3 py-2.5 text-slate-600">{r.type}</td>
                        <td className="px-3 py-2.5 text-slate-600">
                          {r.capacity}
                        </td>
                        <td className="px-3 py-2.5">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${
                              r.isActive
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-slate-200 text-slate-600"
                            }`}
                          >
                            {r.isActive ? "Active" : "Inactive"}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <button
                            type="button"
                            onClick={() => void toggleResourceActive(r)}
                            className="inline-flex items-center gap-1 rounded border border-slate-300 px-2.5 py-1 font-medium text-slate-700 hover:bg-slate-50"
                          >
                            <Power className="h-3 w-3" />
                            {r.isActive ? "Deactivate" : "Activate"}
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </section>
        </>
      )}

      {/* Reject Note Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-md rounded-xl bg-white p-6 shadow-xl">
            <h2 className="mb-2 text-base font-bold text-slate-900">
              Reject Booking
            </h2>
            <p className="mb-3 text-xs text-slate-600">
              Provide a required rejection note (5–200 chars) for{" "}
              <strong>{rejectTarget.resourceName}</strong>.
            </p>
            <form onSubmit={handleRejectSubmit} className="space-y-4">
              <textarea
                rows={3}
                required
                minLength={5}
                maxLength={200}
                value={rejectNote}
                onChange={(e) => setRejectNote(e.target.value)}
                placeholder="Reason for rejection (e.g., Scheduled lab maintenance)..."
                className="w-full rounded-lg border border-slate-300 p-2.5 text-xs focus:border-indigo-500 focus:outline-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectTarget(null)}
                  className="rounded-lg border border-slate-300 px-3.5 py-2 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={rejectPending}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-60"
                >
                  {rejectPending && (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  )}
                  Reject Booking
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
