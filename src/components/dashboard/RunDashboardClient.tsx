"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  FileText,
  RotateCcw,
} from "lucide-react";
import { DeleteRunButton } from "@/components/DeleteRunButton";
import { LiveRunBanner } from "@/components/LiveRunBanner";
import {
  ProvenanceSheet,
  type ProvenanceTarget,
} from "@/components/ProvenanceSheet";
import { BlueprintSandboxView } from "@/components/dashboard/BlueprintSandboxView";
import { MarketingSalesView } from "@/components/dashboard/MarketingSalesView";
import { OverviewView } from "@/components/dashboard/OverviewView";
import { ProductsTableView } from "@/components/dashboard/ProductsTableView";
import { SalesDemandView } from "@/components/dashboard/SalesDemandView";
import { VocSocialView } from "@/components/dashboard/VocSocialView";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import {
  Tabs,
  TabsContent,
  TabsIndicator,
  TabsList,
  TabsTrigger,
} from "@/components/ui/tabs";
import { Toggle } from "@/components/ui/toggle";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type {
  ChannelFilter,
  DisplayCurrency,
  RegionCode,
  TaxMode,
} from "@/lib/display-currency";
import {
  productsToCsv,
  runPayloadToMarkdown,
  triggerBrowserDownload,
} from "@/lib/exporters";
import {
  REGION_CODES,
  type MarketRunPayload,
  type RunStage,
  type StageHistoryEntry,
} from "@/lib/schema";

interface RunStatusSnapshot {
  id: string;
  slug: string;
  query: string;
  productType: "physical" | "digital_saas";
  regions?: RegionCode[];
  includeDtc?: boolean;
  status: RunStage;
  progressPercent: number;
  stageMessage: string;
  stageHistory: StageHistoryEntry[];
  updatedAt: string;
  completedAt: string | null;
}

interface RunDashboardClientProps {
  status: RunStatusSnapshot;
  payload: MarketRunPayload | null;
}

const TAB_KEYS = ["overview", "products", "voc", "sales", "marketing", "blueprint"] as const;
type DashboardTab = (typeof TAB_KEYS)[number];

function isDashboardTab(value: string | null): value is DashboardTab {
  return (
    value === "overview" ||
    value === "products" ||
    value === "voc" ||
    value === "sales" ||
    value === "marketing" ||
    value === "blueprint"
  );
}

const SEGMENTED_ITEM_CLASS =
  "min-h-[36px] px-2.5 text-[11px] font-medium text-muted-foreground hover:bg-background/60 hover:text-foreground data-pressed:bg-primary data-pressed:text-primary-foreground data-pressed:shadow-xs sm:min-h-[26px] sm:px-2";

const PRIMARY_TAB_CLASS =
  "min-h-[44px] px-3 py-2 text-[13px] font-medium text-muted-foreground hover:text-foreground data-active:text-foreground sm:min-h-[40px]";

export function RunDashboardClient({ status, payload }: RunDashboardClientProps) {
  const router = useRouter();
  const [provenanceTarget, setProvenanceTarget] =
    useState<ProvenanceTarget | null>(null);

  const hasVatRegion = Boolean(
    payload?.products.some((p) => p.regionCode !== "US")
  );
  const availableRegions = useMemo<RegionCode[]>(() => {
    const present = new Set<RegionCode>();
    for (const r of payload?.regions ?? status.regions ?? []) {
      present.add(r);
    }
    for (const p of payload?.products ?? []) {
      present.add(p.regionCode);
    }
    const ordered = REGION_CODES.filter((code) => present.has(code));
    return ordered.length > 0 ? ordered : [...REGION_CODES];
  }, [payload?.regions, payload?.products, status.regions]);
  const [activeTab, setActiveTab] = useState<DashboardTab>("overview");
  const [displayCurrency, setDisplayCurrency] = useState<DisplayCurrency>(
    hasVatRegion ? "EUR" : "USD"
  );
  const [taxMode, setTaxMode] = useState<TaxMode>(hasVatRegion ? "net" : "gross");
  const [selectedRegions, setSelectedRegions] = useState<RegionCode[]>([]);
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>("ALL");
  const [exportedKind, setExportedKind] = useState<"csv" | "md" | null>(null);
  const [productsDrilldown, setProductsDrilldown] = useState<{
    value: string;
    nonce: number;
  } | null>(null);

  const hasHydratedRef = useRef(false);
  const tabScrollRef = useRef<HTMLDivElement | null>(null);
  const [scrollEdges, setScrollEdges] = useState({ left: false, right: false });

  const buildQueryString = useCallback(
    (
      nextTab: DashboardTab,
      nextCurrency: DisplayCurrency,
      nextTax: TaxMode,
      nextRegions: RegionCode[],
      nextChannel: ChannelFilter
    ) => {
      const params = new URLSearchParams();
      if (nextTab !== "overview") params.set("tab", nextTab);
      params.set("cur", nextCurrency);
      params.set("tax", nextTax);
      if (nextRegions.length > 0) params.set("reg", nextRegions.join(","));
      if (nextChannel !== "ALL") params.set("ch", nextChannel);
      const qs = params.toString();
      return qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    },
    []
  );

  // Hydrate tab & filter state from URL query params on mount
  useEffect(() => {
    const applyFromLocation = () => {
      const params = new URLSearchParams(window.location.search);
      const tabParam = params.get("tab");
      setActiveTab(isDashboardTab(tabParam) ? tabParam : "overview");

      const curParam = params.get("cur");
      if (curParam === "EUR" || curParam === "RON" || curParam === "USD") {
        setDisplayCurrency(curParam);
      }
      const taxParam = params.get("tax");
      if (taxParam === "net" || taxParam === "gross") {
        setTaxMode(taxParam);
      }
      const regParam = params.get("reg");
      if (regParam) {
        const parsed = regParam
          .split(",")
          .filter((r): r is RegionCode =>
            (REGION_CODES as readonly string[]).includes(r)
          );
        setSelectedRegions(parsed);
      }
      const chParam = params.get("ch");
      if (
        chParam === "marketplace" ||
        chParam === "independent_dtc" ||
        chParam === "price_comparator" ||
        chParam === "social_commerce"
      ) {
        setChannelFilter(chParam);
      }
    };

    applyFromLocation();
    hasHydratedRef.current = true;

    window.addEventListener("popstate", applyFromLocation);
    return () => window.removeEventListener("popstate", applyFromLocation);
  }, []);

  // Sync filter state back to URL query params after initial hydration
  useEffect(() => {
    if (!hasHydratedRef.current) return;
    const nextUrl = buildQueryString(
      activeTab,
      displayCurrency,
      taxMode,
      selectedRegions,
      channelFilter
    );
    window.history.replaceState(null, "", nextUrl);
  }, [activeTab, displayCurrency, taxMode, selectedRegions, channelFilter, buildQueryString]);

  const handleTabChange = useCallback(
    (nextValue: string) => {
      if (!isDashboardTab(nextValue) || nextValue === activeTab) return;
      setActiveTab(nextValue);
      if (hasHydratedRef.current) {
        const nextUrl = buildQueryString(
          nextValue,
          displayCurrency,
          taxMode,
          selectedRegions,
          channelFilter
        );
        window.history.pushState(null, "", nextUrl);
      }
    },
    [activeTab, buildQueryString, displayCurrency, taxMode, selectedRegions, channelFilter]
  );

  // Keyboard shortcuts 1-5 for quick tab switching
  useEffect(() => {
    if (!payload) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < TAB_KEYS.length) {
        handleTabChange(TAB_KEYS[idx]);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [payload, handleTabChange]);

  // Track horizontal scroll edges on the 5-tab strip and keep active tab in view
  const updateScrollEdges = useCallback(() => {
    const el = tabScrollRef.current;
    if (!el) return;
    const maxScroll = el.scrollWidth - el.clientWidth;
    setScrollEdges({
      left: el.scrollLeft > 4,
      right: maxScroll > 4 && el.scrollLeft < maxScroll - 4,
    });
  }, []);

  useEffect(() => {
    updateScrollEdges();
    window.addEventListener("resize", updateScrollEdges);
    return () => window.removeEventListener("resize", updateScrollEdges);
  }, [updateScrollEdges, payload]);

  useEffect(() => {
    const el = tabScrollRef.current;
    if (!el) return;
    const activeTrigger = el.querySelector<HTMLElement>(
      '[data-slot="tabs-trigger"][data-active], [data-slot="tabs-trigger"][aria-selected="true"]'
    );
    activeTrigger?.scrollIntoView({
      behavior: "smooth",
      block: "nearest",
      inline: "nearest",
    });
    updateScrollEdges();
  }, [activeTab, updateScrollEdges]);

  const hasActiveFilters = selectedRegions.length > 0 || channelFilter !== "ALL";
  const showCurrencyControl =
    activeTab === "overview" || activeTab === "products" || activeTab === "blueprint";
  const showListingControls = activeTab === "overview" || activeTab === "products";
  const showToolbar = showCurrencyControl || showListingControls;

  const resetFilters = () => {
    setSelectedRegions([]);
    setChannelFilter("ALL");
  };

  const filteredProducts = useMemo(() => {
    if (!payload) return [];
    return payload.products.filter((p) => {
      if (selectedRegions.length > 0 && !selectedRegions.includes(p.regionCode)) {
        return false;
      }
      if (channelFilter !== "ALL" && p.channelType !== channelFilter) return false;
      return true;
    });
  }, [payload, selectedRegions, channelFilter]);

  const markExported = (kind: "csv" | "md") => {
    setExportedKind(kind);
    window.setTimeout(() => {
      setExportedKind((prev) => (prev === kind ? null : prev));
    }, 1800);
  };

  const handleExportMarkdown = () => {
    if (!payload) return;
    const md = runPayloadToMarkdown(payload);
    triggerBrowserDownload(
      `${payload.slug}-brief.md`,
      md,
      "text/markdown;charset=utf-8;"
    );
    markExported("md");
  };

  const handleExportCsv = () => {
    if (!payload) return;
    const csv = productsToCsv(filteredProducts);
    triggerBrowserDownload(
      `${payload.slug}-products.csv`,
      csv,
      "text/csv;charset=utf-8;"
    );
    markExported("csv");
  };

  const completedLabel = useMemo(() => {
    const dateStr = status.completedAt ?? status.updatedAt;
    if (!dateStr) return null;
    const d = new Date(dateStr);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  }, [status.completedAt, status.updatedAt]);

  const showLiveBanner = status.status !== "completed" || !payload;

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="mq-route-enter flex flex-col justify-between gap-3 pb-1 lg:flex-row lg:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              variant="outline"
              className="bg-card font-normal text-foreground/80"
            >
              {status.productType === "physical"
                ? "Physical Product"
                : "Digital / SaaS"}
            </Badge>
            {(status.regions ?? payload?.regions ?? ["US"]).map((r) => (
              <Badge
                key={r}
                variant="outline"
                className="bg-muted/50 font-mono text-[10px] font-medium text-foreground/80"
              >
                {r}
              </Badge>
            ))}
            {status.status === "completed" && payload ? (
              <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                <CheckCircle2
                  className="h-3 w-3 text-emerald-700"
                  aria-hidden="true"
                />
                <span>Completed{completedLabel ? ` · ${completedLabel}` : ""}</span>
              </span>
            ) : null}
            <span className="hidden font-mono text-[11px] text-muted-foreground sm:inline">
              {status.id}
            </span>
          </div>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-foreground sm:text-[26px]">
            {status.query}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {payload ? (
            <>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportCsv}
                title={
                  hasActiveFilters
                    ? `Exports ${filteredProducts.length} filtered listings (out of ${payload.products.length})`
                    : `Exports all ${payload.products.length} listings`
                }
                className="h-9 gap-1.5 bg-card text-xs sm:h-8"
              >
                {exportedKind === "csv" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                ) : (
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {exportedKind === "csv"
                    ? "Exported CSV"
                    : hasActiveFilters
                      ? `Export CSV (${filteredProducts.length})`
                      : "Export CSV"}
                </span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportMarkdown}
                title="Exports the full run brief across all regions and channels"
                className="h-9 gap-1.5 bg-card text-xs sm:h-8"
              >
                {exportedKind === "md" ? (
                  <Check className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                ) : (
                  <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                )}
                <span>
                  {exportedKind === "md" ? "Exported Brief" : "Export Markdown Brief"}
                </span>
              </Button>
            </>
          ) : null}
          <DeleteRunButton
            runId={status.id}
            queryLabel={status.query}
            redirectTo="/"
          />
        </div>
      </div>

      {/* Live Run Progress Banner (only while running or failed) */}
      {showLiveBanner ? (
        <LiveRunBanner
          runId={status.id}
          initialStatus={status}
          onCompleted={() => router.refresh()}
        />
      ) : null}

      {payload ? (
        <Tabs
          value={activeTab}
          onValueChange={handleTabChange}
          className="mq-route-enter-delayed space-y-4"
        >
          {/* Primary 5-View Navigation Bar (sticky below AppShell header) */}
          <div className="sticky top-12 z-20 -mx-1 border-b border-border bg-background/95 px-1 backdrop-blur-sm">
            <div
              ref={tabScrollRef}
              onScroll={updateScrollEdges}
              className="overflow-x-auto overflow-y-hidden"
            >
              <TabsList
                variant="line"
                className="gap-1 bg-transparent p-0 group-data-horizontal/tabs:h-11 sm:group-data-horizontal/tabs:h-10"
              >
                <TabsIndicator variant="line" />
                <TabsTrigger
                  value="overview"
                  title="Overview (1)"
                  className={PRIMARY_TAB_CLASS}
                >
                  Overview
                </TabsTrigger>
                <TabsTrigger
                  value="products"
                  title="Products & Competitors (2)"
                  className={PRIMARY_TAB_CLASS}
                >
                  <span>Products &amp; Competitors</span>
                  <Badge
                    variant="secondary"
                    className="ml-1 h-4 rounded-full px-1.5 py-0 font-mono text-[10px] text-muted-foreground tabular-nums"
                  >
                    {filteredProducts.length}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger
                  value="voc"
                  title="Voice of Customer & Social (3)"
                  className={PRIMARY_TAB_CLASS}
                >
                  <span>Voice of Customer &amp; Social</span>
                  <Badge
                    variant="secondary"
                    className="ml-1 h-4 rounded-full px-1.5 py-0 font-mono text-[10px] text-muted-foreground tabular-nums"
                  >
                    {payload.painPoints.length + payload.socialSignals.length}
                  </Badge>
                </TabsTrigger>
                <TabsTrigger
                  value="sales"
                  title="Sales & Demand (4)"
                  className={PRIMARY_TAB_CLASS}
                >
                  Sales &amp; Demand
                </TabsTrigger>
                <TabsTrigger
                  value="marketing"
                  title="Marketing & Growth (5)"
                  className={PRIMARY_TAB_CLASS}
                >
                  Marketing &amp; Growth
                </TabsTrigger>
                <TabsTrigger
                  value="blueprint"
                  title="Build Blueprint & Margin Sandbox (6)"
                  className={PRIMARY_TAB_CLASS}
                >
                  Build Blueprint &amp; Margin Sandbox
                </TabsTrigger>
              </TabsList>
            </div>
            {scrollEdges.left ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 left-0 w-8 bg-gradient-to-r from-background to-transparent"
              />
            ) : null}
            {scrollEdges.right ? (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-background to-transparent"
              />
            ) : null}
          </div>

          {/* Contextual Display & Filter Controls (scoped to active tab) */}
          {showToolbar ? (
            <Card className="mq-toolbar-enter rounded-lg py-2 shadow-none">
              <CardContent className="flex flex-wrap items-center justify-between gap-2.5 px-3 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  {/* Currency Switcher (Overview, Products, Blueprint) */}
                  {showCurrencyControl ? (
                    <div className="flex items-center gap-1.5">
                      <span className="text-[11px] font-medium text-muted-foreground">
                        Currency
                      </span>
                      <ToggleGroup
                        multiple={false}
                        aria-label="Display currency"
                        value={[displayCurrency]}
                        onValueChange={(next) => {
                          const picked = next[0] as DisplayCurrency | undefined;
                          if (picked) setDisplayCurrency(picked);
                        }}
                      >
                        {(["EUR", "RON", "USD"] as const).map((cur) => (
                          <ToggleGroupItem
                            key={cur}
                            value={cur}
                            size="xs"
                            className={`${SEGMENTED_ITEM_CLASS} font-mono`}
                          >
                            {cur}
                          </ToggleGroupItem>
                        ))}
                      </ToggleGroup>
                    </div>
                  ) : null}

                  {/* Tax Mode, Regions & Channel (Overview & Products only) */}
                  {showListingControls ? (
                    <>
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-medium text-muted-foreground">
                          VAT Mode
                        </span>
                        <ToggleGroup
                          multiple={false}
                          aria-label="VAT display mode"
                          value={[taxMode]}
                          onValueChange={(next) => {
                            const picked = next[0] as TaxMode | undefined;
                            if (picked) setTaxMode(picked);
                          }}
                        >
                          <ToggleGroupItem
                            value="net"
                            size="xs"
                            className={SEGMENTED_ITEM_CLASS}
                          >
                            Net Ex-VAT
                          </ToggleGroupItem>
                          <ToggleGroupItem
                            value="gross"
                            size="xs"
                            className={SEGMENTED_ITEM_CLASS}
                          >
                            Gross
                          </ToggleGroupItem>
                        </ToggleGroup>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-medium text-muted-foreground">
                          Regions
                        </span>
                        <div className="inline-flex items-center gap-1 rounded-lg border border-border bg-muted/60 p-[3px]">
                          <Toggle
                            size="xs"
                            pressed={selectedRegions.length === 0}
                            onPressedChange={() => setSelectedRegions([])}
                            className={`${SEGMENTED_ITEM_CLASS} font-mono`}
                          >
                            All
                          </Toggle>
                          <Separator orientation="vertical" className="h-4" />
                          <ToggleGroup
                            multiple
                            aria-label="Filter by region"
                            value={selectedRegions}
                            onValueChange={(next) =>
                              setSelectedRegions(next as RegionCode[])
                            }
                            className="border-0 bg-transparent p-0"
                          >
                            {availableRegions.map((reg) => (
                              <ToggleGroupItem
                                key={reg}
                                value={reg}
                                size="xs"
                                className={`${SEGMENTED_ITEM_CLASS} font-mono`}
                              >
                                {reg}
                              </ToggleGroupItem>
                            ))}
                          </ToggleGroup>
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-medium text-muted-foreground">
                          Channel
                        </span>
                        <div className="overflow-x-auto">
                          <ToggleGroup
                            multiple={false}
                            aria-label="Filter by channel"
                            value={[channelFilter]}
                            onValueChange={(next) => {
                              const picked = next[0] as ChannelFilter | undefined;
                              if (picked) setChannelFilter(picked);
                            }}
                          >
                            {(
                              [
                                { key: "ALL", label: "All" },
                                { key: "marketplace", label: "Marketplaces" },
                                { key: "independent_dtc", label: "DTC" },
                                { key: "social_commerce", label: "Social" },
                                { key: "price_comparator", label: "Comparators" },
                              ] as const
                            ).map((ch) => (
                              <ToggleGroupItem
                                key={ch.key}
                                value={ch.key}
                                size="xs"
                                className={SEGMENTED_ITEM_CLASS}
                              >
                                {ch.label}
                              </ToggleGroupItem>
                            ))}
                          </ToggleGroup>
                        </div>
                      </div>

                      {hasActiveFilters ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          onClick={resetFilters}
                          className="min-h-[36px] gap-1 bg-muted/50 px-2.5 text-[11px] sm:min-h-[26px]"
                        >
                          <RotateCcw className="h-3 w-3" aria-hidden="true" />
                          <span>Reset filters</span>
                        </Button>
                      ) : null}
                    </>
                  ) : null}
                </div>

                {showListingControls ? (
                  <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    Showing {filteredProducts.length} / {payload.products.length} listings
                    {payload.analytics.fxDate ? ` · FX ${payload.analytics.fxDate}` : ""}
                  </div>
                ) : (
                  <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {payload.analytics.fxDate ? `FX ${payload.analytics.fxDate}` : ""}
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}

          <div className="relative">
            <TabsContent value="overview" className="mq-tab-panel mt-0">
              <OverviewView
                run={payload}
                filteredProducts={filteredProducts}
                displayCurrency={displayCurrency}
                taxMode={taxMode}
                hasActiveFilters={hasActiveFilters}
                onResetFilters={resetFilters}
                onDrillDownToProducts={(query) => {
                  setProductsDrilldown({ value: query, nonce: Date.now() });
                  handleTabChange("products");
                }}
                onInspectProvenance={setProvenanceTarget}
              />
            </TabsContent>

            <TabsContent value="products" className="mq-tab-panel mt-0">
              <ProductsTableView
                products={filteredProducts}
                displayCurrency={displayCurrency}
                taxMode={taxMode}
                fxRatesEur={payload.analytics.fxRatesEur}
                hasActiveGlobalFilters={hasActiveFilters}
                onResetGlobalFilters={resetFilters}
                drilldownQuery={productsDrilldown}
                onInspectProvenance={setProvenanceTarget}
              />
            </TabsContent>

            <TabsContent value="voc" className="mq-tab-panel mt-0">
              <VocSocialView
                painPoints={payload.painPoints}
                socialSignals={payload.socialSignals}
                onInspectProvenance={setProvenanceTarget}
              />
            </TabsContent>

            <TabsContent value="sales" className="mq-tab-panel mt-0">
              <SalesDemandView
                gtm={payload.gtm}
                products={payload.products}
                analytics={payload.analytics}
                productType={payload.productType}
                searchIntel={payload.searchIntel}
                adIntel={payload.adIntel}
                historicalVelocity={payload.historicalVelocity}
                onInspectProvenance={setProvenanceTarget}
              />
            </TabsContent>

            <TabsContent value="marketing" className="mq-tab-panel mt-0">
              <MarketingSalesView
                gtm={payload.gtm}
                products={payload.products}
                analytics={payload.analytics}
                searchIntel={payload.searchIntel}
                adIntel={payload.adIntel}
                runId={payload.id}
                onInspectProvenance={setProvenanceTarget}
              />
            </TabsContent>

            <TabsContent value="blueprint" className="mq-tab-panel mt-0">
              <BlueprintSandboxView
                blueprint={payload.blueprint}
                scrapedMedianPriceUsd={payload.analytics.medianPrice}
                fxRatesEur={payload.analytics.fxRatesEur}
                productType={payload.productType}
                displayCurrency={displayCurrency}
                onInspectProvenance={setProvenanceTarget}
              />
            </TabsContent>
          </div>
        </Tabs>
      ) : status.status === "failed" ? (
        <Card className="border-destructive/30 py-8 text-center shadow-none">
          <CardHeader className="items-center gap-2">
            <AlertTriangle
              className="h-5 w-5 text-destructive"
              aria-hidden="true"
            />
            <CardTitle className="text-sm font-medium text-foreground">
              Run failed before completion
            </CardTitle>
            <CardDescription className="max-w-md text-xs">
              {status.stageMessage ||
                "The pipeline halted before committing validated market data."}
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col items-center gap-3">
            <code className="rounded-md border border-border bg-muted/60 px-2.5 py-1 font-mono text-[11px] text-foreground">
              /marketquarry &quot;{status.query}&quot;
            </code>
            <Button
              variant="outline"
              size="sm"
              nativeButton={false}
              render={<Link href="/" />}
              className="h-8 text-xs"
            >
              Back to All Runs
            </Button>
          </CardContent>
        </Card>
      ) : (
        <Card className="py-10 text-center shadow-none">
          <CardHeader className="items-center">
            <CardTitle className="text-sm font-medium">
              Pipeline in progress
            </CardTitle>
            <CardDescription className="text-xs">
              This page polls status every 2 seconds and will render all 5
              intelligence views automatically once validation completes.
            </CardDescription>
          </CardHeader>
        </Card>
      )}

      <ProvenanceSheet
        target={provenanceTarget}
        onOpenChange={(open) => {
          if (!open) setProvenanceTarget(null);
        }}
      />
    </div>
  );
}
