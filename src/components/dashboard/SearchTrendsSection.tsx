"use client";

import { useMemo, useState } from "react";
import {
  ArrowDownRight,
  ArrowUpRight,
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Minus,
  Sparkles,
  TrendingUp,
} from "lucide-react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  Line,
  LineChart,
  XAxis,
  YAxis,
} from "recharts";
import { DataIntegrityBadge } from "@/components/DataIntegrityBadge";
import type { ProvenanceTarget } from "@/components/ProvenanceSheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  ChartContainer,
  ChartTooltip,
  ChartTooltipContent,
} from "@/components/ui/chart";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { ProductItem, RegionCode, SearchIntel } from "@/lib/schema";

interface SearchTrendsSectionProps {
  searchIntel?: SearchIntel;
  products?: ProductItem[];
  runId?: string;
  onInspectProvenance: (target: ProvenanceTarget) => void;
}

const REGION_COLORS: Record<RegionCode, string> = {
  US: "#2563eb",
  DE: "#d97706",
  FR: "#059669",
  IT: "#dc2626",
  ES: "#7c3aed",
  RO: "#0891b2",
};

const REGION_NAMES: Record<RegionCode, string> = {
  US: "United States",
  DE: "Germany",
  FR: "France",
  IT: "Italy",
  ES: "Spain",
  RO: "Romania",
};

const ENGINE_LABELS: Record<string, string> = {
  google: "Google",
  youtube: "YouTube",
  bing: "Bing",
  amazon_us: "Amazon US",
  amazon_de: "Amazon DE",
  amazon_fr: "Amazon FR",
  amazon_it: "Amazon IT",
  amazon_es: "Amazon ES",
};

const CHANNEL_STYLE: Record<string, string> = {
  marketplace: "bg-primary text-primary-foreground",
  dtc: "bg-chart-1 text-primary-foreground",
  community: "bg-emerald-600 text-white",
  editorial: "bg-muted-foreground/60 text-white",
};

const INITIAL_KEYWORD_LIMIT = 15;

export function SearchTrendsSection({
  searchIntel,
  products = [],
  runId,
  onInspectProvenance,
}: SearchTrendsSectionProps) {
  const availableRegions = useMemo<RegionCode[]>(() => {
    if (!searchIntel) return [];
    const set = new Set<RegionCode>();
    for (const t of searchIntel.trends) set.add(t.regionCode);
    for (const k of searchIntel.autocompleteKeywords) set.add(k.regionCode);
    for (const s of searchIntel.serpAiSnapshots) set.add(s.regionCode);
    return Array.from(set);
  }, [searchIntel]);

  const [selectedRegion, setSelectedRegion] = useState<string>("ALL");
  const [intentFilter, setIntentFilter] = useState<string>("all");
  const [questionsOnly, setQuestionsOnly] = useState<boolean>(false);
  const [showAllKeywords, setShowAllKeywords] = useState<boolean>(false);

  const okTrends = useMemo(
    () =>
      (searchIntel?.trends ?? []).filter(
        (t) => t.status === "ok" && t.points.length > 0
      ),
    [searchIntel?.trends]
  );

  // Align all OK regional trend curves by weekly index for multi-line "All" comparison
  const multiRegionChartData = useMemo(() => {
    if (okTrends.length === 0) return [];
    const refSeries =
      okTrends.find((t) => t.regionCode === "US") ??
      okTrends.reduce((best, cur) =>
        cur.points.length > best.points.length ? cur : best
      );
    const maxLen = Math.max(...okTrends.map((t) => t.points.length));
    const rows: Array<Record<string, string | number>> = [];
    for (let i = 0; i < maxLen; i++) {
      const row: Record<string, string | number> = {
        date: refSeries.points[i]?.date ?? `W${i + 1}`,
      };
      for (const s of okTrends) {
        if (s.points[i]) {
          row[s.regionCode] = s.points[i].value;
        }
      }
      rows.push(row);
    }
    return rows;
  }, [okTrends]);

  const activeTrend = useMemo(() => {
    if (!searchIntel || searchIntel.trends.length === 0 || selectedRegion === "ALL") {
      return null;
    }
    return (
      searchIntel.trends.find((t) => t.regionCode === selectedRegion) ?? null
    );
  }, [searchIntel, selectedRegion]);

  const allFilteredKeywords = useMemo(() => {
    if (!searchIntel) return [];
    return [...searchIntel.autocompleteKeywords]
      .filter((k) => selectedRegion === "ALL" || k.regionCode === selectedRegion)
      .filter((k) => intentFilter === "all" || k.intent === intentFilter)
      .filter((k) => !questionsOnly || k.isQuestionPrompt)
      .sort((a, b) => {
        if (b.sourceCount !== a.sourceCount) return b.sourceCount - a.sourceCount;
        if (a.isQuestionPrompt !== b.isQuestionPrompt) return a.isQuestionPrompt ? -1 : 1;
        return a.keyword.localeCompare(b.keyword);
      });
  }, [searchIntel, selectedRegion, intentFilter, questionsOnly]);

  const visibleKeywords = showAllKeywords
    ? allFilteredKeywords
    : allFilteredKeywords.slice(0, INITIAL_KEYWORD_LIMIT);

  const activeSerp = useMemo(() => {
    if (!searchIntel || searchIntel.serpAiSnapshots.length === 0) return null;
    if (selectedRegion !== "ALL") {
      return (
        searchIntel.serpAiSnapshots.find((s) => s.regionCode === selectedRegion) ??
        null
      );
    }
    return (
      searchIntel.serpAiSnapshots.find((s) => s.status === "ok") ??
      searchIntel.serpAiSnapshots[0]
    );
  }, [searchIntel, selectedRegion]);

  // Verified fallback channel & domain share derived from scraped cohort when web-index SERPs are challenged
  const cohortChannelShare = useMemo(() => {
    const scoped = products.filter(
      (p) => selectedRegion === "ALL" || p.regionCode === selectedRegion
    );
    if (scoped.length === 0) return null;

    let mp = 0;
    let dtc = 0;
    let comm = 0;
    let edit = 0;
    const domMap = new Map<
      string,
      { count: number; channel: "marketplace" | "dtc" | "community" | "editorial" }
    >();

    for (const p of scoped) {
      let ch: "marketplace" | "dtc" | "community" | "editorial" = "marketplace";
      if (p.channelType === "independent_dtc") {
        ch = "dtc";
        dtc++;
      } else if (p.channelType === "social_commerce") {
        ch = "community";
        comm++;
      } else if (p.channelType === "price_comparator") {
        ch = "editorial";
        edit++;
      } else {
        ch = "marketplace";
        mp++;
      }
      try {
        const domain = new URL(p.url).hostname.replace(/^www\./, "").toLowerCase();
        const prev = domMap.get(domain) ?? { count: 0, channel: ch };
        prev.count++;
        domMap.set(domain, prev);
      } catch {
        // Ignore malformed URL
      }
    }

    const total = scoped.length;
    const citedDomains = Array.from(domMap.entries())
      .map(([domain, info]) => ({ domain, count: info.count, channel: info.channel }))
      .sort((a, b) => b.count - a.count)
      .slice(0, 8);

    return {
      total,
      marketplaceSharePercent: Math.round((mp / total) * 1000) / 10,
      dtcSharePercent: Math.round((dtc / total) * 1000) / 10,
      communitySharePercent: Math.round((comm / total) * 1000) / 10,
      editorialSharePercent: Math.round((edit / total) * 1000) / 10,
      citedDomains,
    };
  }, [products, selectedRegion]);

  const uniqueEngines = useMemo(() => {
    if (!searchIntel) return [];
    return Array.from(
      new Set(searchIntel.autocompleteKeywords.flatMap((k) => k.sources))
    );
  }, [searchIntel]);

  if (!searchIntel) {
    return (
      <Card className="border-dashed shadow-none">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-sm font-semibold text-foreground">
            <TrendingUp className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
            <span>Search Trends, Autocomplete &amp; AI Search Signals</span>
          </CardTitle>
          <CardDescription className="text-xs">
            No live search-trend snapshot attached to this run yet. Run the collector to enrich it with Google Trends (0–100), Google/YouTube/Amazon/Bing autocomplete consensus, and SERP/AI citation share-of-voice.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <code className="block overflow-x-auto rounded-md border border-border bg-muted/60 px-3 py-2 font-mono text-[11px] text-foreground">
            npx tsx scripts/scrape_search_trends.ts --runId &quot;{runId ?? "<runId>"}&quot; --commit true
          </code>
        </CardContent>
      </Card>
    );
  }

  const hasLiveSerp = Boolean(
    activeSerp && activeSerp.status === "ok" && activeSerp.totalResultsSampled > 0
  );

  return (
    <section className="space-y-4">
      {/* Header & Region Filter */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            Search Trends, Autocomplete &amp; AI Prompt Intelligence
          </h2>
          <p className="text-xs text-muted-foreground">
            Verified Google Trends (0–100 relative index), cross-engine buyer queries (
            {uniqueEngines.map((e) => ENGINE_LABELS[e] ?? e).join(", ") || "none"}), and channel share-of-voice
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {availableRegions.length > 1 ? (
            <ToggleGroup
              multiple={false}
              aria-label="Filter search intel by region"
              value={[selectedRegion]}
              onValueChange={(next) => {
                const picked = next[0];
                if (picked) {
                  setSelectedRegion(picked);
                  setShowAllKeywords(false);
                }
              }}
            >
              <ToggleGroupItem value="ALL" size="xs" className="px-2 font-mono text-[11px]">
                All
              </ToggleGroupItem>
              {availableRegions.map((reg) => (
                <ToggleGroupItem
                  key={reg}
                  value={reg}
                  size="xs"
                  className="px-2 font-mono text-[11px]"
                >
                  {reg}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          ) : null}
          <DataIntegrityBadge
            dataType={searchIntel.provenance.dataType}
            confidence={searchIntel.provenance.confidence}
            onClick={() =>
              onInspectProvenance({
                title: "Search Trends & Autocomplete Intelligence",
                subtitle: `${searchIntel.autocompleteKeywords.length} keywords · ${okTrends.length}/${searchIntel.trends.length} trend curves`,
                provenance: searchIntel.provenance,
              })
            }
          />
        </div>
      </div>

      {/* Row 1: Google Trends Curve + SERP / AI Citation Share */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="shadow-none lg:col-span-7">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-foreground">
              {selectedRegion === "ALL"
                ? `Google Trends 12-Month Demand (All ${searchIntel.trends.length} Markets)`
                : `Google Trends 12-Month Demand (${selectedRegion})`}
            </CardTitle>
            <CardDescription className="text-xs">
              {selectedRegion === "ALL"
                ? `${okTrends.length} of ${searchIntel.trends.length} regions returned 53-week relative interest curves (each normalized 0–100 independently)`
                : activeTrend
                  ? `Query: "${activeTrend.keyword}" · Relative 0–100 index`
                  : "No trend series captured"}
            </CardDescription>
            {activeTrend ? (
              <CardAction>
                <Button
                  variant="ghost"
                  size="xs"
                  nativeButton={false}
                  render={
                    <a
                      href={activeTrend.sourceUrl}
                      target="_blank"
                      rel="noreferrer"
                    />
                  }
                  className="h-7 gap-1 text-[11px] text-muted-foreground hover:text-foreground"
                >
                  <span>Open Trends</span>
                  <ExternalLink className="h-3 w-3" aria-hidden="true" />
                </Button>
              </CardAction>
            ) : null}
          </CardHeader>
          <CardContent className="space-y-3">
            {selectedRegion === "ALL" ? (
              okTrends.length > 0 ? (
                <>
                  <ChartContainer
                    config={Object.fromEntries(
                      okTrends.map((t) => [
                        t.regionCode,
                        {
                          label: `${t.regionCode} (${REGION_NAMES[t.regionCode]})`,
                          color: REGION_COLORS[t.regionCode],
                        },
                      ])
                    )}
                    className="h-[235px] w-full"
                    aria-label="Multi-region Google Trends 12-month comparison line chart"
                  >
                    <LineChart
                      data={multiRegionChartData}
                      margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                    >
                      <CartesianGrid vertical={false} stroke="var(--border)" />
                      <XAxis
                        dataKey="date"
                        tickLine={false}
                        axisLine={false}
                        fontSize={10}
                        minTickGap={28}
                      />
                      <YAxis
                        domain={[0, 100]}
                        tickLine={false}
                        axisLine={false}
                        fontSize={10}
                      />
                      <ChartTooltip content={<ChartTooltipContent />} />
                      {okTrends.map((series) => (
                        <Line
                          key={series.regionCode}
                          type="monotone"
                          dataKey={series.regionCode}
                          name={series.regionCode}
                          stroke={REGION_COLORS[series.regionCode]}
                          strokeWidth={2}
                          dot={false}
                          activeDot={{ r: 4 }}
                          connectNulls
                        />
                      ))}
                    </LineChart>
                  </ChartContainer>

                  {/* Interactive Color Legend / Region Map */}
                  <div className="grid grid-cols-1 gap-1.5 border-t border-border pt-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {searchIntel.trends.map((t) => {
                      const hasData = t.status === "ok" && t.points.length > 0;
                      const color = REGION_COLORS[t.regionCode];
                      return (
                        <Button
                          key={t.regionCode}
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() => setSelectedRegion(t.regionCode)}
                          className={`h-auto justify-start gap-2 px-2.5 py-1.5 text-left ${
                            hasData ? "bg-card hover:bg-muted/60" : "border-dashed bg-muted/30 opacity-75"
                          }`}
                        >
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{
                              backgroundColor: hasData ? color : "var(--muted-foreground)",
                            }}
                            aria-hidden="true"
                          />
                          <span className="min-w-0 flex-1">
                            <span className="flex items-center justify-between gap-1 font-mono text-[11px] font-semibold text-foreground">
                              <span>
                                {t.regionCode} · {REGION_NAMES[t.regionCode]}
                              </span>
                              {hasData ? (
                                <span className="text-[10px] font-normal text-muted-foreground tabular-nums">
                                  avg {t.avgInterest}
                                </span>
                              ) : (
                                <span className="text-[10px] font-normal text-muted-foreground">
                                  {t.status}
                                </span>
                              )}
                            </span>
                            <span className="block truncate text-[10px] font-normal text-muted-foreground">
                              &ldquo;{t.keyword}&rdquo;
                              {hasData && t.peakMonth ? ` · peak ${t.peakMonth}` : ""}
                            </span>
                          </span>
                        </Button>
                      );
                    })}
                  </div>
                </>
              ) : (
                <div className="flex h-[220px] flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-border bg-muted/30 px-4 text-center text-xs text-muted-foreground">
                  <p className="font-medium text-foreground">
                    No Google Trends series returned for this run
                  </p>
                  <p className="max-w-sm text-[11px]">
                    Autocomplete keywords below still provide live verified buyer search demand across regions.
                  </p>
                </div>
              )
            ) : activeTrend && activeTrend.status === "ok" && activeTrend.points.length > 0 ? (
              <>
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div className="rounded-md border border-border bg-muted/40 p-2">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Latest Index
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                      {activeTrend.latestInterest} / 100
                    </div>
                  </div>
                  <div className="rounded-md border border-border bg-muted/40 p-2">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      12-Mo Avg
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums text-foreground">
                      {activeTrend.avgInterest} / 100
                    </div>
                  </div>
                  <div className="rounded-md border border-border bg-muted/40 p-2">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Peak Window
                    </div>
                    <div className="mt-0.5 truncate font-mono text-xs font-semibold tabular-nums text-foreground">
                      {activeTrend.peakMonth ?? "—"} ({activeTrend.peakValue})
                    </div>
                  </div>
                  <div className="rounded-md border border-border bg-muted/40 p-2">
                    <div className="text-[10px] uppercase tracking-wider text-muted-foreground">
                      Momentum
                    </div>
                    <div className="mt-0.5 flex items-center gap-1 font-mono text-xs font-semibold tabular-nums text-foreground">
                      {activeTrend.trendDirection === "rising" ? (
                        <ArrowUpRight className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                      ) : activeTrend.trendDirection === "declining" ? (
                        <ArrowDownRight className="h-3.5 w-3.5 text-destructive" aria-hidden="true" />
                      ) : (
                        <Minus className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                      )}
                      <span>
                        {activeTrend.trendChangePercent !== null
                          ? `${activeTrend.trendChangePercent >= 0 ? "+" : ""}${activeTrend.trendChangePercent}%`
                          : "—"}
                      </span>
                    </div>
                  </div>
                </div>

                <ChartContainer
                  config={{
                    value: {
                      label: `${activeTrend.regionCode} Search Interest`,
                      color: REGION_COLORS[activeTrend.regionCode],
                    },
                  }}
                  className="h-[210px] w-full"
                  aria-label={`Google Trends 12-month search interest for ${activeTrend.keyword}`}
                >
                  <AreaChart
                    data={activeTrend.points}
                    margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid vertical={false} stroke="var(--border)" />
                    <XAxis
                      dataKey="date"
                      tickLine={false}
                      axisLine={false}
                      fontSize={10}
                      minTickGap={24}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tickLine={false}
                      axisLine={false}
                      fontSize={10}
                    />
                    <ChartTooltip content={<ChartTooltipContent />} />
                    <Area
                      type="monotone"
                      dataKey="value"
                      stroke={REGION_COLORS[activeTrend.regionCode]}
                      fill={REGION_COLORS[activeTrend.regionCode]}
                      fillOpacity={0.14}
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ChartContainer>

                {(activeTrend.relatedRising.length > 0 ||
                  activeTrend.relatedTop.length > 0) ? (
                  <div className="space-y-1.5 border-t border-border pt-2.5">
                    {activeTrend.relatedRising.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                          Rising:
                        </span>
                        {activeTrend.relatedRising.slice(0, 6).map((term) => (
                          <Badge
                            key={term.query}
                            variant="outline"
                            className="border-emerald-200 bg-emerald-50/70 font-mono text-[10px] font-normal text-emerald-900"
                          >
                            {term.query} ({term.isBreakout ? "Breakout" : term.value})
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                    {activeTrend.relatedTop.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                          Top:
                        </span>
                        {activeTrend.relatedTop.slice(0, 6).map((term) => (
                          <Badge
                            key={term.query}
                            variant="outline"
                            className="bg-muted/50 font-mono text-[10px] font-normal text-foreground/80"
                          >
                            {term.query}
                          </Badge>
                        ))}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </>
            ) : (
              <div className="flex h-[200px] flex-col items-center justify-center gap-1.5 rounded-md border border-dashed border-border bg-muted/30 px-4 text-center text-xs text-muted-foreground">
                <p className="font-medium text-foreground">
                  Google Trends {activeTrend?.status === "blocked" ? "rate-limited (no CAPTCHA bypass)" : "has insufficient volume"} for {selectedRegion}
                </p>
                <p className="max-w-sm text-[11px]">
                  {activeTrend?.note ?? "Try a shorter/broader seed keyword or switch back to All markets to compare active curves."}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  onClick={() => setSelectedRegion("ALL")}
                  className="mt-1"
                >
                  Back to all markets
                </Button>
              </div>
            )}
          </CardContent>
        </Card>

        {/* SERP & AI Citation Share-of-Voice (with Verified Cohort Fallback) */}
        <Card className="shadow-none lg:col-span-5">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-foreground">
              {hasLiveSerp
                ? "SERP & AI Citation Share-of-Voice"
                : "Channel & Domain Presence (Cohort)"}
            </CardTitle>
            <CardDescription className="text-xs">
              {hasLiveSerp && activeSerp
                ? `${activeSerp.regionCode} · "${activeSerp.keyword}" (${activeSerp.totalResultsSampled} results via ${activeSerp.engine})`
                : cohortChannelShare
                  ? `Live DDG/Bing SERP gated — showing ${cohortChannelShare.total} verified scraped listings (${selectedRegion === "ALL" ? "all regions" : selectedRegion})`
                  : "Which channels own top organic results LLM search engines cite"}
            </CardDescription>
            <CardAction>
              <DataIntegrityBadge
                dataType={hasLiveSerp || cohortChannelShare ? "verified" : "estimated"}
                confidence={hasLiveSerp ? "high" : cohortChannelShare ? "medium" : "low"}
              />
            </CardAction>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {(() => {
              const displayShare = hasLiveSerp && activeSerp
                ? {
                    marketplaceSharePercent: activeSerp.marketplaceSharePercent,
                    dtcSharePercent: activeSerp.dtcSharePercent,
                    communitySharePercent: activeSerp.communitySharePercent,
                    editorialSharePercent: activeSerp.editorialSharePercent,
                    citedDomains: activeSerp.citedDomains,
                  }
                : cohortChannelShare;

              if (!displayShare) {
                return (
                  <div className="flex h-[200px] flex-col items-center justify-center gap-1 rounded-md border border-dashed border-border bg-muted/30 px-4 text-center text-xs text-muted-foreground">
                    <p className="font-medium text-foreground">No domain data available</p>
                    <p className="text-[11px]">
                      {activeSerp?.note ?? "No public web-index snapshot or cohort listings found for this region."}
                    </p>
                  </div>
                );
              }

              return (
                <>
                  <div className="space-y-2">
                    <div className="flex h-3.5 w-full overflow-hidden rounded-full bg-muted">
                      {[
                        { key: "marketplace", val: displayShare.marketplaceSharePercent, label: "Marketplace" },
                        { key: "dtc", val: displayShare.dtcSharePercent, label: "Independent DTC" },
                        { key: "community", val: displayShare.communitySharePercent, label: "Social/Community" },
                        { key: "editorial", val: displayShare.editorialSharePercent, label: "Comparator/Editorial" },
                      ].map((seg) =>
                        seg.val > 0 ? (
                          <div
                            key={seg.key}
                            className={CHANNEL_STYLE[seg.key]}
                            style={{ width: `${seg.val}%` }}
                            title={`${seg.label}: ${seg.val}%`}
                          />
                        ) : null
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                      <div className="flex items-center justify-between rounded border border-border bg-muted/40 px-2 py-1">
                        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                          <span className="h-2 w-2 rounded-full bg-primary" />
                          <span>Marketplace</span>
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-foreground">
                          {displayShare.marketplaceSharePercent}%
                        </span>
                      </div>
                      <div className="flex items-center justify-between rounded border border-border bg-muted/40 px-2 py-1">
                        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                          <span className="h-2 w-2 rounded-full bg-chart-1" />
                          <span>Indep. DTC</span>
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-foreground">
                          {displayShare.dtcSharePercent}%
                        </span>
                      </div>
                      <div className="flex items-center justify-between rounded border border-border bg-muted/40 px-2 py-1">
                        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                          <span className="h-2 w-2 rounded-full bg-emerald-600" />
                          <span>Social/Comm.</span>
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-foreground">
                          {displayShare.communitySharePercent}%
                        </span>
                      </div>
                      <div className="flex items-center justify-between rounded border border-border bg-muted/40 px-2 py-1">
                        <span className="inline-flex items-center gap-1.5 text-muted-foreground">
                          <span className="h-2 w-2 rounded-full bg-muted-foreground/60" />
                          <span>{hasLiveSerp ? "Editorial" : "Comparators"}</span>
                        </span>
                        <span className="font-mono font-semibold tabular-nums text-foreground">
                          {displayShare.editorialSharePercent}%
                        </span>
                      </div>
                    </div>
                  </div>

                  <div className="space-y-1.5 border-t border-border pt-2">
                    <div className="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                      {hasLiveSerp ? "Most Cited Domains" : "Top Observed Domains"}
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {displayShare.citedDomains.slice(0, 8).map((dom) => (
                        <Badge
                          key={dom.domain}
                          variant="outline"
                          className="bg-muted/40 font-mono text-[10px] font-normal text-foreground/85"
                        >
                          {dom.domain} ({dom.count})
                        </Badge>
                      ))}
                    </div>
                  </div>

                  {hasLiveSerp && activeSerp && activeSerp.peopleAlsoAsk.length > 0 ? (
                    <div className="space-y-1 border-t border-border pt-2">
                      <div className="flex items-center gap-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground">
                        <Sparkles className="h-3 w-3" aria-hidden="true" />
                        <span>Observed Question / Comparison Titles</span>
                      </div>
                      <ul className="space-y-1 text-[11px] text-foreground/85">
                        {activeSerp.peopleAlsoAsk.slice(0, 5).map((q) => (
                          <li key={q} className="truncate">
                            • {q}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : !hasLiveSerp && activeSerp?.note ? (
                    <p className="rounded border border-dashed border-border bg-muted/30 px-2.5 py-1.5 text-[10px] text-muted-foreground">
                      Note: Live web-index SERP returned <span className="font-mono">{activeSerp.note}</span> (no anti-bot bypass attempted). Showing verified scraped domain share instead.
                    </p>
                  ) : null}
                </>
              );
            })()}
          </CardContent>
        </Card>
      </div>

      {/* Row 2: Verified Multi-Engine Autocomplete & AI Prompt Keywords */}
      <Card className="shadow-none">
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-sm font-semibold text-foreground">
                Live Autocomplete &amp; Conversational AI Prompts
              </CardTitle>
              <CardDescription className="text-xs">
                Real search suggestions mined across Google, YouTube, Amazon, and Bing ranked by cross-engine consensus (showing {visibleKeywords.length} of {allFilteredKeywords.length})
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Toggle
                size="xs"
                pressed={questionsOnly}
                onPressedChange={(v) => {
                  setQuestionsOnly(v);
                  setShowAllKeywords(false);
                }}
                className="h-8 gap-1 border border-border px-2.5 text-[11px]"
              >
                <Sparkles className="h-3 w-3" aria-hidden="true" />
                <span>AI / Question Prompts</span>
              </Toggle>
              <Select
                value={intentFilter}
                onValueChange={(v) => {
                  setIntentFilter(v ?? "all");
                  setShowAllKeywords(false);
                }}
              >
                <SelectTrigger size="sm" aria-label="Filter autocomplete intent" className="h-8 min-w-[125px] text-xs">
                  <SelectValue>
                    {intentFilter === "all" ? "Intent: All" : `Intent: ${intentFilter}`}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All intents</SelectItem>
                  <SelectItem value="transactional">Transactional</SelectItem>
                  <SelectItem value="commercial">Commercial</SelectItem>
                  <SelectItem value="comparison">Comparison</SelectItem>
                  <SelectItem value="informational">Informational</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {visibleKeywords.length === 0 ? (
            <div className="py-6 text-center text-xs text-muted-foreground">
              No autocomplete keywords match this filter.
            </div>
          ) : (
            <>
              <div className="overflow-x-auto">
                <Table className="text-xs">
                  <TableHeader>
                    <TableRow className="border-y border-border bg-muted/50 hover:bg-muted/50">
                      <TableHead className="h-9 px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                        Keyword / Prompt
                      </TableHead>
                      <TableHead className="h-9 px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                        Region
                      </TableHead>
                      <TableHead className="h-9 px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                        Intent
                      </TableHead>
                      <TableHead className="h-9 px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                        Engines Confirming
                      </TableHead>
                      <TableHead className="h-9 px-3 text-right text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                        Consensus
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visibleKeywords.map((kw, idx) => (
                      <TableRow key={`${kw.regionCode}-${kw.keyword}-${idx}`}>
                        <TableCell className="px-3 py-2 font-mono text-foreground/90">
                          <span className="inline-flex items-center gap-1.5">
                            <span>{kw.keyword}</span>
                            {kw.isQuestionPrompt ? (
                              <Badge variant="secondary" className="h-4 px-1 py-0 text-[9px] font-medium">
                                Prompt
                              </Badge>
                            ) : null}
                          </span>
                        </TableCell>
                        <TableCell className="px-3 py-2">
                          <Badge variant="outline" className="font-mono text-[10px]">
                            {kw.regionCode}
                          </Badge>
                        </TableCell>
                        <TableCell className="px-3 py-2">
                          <Badge variant="outline" className="bg-card font-normal capitalize text-foreground/80">
                            {kw.intent}
                          </Badge>
                        </TableCell>
                        <TableCell className="px-3 py-2">
                          <div className="flex flex-wrap gap-1">
                            {kw.sources.map((src) => (
                              <Badge
                                key={src}
                                variant="outline"
                                className="bg-muted/50 px-1.5 py-0 text-[10px] font-normal text-foreground/80"
                              >
                                {ENGINE_LABELS[src] ?? src}
                              </Badge>
                            ))}
                          </div>
                        </TableCell>
                        <TableCell className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-foreground">
                          {kw.sourceCount}x
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {allFilteredKeywords.length > INITIAL_KEYWORD_LIMIT ? (
                <div className="flex justify-center pt-1">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => setShowAllKeywords((prev) => !prev)}
                    className="h-8 gap-1.5 text-xs"
                  >
                    {showAllKeywords ? (
                      <>
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Show top {INITIAL_KEYWORD_LIMIT}</span>
                      </>
                    ) : (
                      <>
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>
                          Read more — show all {allFilteredKeywords.length} keywords
                        </span>
                      </>
                    )}
                  </Button>
                </div>
              ) : null}
            </>
          )}
        </CardContent>
      </Card>
    </section>
  );
}
