import { sqliteTable, text, integer, real } from "drizzle-orm/sqlite-core";

export const runs = sqliteTable("runs", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  query: text("query").notNull(),
  productType: text("product_type").notNull(), // 'physical' | 'digital_saas'
  regionsJson: text("regions_json").notNull().default('["RO","DE","FR","IT","ES","US"]'),
  includeDtc: integer("include_dtc", { mode: "boolean" }).notNull().default(true),
  status: text("status").notNull(), // RunStage
  progressPercent: integer("progress_percent").notNull().default(0),
  stageMessage: text("stage_message").notNull().default(""),
  stageHistoryJson: text("stage_history_json").notNull().default("[]"),
  analyticsJson: text("analytics_json"),
  gtmJson: text("gtm_json"),
  blueprintJson: text("blueprint_json"),
  searchIntelJson: text("search_intel_json"),
  adIntelJson: text("ad_intel_json"),
  rawDir: text("raw_dir").notNull(),
  createdAt: text("created_at").notNull(),
  updatedAt: text("updated_at").notNull(),
  completedAt: text("completed_at"),
});

export const products = sqliteTable("products", {
  id: text("id").primaryKey(),
  runId: text("run_id")
    .notNull()
    .references(() => runs.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  brand: text("brand").notNull(),
  platform: text("platform").notNull(),
  url: text("url").notNull(),
  price: real("price").notNull(),
  currency: text("currency").notNull().default("USD"),
  nativePrice: real("native_price"),
  nativeCurrency: text("native_currency"),
  regionCode: text("region_code").notNull().default("US"), // 'RO' | 'DE' | 'FR' | 'IT' | 'ES' | 'US'
  countryCode: text("country_code").notNull().default("US"),
  channelType: text("channel_type").notNull().default("marketplace"), // 'marketplace' | 'price_comparator' | 'independent_dtc' | 'social_commerce'
  cmsPlatform: text("cms_platform"),
  gtinEan: text("gtin_ean"),
  rawPrice: real("raw_price"),
  rawCurrency: text("raw_currency"),
  vatIncluded: integer("vat_included", { mode: "boolean" }).notNull().default(false),
  vatRate: real("vat_rate").notNull().default(0),
  netPriceEur: real("net_price_eur"),
  grossPriceEur: real("gross_price_eur"),
  trackingPixelsJson: text("tracking_pixels_json").notNull().default("[]"),
  shippingSignalsJson: text("shipping_signals_json"),
  salesSignalsJson: text("sales_signals_json"),
  metaAdLibraryUrl: text("meta_ad_library_url"),
  rating: real("rating"),
  reviewCount: integer("review_count").notNull().default(0),
  reviewVelocityMonthly: real("review_velocity_monthly"),
  pricingModel: text("pricing_model").notNull(),
  fulfillmentOrDelivery: text("fulfillment_or_delivery").notNull(),
  specsJson: text("specs_json").notNull().default("[]"),
  dataType: text("data_type").notNull(), // 'verified' | 'estimated'
  confidence: text("confidence").notNull(), // 'high' | 'medium' | 'low'
  provenanceJson: text("provenance_json").notNull(),
  scrapedAt: text("scraped_at").notNull(),
});

// Alias matching architectural naming
export const productListings = products;

export const painPoints = sqliteTable("pain_points", {
  id: text("id").primaryKey(),
  runId: text("run_id")
    .notNull()
    .references(() => runs.id, { onDelete: "cascade" }),
  kind: text("kind").notNull(), // 'pain_point' | 'feature_request'
  rank: integer("rank").notNull(),
  theme: text("theme").notNull(),
  severity: text("severity").notNull(), // 'critical' | 'high' | 'medium'
  mentionCount: integer("mention_count").notNull().default(0),
  sharePercent: real("share_percent").notNull().default(0),
  summary: text("summary").notNull(),
  quotesJson: text("quotes_json").notNull().default("[]"),
  provenanceJson: text("provenance_json").notNull(),
});

export const socialSignals = sqliteTable("social_signals", {
  id: text("id").primaryKey(),
  runId: text("run_id")
    .notNull()
    .references(() => runs.id, { onDelete: "cascade" }),
  platform: text("platform").notNull(), // 'youtube' | 'reddit' | 'tiktok' | 'instagram' | 'facebook' | 'x' | 'trustpilot' | 'forum'
  title: text("title").notNull(),
  author: text("author").notNull(),
  url: text("url").notNull(),
  engagementCount: integer("engagement_count").notNull().default(0),
  commentCount: integer("comment_count").notNull().default(0),
  publishedAt: text("published_at").notNull(),
  summary: text("summary").notNull(),
  keyHooksJson: text("key_hooks_json").notNull().default("[]"),
  quotesJson: text("quotes_json").notNull().default("[]"),
  dataType: text("data_type").notNull(),
  provenanceJson: text("provenance_json").notNull(),
});

export const gtmAssets = sqliteTable("gtm_assets", {
  id: text("id").primaryKey(),
  runId: text("run_id")
    .notNull()
    .references(() => runs.id, { onDelete: "cascade" }),
  assetType: text("asset_type").notNull(), // 'ad_hook' | 'seo_cluster' | 'positioning_point' | 'pricing_tier'
  payloadJson: text("payload_json").notNull(),
});

export const productSnapshots = sqliteTable("product_snapshots", {
  id: text("id").primaryKey(),
  canonicalUrl: text("canonical_url").notNull(),
  runId: text("run_id")
    .notNull()
    .references(() => runs.id, { onDelete: "cascade" }),
  regionCode: text("region_code").notNull().default("US"),
  platform: text("platform").notNull(),
  title: text("title").notNull(),
  brand: text("brand").notNull(),
  priceUsd: real("price_usd").notNull(),
  netPriceEur: real("net_price_eur"),
  rating: real("rating"),
  reviewCount: integer("review_count").notNull().default(0),
  monthlyBoughtMin: integer("monthly_bought_min"),
  soldCountCumulative: integer("sold_count_cumulative"),
  bsrRank: integer("bsr_rank"),
  inStock: integer("in_stock", { mode: "boolean" }),
  capturedAt: text("captured_at").notNull(),
});
