"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Layers,
  Loader2,
  Search,
  Users,
} from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { ApiClientError, apiFetch } from "@/lib/api-client";
import { ResourceDTO } from "@/lib/mappers";

interface PaginatedResources {
  data: ResourceDTO[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export default function ResourcesPage() {
  const { user, loading: authLoading } = useAuth();

  const [resources, setResources] = useState<ResourceDTO[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);

  const [searchInput, setSearchInput] = useState("");
  const [debouncedSearch, setDebouncedSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [minCapacity, setMinCapacity] = useState("");

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
      setPage(1);
    }, 250);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const fetchResources = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      if (debouncedSearch.trim()) params.set("search", debouncedSearch.trim());
      if (typeFilter) params.set("type", typeFilter);
      if (minCapacity.trim()) params.set("minCapacity", minCapacity.trim());

      const res = await apiFetch<PaginatedResources>(
        `/api/resources?${params.toString()}`
      );
      setResources(res.data);
      setTotal(res.total);
      setTotalPages(res.totalPages);
    } catch (err) {
      setError(
        err instanceof ApiClientError
          ? err.message
          : "Failed to load resources"
      );
    } finally {
      setLoading(false);
    }
  }, [user, page, debouncedSearch, typeFilter, minCapacity]);

  useEffect(() => {
    if (!user) return;
    const t = setTimeout(() => {
      void fetchResources();
    }, 0);
    return () => clearTimeout(t);
  }, [user, fetchResources]);

  if (authLoading || !user) {
    return (
      <div className="flex min-h-[60vh] items-center justify-center">
        <Loader2 className="h-6 w-6 animate-spin text-indigo-600" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
      <div className="mb-6">
        <h1 className="text-2xl font-bold text-slate-900">
          SlotSync Resources
        </h1>
        <p className="text-sm text-slate-600">
          Browse rooms, labs, and diagnostic equipment to check 30-minute slot
          availability and reserve time.
        </p>
      </div>

      {/* Filters */}
      <div className="mb-6 grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-white p-4 sm:grid-cols-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search resource name or notes..."
            className="w-full rounded-lg border border-slate-300 py-2 pl-9 pr-3 text-sm focus:border-indigo-500 focus:outline-none"
          />
        </div>

        <select
          value={typeFilter}
          onChange={(e) => {
            setTypeFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
          aria-label="Filter by resource type"
        >
          <option value="">All Resource Types</option>
          <option value="ROOM">ROOM</option>
          <option value="LAB">LAB</option>
          <option value="EQUIPMENT">EQUIPMENT</option>
        </select>

        <input
          type="number"
          min={1}
          max={500}
          value={minCapacity}
          onChange={(e) => {
            setMinCapacity(e.target.value);
            setPage(1);
          }}
          placeholder="Min capacity (e.g. 4)"
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-indigo-500 focus:outline-none"
        />
      </div>

      {error ? (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      ) : loading ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white py-16 text-sm text-slate-500">
          <Loader2 className="mb-2 h-6 w-6 animate-spin text-indigo-600" />
          Loading resources...
        </div>
      ) : resources.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white py-16 text-center">
          <Layers className="mb-2 h-8 w-8 text-slate-400" />
          <p className="text-sm font-semibold text-slate-700">
            No matching resources found
          </p>
          <p className="mt-1 text-xs text-slate-500">
            Adjust search, type, or minimum capacity filters.
          </p>
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            {resources.map((res) => (
              <div
                key={res.id}
                className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-5 shadow-xs transition hover:border-indigo-300"
              >
                <div>
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                      {res.type}
                    </span>
                    <div className="flex items-center gap-2">
                      {!res.isActive && (
                        <span className="rounded-md bg-rose-100 px-2 py-0.5 text-[11px] font-semibold text-rose-700">
                          Inactive
                        </span>
                      )}
                      <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600">
                        <Users className="h-3.5 w-3.5" />
                        Cap: {res.capacity}
                      </span>
                    </div>
                  </div>
                  <h2 className="text-base font-bold text-slate-900">
                    {res.name}
                  </h2>
                  <p className="mt-1.5 text-xs text-slate-600">
                    {res.description || "No description provided."}
                  </p>
                </div>

                <Link
                  href={`/resources/${res.id}`}
                  className="mt-4 inline-flex items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white transition hover:bg-indigo-600"
                >
                  Check Availability & Book
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            ))}
          </div>

          {/* Pagination */}
          <div className="mt-6 flex items-center justify-between rounded-xl border border-slate-200 bg-white px-4 py-3 text-xs text-slate-600">
            <span>
              Page <strong>{page}</strong> of{" "}
              <strong>{Math.max(1, totalPages)}</strong> ({total} resources)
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
        </>
      )}
    </div>
  );
}
