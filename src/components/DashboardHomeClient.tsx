"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Copy,
  Info,
  Pause,
  Play,
  RefreshCw,
  Search,
  Terminal,
  X,
} from "lucide-react";
import { DeleteRunButton } from "@/components/DeleteRunButton";
import { RunDashboardSkeleton } from "@/components/dashboard/RunDashboardSkeleton";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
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
  | "medianPrice";
type SortDir = "asc" | "desc";
type TypeFilter = "all" | "physical" | "digital_saas";
type StatusFilter = "all" | "completed" | "active" | "failed";

const DEFAULT_COMMAND =
  '/marketquarry "<niche>" --regions=RO,DE,FR,IT,ES,US --include-dtc=true';
const DEMO_COMMAND =
  '/marketquarry "portable espresso maker" --regions=RO,DE,FR,IT,ES,US --include-dtc=true';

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

function isRunActive(status: RunSummary["status"]) {
  return status !== "completed" && status !== "failed";
}

function CopyCommandBar({
  command,
  label = "Copy CLI command",
  onCopied,
}: {
  command: string;
  label?: string;
  onCopied?: (msg: string) => void;
}) {
  const [copyState, setCopyState] = useState<"idle" | "copied" | "error">("idle");

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(command);
      setCopyState("copied");
      onCopied?.("CLI command copied to clipboard.");
      window.setTimeout(() => setCopyState("idle"), 1800);
    } catch {
      setCopyState("error");
      onCopied?.("Unable to access clipboard. Copy the command manually.");
      window.setTimeout(() => setCopyState("idle"), 2500);
    }
  };

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-1.5 font-mono text-xs text-foreground/80">
        <div className="flex min-w-0 items-center gap-2">
          <Terminal aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-ring" />
          <span className="truncate">{command}</span>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={handleCopy}
          aria-label={label}
          className="h-7 shrink-0 gap-1 px-2 font-sans text-[11px] font-medium text-muted-foreground hover:text-foreground"
        >
          {copyState === "copied" ? (
            <>
              <Check aria-hidden="true" className="h-3 w-3 text-emerald-700" />
              <span>Copied</span>
            </>
          ) : copyState === "error" ? (
            <span className="text-destructive">Copy failed</span>
          ) : (
            <>
              <Copy aria-hidden="true" className="h-3 w-3" />
              <span>Copy</span>
            </>
          )}
        </Button>
      </div>
      <p className="text-right text-[11px] text-muted-foreground">
        Paste in your AI coding editor (Antigravity, Claude Code, Cursor) to start a run
      </p>
    </div>
  );
}

const VALID_SORT_KEYS: SortKey[] = [
  "updatedAt",
  "productCount",
  "medianNetEur",
  "medianPrice",
];

export function DashboardHomeClient({ runs }: { runs: RunSummary[] }) {
  const router = useRouter();
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const [sortKey, setSortKey] = useState<SortKey>("updatedAt");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const [pollingPaused, setPollingPaused] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");
  const [hydratedUrl, setHydratedUrl] = useState(false);
  const [navigatingSlug, setNavigatingSlug] = useState<string | null>(null);
  const [showSkeleton, setShowSkeleton] = useState(false);

  useEffect(() => {
    if (!navigatingSlug) {
      setShowSkeleton(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setShowSkeleton(true);
    }, 200);
    return () => window.clearTimeout(timer);
  }, [navigatingSlug]);

  const navigatingRun = useMemo(
    () => (navigatingSlug ? runs.find((r) => r.slug === navigatingSlug) ?? null : null),
    [navigatingSlug, runs]
  );

  const navigateToRun = (slug: string) => {
    setNavigatingSlug(slug);
    router.push(`/runs/${slug}`);
  };

  // Restore filter/sort state from URL query params on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q");
    const type = params.get("type");
    const status = params.get("status");
    const sort = params.get("sort");
    const dir = params.get("dir");

    if (q) setSearch(q);
    if (type === "physical" || type === "digital_saas") setTypeFilter(type);
    if (status === "completed" || status === "active" || status === "failed") {
      setStatusFilter(status);
    }
    if (sort && VALID_SORT_KEYS.includes(sort as SortKey)) {
      setSortKey(sort as SortKey);
    }
    if (dir === "asc" || dir === "desc") setSortDir(dir);
    setHydratedUrl(true);
  }, []);

  // Sync filter/sort state back to URL query params without full navigation
  useEffect(() => {
    if (!hydratedUrl) return;
    const params = new URLSearchParams();
    if (search.trim()) params.set("q", search.trim());
    if (typeFilter !== "all") params.set("type", typeFilter);
    if (statusFilter !== "all") params.set("status", statusFilter);
    if (sortKey !== "updatedAt") params.set("sort", sortKey);
    if (sortDir !== "desc") params.set("dir", sortDir);
    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, "", nextUrl);
  }, [hydratedUrl, search, typeFilter, statusFilter, sortKey, sortDir]);

  // Bind "/" keyboard shortcut to focus search
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "/" || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      e.preventDefault();
      searchInputRef.current?.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const hasActiveRun = useMemo(
    () => runs.some((run) => isRunActive(run.status)),
    [runs]
  );

  useEffect(() => {
    if (!hasActiveRun || pollingPaused) return;
    const timer = window.setInterval(() => {
      router.refresh();
    }, 4000);
    return () => window.clearInterval(timer);
  }, [hasActiveRun, pollingPaused, router]);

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
      return <ArrowUpDown aria-hidden="true" className="h-3 w-3 text-muted-foreground/70" />;
    }
    return sortDir === "asc" ? (
      <ArrowUp aria-hidden="true" className="h-3 w-3 text-foreground" />
    ) : (
      <ArrowDown aria-hidden="true" className="h-3 w-3 text-foreground" />
    );
  };

  const hasFilters =
    search.trim().length > 0 || typeFilter !== "all" || statusFilter !== "all";

  if (showSkeleton && navigatingRun) {
    return (
      <RunDashboardSkeleton
        id={navigatingRun.id}
        query={navigatingRun.query}
        productType={navigatingRun.productType}
        regions={navigatingRun.regions}
      />
    );
  }

  return (
    <div className="mq-home-enter space-y-5">
      <div aria-live="polite" className="sr-only">
        {liveAnnouncement}
      </div>

      <div className="flex flex-col justify-between gap-4 border-b border-border pb-5 lg:flex-row lg:items-end">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.025em] text-foreground">
            Research Runs
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Local multi-region pricing, independent DTC, and VoC runs stored in{" "}
            <code className="font-mono text-xs text-foreground/80">data/market.db</code>.
          </p>
        </div>
        <div className="w-full lg:w-auto lg:max-w-[560px]">
          <CopyCommandBar
            command={DEFAULT_COMMAND}
            onCopied={setLiveAnnouncement}
          />
        </div>
      </div>

      {runs.length === 0 ? (
        <Card className="py-8 text-center">
          <CardHeader className="items-center">
            <CardTitle className="text-base font-semibold">
              No research runs yet
            </CardTitle>
            <CardDescription className="mx-auto max-w-md">
              Run the slash command inside your AI coding editor to scrape RO, DE,
              FR, IT, ES, and US marketplaces and commit a verified report to SQLite.
            </CardDescription>
          </CardHeader>
          <CardContent className="mx-auto w-full max-w-lg">
            <CopyCommandBar
              command={DEMO_COMMAND}
              label="Copy example /marketquarry command"
              onCopied={setLiveAnnouncement}
            />
          </CardContent>
        </Card>
      ) : (
        <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-center gap-3">
              <div className="relative w-full sm:w-64">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  ref={searchInputRef}
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search runs..."
                  aria-label="Search research runs"
                  className="h-9 bg-card pl-8 pr-8 text-xs"
                />
                {search.length > 0 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => {
                      setSearch("");
                      searchInputRef.current?.focus();
                    }}
                    aria-label="Clear search"
                    className="absolute right-1.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                  >
                    <X aria-hidden="true" className="h-3 w-3" />
                  </Button>
                ) : (
                  <kbd
                    aria-hidden="true"
                    className="pointer-events-none absolute right-2 top-1/2 hidden -translate-y-1/2 rounded border border-border bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground sm:inline-block"
                  >
                    /
                  </kbd>
                )}
              </div>

              {hasFilters ? (
                <span className="hidden text-xs text-muted-foreground tabular-nums md:inline">
                  Showing {filteredRuns.length} of {runs.length}
                </span>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {hasActiveRun ? (
                <div className="inline-flex h-9 items-center gap-1 rounded-lg border border-border bg-card px-2 text-xs text-muted-foreground">
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${pollingPaused ? "bg-muted-foreground/50" : "animate-pulse bg-ring"
                      }`}
                  />
                  <span className="font-mono text-[11px]">
                    {pollingPaused ? "Paused" : "Live · 4s"}
                  </span>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => setPollingPaused((p) => !p)}
                    aria-label={pollingPaused ? "Resume auto-refresh" : "Pause auto-refresh"}
                    className="text-muted-foreground hover:text-foreground"
                  >
                    {pollingPaused ? (
                      <Play aria-hidden="true" className="h-3 w-3" />
                    ) : (
                      <Pause aria-hidden="true" className="h-3 w-3" />
                    )}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-xs"
                    onClick={() => router.refresh()}
                    aria-label="Refresh runs now"
                    className="text-muted-foreground hover:text-foreground"
                  >
                    <RefreshCw aria-hidden="true" className="h-3 w-3" />
                  </Button>
                </div>
              ) : null}

              <ToggleGroup
                multiple={false}
                aria-label="Filter by product type"
                value={[typeFilter]}
                onValueChange={(next) => {
                  const picked = next[0] as TypeFilter | undefined;
                  if (picked) setTypeFilter(picked);
                }}
              >
                {(
                  [
                    { value: "all", label: "All Types" },
                    { value: "physical", label: "Physical" },
                    { value: "digital_saas", label: "Digital / SaaS" },
                  ] as const
                ).map((item) => (
                  <ToggleGroupItem
                    key={item.value}
                    value={item.value}
                    size="xs"
                    className="min-h-[36px] px-2.5 text-xs font-medium text-muted-foreground hover:bg-background/60 hover:text-foreground data-pressed:bg-primary data-pressed:text-primary-foreground data-pressed:shadow-xs sm:min-h-[28px]"
                  >
                    {item.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>

              <ToggleGroup
                multiple={false}
                aria-label="Filter by run status"
                value={[statusFilter]}
                onValueChange={(next) => {
                  const picked = next[0] as StatusFilter | undefined;
                  if (picked) setStatusFilter(picked);
                }}
              >
                {(
                  [
                    { value: "all", label: "All" },
                    { value: "completed", label: "Completed" },
                    { value: "active", label: "Active" },
                    { value: "failed", label: "Failed" },
                  ] as const
                ).map((item) => (
                  <ToggleGroupItem
                    key={item.value}
                    value={item.value}
                    size="xs"
                    className="min-h-[36px] px-2.5 text-xs font-medium text-muted-foreground hover:bg-background/60 hover:text-foreground data-pressed:bg-primary data-pressed:text-primary-foreground data-pressed:shadow-xs sm:min-h-[28px]"
                  >
                    {item.label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
          </div>

          <Card className="gap-0 overflow-hidden py-0">
            <Table>
              <TableHeader>
                <TableRow className="bg-muted/50 hover:bg-muted/50">
                  <TableHead className="h-9 px-4 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Query
                  </TableHead>
                  <TableHead className="h-9 px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Status
                  </TableHead>
                  <TableHead
                    aria-sort={
                      sortKey === "productCount"
                        ? sortDir === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                    className="hidden h-9 px-3 text-right md:table-cell"
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => toggleSort("productCount")}
                      className="-mr-1.5 h-auto px-1.5 py-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground"
                    >
                      <span>Listings</span>
                      {renderSortIcon("productCount")}
                    </Button>
                  </TableHead>
                  <TableHead
                    aria-sort={
                      sortKey === "medianNetEur"
                        ? sortDir === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                    className="h-9 w-[96px] px-2.5 text-right"
                  >
                    <div className="inline-flex items-center justify-end gap-0.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => toggleSort("medianNetEur")}
                        className="h-auto px-1 py-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground"
                      >
                        <span>Med €</span>
                        {renderSortIcon("medianNetEur")}
                      </Button>
                      <Tooltip>
                        <TooltipTrigger
                          type="button"
                          aria-label="Median Net EUR definition"
                          className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Info aria-hidden="true" className="h-3 w-3" />
                        </TooltipTrigger>
                        <TooltipContent className="max-w-xs text-xs font-normal normal-case tracking-normal">
                          Median Net price in EUR (Ex-VAT) normalized via ECB FX
                          rates.
                        </TooltipContent>
                      </Tooltip>
                    </div>
                  </TableHead>
                  <TableHead
                    aria-sort={
                      sortKey === "medianPrice"
                        ? sortDir === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                    className="h-9 w-[96px] px-2.5 text-right"
                  >
                    <div className="inline-flex items-center justify-end gap-0.5">
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => toggleSort("medianPrice")}
                        className="h-auto px-1 py-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground"
                      >
                        <span>Med $</span>
                        {renderSortIcon("medianPrice")}
                      </Button>
                      <Tooltip>
                        <TooltipTrigger
                          type="button"
                          aria-label="Median Gross USD definition"
                          className="inline-flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          <Info aria-hidden="true" className="h-3 w-3" />
                        </TooltipTrigger>
                        <TooltipContent className="max-w-xs text-xs font-normal normal-case tracking-normal">
                          Median Gross list price in USD (includes regional VAT
                          where applicable).
                        </TooltipContent>
                      </Tooltip>
                    </div>
                  </TableHead>
                  <TableHead
                    aria-sort={
                      sortKey === "updatedAt"
                        ? sortDir === "asc"
                          ? "ascending"
                          : "descending"
                        : "none"
                    }
                    className="hidden h-9 px-3 text-right sm:table-cell"
                  >
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => toggleSort("updatedAt")}
                      className="-mr-1.5 h-auto px-1.5 py-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground"
                    >
                      <span>Updated</span>
                      {renderSortIcon("updatedAt")}
                    </Button>
                  </TableHead>
                  <TableHead className="h-9 px-4 text-right text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Actions
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {filteredRuns.length === 0 ? (
                  <TableRow className="hover:bg-transparent">
                    <TableCell colSpan={7} className="px-4 py-10 text-center">
                      <p className="text-sm font-medium text-foreground">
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
                          className="mt-3 gap-1.5 text-xs"
                        >
                          <X aria-hidden="true" className="h-3 w-3" />
                          <span>Clear filters</span>
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ) : (
                  filteredRuns.map((run) => {
                    const active = isRunActive(run.status);
                    const isNavigating = navigatingSlug === run.slug;

                    return (
                      <TableRow
                        key={run.id}
                        data-navigating={isNavigating ? "true" : undefined}
                        className={`group/row cursor-pointer transition-colors duration-150 ${isNavigating
                            ? "bg-accent/70"
                            : navigatingSlug
                              ? "opacity-60"
                              : ""
                          }`}
                        onClick={(e) => {
                          if (
                            (e.target as HTMLElement).closest(
                              "a, button, [role='dialog']"
                            )
                          ) {
                            return;
                          }
                          if (e.metaKey || e.ctrlKey) {
                            window.open(
                              `/runs/${run.slug}`,
                              "_blank",
                              "noopener,noreferrer"
                            );
                            return;
                          }
                          navigateToRun(run.slug);
                        }}
                      >
                        <TableCell className="max-w-[320px] px-4 py-3">
                          <Link
                            href={`/runs/${run.slug}`}
                            onClick={(e) => {
                              if (
                                e.metaKey ||
                                e.ctrlKey ||
                                e.shiftKey ||
                                e.altKey ||
                                e.button !== 0
                              ) {
                                return;
                              }
                              e.preventDefault();
                              navigateToRun(run.slug);
                            }}
                            className={`block truncate font-medium underline-offset-4 transition-transform duration-150 ease-out group-hover/row:text-accent-foreground group-hover/row:underline focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${isNavigating
                                ? "translate-x-0.5 text-accent-foreground"
                                : "text-foreground"
                              }`}
                            title={run.query}
                          >
                            {run.query}
                          </Link>
                          <div className="mt-1 flex flex-wrap items-center gap-1">
                            <span className="text-[11px] text-muted-foreground">
                              {run.productType === "physical"
                                ? "Physical"
                                : "Digital / SaaS"}
                            </span>
                            {run.regions.length > 0 ? (
                              <>
                                <span aria-hidden="true" className="text-muted-foreground/40">
                                  ·
                                </span>
                                {run.regions.map((r) => (
                                  <Badge
                                    key={r}
                                    variant="outline"
                                    className="h-4 rounded bg-muted/40 px-1 font-mono text-[10px] text-muted-foreground"
                                  >
                                    {r}
                                  </Badge>
                                ))}
                              </>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell className="px-3 py-3">
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-foreground/80">
                            <span
                              aria-hidden="true"
                              className={`h-1.5 w-1.5 shrink-0 rounded-full ${run.status === "completed"
                                  ? "bg-emerald-600"
                                  : run.status === "failed"
                                    ? "bg-destructive"
                                    : "animate-pulse bg-ring"
                                }`}
                            />
                            <span className="capitalize">
                              {run.status.replaceAll("_", " ")}
                            </span>
                            {active ? (
                              <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                {run.progressPercent}%
                              </span>
                            ) : null}
                          </span>
                          {(run.status === "failed" || active) && run.stageMessage ? (
                            <p
                              className={`mt-0.5 max-w-[200px] truncate text-[11px] ${run.status === "failed"
                                  ? "text-destructive"
                                  : "text-muted-foreground"
                                }`}
                            >
                              {run.stageMessage}
                            </p>
                          ) : null}
                        </TableCell>
                        <TableCell className="hidden px-3 py-3 text-right font-mono text-xs text-foreground/80 tabular-nums md:table-cell">
                          {run.productCount}
                        </TableCell>
                        <TableCell className="px-2.5 py-3 text-right font-mono text-xs text-foreground tabular-nums">
                          {formatMoney(run.medianNetEur, "EUR")}
                        </TableCell>
                        <TableCell className="px-2.5 py-3 text-right font-mono text-xs text-foreground/80 tabular-nums">
                          {formatMoney(run.medianPrice, "USD")}
                        </TableCell>
                        <TableCell
                          title={formatTimestamp(run.updatedAt)}
                          className="hidden px-3 py-3 text-right font-mono text-xs text-muted-foreground tabular-nums sm:table-cell"
                        >
                          {formatDate(run.updatedAt)}
                        </TableCell>
                        <TableCell
                          className="px-4 py-3 text-right"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <DeleteRunButton
                            runId={run.id}
                            queryLabel={run.query}
                            compact
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </Card>
        </>
      )}
    </div>
  );
}
