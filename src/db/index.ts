import Database from "better-sqlite3";
import { drizzle, BetterSQLite3Database } from "drizzle-orm/better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import * as schema from "./schema";

export function getDbPath(): string {
  return process.env.MARKETQUARRY_DB_PATH || process.env.MARKETSCOPE_DB_PATH || path.join(process.cwd(), "data", "market.db");
}

function ensureDirectory(filePath: string) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
}

function addMissingColumns(
  sqlite: Database.Database,
  tableName: string,
  columnDefs: Array<{ name: string; sql: string }>
) {
  const existing = sqlite
    .prepare(`PRAGMA table_info(${tableName})`)
    .all() as Array<{ name: string }>;
  const existingNames = new Set(existing.map((c) => c.name));
  for (const col of columnDefs) {
    if (!existingNames.has(col.name)) {
      sqlite.exec(`ALTER TABLE ${tableName} ADD COLUMN ${col.name} ${col.sql};`);
    }
  }
}

export function initializeSqliteSchema(sqlite: Database.Database) {
  sqlite.pragma("journal_mode = WAL");
  sqlite.pragma("foreign_keys = ON");

  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS runs (
      id TEXT PRIMARY KEY,
      slug TEXT NOT NULL UNIQUE,
      query TEXT NOT NULL,
      product_type TEXT NOT NULL,
      regions_json TEXT NOT NULL DEFAULT '["RO","DE","FR","IT","ES","US"]',
      include_dtc INTEGER NOT NULL DEFAULT 1,
      status TEXT NOT NULL,
      progress_percent INTEGER NOT NULL DEFAULT 0,
      stage_message TEXT NOT NULL DEFAULT '',
      stage_history_json TEXT NOT NULL DEFAULT '[]',
      analytics_json TEXT,
      gtm_json TEXT,
      blueprint_json TEXT,
      search_intel_json TEXT,
      ad_intel_json TEXT,
      raw_dir TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      completed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS products (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      title TEXT NOT NULL,
      brand TEXT NOT NULL,
      platform TEXT NOT NULL,
      url TEXT NOT NULL,
      price REAL NOT NULL,
      currency TEXT NOT NULL DEFAULT 'USD',
      native_price REAL,
      native_currency TEXT,
      region_code TEXT NOT NULL DEFAULT 'US',
      country_code TEXT NOT NULL DEFAULT 'US',
      channel_type TEXT NOT NULL DEFAULT 'marketplace',
      cms_platform TEXT,
      gtin_ean TEXT,
      raw_price REAL,
      raw_currency TEXT,
      vat_included INTEGER NOT NULL DEFAULT 0,
      vat_rate REAL NOT NULL DEFAULT 0,
      net_price_eur REAL,
      gross_price_eur REAL,
      tracking_pixels_json TEXT NOT NULL DEFAULT '[]',
      shipping_signals_json TEXT,
      sales_signals_json TEXT,
      meta_ad_library_url TEXT,
      rating REAL,
      review_count INTEGER NOT NULL DEFAULT 0,
      review_velocity_monthly REAL,
      pricing_model TEXT NOT NULL,
      fulfillment_or_delivery TEXT NOT NULL,
      specs_json TEXT NOT NULL DEFAULT '[]',
      data_type TEXT NOT NULL,
      confidence TEXT NOT NULL,
      provenance_json TEXT NOT NULL,
      scraped_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_products_run_id ON products(run_id);

    CREATE TABLE IF NOT EXISTS pain_points (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      kind TEXT NOT NULL,
      rank INTEGER NOT NULL,
      theme TEXT NOT NULL,
      severity TEXT NOT NULL,
      mention_count INTEGER NOT NULL DEFAULT 0,
      share_percent REAL NOT NULL DEFAULT 0,
      summary TEXT NOT NULL,
      quotes_json TEXT NOT NULL DEFAULT '[]',
      provenance_json TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_pain_points_run_id ON pain_points(run_id);

    CREATE TABLE IF NOT EXISTS social_signals (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      platform TEXT NOT NULL,
      title TEXT NOT NULL,
      author TEXT NOT NULL,
      url TEXT NOT NULL,
      engagement_count INTEGER NOT NULL DEFAULT 0,
      comment_count INTEGER NOT NULL DEFAULT 0,
      published_at TEXT NOT NULL,
      summary TEXT NOT NULL,
      key_hooks_json TEXT NOT NULL DEFAULT '[]',
      quotes_json TEXT NOT NULL DEFAULT '[]',
      data_type TEXT NOT NULL,
      provenance_json TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_social_signals_run_id ON social_signals(run_id);

    CREATE TABLE IF NOT EXISTS gtm_assets (
      id TEXT PRIMARY KEY,
      run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      asset_type TEXT NOT NULL,
      payload_json TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_gtm_assets_run_id ON gtm_assets(run_id);

    CREATE TABLE IF NOT EXISTS product_snapshots (
      id TEXT PRIMARY KEY,
      canonical_url TEXT NOT NULL,
      run_id TEXT NOT NULL REFERENCES runs(id) ON DELETE CASCADE,
      region_code TEXT NOT NULL DEFAULT 'US',
      platform TEXT NOT NULL,
      title TEXT NOT NULL,
      brand TEXT NOT NULL,
      price_usd REAL NOT NULL,
      net_price_eur REAL,
      rating REAL,
      review_count INTEGER NOT NULL DEFAULT 0,
      monthly_bought_min INTEGER,
      sold_count_cumulative INTEGER,
      bsr_rank INTEGER,
      in_stock INTEGER,
      captured_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_product_snapshots_url ON product_snapshots(canonical_url);
    CREATE INDEX IF NOT EXISTS idx_product_snapshots_run_id ON product_snapshots(run_id);
  `);

  addMissingColumns(sqlite, "runs", [
    { name: "regions_json", sql: `TEXT NOT NULL DEFAULT '["RO","DE","FR","IT","ES","US"]'` },
    { name: "include_dtc", sql: "INTEGER NOT NULL DEFAULT 1" },
    { name: "search_intel_json", sql: "TEXT" },
    { name: "ad_intel_json", sql: "TEXT" },
  ]);

  addMissingColumns(sqlite, "products", [
    { name: "native_price", sql: "REAL" },
    { name: "native_currency", sql: "TEXT" },
    { name: "region_code", sql: "TEXT NOT NULL DEFAULT 'US'" },
    { name: "country_code", sql: "TEXT NOT NULL DEFAULT 'US'" },
    { name: "channel_type", sql: "TEXT NOT NULL DEFAULT 'marketplace'" },
    { name: "cms_platform", sql: "TEXT" },
    { name: "gtin_ean", sql: "TEXT" },
    { name: "raw_price", sql: "REAL" },
    { name: "raw_currency", sql: "TEXT" },
    { name: "vat_included", sql: "INTEGER NOT NULL DEFAULT 0" },
    { name: "vat_rate", sql: "REAL NOT NULL DEFAULT 0" },
    { name: "net_price_eur", sql: "REAL" },
    { name: "gross_price_eur", sql: "REAL" },
    { name: "tracking_pixels_json", sql: "TEXT NOT NULL DEFAULT '[]'" },
    { name: "shipping_signals_json", sql: "TEXT" },
    { name: "sales_signals_json", sql: "TEXT" },
    { name: "meta_ad_library_url", sql: "TEXT" },
  ]);

  migrateLegacyEuRegion(sqlite);
}

function migrateLegacyEuRegion(sqlite: Database.Database) {
  const hasEuProducts = sqlite
    .prepare("SELECT 1 FROM products WHERE region_code = 'EU' LIMIT 1")
    .get();
  if (hasEuProducts) {
    sqlite.exec(`
      UPDATE products
      SET region_code = CASE
        WHEN country_code IN ('FR', 'BE') THEN 'FR'
        WHEN country_code IN ('IT', 'GR') THEN 'IT'
        WHEN country_code IN ('ES', 'PT') THEN 'ES'
        ELSE 'DE'
      END
      WHERE region_code = 'EU';
    `);
  }

  const euRuns = sqlite
    .prepare(
      `SELECT id, regions_json FROM runs WHERE regions_json LIKE '%"EU"%'`
    )
    .all() as Array<{ id: string; regions_json: string }>;

  if (euRuns.length > 0) {
    const updateRun = sqlite.prepare(
      "UPDATE runs SET regions_json = ? WHERE id = ?"
    );
    for (const run of euRuns) {
      try {
        const parsed = JSON.parse(run.regions_json);
        if (!Array.isArray(parsed)) continue;
        const expanded: string[] = [];
        for (const r of parsed) {
          if (r === "EU") {
            expanded.push("DE", "FR", "IT", "ES");
          } else if (typeof r === "string") {
            expanded.push(r);
          }
        }
        const deduped = Array.from(new Set(expanded));
        updateRun.run(JSON.stringify(deduped), run.id);
      } catch {
        updateRun.run(JSON.stringify(["RO", "DE", "FR", "IT", "ES", "US"]), run.id);
      }
    }
  }
}

type DbInstance = {
  sqlite: Database.Database;
  db: BetterSQLite3Database<typeof schema>;
};

const globalForDb = globalThis as unknown as {
  __marketquarryDb?: DbInstance;
};

export function createDbConnection(dbPath = getDbPath()): DbInstance {
  ensureDirectory(dbPath);
  const sqlite = new Database(dbPath);
  initializeSqliteSchema(sqlite);
  const db = drizzle(sqlite, { schema });
  return { sqlite, db };
}

export function getDb(): DbInstance {
  if (!globalForDb.__marketquarryDb) {
    globalForDb.__marketquarryDb = createDbConnection();
  }
  return globalForDb.__marketquarryDb;
}
