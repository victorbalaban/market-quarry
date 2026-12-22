"use client";

import { useMemo, useState } from "react";
import { ArrowUpRight, Info } from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  Scatter,
  ScatterChart,
  XAxis,
  YAxis,
  ZAxis,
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
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  computeFilteredNumericStats,
  convertFromEur,
  formatCurrencyAmount,
  getProductDisplayPrice,
  type DisplayCurrency,
  type TaxMode,
} from "@/lib/display-currency";
import type { MarketRunPayload, ProductItem, ScatterPoint } from "@/lib/schema";

interface OverviewViewProps {
  run: MarketRunPayload;
  filteredProducts: ProductItem[];
  displayCurrency: DisplayCurrency;
  taxMode: TaxMode;
  hasActiveFilters?: boolean;
  onResetFilters?: () => void;
  onDrillDownToProducts?: (searchQuery: string) => void;
  onInspectProvenance: (target: ProvenanceTarget) => void;
}

const ZONE_META: Record<
  ScatterPoint["opportunityZone"],
  { label: string; color: string; stroke?: string }
> = {
  premium_under_served: { label: "Premium High-Rated", color: "#2563eb" },
  value_leader: { label: "Value Leader", color: "#18181b" },
  crowded_core: { label: "Core Market", color: "#71717a" },
  low_rated_risk: { label: "Sub-4.2 Risk", color: "#a1a1aa", stroke: "#71717a" },
};

const SATURATION_LABEL: Record<string, string> = {
  low: "Low Barrier",
  moderate: "Moderate Competition",
  high: "High Saturation",
  very_high: "Very High Saturation",
};

function formatAxisPrice(value: number, currency: DisplayCurrency): string {
  if (currency === "EUR") return `€${Math.round(value)}`;
  if (currency === "USD") return `$${Math.round(value)}`;
  return `${Math.round(value)} RON`;
}

function buildDisplayHistogram(
  values: number[],
  currency: DisplayCurrency,
  binCount = 6
) {
  if (values.length === 0) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (min === max) {
    return [
      {
        label: formatCurrencyAmount(min, currency, true),
        count: values.length,
        sharePercent: 100,
      },
    ];
  }
  const start = Math.floor(min / 5) * 5;
  const rawStep = (max - start) / binCount;
  const step = Math.max(1, Math.ceil(rawStep / 5) * 5);
  const bins: Array<{ label: string; count: number; sharePercent: number }> = [];

  for (let i = 0; i < binCount; i++) {
    const bMin = start + i * step;
    const bMax = bMin + step;
    const isLast = i === binCount - 1;
    const count = values.filter((v) =>
      isLast ? v >= bMin : v >= bMin && v < bMax
    ).length;
    bins.push({
      label:
        currency === "RON"
          ? `${bMin}–${bMax} RON`
          : `${currency === "EUR" ? "€" : "$"}${bMin}–${bMax}`,
      count,
      sharePercent: Math.round((count / values.length) * 1000) / 10,
    });
  }
  return bins;
}

function GlobalRunBadge() {
  return (
    <Badge
      variant="outline"
      className="h-4 px-1.5 text-[11px] font-normal text-muted-foreground"
    >
      Global Run
    </Badge>
  );
}

export function OverviewView({
  run,
  filteredProducts,
  displayCurrency,
  taxMode,
  hasActiveFilters = false,
  onResetFilters,
  onDrillDownToProducts,
  onInspectProvenance,
}: OverviewViewProps) {
  const { analytics } = run;
  const fxRates = analytics.fxRatesEur;
  const usdPerEur = fxRates?.USD ?? 1.082;
  const [showAllEan, setShowAllEan] = useState(false);

  const fmt = (val: number, compact = false) =>
    formatCurrencyAmount(val, displayCurrency, compact);

  const displayPrices = useMemo(
    () =>
      filteredProducts
        .filter((p) => p.price > 0)
        .map((p) => getProductDisplayPrice(p, displayCurrency, taxMode, fxRates)),
    [filteredProducts, displayCurrency, taxMode, fxRates]
  );

  const priceStats = useMemo(
    () => computeFilteredNumericStats(displayPrices),
    [displayPrices]
  );

  const histogramData = useMemo(
    () => buildDisplayHistogram(displayPrices, displayCurrency, 6),
    [displayPrices, displayCurrency]
  );

  const ratingStats = useMemo(() => {
    const rated = filteredProducts.filter((p) => p.rating !== null && p.rating > 0);
    const totalReviews = filteredProducts.reduce((a, p) => a + p.reviewCount, 0);
    const ratedReviews = rated.reduce((a, p) => a + p.reviewCount, 0);
    const weighted =
      ratedReviews > 0
        ? rated.reduce((a, p) => a + (p.rating as number) * p.reviewCount, 0) /
          ratedReviews
        : rated.length > 0
          ? rated.reduce((a, p) => a + (p.rating as number), 0) / rated.length
          : 0;
    const sortedR = rated.map((p) => p.rating as number).sort((a, b) => a - b);
    const medianR =
      sortedR.length > 0 ? sortedR[Math.floor(sortedR.length / 2)] : 0;
    return {
      totalReviews,
      weightedRating: Math.round(weighted * 100) / 100,
      medianRating: Math.round(medianR * 10) / 10,
    };
  }, [filteredProducts]);

  const scatterData = useMemo(
    () =>
      filteredProducts
        .filter((p) => p.rating !== null && p.rating > 0 && p.price > 0)
        .map((p) => {
          const displayPrice = getProductDisplayPrice(
            p,
            displayCurrency,
            taxMode,
            fxRates
          );
          const rVal = p.rating as number;
          let opportunityZone: ScatterPoint["opportunityZone"] = "crowded_core";
          if (rVal < 4.2) opportunityZone = "low_rated_risk";
          else if (displayPrice >= priceStats.p75 && rVal >= 4.4)
            opportunityZone = "premium_under_served";
          else if (displayPrice <= priceStats.median && rVal >= 4.4)
            opportunityZone = "value_leader";

          return {
            productId: p.id,
            title: p.title,
            brand: p.brand,
            platform: p.platform,
            regionCode: p.regionCode,
            channelType: p.channelType,
            displayPrice,
            ratingVal: rVal,
            reviewCount: p.reviewCount,
            opportunityZone,
          };
        }),
    [filteredProducts, displayCurrency, taxMode, fxRates, priceStats.p75, priceStats.median]
  );

  const regionalChartData = useMemo(() => {
    const breakdown = analytics.regionalBreakdown ?? [];
    return breakdown.map((item) => {
      const baseEur = taxMode === "net" ? item.medianNetEur : item.medianGrossEur;
      return {
        region: item.regionCode,
        medianPrice: convertFromEur(baseEur, displayCurrency, fxRates),
        listingCount: item.listingCount,
        dtcCount: item.dtcCount,
        marketplaceCount: item.marketplaceCount,
        avgRating: item.avgRating,
      };
    });
  }, [analytics.regionalBreakdown, displayCurrency, taxMode, fxRates]);

  const revMidDisplay = convertFromEur(
    analytics.estimatedMarketRevenue.monthlyMidUsd / usdPerEur,
    displayCurrency,
    fxRates
  );
  const revLowDisplay = convertFromEur(
    analytics.estimatedMarketRevenue.monthlyLowUsd / usdPerEur,
    displayCurrency,
    fxRates
  );
  const revHighDisplay = convertFromEur(
    analytics.estimatedMarketRevenue.monthlyHighUsd / usdPerEur,
    displayCurrency,
    fxRates
  );

  const hhiRegime =
    analytics.hhiConcentration >= 2500
      ? "Concentrated"
      : analytics.hhiConcentration >= 1500
        ? "Moderately Concentrated"
        : "Competitive / Fragmented";

  const arb = analytics.crossRegionArbitrage;
  const channelSpread = analytics.channelSpread;
  const eanSpreads = analytics.eanSkuSpreads ?? [];
  const visibleEanSpreads = showAllEan ? eanSpreads : eanSpreads.slice(0, 3);

  const minScatterRating = useMemo(() => {
    if (scatterData.length === 0) return 3.5;
    const minR = Math.min(...scatterData.map((d) => d.ratingVal));
    return Math.min(3.5, Math.max(1.0, Math.floor(minR * 2) / 2));
  }, [scatterData]);

  if (filteredProducts.length === 0) {
    const isEmptyRun = analytics.sampleCount === 0;
    return (
      <Card className="py-10 text-center shadow-none">
        <CardContent>
          <p className="text-sm font-medium text-foreground">
            {isEmptyRun
              ? "No product listings were captured in this run"
              : "No listings match the current Region or Channel filters"}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {isEmptyRun
              ? "Check Voice of Customer or Marketing & Sales tabs for qualitative signals, or re-run the pipeline."
              : `Adjust your filter selection above or reset filters to view all ${analytics.sampleCount} sampled listings.`}
          </p>
          {!isEmptyRun && onResetFilters ? (
            <Button
              type="button"
              size="sm"
              onClick={onResetFilters}
              className="mt-4 h-9 px-3.5 text-xs"
            >
              Reset filters
            </Button>
          ) : null}
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Card className="shadow-none">
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Sampled Listings
            </CardTitle>
            <CardAction>
              <DataIntegrityBadge
                dataType={analytics.statsProvenance.dataType}
                confidence={analytics.statsProvenance.confidence}
                onClick={() =>
                  onInspectProvenance({
                    title: "Sampled Listings & Descriptive Statistics",
                    subtitle: `n = ${filteredProducts.length} active (${analytics.sampleCount} total)`,
                    provenance: analytics.statsProvenance,
                  })
                }
              />
            </CardAction>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {filteredProducts.length}
            </div>
            <p className="mt-1 text-xs text-muted-foreground tabular-nums">
              {ratingStats.totalReviews.toLocaleString()} total reviews
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Median ({taxMode === "net" ? "Net Ex-VAT" : "Gross"})
            </CardTitle>
            <CardAction>
              <DataIntegrityBadge
                dataType={analytics.statsProvenance.dataType}
                confidence={analytics.statsProvenance.confidence}
                onClick={() =>
                  onInspectProvenance({
                    title: `Price Distribution (${displayCurrency} · ${taxMode === "net" ? "Net Ex-VAT" : "Gross"})`,
                    subtitle: `Min ${fmt(priceStats.min)} · Max ${fmt(priceStats.max)}`,
                    provenance: analytics.statsProvenance,
                  })
                }
              />
            </CardAction>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {displayPrices.length > 0 ? fmt(priceStats.median) : "—"}
            </div>
            <p className="mt-1 flex items-center gap-1 text-xs text-muted-foreground tabular-nums">
              <span>
                IQR {fmt(priceStats.p25)} – {fmt(priceStats.p75)}
              </span>
              <Tooltip>
                <TooltipTrigger
                  aria-label="What is IQR?"
                  className="inline-flex text-muted-foreground/80 hover:text-foreground"
                >
                  <Info className="h-3 w-3" aria-hidden="true" />
                </TooltipTrigger>
                <TooltipContent className="text-xs">
                  Interquartile range (25th to 75th percentile of active priced listings)
                </TooltipContent>
              </Tooltip>
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader className="pb-1.5">
            <CardTitle className="text-xs font-medium text-muted-foreground">
              Weighted Rating
            </CardTitle>
            <CardAction>
              <DataIntegrityBadge
                dataType={analytics.statsProvenance.dataType}
                confidence={analytics.statsProvenance.confidence}
                onClick={() =>
                  onInspectProvenance({
                    title: "Review-Weighted Rating & Velocity",
                    subtitle: `${analytics.ratedCount} rated listings`,
                    provenance: analytics.statsProvenance,
                  })
                }
              />
            </CardAction>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {ratingStats.weightedRating > 0
                ? `${ratingStats.weightedRating.toFixed(2)} / 5.0`
                : "—"}
            </div>
            <p className="mt-1 text-xs text-muted-foreground tabular-nums">
              Median {ratingStats.medianRating.toFixed(1)} ·{" "}
              {analytics.avgReviewVelocityMonthly} rev/mo avg
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader className="pb-1.5">
            <CardTitle className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <span>Market Saturation</span>
              {hasActiveFilters ? <GlobalRunBadge /> : null}
            </CardTitle>
            <CardAction>
              <DataIntegrityBadge
                dataType={analytics.saturationProvenance.dataType}
                confidence={analytics.saturationProvenance.confidence}
                onClick={() =>
                  onInspectProvenance({
                    title: "Market Saturation Composite Score",
                    subtitle: SATURATION_LABEL[analytics.saturationLabel] ?? analytics.saturationLabel,
                    provenance: analytics.saturationProvenance,
                  })
                }
              />
            </CardAction>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {analytics.saturationScore} / 100
            </div>
            <p className="mt-1 text-xs text-muted-foreground tabular-nums">
              {SATURATION_LABEL[analytics.saturationLabel]} · Top-3{" "}
              {analytics.top3BrandSharePercent}%
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-none sm:col-span-2 lg:col-span-1">
          <CardHeader className="pb-1.5">
            <CardTitle className="flex flex-wrap items-center gap-1.5 text-xs font-medium text-muted-foreground">
              <span>Est. Monthly Cohort Rev</span>
              {hasActiveFilters ? <GlobalRunBadge /> : null}
            </CardTitle>
            <CardAction>
              <DataIntegrityBadge
                dataType={analytics.estimatedMarketRevenue.provenance.dataType}
                confidence={analytics.estimatedMarketRevenue.provenance.confidence}
                onClick={() =>
                  onInspectProvenance({
                    title: "Estimated Monthly Revenue Band (Sampled Cohort)",
                    subtitle: "Modeled from monthly review velocity bounds",
                    provenance: analytics.estimatedMarketRevenue.provenance,
                  })
                }
              />
            </CardAction>
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {fmt(revMidDisplay, true)}
              <span className="ml-1 text-sm font-normal text-muted-foreground">/mo</span>
            </div>
            <p className="mt-1 text-xs text-muted-foreground tabular-nums">
              {fmt(revLowDisplay, true)} – {fmt(revHighDisplay, true)} / mo
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Regional Comparison & Cross-Region Arbitrage Row */}
      {regionalChartData.length > 0 || arb ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <Card className="shadow-none lg:col-span-6">
            <CardHeader className="pb-2">
              <CardTitle className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
                <span>
                  Regional Median Price Comparison ({displayCurrency} ·{" "}
                  {taxMode === "net" ? "Net Ex-VAT" : "Gross"})
                </span>
                {hasActiveFilters ? <GlobalRunBadge /> : null}
              </CardTitle>
              <CardDescription className="text-xs">
                Apples-to-apples comparison stripping RO (21%), DE (19%), FR (20%), IT (22%) &amp; ES (21%) VAT when Net mode is active
              </CardDescription>
              <CardAction>
                <DataIntegrityBadge
                  dataType={analytics.statsProvenance.dataType}
                  confidence={analytics.statsProvenance.confidence}
                  onClick={() =>
                    onInspectProvenance({
                      title: "Regional VAT-Adjusted Price Comparison",
                      subtitle: `FX source: ${analytics.fxSource ?? "static"} (${analytics.fxDate ?? ""})`,
                      provenance: analytics.statsProvenance,
                    })
                  }
                />
              </CardAction>
            </CardHeader>
            <CardContent>
              <ChartContainer
                config={{ medianPrice: { label: "Median Price", color: "var(--chart-1)" } }}
                className="h-[220px] w-full"
                aria-label={`Regional median price comparison bar chart in ${displayCurrency} (${taxMode})`}
              >
                <BarChart
                  data={regionalChartData}
                  margin={{ top: 10, right: 16, left: 0, bottom: 0 }}
                >
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="region" tickLine={false} axisLine={false} fontSize={11} />
                  <YAxis
                    tickLine={false}
                    axisLine={false}
                    fontSize={11}
                    width={52}
                    tickFormatter={(v) => formatAxisPrice(Number(v), displayCurrency)}
                  />
                  <ChartTooltip
                    cursor={{ fill: "var(--muted)" }}
                    content={
                      <ChartTooltipContent
                        formatter={(value, _name, item) => (
                          <div className="space-y-0.5 font-mono text-xs tabular-nums">
                            <div className="font-semibold text-foreground">
                              {item.payload.region}: {fmt(Number(value))}
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              {item.payload.listingCount} listings ({item.payload.dtcCount} DTC ·{" "}
                              {item.payload.marketplaceCount} MP)
                            </div>
                          </div>
                        )}
                      />
                    }
                  />
                  <Bar dataKey="medianPrice" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ChartContainer>
            </CardContent>
          </Card>

          <Card className="shadow-none lg:col-span-6">
            <CardHeader className="pb-2">
              <CardTitle className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
                <span>Cross-Region White-Space &amp; Arbitrage</span>
                {hasActiveFilters ? <GlobalRunBadge /> : null}
              </CardTitle>
              <CardDescription className="text-xs">
                Regional net price spread, DTC premium, and matched GTIN/EAN SKU dispersion
              </CardDescription>
              {arb ? (
                <CardAction>
                  <DataIntegrityBadge
                    dataType={arb.provenance.dataType}
                    confidence={arb.provenance.confidence}
                    onClick={() =>
                      onInspectProvenance({
                        title: "Cross-Region Arbitrage & Channel Spread",
                        subtitle: arb.headline,
                        provenance: arb.provenance,
                      })
                    }
                  />
                </CardAction>
              ) : null}
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {arb ? (
                <>
                  <div className="flex items-center justify-between gap-3 rounded-md border border-accent-foreground/20 bg-accent/60 px-3.5 py-2.5">
                    <div>
                      <div className="text-[11px] font-medium uppercase tracking-wider text-accent-foreground">
                        Opportunity Signal
                      </div>
                      <div className="mt-0.5 font-semibold text-foreground">
                        {arb.headline}
                      </div>
                    </div>
                    <div className="shrink-0 text-right font-mono tabular-nums">
                      <div className="text-lg font-semibold text-accent-foreground">
                        {arb.opportunityScore}/100
                      </div>
                      <div className="text-[11px] text-muted-foreground">
                        +{fmt(convertFromEur(arb.netSpreadEur, displayCurrency, fxRates))} spread
                      </div>
                    </div>
                  </div>
                  <p className="leading-relaxed text-foreground/80">{arb.summary}</p>
                </>
              ) : null}

              {channelSpread ? (
                <div
                  className={`grid grid-cols-1 gap-2 ${
                    channelSpread.socialCommerceMedianNetEur !== null &&
                    channelSpread.socialCommerceMedianNetEur !== undefined
                      ? "sm:grid-cols-4"
                      : "sm:grid-cols-3"
                  }`}
                >
                  <div className="rounded-md border border-border bg-muted/50 p-2.5">
                    <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                      Marketplace Med
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-foreground tabular-nums">
                      {channelSpread.marketplaceMedianNetEur !== null
                        ? fmt(
                            convertFromEur(
                              channelSpread.marketplaceMedianNetEur,
                              displayCurrency,
                              fxRates
                            )
                          )
                        : "—"}
                    </div>
                  </div>
                  <div className="rounded-md border border-border bg-muted/50 p-2.5">
                    <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                      Indep. DTC Med
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-foreground tabular-nums">
                      {channelSpread.independentDtcMedianNetEur !== null
                        ? fmt(
                            convertFromEur(
                              channelSpread.independentDtcMedianNetEur,
                              displayCurrency,
                              fxRates
                            )
                          )
                        : "—"}
                    </div>
                  </div>
                  {channelSpread.socialCommerceMedianNetEur !== null &&
                  channelSpread.socialCommerceMedianNetEur !== undefined ? (
                    <div className="rounded-md border border-border bg-muted/50 p-2.5">
                      <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                        Social Comm. Med
                      </div>
                      <div className="mt-0.5 font-mono text-sm font-semibold text-foreground tabular-nums">
                        {fmt(
                          convertFromEur(
                            channelSpread.socialCommerceMedianNetEur,
                            displayCurrency,
                            fxRates
                          )
                        )}
                      </div>
                    </div>
                  ) : null}
                  <div className="rounded-md border border-border bg-muted/50 p-2.5">
                    <div className="text-[11px] uppercase tracking-wider text-muted-foreground">
                      DTC Premium
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-foreground tabular-nums">
                      {channelSpread.dtcPremiumPercent !== null
                        ? `${channelSpread.dtcPremiumPercent >= 0 ? "+" : ""}${channelSpread.dtcPremiumPercent.toFixed(1)}%`
                        : "—"}
                    </div>
                  </div>
                </div>
              ) : null}

              {eanSpreads.length > 0 ? (
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                      Matched GTIN/EAN Spreads ({visibleEanSpreads.length} of {eanSpreads.length})
                    </span>
                    {eanSpreads.length > 3 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => setShowAllEan((prev) => !prev)}
                        className="h-6 px-1.5 text-[11px] text-accent-foreground"
                      >
                        {showAllEan ? "Show top 3" : `Show all ${eanSpreads.length}`}
                      </Button>
                    ) : null}
                  </div>
                  <div className="space-y-1">
                    {visibleEanSpreads.map((sku) => (
                      <button
                        key={sku.gtinEan}
                        type="button"
                        onClick={() => onDrillDownToProducts?.(sku.title)}
                        className="flex w-full items-center justify-between gap-2 rounded-md border border-border px-2.5 py-1.5 text-left text-[11px] transition-colors hover:bg-muted/60 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        <div className="min-w-0 flex-1 truncate font-medium text-foreground">
                          {sku.title}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5 font-mono text-muted-foreground tabular-nums">
                          <Badge
                            variant="outline"
                            className="px-1.5 py-0 text-[11px] font-normal"
                          >
                            {sku.regions.join("/")}
                          </Badge>
                          <span>
                            {fmt(convertFromEur(sku.minNetEur, displayCurrency, fxRates))}–
                            {fmt(convertFromEur(sku.maxNetEur, displayCurrency, fxRates))}
                          </span>
                          <span className="font-semibold text-accent-foreground">
                            +{sku.spreadPercent.toFixed(0)}%
                          </span>
                          {onDrillDownToProducts ? (
                            <ArrowUpRight className="h-3 w-3 text-muted-foreground" aria-hidden="true" />
                          ) : null}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* Price Distribution & Scatter Row */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card className="shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-foreground">
              Price Distribution ({displayCurrency} ·{" "}
              {taxMode === "net" ? "Net Ex-VAT" : "Gross"})
            </CardTitle>
            <CardDescription className="text-xs tabular-nums">
              {displayPrices.length > 0
                ? `Mean ${fmt(priceStats.mean)} · Median ${fmt(priceStats.median)} · Range ${fmt(priceStats.min)}–${fmt(priceStats.max)}`
                : "No priced listings in the active filter"}
            </CardDescription>
            <CardAction>
              <DataIntegrityBadge
                dataType={analytics.statsProvenance.dataType}
                confidence={analytics.statsProvenance.confidence}
                onClick={() =>
                  onInspectProvenance({
                    title: "Price Histogram Bins",
                    subtitle: `${filteredProducts.length} active listings`,
                    provenance: analytics.statsProvenance,
                  })
                }
              />
            </CardAction>
          </CardHeader>
          <CardContent>
            {histogramData.length > 0 ? (
              <ChartContainer
                config={{ count: { label: "Listings", color: "var(--chart-1)" } }}
                className="h-[250px] w-full"
                aria-label={`Price distribution histogram in ${displayCurrency} (${taxMode})`}
              >
                <BarChart
                  data={histogramData}
                  margin={{ top: 10, right: 12, left: -12, bottom: 0 }}
                >
                  <CartesianGrid vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                  <YAxis
                    allowDecimals={false}
                    tickLine={false}
                    axisLine={false}
                    fontSize={11}
                  />
                  <ChartTooltip
                    cursor={{ fill: "var(--muted)" }}
                    content={
                      <ChartTooltipContent
                        formatter={(value, _name, item) => (
                          <div className="flex items-center justify-between gap-4 font-mono text-xs tabular-nums">
                            <span>{item.payload.label}</span>
                            <span className="font-semibold">
                              {value} ({item.payload.sharePercent}%)
                            </span>
                          </div>
                        )}
                      />
                    }
                  />
                  <Bar dataKey="count" fill="var(--chart-1)" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ChartContainer>
            ) : (
              <div className="flex h-[250px] flex-col items-center justify-center rounded-md border border-dashed border-border bg-muted/30 px-4 text-center">
                <p className="text-xs font-medium text-foreground">
                  No priced listings available for this filter
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Try clearing Region or Channel filters to inspect the full price distribution.
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-foreground">
              Price vs. Rating Opportunity Map
            </CardTitle>
            <CardDescription className="text-xs">
              Bubble size scaled by review count · dashed lines mark median &amp; 4.4★ · click a point to inspect
            </CardDescription>
            <CardAction>
              <DataIntegrityBadge
                dataType={analytics.statsProvenance.dataType}
                confidence={analytics.statsProvenance.confidence}
                onClick={() =>
                  onInspectProvenance({
                    title: "Price vs. Rating Opportunity Scatter",
                    subtitle: "Verified price, rating, and review counts per listing",
                    provenance: analytics.statsProvenance,
                  })
                }
              />
            </CardAction>
          </CardHeader>
          <CardContent>
            {scatterData.length > 0 ? (
              <>
                <ChartContainer
                  config={{ displayPrice: { label: `Price (${displayCurrency})`, color: "var(--chart-1)" } }}
                  className="h-[250px] w-full"
                  aria-label={`Price in ${displayCurrency} versus customer rating scatter plot`}
                >
                  <ScatterChart margin={{ top: 10, right: 16, left: -8, bottom: 0 }}>
                    <CartesianGrid stroke="var(--border)" strokeDasharray="3 3" />
                    <XAxis
                      type="number"
                      dataKey="displayPrice"
                      name="Price"
                      tickLine={false}
                      axisLine={false}
                      fontSize={11}
                      domain={["auto", "auto"]}
                      tickFormatter={(v) => formatAxisPrice(Number(v), displayCurrency)}
                    />
                    <YAxis
                      type="number"
                      dataKey="ratingVal"
                      name="Rating"
                      domain={[minScatterRating, 5.0]}
                      tickLine={false}
                      axisLine={false}
                      fontSize={11}
                      tickFormatter={(v) => `${Number(v).toFixed(1)}★`}
                    />
                    <ZAxis type="number" dataKey="reviewCount" range={[45, 320]} name="Reviews" />
                    <ReferenceLine
                      x={priceStats.median}
                      stroke="var(--muted-foreground)"
                      strokeDasharray="4 4"
                    />
                    <ReferenceLine y={4.4} stroke="var(--muted-foreground)" strokeDasharray="4 4" />
                    <ChartTooltip
                      cursor={{ strokeDasharray: "3 3" }}
                      content={
                        <ChartTooltipContent
                          hideLabel
                          formatter={(_value, _name, item) => {
                            const pt = item.payload as (typeof scatterData)[number];
                            return (
                              <div className="max-w-[240px] space-y-1 text-xs">
                                <div className="line-clamp-2 font-medium text-foreground">
                                  {pt.title}
                                </div>
                                <div className="text-[11px] text-muted-foreground">
                                  {pt.regionCode} · {pt.brand} · {pt.platform}
                                </div>
                                <div className="grid grid-cols-3 gap-2 border-t border-border pt-1 font-mono text-[11px] tabular-nums">
                                  <span>{fmt(pt.displayPrice)}</span>
                                  <span>{pt.ratingVal.toFixed(1)}★</span>
                                  <span>{pt.reviewCount.toLocaleString()} rev</span>
                                </div>
                              </div>
                            );
                          }}
                        />
                      }
                    />
                    <Scatter
                      data={scatterData}
                      className={onDrillDownToProducts ? "cursor-pointer" : undefined}
                      onClick={(point) => {
                        const title = (point as { title?: string } | undefined)?.title;
                        if (title) onDrillDownToProducts?.(title);
                      }}
                    >
                      {scatterData.map((entry) => {
                        const meta = ZONE_META[entry.opportunityZone];
                        return (
                          <Cell
                            key={entry.productId}
                            fill={meta.color}
                            stroke={meta.stroke}
                            strokeWidth={meta.stroke ? 1 : 0}
                            fillOpacity={0.85}
                          />
                        );
                      })}
                    </Scatter>
                  </ScatterChart>
                </ChartContainer>
                <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-muted-foreground">
                  {Object.entries(ZONE_META).map(([key, meta]) => (
                    <span key={key} className="inline-flex items-center gap-1.5">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{
                          backgroundColor: meta.color,
                          border: meta.stroke ? `1px solid ${meta.stroke}` : undefined,
                        }}
                      />
                      <span>{meta.label}</span>
                    </span>
                  ))}
                </div>
              </>
            ) : (
              <div className="flex h-[250px] flex-col items-center justify-center rounded-md border border-dashed border-border bg-muted/30 px-4 text-center">
                <p className="text-xs font-medium text-foreground">
                  No rated listings in this filter
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  Independent DTC storefronts often omit public star ratings. Include marketplaces to view the opportunity map.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Saturation & Concentration Breakdown */}
      <Card className="shadow-none">
        <CardHeader className="pb-3">
          <CardTitle className="flex flex-wrap items-center gap-2 text-sm font-semibold text-foreground">
            <span>Market Saturation &amp; Concentration Breakdown</span>
            {hasActiveFilters ? <GlobalRunBadge /> : null}
          </CardTitle>
          <CardDescription className="text-xs">
            Review moat depth, brand concentration (HHI), and review velocity barrier
          </CardDescription>
          <CardAction>
            <DataIntegrityBadge
              dataType={analytics.saturationProvenance.dataType}
              confidence={analytics.saturationProvenance.confidence}
              onClick={() =>
                onInspectProvenance({
                  title: "Saturation & Brand Concentration Methodology",
                  subtitle: `HHI ${analytics.hhiConcentration} (${hhiRegime})`,
                  provenance: analytics.saturationProvenance,
                })
              }
            />
          </CardAction>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <div className="rounded-md border border-border bg-muted/50 p-3">
              <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Saturation Index
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-lg font-semibold tabular-nums">
                  {analytics.saturationScore} / 100
                </span>
                <span className="text-xs font-medium text-muted-foreground">
                  {SATURATION_LABEL[analytics.saturationLabel]}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="Market saturation index"
                aria-valuenow={analytics.saturationScore}
                aria-valuemin={0}
                aria-valuemax={100}
                className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-border"
              >
                <div
                  className="h-full bg-chart-1 transition-[width] duration-300"
                  style={{ width: `${analytics.saturationScore}%` }}
                />
              </div>
            </div>

            <div className="rounded-md border border-border bg-muted/50 p-3">
              <div className="flex items-center gap-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                <span>Brand HHI Index</span>
                <Tooltip>
                  <TooltipTrigger
                    aria-label="What is Brand HHI Index?"
                    className="inline-flex text-muted-foreground/80 hover:text-foreground"
                  >
                    <Info className="h-3 w-3" aria-hidden="true" />
                  </TooltipTrigger>
                  <TooltipContent className="text-xs">
                    Herfindahl-Hirschman Index: &lt;1,500 competitive, 1,500–2,499 moderate, 2,500+ concentrated
                  </TooltipContent>
                </Tooltip>
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums">
                {analytics.hhiConcentration.toLocaleString()}
              </div>
              <div className="mt-1 text-xs text-muted-foreground">{hhiRegime}</div>
            </div>

            <div className="rounded-md border border-border bg-muted/50 p-3">
              <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Top-3 Brand Share
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums">
                {analytics.top3BrandSharePercent}%
              </div>
              <div className="mt-1 text-xs text-muted-foreground">
                Weighted by listing review share
              </div>
            </div>

            <div className="rounded-md border border-border bg-muted/50 p-3">
              <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Median Review Moat
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums">
                {Math.round(analytics.medianReviewCount).toLocaleString()} reviews
              </div>
              <div className="mt-1 text-xs text-muted-foreground tabular-nums">
                {analytics.ratedCount} rated · {analytics.avgReviewVelocityMonthly} rev/mo avg
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
