"use client";

import { useState } from "react";
import { AlertCircle, Check, Copy } from "lucide-react";
import {
  CartesianGrid,
  Cell,
  LabelList,
  ReferenceLine,
  Scatter,
  ScatterChart,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { DataIntegrityBadge } from "@/components/DataIntegrityBadge";
import type { ProvenanceTarget } from "@/components/ProvenanceSheet";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { ChartContainer } from "@/components/ui/chart";
import type { GtmStrategy, PositioningPoint } from "@/lib/schema";

interface MarketingSalesViewProps {
  gtm: GtmStrategy;
  onInspectProvenance: (target: ProvenanceTarget) => void;
}

export function MarketingSalesView({
  gtm,
  onInspectProvenance,
}: MarketingSalesViewProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copyErrorId, setCopyErrorId] = useState<string | null>(null);
  const [liveStatus, setLiveStatus] = useState<string>("");

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyErrorId(null);
      setCopiedId(id);
      setLiveStatus("Copied ad hook to clipboard");
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      setCopyErrorId(id);
      setLiveStatus("Clipboard unavailable; please select and copy the hook text manually");
      setTimeout(() => setCopyErrorId((prev) => (prev === id ? null : prev)), 2500);
    }
  };

  return (
    <div className="space-y-5">
      <div role="status" aria-live="polite" className="sr-only">
        {liveStatus}
      </div>
      {/* Ad Hook Swipe File */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-zinc-950">
              Ad Hook Swipe File
            </h2>
            <p className="text-xs text-zinc-500">
              Evidence-backed opening hooks mapped directly to top buyer pain points
            </p>
          </div>
          <span className="font-mono text-xs text-zinc-500 tabular-nums">
            {gtm.adHooks.length} angles
          </span>
        </div>

        {gtm.adHooks.length === 0 ? (
          <div className="rounded-lg border border-zinc-200 bg-white p-6 text-center text-xs text-zinc-500">
            No ad hooks generated for this run.
          </div>
        ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {gtm.adHooks.map((hook) => (
            <Card key={hook.id} className="flex flex-col border-zinc-200 shadow-none">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <Badge
                    variant="outline"
                    className="border-zinc-200 bg-zinc-50 font-mono text-[10px] text-zinc-700"
                  >
                    {hook.channel} · {hook.format}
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
                <CardTitle className="mt-1.5 text-sm font-semibold text-zinc-950">
                  {hook.angleName}
                </CardTitle>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col justify-between space-y-3">
                <p className="rounded-md border border-zinc-200 bg-zinc-50 p-3 text-xs leading-relaxed text-zinc-900">
                  &ldquo;{hook.hookText}&rdquo;
                </p>
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate text-[11px] text-zinc-500">
                    Pain: {hook.targetPainPoint}
                  </span>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() => handleCopy(hook.id, hook.hookText)}
                    className="h-8 shrink-0 gap-1 border-zinc-200 px-2.5 text-[11px]"
                  >
                    {copiedId === hook.id ? (
                      <>
                        <Check className="h-3 w-3 text-emerald-600" />
                        <span>Copied</span>
                      </>
                    ) : copyErrorId === hook.id ? (
                      <>
                        <AlertCircle className="h-3 w-3 text-red-600" />
                        <span>Copy failed</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3 w-3" />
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
      </div>

      {/* Positioning Matrix & Pricing Tiers */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        <Card className="border-zinc-200 shadow-none lg:col-span-7">
          <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
            <div>
              <CardTitle className="text-sm font-semibold text-zinc-950">
                Competitive Positioning Matrix
              </CardTitle>
              <p className="text-xs text-zinc-500">
                X: {gtm.positioningMatrix.xAxisLabel} · Y: {gtm.positioningMatrix.yAxisLabel}
              </p>
            </div>
            <DataIntegrityBadge
              dataType="estimated"
              confidence="medium"
              onClick={() =>
                onInspectProvenance({
                  title: "Competitive Positioning Matrix",
                  subtitle: `${gtm.positioningMatrix.points.length} mapped positions`,
                  provenance: {
                    dataType: "estimated",
                    confidence: "medium",
                    methodology:
                      "Synthesized 0–100 positioning scores grounded in scraped product specs, review ratings, and VoC complaint themes.",
                    sourceUrls: [],
                    quotes: [],
                  },
                })
              }
            />
          </CardHeader>
          <CardContent>
            <ChartContainer
              config={{
                xScore: { label: gtm.positioningMatrix.xAxisLabel, color: "#2563eb" },
              }}
              className="h-[280px] w-full"
              aria-label={`Competitive positioning matrix: ${gtm.positioningMatrix.xAxisLabel} vs ${gtm.positioningMatrix.yAxisLabel}`}
            >
              <ScatterChart margin={{ top: 20, right: 24, left: -12, bottom: 8 }}>
                <CartesianGrid stroke="#e4e4e7" strokeDasharray="3 3" />
                <XAxis
                  type="number"
                  dataKey="xScore"
                  name={gtm.positioningMatrix.xAxisLabel}
                  domain={[0, 100]}
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                />
                <YAxis
                  type="number"
                  dataKey="yScore"
                  name={gtm.positioningMatrix.yAxisLabel}
                  domain={[0, 100]}
                  tickLine={false}
                  axisLine={false}
                  fontSize={11}
                />
                <ReferenceLine x={50} stroke="#a1a1aa" strokeDasharray="4 4" />
                <ReferenceLine y={50} stroke="#a1a1aa" strokeDasharray="4 4" />
                <Tooltip
                  content={({ active, payload }) => {
                    if (!active || !payload?.length) return null;
                    const pt = payload[0].payload as PositioningPoint;
                    return (
                      <div className="max-w-[240px] rounded-md border border-zinc-200 bg-white p-2.5 text-xs shadow-sm">
                        <div className="font-semibold text-zinc-950">{pt.name}</div>
                        <div className="mt-1 font-mono text-[11px] text-zinc-500 tabular-nums">
                          X: {pt.xScore} · Y: {pt.yScore}
                        </div>
                        <p className="mt-1 text-[11px] leading-snug text-zinc-700">
                          {pt.note}
                        </p>
                      </div>
                    );
                  }}
                />
                <Scatter data={gtm.positioningMatrix.points}>
                  <LabelList
                    dataKey="name"
                    position="top"
                    offset={8}
                    fontSize={10}
                    fill="#3f3f46"
                  />
                  {gtm.positioningMatrix.points.map((pt) => (
                    <Cell
                      key={pt.name}
                      fill={pt.isRecommendedWhiteSpace ? "#2563eb" : "#27272a"}
                      r={pt.isRecommendedWhiteSpace ? 8 : 6}
                    />
                  ))}
                </Scatter>
              </ScatterChart>
            </ChartContainer>

            <div className="mt-2 flex flex-wrap items-center gap-4 text-[11px] text-zinc-600">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-zinc-800" />
                <span>Existing Competitor</span>
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-full bg-blue-600" />
                <span>Recommended White Space</span>
              </span>
            </div>

            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
              {gtm.positioningMatrix.points.map((pt) => (
                <div
                  key={pt.name}
                  className={`rounded-md border px-3 py-2 text-xs ${
                    pt.isRecommendedWhiteSpace
                      ? "border-blue-200 bg-blue-50/60"
                      : "border-zinc-200 bg-zinc-50/50"
                  }`}
                >
                  <div className="flex items-center justify-between font-medium text-zinc-950">
                    <span>{pt.name}</span>
                    <span className="font-mono text-[11px] text-zinc-500 tabular-nums">
                      ({pt.xScore}, {pt.yScore})
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] text-zinc-600">{pt.note}</p>
                </div>
              ))}
            </div>
          </CardContent>
        </Card>

        {/* Pricing Tier Analysis */}
        <Card className="border-zinc-200 shadow-none lg:col-span-5">
          <CardHeader className="flex flex-row items-start justify-between gap-2 pb-2">
            <div>
              <CardTitle className="text-sm font-semibold text-zinc-950">
                Pricing Tier Analysis
              </CardTitle>
              <p className="text-xs text-zinc-500">
                Listing distribution and feature gaps across price bands
              </p>
            </div>
            <DataIntegrityBadge
              dataType="estimated"
              confidence="medium"
              onClick={() =>
                onInspectProvenance({
                  title: "Pricing Tier Analysis",
                  subtitle: `${gtm.pricingTiers.length} price tiers`,
                  provenance: {
                    dataType: "estimated",
                    confidence: "medium",
                    methodology:
                      "Listing share percentages and feature gaps grouped by observed price bands across scraped marketplaces and DTC storefronts.",
                    sourceUrls: [],
                    quotes: [],
                  },
                })
              }
            />
          </CardHeader>
          <CardContent className="space-y-3">
            {gtm.pricingTiers.map((tier) => (
              <div
                key={tier.tierName}
                className="space-y-2 rounded-md border border-zinc-200 bg-zinc-50/50 p-3"
              >
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-zinc-950">
                      {tier.tierName}
                    </div>
                    <div className="font-mono text-[11px] text-zinc-600 tabular-nums">
                      {tier.priceRangeLabel}
                    </div>
                  </div>
                  <span className="rounded border border-zinc-200 bg-white px-2 py-0.5 font-mono text-xs font-medium text-zinc-900 tabular-nums">
                    {tier.sharePercent.toFixed(1)}%
                  </span>
                </div>
                <ul className="space-y-0.5 text-[11px] text-zinc-600">
                  {tier.typicalFeatures.map((feat) => (
                    <li key={feat}>• {feat}</li>
                  ))}
                </ul>
                <div className="border-t border-zinc-200/80 pt-1.5 text-[11px] text-zinc-800">
                  <span className="font-medium text-blue-700">Gap: </span>
                  {tier.gapOpportunity}
                </div>
              </div>
            ))}
          </CardContent>
        </Card>
      </div>

      {/* SEO Keyword Clusters */}
      <Card className="border-zinc-200 shadow-none">
        <CardHeader className="flex flex-row items-center justify-between pb-3">
          <div>
            <CardTitle className="text-sm font-semibold text-zinc-950">
              SEO Keyword Clusters
            </CardTitle>
            <p className="text-xs text-zinc-500">
              Search intent groupings with modeled monthly demand bands
            </p>
          </div>
          <span className="font-mono text-xs text-zinc-500 tabular-nums">
            {gtm.seoClusters.length} clusters
          </span>
        </CardHeader>
        <CardContent>
          {gtm.seoClusters.length === 0 ? (
            <div className="py-6 text-center text-xs text-zinc-500">
              No SEO keyword clusters generated for this run.
            </div>
          ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-y border-zinc-200 bg-zinc-50 text-[11px] font-medium uppercase tracking-wider text-zinc-500">
                  <th className="px-3 py-2">Cluster &amp; Angle</th>
                  <th className="px-3 py-2">Primary Keyword</th>
                  <th className="px-3 py-2">Intent</th>
                  <th className="px-3 py-2 text-right">Est. Vol/Mo</th>
                  <th className="px-3 py-2">Competition</th>
                  <th className="px-3 py-2 text-right">Provenance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {gtm.seoClusters.map((seo) => (
                  <tr key={seo.id} className="hover:bg-zinc-50/70">
                    <td className="max-w-[320px] px-3 py-2.5 align-top">
                      <div className="font-medium text-zinc-950">
                        {seo.clusterName}
                      </div>
                      <div className="mt-0.5 text-[11px] text-zinc-500">
                        {seo.contentAngle}
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-1">
                        {seo.secondaryKeywords.map((kw) => (
                          <span
                            key={kw}
                            className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-[10px] text-zinc-600"
                          >
                            {kw}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-3 py-2.5 align-top font-mono text-zinc-800">
                      {seo.primaryKeyword}
                    </td>
                    <td className="px-3 py-2.5 align-top">
                      <Badge
                        variant="outline"
                        className="border-zinc-200 bg-white font-normal capitalize text-zinc-700"
                      >
                        {seo.intent}
                      </Badge>
                    </td>
                    <td className="px-3 py-2.5 align-top text-right font-mono text-zinc-900 tabular-nums">
                      {seo.estimatedMonthlyVolume.toLocaleString()}
                    </td>
                    <td className="px-3 py-2.5 align-top capitalize text-zinc-700">
                      {seo.competitionSignal}
                    </td>
                    <td className="px-3 py-2.5 align-top text-right">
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
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
