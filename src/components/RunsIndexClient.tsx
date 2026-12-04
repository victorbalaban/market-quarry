"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ArrowUpRight,
  Check,
  Copy,
  Info,
  Search,
  Terminal,
  X,
} from "lucide-react";
import { DeleteRunButton } from "@/components/DeleteRunButton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { RunSummary } from "@/db/repository";

type SortKey =
  | "updatedAt"
  | "productCount"
  | "medianNetEur"
  | "medianPrice"
  | "saturationScore";
type SortDir = "asc" | "desc";
type TypeFilter = "all" | "physical" | "digital_saas";
type StatusFilter = "all" | "completed" | "active" | "failed";

const DEFAULT_COMMAND =
  '/marketquarry "<niche>" --regions=RO,EU,US --include-dtc=true';
const DEMO_COMMAND =
  '/marketquarry "portable espresso maker" --regions=RO,EU,US --include-dtc=true';

function formatMoney(n: number | null, currency: "USD" | "EUR") {
  if (n === null) return "—";
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}

function formatDate(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(date);
}

function formatTimestamp(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return `${date.toISOString().replace("T", " ").slice(0, 16)} UTC`;
}

function getSaturationTier(score: number): {
  label: string;
  className: string;
} {
  if (score < 35) {
    return {
      label: "Low",
      className: "border-emerald-200 bg-emerald-50 text-emerald-800",
    };
  }
  if (score < 65) {
    return {
      label: "Mod",
      className: "border-amber-200 bg-amber-50 text-amber-800",
    };
  }
  return {
    label: "High",
    className: "border-red-200 bg-red-50 text-red-800",
  };
}

function isRunActive(status: RunSummary["status"]) {
  return status !== "completed" && status !== "failed";
}

function CopyCommandBar({
  command,
  label = "Copy CLI command",
}: {
  command: string;
  label?: string;
}) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setCopied(false);
    }
  };

  return (
    <div className="flex items-center justify-between gap-2 rounded-md border border-zinc-200 bg-white px-3 py-1.5 font-mono text-xs text-zinc-700">
      <div className="flex min-w-0 items-center gap-2">
        <Terminal aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-blue-600" />
        <span className="truncate">{command}</span>
      </div>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        onClick={handleCopy}
        aria-label={label}
        className="h-7 shrink-0 gap-1 px-2 font-sans text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 hover:text-zinc-950"
      >
        {copied ? (
          <>
            <Check aria-hidden="true" className="h-3 w-3 text-emerald-700" />
            <span>Copied</span>
          </>
        ) : (
          <>
            <Copy aria-hidden="true" className="h-3 w-3" />
            <span>Copy</span>
          </>
        )}
      </Button>
    </div>
  );
}

export function RunsIndexClient({ runs }: { runs: RunSummary[] }) {
  const router = useRouter();
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortKey, setSortKey] = useState<SortKey>("updatedAt");
  const [sortDir, setSortDir] = useState<SortDir>("desc");

  const hasActiveRun = useMemo(
    () => runs.some((run) => isRunActive(run.status)),
    [runs]
  );

  useEffect(() => {
    if (!hasActiveRun) return;
    const timer = window.setInterval(() => {
      router.refresh();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [hasActiveRun, router]);

  const filteredRuns = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = runs.filter((run) => {
      if (
        q &&
        !run.query.toLowerCase().includes(q) &&
        !run.slug.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (typeFilter !== "all" && run.productType !== typeFilter) {
        return false;
      }
      if (statusFilter === "completed" && run.status !== "completed") {
        return false;
      }
      if (statusFilter === "failed" && run.status !== "failed") {
        return false;
      }
      if (statusFilter === "active" && !isRunActive(run.status)) {
        return false;
      }
      return true;
    });

    return [...list].sort((a, b) => {
      let av: number;
      let bv: number;
      if (sortKey === "updatedAt") {
        av = new Date(a.updatedAt).getTime();
        bv = new Date(b.updatedAt).getTime();
      } else {
        av = a[sortKey] ?? -Infinity;
        bv = b[sortKey] ?? -Infinity;
      }
      return sortDir === "asc" ? av - bv : bv - av;
    });
  }, [runs, search, typeFilter, statusFilter, sortKey, sortDir]);

  const toggleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((prev) => (prev === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("desc");
    }
  };

  const renderSortIcon = (key: SortKey) => {
    if (sortKey !== key) {
      return <ArrowUpDown aria-hidden="true" className="h-3 w-3 text-zinc-400" />;
    }
    return sortDir === "asc" ? (
      <ArrowUp aria-hidden="true" className="h-3 w-3 text-zinc-900" />
    ) : (
      <ArrowDown aria-hidden="true" className="h-3 w-3 text-zinc-900" />
    );
  };

  const hasFilters =
    search.trim().length > 0 || typeFilter !== "all" || statusFilter !== "all";

  return (
    <div className="space-y-5">
      <div className="flex flex-col justify-between gap-4 border-b border-zinc-200 pb-5 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-zinc-950">
            Research Runs
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Local multi-region pricing, independent DTC, and VoC runs stored in{" "}
            <code className="font-mono text-xs text-zinc-700">data/market.db</code>.
          </p>
        </div>
        <div className="w-full lg:w-auto lg:max-w-[560px]">
          <CopyCommandBar command={DEFAULT_COMMAND} />
        </div>
      </div>

      {runs.length === 0 ? (
        <div className="rounded-lg border border-zinc-200 bg-white p-8 text-center">
          <h2 className="text-base font-semibold text-zinc-950">
            No research runs yet
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-zinc-600">
            Run the slash command inside your AI coding editor to scrape RO, EU,
            and US marketplaces and commit a verified report to SQLite.
          </p>
          <div className="mx-auto mt-5 max-w-lg">
            <CopyCommandBar
              command={DEMO_COMMAND}
              label="Copy example /marketquarry command"
            />
          </div>
        </div>
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative w-full sm:max-w-xs">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-500"
              />
              <Input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search runs..."
                aria-label="Search research runs"
                className="h-8 border-zinc-200 bg-white pl-8 text-xs text-zinc-950 placeholder:text-zinc-500"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div
                role="group"
                aria-label="Filter by product type"
                className="inline-flex rounded-md border border-zinc-200 bg-white p-0.5"
              >
                {(
                  [
                    ["all", "All Types"],
                    ["physical", "Physical"],
                    ["digital_saas", "Digital / SaaS"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setTypeFilter(value)}
                    aria-pressed={typeFilter === value}
                    className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                      typeFilter === value
                        ? "bg-zinc-950 text-white"
                        : "text-zinc-600 hover:text-zinc-950"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div
                role="group"
                aria-label="Filter by run status"
                className="inline-flex rounded-md border border-zinc-200 bg-white p-0.5"
              >
                {(
                  [
                    ["all", "All"],
                    ["completed", "Completed"],
                    ["active", "Active"],
                    ["failed", "Failed"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => setStatusFilter(value)}
                    aria-pressed={statusFilter === value}
                    className={`rounded px-2.5 py-1 text-xs font-medium transition-colors ${
                      statusFilter === value
                        ? "bg-zinc-950 text-white"
                        : "text-zinc-600 hover:text-zinc-950"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="overflow-x-auto rounded-lg border border-zinc-200 bg-white">
            <table className="w-full min-w-[900px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-zinc-200 bg-zinc-50/70 text-[11px] font-medium uppercase tracking-wider text-zinc-600">
                  <th scope="col" className="px-4 py-2.5">
                    Query
                  </th>
                  <th scope="col" className="px-4 py-2.5">
                    Type &amp; Regions
                  </th>
                  <th scope="col" className="px-4 py-2.5">
                    Status
                  </th>
                  <th
                    scope="col"
                    aria-sort={
                      sortKey === "productCount"
                        ? sortDir === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                    className="px-4 py-2.5 text-right"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort("productCount")}
                      className="inline-flex items-center justify-end gap-1 uppercase hover:text-zinc-950"
                    >
                      <span>Listings</span>
                      {renderSortIcon("productCount")}
                    </button>
                  </th>
                  <th
                    scope="col"
                    aria-sort={
                      sortKey === "medianNetEur"
                        ? sortDir === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                    className="px-4 py-2.5 text-right"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort("medianNetEur")}
                      className="inline-flex items-center justify-end gap-1 uppercase hover:text-zinc-950"
                    >
                      <span>Median Net €</span>
                      {renderSortIcon("medianNetEur")}
                    </button>
                  </th>
                  <th
                    scope="col"
                    aria-sort={
                      sortKey === "medianPrice"
                        ? sortDir === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                    className="px-4 py-2.5 text-right"
                  >
                    <div className="inline-flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => toggleSort("medianPrice")}
                        className="inline-flex items-center gap-1 uppercase hover:text-zinc-950"
                      >
                        <span>Median Gross USD</span>
                        {renderSortIcon("medianPrice")}
                      </button>
                      <Tooltip>
                        <TooltipTrigger
                          type="button"
                          aria-label="Median Gross USD definition"
                          className="text-zinc-500 hover:text-zinc-900"
                        >
                          <Info aria-hidden="true" className="h-3 w-3" />
                        </TooltipTrigger>
                        <TooltipContent className="max-w-xs text-xs font-normal normal-case tracking-normal">
                          FX-normalized list price in USD (includes regional VAT
                          where applicable). Compare with Median Net € for
                          ex-VAT pricing.
                        </TooltipContent>
                      </Tooltip>
                    </div>
                  </th>
                  <th
                    scope="col"
                    aria-sort={
                      sortKey === "saturationScore"
                        ? sortDir === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                    className="px-4 py-2.5 text-right"
                  >
                    <div className="inline-flex items-center justify-end gap-1">
                      <button
                        type="button"
                        onClick={() => toggleSort("saturationScore")}
                        className="inline-flex items-center gap-1 uppercase hover:text-zinc-950"
                      >
                        <span>Saturation</span>
                        {renderSortIcon("saturationScore")}
                      </button>
                      <Tooltip>
                        <TooltipTrigger
                          type="button"
                          aria-label="Saturation score definition"
                          className="text-zinc-500 hover:text-zinc-900"
                        >
                          <Info aria-hidden="true" className="h-3 w-3" />
                        </TooltipTrigger>
                        <TooltipContent className="max-w-xs text-xs font-normal normal-case tracking-normal">
                          0–100 market crowding index from listing density, HHI
                          concentration, and review volume. Lower means less
                          crowded.
                        </TooltipContent>
                      </Tooltip>
                    </div>
                  </th>
                  <th
                    scope="col"
                    aria-sort={
                      sortKey === "updatedAt"
                        ? sortDir === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                    className="px-4 py-2.5 text-right"
                  >
                    <button
                      type="button"
                      onClick={() => toggleSort("updatedAt")}
                      className="inline-flex items-center justify-end gap-1 uppercase hover:text-zinc-950"
                    >
                      <span>Updated</span>
                      {renderSortIcon("updatedAt")}
                    </button>
                  </th>
                  <th scope="col" className="px-4 py-2.5 text-right">
                    Actions
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200">
                {filteredRuns.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="px-4 py-10 text-center">
                      <p className="text-sm font-medium text-zinc-900">
                        No runs match the current filters
                      </p>
                      {hasFilters ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => {
                            setSearch("");
                            setTypeFilter("all");
                            setStatusFilter("all");
                          }}
                          className="mt-3 h-8 gap-1.5 border-zinc-200 bg-white text-xs text-zinc-700"
                        >
                          <X aria-hidden="true" className="h-3 w-3" />
                          <span>Clear filters</span>
                        </Button>
                      ) : null}
                    </td>
                  </tr>
                ) : (
                  filteredRuns.map((run) => {
                    const active = isRunActive(run.status);
                    const satTier =
                      run.saturationScore !== null
                        ? getSaturationTier(run.saturationScore)
                        : null;

                    return (
                      <tr
                        key={run.id}
                        className="transition-colors hover:bg-zinc-50/80"
                      >
                        <td className="max-w-[280px] px-4 py-3">
                          <div
                            title={run.query}
                            className="truncate font-medium text-zinc-950"
                          >
                            {run.query}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap items-center gap-1">
                            <Badge
                              variant="outline"
                              className="border-zinc-200 bg-zinc-50 font-normal text-zinc-700"
                            >
                              {run.productType === "physical"
                                ? "Physical"
                                : "Digital / SaaS"}
                            </Badge>
                            {run.regions.map((r) => (
                              <Badge
                                key={r}
                                variant="outline"
                                className="border-zinc-200 bg-white px-1.5 font-mono text-[10px] text-zinc-600"
                              >
                                {r}
                              </Badge>
                            ))}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          <span
                            title={
                              run.status === "failed" && run.stageMessage
                                ? run.stageMessage
                                : undefined
                            }
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-zinc-700"
                          >
                            <span
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 rounded-full ${
                                run.status === "completed"
                                  ? "bg-emerald-600"
                                  : run.status === "failed"
                                    ? "bg-red-600"
                                    : "animate-pulse bg-blue-600"
                              }`}
                            />
                            <span className="capitalize">
                              {run.status.replaceAll("_", " ")}
                            </span>
                            {active ? (
                              <span className="font-mono text-[11px] text-zinc-600 tabular-nums">
                                {run.progressPercent}%
                              </span>
                            ) : null}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-zinc-700 tabular-nums">
                          {run.productCount}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-zinc-950 tabular-nums">
                          {formatMoney(run.medianNetEur, "EUR")}
                        </td>
                        <td className="px-4 py-3 text-right font-mono text-xs text-zinc-700 tabular-nums">
                          {formatMoney(run.medianPrice, "USD")}
                        </td>
                        <td className="px-4 py-3 text-right">
                          {run.saturationScore !== null && satTier ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <span className="font-mono text-xs text-zinc-800 tabular-nums">
                                {run.saturationScore}/100
                              </span>
                              <Badge
                                variant="outline"
                                className={`px-1.5 py-0 text-[10px] font-medium ${satTier.className}`}
                              >
                                {satTier.label}
                              </Badge>
                            </div>
                          ) : (
                            <span className="font-mono text-xs text-zinc-600">
                              —
                            </span>
                          )}
                        </td>
                        <td
                          title={formatTimestamp(run.updatedAt)}
                          className="px-4 py-3 text-right font-mono text-xs text-zinc-600 tabular-nums"
                        >
                          {formatDate(run.updatedAt)}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center justify-end gap-1.5">
                            <Link
                              href={`/runs/${run.slug}`}
                              aria-label={`Open report for ${run.query}`}
                              className="inline-flex h-8 items-center gap-1 rounded border border-zinc-200 bg-white px-2.5 text-xs font-medium text-zinc-800 transition-colors hover:border-zinc-300 hover:bg-zinc-50"
                            >
                              <span>Open</span>
                              <ArrowUpRight aria-hidden="true" className="h-3 w-3" />
                            </Link>
                            <DeleteRunButton
                              runId={run.id}
                              queryLabel={run.query}
                              compact
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
