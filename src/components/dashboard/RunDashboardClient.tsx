"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Download, FileText, RotateCcw } from "lucide-react";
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
import { VocSocialView } from "@/components/dashboard/VocSocialView";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
import type { MarketRunPayload, RunStage, StageHistoryEntry } from "@/lib/schema";

interface RunStatusSnapshot {
  id: string;
  slug: string;
  query: string;
  productType: "physical" | "digital_saas";
  regions?: Array<"RO" | "EU" | "US">;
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

export function RunDashboardClient({ status, payload }: RunDashboardClientProps) {
  const router = useRouter();
  const [provenanceTarget, setProvenanceTarget] =
    useState<ProvenanceTarget | null>(null);

  const hasRoOrEu = Boolean(
    payload?.products.some((p) => p.regionCode === "RO" || p.regionCode === "EU")
  );
  const [activeTab, setActiveTab] = useState<string>("overview");
  const [displayCurrency, setDisplayCurrency] = useState<DisplayCurrency>(
    hasRoOrEu ? "EUR" : "USD"
  );
  const [taxMode, setTaxMode] = useState<TaxMode>(hasRoOrEu ? "net" : "gross");
  const [selectedRegions, setSelectedRegions] = useState<RegionCode[]>([]);
  const [channelFilter, setChannelFilter] = useState<ChannelFilter>("ALL");

  // Hydrate tab & filter state from URL query params on mount
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab");
    if (
      tabParam === "overview" ||
      tabParam === "products" ||
      tabParam === "voc" ||
      tabParam === "marketing" ||
      tabParam === "blueprint"
    ) {
      setActiveTab(tabParam);
    }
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
        .filter((r): r is RegionCode => r === "RO" || r === "EU" || r === "US");
      if (parsed.length > 0 && parsed.length < 3) {
        setSelectedRegions(parsed);
      }
    }
    const chParam = params.get("ch");
    if (
      chParam === "marketplace" ||
      chParam === "independent_dtc" ||
      chParam === "price_comparator"
    ) {
      setChannelFilter(chParam);
    }
  }, []);

  // Sync tab & filter state back to URL query params without navigation
  useEffect(() => {
    const params = new URLSearchParams();
    if (activeTab !== "overview") params.set("tab", activeTab);
    params.set("cur", displayCurrency);
    params.set("tax", taxMode);
    if (selectedRegions.length > 0) params.set("reg", selectedRegions.join(","));
    if (channelFilter !== "ALL") params.set("ch", channelFilter);
    const qs = params.toString();
    const nextUrl = qs ? `${window.location.pathname}?${qs}` : window.location.pathname;
    window.history.replaceState(null, "", nextUrl);
  }, [activeTab, displayCurrency, taxMode, selectedRegions, channelFilter]);

  const hasActiveFilters = selectedRegions.length > 0 || channelFilter !== "ALL";
  const showListingFilters = activeTab === "overview" || activeTab === "products";

  const resetFilters = () => {
    setSelectedRegions([]);
    setChannelFilter("ALL");
  };

  const toggleRegion = (reg: RegionCode) => {
    setSelectedRegions((prev) => {
      if (prev.includes(reg)) {
        return prev.filter((r) => r !== reg);
      }
      const next = [...prev, reg];
      return next.length === 3 ? [] : next;
    });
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

  const handleExportMarkdown = () => {
    if (!payload) return;
    const md = runPayloadToMarkdown(payload);
    triggerBrowserDownload(
      `${payload.slug}-brief.md`,
      md,
      "text/markdown;charset=utf-8;"
    );
  };

  const handleExportCsv = () => {
    if (!payload) return;
    const csv = productsToCsv(filteredProducts);
    triggerBrowserDownload(
      `${payload.slug}-products.csv`,
      csv,
      "text/csv;charset=utf-8;"
    );
  };

  return (
    <div className="space-y-4">
      {/* Header */}
      <div className="flex flex-col justify-between gap-3 border-b border-zinc-200 pb-4 lg:flex-row lg:items-end">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/"
              className="inline-flex items-center gap-1 text-xs font-medium text-zinc-500 hover:text-zinc-900"
            >
              <ArrowLeft className="h-3 w-3" />
              <span>Runs</span>
            </Link>
            <span className="text-zinc-300">/</span>
            <Badge
              variant="outline"
              className="border-zinc-200 bg-white font-normal text-zinc-700"
            >
              {status.productType === "physical"
                ? "Physical Product"
                : "Digital / SaaS"}
            </Badge>
            {(status.regions ?? payload?.regions ?? ["US"]).map((r) => (
              <Badge
                key={r}
                variant="outline"
                className="border-zinc-200 bg-zinc-50 font-mono text-[10px] font-medium text-zinc-700"
              >
                {r}
              </Badge>
            ))}
            <span className="hidden font-mono text-[11px] text-zinc-500 sm:inline">
              {status.id}
            </span>
          </div>
          <h1 className="mt-1.5 text-2xl font-semibold tracking-tight text-zinc-950 sm:text-[26px]">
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
                className="h-9 gap-1.5 border-zinc-200 bg-white text-xs sm:h-8"
              >
                <Download className="h-3.5 w-3.5" />
                <span>Export CSV</span>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={handleExportMarkdown}
                className="h-9 gap-1.5 border-zinc-200 bg-white text-xs sm:h-8"
              >
                <FileText className="h-3.5 w-3.5" />
                <span>Export Markdown Brief</span>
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

      {/* Global Display Controls Toolbar */}
      {payload ? (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            {/* Currency Switcher */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-zinc-600">Currency</span>
              <div
                role="group"
                aria-label="Display currency"
                className="inline-flex rounded-md border border-zinc-200 bg-zinc-50 p-0.5"
              >
                {(["EUR", "RON", "USD"] as const).map((cur) => (
                  <button
                    key={cur}
                    type="button"
                    aria-pressed={displayCurrency === cur}
                    onClick={() => setDisplayCurrency(cur)}
                    className={`min-h-[34px] rounded px-2.5 py-1 font-mono text-[11px] font-medium transition-colors sm:min-h-[26px] sm:px-2 sm:py-0.5 ${
                      displayCurrency === cur
                        ? "bg-zinc-900 text-white"
                        : "text-zinc-600 hover:text-zinc-950"
                    }`}
                  >
                    {cur}
                  </button>
                ))}
              </div>
            </div>

            {/* Tax Mode Switcher */}
            <div className="flex items-center gap-1.5">
              <span className="text-[11px] font-medium text-zinc-600">VAT Mode</span>
              <div
                role="group"
                aria-label="VAT display mode"
                className="inline-flex rounded-md border border-zinc-200 bg-zinc-50 p-0.5"
              >
                <button
                  type="button"
                  aria-pressed={taxMode === "net"}
                  onClick={() => setTaxMode("net")}
                  className={`min-h-[34px] rounded px-2.5 py-1 text-[11px] font-medium transition-colors sm:min-h-[26px] sm:px-2 sm:py-0.5 ${
                    taxMode === "net"
                      ? "bg-zinc-900 text-white"
                      : "text-zinc-600 hover:text-zinc-950"
                  }`}
                >
                  Net Ex-VAT
                </button>
                <button
                  type="button"
                  aria-pressed={taxMode === "gross"}
                  onClick={() => setTaxMode("gross")}
                  className={`min-h-[34px] rounded px-2.5 py-1 text-[11px] font-medium transition-colors sm:min-h-[26px] sm:px-2 sm:py-0.5 ${
                    taxMode === "gross"
                      ? "bg-zinc-900 text-white"
                      : "text-zinc-600 hover:text-zinc-950"
                  }`}
                >
                  Gross
                </button>
              </div>
            </div>

            {/* Region & Channel Filters (scoped to Overview & Products tabs) */}
            {showListingFilters ? (
              <>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-medium text-zinc-600">Regions</span>
                  <div
                    role="group"
                    aria-label="Filter by region"
                    className="inline-flex items-center gap-0.5 rounded-md border border-zinc-200 bg-zinc-50 p-0.5"
                  >
                    <button
                      type="button"
                      onClick={() => setSelectedRegions([])}
                      aria-pressed={selectedRegions.length === 0}
                      className={`min-h-[34px] rounded px-2.5 py-1 font-mono text-[11px] font-medium transition-colors sm:min-h-[26px] sm:px-2 sm:py-0.5 ${
                        selectedRegions.length === 0
                          ? "bg-blue-600 text-white"
                          : "text-zinc-600 hover:text-zinc-950"
                      }`}
                    >
                      All
                    </button>
                    {(["RO", "EU", "US"] as const).map((reg) => {
                      const isSelected = selectedRegions.includes(reg);
                      return (
                        <button
                          key={reg}
                          type="button"
                          onClick={() => toggleRegion(reg)}
                          aria-pressed={isSelected}
                          className={`min-h-[34px] rounded px-2.5 py-1 font-mono text-[11px] font-medium transition-colors sm:min-h-[26px] sm:px-2 sm:py-0.5 ${
                            isSelected
                              ? "bg-blue-600 text-white"
                              : "text-zinc-600 hover:text-zinc-950"
                          }`}
                        >
                          {reg}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] font-medium text-zinc-600">Channel</span>
                  <div
                    role="group"
                    aria-label="Filter by channel"
                    className="inline-flex flex-wrap rounded-md border border-zinc-200 bg-zinc-50 p-0.5"
                  >
                    {(
                      [
                        { key: "ALL", label: "All" },
                        { key: "marketplace", label: "Marketplaces" },
                        { key: "independent_dtc", label: "Independent DTC" },
                        { key: "price_comparator", label: "Comparators" },
                      ] as const
                    ).map((ch) => (
                      <button
                        key={ch.key}
                        type="button"
                        aria-pressed={channelFilter === ch.key}
                        onClick={() => setChannelFilter(ch.key)}
                        className={`min-h-[34px] rounded px-2.5 py-1 text-[11px] font-medium transition-colors sm:min-h-[26px] sm:px-2 sm:py-0.5 ${
                          channelFilter === ch.key
                            ? "bg-zinc-900 text-white"
                            : "text-zinc-600 hover:text-zinc-950"
                        }`}
                      >
                        {ch.label}
                      </button>
                    ))}
                  </div>
                </div>

                {hasActiveFilters ? (
                  <button
                    type="button"
                    onClick={resetFilters}
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-medium text-zinc-700 transition-colors hover:bg-zinc-100 hover:text-zinc-950 sm:min-h-[26px] sm:py-0.5"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Reset filters</span>
                  </button>
                ) : null}
              </>
            ) : null}
          </div>

          <div className="font-mono text-[11px] text-zinc-600 tabular-nums">
            Showing {filteredProducts.length} / {payload.products.length} listings
            {payload.analytics.fxDate ? ` · FX ${payload.analytics.fxDate}` : ""}
          </div>
        </div>
      ) : null}

      {/* Live Run Progress Banner */}
      <LiveRunBanner
        runId={status.id}
        initialStatus={status}
        onCompleted={() => router.refresh()}
      />

      {payload ? (
        <Tabs value={activeTab} onValueChange={setActiveTab} className="space-y-4">
          <div className="relative border-b border-zinc-200">
            <div className="overflow-x-auto overflow-y-hidden pr-6 sm:pr-0">
              <TabsList variant="line" className="h-10 gap-4 bg-transparent p-0 sm:h-9">
                <TabsTrigger value="overview" className="min-h-[38px] px-1.5 text-xs sm:min-h-[32px] sm:px-1">
                  Overview
                </TabsTrigger>
                <TabsTrigger value="products" className="min-h-[38px] px-1.5 text-xs sm:min-h-[32px] sm:px-1">
                  <span>Products &amp; Competitors</span>
                  <span className="ml-1 rounded bg-zinc-100 px-1.5 py-0.2 font-mono text-[10px] text-zinc-600 tabular-nums">
                    {filteredProducts.length}
                  </span>
                </TabsTrigger>
                <TabsTrigger value="voc" className="min-h-[38px] px-1.5 text-xs sm:min-h-[32px] sm:px-1">
                  <span>Voice of Customer &amp; Social</span>
                  <span className="ml-1 rounded bg-zinc-100 px-1.5 py-0.2 font-mono text-[10px] text-zinc-600 tabular-nums">
                    {payload.painPoints.length + payload.socialSignals.length}
                  </span>
                </TabsTrigger>
                <TabsTrigger value="marketing" className="min-h-[38px] px-1.5 text-xs sm:min-h-[32px] sm:px-1">
                  Marketing &amp; Sales
                </TabsTrigger>
                <TabsTrigger value="blueprint" className="min-h-[38px] px-1.5 text-xs sm:min-h-[32px] sm:px-1">
                  Build Blueprint &amp; Margin Sandbox
                </TabsTrigger>
              </TabsList>
            </div>
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-zinc-50 to-transparent sm:hidden"
            />
          </div>

          <TabsContent value="overview" className="mt-0">
            <OverviewView
              run={payload}
              filteredProducts={filteredProducts}
              displayCurrency={displayCurrency}
              taxMode={taxMode}
              hasActiveFilters={hasActiveFilters}
              onResetFilters={resetFilters}
              onInspectProvenance={setProvenanceTarget}
            />
          </TabsContent>

          <TabsContent value="products" className="mt-0">
            <ProductsTableView
              products={filteredProducts}
              displayCurrency={displayCurrency}
              taxMode={taxMode}
              fxRatesEur={payload.analytics.fxRatesEur}
              hasActiveGlobalFilters={hasActiveFilters}
              onResetGlobalFilters={resetFilters}
              onInspectProvenance={setProvenanceTarget}
            />
          </TabsContent>

          <TabsContent value="voc" className="mt-0">
            <VocSocialView
              painPoints={payload.painPoints}
              socialSignals={payload.socialSignals}
              onInspectProvenance={setProvenanceTarget}
            />
          </TabsContent>

          <TabsContent value="marketing" className="mt-0">
            <MarketingSalesView
              gtm={payload.gtm}
              onInspectProvenance={setProvenanceTarget}
            />
          </TabsContent>

          <TabsContent value="blueprint" className="mt-0">
            <BlueprintSandboxView
              blueprint={payload.blueprint}
              scrapedMedianPriceUsd={payload.analytics.medianPrice}
              fxRatesEur={payload.analytics.fxRatesEur}
              productType={payload.productType}
              displayCurrency={displayCurrency}
              onInspectProvenance={setProvenanceTarget}
            />
          </TabsContent>
        </Tabs>
      ) : (
        <div className="rounded-lg border border-zinc-200 bg-white p-10 text-center">
          <p className="text-sm font-medium text-zinc-900">
            Pipeline in progress
          </p>
          <p className="mt-1 text-xs text-zinc-500">
            This page polls status every 2 seconds and will render all 5 intelligence views automatically once validation completes.
          </p>
        </div>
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
