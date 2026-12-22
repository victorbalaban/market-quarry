"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Copy,
  Megaphone,
  Search,
} from "lucide-react";
import {
  CartesianGrid,
  Cell,
  LabelList,
  ReferenceLine,
  Scatter,
  ScatterChart,
  XAxis,
  YAxis,
} from "recharts";
import { DataIntegrityBadge } from "@/components/DataIntegrityBadge";
import type { ProvenanceTarget } from "@/components/ProvenanceSheet";
import { CompetitorAdsSection } from "@/components/dashboard/CompetitorAdsSection";
import { SearchTrendsSection } from "@/components/dashboard/SearchTrendsSection";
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
import {
  Tabs,
  TabsContent,
  TabsIndicator,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { computeVerifiedPositioningPoints } from "@/lib/marketing-metrics";
import type {
  AdIntel,
  GtmStrategy,
  MarketAnalytics,
  PositioningPoint,
  ProductItem,
  Provenance,
  SearchIntel,
} from "@/lib/schema";

interface MarketingSalesViewProps {
  gtm: GtmStrategy;
  products?: ProductItem[];
  analytics?: MarketAnalytics;
  searchIntel?: SearchIntel;
  adIntel?: AdIntel;
  runId?: string;
  onInspectProvenance: (target: ProvenanceTarget) => void;
}

type SeoSortKey = "volume" | "competition";
type SortDir = "asc" | "desc";

const CHANNEL_LABELS: Record<string, string> = {
  meta_reels: "Meta Reels",
  tiktok: "TikTok",
  youtube_shorts: "YouTube Shorts",
  google_search: "Google Search",
  landing_page: "Landing Page",
};

const FORMAT_LABELS: Record<string, string> = {
  problem_agitate: "Problem-Agitate",
  ugc_video: "UGC Video",
  product_demo: "Product Demo",
  comparison: "Comparison",
  carousel: "Carousel",
  headline: "Headline",
};

const COMPETITION_RANK: Record<string, number> = {
  low: 1,
  medium: 2,
  high: 3,
};

function formatEnumLabel(raw: string, map: Record<string, string>): string {
  if (map[raw]) return map[raw];
  return raw
    .split("_")
    .map((w) => (w ? w[0].toUpperCase() + w.slice(1) : ""))
    .join(" ");
}

export function MarketingSalesView({
  gtm,
  products = [],
  analytics,
  searchIntel,
  adIntel,
  runId,
  onInspectProvenance,
}: MarketingSalesViewProps) {
  const [subTab, setSubTab] = useState<"search" | "ads">("search");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyErrorId, setCopyErrorId] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState<string>("");
  const copyTimerRef = useRef<number | null>(null);

  const [channelFilter, setChannelFilter] = useState<string>("all");
  const [selectedPointName, setSelectedPointName] = useState<string | null>(null);
  const [matrixMode, setMatrixMode] = useState<"verified" | "synthesized">("verified");
  const [intentFilter, setIntentFilter] = useState<string>("all");
  const [seoSortKey, setSeoSortKey] = useState<SeoSortKey>("volume");
  const [seoSortDir, setSeoSortDir] = useState<SortDir>("desc");
  const [expandedKeywords, setExpandedKeywords] = useState<Record<string, boolean>>({});

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const verifiedPositioningBundle = useMemo(() => {
    if (
      analytics?.verifiedPositioningPoints &&
      analytics.verifiedPositioningPoints.length > 0 &&
      analytics.verifiedPositioningProvenance
    ) {
      return {
        points: analytics.verifiedPositioningPoints,
        provenance: analytics.verifiedPositioningProvenance,
      };
    }
    if (products.length > 0) return computeVerifiedPositioningPoints(products);
    return null;
  }, [
    analytics?.verifiedPositioningPoints,
    analytics?.verifiedPositioningProvenance,
    products,
  ]);

  const effectiveMatrixMode =
    matrixMode === "verified" &&
    verifiedPositioningBundle &&
    verifiedPositioningBundle.points.length > 0
      ? "verified"
      : "synthesized";

  const activeMatrixPoints =
    effectiveMatrixMode === "verified" && verifiedPositioningBundle
      ? verifiedPositioningBundle.points
      : gtm.positioningMatrix.points;

  const activeMatrixXAxis =
    effectiveMatrixMode === "verified"
      ? "Price Tier Percentile (0 = Entry, 100 = Premium)"
      : gtm.positioningMatrix.xAxisLabel;

  const activeMatrixYAxis =
    effectiveMatrixMode === "verified"
      ? "Observed Rating & Demand Depth (0–100)"
      : gtm.positioningMatrix.yAxisLabel;

  const activeMatrixProvenance: Provenance =
    effectiveMatrixMode === "verified" && verifiedPositioningBundle
      ? verifiedPositioningBundle.provenance
      : gtm.positioningMatrix.provenance ?? {
          dataType: "estimated",
          confidence: "medium",
          methodology:
            "Synthesized 0–100 strategic positioning scores grounded in scraped product specs, review ratings, and VoC complaint themes.",
          sourceUrls: [],
          quotes: [],
        };

  const handleCopy = async (id: string, text: string, label: string) => {
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopyErrorId(null);
      setCopiedId(id);
      setLiveStatus(`Copied ${label} to clipboard`);
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedId((prev) => (prev === id ? null : prev));
      }, 1600);
    } catch {
      setCopyErrorId(id);
      setLiveStatus(
        `Clipboard unavailable for ${label}; please select and copy the text manually`
      );
      copyTimerRef.current = window.setTimeout(() => {
        setCopyErrorId((prev) => (prev === id ? null : prev));
      }, 2500);
    }
  };

  const hookChannels = useMemo(
    () => Array.from(new Set(gtm.adHooks.map((h) => h.channel))),
    [gtm.adHooks]
  );

  const filteredHooks = useMemo(() => {
    if (channelFilter === "all") return gtm.adHooks;
    return gtm.adHooks.filter((h) => h.channel === channelFilter);
  }, [gtm.adHooks, channelFilter]);

  const handleCopyAllVisible = () => {
    if (filteredHooks.length === 0) return;
    const bundle = filteredHooks
      .map(
        (h) =>
          `[${h.angleName} · ${formatEnumLabel(h.channel, CHANNEL_LABELS)}]\n"${h.hookText}"`
      )
      .join("\n\n");
    void handleCopy("__all__", bundle, `${filteredHooks.length} ad hooks`);
  };

  const seoIntents = useMemo(
    () => Array.from(new Set(gtm.seoClusters.map((s) => s.intent))),
    [gtm.seoClusters]
  );

  const sortedSeoClusters = useMemo(() => {
    const list =
      intentFilter === "all"
        ? gtm.seoClusters
        : gtm.seoClusters.filter((s) => s.intent === intentFilter);
    return [...list].sort((a, b) => {
      const mul = seoSortDir === "asc" ? 1 : -1;
      if (seoSortKey === "competition") {
        const ra = COMPETITION_RANK[a.competitionSignal] ?? 2;
        const rb = COMPETITION_RANK[b.competitionSignal] ?? 2;
        return (ra - rb) * mul;
      }
      return (a.estimatedMonthlyVolume - b.estimatedMonthlyVolume) * mul;
    });
  }, [gtm.seoClusters, intentFilter, seoSortKey, seoSortDir]);

  const toggleSeoSort = (key: SeoSortKey) => {
    if (seoSortKey === key) {
      setSeoSortDir((d) => (d === "desc" ? "asc" : "desc"));
    } else {
      setSeoSortKey(key);
      setSeoSortDir(key === "volume" ? "desc" : "asc");
    }
  };

  const renderSeoSortIcon = (key: SeoSortKey) => {
    if (seoSortKey !== key) {
      return <ArrowUpDown className="h-3 w-3 text-muted-foreground" aria-hidden="true" />;
    }
    return seoSortDir === "asc" ? (
      <ArrowUp className="h-3 w-3 text-chart-1" aria-hidden="true" />
    ) : (
      <ArrowDown className="h-3 w-3 text-chart-1" aria-hidden="true" />
    );
  };

  const liveAdsCount = adIntel?.ads.length ?? 0;
  const keywordCount = searchIntel?.autocompleteKeywords.length ?? 0;

  return (
    <div className="space-y-5">
      <div role="status" aria-live="polite" className="sr-only">
        {liveStatus}
      </div>

      {/* Sub-navigation: Search & Trends vs Ads & Positioning */}
      <Tabs
        value={subTab}
        onValueChange={(v) => {
          if (v === "search" || v === "ads") setSubTab(v);
        }}
        className="space-y-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <TabsList className="h-10 bg-muted/70 p-1">
            <TabsIndicator />
            <TabsTrigger value="search" className="gap-1.5 px-3 text-xs font-medium">
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Search &amp; Trends</span>
              {keywordCount > 0 ? (
                <Badge
                  variant="secondary"
                  className="ml-0.5 h-4 rounded-full px-1.5 py-0 font-mono text-[10px] tabular-nums"
                >
                  {keywordCount}
                </Badge>
              ) : null}
            </TabsTrigger>
            <TabsTrigger value="ads" className="gap-1.5 px-3 text-xs font-medium">
              <Megaphone className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Ads &amp; Positioning</span>
              {liveAdsCount + gtm.adHooks.length > 0 ? (
                <Badge
                  variant="secondary"
                  className="ml-0.5 h-4 rounded-full px-1.5 py-0 font-mono text-[10px] tabular-nums"
                >
                  {liveAdsCount + gtm.adHooks.length}
                </Badge>
              ) : null}
            </TabsTrigger>
          </TabsList>
        </div>

        {/* Sub-tab 1: Search & Trends */}
        <TabsContent value="search" className="mt-0 space-y-6">
          <SearchTrendsSection
            searchIntel={searchIntel}
            products={products}
            runId={runId}
            onInspectProvenance={onInspectProvenance}
          />

          {/* Synthesized SEO Keyword Clusters */}
          <Card className="shadow-none">
            <CardHeader className="pb-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <CardTitle className="text-sm font-semibold text-foreground">
                    SEO Keyword Clusters (Synthesized)
                  </CardTitle>
                  <CardDescription className="text-xs">
                    Strategic intent groupings with modeled monthly demand bands
                  </CardDescription>
                </div>
                <div className="flex items-center gap-2">
                  {seoIntents.length > 1 ? (
                    <Select
                      value={intentFilter}
                      onValueChange={(value) => setIntentFilter(value ?? "all")}
                    >
                      <SelectTrigger
                        size="sm"
                        aria-label="Filter SEO clusters by intent"
                        className="h-9 min-w-[130px] text-xs sm:h-8"
                      >
                        <SelectValue>
                          {intentFilter === "all"
                            ? "Intent: All"
                            : `Intent: ${intentFilter}`}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="all">All intents</SelectItem>
                        {seoIntents.map((intent) => (
                          <SelectItem key={intent} value={intent} className="capitalize">
                            {intent}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : null}
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    {sortedSeoClusters.length} clusters
                  </span>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {sortedSeoClusters.length === 0 ? (
                <div className="py-6 text-center text-xs text-muted-foreground">
                  No SEO keyword clusters generated for this run.
                </div>
              ) : (
                <>
                  {/* Mobile SEO Card List (< md) */}
                  <div className="space-y-2.5 md:hidden">
                    {sortedSeoClusters.map((seo) => {
                      const isKwExpanded = Boolean(expandedKeywords[seo.id]);
                      const visibleKws = isKwExpanded
                        ? seo.secondaryKeywords
                        : seo.secondaryKeywords.slice(0, 3);
                      const hiddenKwCount = Math.max(0, seo.secondaryKeywords.length - 3);
                      return (
                        <div
                          key={seo.id}
                          className="space-y-2 rounded-md border border-border bg-muted/30 p-3 text-xs"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div>
                              <div className="font-semibold text-foreground">
                                {seo.clusterName}
                              </div>
                              <div className="mt-0.5 font-mono text-[11px] text-foreground/85">
                                {seo.primaryKeyword}
                              </div>
                            </div>
                            <div className="shrink-0 text-right font-mono tabular-nums">
                              <div className="font-semibold text-foreground">
                                {seo.estimatedMonthlyVolume.toLocaleString()}/mo
                              </div>
                              <div className="text-[11px] capitalize text-muted-foreground">
                                {seo.competitionSignal} comp.
                              </div>
                            </div>
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            {seo.contentAngle}
                          </p>
                          <div className="flex flex-wrap gap-1">
                            {visibleKws.map((kw, kIdx) => (
                              <Badge
                                key={`${kw}-${kIdx}`}
                                variant="outline"
                                className="bg-card px-1.5 py-0 font-mono text-[11px] font-normal text-muted-foreground"
                              >
                                {kw}
                              </Badge>
                            ))}
                            {hiddenKwCount > 0 ? (
                              <Button
                                type="button"
                                variant="ghost"
                                size="xs"
                                onClick={() =>
                                  setExpandedKeywords((prev) => ({
                                    ...prev,
                                    [seo.id]: !isKwExpanded,
                                  }))
                                }
                                className="h-5 px-1.5 text-[11px] text-accent-foreground"
                              >
                                {isKwExpanded ? "Less" : `+${hiddenKwCount} more`}
                              </Button>
                            ) : null}
                          </div>
                          <div className="flex items-center justify-between border-t border-border/60 pt-2">
                            <Badge
                              variant="outline"
                              className="bg-card font-normal capitalize text-foreground/80"
                            >
                              {seo.intent}
                            </Badge>
                            <DataIntegrityBadge
                              dataType={seo.provenance.dataType}
                              confidence={seo.provenance.confidence}
                              onClick={() =>
                                onInspectProvenance({
                                  title: `SEO Cluster: ${seo.clusterName}`,
                                  subtitle: `Primary keyword: ${seo.primaryKeyword}`,
                                  provenance: seo.provenance,
                                })
                              }
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  {/* Desktop SEO Table (>= md) */}
                  <div className="hidden md:block">
                    <Table className="text-xs">
                      <TableHeader>
                        <TableRow className="border-y border-border bg-muted/50 hover:bg-muted/50">
                          <TableHead className="h-9 px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                            Cluster &amp; Angle
                          </TableHead>
                          <TableHead className="h-9 px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                            Primary Keyword
                          </TableHead>
                          <TableHead className="h-9 px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                            Intent
                          </TableHead>
                          <TableHead className="h-9 px-3 text-right text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              aria-label="Sort by estimated monthly volume"
                              onClick={() => toggleSeoSort("volume")}
                              className="ml-auto -mr-1.5 flex h-auto px-1.5 py-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground"
                            >
                              <span>Est. Vol/Mo</span>
                              {renderSeoSortIcon("volume")}
                            </Button>
                          </TableHead>
                          <TableHead className="h-9 px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                            <Button
                              type="button"
                              variant="ghost"
                              size="xs"
                              aria-label="Sort by competition level"
                              onClick={() => toggleSeoSort("competition")}
                              className="-ml-1.5 flex h-auto px-1.5 py-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground hover:text-foreground"
                            >
                              <span>Competition</span>
                              {renderSeoSortIcon("competition")}
                            </Button>
                          </TableHead>
                          <TableHead className="h-9 px-3 text-right text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                            Provenance
                          </TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {sortedSeoClusters.map((seo) => {
                          const isKwExpanded = Boolean(expandedKeywords[seo.id]);
                          const visibleKws = isKwExpanded
                            ? seo.secondaryKeywords
                            : seo.secondaryKeywords.slice(0, 3);
                          const hiddenKwCount = Math.max(0, seo.secondaryKeywords.length - 3);
                          return (
                            <TableRow key={seo.id}>
                              <TableCell className="max-w-[320px] whitespace-normal px-3 py-2.5 align-top">
                                <div className="font-medium text-foreground">
                                  {seo.clusterName}
                                </div>
                                <div className="mt-0.5 text-[11px] text-muted-foreground">
                                  {seo.contentAngle}
                                </div>
                                <div className="mt-1.5 flex flex-wrap items-center gap-1">
                                  {visibleKws.map((kw, kIdx) => (
                                    <Badge
                                      key={`${kw}-${kIdx}`}
                                      variant="outline"
                                      className="bg-muted/50 px-1.5 py-0 font-mono text-[11px] font-normal text-muted-foreground"
                                    >
                                      {kw}
                                    </Badge>
                                  ))}
                                  {hiddenKwCount > 0 ? (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="xs"
                                      onClick={() =>
                                        setExpandedKeywords((prev) => ({
                                          ...prev,
                                          [seo.id]: !isKwExpanded,
                                        }))
                                      }
                                      className="h-5 px-1.5 text-[11px] text-accent-foreground"
                                    >
                                      {isKwExpanded ? "Less" : `+${hiddenKwCount} more`}
                                    </Button>
                                  ) : null}
                                </div>
                              </TableCell>
                              <TableCell className="px-3 py-2.5 align-top font-mono text-foreground/90">
                                {seo.primaryKeyword}
                              </TableCell>
                              <TableCell className="px-3 py-2.5 align-top">
                                <Badge
                                  variant="outline"
                                  className="bg-card font-normal capitalize text-foreground/80"
                                >
                                  {seo.intent}
                                </Badge>
                              </TableCell>
                              <TableCell className="px-3 py-2.5 align-top text-right font-mono text-foreground tabular-nums">
                                {seo.estimatedMonthlyVolume.toLocaleString()}
                              </TableCell>
                              <TableCell className="px-3 py-2.5 align-top capitalize text-foreground/80">
                                {seo.competitionSignal}
                              </TableCell>
                              <TableCell className="px-3 py-2.5 align-top text-right">
                                <DataIntegrityBadge
                                  dataType={seo.provenance.dataType}
                                  confidence={seo.provenance.confidence}
                                  onClick={() =>
                                    onInspectProvenance({
                                      title: `SEO Cluster: ${seo.clusterName}`,
                                      subtitle: `Primary keyword: ${seo.primaryKeyword}`,
                                      provenance: seo.provenance,
                                    })
                                  }
                                />
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {/* Sub-tab 2: Ads & Positioning */}
        <TabsContent value="ads" className="mt-0 space-y-6">
          <CompetitorAdsSection
            adIntel={adIntel}
            runId={runId}
            onInspectProvenance={onInspectProvenance}
          />

          {/* Ad Hook Swipe File */}
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold tracking-tight text-foreground">
                  Ad Hook Swipe File
                </h2>
                <p className="text-xs text-muted-foreground">
                  Synthesized opening hooks mapped directly to top buyer pain points
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {hookChannels.length > 1 ? (
                  <ToggleGroup
                    multiple={false}
                    aria-label="Filter ad hooks by channel"
                    value={[channelFilter]}
                    onValueChange={(next) => {
                      const picked = next[0];
                      if (picked) setChannelFilter(picked);
                    }}
                  >
                    <ToggleGroupItem
                      value="all"
                      size="xs"
                      className="min-h-[36px] px-2.5 text-xs text-muted-foreground hover:bg-background/60 hover:text-foreground data-pressed:bg-primary data-pressed:text-primary-foreground data-pressed:shadow-xs sm:min-h-[28px]"
                    >
                      All ({gtm.adHooks.length})
                    </ToggleGroupItem>
                    {hookChannels.map((ch) => (
                      <ToggleGroupItem
                        key={ch}
                        value={ch}
                        size="xs"
                        className="min-h-[36px] px-2.5 text-xs text-muted-foreground hover:bg-background/60 hover:text-foreground data-pressed:bg-primary data-pressed:text-primary-foreground data-pressed:shadow-xs sm:min-h-[28px]"
                      >
                        {formatEnumLabel(ch, CHANNEL_LABELS)}
                      </ToggleGroupItem>
                    ))}
                  </ToggleGroup>
                ) : (
                  <span className="font-mono text-xs text-muted-foreground tabular-nums">
                    {gtm.adHooks.length} angles
                  </span>
                )}

                {filteredHooks.length > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={handleCopyAllVisible}
                    aria-label={`Copy all ${filteredHooks.length} visible ad hooks`}
                    className="h-9 gap-1.5 text-xs sm:h-8"
                  >
                    {copiedId === "__all__" ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                        <span>Copied all</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>Copy all ({filteredHooks.length})</span>
                      </>
                    )}
                  </Button>
                ) : null}
              </div>
            </div>

            {filteredHooks.length === 0 ? (
              <Card className="shadow-none">
                <CardContent className="py-6 text-center text-xs text-muted-foreground">
                  No ad hooks generated for this selection.
                </CardContent>
              </Card>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {filteredHooks.map((hook) => (
                  <Card key={hook.id} className="flex flex-col shadow-none">
                    <CardHeader className="pb-2">
                      <div className="flex items-center justify-between gap-2">
                        <Badge
                          variant="outline"
                          className="bg-muted/60 text-[11px] font-medium text-foreground/85"
                        >
                          {formatEnumLabel(hook.channel, CHANNEL_LABELS)} ·{" "}
                          {formatEnumLabel(hook.format, FORMAT_LABELS)}
                        </Badge>
                        <DataIntegrityBadge
                          dataType={hook.provenance.dataType}
                          confidence={hook.provenance.confidence}
                          onClick={() =>
                            onInspectProvenance({
                              title: `Ad Hook: ${hook.angleName}`,
                              subtitle: `Targets: ${hook.targetPainPoint}`,
                              provenance: hook.provenance,
                            })
                          }
                        />
                      </div>
                      <CardTitle className="mt-1.5 text-sm font-semibold text-foreground">
                        {hook.angleName}
                      </CardTitle>
                    </CardHeader>
                    <CardContent className="flex flex-1 flex-col justify-between space-y-3">
                      <p className="rounded-md border border-border bg-muted/50 p-3 text-[13px] leading-relaxed text-foreground">
                        &ldquo;{hook.hookText}&rdquo;
                      </p>
                      <div className="flex items-end justify-between gap-2">
                        <span
                          title={hook.targetPainPoint}
                          className="line-clamp-2 text-[11px] text-muted-foreground"
                        >
                          Pain: {hook.targetPainPoint}
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          aria-label={`Copy hook for ${hook.angleName}`}
                          onClick={() =>
                            handleCopy(hook.id, hook.hookText, `hook for ${hook.angleName}`)
                          }
                          className="h-9 shrink-0 gap-1 px-2.5 text-xs sm:h-8"
                        >
                          {copiedId === hook.id ? (
                            <>
                              <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                              <span>Copied</span>
                            </>
                          ) : copyErrorId === hook.id ? (
                            <>
                              <AlertCircle className="h-3 w-3 text-destructive" aria-hidden="true" />
                              <span>Copy failed</span>
                            </>
                          ) : (
                            <>
                              <Copy className="h-3 w-3" aria-hidden="true" />
                              <span>Copy</span>
                            </>
                          )}
                        </Button>
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            )}
          </section>

          {/* Competitive Positioning Matrix */}
          <Card className="shadow-none">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-foreground">
                Competitive Positioning Matrix
              </CardTitle>
              <CardDescription className="text-xs">
                X: {activeMatrixXAxis} · Y: {activeMatrixYAxis}
              </CardDescription>
              <CardAction className="flex flex-wrap items-center gap-2">
                {verifiedPositioningBundle &&
                verifiedPositioningBundle.points.length > 0 ? (
                  <ToggleGroup
                    multiple={false}
                    aria-label="Positioning matrix data mode"
                    value={[effectiveMatrixMode]}
                    onValueChange={(next) => {
                      const picked = next[0];
                      if (picked === "verified" || picked === "synthesized") {
                        setMatrixMode(picked);
                        setSelectedPointName(null);
                      }
                    }}
                  >
                    <ToggleGroupItem value="verified" size="xs" className="px-2 text-[11px]">
                      Data-Backed
                    </ToggleGroupItem>
                    <ToggleGroupItem value="synthesized" size="xs" className="px-2 text-[11px]">
                      Strategic
                    </ToggleGroupItem>
                  </ToggleGroup>
                ) : null}
                <DataIntegrityBadge
                  dataType={activeMatrixProvenance.dataType}
                  confidence={activeMatrixProvenance.confidence}
                  onClick={() =>
                    onInspectProvenance({
                      title:
                        effectiveMatrixMode === "verified"
                          ? "Data-Backed Positioning Matrix"
                          : "Strategic Positioning Matrix",
                      subtitle: `${activeMatrixPoints.length} mapped positions`,
                      provenance: activeMatrixProvenance,
                    })
                  }
                />
              </CardAction>
            </CardHeader>
            <CardContent>
              {activeMatrixPoints.length === 0 ? (
                <div className="flex h-[260px] items-center justify-center rounded-md border border-dashed border-border bg-muted/30 px-4 text-center text-xs text-muted-foreground">
                  No competitive positioning points modeled for this run.
                </div>
              ) : (
                <>
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>Low {activeMatrixYAxis} (0)</span>
                    <span>High {activeMatrixYAxis} (100)</span>
                  </div>
                  <ChartContainer
                    config={{
                      xScore: {
                        label: activeMatrixXAxis,
                        color: "var(--chart-1)",
                      },
                    }}
                    className="h-[280px] w-full"
                    aria-label={`Competitive positioning matrix: ${activeMatrixXAxis} vs ${activeMatrixYAxis}`}
                  >
                    <ScatterChart margin={{ top: 24, right: 32, left: 4, bottom: 20 }}>
                      <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                      <XAxis
                        type="number"
                        dataKey="xScore"
                        name={activeMatrixXAxis}
                        domain={[0, 100]}
                        tickLine={false}
                        axisLine={false}
                        fontSize={11}
                      />
                      <YAxis
                        type="number"
                        dataKey="yScore"
                        name={activeMatrixYAxis}
                        domain={[0, 100]}
                        tickLine={false}
                        axisLine={false}
                        fontSize={11}
                      />
                      <ReferenceLine
                        x={50}
                        stroke="var(--muted-foreground)"
                        strokeDasharray="4 4"
                      />
                      <ReferenceLine
                        y={50}
                        stroke="var(--muted-foreground)"
                        strokeDasharray="4 4"
                      />
                      <ChartTooltip
                        cursor={{ strokeDasharray: "3 3" }}
                        content={
                          <ChartTooltipContent
                            hideLabel
                            formatter={(_value, _name, item) => {
                              const pt = item.payload as PositioningPoint;
                              return (
                                <div className="max-w-[240px] space-y-1 text-xs">
                                  <div className="font-semibold text-foreground">
                                    {pt.name}
                                  </div>
                                  <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
                                    X: {pt.xScore} · Y: {pt.yScore}
                                  </div>
                                  <p className="text-[11px] leading-snug text-foreground/80">
                                    {pt.note}
                                  </p>
                                </div>
                              );
                            }}
                          />
                        }
                      />
                      <Scatter
                        data={activeMatrixPoints}
                        className="cursor-pointer"
                        onClick={(point) => {
                          const name = (point as { name?: string } | undefined)?.name;
                          if (name) {
                            setSelectedPointName((prev) => (prev === name ? null : name));
                          }
                        }}
                      >
                        <LabelList
                          dataKey="name"
                          position="top"
                          offset={8}
                          fontSize={11}
                          fill="var(--foreground)"
                        />
                        {activeMatrixPoints.map((pt, idx) => {
                          const isSelected = selectedPointName === pt.name;
                          return (
                            <Cell
                              key={`${pt.name}-${idx}`}
                              fill={
                                pt.isRecommendedWhiteSpace
                                  ? "var(--chart-1)"
                                  : "var(--primary)"
                              }
                              stroke={isSelected ? "var(--ring)" : undefined}
                              strokeWidth={isSelected ? 3 : 0}
                              r={pt.isRecommendedWhiteSpace ? 8 : 6}
                            />
                          );
                        })}
                      </Scatter>
                    </ScatterChart>
                  </ChartContainer>

                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {activeMatrixPoints.map((pt, idx) => {
                      const isSelected = selectedPointName === pt.name;
                      return (
                        <Button
                          key={`${pt.name}-${idx}`}
                          type="button"
                          variant="outline"
                          aria-pressed={isSelected}
                          onClick={() =>
                            setSelectedPointName((prev) =>
                              prev === pt.name ? null : pt.name
                            )
                          }
                          className={`h-auto flex-col items-start justify-start whitespace-normal px-3 py-2 text-left text-xs ${
                            pt.isRecommendedWhiteSpace
                              ? "border-accent-foreground/20 bg-accent/60"
                              : "bg-muted/40 hover:bg-muted/70"
                          } ${isSelected ? "ring-2 ring-ring" : ""}`}
                        >
                          <span className="flex w-full items-center justify-between gap-2 font-medium text-foreground">
                            <span className="truncate">{pt.name}</span>
                            <span className="shrink-0 font-mono text-[10px] text-muted-foreground tabular-nums">
                              ({pt.xScore}, {pt.yScore})
                            </span>
                          </span>
                          <span className="mt-0.5 line-clamp-2 text-[11px] font-normal text-muted-foreground">
                            {pt.note}
                          </span>
                        </Button>
                      );
                    })}
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}
