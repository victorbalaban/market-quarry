import fs from "node:fs";
import path from "node:path";
import { desc, eq, inArray } from "drizzle-orm";
import { getDb } from "./index";
import { gtmAssets, painPoints, productSnapshots, products, runs, socialSignals } from "./schema";
import {
  inferCountryAndRegionFromUrlOrPlatform,
  normalizePriceWithVat,
} from "@/lib/fx-vat";
import {
  AdIntelSchema,
  BuildBlueprintSchema,
  ChannelTypeSchema,
  CmsPlatformSchema,
  GtmStrategySchema,
  HistoricalVelocitySummary,
  MarketAnalyticsSchema,
  MarketRunPayload,
  MarketRunPayloadSchema,
  PainPointItem,
  ProductItem,
  ProductPlatformSchema,
  ProductSnapshotDelta,
  ProductTypeSchema,
  ProvenanceSchema,
  QuoteEvidenceSchema,
  REGION_CODES,
  RegionCode,
  RegionCodeSchema,
  RunStageSchema,
  SalesSignalsSchema,
  SearchIntelSchema,
  ShippingSignalsSchema,
  SocialSignalItem,
  StageHistoryEntrySchema,
} from "@/lib/schema";
import { z } from "zod";

const DEFAULT_REGIONS: RegionCode[] = [...REGION_CODES];
const DEFAULT_REGIONS_JSON = JSON.stringify(REGION_CODES);

function parseStoredRegions(rawJson: string | null | undefined): RegionCode[] {
  try {
    const parsed = JSON.parse(rawJson || DEFAULT_REGIONS_JSON);
    if (!Array.isArray(parsed)) return [...DEFAULT_REGIONS];
    const expanded: string[] = [];
    for (const item of parsed) {
      if (item === "EU") {
        expanded.push("DE", "FR", "IT", "ES");
      } else {
        expanded.push(item);
      }
    }
    const valid = z
      .array(RegionCodeSchema)
      .parse(expanded.filter((r) => (REGION_CODES as readonly string[]).includes(r)));
    return valid.length > 0 ? Array.from(new Set(valid)) : [...DEFAULT_REGIONS];
  } catch {
    return [...DEFAULT_REGIONS];
  }
}

export interface RunSummary {
  id: string;
  slug: string;
  query: string;
  productType: "physical" | "digital_saas";
  regions: RegionCode[];
  status: z.infer<typeof RunStageSchema>;
  progressPercent: number;
  stageMessage: string;
  productCount: number;
  medianPrice: number | null;
  medianNetEur: number | null;
  saturationScore: number | null;
  createdAt: string;
  updatedAt: string;
  completedAt: string | null;
}

export function listRunSummaries(): RunSummary[] {
  const { db } = getDb();
  const rows = db.select().from(runs).orderBy(desc(runs.updatedAt)).all();

  return rows.map((row) => {
    const productRows = db
      .select({ id: products.id })
      .from(products)
      .where(eq(products.runId, row.id))
      .all();

    let medianPrice: number | null = null;
    let medianNetEur: number | null = null;
    let saturationScore: number | null = null;
    if (row.analyticsJson) {
      try {
        const parsed = MarketAnalyticsSchema.parse(JSON.parse(row.analyticsJson));
        medianPrice = parsed.medianPrice;
        medianNetEur = parsed.medianNetEur ?? null;
        saturationScore = parsed.saturationScore;
      } catch {
        // Ignore partial analytics on in-progress runs
      }
    }

    const regions = parseStoredRegions(row.regionsJson);

    return {
      id: row.id,
      slug: row.slug,
      query: row.query,
      productType: ProductTypeSchema.parse(row.productType),
      regions,
      status: RunStageSchema.parse(row.status),
      progressPercent: row.progressPercent,
      stageMessage: row.stageMessage,
      productCount: productRows.length,
      medianPrice,
      medianNetEur,
      saturationScore,
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      completedAt: row.completedAt,
    };
  });
}

export function getRunStatusByIdOrSlug(idOrSlug: string) {
  const { db } = getDb();
  const row =
    db.select().from(runs).where(eq(runs.id, idOrSlug)).get() ??
    db.select().from(runs).where(eq(runs.slug, idOrSlug)).get();

  if (!row) return null;

  const stageHistory = z
    .array(StageHistoryEntrySchema)
    .parse(JSON.parse(row.stageHistoryJson || "[]"));

  const regions = parseStoredRegions(row.regionsJson);

  return {
    id: row.id,
    slug: row.slug,
    query: row.query,
    productType: ProductTypeSchema.parse(row.productType),
    regions,
    includeDtc: Boolean(row.includeDtc ?? true),
    status: RunStageSchema.parse(row.status),
    progressPercent: row.progressPercent,
    stageMessage: row.stageMessage,
    stageHistory,
    updatedAt: row.updatedAt,
    completedAt: row.completedAt,
  };
}

function canonicalSnapshotUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    u.hash = "";
    u.search = "";
    return `${u.origin}${u.pathname.replace(/\/+$/, "")}`.toLowerCase();
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}

export function computeHistoricalVelocityForProducts(
  productList: ProductItem[]
): HistoricalVelocitySummary {
  const { db } = getDb();
  const urls = Array.from(new Set(productList.map((p) => canonicalSnapshotUrl(p.url))));
  if (urls.length === 0) {
    return { totalTrackedUrls: 0, multiSnapshotUrls: 0, deltas: [] };
  }

  const rows = db
    .select()
    .from(productSnapshots)
    .where(inArray(productSnapshots.canonicalUrl, urls.slice(0, 200)))
    .all();

  const byUrl = new Map<string, typeof rows>();
  for (const r of rows) {
    const list = byUrl.get(r.canonicalUrl) ?? [];
    list.push(r);
    byUrl.set(r.canonicalUrl, list);
  }

  const deltas: ProductSnapshotDelta[] = [];
  let multiSnapshotUrls = 0;

  for (const [canonicalUrl, group] of byUrl.entries()) {
    const sorted = [...group].sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
    const first = sorted[0];
    const last = sorted[sorted.length - 1];
    const isMulti = sorted.length >= 2;
    if (isMulti) multiSnapshotUrls++;

    const prev = isMulti ? sorted[sorted.length - 2] : null;
    const msDiff = Math.max(0, new Date(last.capturedAt).getTime() - new Date(first.capturedAt).getTime());
    const daysBetween = Math.round((msDiff / 86_400_000) * 10) / 10;
    const priceDeltaPct =
      prev && prev.priceUsd > 0
        ? Math.round(((last.priceUsd - prev.priceUsd) / prev.priceUsd) * 1000) / 10
        : null;
    const measuredReviewVelocityMonthly =
      prev && daysBetween >= 1
        ? Math.round(((last.reviewCount - first.reviewCount) / (daysBetween / 30)) * 10) / 10
        : null;

    if (isMulti) {
      deltas.push({
        canonicalUrl,
        title: last.title,
        brand: last.brand,
        regionCode: RegionCodeSchema.catch("US").parse(last.regionCode),
        snapshotCount: sorted.length,
        daysBetween,
        currentPriceUsd: last.priceUsd,
        prevPriceUsd: prev?.priceUsd ?? null,
        priceDeltaPct,
        currentReviewCount: last.reviewCount,
        prevReviewCount: prev?.reviewCount ?? null,
        measuredReviewVelocityMonthly,
        currentMonthlyBoughtMin: last.monthlyBoughtMin ?? null,
        prevMonthlyBoughtMin: prev?.monthlyBoughtMin ?? null,
        firstCapturedAt: first.capturedAt,
        lastCapturedAt: last.capturedAt,
      });
    }
  }

  deltas.sort((a, b) => {
    const av = Math.abs(a.measuredReviewVelocityMonthly ?? 0);
    const bv = Math.abs(b.measuredReviewVelocityMonthly ?? 0);
    if (bv !== av) return bv - av;
    return b.snapshotCount - a.snapshotCount;
  });

  return {
    totalTrackedUrls: byUrl.size,
    multiSnapshotUrls,
    deltas: deltas.slice(0, 15),
  };
}

export function getFullRunByIdOrSlug(idOrSlug: string): MarketRunPayload | null {
  const { db } = getDb();
  const row =
    db.select().from(runs).where(eq(runs.id, idOrSlug)).get() ??
    db.select().from(runs).where(eq(runs.slug, idOrSlug)).get();

  if (!row) return null;

  const productRows = db
    .select()
    .from(products)
    .where(eq(products.runId, row.id))
    .all();

  const painRows = db
    .select()
    .from(painPoints)
    .where(eq(painPoints.runId, row.id))
    .all();

  const socialRows = db
    .select()
    .from(socialSignals)
    .where(eq(socialSignals.runId, row.id))
    .all();

  const mappedProducts: ProductItem[] = productRows.map((p) => {
    const inferred = inferCountryAndRegionFromUrlOrPlatform(p.url, p.platform);
    const regionCode = p.regionCode
      ? RegionCodeSchema.catch(inferred.regionCode).parse(p.regionCode)
      : inferred.regionCode;
    const countryCode = p.countryCode || inferred.countryCode;
    const rawPrice = p.rawPrice ?? p.nativePrice ?? p.price;
    const rawCurrency = p.rawCurrency ?? p.nativeCurrency ?? p.currency ?? "USD";

    const fallbackNorm = normalizePriceWithVat({
      rawPrice,
      rawCurrency,
      countryCode,
      vatIncludedOverride: p.netPriceEur !== null ? Boolean(p.vatIncluded) : undefined,
      vatRateOverride: p.netPriceEur !== null ? p.vatRate : undefined,
    });

    const channelType = p.channelType
      ? ChannelTypeSchema.catch("marketplace").parse(p.channelType)
      : p.platform === "compari_ro" || p.platform === "idealo"
        ? "price_comparator"
        : p.platform === "shopify_dtc"
          ? "independent_dtc"
          : p.platform === "tiktok_shop" ||
              p.platform === "instagram_shop" ||
              p.platform === "facebook_shop" ||
              p.platform === "pinterest_shop"
            ? "social_commerce"
            : "marketplace";

    let trackingPixels: string[] = [];
    try {
      trackingPixels = z.array(z.string()).parse(JSON.parse(p.trackingPixelsJson || "[]"));
    } catch {
      trackingPixels = [];
    }

    let shippingSignals: ProductItem["shippingSignals"] = undefined;
    if (p.shippingSignalsJson) {
      try {
        shippingSignals = ShippingSignalsSchema.parse(JSON.parse(p.shippingSignalsJson));
      } catch {
        shippingSignals = undefined;
      }
    }

    let salesSignals: ProductItem["salesSignals"] = undefined;
    if (p.salesSignalsJson) {
      try {
        salesSignals = SalesSignalsSchema.parse(JSON.parse(p.salesSignalsJson));
      } catch {
        salesSignals = undefined;
      }
    }

    return {
      id: p.id,
      title: p.title,
      brand: p.brand,
      platform: ProductPlatformSchema.parse(p.platform),
      url: p.url,
      price: p.price,
      currency: p.currency,
      nativePrice: p.nativePrice ?? undefined,
      nativeCurrency: p.nativeCurrency ?? undefined,
      regionCode,
      countryCode,
      channelType,
      cmsPlatform: p.cmsPlatform
        ? CmsPlatformSchema.catch("Custom").parse(p.cmsPlatform)
        : undefined,
      gtinEan: p.gtinEan ?? undefined,
      rawPrice,
      rawCurrency,
      vatIncluded: p.netPriceEur !== null ? Boolean(p.vatIncluded) : fallbackNorm.vatIncluded,
      vatRate: p.netPriceEur !== null ? p.vatRate : fallbackNorm.vatRate,
      netPriceEur: p.netPriceEur ?? fallbackNorm.netPriceEur,
      grossPriceEur: p.grossPriceEur ?? fallbackNorm.grossPriceEur,
      trackingPixels,
      shippingSignals,
      salesSignals,
      metaAdLibraryUrl: p.metaAdLibraryUrl ?? undefined,
      rating: p.rating,
      reviewCount: p.reviewCount,
      reviewVelocityMonthly: p.reviewVelocityMonthly,
      pricingModel: p.pricingModel as ProductItem["pricingModel"],
      fulfillmentOrDelivery: p.fulfillmentOrDelivery,
      specs: z.array(z.string()).parse(JSON.parse(p.specsJson || "[]")),
      dataType: p.dataType as ProductItem["dataType"],
      confidence: p.confidence as ProductItem["confidence"],
      provenance: ProvenanceSchema.parse(JSON.parse(p.provenanceJson)),
      scrapedAt: p.scrapedAt,
    };
  });

  const mappedPainPoints: PainPointItem[] = painRows
    .sort((a, b) => a.rank - b.rank)
    .map((pp) => ({
      id: pp.id,
      kind: pp.kind as PainPointItem["kind"],
      rank: pp.rank,
      theme: pp.theme,
      severity: pp.severity as PainPointItem["severity"],
      mentionCount: pp.mentionCount,
      sharePercent: pp.sharePercent,
      summary: pp.summary,
      quotes: z.array(QuoteEvidenceSchema).parse(JSON.parse(pp.quotesJson || "[]")),
      provenance: ProvenanceSchema.parse(JSON.parse(pp.provenanceJson)),
    }));

  const mappedSocial: SocialSignalItem[] = socialRows.map((s) => ({
    id: s.id,
    platform: s.platform as SocialSignalItem["platform"],
    title: s.title,
    author: s.author,
    url: s.url,
    engagementCount: s.engagementCount,
    commentCount: s.commentCount,
    publishedAt: s.publishedAt,
    summary: s.summary,
    keyHooks: z.array(z.string()).parse(JSON.parse(s.keyHooksJson || "[]")),
    quotes: z.array(QuoteEvidenceSchema).parse(JSON.parse(s.quotesJson || "[]")),
    dataType: s.dataType as SocialSignalItem["dataType"],
    provenance: ProvenanceSchema.parse(JSON.parse(s.provenanceJson)),
  }));

  if (!row.analyticsJson || !row.gtmJson || !row.blueprintJson) {
    return null;
  }

  const regions = parseStoredRegions(row.regionsJson);

  const payload: MarketRunPayload = {
    id: row.id,
    slug: row.slug,
    query: row.query,
    productType: ProductTypeSchema.parse(row.productType),
    regions,
    includeDtc: Boolean(row.includeDtc ?? true),
    status: RunStageSchema.parse(row.status),
    progressPercent: row.progressPercent,
    stageMessage: row.stageMessage,
    stageHistory: z
      .array(StageHistoryEntrySchema)
      .parse(JSON.parse(row.stageHistoryJson || "[]")),
    rawDir: row.rawDir,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    completedAt: row.completedAt,
    products: mappedProducts,
    analytics: MarketAnalyticsSchema.parse(JSON.parse(row.analyticsJson)),
    painPoints: mappedPainPoints,
    socialSignals: mappedSocial,
    gtm: GtmStrategySchema.parse(JSON.parse(row.gtmJson)),
    blueprint: BuildBlueprintSchema.parse(JSON.parse(row.blueprintJson)),
    searchIntel: row.searchIntelJson
      ? SearchIntelSchema.parse(JSON.parse(row.searchIntelJson))
      : undefined,
    adIntel: row.adIntelJson
      ? AdIntelSchema.parse(JSON.parse(row.adIntelJson))
      : undefined,
    historicalVelocity: computeHistoricalVelocityForProducts(mappedProducts),
  };

  return MarketRunPayloadSchema.parse(payload);
}

export function getRunViewStateByIdOrSlug(idOrSlug: string) {
  const status = getRunStatusByIdOrSlug(idOrSlug);
  if (!status) return null;
  const payload = getFullRunByIdOrSlug(idOrSlug);
  return {
    status,
    payload,
  };
}

export function upsertFullRun(input: MarketRunPayload): MarketRunPayload {
  const payload = MarketRunPayloadSchema.parse(input);
  const { sqlite, db } = getDb();

  const tx = sqlite.transaction(() => {
    db.delete(runs).where(eq(runs.id, payload.id)).run();

    db.insert(runs)
      .values({
        id: payload.id,
        slug: payload.slug,
        query: payload.query,
        productType: payload.productType,
        regionsJson: JSON.stringify(payload.regions),
        includeDtc: payload.includeDtc,
        status: payload.status,
        progressPercent: payload.progressPercent,
        stageMessage: payload.stageMessage,
        stageHistoryJson: JSON.stringify(payload.stageHistory),
        analyticsJson: JSON.stringify(payload.analytics),
        gtmJson: JSON.stringify(payload.gtm),
        blueprintJson: JSON.stringify(payload.blueprint),
        searchIntelJson: payload.searchIntel
          ? JSON.stringify(payload.searchIntel)
          : null,
        adIntelJson: payload.adIntel
          ? JSON.stringify(payload.adIntel)
          : null,
        rawDir: payload.rawDir,
        createdAt: payload.createdAt,
        updatedAt: payload.updatedAt,
        completedAt: payload.completedAt,
      })
      .run();

    if (payload.products.length > 0) {
      db.insert(products)
        .values(
          payload.products.map((p) => {
            const norm = normalizePriceWithVat({
              rawPrice: p.rawPrice ?? p.nativePrice ?? p.price,
              rawCurrency: p.rawCurrency ?? p.nativeCurrency ?? p.currency,
              countryCode: p.countryCode,
              vatIncludedOverride: p.vatIncluded,
              vatRateOverride: p.vatRate,
            });
            return {
              id: p.id,
              runId: payload.id,
              title: p.title,
              brand: p.brand,
              platform: p.platform,
              url: p.url,
              price: p.price,
              currency: p.currency,
              nativePrice: p.nativePrice ?? null,
              nativeCurrency: p.nativeCurrency ?? null,
              regionCode: p.regionCode,
              countryCode: p.countryCode,
              channelType: p.channelType,
              cmsPlatform: p.cmsPlatform ?? null,
              gtinEan: p.gtinEan ?? null,
              rawPrice: p.rawPrice ?? p.nativePrice ?? p.price,
              rawCurrency: p.rawCurrency ?? p.nativeCurrency ?? p.currency,
              vatIncluded: p.vatIncluded,
              vatRate: p.vatRate,
              netPriceEur: p.netPriceEur ?? norm.netPriceEur,
              grossPriceEur: p.grossPriceEur ?? norm.grossPriceEur,
              trackingPixelsJson: JSON.stringify(p.trackingPixels ?? []),
              shippingSignalsJson: p.shippingSignals
                ? JSON.stringify(p.shippingSignals)
                : null,
              salesSignalsJson: p.salesSignals
                ? JSON.stringify(p.salesSignals)
                : null,
              metaAdLibraryUrl: p.metaAdLibraryUrl ?? null,
              rating: p.rating,
              reviewCount: p.reviewCount,
              reviewVelocityMonthly: p.reviewVelocityMonthly,
              pricingModel: p.pricingModel,
              fulfillmentOrDelivery: p.fulfillmentOrDelivery,
              specsJson: JSON.stringify(p.specs),
              dataType: p.dataType,
              confidence: p.confidence,
              provenanceJson: JSON.stringify(p.provenance),
              scrapedAt: p.scrapedAt,
            };
          })
        )
        .run();
    }

    if (payload.painPoints.length > 0) {
      db.insert(painPoints)
        .values(
          payload.painPoints.map((pp) => ({
            id: pp.id,
            runId: payload.id,
            kind: pp.kind,
            rank: pp.rank,
            theme: pp.theme,
            severity: pp.severity,
            mentionCount: pp.mentionCount,
            sharePercent: pp.sharePercent,
            summary: pp.summary,
            quotesJson: JSON.stringify(pp.quotes),
            provenanceJson: JSON.stringify(pp.provenance),
          }))
        )
        .run();
    }

    if (payload.socialSignals.length > 0) {
      db.insert(socialSignals)
        .values(
          payload.socialSignals.map((s) => ({
            id: s.id,
            runId: payload.id,
            platform: s.platform,
            title: s.title,
            author: s.author,
            url: s.url,
            engagementCount: s.engagementCount,
            commentCount: s.commentCount,
            publishedAt: s.publishedAt,
            summary: s.summary,
            keyHooksJson: JSON.stringify(s.keyHooks),
            quotesJson: JSON.stringify(s.quotes),
            dataType: s.dataType,
            provenanceJson: JSON.stringify(s.provenance),
          }))
        )
        .run();
    }

    const gtmRows = [
      ...payload.gtm.adHooks.map((item) => ({
        id: `${payload.id}_hook_${item.id}`,
        runId: payload.id,
        assetType: "ad_hook",
        payloadJson: JSON.stringify(item),
      })),
      ...payload.gtm.seoClusters.map((item) => ({
        id: `${payload.id}_seo_${item.id}`,
        runId: payload.id,
        assetType: "seo_cluster",
        payloadJson: JSON.stringify(item),
      })),
    ];

    if (gtmRows.length > 0) {
      db.insert(gtmAssets).values(gtmRows).run();
    }

    if (payload.products.length > 0) {
      db.insert(productSnapshots)
        .values(
          payload.products.map((p) => ({
            id: `${payload.id}__snap__${p.id}`.slice(0, 180),
            canonicalUrl: canonicalSnapshotUrl(p.url),
            runId: payload.id,
            regionCode: p.regionCode,
            platform: p.platform,
            title: p.title,
            brand: p.brand,
            priceUsd: p.price,
            netPriceEur: p.netPriceEur ?? null,
            rating: p.rating,
            reviewCount: p.reviewCount,
            monthlyBoughtMin: p.salesSignals?.monthlyBoughtMin ?? null,
            soldCountCumulative: p.salesSignals?.soldCountCumulative ?? null,
            bsrRank: p.salesSignals?.bsrRank ?? null,
            inStock: p.shippingSignals?.inStock ?? null,
            capturedAt: p.scrapedAt || payload.updatedAt,
          }))
        )
        .run();
    }
  });

  tx();
  return payload;
}

export function initializeOrUpdateRunProgress(params: {
  id: string;
  slug: string;
  query: string;
  productType: "physical" | "digital_saas";
  regions?: RegionCode[];
  includeDtc?: boolean;
  status: z.infer<typeof RunStageSchema>;
  progressPercent: number;
  stageMessage: string;
  rawDir?: string;
}) {
  const { db } = getDb();
  const now = new Date().toISOString();
  const existing = db.select().from(runs).where(eq(runs.id, params.id)).get();

  const newEntry = {
    stage: params.status,
    message: params.stageMessage,
    progressPercent: params.progressPercent,
    timestamp: now,
  };

  if (!existing) {
    db.insert(runs)
      .values({
        id: params.id,
        slug: params.slug,
        query: params.query,
        productType: params.productType,
        regionsJson: JSON.stringify(params.regions ?? DEFAULT_REGIONS),
        includeDtc: params.includeDtc ?? true,
        status: params.status,
        progressPercent: params.progressPercent,
        stageMessage: params.stageMessage,
        stageHistoryJson: JSON.stringify([newEntry]),
        rawDir: params.rawDir ?? `data/runs/${params.id}/raw`,
        createdAt: now,
        updatedAt: now,
        completedAt: params.status === "completed" ? now : null,
      })
      .run();
    return;
  }

  const prevHistory = z
    .array(StageHistoryEntrySchema)
    .parse(JSON.parse(existing.stageHistoryJson || "[]"));

  db.update(runs)
    .set({
      status: params.status,
      progressPercent: params.progressPercent,
      stageMessage: params.stageMessage,
      stageHistoryJson: JSON.stringify([...prevHistory, newEntry]),
      updatedAt: now,
      completedAt: params.status === "completed" ? now : existing.completedAt,
    })
    .where(eq(runs.id, params.id))
    .run();
}

export function deleteRunByIdOrSlug(idOrSlug: string): {
  deleted: boolean;
  id?: string;
  slug?: string;
} {
  const { db } = getDb();
  const row =
    db.select({ id: runs.id, slug: runs.slug, rawDir: runs.rawDir })
      .from(runs)
      .where(eq(runs.id, idOrSlug))
      .get() ??
    db.select({ id: runs.id, slug: runs.slug, rawDir: runs.rawDir })
      .from(runs)
      .where(eq(runs.slug, idOrSlug))
      .get();

  if (!row) {
    return { deleted: false };
  }

  db.delete(runs).where(eq(runs.id, row.id)).run();

  // Safely remove the run's artifact directory under data/runs/<id> if present
  const runsRoot = path.resolve(process.cwd(), "data", "runs");
  const candidateDir = path.resolve(runsRoot, row.id);
  if (candidateDir.startsWith(`${runsRoot}${path.sep}`) && fs.existsSync(candidateDir)) {
    try {
      fs.rmSync(candidateDir, { recursive: true, force: true });
    } catch {
      // Ignore filesystem cleanup errors; DB record is already deleted
    }
  }

  return { deleted: true, id: row.id, slug: row.slug };
}
