"use client";

import { useMemo } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ReferenceLine,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
  ZAxis,
} from "recharts";
import { DataIntegrityBadge } from "@/components/DataIntegrityBadge";
import type { ProvenanceTarget } from "@/components/ProvenanceSheet";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer, ChartTooltip, ChartTooltipContent } from "@/components/ui/chart";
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
  onInspectProvenance: (target: ProvenanceTarget) => void;
}

const ZONE_META: Record<
  ScatterPoint["opportunityZone"],
  { label: string; color: string }
> = {
  premium_under_served: { label: "Premium High-Rated", color: "#2563eb" },
  value_leader: { label: "Value Leader", color: "#18181b" },
  crowded_core: { label: "Core Market", color: "#71717a" },
  low_rated_risk: { label: "Sub-4.2 Risk", color: "#d4d4d8" },
};

const SATURATION_LABEL: Record<string, string> = {
  low: "Low Barrier",
  moderate: "Moderate Competition",
  high: "High Saturation",
  very_high: "Very High Saturation",
};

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
  const rawStep = (max - min) / binCount;
  const step = Math.max(1, Math.ceil(rawStep / 5) * 5);
  const start = Math.floor(min / 5) * 5;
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
          ? `${bMin}–${bMax}`
          : `${currency === "EUR" ? "€" : "$"}${bMin}–${bMax}`,
      count,
      sharePercent: Math.round((count / values.length) * 1000) / 10,
    });
  }
  return bins;
}

export function OverviewView({
  run,
  filteredProducts,
  displayCurrency,
  taxMode,
  hasActiveFilters = false,
  onResetFilters,
  onInspectProvenance,
}: OverviewViewProps) {
  const { analytics } = run;
  const fxRates = analytics.fxRatesEur;
  const usdPerEur = fxRates?.USD ?? 1.082;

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

  const minScatterRating = useMemo(() => {
    if (scatterData.length === 0) return 3.5;
    const minR = Math.min(...scatterData.map((d) => d.ratingVal));
    return Math.min(3.5, Math.max(1.0, Math.floor(minR * 2) / 2));
  }, [scatterData]);

  if (filteredProducts.length === 0) {
    return (
      <div className="rounded-lg border border-zinc-200 bg-white p-10 text-center">
        <p className="text-sm font-medium text-zinc-900">
          No listings match the current Region or Channel filters
        </p>
        <p className="mt-1 text-xs text-zinc-500">
          Adjust your filter selection above or reset filters to view all {analytics.sampleCount} sampled listings.
        </p>
        {onResetFilters ? (
          <button
            type="button"
            onClick={onResetFilters}
            className="mt-4 inline-flex h-9 items-center rounded-md bg-zinc-900 px-3.5 text-xs font-medium text-white transition-colors hover:bg-zinc-800"
          >
            Reset filters
          </button>
        ) : null}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        <Card className="border-zinc-200 shadow-none">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5">
            <CardTitle className="text-xs font-medium text-zinc-500">
              Sampled Listings
            </CardTitle>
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
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {filteredProducts.length}
            </div>
            <p className="mt-1 text-xs text-zinc-500 tabular-nums">
              {ratingStats.totalReviews.toLocaleString()} total reviews
            </p>
          </CardContent>
        </Card>

        <Card className="border-zinc-200 shadow-none">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5">
            <CardTitle className="text-xs font-medium text-zinc-500">
              Median ({taxMode === "net" ? "Net Ex-VAT" : "Gross"})
            </CardTitle>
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
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {fmt(priceStats.median)}
            </div>
            <p className="mt-1 text-xs text-zinc-500 tabular-nums" title="Interquartile range (25th to 75th percentile)">
              IQR (P25–P75) {fmt(priceStats.p25)} – {fmt(priceStats.p75)}
            </p>
          </CardContent>
        </Card>

        <Card className="border-zinc-200 shadow-none">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5">
            <CardTitle className="text-xs font-medium text-zinc-500">
              Weighted Rating
            </CardTitle>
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
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {ratingStats.weightedRating.toFixed(2)} / 5.0
            </div>
            <p className="mt-1 text-xs text-zinc-500 tabular-nums">
              Median {ratingStats.medianRating.toFixed(1)} ·{" "}
              {analytics.avgReviewVelocityMonthly} rev/mo avg
            </p>
          </CardContent>
        </Card>

        <Card className="border-zinc-200 shadow-none">
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-1.5">
            <div className="flex items-center gap-1.5">
              <CardTitle className="text-xs font-medium text-zinc-500">
                Market Saturation
              </CardTitle>
              {hasActiveFilters ? (
                <span className="rounded border border-zinc-200 bg-zinc-100 px-1 py-0.2 text-[9px] font-medium text-zinc-600">
                  Global Run
                </span>
              ) : null}
            </div>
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
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {analytics.saturationScore} / 100
            </div>
            <p className="mt-1 text-xs text-zinc-500 tabular-nums">
              {SATURATION_LABEL[analytics.saturationLabel]} · Top-3 {analytics.top3BrandSharePercent}%
            </p>
          </CardContent>
        </Card>

        <Card className="col-span-2 border-zinc-200 shadow-none lg:col-span-1">
          <CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-1.5">
            <div className="flex items-center gap-1.5">
              <CardTitle className="text-xs font-medium text-zinc-500">
                Cohort Monthly Band
              </CardTitle>
              {hasActiveFilters ? (
                <span className="rounded border border-zinc-200 bg-zinc-100 px-1 py-0.2 text-[9px] font-medium text-zinc-600">
                  Global Run
                </span>
              ) : null}
            </div>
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
          </CardHeader>
          <CardContent>
            <div className="text-2xl font-semibold tracking-tight tabular-nums">
              {fmt(revMidDisplay, true)}
            </div>
            <p className="mt-1 text-xs text-zinc-500 tabular-nums">
              {fmt(revLowDisplay, true)} – {fmt(revHighDisplay, true)}
            </p>
          </CardContent>
        </Card>
      </div>

      {/* Regional Comparison & Cross-Region Arbitrage Row */}
      {regionalChartData.length > 0 || arb ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <Card className="border-zinc-200 shadow-none lg:col-span-6">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <div>
                <CardTitle className="text-sm font-semibold text-zinc-950">
                  Regional Median Price Comparison ({displayCurrency} ·{" "}
                  {taxMode === "net" ? "Net Ex-VAT" : "Gross"})
                </CardTitle>
                <p className="text-xs text-zinc-500">
                  Apples-to-apples comparison stripping RO (21%) &amp; EU (19–23%) VAT when Net mode is active
                </p>
              </div>
              <DataIntegrityBadge
                dataType="verified"
                confidence={analytics.statsProvenance.confidence}
                onClick={() =>
                  onInspectProvenance({
                    title: "Regional VAT-Adjusted Price Comparison",
                    subtitle: `FX source: ${analytics.fxSource ?? "static"} (${analytics.fxDate ?? ""})`,
                    provenance: analytics.statsProvenance,
                  })
                }
              />
            </CardHeader>
            <CardContent>
              <ChartContainer
                config={{ medianPrice: { label: "Median Price", color: "#2563eb" } }}
                className="h-[220px] w-full"
                aria-label={`Regional median price comparison bar chart in ${displayCurrency} (${taxMode})`}
              >
                <BarChart
                  data={regionalChartData}
                  margin={{ top: 10, right: 16, left: -8, bottom: 0 }}
                >
                  <CartesianGrid vertical={false} stroke="#e4e4e7" />
                  <XAxis dataKey="region" tickLine={false} axisLine={false} fontSize={11} />
                  <YAxis tickLine={false} axisLine={false} fontSize={11} />
                  <ChartTooltip
                    cursor={{ fill: "#f4f4f5" }}
                    content={
                      <ChartTooltipContent
                        formatter={(value, _name, item) => (
                          <div className="space-y-0.5 font-mono text-xs tabular-nums">
                            <div className="font-semibold">
                              {item.payload.region}: {fmt(Number(value))}
                            </div>
                            <div className="text-[11px] text-zinc-500">
                              {item.payload.listingCount} listings ({item.payload.dtcCount} DTC ·{" "}
                              {item.payload.marketplaceCount} MP)
                            </div>
                          </div>
                        )}
                      />
                    }
                  />
                  <Bar dataKey="medianPrice" fill="#2563eb" radius={[4, 4, 0, 0]} />
                </BarChart>
              </ChartContainer>
            </CardContent>
          </Card>

          <Card className="border-zinc-200 shadow-none lg:col-span-6">
            <CardHeader className="flex flex-row items-center justify-between pb-2">
              <div>
                <CardTitle className="text-sm font-semibold text-zinc-950">
                  Cross-Region White-Space &amp; Arbitrage
                </CardTitle>
                <p className="text-xs text-zinc-500">
                  Regional net price spread, DTC premium, and matched GTIN/EAN SKU dispersion
                </p>
              </div>
              {arb ? (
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
              ) : null}
            </CardHeader>
            <CardContent className="space-y-3 text-xs">
              {arb ? (
                <>
                  <div className="flex items-center justify-between rounded-md border border-blue-200 bg-blue-50/50 px-3.5 py-2.5">
                    <div>
                      <div className="text-[10px] font-medium uppercase tracking-wider text-blue-700">
                        Opportunity Signal
                      </div>
                      <div className="mt-0.5 font-semibold text-zinc-950">
                        {arb.headline}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div className="text-lg font-semibold text-blue-700">
                        {arb.opportunityScore}/100
                      </div>
                      <div className="text-[10px] text-zinc-500">
                        +{fmt(convertFromEur(arb.netSpreadEur, displayCurrency, fxRates))} spread
                      </div>
                    </div>
                  </div>
                  <p className="leading-relaxed text-zinc-700">{arb.summary}</p>
                </>
              ) : null}

              {channelSpread ? (
                <div className="grid grid-cols-3 gap-2">
                  <div className="rounded border border-zinc-200 bg-zinc-50/70 p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                      Marketplace Med
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-zinc-950 tabular-nums">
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
                  <div className="rounded border border-zinc-200 bg-zinc-50/70 p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                      Indep. DTC Med
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-zinc-950 tabular-nums">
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
                  <div className="rounded border border-zinc-200 bg-zinc-50/70 p-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">
                      DTC Premium
                    </div>
                    <div className="mt-0.5 font-mono text-sm font-semibold text-zinc-950 tabular-nums">
                      {channelSpread.dtcPremiumPercent !== null
                        ? `${channelSpread.dtcPremiumPercent >= 0 ? "+" : ""}${channelSpread.dtcPremiumPercent.toFixed(1)}%`
                        : "—"}
                    </div>
                  </div>
                </div>
              ) : null}

              {eanSpreads.length > 0 ? (
                <div className="space-y-1.5">
                  <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                    Matched GTIN/EAN Cross-Region Spreads
                  </div>
                  <div className="space-y-1">
                    {eanSpreads.slice(0, 3).map((sku) => (
                      <div
                        key={sku.gtinEan}
                        className="flex items-center justify-between gap-2 rounded border border-zinc-200 px-2.5 py-1.5 text-[11px]"
                      >
                        <div className="min-w-0 flex-1 truncate font-medium text-zinc-800">
                          {sku.title}
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5 font-mono text-zinc-600 tabular-nums">
                          <Badge
                            variant="outline"
                            className="border-zinc-200 px-1 py-0 text-[10px] font-normal"
                          >
                            {sku.regions.join("/")}
                          </Badge>
                          <span>
                            {fmt(convertFromEur(sku.minNetEur, displayCurrency, fxRates))}–
                            {fmt(convertFromEur(sku.maxNetEur, displayCurrency, fxRates))}
                          </span>
                          <span className="font-semibold text-blue-700">
                            +{sku.spreadPercent.toFixed(0)}%
                          </span>
                        </div>
                      </div>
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
        <Card className="border-zinc-200 shadow-none">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div>
              <CardTitle className="text-sm font-semibold text-zinc-950">
                Price Distribution ({displayCurrency} ·{" "}
                {taxMode === "net" ? "Net Ex-VAT" : "Gross"})
              </CardTitle>
              <p className="text-xs text-zinc-500 tabular-nums">
                Mean {fmt(priceStats.mean)} · Median {fmt(priceStats.median)} · IQR{" "}
                {fmt(priceStats.iqr)}
              </p>
            </div>
            <DataIntegrityBadge
              dataType="verified"
              confidence={analytics.statsProvenance.confidence}
              onClick={() =>
                onInspectProvenance({
                  title: "Price Histogram Bins",
                  subtitle: `${filteredProducts.length} active listings`,
                  provenance: analytics.statsProvenance,
                })
              }
            />
          </CardHeader>
          <CardContent>
            <ChartContainer
              config={{ count: { label: "Listings", color: "#2563eb" } }}
              className="h-[250px] w-full"
              aria-label={`Price distribution histogram in ${displayCurrency} (${taxMode})`}
            >
              <BarChart
                data={histogramData}
                margin={{ top: 10, right: 12, left: -12, bottom: 0 }}
              >
                <CartesianGrid vertical={false} stroke="#e4e4e7" />
                <XAxis dataKey="label" tickLine={false} axisLine={false} fontSize={11} />
                <YAxis
                  allowDecimals={false}
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                />
                <ChartTooltip
                  cursor={{ fill: "#f4f4f5" }}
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
                <Bar dataKey="count" fill="#2563eb" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ChartContainer>
          </CardContent>
        </Card>

        <Card className="border-zinc-200 shadow-none">
          <CardHeader className="flex flex-row items-center justify-between pb-2">
            <div>
              <CardTitle className="text-sm font-semibold text-zinc-950">
                Price vs. Rating Opportunity Map
              </CardTitle>
              <p className="text-xs text-zinc-500">
                Bubble size scaled by review count · dashed lines mark median &amp; 4.4 rating
              </p>
            </div>
            <DataIntegrityBadge
              dataType="verified"
              confidence={analytics.statsProvenance.confidence}
              onClick={() =>
                onInspectProvenance({
                  title: "Price vs. Rating Opportunity Scatter",
                  subtitle: "Verified price, rating, and review counts per listing",
                  provenance: analytics.statsProvenance,
                })
              }
            />
          </CardHeader>
          <CardContent>
            <ChartContainer
              config={{ displayPrice: { label: `Price (${displayCurrency})`, color: "#2563eb" } }}
              className="h-[250px] w-full"
              aria-label={`Price in ${displayCurrency} versus customer rating scatter plot`}
            >
              <ScatterChart margin={{ top: 10, right: 16, left: -12, bottom: 0 }}>
                <CartesianGrid stroke="#e4e4e7" strokeDasharray="3 3" />
                <XAxis
                  type="number"
                  dataKey="displayPrice"
                  name="Price"
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                  domain={["auto", "auto"]}
                />
                <YAxis
                  type="number"
                  dataKey="ratingVal"
                  name="Rating"
                  domain={[minScatterRating, 5.0]}
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                />
                <ZAxis type="number" dataKey="reviewCount" range={[45, 320]} name="Reviews" />
                <ReferenceLine
                  x={priceStats.median}
                  stroke="#a1a1aa"
                  strokeDasharray="4 4"
                />
                <ReferenceLine y={4.4} stroke="#a1a1aa" strokeDasharray="4 4" />
                <Tooltip
                  cursor={{ strokeDasharray: "3 3" }}
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload as (typeof scatterData)[number];
                    return (
                      <div className="max-w-[250px] rounded-md border border-zinc-200 bg-white p-2.5 text-xs shadow-sm">
                        <div className="font-medium text-zinc-950 line-clamp-2">
                          {pt.title}
                        </div>
                        <div className="mt-1 text-[11px] text-zinc-500">
                          {pt.regionCode} · {pt.brand} · {pt.platform}
                        </div>
                        <div className="mt-1.5 grid grid-cols-3 gap-2 border-t border-zinc-100 pt-1.5 font-mono text-[11px] tabular-nums">
                          <span>{fmt(pt.displayPrice)}</span>
                          <span>{pt.ratingVal.toFixed(1)}★</span>
                          <span>{pt.reviewCount.toLocaleString()} rev</span>
                        </div>
                      </div>
                    );
                  }}
                />
                <Scatter data={scatterData}>
                  {scatterData.map((entry) => (
                    <Cell
                      key={entry.productId}
                      fill={ZONE_META[entry.opportunityZone].color}
                      fillOpacity={0.85}
                    />
                  ))}
                </Scatter>
              </ScatterChart>
            </ChartContainer>
            <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-zinc-600">
              {Object.entries(ZONE_META).map(([key, meta]) => (
                <span key={key} className="inline-flex items-center gap-1.5">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: meta.color }}
                  />
                  <span>{meta.label}</span>
                </span>
              ))}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Saturation & Concentration Breakdown */}
      <Card className="border-zinc-200 shadow-none">
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div>
            <CardTitle className="text-sm font-semibold text-zinc-950">
              Market Saturation &amp; Concentration Breakdown
            </CardTitle>
            <p className="text-xs text-zinc-500">
              Review moat depth, brand concentration (HHI), and review velocity barrier
            </p>
          </div>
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
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
            <div className="rounded-md border border-zinc-200 bg-zinc-50/70 p-3">
              <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Saturation Index
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-lg font-semibold tabular-nums">
                  {analytics.saturationScore} / 100
                </span>
                <span className="text-xs font-medium text-zinc-600">
                  {SATURATION_LABEL[analytics.saturationLabel]}
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-zinc-200">
                <div
                  className="h-full bg-blue-600"
                  style={{ width: `${analytics.saturationScore}%` }}
                />
              </div>
            </div>

            <div className="rounded-md border border-zinc-200 bg-zinc-50/70 p-3">
              <div
                className="text-[11px] font-medium uppercase tracking-wider text-zinc-500"
                title="Herfindahl-Hirschman Index: <1,500 competitive, 1,500-2,499 moderate, 2,500+ concentrated"
              >
                Brand HHI Index
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums">
                {analytics.hhiConcentration.toLocaleString()}
              </div>
              <div className="mt-1 text-xs text-zinc-500">{hhiRegime}</div>
            </div>

            <div className="rounded-md border border-zinc-200 bg-zinc-50/70 p-3">
              <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Top-3 Brand Share
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums">
                {analytics.top3BrandSharePercent}%
              </div>
              <div className="mt-1 text-xs text-zinc-500">
                Weighted by listing review share
              </div>
            </div>

            <div className="rounded-md border border-zinc-200 bg-zinc-50/70 p-3">
              <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Median Review Moat
              </div>
              <div className="mt-1 text-lg font-semibold tabular-nums">
                {Math.round(analytics.medianReviewCount).toLocaleString()} reviews
              </div>
              <div className="mt-1 text-xs text-zinc-500 tabular-nums">
                Range {fmt(priceStats.min)} – {fmt(priceStats.max)}
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
