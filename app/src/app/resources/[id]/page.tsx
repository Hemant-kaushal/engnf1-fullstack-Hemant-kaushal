"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  CheckCircle2,
  Clock,
  Loader2,
  Users,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { ResourceDTO, TicketDTO } from "@/lib/mappers";
import { formatLocalTime } from "@/lib/ui-helpers";

interface AvailabilitySlot {
  startTime: string;
  endTime: string;
  status: string;
}

function getDefaultLocalDate(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function buildHalfHourSlotsForLocalDate(dateStr: string): string[] {
  const localMidnight = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(localMidnight.getTime())) return [];
  const alignedStart =
    Math.ceil(localMidnight.getTime() / (30 * 60_000)) * (30 * 60_000);
  const slots: string[] = [];
  for (let i = 0; i < 48; i += 1) {
    slots.push(new Date(alignedStart + i * 30 * 60_000).toISOString());
  }
  return slots;
}

export default function ResourceDetailPage() {
  const params = useParams<{ id: string }>();
  const resourceId = params.id;
  const { user, loading: authLoading } = useAuth();

  const [resource, setResource] = useState<ResourceDTO | null>(null);
  const [tickets, setTickets] = useState<TicketDTO[]>([]);
  const [selectedDate, setSelectedDate] = useState(getDefaultLocalDate);
  const [bookedSlots, setBookedSlots] = useState<AvailabilitySlot[]>([]);
  const [nowMs, setNowMs] = useState(0);

  const daySlots = useMemo(
    () => buildHalfHourSlotsForLocalDate(selectedDate),
    [selectedDate]
  );

  const [startIso, setStartIso] = useState(() => daySlots[0] ?? "");
  const [endIso, setEndIso] = useState(() =>
    daySlots[0]
      ? new Date(new Date(daySlots[0]).getTime() + 30 * 60_000).toISOString()
      : ""
  );
  const [purpose, setPurpose] = useState("");
  const [ticketId, setTicketId] = useState("");

  const [pageLoading, setPageLoading] = useState(true);
  const [availLoading, setAvailLoading] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitSuccess, setSubmitSuccess] = useState<string | null>(null);

  const fetchAvailability = useCallback(async () => {
    if (!user || !resourceId || daySlots.length === 0) return;
    setAvailLoading(true);
    try {
      const from = daySlots[0];
      const to = new Date(
        new Date(daySlots[daySlots.length - 1]).getTime() + 30 * 60_000
      ).toISOString();
      const res = await apiFetch<{ bookings: AvailabilitySlot[] }>(
        `/api/resources/${resourceId}/availability?from=${encodeURIComponent(
          from
        )}&to=${encodeURIComponent(to)}`
      );
      setBookedSlots(res.bookings);
      setNowMs(Date.now());
    } catch {
      // Handled gracefully
    } finally {
      setAvailLoading(false);
    }
  }, [user, resourceId, daySlots]);

  useEffect(() => {
    if (!user || !resourceId) return;
    async function load() {
      setPageLoading(true);
      setPageError(null);
      try {
        const [resData, ticketData] = await Promise.all([
          apiFetch<ResourceDTO>(`/api/resources/${resourceId}`),
          apiFetch<{ data: TicketDTO[] }>("/api/tickets?limit=50"),
        ]);
        setResource(resData);
        setTickets(ticketData.data);
      } catch (err) {
        setPageError(
          err instanceof ApiClientError
            ? err.message
            : "Unable to load resource details"
        );
      } finally {
        setPageLoading(false);
      }
    }
    void load();
  }, [user, resourceId]);

  useEffect(() => {
    if (!user || !resource) return;
    const t = setTimeout(() => {
      void fetchAvailability();
    }, 0);
    return () => clearTimeout(t);
  }, [user, resource, fetchAvailability]);

  const endTimeOptions = useMemo(() => {
    if (!startIso) return [];
    const startMs = new Date(startIso).getTime();
    return Array.from({ length: 8 }, (_, idx) => {
      const mins = (idx + 1) * 30;
      return {
        iso: new Date(startMs + mins * 60_000).toISOString(),
        label: `${formatLocalTime(
          new Date(startMs + mins * 60_000).toISOString()
        )} (${mins} min)`,
      };
    });
  }, [startIso]);

  function getSlotStatus(slotStartIso: string): string | null {
    const s = new Date(slotStartIso).getTime();
    const e = s + 30 * 60_000;
    const match = bookedSlots.find(
      (b) =>
        new Date(b.startTime).getTime() < e &&
        new Date(b.endTime).getTime() > s
    );
    return match ? match.status : null;
  }

  async function handleBookSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitError(null);
    setSubmitSuccess(null);
    setSubmitting(true);
    try {
      await apiFetch("/api/bookings", {
        method: "POST",
        body: JSON.stringify({
          resourceId,
          startTime: startIso,
          endTime: endIso,
          purpose,
          ticketId: ticketId || null,
        }),
      });
      setPurpose("");
      setSubmitSuccess(
        "Booking created in PENDING status. Track it in My Bookings."
      );
      await fetchAvailability();
    } catch (err) {
      setSubmitError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to create booking"
      );
    } finally {
      setSubmitting(false);
    }
  }

  if (authLoading || !user) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
      </div>
    );
  }

  if (pageLoading) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center text-sm text-slate-500">
        <Loader2 className="mr-2 h-5 w-5 animate-spin text-indigo-600" />
        Loading resource...
      </div>
    );
  }

  if (pageError || !resource) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-8">
        <Link
          href="/resources"
          className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Resources
        </Link>
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{pageError || "Resource not found"}</span>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
      <Link
        href="/resources"
        className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-700"
      >
        <ArrowLeft className="h-4 w-4" />
        Back to Resources
      </Link>

      <div className="mb-6 rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded bg-indigo-50 px-2 py-0.5 text-xs font-bold text-indigo-700">
            {resource.type}
          </span>
          <span className="inline-flex items-center gap-1 text-xs text-slate-600">
            <Users className="h-3.5 w-3.5" />
            Capacity {resource.capacity}
          </span>
          {!resource.isActive && (
            <span className="rounded bg-rose-100 px-2 py-0.5 text-xs font-semibold text-rose-700">
              Inactive (Bookings Disabled)
            </span>
          )}
        </div>
        <h1 className="mt-2 text-2xl font-bold text-slate-900">
          {resource.name}
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          {resource.description || "No description provided."}
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {/* Availability Grid */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-2">
          <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="flex items-center gap-1.5 text-base font-bold text-slate-900">
                <Calendar className="h-4 w-4 text-indigo-600" />
                30-Minute Availability (Local Time)
              </h2>
              <p className="text-xs text-slate-500">
                Click an open slot to pre-fill start time. API stores UTC ISO
                timestamps.
              </p>
            </div>
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => {
                const nextDate = e.target.value;
                setSelectedDate(nextDate);
                const nextSlots = buildHalfHourSlotsForLocalDate(nextDate);
                if (nextSlots.length > 0) {
                  setStartIso(nextSlots[0]);
                  setEndIso(
                    new Date(
                      new Date(nextSlots[0]).getTime() + 30 * 60_000
                    ).toISOString()
                  );
                }
              }}
              className="rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
            />
          </div>

          {availLoading ? (
            <div className="flex items-center justify-center py-12 text-xs text-slate-500">
              <Loader2 className="mr-2 h-4 w-4 animate-spin text-indigo-600" />
              Checking slot availability...
            </div>
          ) : (
            <div className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6">
              {daySlots.map((slotIso) => {
                const blockedStatus = getSlotStatus(slotIso);
                const isPast =
                  nowMs > 0 && new Date(slotIso).getTime() <= nowMs;
                const isSelected = startIso === slotIso;
                const disabled = Boolean(blockedStatus) || isPast;

                return (
                  <button
                    key={slotIso}
                    type="button"
                    disabled={disabled}
                    onClick={() => {
                      setStartIso(slotIso);
                      setEndIso(
                        new Date(
                          new Date(slotIso).getTime() + 30 * 60_000
                        ).toISOString()
                      );
                    }}
                    className={`rounded-lg border px-2 py-2 text-center text-xs font-medium transition ${
                      blockedStatus
                        ? "cursor-not-allowed border-rose-200 bg-rose-50 text-rose-700"
                        : isPast
                        ? "cursor-not-allowed border-slate-200 bg-slate-100 text-slate-400"
                        : isSelected
                        ? "border-indigo-600 bg-indigo-600 text-white"
                        : "border-emerald-200 bg-emerald-50 text-emerald-800 hover:border-indigo-400"
                    }`}
                  >
                    <div>{formatLocalTime(slotIso)}</div>
                    <div className="text-[10px] opacity-80">
                      {blockedStatus ? blockedStatus : isPast ? "Past" : "Open"}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Booking Form */}
        <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs">
          <h2 className="mb-3 flex items-center gap-1.5 text-base font-bold text-slate-900">
            <Clock className="h-4 w-4 text-indigo-600" />
            Book Slot
          </h2>

          {submitError && (
            <div className="mb-3 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-700">
              {submitError}
            </div>
          )}
          {submitSuccess && (
            <div className="mb-3 flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-xs text-emerald-800">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{submitSuccess}</span>
            </div>
          )}

          <form onSubmit={handleBookSubmit} className="space-y-3.5">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Start Time (Local)
              </label>
              <select
                value={startIso}
                onChange={(e) => {
                  const nextStart = e.target.value;
                  setStartIso(nextStart);
                  setEndIso(
                    new Date(
                      new Date(nextStart).getTime() + 30 * 60_000
                    ).toISOString()
                  );
                }}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                {daySlots.map((s) => (
                  <option key={s} value={s}>
                    {formatLocalTime(s)} (UTC {new Date(s).toISOString().slice(11, 16)})
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                End Time / Duration (30–240 min)
              </label>
              <select
                value={endIso}
                onChange={(e) => setEndIso(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                {endTimeOptions.map((opt) => (
                  <option key={opt.iso} value={opt.iso}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Purpose (5–200 chars)
              </label>
              <textarea
                rows={3}
                required
                minLength={5}
                maxLength={200}
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="Describe troubleshooting or lab test purpose..."
                className="w-full rounded-lg border border-slate-300 p-2.5 text-xs focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Linked Ticket (Optional)
              </label>
              <select
                value={ticketId}
                onChange={(e) => setTicketId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs"
              >
                <option value="">None</option>
                {tickets.map((t) => (
                  <option key={t.id} value={t.id}>
                    [{t.priority}] {t.subject.slice(0, 48)}
                  </option>
                ))}
              </select>
            </div>

            <button
              type="submit"
              disabled={submitting || !resource.isActive}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-indigo-700 disabled:opacity-50"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {resource.isActive ? "Request Booking" : "Resource Inactive"}
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}
