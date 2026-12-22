"use client";

import { useState } from "react";
import {
  Check,
  Clock,
  Copy,
  ExternalLink,
  Megaphone,
  Play,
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
import type { AdIntel } from "@/lib/schema";

interface CompetitorAdsSectionProps {
  adIntel?: AdIntel;
  runId?: string;
  onInspectProvenance: (target: ProvenanceTarget) => void;
}

const PLATFORM_LABELS: Record<string, string> = {
  meta_ad_library: "Meta Ad Library",
  google_ads_transparency: "Google Ads",
  tiktok_creative_center: "TikTok Ads",
  youtube_ad_hook: "YouTube Hook",
};

const AUDIT_STATUS_STYLE: Record<string, string> = {
  ok: "border-emerald-200 bg-emerald-50 text-emerald-800",
  empty: "bg-muted/60 text-muted-foreground",
  blocked: "border-amber-300 bg-amber-50/70 text-amber-800",
  error: "border-destructive/30 bg-destructive/10 text-destructive",
};

export function CompetitorAdsSection({
  adIntel,
  runId,
  onInspectProvenance,
}: CompetitorAdsSectionProps) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      // Ignore clipboard error
    }
  };

  const metaAds = adIntel?.ads.filter((a) => a.platform === "meta_ad_library") ?? [];
  const ytHooks = adIntel?.ads.filter((a) => a.platform === "youtube_ad_hook") ?? [];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold tracking-tight text-foreground">
            Competitor Paid Ads &amp; Hooks
          </h2>
          <p className="text-xs text-muted-foreground">
            Public Meta Ad Library active creatives ranked by longevity and direct Google Ads Transparency links
          </p>
        </div>
        {adIntel ? (
          <DataIntegrityBadge
            dataType={adIntel.provenance.dataType}
            confidence={adIntel.provenance.confidence}
            onClick={() =>
              onInspectProvenance({
                title: "Competitor Ad Library & Hook Benchmarks",
                subtitle: `${metaAds.length} Meta ads · ${ytHooks.length} YouTube hooks · ${adIntel.brandsChecked.length} brands audited`,
                provenance: adIntel.provenance,
              })
            }
          />
        ) : null}
      </div>

      {!adIntel ? (
        <Card className="border-dashed shadow-none">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-sm font-semibold text-foreground">
              <Megaphone className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
              <span>Competitor Ad Library Snapshot</span>
            </CardTitle>
            <CardDescription className="text-xs">
              Run the ad collector to audit top brands on Meta Ad Library, pull verified YouTube hook benchmarks, generate Google Ads Transparency links, and baseline <span className="font-mono">product_snapshots</span>.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <code className="block overflow-x-auto rounded-md border border-border bg-muted/60 px-3 py-2 font-mono text-[11px] text-foreground">
              npx tsx scripts/scrape_ads.ts --runId &quot;{runId ?? "<runId>"}&quot; --commit true
            </code>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          {/* Active Ads & Verified Video Hooks */}
          <Card className="shadow-none lg:col-span-7">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-foreground">
                Verified Creative &amp; Hook Benchmarks
              </CardTitle>
              <CardDescription className="text-xs">
                {metaAds.length > 0
                  ? `${metaAds.length} live Meta ads (sorted by longevity) + ${ytHooks.length} top YouTube hooks`
                  : `${ytHooks.length} verified high-engagement YouTube hooks (Meta Ad Library gated or empty)`}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {adIntel.ads.length === 0 ? (
                <div className="rounded-md border border-dashed border-border bg-muted/30 px-4 py-6 text-center text-xs text-muted-foreground">
                  No active ads captured automatically. Use the 1-click Meta &amp; Google Ads Transparency links on the right to audit competitors directly.
                </div>
              ) : (
                adIntel.ads.slice(0, 8).map((ad) => (
                  <div
                    key={ad.id}
                    className="space-y-2 rounded-md border border-border bg-muted/30 p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Badge variant="outline" className="bg-card text-[10px] font-medium">
                          {PLATFORM_LABELS[ad.platform] ?? ad.platform}
                        </Badge>
                        <span className="font-semibold text-foreground">{ad.brand}</span>
                        <Badge variant="secondary" className="h-4 px-1.5 py-0 text-[10px] capitalize">
                          {ad.format}
                        </Badge>
                        {ad.daysActive !== null ? (
                          <Badge
                            variant="outline"
                            className="border-emerald-200 bg-emerald-50 font-mono text-[10px] text-emerald-800"
                          >
                            <Clock className="mr-1 h-2.5 w-2.5" aria-hidden="true" />
                            {ad.daysActive}d active
                          </Badge>
                        ) : null}
                        {ad.engagementCount !== null && ad.engagementCount > 0 ? (
                          <Badge variant="outline" className="font-mono text-[10px] tabular-nums">
                            <Play className="mr-1 h-2.5 w-2.5" aria-hidden="true" />
                            {ad.engagementCount.toLocaleString()} views
                          </Badge>
                        ) : null}
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="xs"
                          onClick={() => handleCopy(ad.id, ad.copyText)}
                          className="h-6 px-2 text-[11px]"
                        >
                          {copiedId === ad.id ? (
                            <Check className="h-3 w-3 text-emerald-700" aria-hidden="true" />
                          ) : (
                            <Copy className="h-3 w-3" aria-hidden="true" />
                          )}
                        </Button>
                        <Button
                          variant="ghost"
                          size="xs"
                          nativeButton={false}
                          render={
                            <a href={ad.adLibraryUrl} target="_blank" rel="noreferrer" />
                          }
                          className="h-6 px-2 text-[11px]"
                        >
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                    <p className="leading-relaxed text-foreground/90">&ldquo;{ad.copyText}&rdquo;</p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          {/* 1-Click Competitor Paid-Ad Audit Matrix */}
          <Card className="shadow-none lg:col-span-5">
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-semibold text-foreground">
                Competitor Paid-Ad Audit Matrix
              </CardTitle>
              <CardDescription className="text-xs">
                Direct transparency links for every top competitor brand &amp; DTC domain
              </CardDescription>
            </CardHeader>
            <CardContent>
              {adIntel.brandsChecked.length === 0 ? (
                <div className="py-6 text-center text-xs text-muted-foreground">
                  No competitor brands selected for ad audit.
                </div>
              ) : (
                <div className="space-y-2">
                  {adIntel.brandsChecked.map((b) => (
                    <div
                      key={`${b.brand}-${b.domain}`}
                      className="flex flex-col gap-2 rounded-md border border-border bg-muted/30 p-2.5 text-xs"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <div className="truncate font-semibold text-foreground">{b.brand}</div>
                          <div className="truncate font-mono text-[10px] text-muted-foreground">
                            {b.domain} · {b.regionCode}
                          </div>
                        </div>
                        <Badge
                          variant="outline"
                          className={`text-[10px] capitalize ${AUDIT_STATUS_STYLE[b.status] ?? ""}`}
                        >
                          {b.status === "ok"
                            ? `${b.activeAdsFound} active`
                            : b.status === "blocked"
                              ? "Gated"
                              : b.status}
                        </Badge>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          variant="outline"
                          size="xs"
                          nativeButton={false}
                          render={
                            <a href={b.metaAdLibraryUrl} target="_blank" rel="noreferrer" />
                          }
                          className="h-7 gap-1 bg-card text-[11px]"
                        >
                          <span>Meta Ad Library</span>
                          <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                        </Button>
                        <Button
                          variant="outline"
                          size="xs"
                          nativeButton={false}
                          render={
                            <a
                              href={b.googleAdsTransparencyUrl}
                              target="_blank"
                              rel="noreferrer"
                            />
                          }
                          className="h-7 gap-1 bg-card text-[11px]"
                        >
                          <span>Google Ads</span>
                          <ExternalLink className="h-2.5 w-2.5" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </section>
  );
}
