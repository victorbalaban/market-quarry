"use client";

import { useCallback, useMemo, useState } from "react";
import { safeExternalHref } from "@/lib/utils";
import {
  AlertCircle,
  Check,
  Copy,
  ExternalLink,
  Info,
  MessageSquare,
  RotateCcw,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { DataIntegrityBadge } from "@/components/DataIntegrityBadge";
import type { ProvenanceTarget } from "@/components/ProvenanceSheet";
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import type { PainPointItem, SocialSignalItem } from "@/lib/schema";

interface VocSocialViewProps {
  painPoints: PainPointItem[];
  socialSignals: SocialSignalItem[];
  onInspectProvenance: (target: ProvenanceTarget) => void;
}

type SocialSort = "engagement" | "comments" | "recent";

const SEVERITY_STYLE: Record<PainPointItem["severity"], string> = {
  critical: "border-destructive/30 bg-destructive/10 text-destructive font-semibold",
  high: "border-foreground/30 bg-secondary text-foreground font-semibold",
  medium: "border-border bg-muted/60 text-muted-foreground font-medium",
};

const SENTIMENT_LABEL: Record<"negative" | "mixed" | "positive", string> = {
  negative: "Negative",
  mixed: "Mixed",
  positive: "Positive",
};

const SOCIAL_PLATFORM_ORDER = [
  "all",
  "youtube",
  "reddit",
  "tiktok",
  "trustpilot",
  "forum",
  "instagram",
  "facebook",
  "x",
] as const;

const SOCIAL_PLATFORM_LABEL: Record<string, string> = {
  all: "All",
  youtube: "YouTube",
  reddit: "Reddit",
  tiktok: "TikTok",
  trustpilot: "Trustpilot",
  forum: "Forums",
  instagram: "Instagram",
  facebook: "Facebook",
  x: "X",
};

function formatShortDate(raw: string): string {
  if (!raw) return "";
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

interface VocThemeCardProps {
  item: PainPointItem;
  isExpanded: boolean;
  onToggleExpand: () => void;
  onInspectProvenance: (target: ProvenanceTarget) => void;
}

function VocThemeCard({
  item,
  isExpanded,
  onToggleExpand,
  onInspectProvenance,
}: VocThemeCardProps) {
  const isPain = item.kind === "pain_point";
  const visibleQuotes = isExpanded ? item.quotes : item.quotes.slice(0, 2);
  const hiddenCount = Math.max(0, item.quotes.length - 2);

  return (
    <Card className="shadow-none">
      <CardHeader className="pb-2">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-border bg-muted/60 font-mono text-[11px] font-semibold text-foreground tabular-nums">
              {item.rank}
            </span>
            <CardTitle className="text-sm font-semibold text-foreground">
              {item.theme}
            </CardTitle>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Badge
              variant="outline"
              className={`gap-1 text-[11px] uppercase ${SEVERITY_STYLE[item.severity]}`}
            >
              {item.severity === "critical" ? (
                <AlertCircle className="h-3 w-3" aria-hidden="true" />
              ) : null}
              <span>{item.severity}</span>
            </Badge>
            <DataIntegrityBadge
              dataType={item.provenance.dataType}
              confidence={item.provenance.confidence}
              onClick={() =>
                onInspectProvenance({
                  title: `${isPain ? "Pain Point" : "Feature Request"} #${item.rank}: ${item.theme}`,
                  subtitle: `${item.mentionCount} mentions (${item.sharePercent.toFixed(1)}% share)`,
                  provenance: {
                    ...item.provenance,
                    quotes: item.quotes,
                  },
                })
              }
            />
          </div>
        </div>
      </CardHeader>
      <CardContent className="space-y-3">
        <div className="flex items-center gap-3">
          <div
            role="progressbar"
            aria-label={`${item.theme} signal share`}
            aria-valuenow={Math.round(item.sharePercent)}
            aria-valuemin={0}
            aria-valuemax={100}
            className="h-1.5 flex-1 overflow-hidden rounded-full bg-muted"
          >
            <div
              className={`h-full transition-[width] duration-300 ${
                isPain ? "bg-foreground" : "bg-chart-1"
              }`}
              style={{ width: `${Math.min(100, item.sharePercent)}%` }}
            />
          </div>
          <span className="inline-flex items-center gap-1 font-mono text-xs text-muted-foreground tabular-nums">
            <span>
              {item.sharePercent.toFixed(1)}% · {item.mentionCount}{" "}
              {isPain ? "mentions" : "requests"}
            </span>
            <Tooltip>
              <TooltipTrigger
                aria-label="What is signal share?"
                className="inline-flex text-muted-foreground/80 hover:text-foreground"
              >
                <Info className="h-3 w-3" aria-hidden="true" />
              </TooltipTrigger>
              <TooltipContent className="text-xs">
                Percentage of sampled {isPain ? "buyer complaints" : "feature demand mentions"} attributed to this theme
              </TooltipContent>
            </Tooltip>
          </span>
        </div>

        <p className="text-[13px] leading-relaxed text-foreground/85">
          {item.summary}
        </p>

        {visibleQuotes.length > 0 ? (
          <div className="space-y-2">
            {visibleQuotes.map((q, idx) => (
              <blockquote
                key={`${item.id}-q-${idx}`}
                className="rounded-md border border-border bg-muted/50 px-3 py-2.5"
              >
                <p className="text-[13px] leading-relaxed text-foreground">
                  &ldquo;{q.quote}&rdquo;
                </p>
                <footer className="mt-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span>
                      {q.author} · {q.platform}
                      {q.publishedAt ? ` · ${formatShortDate(q.publishedAt)}` : ""}
                    </span>
                    {q.sentiment ? (
                      <Badge
                        variant="outline"
                        className="h-4 px-1.5 py-0 text-[11px] font-normal text-muted-foreground"
                      >
                        {SENTIMENT_LABEL[q.sentiment]}
                      </Badge>
                    ) : null}
                  </span>
                  <a
                    href={safeExternalHref(q.url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={`Source quote by ${q.author} on ${q.platform} (opens in new tab)`}
                    className="-my-1 inline-flex items-center gap-1 py-1 font-medium text-accent-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                  >
                    <span>Source</span>
                    <ExternalLink className="h-3 w-3" aria-hidden="true" />
                  </a>
                </footer>
              </blockquote>
            ))}
            {hiddenCount > 0 ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-expanded={isExpanded}
                onClick={onToggleExpand}
                className="h-8 px-2 text-xs font-medium text-accent-foreground"
              >
                {isExpanded
                  ? "Show fewer quotes"
                  : `Show ${hiddenCount} more quote${hiddenCount === 1 ? "" : "s"}`}
              </Button>
            ) : null}
          </div>
        ) : null}
      </CardContent>
    </Card>
  );
}

export function VocSocialView({
  painPoints,
  socialSignals,
  onInspectProvenance,
}: VocSocialViewProps) {
  const [search, setSearch] = useState("");
  const [severityFilter, setSeverityFilter] = useState<string>("all");
  const [socialPlatform, setSocialPlatform] = useState<string>("all");
  const [socialSort, setSocialSort] = useState<SocialSort>("engagement");
  const [expandedThemes, setExpandedThemes] = useState<Record<string, boolean>>({});
  const [copiedHookKey, setCopiedHookKey] = useState<string | null>(null);

  const allPains = useMemo(
    () =>
      painPoints
        .filter((p) => p.kind === "pain_point")
        .sort((a, b) => a.rank - b.rank),
    [painPoints]
  );

  const allFeatures = useMemo(
    () =>
      painPoints
        .filter((p) => p.kind === "feature_request")
        .sort((a, b) => a.rank - b.rank),
    [painPoints]
  );

  const kpiSummary = useMemo(() => {
    const criticalHighCount = painPoints.filter(
      (p) => p.severity === "critical" || p.severity === "high"
    ).length;
    const totalMentions = painPoints.reduce((acc, p) => acc + p.mentionCount, 0);
    const totalEngagement = socialSignals.reduce(
      (acc, s) => acc + s.engagementCount,
      0
    );
    return { criticalHighCount, totalMentions, totalEngagement };
  }, [painPoints, socialSignals]);

  const matchesVocFilter = useCallback(
    (item: PainPointItem) => {
      if (severityFilter !== "all" && item.severity !== severityFilter) {
        return false;
      }
      const q = search.trim().toLowerCase();
      if (!q) return true;
      const haystack = `${item.theme} ${item.summary} ${item.quotes.map((qt) => `${qt.quote} ${qt.author}`).join(" ")}`.toLowerCase();
      return haystack.includes(q);
    },
    [search, severityFilter]
  );

  const rankedPains = useMemo(
    () => allPains.filter(matchesVocFilter),
    [allPains, matchesVocFilter]
  );

  const featureRequests = useMemo(
    () => allFeatures.filter(matchesVocFilter),
    [allFeatures, matchesVocFilter]
  );

  const platformCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: socialSignals.length,
      youtube: 0,
      reddit: 0,
      tiktok: 0,
      trustpilot: 0,
      forum: 0,
      instagram: 0,
      facebook: 0,
      x: 0,
    };
    for (const s of socialSignals) {
      counts[s.platform] = (counts[s.platform] ?? 0) + 1;
    }
    return counts;
  }, [socialSignals]);

  const visiblePlatformTabs = useMemo(() => {
    const coreSet = new Set(["all", "youtube", "reddit", "tiktok"]);
    return SOCIAL_PLATFORM_ORDER.filter(
      (plat) => coreSet.has(plat) || (platformCounts[plat] ?? 0) > 0
    );
  }, [platformCounts]);

  const filteredSocial = useMemo(() => {
    const q = search.trim().toLowerCase();
    const list = socialSignals.filter((s) => {
      if (socialPlatform !== "all" && s.platform !== socialPlatform) return false;
      if (!q) return true;
      const haystack = `${s.title} ${s.author} ${s.summary} ${s.keyHooks.join(" ")}`.toLowerCase();
      return haystack.includes(q);
    });
    return [...list].sort((a, b) => {
      if (socialSort === "comments") return b.commentCount - a.commentCount;
      if (socialSort === "recent") {
        return (
          new Date(b.publishedAt).getTime() - new Date(a.publishedAt).getTime()
        );
      }
      return b.engagementCount - a.engagementCount;
    });
  }, [socialSignals, socialPlatform, socialSort, search]);

  const collapsibleIds = useMemo(
    () =>
      [...rankedPains, ...featureRequests]
        .filter((item) => item.quotes.length > 2)
        .map((item) => item.id),
    [rankedPains, featureRequests]
  );

  const allExpanded =
    collapsibleIds.length > 0 &&
    collapsibleIds.every((id) => Boolean(expandedThemes[id]));

  const toggleAllQuotes = () => {
    if (allExpanded) {
      setExpandedThemes({});
    } else {
      const next: Record<string, boolean> = {};
      for (const id of collapsibleIds) next[id] = true;
      setExpandedThemes(next);
    }
  };

  const handleCopyHook = (hook: string, key: string) => {
    navigator.clipboard?.writeText(hook).catch(() => {});
    setCopiedHookKey(key);
    window.setTimeout(() => {
      setCopiedHookKey((prev) => (prev === key ? null : prev));
    }, 1500);
  };

  const hasFilters =
    search.trim() !== "" || severityFilter !== "all" || socialPlatform !== "all";

  return (
    <div className="space-y-6">
      {/* Top-Level VoC KPI Summary Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="shadow-none">
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Buyer Pain Themes
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {allPains.length}
            </div>
            <p className="mt-1 text-xs text-muted-foreground tabular-nums">
              {kpiSummary.criticalHighCount} critical / high priority
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Unmet Feature Requests
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {allFeatures.length}
            </div>
            <p className="mt-1 text-xs text-muted-foreground tabular-nums">
              Explicit buyer pull signals
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Quoted Mentions
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {kpiSummary.totalMentions.toLocaleString()}
            </div>
            <p className="mt-1 text-xs text-muted-foreground tabular-nums">
              Across reviews &amp; community threads
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Social Signals
            </CardTitle>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {socialSignals.length}
            </div>
            <p className="mt-1 text-xs text-muted-foreground tabular-nums">
              {kpiSummary.totalEngagement.toLocaleString()} total engagements
            </p>
          </CardContent>
        </Card>
      </div>

      {/* VoC Search & Filter Bar */}
      <Card className="py-2.5 shadow-none">
        <CardContent className="flex flex-wrap items-center justify-between gap-2.5 px-3">
          <div className="flex flex-1 flex-wrap items-center gap-2">
            <div className="relative min-w-[220px] flex-1 sm:max-w-[300px]">
              <Search
                className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Escape" && search) {
                    e.stopPropagation();
                    setSearch("");
                  }
                }}
                placeholder="Search themes, quotes, or hooks…"
                aria-label="Search VoC themes, quotes, or social hooks"
                className="h-9 pr-8 pl-8 text-xs sm:h-8"
              />
              {search ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-xs"
                  onClick={() => setSearch("")}
                  aria-label="Clear VoC search"
                  className="absolute top-1/2 right-1 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" aria-hidden="true" />
                </Button>
              ) : null}
            </div>

            <Select
              value={severityFilter}
              onValueChange={(value) => setSeverityFilter(value ?? "all")}
            >
              <SelectTrigger
                size="sm"
                aria-label="Filter themes by severity"
                className="h-9 min-w-[140px] text-xs sm:h-8"
              >
                <SelectValue>
                  {severityFilter === "all"
                    ? "Severity: All"
                    : `Severity: ${severityFilter}`}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All severities</SelectItem>
                <SelectItem value="critical">Critical</SelectItem>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
              </SelectContent>
            </Select>

            {hasFilters ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  setSearch("");
                  setSeverityFilter("all");
                  setSocialPlatform("all");
                }}
                className="h-9 gap-1 px-2 text-xs text-muted-foreground hover:text-foreground sm:h-8"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Reset filters</span>
              </Button>
            ) : null}
          </div>

          {collapsibleIds.length > 0 ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={toggleAllQuotes}
              className="h-9 text-xs sm:h-8"
            >
              {allExpanded ? "Collapse all quotes" : "Expand all quotes"}
            </Button>
          ) : null}
        </CardContent>
      </Card>

      {/* Section 1: Ranked Buyer Pain Points (Full-Width Stacked) */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Ranked Buyer Pain Points
            </h2>
            <p className="text-xs text-muted-foreground">
              Ordered by recurring complaint share across reviews and forum threads
            </p>
          </div>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {rankedPains.length} of {allPains.length} themes
          </span>
        </div>

        {rankedPains.length === 0 ? (
          <Card className="shadow-none">
            <CardContent className="py-6 text-center text-xs text-muted-foreground">
              {allPains.length === 0
                ? "No buyer pain points recorded for this run."
                : "No pain points match your current search or severity filter."}
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {rankedPains.map((pp) => (
              <VocThemeCard
                key={pp.id}
                item={pp}
                isExpanded={Boolean(expandedThemes[pp.id])}
                onToggleExpand={() =>
                  setExpandedThemes((prev) => ({
                    ...prev,
                    [pp.id]: !prev[pp.id],
                  }))
                }
                onInspectProvenance={onInspectProvenance}
              />
            ))}
          </div>
        )}
      </section>

      {/* Section 2: Unmet Feature Requests (Full-Width Stacked, Unified Card) */}
      <section className="space-y-3 border-t border-border pt-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-1.5 text-base font-semibold tracking-tight text-foreground">
              <Sparkles className="h-4 w-4 text-chart-1" aria-hidden="true" />
              <span>Unmet Feature Requests</span>
            </h2>
            <p className="text-xs text-muted-foreground">
              Explicit buyer pull signals missing in current SKUs
            </p>
          </div>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {featureRequests.length} of {allFeatures.length} themes
          </span>
        </div>

        {featureRequests.length === 0 ? (
          <Card className="shadow-none">
            <CardContent className="py-6 text-center text-xs text-muted-foreground">
              {allFeatures.length === 0
                ? "No unmet feature requests recorded for this run."
                : "No feature requests match your current search or severity filter."}
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            {featureRequests.map((fr) => (
              <VocThemeCard
                key={fr.id}
                item={fr}
                isExpanded={Boolean(expandedThemes[fr.id])}
                onToggleExpand={() =>
                  setExpandedThemes((prev) => ({
                    ...prev,
                    [fr.id]: !prev[fr.id],
                  }))
                }
                onInspectProvenance={onInspectProvenance}
              />
            ))}
          </div>
        )}
      </section>

      {/* Section 3: Social & Video Evidence Breakdown */}
      <section className="space-y-3 border-t border-border pt-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold tracking-tight text-foreground">
              Social, Video &amp; Community VoC Breakdown
            </h2>
            <p className="text-xs text-muted-foreground">
              YouTube, Reddit, TikTok, Trustpilot, forums, Instagram, Facebook &amp; X buyer signals
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ToggleGroup
              multiple={false}
              aria-label="Filter social signals by platform"
              value={[socialPlatform]}
              onValueChange={(next) => {
                const picked = next[0];
                if (picked) setSocialPlatform(picked);
              }}
            >
              {visiblePlatformTabs.map((plat) => {
                const count = platformCounts[plat] ?? 0;
                return (
                  <ToggleGroupItem
                    key={plat}
                    value={plat}
                    size="xs"
                    disabled={plat !== "all" && count === 0}
                    className="min-h-[36px] px-2.5 text-xs text-muted-foreground hover:bg-background/60 hover:text-foreground data-pressed:bg-primary data-pressed:text-primary-foreground data-pressed:shadow-xs sm:min-h-[28px]"
                  >
                    <span>{SOCIAL_PLATFORM_LABEL[plat] ?? plat}</span>
                    <span className="ml-0.5 font-mono text-[11px] opacity-75 tabular-nums">
                      ({count})
                    </span>
                  </ToggleGroupItem>
                );
              })}
            </ToggleGroup>

            <Select
              value={socialSort}
              onValueChange={(value) => setSocialSort((value as SocialSort) ?? "engagement")}
            >
              <SelectTrigger
                size="sm"
                aria-label="Sort social signals"
                className="h-9 min-w-[140px] text-xs sm:h-8"
              >
                <SelectValue>
                  {socialSort === "engagement"
                    ? "Sort: Engagement"
                    : socialSort === "comments"
                      ? "Sort: Comments"
                      : "Sort: Recent"}
                </SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="engagement">Engagement</SelectItem>
                <SelectItem value="comments">Comments</SelectItem>
                <SelectItem value="recent">Recent</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {filteredSocial.length === 0 ? (
          <Card className="py-8 text-center text-xs text-muted-foreground shadow-none">
            <CardContent>
              <p>
                No {socialPlatform === "all" ? "" : `${socialPlatform} `}social signals
                match the current filters.
              </p>
              {socialPlatform !== "all" || search.trim() !== "" ? (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setSocialPlatform("all");
                    setSearch("");
                  }}
                  className="mt-3 text-xs"
                >
                  Show all social signals
                </Button>
              ) : null}
            </CardContent>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            {filteredSocial.map((sig) => (
              <Card key={sig.id} className="flex flex-col shadow-none">
                <CardHeader className="pb-2">
                  <div className="flex items-center justify-between gap-2">
                    <Badge
                      variant="outline"
                      className="bg-muted/60 font-mono text-[11px] uppercase text-foreground"
                    >
                      {SOCIAL_PLATFORM_LABEL[sig.platform] ?? sig.platform}
                    </Badge>
                    <div className="flex items-center gap-1.5">
                      {sig.quotes.length > 0 ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={() =>
                            onInspectProvenance({
                              title: sig.title,
                              subtitle: `${sig.platform} · ${sig.author}`,
                              provenance: {
                                ...sig.provenance,
                                quotes: sig.quotes,
                              },
                            })
                          }
                          className="h-6 px-1.5 font-mono text-[11px] text-muted-foreground tabular-nums"
                        >
                          {sig.quotes.length} quote{sig.quotes.length === 1 ? "" : "s"}
                        </Button>
                      ) : null}
                      <DataIntegrityBadge
                        dataType={sig.provenance.dataType}
                        confidence={sig.provenance.confidence}
                        onClick={() =>
                          onInspectProvenance({
                            title: sig.title,
                            subtitle: `${sig.platform} · ${sig.author}`,
                            provenance: {
                              ...sig.provenance,
                              quotes: sig.quotes,
                            },
                          })
                        }
                      />
                    </div>
                  </div>
                  <CardTitle className="mt-1.5 min-w-0 break-words text-sm font-semibold leading-snug text-foreground">
                    {sig.title}
                  </CardTitle>
                  <CardDescription className="flex items-center justify-between gap-2 text-[11px] tabular-nums">
                    <span className="min-w-0 truncate">{sig.author}</span>
                    <span className="shrink-0">
                      {sig.engagementCount.toLocaleString()} engagements ·{" "}
                      {sig.commentCount.toLocaleString()} comments
                    </span>
                  </CardDescription>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col justify-between space-y-3">
                  <div className="space-y-2.5">
                    <p className="text-[13px] leading-relaxed text-foreground/85">
                      {sig.summary}
                    </p>
                    {sig.keyHooks.length > 0 ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                          <span>Observed Hooks</span>
                          <Tooltip>
                            <TooltipTrigger
                              aria-label="What are Observed Hooks?"
                              className="inline-flex text-muted-foreground/80 hover:text-foreground"
                            >
                              <Info className="h-3 w-3" aria-hidden="true" />
                            </TooltipTrigger>
                            <TooltipContent className="text-xs">
                              High-retention opening angles extracted from this video or thread
                            </TooltipContent>
                          </Tooltip>
                        </div>
                        <ul className="space-y-1.5">
                          {sig.keyHooks.map((hook, i) => {
                            const hookKey = `${sig.id}-hook-${i}`;
                            const isCopied = copiedHookKey === hookKey;
                            return (
                              <li
                                key={hookKey}
                                className="flex items-start justify-between gap-2 rounded-md border border-border/60 bg-muted/40 px-2.5 py-1.5 text-[13px] text-foreground/90"
                              >
                                <span className="flex min-w-0 items-start gap-1.5">
                                  <MessageSquare
                                    className="mt-1 h-3 w-3 shrink-0 text-chart-1"
                                    aria-hidden="true"
                                  />
                                  <span className="min-w-0 break-words">{hook}</span>
                                </span>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  onClick={() => handleCopyHook(hook, hookKey)}
                                  aria-label={isCopied ? "Hook copied" : "Copy hook"}
                                  className="shrink-0 text-muted-foreground hover:text-foreground"
                                >
                                  {isCopied ? (
                                    <Check
                                      className="h-3 w-3 text-emerald-700"
                                      aria-hidden="true"
                                    />
                                  ) : (
                                    <Copy className="h-3 w-3" aria-hidden="true" />
                                  )}
                                </Button>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ) : null}
                  </div>

                  <div className="flex items-center justify-between border-t border-border pt-2.5 text-[11px] text-muted-foreground">
                    <span className="font-mono tabular-nums">
                      {formatShortDate(sig.publishedAt)}
                    </span>
                    <Button
                      variant="outline"
                      size="xs"
                      nativeButton={false}
                      render={
                        <a
                          href={safeExternalHref(sig.url)}
                          target="_blank"
                          rel="noopener noreferrer"
                        />
                      }
                      aria-label={`Open ${sig.platform} thread: ${sig.title} (opens in new tab)`}
                      className="h-8 gap-1 px-2.5 text-xs font-medium text-accent-foreground"
                    >
                      <span>Open Thread</span>
                      <ExternalLink className="h-3 w-3" aria-hidden="true" />
                    </Button>
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
