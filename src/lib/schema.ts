import { z } from "zod";

export const ProductTypeSchema = z.enum(["physical", "digital_saas"]);
export type ProductType = z.infer<typeof ProductTypeSchema>;

export const HttpUrlSchema = z
  .string()
  .url()
  .refine((val) => {
    try {
      const parsed = new URL(val);
      return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
      return false;
    }
  }, "URL must use http or https protocol");

export const REGION_CODES = ["RO", "DE", "FR", "IT", "ES", "US"] as const;
export const RegionCodeSchema = z.enum(REGION_CODES);
export type RegionCode = z.infer<typeof RegionCodeSchema>;

export const ChannelTypeSchema = z.enum([
  "marketplace",
  "price_comparator",
  "independent_dtc",
  "social_commerce",
]);
export type ChannelType = z.infer<typeof ChannelTypeSchema>;

export const CmsPlatformSchema = z.enum([
  "Shopify",
  "WooCommerce",
  "Gomag",
  "MerchantPro",
  "PrestaShop",
  "OpenCart",
  "Shopware",
  "Magento",
  "Custom",
  "Marketplace",
]);
export type CmsPlatform = z.infer<typeof CmsPlatformSchema>;

export const ShippingSignalsSchema = z.object({
  codAvailable: z.boolean().default(false),
  parcelLockerAvailable: z.boolean().default(false),
  freeShippingThreshold: z.string().nullable().default(null),
  inStock: z.boolean().nullable().default(null),
});
export type ShippingSignals = z.infer<typeof ShippingSignalsSchema>;

export const VelocitySourceSchema = z.enum([
  "observed_monthly_bought",
  "observed_review_dates",
  "ebay_sold",
  "etsy_cart_sales",
  "shopify_bestseller",
  "review_count_36mo_fallback",
  "none",
]);
export type VelocitySource = z.infer<typeof VelocitySourceSchema>;

export const SalesSignalsSchema = z.object({
  monthlyBoughtMin: z.number().int().nonnegative().nullable().default(null),
  monthlyBoughtLabel: z.string().nullable().default(null),
  bsrRank: z.number().int().positive().nullable().default(null),
  bsrCategory: z.string().nullable().default(null),
  soldCountCumulative: z.number().int().nonnegative().nullable().default(null),
  watcherCount: z.number().int().nonnegative().nullable().default(null),
  inCartCount: z.number().int().nonnegative().nullable().default(null),
  shopTotalSales: z.number().int().nonnegative().nullable().default(null),
  bestsellerRank: z.number().int().positive().nullable().default(null),
  stockScarcityLabel: z.string().nullable().default(null),
  badges: z.array(z.string()).default([]),
  recentReviewVelocityMonthly: z.number().nonnegative().nullable().default(null),
  velocitySource: VelocitySourceSchema.default("none"),
});
export type SalesSignals = z.infer<typeof SalesSignalsSchema>;

export const RunStageSchema = z.enum([
  "initialized",
  "scraping_commerce",
  "scraping_social",
  "computing_stats",
  "synthesizing_gtm",
  "validating",
  "completed",
  "failed",
]);
export type RunStage = z.infer<typeof RunStageSchema>;

export const DataTypeSchema = z.enum(["verified", "estimated"]);
export type DataType = z.infer<typeof DataTypeSchema>;

export const ConfidenceSchema = z.enum(["high", "medium", "low"]);
export type Confidence = z.infer<typeof ConfidenceSchema>;

export const QuoteEvidenceSchema = z.object({
  quote: z.string().min(1),
  author: z.string().min(1),
  platform: z.enum([
    "youtube",
    "reddit",
    "tiktok",
    "instagram",
    "facebook",
    "x",
    "trustpilot",
    "forum",
    "amazon",
    "g2",
    "web",
  ]),
  url: HttpUrlSchema,
  sentiment: z.enum(["negative", "mixed", "positive"]).default("negative"),
  publishedAt: z.string().optional(),
});
export type QuoteEvidence = z.infer<typeof QuoteEvidenceSchema>;

export const ProvenanceSchema = z.object({
  dataType: DataTypeSchema,
  confidence: ConfidenceSchema,
  sourceUrls: z.array(HttpUrlSchema).default([]),
  quotes: z.array(QuoteEvidenceSchema).default([]),
  formula: z.string().optional(),
  methodology: z.string().min(1),
  sampleSize: z.number().int().nonnegative().optional(),
});
export type Provenance = z.infer<typeof ProvenanceSchema>;

export const ProductPlatformSchema = z.enum([
  "amazon",
  "amazon_eu",
  "emag",
  "compari_ro",
  "altex",
  "trendyol",
  "etsy",
  "idealo",
  "allegro",
  "bol",
  "ebay",
  "google_shopping",
  "shopify_dtc",
  "tiktok_shop",
  "instagram_shop",
  "facebook_shop",
  "pinterest_shop",
  "walmart",
  "g2",
  "product_hunt",
  "chrome_web_store",
  "direct_saas",
]);
export type ProductPlatform = z.infer<typeof ProductPlatformSchema>;

export const ProductItemSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  brand: z.string().min(1),
  platform: ProductPlatformSchema,
  url: HttpUrlSchema,
  price: z.number().nonnegative(),
  currency: z.string().default("USD"),
  nativePrice: z.number().nonnegative().optional(),
  nativeCurrency: z.string().optional(),
  regionCode: RegionCodeSchema.default("US"),
  countryCode: z.string().default("US"),
  channelType: ChannelTypeSchema.default("marketplace"),
  cmsPlatform: CmsPlatformSchema.optional(),
  gtinEan: z.string().nullable().optional(),
  rawPrice: z.number().nonnegative().optional(),
  rawCurrency: z.string().optional(),
  vatIncluded: z.boolean().default(false),
  vatRate: z.number().min(0).max(1).default(0),
  netPriceEur: z.number().nonnegative().optional(),
  grossPriceEur: z.number().nonnegative().optional(),
  trackingPixels: z.array(z.string()).default([]),
  shippingSignals: ShippingSignalsSchema.optional(),
  salesSignals: SalesSignalsSchema.optional(),
  metaAdLibraryUrl: HttpUrlSchema.nullable().optional(),
  rating: z.number().min(0).max(5).nullable(),
  reviewCount: z.number().int().nonnegative(),
  reviewVelocityMonthly: z.number().nonnegative().nullable(),
  pricingModel: z.enum([
    "one_time",
    "subscription_monthly",
    "subscription_annual",
    "freemium",
    "usage_based",
  ]),
  fulfillmentOrDelivery: z.string().min(1),
  specs: z.array(z.string()).default([]),
  dataType: DataTypeSchema,
  confidence: ConfidenceSchema,
  provenance: ProvenanceSchema,
  scrapedAt: z.string(),
});
export type ProductItem = z.infer<typeof ProductItemSchema>;

export const PriceHistogramBinSchema = z.object({
  label: z.string(),
  minPrice: z.number(),
  maxPrice: z.number(),
  count: z.number().int().nonnegative(),
  sharePercent: z.number().min(0).max(100),
});
export type PriceHistogramBin = z.infer<typeof PriceHistogramBinSchema>;

export const ScatterPointSchema = z.object({
  productId: z.string(),
  title: z.string(),
  brand: z.string(),
  platform: z.string(),
  regionCode: RegionCodeSchema.optional(),
  channelType: ChannelTypeSchema.optional(),
  price: z.number(),
  netPriceEur: z.number().optional(),
  grossPriceEur: z.number().optional(),
  rating: z.number().nullable(),
  reviewCount: z.number().int().nonnegative(),
  url: HttpUrlSchema,
  opportunityZone: z.enum([
    "premium_under_served",
    "value_leader",
    "crowded_core",
    "low_rated_risk",
  ]),
});
export type ScatterPoint = z.infer<typeof ScatterPointSchema>;

export const RegionalPriceStatSchema = z.object({
  regionCode: RegionCodeSchema,
  listingCount: z.number().int().nonnegative(),
  medianNetEur: z.number().nonnegative(),
  medianGrossEur: z.number().nonnegative(),
  p25NetEur: z.number().nonnegative(),
  p75NetEur: z.number().nonnegative(),
  avgRating: z.number().min(0).max(5).nullable(),
  dtcCount: z.number().int().nonnegative(),
  marketplaceCount: z.number().int().nonnegative(),
});
export type RegionalPriceStat = z.infer<typeof RegionalPriceStatSchema>;

export const EanSkuSpreadSchema = z.object({
  gtinEan: z.string(),
  title: z.string(),
  listingCount: z.number().int().min(2),
  regions: z.array(RegionCodeSchema),
  minNetEur: z.number().nonnegative(),
  maxNetEur: z.number().nonnegative(),
  spreadPercent: z.number().nonnegative(),
});
export type EanSkuSpread = z.infer<typeof EanSkuSpreadSchema>;

export const CrossRegionArbitrageSchema = z.object({
  opportunityScore: z.number().min(0).max(100),
  headline: z.string().min(1),
  lowestRegion: RegionCodeSchema.nullable(),
  highestRegion: RegionCodeSchema.nullable(),
  netSpreadEur: z.number().nonnegative(),
  spreadPercent: z.number().nonnegative(),
  dtcVsMarketplacePremiumPercent: z.number().nullable(),
  summary: z.string().min(1),
  provenance: ProvenanceSchema,
});
export type CrossRegionArbitrage = z.infer<typeof CrossRegionArbitrageSchema>;

export const SalesVelocityLeaderSchema = z.object({
  productId: z.string(),
  title: z.string(),
  brand: z.string(),
  platform: z.string(),
  regionCode: RegionCodeSchema,
  channelType: ChannelTypeSchema,
  url: HttpUrlSchema,
  price: z.number().nonnegative(),
  rating: z.number().min(0).max(5).nullable(),
  reviewCount: z.number().int().nonnegative(),
  monthlyBoughtMin: z.number().int().nonnegative().nullable(),
  monthlyBoughtLabel: z.string().nullable(),
  soldCountCumulative: z.number().int().nonnegative().nullable(),
  watcherCount: z.number().int().nonnegative().nullable(),
  inCartCount: z.number().int().nonnegative().nullable(),
  bestsellerRank: z.number().int().positive().nullable(),
  badges: z.array(z.string()),
  velocitySource: VelocitySourceSchema,
  estimatedMonthlyRevFloorUsd: z.number().nonnegative(),
  isObservedSales: z.boolean(),
});
export type SalesVelocityLeader = z.infer<typeof SalesVelocityLeaderSchema>;

export const SalesVelocitySummarySchema = z.object({
  observedSalesCount: z.number().int().nonnegative(),
  observedBadgeOrRankCount: z.number().int().nonnegative(),
  totalMonthlyBoughtFloor: z.number().int().nonnegative(),
  totalCumulativeSold: z.number().int().nonnegative(),
  dtcCount: z.number().int().nonnegative(),
  pixelDetectedDtcCount: z.number().int().nonnegative(),
  pixelCounts: z.record(z.string(), z.number().int().nonnegative()),
  topSellers: z.array(SalesVelocityLeaderSchema),
  provenance: ProvenanceSchema,
});
export type SalesVelocitySummary = z.infer<typeof SalesVelocitySummarySchema>;

export const PositioningPointSchema = z.object({
  name: z.string().min(1),
  xScore: z.number().min(0).max(100),
  yScore: z.number().min(0).max(100),
  isRecommendedWhiteSpace: z.boolean().default(false),
  note: z.string().min(1),
  productId: z.string().optional(),
  price: z.number().nonnegative().optional(),
  rating: z.number().min(0).max(5).nullable().optional(),
  reviewCount: z.number().int().nonnegative().optional(),
});
export type PositioningPoint = z.infer<typeof PositioningPointSchema>;

export const PricingTierAnalysisSchema = z.object({
  tierName: z.string().min(1),
  priceRangeLabel: z.string().min(1),
  minPrice: z.number().nonnegative(),
  maxPrice: z.number().nonnegative(),
  sharePercent: z.number().min(0).max(100),
  typicalFeatures: z.array(z.string()),
  gapOpportunity: z.string().min(1),
  listingCount: z.number().int().nonnegative().optional(),
  medianRating: z.number().min(0).max(5).nullable().optional(),
  avgReviewVelocityMonthly: z.number().nonnegative().optional(),
  monthlyBoughtFloor: z.number().int().nonnegative().optional(),
  provenance: ProvenanceSchema.optional(),
});
export type PricingTierAnalysis = z.infer<typeof PricingTierAnalysisSchema>;

export const RevenueBandSchema = z.object({
  monthlyLowUsd: z.number().nonnegative(),
  monthlyMidUsd: z.number().nonnegative(),
  monthlyHighUsd: z.number().nonnegative(),
  provenance: ProvenanceSchema,
});
export type RevenueBand = z.infer<typeof RevenueBandSchema>;

export const MarketAnalyticsSchema = z.object({
  sampleCount: z.number().int().nonnegative(),
  pricedCount: z.number().int().nonnegative(),
  ratedCount: z.number().int().nonnegative(),
  minPrice: z.number().nonnegative(),
  maxPrice: z.number().nonnegative(),
  meanPrice: z.number().nonnegative(),
  medianPrice: z.number().nonnegative(),
  p25Price: z.number().nonnegative(),
  p75Price: z.number().nonnegative(),
  iqrPrice: z.number().nonnegative(),
  weightedRating: z.number().min(0).max(5),
  medianRating: z.number().min(0).max(5),
  totalReviews: z.number().int().nonnegative(),
  medianReviewCount: z.number().nonnegative(),
  avgReviewVelocityMonthly: z.number().nonnegative(),
  saturationScore: z.number().min(0).max(100),
  saturationLabel: z.enum(["low", "moderate", "high", "very_high"]),
  hhiConcentration: z.number().min(0).max(10000),
  top3BrandSharePercent: z.number().min(0).max(100),
  priceHistogram: z.array(PriceHistogramBinSchema),
  scatterPoints: z.array(ScatterPointSchema),
  estimatedMarketRevenue: RevenueBandSchema,
  statsProvenance: ProvenanceSchema,
  saturationProvenance: ProvenanceSchema,
  // Multi-region & VAT normalized analytics (optional for backwards compat with older runs)
  fxRatesEur: z.record(z.string(), z.number()).optional(),
  fxDate: z.string().optional(),
  fxSource: z.string().optional(),
  medianNetEur: z.number().nonnegative().optional(),
  medianGrossEur: z.number().nonnegative().optional(),
  regionalBreakdown: z.array(RegionalPriceStatSchema).optional(),
  channelSpread: z
    .object({
      marketplaceMedianNetEur: z.number().nullable(),
      independentDtcMedianNetEur: z.number().nullable(),
      priceComparatorMedianNetEur: z.number().nullable(),
      socialCommerceMedianNetEur: z.number().nullable().optional(),
      dtcPremiumPercent: z.number().nullable(),
    })
    .optional(),
  eanSkuSpreads: z.array(EanSkuSpreadSchema).optional(),
  crossRegionArbitrage: CrossRegionArbitrageSchema.optional(),
  salesVelocitySummary: SalesVelocitySummarySchema.optional(),
  verifiedPricingTiers: z.array(PricingTierAnalysisSchema).optional(),
  verifiedPricingTiersProvenance: ProvenanceSchema.optional(),
  verifiedPositioningPoints: z.array(PositioningPointSchema).optional(),
  verifiedPositioningProvenance: ProvenanceSchema.optional(),
});
export type MarketAnalytics = z.infer<typeof MarketAnalyticsSchema>;

export const PainPointItemSchema = z.object({
  id: z.string().min(1),
  kind: z.enum(["pain_point", "feature_request"]),
  rank: z.number().int().positive(),
  theme: z.string().min(1),
  severity: z.enum(["critical", "high", "medium"]),
  mentionCount: z.number().int().nonnegative(),
  sharePercent: z.number().min(0).max(100),
  summary: z.string().min(1),
  quotes: z.array(QuoteEvidenceSchema).min(1),
  provenance: ProvenanceSchema,
});
export type PainPointItem = z.infer<typeof PainPointItemSchema>;

export const SocialSignalItemSchema = z.object({
  id: z.string().min(1),
  platform: z.enum([
    "youtube",
    "reddit",
    "tiktok",
    "instagram",
    "facebook",
    "x",
    "trustpilot",
    "forum",
  ]),
  title: z.string().min(1),
  author: z.string().min(1),
  url: HttpUrlSchema,
  engagementCount: z.number().int().nonnegative(),
  commentCount: z.number().int().nonnegative(),
  publishedAt: z.string(),
  summary: z.string().min(1),
  keyHooks: z.array(z.string()),
  quotes: z.array(QuoteEvidenceSchema),
  dataType: DataTypeSchema,
  provenance: ProvenanceSchema,
});
export type SocialSignalItem = z.infer<typeof SocialSignalItemSchema>;

export const AdHookSchema = z.object({
  id: z.string().min(1),
  angleName: z.string().min(1),
  hookText: z.string().min(1),
  format: z.enum([
    "ugc_video",
    "problem_agitate",
    "comparison",
    "founder_story",
    "product_demo",
  ]),
  targetPainPoint: z.string().min(1),
  channel: z.enum(["meta_reels", "tiktok", "youtube_shorts", "google_search", "linkedin"]),
  provenance: ProvenanceSchema,
});
export type AdHook = z.infer<typeof AdHookSchema>;

export const SeoClusterSchema = z.object({
  id: z.string().min(1),
  clusterName: z.string().min(1),
  primaryKeyword: z.string().min(1),
  intent: z.enum(["commercial", "transactional", "informational", "comparison"]),
  estimatedMonthlyVolume: z.number().int().nonnegative(),
  competitionSignal: z.enum(["low", "medium", "high"]),
  secondaryKeywords: z.array(z.string()).min(1),
  contentAngle: z.string().min(1),
  provenance: ProvenanceSchema,
});
export type SeoCluster = z.infer<typeof SeoClusterSchema>;

export const GtmStrategySchema = z.object({
  adHooks: z.array(AdHookSchema),
  seoClusters: z.array(SeoClusterSchema),
  positioningMatrix: z.object({
    xAxisLabel: z.string().min(1),
    yAxisLabel: z.string().min(1),
    points: z.array(PositioningPointSchema),
    provenance: ProvenanceSchema.optional(),
  }),
  pricingTiers: z.array(PricingTierAnalysisSchema),
  pricingTiersProvenance: ProvenanceSchema.optional(),
});
export type GtmStrategy = z.infer<typeof GtmStrategySchema>;

export const UnitEconomicsDefaultsSchema = z.object({
  targetPriceUsd: z.number().positive(),
  cogsOrInfraPerUnitUsd: z.number().nonnegative(),
  shippingOrPaymentFeeUsd: z.number().nonnegative(),
  cacUsd: z.number().nonnegative(),
  returnOrChurnRatePercent: z.number().min(0).max(100),
  fixedMonthlyOverheadUsd: z.number().nonnegative(),
  notes: z.string().min(1),
});
export type UnitEconomicsDefaults = z.infer<typeof UnitEconomicsDefaultsSchema>;

export const BuildBlueprintSchema = z.object({
  coreThesis: z.string().min(1),
  targetSegment: z.string().min(1),
  recommendedPriceUsd: z.number().positive(),
  pricingJustification: z.string().min(1),
  mustHaveFeatures: z.array(
    z.object({
      title: z.string().min(1),
      priority: z.enum(["p0", "p1", "p2"]),
      addressesPainPoint: z.string().min(1),
      rationale: z.string().min(1),
    })
  ),
  avoidPitfalls: z.array(z.string().min(1)),
  moatStrategy: z.string().min(1),
  unitEconomicsDefaults: UnitEconomicsDefaultsSchema,
  provenance: ProvenanceSchema,
});
export type BuildBlueprint = z.infer<typeof BuildBlueprintSchema>;

export const StageHistoryEntrySchema = z.object({
  stage: RunStageSchema,
  message: z.string(),
  progressPercent: z.number().int().min(0).max(100),
  timestamp: z.string(),
});
export type StageHistoryEntry = z.infer<typeof StageHistoryEntrySchema>;

export const SearchTrendPointSchema = z.object({
  date: z.string().min(1),
  value: z.number().min(0).max(100),
});
export type SearchTrendPoint = z.infer<typeof SearchTrendPointSchema>;

export const RelatedSearchTermSchema = z.object({
  query: z.string().min(1),
  value: z.string().min(1),
  isBreakout: z.boolean().default(false),
});
export type RelatedSearchTerm = z.infer<typeof RelatedSearchTermSchema>;

export const SearchTrendSeriesSchema = z.object({
  regionCode: RegionCodeSchema,
  keyword: z.string().min(1),
  timeframe: z.string().default("today 12-m"),
  points: z.array(SearchTrendPointSchema).default([]),
  latestInterest: z.number().min(0).max(100).default(0),
  avgInterest: z.number().min(0).max(100).default(0),
  peakMonth: z.string().nullable().default(null),
  peakValue: z.number().min(0).max(100).default(0),
  trendChangePercent: z.number().nullable().default(null),
  trendDirection: z.enum(["rising", "stable", "declining", "unknown"]).default("unknown"),
  relatedTop: z.array(RelatedSearchTermSchema).default([]),
  relatedRising: z.array(RelatedSearchTermSchema).default([]),
  sourceUrl: HttpUrlSchema,
  status: z.enum(["ok", "blocked", "empty", "error"]),
  note: z.string().optional(),
});
export type SearchTrendSeries = z.infer<typeof SearchTrendSeriesSchema>;

export const AutocompleteKeywordSchema = z.object({
  keyword: z.string().min(1),
  regionCode: RegionCodeSchema,
  intent: z.enum(["commercial", "transactional", "informational", "comparison"]),
  sources: z.array(z.string()).min(1),
  sourceCount: z.number().int().positive(),
  isQuestionPrompt: z.boolean().default(false),
});
export type AutocompleteKeyword = z.infer<typeof AutocompleteKeywordSchema>;

export const CitedDomainStatSchema = z.object({
  domain: z.string().min(1),
  count: z.number().int().positive(),
  channel: z.enum(["marketplace", "dtc", "community", "editorial"]),
});
export type CitedDomainStat = z.infer<typeof CitedDomainStatSchema>;

export const SerpAiSnapshotSchema = z.object({
  keyword: z.string().min(1),
  regionCode: RegionCodeSchema,
  engine: z.string().min(1),
  totalResultsSampled: z.number().int().nonnegative(),
  marketplaceSharePercent: z.number().min(0).max(100),
  dtcSharePercent: z.number().min(0).max(100),
  communitySharePercent: z.number().min(0).max(100),
  editorialSharePercent: z.number().min(0).max(100),
  hasAnswerBoxOrAiOverview: z.boolean().default(false),
  citedDomains: z.array(CitedDomainStatSchema).default([]),
  peopleAlsoAsk: z.array(z.string()).default([]),
  topUrls: z.array(HttpUrlSchema).default([]),
  status: z.enum(["ok", "blocked", "empty", "error"]),
  note: z.string().optional(),
});
export type SerpAiSnapshot = z.infer<typeof SerpAiSnapshotSchema>;

export const SearchIntelDiagnosticSchema = z.object({
  source: z.string().min(1),
  regionCode: RegionCodeSchema.optional(),
  status: z.string().min(1),
  count: z.number().int().nonnegative(),
  note: z.string().optional(),
});
export type SearchIntelDiagnostic = z.infer<typeof SearchIntelDiagnosticSchema>;

export const SearchIntelSchema = z.object({
  collectedAt: z.string(),
  queriesUsed: z.record(z.string(), z.string()).default({}),
  trends: z.array(SearchTrendSeriesSchema).default([]),
  autocompleteKeywords: z.array(AutocompleteKeywordSchema).default([]),
  serpAiSnapshots: z.array(SerpAiSnapshotSchema).default([]),
  diagnostics: z.array(SearchIntelDiagnosticSchema).default([]),
  provenance: ProvenanceSchema,
});
export type SearchIntel = z.infer<typeof SearchIntelSchema>;

export const CompetitorAdSchema = z.object({
  id: z.string().min(1),
  brand: z.string().min(1),
  platform: z.enum([
    "meta_ad_library",
    "google_ads_transparency",
    "tiktok_creative_center",
    "youtube_ad_hook",
  ]),
  regionCode: RegionCodeSchema,
  adLibraryUrl: HttpUrlSchema,
  copyText: z.string().min(1),
  ctaLabel: z.string().nullable().default(null),
  format: z.enum(["video", "image", "carousel", "text", "unknown"]).default("unknown"),
  startedAt: z.string().nullable().default(null),
  daysActive: z.number().int().nonnegative().nullable().default(null),
  isActive: z.boolean().default(true),
  engagementCount: z.number().int().nonnegative().nullable().default(null),
  destinationUrl: HttpUrlSchema.nullable().default(null),
  provenance: ProvenanceSchema,
});
export type CompetitorAd = z.infer<typeof CompetitorAdSchema>;

export const BrandAdAuditSchema = z.object({
  brand: z.string().min(1),
  domain: z.string().min(1),
  regionCode: RegionCodeSchema,
  channelType: ChannelTypeSchema,
  metaAdLibraryUrl: HttpUrlSchema,
  googleAdsTransparencyUrl: HttpUrlSchema,
  activeAdsFound: z.number().int().nonnegative().default(0),
  longestAdDays: z.number().int().nonnegative().nullable().default(null),
  status: z.enum(["ok", "blocked", "empty", "error"]),
  note: z.string().optional(),
});
export type BrandAdAudit = z.infer<typeof BrandAdAuditSchema>;

export const AdIntelDiagnosticSchema = z.object({
  source: z.string().min(1),
  brand: z.string().optional(),
  regionCode: RegionCodeSchema.optional(),
  status: z.string().min(1),
  count: z.number().int().nonnegative(),
  note: z.string().optional(),
});
export type AdIntelDiagnostic = z.infer<typeof AdIntelDiagnosticSchema>;

export const AdIntelSchema = z.object({
  collectedAt: z.string(),
  ads: z.array(CompetitorAdSchema).default([]),
  brandsChecked: z.array(BrandAdAuditSchema).default([]),
  diagnostics: z.array(AdIntelDiagnosticSchema).default([]),
  provenance: ProvenanceSchema,
});
export type AdIntel = z.infer<typeof AdIntelSchema>;

export const ProductSnapshotDeltaSchema = z.object({
  canonicalUrl: z.string().min(1),
  title: z.string().min(1),
  brand: z.string().min(1),
  regionCode: RegionCodeSchema,
  snapshotCount: z.number().int().min(1),
  daysBetween: z.number().nonnegative(),
  currentPriceUsd: z.number().nonnegative(),
  prevPriceUsd: z.number().nonnegative().nullable(),
  priceDeltaPct: z.number().nullable(),
  currentReviewCount: z.number().int().nonnegative(),
  prevReviewCount: z.number().int().nonnegative().nullable(),
  measuredReviewVelocityMonthly: z.number().nullable(),
  currentMonthlyBoughtMin: z.number().int().nonnegative().nullable(),
  prevMonthlyBoughtMin: z.number().int().nonnegative().nullable(),
  firstCapturedAt: z.string(),
  lastCapturedAt: z.string(),
});
export type ProductSnapshotDelta = z.infer<typeof ProductSnapshotDeltaSchema>;

export const HistoricalVelocitySummarySchema = z.object({
  totalTrackedUrls: z.number().int().nonnegative(),
  multiSnapshotUrls: z.number().int().nonnegative(),
  deltas: z.array(ProductSnapshotDeltaSchema).default([]),
});
export type HistoricalVelocitySummary = z.infer<typeof HistoricalVelocitySummarySchema>;

export const MarketRunPayloadSchema = z.object({
  id: z.string().min(1),
  slug: z.string().min(1),
  query: z.string().min(1),
  productType: ProductTypeSchema,
  regions: z.array(RegionCodeSchema).default([...REGION_CODES]),
  includeDtc: z.boolean().default(true),
  status: RunStageSchema,
  progressPercent: z.number().int().min(0).max(100),
  stageMessage: z.string(),
  stageHistory: z.array(StageHistoryEntrySchema),
  rawDir: z.string().min(1),
  createdAt: z.string(),
  updatedAt: z.string(),
  completedAt: z.string().nullable(),
  products: z.array(ProductItemSchema),
  analytics: MarketAnalyticsSchema,
  painPoints: z.array(PainPointItemSchema),
  socialSignals: z.array(SocialSignalItemSchema),
  gtm: GtmStrategySchema,
  blueprint: BuildBlueprintSchema,
  searchIntel: SearchIntelSchema.optional(),
  adIntel: AdIntelSchema.optional(),
  historicalVelocity: HistoricalVelocitySummarySchema.optional(),
});
export type MarketRunPayload = z.infer<typeof MarketRunPayloadSchema>;
