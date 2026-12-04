"use client";

import { useMemo, useState } from "react";
import { RotateCcw } from "lucide-react";
import { DataIntegrityBadge } from "@/components/DataIntegrityBadge";
import type { ProvenanceTarget } from "@/components/ProvenanceSheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
import {
  CLIENT_FALLBACK_EUR_RATES,
  convertFromEur,
  formatCurrencyAmount,
  type DisplayCurrency,
} from "@/lib/display-currency";
import type { BuildBlueprint, ProductType } from "@/lib/schema";

interface BlueprintSandboxViewProps {
  blueprint: BuildBlueprint;
  scrapedMedianPriceUsd: number;
  fxRatesEur?: Record<string, number>;
  productType: ProductType;
  displayCurrency: DisplayCurrency;
  onInspectProvenance: (target: ProvenanceTarget) => void;
}

type RegionPresetId = "RO" | "EU" | "US";
type ChannelPresetId = "OWN_DTC" | "EMAG" | "ETSY" | "AMAZON_FBA";

const REGION_PRESETS: Record<
  RegionPresetId,
  { label: string; vatPercent: number; returnRatePercent: number; note: string }
> = {
  RO: {
    label: "Romania (21% VAT + COD)",
    vatPercent: 21,
    returnRatePercent: 8.5,
    note: "21% RO standard VAT + elevated COD (ramburs) refusal/return buffer (8.5%).",
  },
  EU: {
    label: "EU OSS (20% VAT)",
    vatPercent: 20,
    returnRatePercent: 5.0,
    note: "EU One-Stop-Shop blended 20% VAT with prepaid card/SEPA checkout.",
  },
  US: {
    label: "US Pre-Tax (0% VAT)",
    vatPercent: 0,
    returnRatePercent: 4.0,
    note: "US pre-tax list pricing (state sales tax collected at checkout).",
  },
};

const CHANNEL_PRESETS: Record<
  ChannelPresetId,
  { label: string; feePct: number; flatShippingUsd: number }
> = {
  OWN_DTC: { label: "Own DTC", feePct: 2.9, flatShippingUsd: 7.5 },
  EMAG: { label: "eMAG Marketplace", feePct: 15.0, flatShippingUsd: 5.0 },
  ETSY: { label: "Etsy", feePct: 10.5, flatShippingUsd: 6.0 },
  AMAZON_FBA: { label: "Amazon FBA", feePct: 15.0, flatShippingUsd: 8.5 },
};

const PRIORITY_BADGE: Record<"p0" | "p1" | "p2", string> = {
  p0: "border-blue-200 bg-blue-50 text-blue-700",
  p1: "border-zinc-300 bg-zinc-100 text-zinc-900",
  p2: "border-zinc-200 bg-zinc-50 text-zinc-600",
};

export function BlueprintSandboxView({
  blueprint,
  scrapedMedianPriceUsd,
  fxRatesEur,
  productType,
  displayCurrency,
  onInspectProvenance,
}: BlueprintSandboxViewProps) {
  const defaults = blueprint.unitEconomicsDefaults;
  const rates = fxRatesEur ?? CLIENT_FALLBACK_EUR_RATES;
  const usdPerEur = rates.USD ?? CLIENT_FALLBACK_EUR_RATES.USD;

  const convertUsdToActive = (usdVal: number) =>
    convertFromEur(usdVal / usdPerEur, displayCurrency, rates);

  const convertActiveToUsd = (activeVal: number) => {
    const targetRate = rates[displayCurrency] ?? 1;
    return (activeVal / targetRate) * usdPerEur;
  };

  const toActiveRounded = (usdVal: number, decimals = 2) => {
    const factor = 10 ** decimals;
    return Math.round(convertUsdToActive(usdVal) * factor) / factor;
  };

  const fmt = (usdVal: number, compact = false) =>
    formatCurrencyAmount(convertUsdToActive(usdVal), displayCurrency, compact);

  const [regionPreset, setRegionPreset] = useState<RegionPresetId>("RO");
  const [channelPreset, setChannelPreset] = useState<ChannelPresetId | "CUSTOM">("OWN_DTC");

  const [targetPriceUsd, setTargetPriceUsd] = useState<number>(
    defaults.targetPriceUsd
  );
  const [priceDraft, setPriceDraft] = useState<string | null>(null);
  const [vatRatePct, setVatRatePct] = useState<number>(21);
  const [cogsUsd, setCogsUsd] = useState<number>(defaults.cogsOrInfraPerUnitUsd);
  const [customFulfillmentFeeUsd, setCustomFulfillmentFeeUsd] = useState<number>(
    defaults.shippingOrPaymentFeeUsd
  );
  const [cacUsd, setCacUsd] = useState<number>(defaults.cacUsd);
  const [returnRatePct, setReturnRatePct] = useState<number>(8.5);
  const [fixedOverheadUsd, setFixedOverheadUsd] = useState<number>(
    defaults.fixedMonthlyOverheadUsd
  );

  const effectiveFulfillmentFeeUsd = useMemo(() => {
    if (channelPreset === "CUSTOM") return customFulfillmentFeeUsd;
    const c = CHANNEL_PRESETS[channelPreset];
    return Math.round((targetPriceUsd * (c.feePct / 100) + c.flatShippingUsd) * 100) / 100;
  }, [channelPreset, customFulfillmentFeeUsd, targetPriceUsd]);

  const applyRegionPreset = (id: RegionPresetId) => {
    const p = REGION_PRESETS[id];
    setRegionPreset(id);
    setVatRatePct(p.vatPercent);
    setReturnRatePct(p.returnRatePercent);
  };

  const applyChannelPreset = (id: ChannelPresetId) => {
    setChannelPreset(id);
  };

  const resetDefaults = () => {
    setRegionPreset("RO");
    setChannelPreset("OWN_DTC");
    setTargetPriceUsd(defaults.targetPriceUsd);
    setPriceDraft(null);
    setVatRatePct(REGION_PRESETS.RO.vatPercent);
    setCogsUsd(defaults.cogsOrInfraPerUnitUsd);
    setCustomFulfillmentFeeUsd(defaults.shippingOrPaymentFeeUsd);
    setCacUsd(defaults.cacUsd);
    setReturnRatePct(REGION_PRESETS.RO.returnRatePercent);
    setFixedOverheadUsd(defaults.fixedMonthlyOverheadUsd);
  };

  const metrics = useMemo(() => {
    const exVatPrice = targetPriceUsd / (1 + vatRatePct / 100);
    const netRealizedExVat = exVatPrice * (1 - returnRatePct / 100);
    const variableCost = cogsUsd + effectiveFulfillmentFeeUsd + cacUsd;
    const contributionMargin = netRealizedExVat - variableCost;
    const netMarginPercent =
      exVatPrice > 0 ? (contributionMargin / exVatPrice) * 100 : 0;
    const grossMarginBeforeCac = netRealizedExVat - cogsUsd - effectiveFulfillmentFeeUsd;
    const grossMarginPercent =
      exVatPrice > 0 ? (grossMarginBeforeCac / exVatPrice) * 100 : 0;
    const breakEvenUnits =
      contributionMargin > 0
        ? Math.ceil(fixedOverheadUsd / contributionMargin)
        : null;
    const priceDeltaVsMedian = targetPriceUsd - scrapedMedianPriceUsd;
    const priceDeltaPct =
      scrapedMedianPriceUsd > 0
        ? ((targetPriceUsd - scrapedMedianPriceUsd) / scrapedMedianPriceUsd) * 100
        : 0;

    return {
      exVatPrice,
      netRealizedExVat,
      contributionMargin,
      netMarginPercent,
      grossMarginPercent,
      breakEvenUnits,
      priceDeltaVsMedian,
      priceDeltaPct,
    };
  }, [
    targetPriceUsd,
    vatRatePct,
    cogsUsd,
    effectiveFulfillmentFeeUsd,
    cacUsd,
    returnRatePct,
    fixedOverheadUsd,
    scrapedMedianPriceUsd,
  ]);

  const volumes = [250, 500, 1000, 2500];

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Build vs. Beat Blueprint */}
        <Card className="border-zinc-200 shadow-none lg:col-span-7">
          <CardHeader className="flex flex-row items-start justify-between gap-3 pb-3">
            <div>
              <CardTitle className="text-sm font-semibold text-zinc-950">
                Build vs. Beat Differentiation Blueprint
              </CardTitle>
              <p className="text-xs text-zinc-500">
                Product specification and strategic wedge grounded in scraped pain points
              </p>
            </div>
            <DataIntegrityBadge
              dataType={blueprint.provenance.dataType}
              confidence={blueprint.provenance.confidence}
              onClick={() =>
                onInspectProvenance({
                  title: "Build vs. Beat Blueprint Thesis",
                  subtitle: `Recommended launch price: ${fmt(blueprint.recommendedPriceUsd)}`,
                  provenance: blueprint.provenance,
                })
              }
            />
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div className="rounded-md border border-zinc-200 bg-zinc-50/70 p-3.5">
              <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                Core Thesis
              </div>
              <p className="mt-1 leading-relaxed text-zinc-900">
                {blueprint.coreThesis}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-zinc-200 p-3">
                <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                  Target Beachhead Segment
                </div>
                <p className="mt-1 leading-relaxed text-zinc-800">
                  {blueprint.targetSegment}
                </p>
              </div>
              <div className="rounded-md border border-zinc-200 p-3">
                <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                  Recommended Retail Price
                </div>
                <div className="mt-1 font-mono text-base font-semibold text-zinc-950 tabular-nums">
                  {fmt(blueprint.recommendedPriceUsd)}
                </div>
                <p className="mt-0.5 leading-snug text-zinc-600">
                  {blueprint.pricingJustification}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Must-Have Product Specification
              </div>
              <div className="space-y-2">
                {blueprint.mustHaveFeatures.map((feat) => (
                  <div
                    key={feat.title}
                    className="rounded-md border border-zinc-200 bg-white p-3"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-950">
                        {feat.title}
                      </span>
                      <Badge
                        variant="outline"
                        className={`font-mono text-[10px] uppercase ${PRIORITY_BADGE[feat.priority]}`}
                      >
                        {feat.priority}
                      </Badge>
                    </div>
                    <p className="mt-1 leading-relaxed text-zinc-700">
                      {feat.rationale}
                    </p>
                    <div className="mt-1.5 text-[11px] text-zinc-500">
                      Resolves: <span className="text-zinc-800">{feat.addressesPainPoint}</span>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-zinc-200 p-3">
                <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                  Pitfalls to Avoid
                </div>
                <ul className="mt-1.5 space-y-1 text-zinc-700">
                  {blueprint.avoidPitfalls.map((pitfall) => (
                    <li key={pitfall}>• {pitfall}</li>
                  ))}
                </ul>
              </div>
              <div className="rounded-md border border-zinc-200 p-3">
                <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                  Defensibility &amp; Moat
                </div>
                <p className="mt-1.5 leading-relaxed text-zinc-700">
                  {blueprint.moatStrategy}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Interactive Localized Unit Economics Sandbox */}
        <Card className="border-zinc-200 shadow-none lg:col-span-5">
          <CardHeader className="flex flex-row items-center justify-between pb-3">
            <div>
              <CardTitle className="text-sm font-semibold text-zinc-950">
                Localized Unit Economics Sandbox ({displayCurrency})
              </CardTitle>
              <p className="text-xs text-zinc-500">
                Benchmarked vs. scraped median ({fmt(scrapedMedianPriceUsd)})
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={resetDefaults}
              className="h-7 gap-1 border-zinc-200 px-2 text-[11px]"
            >
              <RotateCcw className="h-3 w-3" />
              <span>Reset</span>
            </Button>
          </CardHeader>

          <CardContent className="space-y-4">
            {/* Region & Channel Presets */}
            <div className="space-y-2">
              <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                Region VAT &amp; Return Preset
              </div>
              <div
                role="group"
                aria-label="Region VAT and return presets"
                className="flex flex-wrap gap-1.5"
              >
                {(Object.keys(REGION_PRESETS) as RegionPresetId[]).map((id) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={regionPreset === id}
                    onClick={() => applyRegionPreset(id)}
                    className={`min-h-[32px] rounded border px-2.5 py-1 text-[11px] font-medium transition-colors sm:min-h-[26px] sm:px-2 ${
                      regionPreset === id
                        ? "border-blue-600 bg-blue-600 text-white"
                        : "border-zinc-200 bg-zinc-50 text-zinc-700 hover:bg-zinc-100"
                    }`}
                  >
                    {REGION_PRESETS[id].label}
                  </button>
                ))}
              </div>

              <div className="pt-1 text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                Channel Fee Preset
              </div>
              <div
                role="group"
                aria-label="Channel fee presets"
                className="flex flex-wrap gap-1.5"
              >
                {(Object.keys(CHANNEL_PRESETS) as ChannelPresetId[]).map((id) => (
                  <button
                    key={id}
                    type="button"
                    aria-pressed={channelPreset === id}
                    onClick={() => applyChannelPreset(id)}
                    className={`min-h-[32px] rounded border px-2.5 py-1 text-[11px] font-medium transition-colors sm:min-h-[26px] sm:px-2 ${
                      channelPreset === id
                        ? "border-zinc-900 bg-zinc-900 text-white"
                        : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50"
                    }`}
                  >
                    {CHANNEL_PRESETS[id].label}
                  </button>
                ))}
              </div>
            </div>

            {/* Live Output Strip */}
            <div className="grid grid-cols-2 gap-2.5">
              <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3">
                <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                  Net Contribution / Unit
                </div>
                <div
                  className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
                    metrics.contributionMargin >= 0
                      ? "text-zinc-950"
                      : "text-red-600"
                  }`}
                >
                  {fmt(metrics.contributionMargin)}
                </div>
                <div className="text-[11px] font-mono text-zinc-500 tabular-nums">
                  {metrics.netMarginPercent.toFixed(1)}% net ·{" "}
                  {metrics.grossMarginPercent.toFixed(1)}% pre-CAC
                </div>
              </div>

              <div className="rounded-md border border-zinc-200 bg-zinc-50 p-3">
                <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                  Break-Even Volume
                </div>
                <div className="mt-1 font-mono text-lg font-semibold text-zinc-950 tabular-nums">
                  {metrics.breakEvenUnits !== null
                    ? `${metrics.breakEvenUnits.toLocaleString()} / mo`
                    : "Unprofitable"}
                </div>
                <div className="text-[11px] font-mono text-zinc-500 tabular-nums">
                  Ex-VAT rev: {fmt(metrics.exVatPrice)}
                </div>
              </div>
            </div>

            <Separator />

            {/* Sliders & Inputs (synchronized to active displayCurrency) */}
            <div className="space-y-3 text-xs">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <Label htmlFor="sb-price" className="text-xs text-zinc-700">
                    Gross Retail Price ({displayCurrency})
                  </Label>
                  <Input
                    id="sb-price"
                    type="number"
                    min={1}
                    step={1}
                    value={priceDraft ?? toActiveRounded(targetPriceUsd, 2)}
                    onChange={(e) => {
                      const raw = e.target.value;
                      setPriceDraft(raw);
                      const parsed = Number(raw);
                      if (raw !== "" && !Number.isNaN(parsed) && parsed > 0) {
                        setTargetPriceUsd(convertActiveToUsd(parsed));
                      }
                    }}
                    onBlur={() => {
                      const parsed = Number(priceDraft);
                      if (priceDraft !== null && (priceDraft === "" || Number.isNaN(parsed) || parsed <= 0)) {
                        setTargetPriceUsd(Math.max(1, targetPriceUsd));
                      }
                      setPriceDraft(null);
                    }}
                    className="h-8 w-24 border-zinc-200 text-right font-mono text-xs tabular-nums"
                  />
                </div>
                <Slider
                  aria-label={`Gross Retail Price in ${displayCurrency}`}
                  min={Math.max(5, Math.round(convertUsdToActive(scrapedMedianPriceUsd * 0.4)))}
                  max={Math.max(50, Math.round(convertUsdToActive(scrapedMedianPriceUsd * 2.5)))}
                  step={1}
                  value={[Math.round(convertUsdToActive(targetPriceUsd))]}
                  onValueChange={(vals) => {
                    const next = Array.isArray(vals) ? vals[0] : vals;
                    if (typeof next === "number") {
                      setPriceDraft(null);
                      setTargetPriceUsd(convertActiveToUsd(next));
                    }
                  }}
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="sb-vat" className="text-[11px] text-zinc-600">
                    VAT Rate (%)
                  </Label>
                  <Input
                    id="sb-vat"
                    type="number"
                    min={0}
                    max={35}
                    step={1}
                    value={vatRatePct}
                    onChange={(e) =>
                      setVatRatePct(Math.min(35, Math.max(0, Number(e.target.value) || 0)))
                    }
                    className="h-8 border-zinc-200 font-mono text-xs tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="sb-return" className="text-[11px] text-zinc-600">
                    {productType === "physical" ? "Return / COD (%)" : "Churn (%)"}
                  </Label>
                  <Input
                    id="sb-return"
                    type="number"
                    min={0}
                    max={50}
                    step={0.5}
                    value={returnRatePct}
                    onChange={(e) =>
                      setReturnRatePct(
                        Math.min(100, Math.max(0, Number(e.target.value) || 0))
                      )
                    }
                    className="h-8 border-zinc-200 font-mono text-xs tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="sb-cogs" className="text-[11px] text-zinc-600">
                    {productType === "physical"
                      ? `COGS (${displayCurrency})`
                      : `Infra / API (${displayCurrency})`}
                  </Label>
                  <Input
                    id="sb-cogs"
                    type="number"
                    min={0}
                    step={0.5}
                    value={toActiveRounded(cogsUsd, 2)}
                    onChange={(e) =>
                      setCogsUsd(
                        Math.max(0, convertActiveToUsd(Number(e.target.value) || 0))
                      )
                    }
                    className="h-8 border-zinc-200 font-mono text-xs tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="sb-fee" className="text-[11px] text-zinc-600">
                    Fulfillment + Fee ({displayCurrency})
                  </Label>
                  <Input
                    id="sb-fee"
                    type="number"
                    min={0}
                    step={0.5}
                    value={toActiveRounded(effectiveFulfillmentFeeUsd, 2)}
                    onChange={(e) => {
                      setChannelPreset("CUSTOM");
                      setCustomFulfillmentFeeUsd(
                        Math.max(0, convertActiveToUsd(Number(e.target.value) || 0))
                      );
                    }}
                    className="h-8 border-zinc-200 font-mono text-xs tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="sb-cac" className="text-[11px] text-zinc-600">
                    Blended CAC ({displayCurrency})
                  </Label>
                  <Input
                    id="sb-cac"
                    type="number"
                    min={0}
                    step={1}
                    value={toActiveRounded(cacUsd, 2)}
                    onChange={(e) =>
                      setCacUsd(
                        Math.max(0, convertActiveToUsd(Number(e.target.value) || 0))
                      )
                    }
                    className="h-8 border-zinc-200 font-mono text-xs tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="sb-overhead" className="text-[11px] text-zinc-600">
                    Fixed Overhead ({displayCurrency})
                  </Label>
                  <Input
                    id="sb-overhead"
                    type="number"
                    min={0}
                    step={250}
                    value={toActiveRounded(fixedOverheadUsd, 0)}
                    onChange={(e) =>
                      setFixedOverheadUsd(
                        Math.max(0, convertActiveToUsd(Number(e.target.value) || 0))
                      )
                    }
                    className="h-8 border-zinc-200 font-mono text-xs tabular-nums"
                  />
                </div>
              </div>
            </div>

            <Separator />

            {/* Volume Sensitivity Table */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                Monthly Operating Profit Sensitivity ({displayCurrency})
              </div>
              <div className="overflow-hidden rounded-md border border-zinc-200">
                <table className="w-full border-collapse text-left font-mono text-[11px] tabular-nums">
                  <thead>
                    <tr className="border-b border-zinc-200 bg-zinc-50 text-zinc-500">
                      <th className="px-2.5 py-1.5 font-medium">Units / Mo</th>
                      <th className="px-2.5 py-1.5 text-right font-medium">Ex-VAT Rev</th>
                      <th className="px-2.5 py-1.5 text-right font-medium">Net Profit</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100">
                    {volumes.map((qty) => {
                      const exVatRev = qty * metrics.exVatPrice;
                      const netProfit =
                        qty * metrics.contributionMargin - fixedOverheadUsd;
                      return (
                        <tr key={qty}>
                          <td className="px-2.5 py-1.5 text-zinc-700">
                            {qty.toLocaleString()}
                          </td>
                          <td className="px-2.5 py-1.5 text-right text-zinc-700">
                            {fmt(exVatRev, true)}
                          </td>
                          <td
                            className={`px-2.5 py-1.5 text-right font-semibold ${
                              netProfit >= 0 ? "text-zinc-950" : "text-red-600"
                            }`}
                          >
                            {fmt(netProfit, true)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className="text-[11px] leading-snug text-zinc-500">
                {REGION_PRESETS[regionPreset].note}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
