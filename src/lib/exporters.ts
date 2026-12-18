import type { MarketRunPayload, ProductItem } from "./schema";
import { safeExternalHref } from "./utils";

const CSV_FORMULA_PREFIX = /^[=+\-@\t\r]/;

function escapeCsvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let str = String(value);
  if (typeof value === "string" && CSV_FORMULA_PREFIX.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replaceAll('"', '""')}"`;
  }
  return str;
}

function sanitizeMdInline(value: string | null | undefined): string {
  if (!value) return "";
  return String(value)
    .replace(/[\r\n]+/g, " ")
    .replace(/([\\`*_{}[\]()#<>|])/g, "\\$1")
    .trim();
}

export function productsToCsv(products: ProductItem[]): string {
  const headers = [
    "id",
    "title",
    "brand",
    "platform",
    "price",
    "currency",
    "native_price",
    "native_currency",
    "region_code",
    "country_code",
    "channel_type",
    "cms_platform",
    "gtin_ean",
    "vat_included",
    "vat_rate",
    "net_price_eur",
    "gross_price_eur",
    "tracking_pixels",
    "meta_ad_library_url",
    "rating",
    "review_count",
    "review_velocity_monthly",
    "pricing_model",
    "fulfillment_or_delivery",
    "specs",
    "data_type",
    "confidence",
    "url",
    "scraped_at",
  ];

  const rows = products.map((p) =>
    [
      p.id,
      p.title,
      p.brand,
      p.platform,
      p.price.toFixed(2),
      p.currency,
      p.nativePrice !== undefined ? p.nativePrice.toFixed(2) : "",
      p.nativeCurrency ?? "",
      p.regionCode,
      p.countryCode,
      p.channelType,
      p.cmsPlatform ?? "",
      p.gtinEan ?? "",
      p.vatIncluded ? "true" : "false",
      p.vatRate.toFixed(2),
      p.netPriceEur !== undefined ? p.netPriceEur.toFixed(2) : "",
      p.grossPriceEur !== undefined ? p.grossPriceEur.toFixed(2) : "",
      (p.trackingPixels ?? []).join(" | "),
      p.metaAdLibraryUrl ?? "",
      p.rating !== null ? p.rating.toFixed(2) : "",
      p.reviewCount,
      p.reviewVelocityMonthly !== null ? p.reviewVelocityMonthly : "",
      p.pricingModel,
      p.fulfillmentOrDelivery,
      p.specs.join(" | "),
      p.dataType,
      p.confidence,
      p.url,
      p.scrapedAt,
    ]
      .map(escapeCsvCell)
      .join(",")
  );

  return [headers.join(","), ...rows].join("\n");
}

function usd(n: number): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: n >= 1000 ? 0 : 2,
  }).format(n);
}

export function runPayloadToMarkdown(run: MarketRunPayload): string {
  const { analytics, blueprint, gtm } = run;
  const painOnly = run.painPoints.filter((p) => p.kind === "pain_point");
  const featureRequests = run.painPoints.filter((p) => p.kind === "feature_request");

  const lines: string[] = [
    `# MarketQuarry Report: ${sanitizeMdInline(run.query)}`,
    ``,
    `- **Run ID:** \`${sanitizeMdInline(run.id)}\``,
    `- **Slug:** \`${sanitizeMdInline(run.slug)}\``,
    `- **Category:** ${run.productType === "physical" ? "Physical Product" : "Digital / SaaS"}`,
    `- **Generated:** ${run.completedAt ?? run.updatedAt}`,
    ``,
    `## 1. Market Overview (Verified Stats & Modeled Bands)`,
    ``,
    `| Metric | Value | Integrity |`,
    `| --- | ---: | --- |`,
    `| Sampled Listings | ${analytics.sampleCount} | Verified |`,
    `| Median Price | ${usd(analytics.medianPrice)} | Verified |`,
    `| Price IQR (P25–P75) | ${usd(analytics.p25Price)} – ${usd(analytics.p75Price)} | Verified |`,
    `| Price Range (Min–Max) | ${usd(analytics.minPrice)} – ${usd(analytics.maxPrice)} | Verified |`,
    `| Review-Weighted Rating | ${analytics.weightedRating.toFixed(2)} / 5.0 | Verified |`,
    `| Total Reviews | ${analytics.totalReviews.toLocaleString()} | Verified |`,
    `| Saturation Score | ${analytics.saturationScore} / 100 (${analytics.saturationLabel}) | Estimated (${analytics.saturationProvenance.confidence}) |`,
    `| Top-3 Brand Share / HHI | ${analytics.top3BrandSharePercent}% / ${analytics.hhiConcentration} | Verified Proxy |`,
    `| Sampled Cohort Monthly Revenue Band | ${usd(analytics.estimatedMarketRevenue.monthlyLowUsd)} – ${usd(analytics.estimatedMarketRevenue.monthlyHighUsd)} (mid ${usd(analytics.estimatedMarketRevenue.monthlyMidUsd)}) | Estimated (${analytics.estimatedMarketRevenue.provenance.confidence}) |`,
    ``,
    `> Revenue Formula: \`${analytics.estimatedMarketRevenue.provenance.formula ?? ""}\``,
    ``,
    `## 2. Top Competitors (${run.products.length} scraped)`,
    ``,
    `| Product | Brand | Platform | Price | Rating | Reviews | URL |`,
    `| --- | --- | --- | ---: | ---: | ---: | --- |`,
    ...run.products.map(
      (p) =>
        `| ${sanitizeMdInline(p.title)} | ${sanitizeMdInline(p.brand)} | ${p.platform} | ${usd(p.price)} | ${p.rating !== null ? p.rating.toFixed(1) : "—"} | ${p.reviewCount.toLocaleString()} | ${safeExternalHref(p.url) ?? "—"} |`
    ),
    ``,
    `## 3. Voice of Customer`,
    ``,
    `### Ranked Buyer Pain Points`,
    ...painOnly.flatMap((pp) => [
      ``,
      `#### #${pp.rank} ${sanitizeMdInline(pp.theme)} (${pp.severity.toUpperCase()} · ${pp.sharePercent}% share · ${pp.mentionCount} mentions)`,
      `${sanitizeMdInline(pp.summary)}`,
      ...pp.quotes.map((q) => `- "${sanitizeMdInline(q.quote)}" — *${sanitizeMdInline(q.author)}* (${q.platform}: ${safeExternalHref(q.url) ?? "—"})`),
    ]),
    ``,
    `### Unmet Feature Requests`,
    ...featureRequests.flatMap((fr) => [
      `- **#${fr.rank} ${sanitizeMdInline(fr.theme)}** (${fr.mentionCount} signals): ${sanitizeMdInline(fr.summary)}`,
    ]),
    ``,
    `## 4. Marketing & Sales Angles`,
    ``,
    `### Ad Hook Swipe File`,
    ...gtm.adHooks.map(
      (h) => `- **${sanitizeMdInline(h.angleName)}** (${h.channel}, ${h.format}): "${sanitizeMdInline(h.hookText)}"`
    ),
    ``,
    `### SEO Keyword Clusters`,
    `| Cluster | Primary Keyword | Intent | Est. Monthly Vol | Competition |`,
    `| --- | --- | --- | ---: | --- |`,
    ...gtm.seoClusters.map(
      (s) =>
        `| ${sanitizeMdInline(s.clusterName)} | \`${sanitizeMdInline(s.primaryKeyword)}\` | ${s.intent} | ${s.estimatedMonthlyVolume.toLocaleString()} | ${s.competitionSignal} |`
    ),
    ``,
    `## 5. Build vs. Beat Blueprint`,
    ``,
    `- **Core Thesis:** ${sanitizeMdInline(blueprint.coreThesis)}`,
    `- **Target Segment:** ${sanitizeMdInline(blueprint.targetSegment)}`,
    `- **Recommended Price:** ${usd(blueprint.recommendedPriceUsd)} — ${sanitizeMdInline(blueprint.pricingJustification)}`,
    `- **Moat Strategy:** ${sanitizeMdInline(blueprint.moatStrategy)}`,
    ``,
    `### Must-Have Features`,
    ...blueprint.mustHaveFeatures.map(
      (f) => `- **[${f.priority.toUpperCase()}] ${sanitizeMdInline(f.title)}** (Addresses: ${sanitizeMdInline(f.addressesPainPoint)}) — ${sanitizeMdInline(f.rationale)}`
    ),
    ``,
    `### Pitfalls to Avoid`,
    ...blueprint.avoidPitfalls.map((p) => `- ${sanitizeMdInline(p)}`),
  ];

  return lines.join("\n");
}

export function triggerBrowserDownload(
  filename: string,
  content: string,
  mimeType: string
) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
