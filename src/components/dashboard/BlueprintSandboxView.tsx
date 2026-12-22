"use client";

import { useMemo, useState } from "react";
import { Info, RotateCcw } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Slider } from "@/components/ui/slider";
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

import type { RegionCode } from "@/lib/schema";

type RegionPresetId = RegionCode;
type PhysicalChannelId = "OWN_DTC" | "EMAG" | "ETSY" | "AMAZON_FBA";
type SaasChannelId = "STRIPE" | "PADDLE" | "APP_STORE";
type ChannelPresetId = PhysicalChannelId | SaasChannelId;

interface ChannelPresetSpec {
  label: string;
  feePct: number;
  flatFeeUsd: number;
}

const PHYSICAL_REGION_PRESETS: Record<
  RegionPresetId,
  { label: string; vatPercent: number; returnRatePercent: number; note: string }
> = {
  RO: {
    label: "RO (21% VAT + COD)",
    vatPercent: 21,
    returnRatePercent: 8.5,
    note: "21% RO standard VAT + elevated COD (ramburs) refusal/return buffer (8.5%).",
  },
  DE: {
    label: "DE (19% VAT)",
    vatPercent: 19,
    returnRatePercent: 5.0,
    note: "19% German MwSt with prepaid card/SEPA checkout.",
  },
  FR: {
    label: "FR (20% VAT)",
    vatPercent: 20,
    returnRatePercent: 5.0,
    note: "20% French TVA with prepaid card/SEPA checkout.",
  },
  IT: {
    label: "IT (22% VAT)",
    vatPercent: 22,
    returnRatePercent: 5.5,
    note: "22% Italian IVA with standard EU e-commerce return buffer.",
  },
  ES: {
    label: "ES (21% VAT)",
    vatPercent: 21,
    returnRatePercent: 5.0,
    note: "21% Spanish IVA with prepaid card/SEPA checkout.",
  },
  US: {
    label: "US (0% VAT)",
    vatPercent: 0,
    returnRatePercent: 4.0,
    note: "US pre-tax list pricing (state sales tax collected at checkout).",
  },
};

const SAAS_REGION_PRESETS: Record<
  RegionPresetId,
  { label: string; vatPercent: number; returnRatePercent: number; note: string }
> = {
  RO: {
    label: "RO (21% VAT)",
    vatPercent: 21,
    returnRatePercent: 4.0,
    note: "21% RO B2C VAT with baseline 4.0% monthly SaaS churn.",
  },
  DE: {
    label: "DE (19% VAT)",
    vatPercent: 19,
    returnRatePercent: 3.5,
    note: "19% German B2C digital VAT with 3.5% monthly churn.",
  },
  FR: {
    label: "FR (20% VAT)",
    vatPercent: 20,
    returnRatePercent: 3.5,
    note: "20% French B2C digital VAT with 3.5% monthly churn.",
  },
  IT: {
    label: "IT (22% VAT)",
    vatPercent: 22,
    returnRatePercent: 3.5,
    note: "22% Italian B2C digital VAT with 3.5% monthly churn.",
  },
  ES: {
    label: "ES (21% VAT)",
    vatPercent: 21,
    returnRatePercent: 3.5,
    note: "21% Spanish B2C digital VAT with 3.5% monthly churn.",
  },
  US: {
    label: "US (0% VAT)",
    vatPercent: 0,
    returnRatePercent: 3.5,
    note: "US pre-tax SaaS pricing with 3.5% monthly churn.",
  },
};

const PHYSICAL_CHANNELS: Record<PhysicalChannelId, ChannelPresetSpec> = {
  OWN_DTC: { label: "Own DTC", feePct: 2.9, flatFeeUsd: 7.5 },
  EMAG: { label: "eMAG", feePct: 15.0, flatFeeUsd: 5.0 },
  ETSY: { label: "Etsy", feePct: 10.5, flatFeeUsd: 6.0 },
  AMAZON_FBA: { label: "Amazon FBA", feePct: 15.0, flatFeeUsd: 8.5 },
};

const SAAS_CHANNELS: Record<SaasChannelId, ChannelPresetSpec> = {
  STRIPE: { label: "Stripe Direct", feePct: 2.9, flatFeeUsd: 0.3 },
  PADDLE: { label: "Paddle MoR", feePct: 5.0, flatFeeUsd: 0.5 },
  APP_STORE: { label: "App Marketplace", feePct: 15.0, flatFeeUsd: 0 },
};

const PRIORITY_BADGE: Record<"p0" | "p1" | "p2", string> = {
  p0: "border-accent-foreground/25 bg-accent/70 text-accent-foreground font-semibold",
  p1: "border-foreground/25 bg-secondary text-foreground font-medium",
  p2: "border-border bg-muted/60 text-muted-foreground font-normal",
};

interface DraftNumberInputProps {
  id: string;
  value: number;
  min?: number;
  max?: number;
  step?: number;
  onCommit: (next: number) => void;
  className?: string;
}

function DraftNumberInput({
  id,
  value,
  min = 0,
  max,
  step = 1,
  onCommit,
  className,
}: DraftNumberInputProps) {
  const [draft, setDraft] = useState<string | null>(null);

  return (
    <Input
      id={id}
      type="number"
      min={min}
      max={max}
      step={step}
      value={draft ?? value}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => {
        if (draft === null) return;
        const parsed = Number(draft);
        if (draft.trim() !== "" && !Number.isNaN(parsed)) {
          const clamped =
            max !== undefined
              ? Math.min(max, Math.max(min, parsed))
              : Math.max(min, parsed);
          onCommit(clamped);
        }
        setDraft(null);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          (e.currentTarget as HTMLInputElement).blur();
        } else if (e.key === "Escape") {
          setDraft(null);
        }
      }}
      className={className}
    />
  );
}

export function BlueprintSandboxView({
  blueprint,
  scrapedMedianPriceUsd,
  fxRatesEur,
  productType,
  displayCurrency,
  onInspectProvenance,
}: BlueprintSandboxViewProps) {
  const isPhysical = productType === "physical";
  const regionPresets = isPhysical ? PHYSICAL_REGION_PRESETS : SAAS_REGION_PRESETS;
  const channelPresets: Record<string, ChannelPresetSpec> = isPhysical
    ? PHYSICAL_CHANNELS
    : SAAS_CHANNELS;
  const defaultChannelId: ChannelPresetId = isPhysical ? "OWN_DTC" : "STRIPE";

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
  const [channelPreset, setChannelPreset] = useState<ChannelPresetId | "CUSTOM">(
    defaultChannelId
  );
  const [lastPresetId, setLastPresetId] =
    useState<ChannelPresetId>(defaultChannelId);

  const [targetPriceUsd, setTargetPriceUsd] = useState<number>(
    defaults.targetPriceUsd
  );
  const [priceDraft, setPriceDraft] = useState<string | null>(null);
  const [vatRatePct, setVatRatePct] = useState<number>(
    regionPresets.RO.vatPercent
  );
  const [cogsUsd, setCogsUsd] = useState<number>(defaults.cogsOrInfraPerUnitUsd);
  const [customFulfillmentFeeUsd, setCustomFulfillmentFeeUsd] = useState<number>(
    defaults.shippingOrPaymentFeeUsd
  );
  const [cacUsd, setCacUsd] = useState<number>(defaults.cacUsd);
  const [returnRatePct, setReturnRatePct] = useState<number>(
    regionPresets.RO.returnRatePercent
  );
  const [fixedOverheadUsd, setFixedOverheadUsd] = useState<number>(
    defaults.fixedMonthlyOverheadUsd
  );

  const activeChannelSpec =
    channelPreset !== "CUSTOM" ? channelPresets[channelPreset] : null;

  const effectiveFulfillmentFeeUsd = useMemo(() => {
    if (channelPreset === "CUSTOM" || !activeChannelSpec) {
      return customFulfillmentFeeUsd;
    }
    return (
      Math.round(
        (targetPriceUsd * (activeChannelSpec.feePct / 100) +
          activeChannelSpec.flatFeeUsd) *
          100
      ) / 100
    );
  }, [channelPreset, activeChannelSpec, customFulfillmentFeeUsd, targetPriceUsd]);

  const applyRegionPreset = (id: RegionPresetId) => {
    const p = regionPresets[id];
    setRegionPreset(id);
    setVatRatePct(p.vatPercent);
    setReturnRatePct(p.returnRatePercent);
  };

  const applyChannelPreset = (id: ChannelPresetId) => {
    setChannelPreset(id);
    setLastPresetId(id);
  };

  const resetDefaults = () => {
    setRegionPreset("RO");
    setChannelPreset(defaultChannelId);
    setLastPresetId(defaultChannelId);
    setTargetPriceUsd(defaults.targetPriceUsd);
    setPriceDraft(null);
    setVatRatePct(regionPresets.RO.vatPercent);
    setCogsUsd(defaults.cogsOrInfraPerUnitUsd);
    setCustomFulfillmentFeeUsd(defaults.shippingOrPaymentFeeUsd);
    setCacUsd(defaults.cacUsd);
    setReturnRatePct(regionPresets.RO.returnRatePercent);
    setFixedOverheadUsd(defaults.fixedMonthlyOverheadUsd);
  };

  const isDirty =
    regionPreset !== "RO" ||
    channelPreset !== defaultChannelId ||
    Math.abs(targetPriceUsd - defaults.targetPriceUsd) > 0.01 ||
    Math.abs(vatRatePct - regionPresets.RO.vatPercent) > 0.01 ||
    Math.abs(cogsUsd - defaults.cogsOrInfraPerUnitUsd) > 0.01 ||
    Math.abs(cacUsd - defaults.cacUsd) > 0.01 ||
    Math.abs(returnRatePct - regionPresets.RO.returnRatePercent) > 0.01 ||
    Math.abs(fixedOverheadUsd - defaults.fixedMonthlyOverheadUsd) > 0.5;

  const metrics = useMemo(() => {
    const exVatPrice = targetPriceUsd / (1 + vatRatePct / 100);
    const netRealizedExVat = exVatPrice * (1 - returnRatePct / 100);
    const variableCost = cogsUsd + effectiveFulfillmentFeeUsd + cacUsd;
    const contributionMargin = netRealizedExVat - variableCost;
    const netMarginPercent =
      exVatPrice > 0 ? (contributionMargin / exVatPrice) * 100 : 0;
    const grossMarginBeforeCac =
      netRealizedExVat - cogsUsd - effectiveFulfillmentFeeUsd;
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

  const sensitivityRows = useMemo(() => {
    const base = [250, 500, 1000, 2500];
    const be = metrics.breakEvenUnits;
    const combined =
      be !== null && be > 0 && be <= 10000 && !base.includes(be)
        ? [...base, be].sort((a, b) => a - b)
        : base;
    return combined.map((qty) => ({
      qty,
      isBreakEven: be !== null && qty === be,
    }));
  }, [metrics.breakEvenUnits]);

  const sliderMin = Math.max(
    1,
    Math.min(
      Math.round(convertUsdToActive(targetPriceUsd * 0.5)),
      scrapedMedianPriceUsd > 0
        ? Math.round(convertUsdToActive(scrapedMedianPriceUsd * 0.4))
        : 5
    )
  );
  const sliderMax = Math.max(
    50,
    Math.round(
      convertUsdToActive(
        Math.max(scrapedMedianPriceUsd * 2.5, targetPriceUsd * 1.25)
      )
    )
  );

  return (
    <div className="space-y-4">
      {/* Mobile Quick-Jump Bar (< lg) */}
      <div className="flex items-center gap-2 lg:hidden">
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={() =>
            document
              .getElementById("blueprint-spec-card")
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
          className="h-8 flex-1 text-xs"
        >
          Build vs. Beat Spec
        </Button>
        <Button
          type="button"
          variant="outline"
          size="xs"
          onClick={() =>
            document
              .getElementById("margin-sandbox-card")
              ?.scrollIntoView({ behavior: "smooth", block: "start" })
          }
          className="h-8 flex-1 text-xs"
        >
          Unit Economics Sandbox
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:items-start">
        {/* Build vs. Beat Blueprint */}
        <Card id="blueprint-spec-card" className="shadow-none lg:col-span-7">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold text-foreground">
              Build vs. Beat Differentiation Blueprint
            </CardTitle>
            <CardDescription className="text-xs">
              Product specification and strategic wedge grounded in scraped pain points
            </CardDescription>
            <CardAction>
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
            </CardAction>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="rounded-md border border-border bg-muted/50 p-3.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Core Thesis
              </div>
              <p className="mt-1 text-sm leading-relaxed text-foreground">
                {blueprint.coreThesis}
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-border p-3">
                <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Target Beachhead Segment
                </div>
                <p className="mt-1 text-sm leading-relaxed text-foreground/90">
                  {blueprint.targetSegment}
                </p>
              </div>
              <div className="rounded-md border border-border p-3">
                <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Recommended Retail Price
                </div>
                <div className="mt-1 font-mono text-lg font-semibold text-foreground tabular-nums">
                  {fmt(blueprint.recommendedPriceUsd)}
                </div>
                <p className="mt-0.5 text-xs leading-snug text-muted-foreground">
                  {blueprint.pricingJustification}
                </p>
              </div>
            </div>

            <div className="space-y-2">
              <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Must-Have Product Specification
              </div>
              {blueprint.mustHaveFeatures.length === 0 ? (
                <div className="rounded-md border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
                  No feature specifications recorded.
                </div>
              ) : (
                <div className="space-y-2">
                  {blueprint.mustHaveFeatures.map((feat, fIdx) => (
                    <div
                      key={`${feat.title}-${fIdx}`}
                      className="rounded-md border border-border bg-card p-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-foreground">
                          {feat.title}
                        </span>
                        <Badge
                          variant="outline"
                          className={`font-mono text-[11px] uppercase ${PRIORITY_BADGE[feat.priority]}`}
                        >
                          {feat.priority}
                        </Badge>
                      </div>
                      <p className="mt-1 text-sm leading-relaxed text-foreground/85">
                        {feat.rationale}
                      </p>
                      <div className="mt-1.5 text-xs text-muted-foreground">
                        Resolves:{" "}
                        <span className="text-foreground/90">
                          {feat.addressesPainPoint}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="rounded-md border border-border p-3">
                <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Pitfalls to Avoid
                </div>
                {blueprint.avoidPitfalls.length === 0 ? (
                  <p className="mt-1.5 text-xs text-muted-foreground">
                    No pitfalls recorded.
                  </p>
                ) : (
                  <ul className="mt-1.5 list-disc space-y-1 pl-4 text-sm text-foreground/85">
                    {blueprint.avoidPitfalls.map((pitfall, pIdx) => (
                      <li key={`${pitfall}-${pIdx}`}>{pitfall}</li>
                    ))}
                  </ul>
                )}
              </div>
              <div className="rounded-md border border-border p-3">
                <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Defensibility &amp; Moat
                </div>
                <p className="mt-1.5 text-sm leading-relaxed text-foreground/85">
                  {blueprint.moatStrategy}
                </p>
              </div>
            </div>
          </CardContent>
        </Card>

        {/* Interactive Localized Unit Economics Sandbox */}
        <Card id="margin-sandbox-card" className="shadow-none lg:col-span-5">
          <CardHeader className="pb-3">
            <CardTitle className="text-sm font-semibold text-foreground">
              Localized Unit Economics Sandbox ({displayCurrency})
            </CardTitle>
            <CardDescription className="text-xs">
              Benchmarked vs. scraped median ({fmt(scrapedMedianPriceUsd)})
            </CardDescription>
            <CardAction className="flex items-center gap-1.5">
              <DataIntegrityBadge
                dataType="estimated"
                confidence="medium"
                onClick={() =>
                  onInspectProvenance({
                    title: "Unit Economics Sandbox Formulas",
                    subtitle: `${regionPresets[regionPreset].label} · ${
                      activeChannelSpec?.label ?? "Custom Fee"
                    }`,
                    provenance: {
                      dataType: "estimated",
                      confidence: "medium",
                      methodology:
                        "exVatPrice = targetPrice / (1 + vatRate); netRealizedExVat = exVatPrice * (1 - returnOrChurnRate); contributionMargin = netRealizedExVat - (cogs + fulfillmentOrPaymentFee + cac); breakEvenUnits = ceil(fixedMonthlyOverhead / contributionMargin).",
                      sourceUrls: [],
                      quotes: [],
                    },
                  })
                }
              />
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={!isDirty}
                onClick={resetDefaults}
                className="h-7 gap-1 px-2 text-[11px]"
              >
                <RotateCcw className="h-3 w-3" aria-hidden="true" />
                <span>Reset</span>
              </Button>
            </CardAction>
          </CardHeader>

          <CardContent className="space-y-4">
            {/* Region & Channel Presets */}
            <div className="space-y-2.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Region VAT &amp; {isPhysical ? "Return" : "Churn"} Preset
              </div>
              <div className="overflow-x-auto pb-0.5">
                <ToggleGroup
                  multiple={false}
                  aria-label="Region VAT and return presets"
                  value={[regionPreset]}
                  onValueChange={(next) => {
                    const picked = next[0] as RegionPresetId | undefined;
                    if (picked) applyRegionPreset(picked);
                  }}
                >
                  {(Object.keys(regionPresets) as RegionPresetId[]).map((id) => (
                    <ToggleGroupItem
                      key={id}
                      value={id}
                      size="xs"
                      className="min-h-[36px] px-2.5 text-[11px] font-medium text-muted-foreground hover:bg-background/60 hover:text-foreground data-pressed:bg-primary data-pressed:text-primary-foreground data-pressed:shadow-xs sm:min-h-[28px]"
                    >
                      {regionPresets[id].label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <span className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Channel Fee Preset
                </span>
                {channelPreset === "CUSTOM" ? (
                  <span className="inline-flex items-center gap-1.5">
                    <Badge
                      variant="outline"
                      className="h-5 border-accent-foreground/25 bg-accent/60 px-1.5 text-[11px] text-accent-foreground"
                    >
                      Custom override
                    </Badge>
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => setChannelPreset(lastPresetId)}
                      className="h-5 px-1.5 text-[11px] text-accent-foreground"
                    >
                      Revert
                    </Button>
                  </span>
                ) : activeChannelSpec ? (
                  <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    {activeChannelSpec.feePct}% + {fmt(activeChannelSpec.flatFeeUsd)}
                  </span>
                ) : null}
              </div>

              <div className="overflow-x-auto pb-0.5">
                <ToggleGroup
                  multiple={false}
                  aria-label="Channel fee presets"
                  value={channelPreset === "CUSTOM" ? [] : [channelPreset]}
                  onValueChange={(next) => {
                    const picked = next[0] as ChannelPresetId | undefined;
                    if (picked) applyChannelPreset(picked);
                  }}
                >
                  {Object.keys(channelPresets).map((id) => (
                    <ToggleGroupItem
                      key={id}
                      value={id}
                      size="xs"
                      className="min-h-[36px] px-2.5 text-[11px] font-medium text-muted-foreground hover:bg-background/60 hover:text-foreground data-pressed:bg-primary data-pressed:text-primary-foreground data-pressed:shadow-xs sm:min-h-[28px]"
                    >
                      {channelPresets[id].label}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
              </div>
            </div>

            {/* Live Output Strip */}
            <div aria-live="polite" className="grid grid-cols-2 gap-2.5">
              <div className="rounded-md border border-border bg-muted/50 p-3">
                <div className="flex items-center justify-between gap-1 text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  <span>Net Contribution / Unit</span>
                  {metrics.contributionMargin < 0 ? (
                    <Badge
                      variant="outline"
                      className="h-4 border-destructive/30 bg-destructive/10 px-1 text-[10px] text-destructive"
                    >
                      Loss
                    </Badge>
                  ) : null}
                </div>
                <div
                  className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
                    metrics.contributionMargin >= 0
                      ? "text-foreground"
                      : "text-destructive"
                  }`}
                >
                  {fmt(metrics.contributionMargin)}
                </div>
                <div className="flex items-center gap-1 font-mono text-[11px] text-muted-foreground tabular-nums">
                  <span>
                    {metrics.netMarginPercent.toFixed(1)}% net ·{" "}
                    {metrics.grossMarginPercent.toFixed(1)}% pre-CAC
                  </span>
                  <Tooltip>
                    <TooltipTrigger
                      aria-label="What is pre-CAC margin?"
                      className="inline-flex text-muted-foreground/80 hover:text-foreground"
                    >
                      <Info className="h-3 w-3" aria-hidden="true" />
                    </TooltipTrigger>
                    <TooltipContent className="text-xs">
                      Gross unit margin after VAT, returns, COGS, and channel fees—before customer acquisition cost
                    </TooltipContent>
                  </Tooltip>
                </div>
              </div>

              <div className="rounded-md border border-border bg-muted/50 p-3">
                <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Break-Even Volume
                </div>
                <div
                  className={`mt-1 font-mono text-lg font-semibold tabular-nums ${
                    metrics.breakEvenUnits !== null
                      ? "text-foreground"
                      : "text-destructive"
                  }`}
                >
                  {metrics.breakEvenUnits !== null
                    ? `${metrics.breakEvenUnits.toLocaleString()} / mo`
                    : "Unprofitable"}
                </div>
                <div className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  Ex-VAT rev: {fmt(metrics.exVatPrice)}
                </div>
              </div>
            </div>

            <Separator />

            {/* Sliders & Inputs (synchronized to active displayCurrency) */}
            <div className="space-y-3 text-xs">
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Label htmlFor="sb-price" className="text-xs text-foreground">
                      Gross Retail Price ({displayCurrency})
                    </Label>
                    {scrapedMedianPriceUsd > 0 ? (
                      <Badge
                        variant="outline"
                        className="h-5 font-mono text-[11px] font-normal text-muted-foreground tabular-nums"
                      >
                        {metrics.priceDeltaPct >= 0 ? "+" : ""}
                        {metrics.priceDeltaPct.toFixed(0)}% vs. median
                      </Badge>
                    ) : null}
                  </div>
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
                      if (
                        priceDraft !== null &&
                        (priceDraft === "" || Number.isNaN(parsed) || parsed <= 0)
                      ) {
                        setTargetPriceUsd(Math.max(1, targetPriceUsd));
                      }
                      setPriceDraft(null);
                    }}
                    className="h-8 w-24 text-right font-mono text-xs tabular-nums"
                  />
                </div>
                <Slider
                  aria-label={`Gross Retail Price in ${displayCurrency}`}
                  aria-valuetext={fmt(targetPriceUsd)}
                  min={sliderMin}
                  max={sliderMax}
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
                <div className="flex flex-wrap items-center gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    onClick={() => {
                      setPriceDraft(null);
                      setTargetPriceUsd(blueprint.recommendedPriceUsd);
                    }}
                    className="h-6 px-1.5 text-[11px] text-accent-foreground"
                  >
                    Use Recommended ({fmt(blueprint.recommendedPriceUsd)})
                  </Button>
                  {scrapedMedianPriceUsd > 0 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      onClick={() => {
                        setPriceDraft(null);
                        setTargetPriceUsd(scrapedMedianPriceUsd);
                      }}
                      className="h-6 px-1.5 text-[11px] text-muted-foreground hover:text-foreground"
                    >
                      Match Median ({fmt(scrapedMedianPriceUsd)})
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <Label htmlFor="sb-vat" className="text-[11px] text-muted-foreground">
                    VAT Rate (%)
                  </Label>
                  <DraftNumberInput
                    id="sb-vat"
                    min={0}
                    max={35}
                    step={1}
                    value={vatRatePct}
                    onCommit={setVatRatePct}
                    className="h-8 font-mono text-xs tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="sb-return" className="text-[11px] text-muted-foreground">
                    {isPhysical ? "Return / COD (%)" : "Monthly Churn (%)"}
                  </Label>
                  <DraftNumberInput
                    id="sb-return"
                    min={0}
                    max={50}
                    step={0.5}
                    value={returnRatePct}
                    onCommit={setReturnRatePct}
                    className="h-8 font-mono text-xs tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="sb-cogs" className="text-[11px] text-muted-foreground">
                    {isPhysical
                      ? `COGS (${displayCurrency})`
                      : `Infra / API (${displayCurrency})`}
                  </Label>
                  <DraftNumberInput
                    id="sb-cogs"
                    min={0}
                    step={0.5}
                    value={toActiveRounded(cogsUsd, 2)}
                    onCommit={(val) => setCogsUsd(convertActiveToUsd(val))}
                    className="h-8 font-mono text-xs tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="sb-fee" className="text-[11px] text-muted-foreground">
                    {isPhysical
                      ? `Fulfillment + Fee (${displayCurrency})`
                      : `Payment / Platform Fee (${displayCurrency})`}
                  </Label>
                  <DraftNumberInput
                    id="sb-fee"
                    min={0}
                    step={0.5}
                    value={toActiveRounded(effectiveFulfillmentFeeUsd, 2)}
                    onCommit={(val) => {
                      setChannelPreset("CUSTOM");
                      setCustomFulfillmentFeeUsd(convertActiveToUsd(val));
                    }}
                    className="h-8 font-mono text-xs tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label
                    htmlFor="sb-cac"
                    className="flex items-center gap-1 text-[11px] text-muted-foreground"
                  >
                    <span>Blended CAC ({displayCurrency})</span>
                    <Tooltip>
                      <TooltipTrigger
                        aria-label="What is Blended CAC?"
                        className="inline-flex text-muted-foreground/80 hover:text-foreground"
                      >
                        <Info className="h-3 w-3" aria-hidden="true" />
                      </TooltipTrigger>
                      <TooltipContent className="text-xs">
                        Blended Customer Acquisition Cost across paid ads and organic channels
                      </TooltipContent>
                    </Tooltip>
                  </Label>
                  <DraftNumberInput
                    id="sb-cac"
                    min={0}
                    step={1}
                    value={toActiveRounded(cacUsd, 2)}
                    onCommit={(val) => setCacUsd(convertActiveToUsd(val))}
                    className="h-8 font-mono text-xs tabular-nums"
                  />
                </div>
                <div className="space-y-1">
                  <Label
                    htmlFor="sb-overhead"
                    className="text-[11px] text-muted-foreground"
                  >
                    Monthly Fixed Overhead ({displayCurrency})
                  </Label>
                  <DraftNumberInput
                    id="sb-overhead"
                    min={0}
                    step={250}
                    value={toActiveRounded(fixedOverheadUsd, 0)}
                    onCommit={(val) => setFixedOverheadUsd(convertActiveToUsd(val))}
                    className="h-8 font-mono text-xs tabular-nums"
                  />
                </div>
              </div>
            </div>

            <Separator />

            {/* Volume Sensitivity Table */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                Monthly Operating Profit Sensitivity ({displayCurrency})
              </div>
              <div className="overflow-hidden rounded-md border border-border">
                <Table className="font-mono text-[11px] tabular-nums">
                  <TableHeader>
                    <TableRow className="bg-muted/50 hover:bg-muted/50">
                      <TableHead className="h-8 px-2.5 py-1.5 font-medium text-muted-foreground">
                        {isPhysical ? "Units / Mo" : "Subscribers / Mo"}
                      </TableHead>
                      <TableHead className="h-8 px-2.5 py-1.5 text-right font-medium text-muted-foreground">
                        Ex-VAT Rev
                      </TableHead>
                      <TableHead className="h-8 px-2.5 py-1.5 text-right font-medium text-muted-foreground">
                        Margin %
                      </TableHead>
                      <TableHead className="h-8 px-2.5 py-1.5 text-right font-medium text-muted-foreground">
                        Net Profit
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {sensitivityRows.map(({ qty, isBreakEven }) => {
                      const exVatRev = qty * metrics.exVatPrice;
                      const netProfit =
                        qty * metrics.contributionMargin - fixedOverheadUsd;
                      const opMarginPct =
                        exVatRev > 0 ? (netProfit / exVatRev) * 100 : 0;
                      return (
                        <TableRow
                          key={qty}
                          className={isBreakEven ? "bg-accent/50" : undefined}
                        >
                          <TableCell className="px-2.5 py-1.5 text-foreground/85">
                            <span className="inline-flex items-center gap-1.5">
                              <span>{qty.toLocaleString()}</span>
                              {isBreakEven ? (
                                <Badge
                                  variant="outline"
                                  className="h-4 border-accent-foreground/25 bg-accent px-1 font-sans text-[10px] text-accent-foreground"
                                >
                                  Break-even
                                </Badge>
                              ) : null}
                            </span>
                          </TableCell>
                          <TableCell className="px-2.5 py-1.5 text-right text-foreground/85">
                            {fmt(exVatRev, true)}
                          </TableCell>
                          <TableCell className="px-2.5 py-1.5 text-right text-muted-foreground">
                            {opMarginPct.toFixed(1)}%
                          </TableCell>
                          <TableCell
                            className={`px-2.5 py-1.5 text-right font-semibold ${
                              netProfit >= 0 ? "text-foreground" : "text-destructive"
                            }`}
                          >
                            {fmt(netProfit, true)}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
              <p className="text-[11px] leading-snug text-muted-foreground">
                {regionPresets[regionPreset].note}
              </p>
            </div>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
