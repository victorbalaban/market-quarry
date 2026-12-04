"use client";

import { useMemo, useState } from "react";
import { ExternalLink, MessageSquare, Sparkles } from "lucide-react";
import { DataIntegrityBadge } from "@/components/DataIntegrityBadge";
import type { ProvenanceTarget } from "@/components/ProvenanceSheet";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { PainPointItem, SocialSignalItem } from "@/lib/schema";

interface VocSocialViewProps {
  painPoints: PainPointItem[];
  socialSignals: SocialSignalItem[];
  onInspectProvenance: (target: ProvenanceTarget) => void;
}

const SEVERITY_STYLE: Record<PainPointItem["severity"], string> = {
  critical: "border-red-200 bg-red-50 text-red-700",
  high: "border-zinc-300 bg-zinc-100 text-zinc-900",
  medium: "border-zinc-200 bg-zinc-50 text-zinc-600",
};

export function VocSocialView({
  painPoints,
  socialSignals,
  onInspectProvenance,
}: VocSocialViewProps) {
  const [socialPlatform, setSocialPlatform] = useState<string>("all");
  const [expandedPains, setExpandedPains] = useState<Record<string, boolean>>({});

  const rankedPains = useMemo(
    () =>
      painPoints
        .filter((p) => p.kind === "pain_point")
        .sort((a, b) => a.rank - b.rank),
    [painPoints]
  );

  const featureRequests = useMemo(
    () =>
      painPoints
        .filter((p) => p.kind === "feature_request")
        .sort((a, b) => a.rank - b.rank),
    [painPoints]
  );

  const platformCounts = useMemo(() => {
    const counts: Record<string, number> = {
      all: socialSignals.length,
      youtube: 0,
      reddit: 0,
      tiktok: 0,
    };
    for (const s of socialSignals) {
      counts[s.platform] = (counts[s.platform] ?? 0) + 1;
    }
    return counts;
  }, [socialSignals]);

  const filteredSocial = useMemo(() => {
    if (socialPlatform === "all") return socialSignals;
    return socialSignals.filter((s) => s.platform === socialPlatform);
  }, [socialSignals, socialPlatform]);

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
        {/* Ranked Buyer Pain Points */}
        <div className="space-y-3 lg:col-span-7">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-zinc-950">
                Ranked Buyer Pain Points
              </h2>
              <p className="text-xs text-zinc-500">
                Ordered by recurring complaint share across reviews and forum threads
              </p>
            </div>
            <span className="font-mono text-xs text-zinc-500 tabular-nums">
              {rankedPains.length} themes
            </span>
          </div>

          <div className="space-y-3">
            {rankedPains.length === 0 ? (
              <div className="rounded-lg border border-zinc-200 bg-white p-6 text-center text-xs text-zinc-500">
                No buyer pain points recorded for this run.
              </div>
            ) : null}
            {rankedPains.map((pp) => {
              const isExpanded = Boolean(expandedPains[pp.id]);
              const visibleQuotes = isExpanded ? pp.quotes : pp.quotes.slice(0, 2);
              const hiddenCount = pp.quotes.length - 2;
              return (
              <Card key={pp.id} className="border-zinc-200 shadow-none">
                <CardHeader className="pb-2">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="inline-flex h-5 w-5 items-center justify-center rounded border border-zinc-200 bg-zinc-50 font-mono text-[11px] font-semibold text-zinc-800 tabular-nums">
                        {pp.rank}
                      </span>
                      <CardTitle className="text-sm font-semibold text-zinc-950">
                        {pp.theme}
                      </CardTitle>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Badge
                        variant="outline"
                        className={`text-[10px] font-medium uppercase ${SEVERITY_STYLE[pp.severity]}`}
                      >
                        {pp.severity}
                      </Badge>
                      <DataIntegrityBadge
                        dataType={pp.provenance.dataType}
                        confidence={pp.provenance.confidence}
                        onClick={() =>
                          onInspectProvenance({
                            title: `Pain Point #${pp.rank}: ${pp.theme}`,
                            subtitle: `${pp.mentionCount} mentions (${pp.sharePercent}% share)`,
                            provenance: {
                              ...pp.provenance,
                              quotes: pp.quotes,
                            },
                          })
                        }
                      />
                    </div>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-zinc-100">
                      <div
                        className="h-full bg-zinc-900"
                        style={{ width: `${Math.min(100, pp.sharePercent)}%` }}
                      />
                    </div>
                    <span className="font-mono text-xs text-zinc-600 tabular-nums">
                      {pp.sharePercent.toFixed(1)}% · {pp.mentionCount} mentions
                    </span>
                  </div>

                  <p className="text-xs leading-relaxed text-zinc-700">
                    {pp.summary}
                  </p>

                  <div className="space-y-2">
                    {visibleQuotes.map((q, idx) => (
                      <blockquote
                        key={`${pp.id}-q-${idx}`}
                        className="rounded-md border border-zinc-200 bg-zinc-50/70 px-3 py-2 text-xs"
                      >
                        <p className="text-zinc-800">&ldquo;{q.quote}&rdquo;</p>
                        <footer className="mt-1.5 flex items-center justify-between text-[11px] text-zinc-500">
                          <span>
                            {q.author} · {q.platform}
                            {q.publishedAt ? ` · ${q.publishedAt}` : ""}
                          </span>
                          <a
                            href={q.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                          >
                            <span>Source</span>
                            <ExternalLink className="h-2.5 w-2.5" />
                          </a>
                        </footer>
                      </blockquote>
                    ))}
                    {hiddenCount > 0 ? (
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedPains((prev) => ({
                            ...prev,
                            [pp.id]: !isExpanded,
                          }))
                        }
                        className="text-[11px] font-medium text-blue-600 hover:underline"
                      >
                        {isExpanded
                          ? "Show fewer quotes"
                          : `Show ${hiddenCount} more quote${hiddenCount === 1 ? "" : "s"}`}
                      </button>
                    ) : null}
                  </div>
                </CardContent>
              </Card>
              );
            })}
          </div>
        </div>

        {/* Unmet Feature Requests */}
        <div className="space-y-3 lg:col-span-5">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-zinc-950">
                Unmet Feature Requests
              </h2>
              <p className="text-xs text-zinc-500">
                Explicit buyer pull signals missing in current SKUs
              </p>
            </div>
            <Sparkles className="h-3.5 w-3.5 text-blue-600" />
          </div>

          <div className="space-y-3">
            {featureRequests.length === 0 ? (
              <div className="rounded-lg border border-zinc-200 bg-white p-6 text-center text-xs text-zinc-500">
                No unmet feature requests recorded for this run.
              </div>
            ) : null}
            {featureRequests.map((fr) => (
              <Card key={fr.id} className="border-zinc-200 shadow-none">
                <CardHeader className="pb-2">
                  <div className="flex items-start justify-between gap-2">
                    <CardTitle className="text-sm font-semibold text-zinc-950">
                      #{fr.rank} {fr.theme}
                    </CardTitle>
                    <DataIntegrityBadge
                      dataType={fr.provenance.dataType}
                      confidence={fr.provenance.confidence}
                      onClick={() =>
                        onInspectProvenance({
                          title: `Feature Request: ${fr.theme}`,
                          subtitle: `${fr.mentionCount} demand signals`,
                          provenance: {
                            ...fr.provenance,
                            quotes: fr.quotes,
                          },
                        })
                      }
                    />
                  </div>
                </CardHeader>
                <CardContent className="space-y-2.5">
                  <div className="flex items-center justify-between font-mono text-[11px] text-zinc-500 tabular-nums">
                    <span>Signal share: {fr.sharePercent.toFixed(1)}%</span>
                    <span>{fr.mentionCount} requests</span>
                  </div>
                  <p className="text-xs leading-relaxed text-zinc-700">
                    {fr.summary}
                  </p>
                  {fr.quotes.map((q, idx) => (
                    <blockquote
                      key={`${fr.id}-q-${idx}`}
                      className="rounded-md border border-blue-100 bg-blue-50/40 px-3 py-2 text-xs"
                    >
                      <p className="text-zinc-800">&ldquo;{q.quote}&rdquo;</p>
                      <footer className="mt-1 flex items-center justify-between text-[11px] text-zinc-500">
                        <span>
                          {q.author} · {q.platform}
                        </span>
                        <a
                          href={q.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-blue-600 hover:underline"
                        >
                          <span>Source</span>
                          <ExternalLink className="h-2.5 w-2.5" />
                        </a>
                      </footer>
                    </blockquote>
                  ))}
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      </div>

      {/* Social & Video Evidence Breakdown */}
      <div className="space-y-3 border-t border-zinc-200 pt-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-950">
              YouTube, Reddit &amp; TikTok Breakdown
            </h2>
            <p className="text-xs text-zinc-500">
              Scraped threads, review videos, and high-engagement hook transcripts
            </p>
          </div>
          <div
            role="group"
            aria-label="Filter social signals by platform"
            className="flex flex-wrap items-center gap-1 rounded-md border border-zinc-200 bg-white p-0.5 text-xs"
          >
            {["all", "youtube", "reddit", "tiktok"].map((plat) => (
              <button
                key={plat}
                type="button"
                aria-pressed={socialPlatform === plat}
                onClick={() => setSocialPlatform(plat)}
                className={`min-h-[34px] rounded px-2.5 py-1 text-xs font-medium capitalize transition-colors sm:min-h-[28px] ${
                  socialPlatform === plat
                    ? "bg-zinc-900 text-white"
                    : "text-zinc-600 hover:text-zinc-950"
                }`}
              >
                {plat}{" "}
                <span className="ml-0.5 font-mono text-[10px] opacity-75 tabular-nums">
                  ({platformCounts[plat] ?? 0})
                </span>
              </button>
            ))}
          </div>
        </div>

        {filteredSocial.length === 0 ? (
          <div className="rounded-lg border border-zinc-200 bg-white p-8 text-center text-xs text-zinc-600">
            <p>No {socialPlatform === "all" ? "" : `${socialPlatform} `}social signals found for this run.</p>
            {socialPlatform !== "all" ? (
              <button
                type="button"
                onClick={() => setSocialPlatform("all")}
                className="mt-3 inline-flex h-8 items-center rounded-md bg-zinc-900 px-3 text-xs font-medium text-white hover:bg-zinc-800"
              >
                Show all platforms
              </button>
            ) : null}
          </div>
        ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {filteredSocial.map((sig) => (
            <Card key={sig.id} className="flex flex-col border-zinc-200 shadow-none">
              <CardHeader className="pb-2">
                <div className="flex items-center justify-between gap-2">
                  <Badge
                    variant="outline"
                    className="border-zinc-200 bg-zinc-50 font-mono text-[10px] uppercase text-zinc-700"
                  >
                    {sig.platform}
                  </Badge>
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
                <CardTitle className="mt-1.5 text-sm font-semibold leading-snug text-zinc-950">
                  {sig.title}
                </CardTitle>
                <div className="flex items-center justify-between text-[11px] text-zinc-500 tabular-nums">
                  <span>{sig.author}</span>
                  <span>
                    {sig.engagementCount.toLocaleString()} eng ·{" "}
                    {sig.commentCount.toLocaleString()} cmts
                  </span>
                </div>
              </CardHeader>
              <CardContent className="flex flex-1 flex-col justify-between space-y-3">
                <div className="space-y-2.5">
                  <p className="text-xs leading-relaxed text-zinc-700">
                    {sig.summary}
                  </p>
                  {sig.keyHooks.length > 0 ? (
                    <div className="space-y-1">
                      <div className="text-[10px] font-medium uppercase tracking-wider text-zinc-500">
                        Observed Hooks
                      </div>
                      <ul className="space-y-1">
                        {sig.keyHooks.map((hook, i) => (
                          <li
                            key={i}
                            className="flex items-start gap-1.5 text-xs text-zinc-700"
                          >
                            <MessageSquare className="mt-0.5 h-3 w-3 shrink-0 text-blue-600" />
                            <span>{hook}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>

                <div className="flex items-center justify-between border-t border-zinc-100 pt-2 text-[11px] text-zinc-500">
                  <span className="font-mono">{sig.publishedAt}</span>
                  <a
                    href={sig.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                  >
                    <span>Open Thread</span>
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
        )}
      </div>
    </div>
  );
}
