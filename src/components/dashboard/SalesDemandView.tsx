"use client";

import { useMemo, useState } from "react";
import {
  ExternalLink,
  History,
  Radio,
  ShieldCheck,
  ShoppingBag,
  Star,
  TrendingUp,
} from "lucide-react";
import { DataIntegrityBadge } from "@/components/DataIntegrityBadge";
import type { ProvenanceTarget } from "@/components/ProvenanceSheet";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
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
  computeSalesVelocitySummary,
  computeVerifiedPositioningPoints,
  computeVerifiedPricingTiers,
} from "@/lib/marketing-metrics";
import type {
  AdIntel,
  GtmStrategy,
  HistoricalVelocitySummary,
  MarketAnalytics,
  ProductItem,
  ProductType,
  Provenance,
  SearchIntel,
} from "@/lib/schema";

interface SalesDemandViewProps {
  gtm: GtmStrategy;
  products: ProductItem[];
  analytics: MarketAnalytics;
  productType: ProductType;
  searchIntel?: SearchIntel;
  adIntel?: AdIntel;
  historicalVelocity?: HistoricalVelocitySummary;
  onInspectProvenance: (target: ProvenanceTarget) => void;
}

export function SalesDemandView({
  gtm,
  products,
  analytics,
  productType,
  searchIntel,
  adIntel,
  historicalVelocity,
  onInspectProvenance,
}: SalesDemandViewProps) {
  const [tierMode, setTierMode] = useState<"verified" | "synthesized">("verified");

  const verifiedSales = useMemo(
    () =>
      analytics.salesVelocitySummary ??
      computeSalesVelocitySummary(products, productType),
    [analytics.salesVelocitySummary, products, productType]
  );

  const verifiedTiersBundle = useMemo(() => {
    if (
      analytics.verifiedPricingTiers &&
      analytics.verifiedPricingTiers.length > 0 &&
      analytics.verifiedPricingTiersProvenance
    ) {
      return {
        tiers: analytics.verifiedPricingTiers,
        provenance: analytics.verifiedPricingTiersProvenance,
      };
    }
    return products.length > 0 ? computeVerifiedPricingTiers(products) : null;
  }, [analytics.verifiedPricingTiers, analytics.verifiedPricingTiersProvenance, products]);

  const verifiedPositioningBundle = useMemo(() => {
    if (
      analytics.verifiedPositioningPoints &&
      analytics.verifiedPositioningPoints.length > 0 &&
      analytics.verifiedPositioningProvenance
    ) {
      return {
        points: analytics.verifiedPositioningPoints,
        provenance: analytics.verifiedPositioningProvenance,
      };
    }
    return products.length > 0 ? computeVerifiedPositioningPoints(products) : null;
  }, [
    analytics.verifiedPositioningPoints,
    analytics.verifiedPositioningProvenance,
    products,
  ]);

  const ratedProductCount = useMemo(
    () => products.filter((p) => p.rating !== null && p.rating > 0).length,
    [products]
  );

  const verifiedModuleCount = useMemo(() => {
    let count = 0;
    if (verifiedSales.provenance.dataType === "verified") count++;
    if (verifiedPositioningBundle?.provenance.dataType === "verified") count++;
    if (verifiedTiersBundle?.provenance.dataType === "verified") count++;
    if (searchIntel?.provenance.dataType === "verified") count++;
    if (adIntel?.provenance.dataType === "verified") count++;
    if (gtm.adHooks.some((h) => h.provenance.dataType === "verified")) count++;
    if (gtm.seoClusters.some((s) => s.provenance.dataType === "verified")) count++;
    return count;
  }, [
    verifiedSales,
    verifiedPositioningBundle,
    verifiedTiersBundle,
    searchIntel,
    adIntel,
    gtm.adHooks,
    gtm.seoClusters,
  ]);

  const effectiveTierMode =
    tierMode === "verified" && verifiedTiersBundle && verifiedTiersBundle.tiers.length > 0
      ? "verified"
      : "synthesized";

  const activeTiers =
    effectiveTierMode === "verified" && verifiedTiersBundle
      ? verifiedTiersBundle.tiers
      : gtm.pricingTiers;

  const activeTiersProvenance: Provenance =
    effectiveTierMode === "verified" && verifiedTiersBundle
      ? verifiedTiersBundle.provenance
      : gtm.pricingTiersProvenance ?? {
          dataType: "estimated",
          confidence: "medium",
          methodology:
            "Synthesized pricing bands and feature gaps grouped across scraped marketplaces and DTC storefronts.",
          sourceUrls: [],
          quotes: [],
        };

  return (
    <div className="space-y-6">
      {/* Data Integrity & Signal Coverage KPI Grid */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Card className="shadow-none">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5">
            <CardTitle className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Verified Modules
            </CardTitle>
            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
          </CardHeader>
          <CardContent className="space-y-1.5">
            <div className="flex items-baseline gap-1">
              <span className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                {verifiedModuleCount}
              </span>
              <span className="font-mono text-xs text-muted-foreground">/ 7</span>
            </div>
            <Progress value={(verifiedModuleCount / 7) * 100} className="h-1.5" />
            <p className="text-[11px] text-muted-foreground">
              {verifiedModuleCount >= 4
                ? "Majority evidence-backed"
                : "Run collectors to verify"}
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5">
            <CardTitle className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Direct Sales Signals
            </CardTitle>
            <ShoppingBag className="h-3.5 w-3.5 text-chart-1" aria-hidden="true" />
          </CardHeader>
          <CardContent className="space-y-1.5">
            <div className="flex items-baseline gap-1">
              <span className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                {verifiedSales.observedSalesCount}
              </span>
              <span className="font-mono text-xs text-muted-foreground">
                / {products.length}
              </span>
            </div>
            <Progress
              value={
                products.length > 0
                  ? (verifiedSales.observedSalesCount / products.length) * 100
                  : 0
              }
              className="h-1.5"
            />
            <p className="text-[11px] text-muted-foreground">
              {verifiedSales.observedSalesCount > 0
                ? "Bought / sold / cart badges"
                : "Re-scrape run for badges"}
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5">
            <CardTitle className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Monthly Bought Floor
            </CardTitle>
            <TrendingUp className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          </CardHeader>
          <CardContent className="space-y-1.5">
            <div className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
              {verifiedSales.totalMonthlyBoughtFloor > 0
                ? `${verifiedSales.totalMonthlyBoughtFloor.toLocaleString()}+`
                : "—"}
            </div>
            <p className="text-[11px] text-muted-foreground">
              {verifiedSales.totalMonthlyBoughtFloor > 0
                ? "Verified units/mo floor"
                : "No Amazon bought badges yet"}
            </p>
          </CardContent>
        </Card>

        <Card className="shadow-none">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5">
            <CardTitle className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              Rated Listings
            </CardTitle>
            <Star className="h-3.5 w-3.5 text-amber-500" aria-hidden="true" />
          </CardHeader>
          <CardContent className="space-y-1.5">
            <div className="flex items-baseline gap-1">
              <span className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                {ratedProductCount}
              </span>
              <span className="font-mono text-xs text-muted-foreground">
                / {products.length}
              </span>
            </div>
            <Progress
              value={products.length > 0 ? (ratedProductCount / products.length) * 100 : 0}
              className="h-1.5"
            />
            <p className="text-[11px] text-muted-foreground">
              {products.length > 0
                ? `${Math.round((ratedProductCount / products.length) * 100)}% review coverage`
                : "No listings"}
            </p>
          </CardContent>
        </Card>

        <Card className="col-span-2 shadow-none sm:col-span-1">
          <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-1.5">
            <CardTitle className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
              DTC Ad Pixels
            </CardTitle>
            <Radio className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
          </CardHeader>
          <CardContent className="space-y-1.5">
            <div className="flex items-baseline gap-1">
              <span className="text-2xl font-semibold tracking-tight tabular-nums text-foreground">
                {verifiedSales.pixelDetectedDtcCount}
              </span>
              <span className="font-mono text-xs text-muted-foreground">
                / {verifiedSales.dtcCount} DTC
              </span>
            </div>
            {Object.keys(verifiedSales.pixelCounts).length > 0 ? (
              <div className="flex flex-wrap gap-1 pt-0.5">
                {Object.entries(verifiedSales.pixelCounts)
                  .sort((a, b) => b[1] - a[1])
                  .slice(0, 3)
                  .map(([name, count]) => (
                    <Badge
                      key={name}
                      variant="secondary"
                      className="h-4 px-1.5 py-0 font-mono text-[10px] font-normal"
                    >
                      {name} {count}
                    </Badge>
                  ))}
              </div>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                Re-scrape DTC for runtime tags
              </p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Product Sales & Demand Leaderboard */}
      {verifiedSales.topSellers.length > 0 ? (
        <Card className="shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-foreground">
              Product Sales &amp; Demand Signals
            </CardTitle>
            <CardDescription className="text-xs">
              Top products ranked by observed monthly-bought badges, cumulative sold counts, in-cart demand, and review depth
            </CardDescription>
            <CardAction>
              <DataIntegrityBadge
                dataType={verifiedSales.provenance.dataType}
                confidence={verifiedSales.provenance.confidence}
                onClick={() =>
                  onInspectProvenance({
                    title: "Product Sales & Demand Signals",
                    subtitle: `${verifiedSales.observedSalesCount} listings with direct sales badges/ranks`,
                    provenance: verifiedSales.provenance,
                  })
                }
              />
            </CardAction>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table className="text-xs">
                <TableHeader>
                  <TableRow className="border-y border-border bg-muted/50 hover:bg-muted/50">
                    <TableHead className="h-9 px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                      Product
                    </TableHead>
                    <TableHead className="h-9 px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                      Region / Channel
                    </TableHead>
                    <TableHead className="h-9 px-3 text-right text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                      Price
                    </TableHead>
                    <TableHead className="h-9 px-3 text-right text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                      Rating / Rev
                    </TableHead>
                    <TableHead className="h-9 px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                      Sales Signal
                    </TableHead>
                    <TableHead className="h-9 px-3 text-right text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                      Rev Floor / Mo
                    </TableHead>
                    <TableHead className="h-9 px-3 text-right text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                      Status
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {verifiedSales.topSellers.slice(0, 10).map((item) => {
                    const signalParts: string[] = [];
                    if (item.monthlyBoughtMin) {
                      signalParts.push(`${item.monthlyBoughtMin.toLocaleString()}+/mo bought`);
                    }
                    if (item.soldCountCumulative) {
                      signalParts.push(`${item.soldCountCumulative.toLocaleString()} sold`);
                    }
                    if (item.watcherCount) {
                      signalParts.push(`${item.watcherCount.toLocaleString()} watching`);
                    }
                    if (item.inCartCount) {
                      signalParts.push(`${item.inCartCount.toLocaleString()} in cart`);
                    }
                    if (item.bestsellerRank) {
                      signalParts.push(`Store #${item.bestsellerRank}`);
                    }
                    if (signalParts.length === 0 && item.badges.length > 0) {
                      signalParts.push(item.badges[0]);
                    }
                    return (
                      <TableRow key={item.productId}>
                        <TableCell className="max-w-[260px] whitespace-normal px-3 py-2 align-top">
                          <a
                            href={item.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-start gap-1 font-medium text-foreground hover:underline"
                          >
                            <span className="line-clamp-2">{item.title}</span>
                            <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 text-muted-foreground" aria-hidden="true" />
                          </a>
                          <div className="mt-0.5 text-[11px] text-muted-foreground">
                            {item.brand}
                          </div>
                        </TableCell>
                        <TableCell className="px-3 py-2 align-top">
                          <div className="flex flex-wrap items-center gap-1">
                            <Badge variant="outline" className="font-mono text-[10px] font-medium">
                              {item.regionCode}
                            </Badge>
                            <span className="text-[11px] capitalize text-muted-foreground">
                              {item.platform.replace(/_/g, " ")}
                            </span>
                          </div>
                        </TableCell>
                        <TableCell className="px-3 py-2 text-right align-top font-mono tabular-nums text-foreground">
                          ${item.price.toFixed(2)}
                        </TableCell>
                        <TableCell className="px-3 py-2 text-right align-top font-mono tabular-nums text-foreground/85">
                          {item.rating !== null ? `${item.rating.toFixed(1)}★` : "—"}{" "}
                          <span className="text-muted-foreground">
                            ({item.reviewCount.toLocaleString()})
                          </span>
                        </TableCell>
                        <TableCell className="px-3 py-2 align-top">
                          {signalParts.length > 0 ? (
                            <div className="flex flex-wrap gap-1">
                              {signalParts.map((sp) => (
                                <Badge
                                  key={sp}
                                  variant="secondary"
                                  className="px-1.5 py-0 font-mono text-[10px] font-medium text-foreground"
                                >
                                  {sp}
                                </Badge>
                              ))}
                            </div>
                          ) : (
                            <span className="text-[11px] text-muted-foreground">
                              Review depth fallback
                            </span>
                          )}
                        </TableCell>
                        <TableCell className="px-3 py-2 text-right align-top font-mono tabular-nums text-foreground">
                          {item.estimatedMonthlyRevFloorUsd > 0
                            ? `$${item.estimatedMonthlyRevFloorUsd.toLocaleString()}`
                            : "—"}
                        </TableCell>
                        <TableCell className="px-3 py-2 text-right align-top">
                          <DataIntegrityBadge
                            dataType={item.isObservedSales ? "verified" : "estimated"}
                            confidence={item.isObservedSales ? "high" : "low"}
                          />
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Bottom Row: Pricing Tiers + Historical Snapshot Velocity */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-12">
        <Card className="shadow-none lg:col-span-6">
          <CardHeader className="pb-2">
            <CardTitle className="text-sm font-semibold text-foreground">
              Pricing Tier Analysis
            </CardTitle>
            <CardDescription className="text-xs">
              {effectiveTierMode === "verified"
                ? "Quartile-anchored bands computed directly from scraped listings"
                : "Synthesized pricing bands and feature gaps"}
            </CardDescription>
            <CardAction className="flex flex-wrap items-center gap-2">
              {verifiedTiersBundle && verifiedTiersBundle.tiers.length > 0 ? (
                <ToggleGroup
                  multiple={false}
                  aria-label="Pricing tier data mode"
                  value={[effectiveTierMode]}
                  onValueChange={(next) => {
                    const picked = next[0];
                    if (picked === "verified" || picked === "synthesized") {
                      setTierMode(picked);
                    }
                  }}
                >
                  <ToggleGroupItem value="verified" size="xs" className="px-2 text-[11px]">
                    Quartiles
                  </ToggleGroupItem>
                  <ToggleGroupItem value="synthesized" size="xs" className="px-2 text-[11px]">
                    Strategic
                  </ToggleGroupItem>
                </ToggleGroup>
              ) : null}
              <DataIntegrityBadge
                dataType={activeTiersProvenance.dataType}
                confidence={activeTiersProvenance.confidence}
                onClick={() =>
                  onInspectProvenance({
                    title:
                      effectiveTierMode === "verified"
                        ? "Verified Quartile Pricing Tiers"
                        : "Synthesized Pricing Tier Analysis",
                    subtitle: `${activeTiers.length} price tiers`,
                    provenance: activeTiersProvenance,
                  })
                }
              />
            </CardAction>
          </CardHeader>
          <CardContent className="space-y-3">
            {activeTiers.length === 0 ? (
              <div className="flex h-[200px] items-center justify-center rounded-md border border-dashed border-border bg-muted/30 px-4 text-center text-xs text-muted-foreground">
                No pricing tier breakdown available for this run.
              </div>
            ) : (
              activeTiers.map((tier, tIdx) => (
                <div
                  key={`${tier.tierName}-${tIdx}`}
                  className="space-y-2 rounded-md border border-border bg-muted/40 p-3"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <div className="text-xs font-semibold text-foreground">
                        {tier.tierName}
                      </div>
                      <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
                        {tier.priceRangeLabel}
                      </div>
                    </div>
                    <Badge
                      variant="outline"
                      className="bg-card font-mono text-xs font-medium text-foreground tabular-nums"
                    >
                      {tier.sharePercent.toFixed(1)}%
                    </Badge>
                  </div>
                  <ul className="space-y-0.5 text-[11px] text-muted-foreground">
                    {tier.typicalFeatures.map((feat, fIdx) => (
                      <li key={`${feat}-${fIdx}`}>• {feat}</li>
                    ))}
                  </ul>
                  <div className="border-t border-border pt-1.5 text-[11px] text-foreground/90">
                    <span className="font-medium text-accent-foreground">Gap: </span>
                    {tier.gapOpportunity}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        {/* Historical Snapshot Velocity */}
        <Card className="self-start shadow-none lg:col-span-6">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <History className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <span>Historical Snapshot Velocity</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Longitudinal SQLite tracking (<span className="font-mono">product_snapshots</span>) measuring real Δ price, reviews/mo, and bought-floor changes across re-runs
            </CardDescription>
            <CardAction>
              <DataIntegrityBadge
                dataType={
                  historicalVelocity && historicalVelocity.multiSnapshotUrls > 0
                    ? "verified"
                    : "estimated"
                }
                confidence={
                  historicalVelocity && historicalVelocity.multiSnapshotUrls >= 5
                    ? "high"
                    : historicalVelocity && historicalVelocity.multiSnapshotUrls > 0
                      ? "medium"
                      : "low"
                }
              />
            </CardAction>
          </CardHeader>
          <CardContent>
            {historicalVelocity && historicalVelocity.deltas.length > 0 ? (
              <div className="overflow-x-auto">
                <Table className="text-xs">
                  <TableHeader>
                    <TableRow className="border-y border-border bg-muted/50 hover:bg-muted/50">
                      <TableHead className="h-9 px-3 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                        Product
                      </TableHead>
                      <TableHead className="h-9 px-3 text-right text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                        Price Δ
                      </TableHead>
                      <TableHead className="h-9 px-3 text-right text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                        Rev/Mo
                      </TableHead>
                      <TableHead className="h-9 px-3 text-right text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                        Snaps
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {historicalVelocity.deltas.slice(0, 8).map((d) => (
                      <TableRow key={d.canonicalUrl}>
                        <TableCell className="max-w-[200px] whitespace-normal px-3 py-2">
                          <div className="line-clamp-1 font-medium text-foreground">{d.title}</div>
                          <div className="text-[11px] text-muted-foreground">
                            {d.brand} · {d.regionCode} · {d.daysBetween}d
                          </div>
                        </TableCell>
                        <TableCell className="px-3 py-2 text-right font-mono tabular-nums">
                          {d.priceDeltaPct !== null
                            ? `${d.priceDeltaPct >= 0 ? "+" : ""}${d.priceDeltaPct}%`
                            : "—"}
                        </TableCell>
                        <TableCell className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-foreground">
                          {d.measuredReviewVelocityMonthly !== null
                            ? `${d.measuredReviewVelocityMonthly}/mo`
                            : "—"}
                        </TableCell>
                        <TableCell className="px-3 py-2 text-right font-mono tabular-nums">
                          {d.snapshotCount}x
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : (
              <div className="flex flex-col items-start justify-center gap-2 rounded-md border border-dashed border-border bg-muted/30 p-4 text-xs">
                <div className="flex w-full items-center justify-between gap-2">
                  <span className="font-semibold text-foreground">
                    {historicalVelocity?.totalTrackedUrls ?? 0} SKU(s) baselined
                  </span>
                  <Badge variant="outline" className="font-mono text-[10px]">
                    Baseline Saved
                  </Badge>
                </div>
                <p className="text-[11px] leading-relaxed text-muted-foreground">
                  Every run automatically saves prices, ratings, review counts, bought floors, and BSR. Re-run <span className="font-mono">/marketquarry</span> on the same product in 7–30 days to unlock verified longitudinal velocity and price-drop alerts.
                </p>
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
