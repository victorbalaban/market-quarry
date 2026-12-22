import fs from "node:fs";
import path from "node:path";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { eq } from "drizzle-orm";
import { getDb } from "../src/db/index";
import { productSnapshots, runs } from "../src/db/schema";
import {
  AdIntelSchema,
  type AdIntel,
  type AdIntelDiagnostic,
  type BrandAdAudit,
  type ChannelType,
  type CompetitorAd,
  type ProductItem,
  type RegionCode,
} from "../src/lib/schema";
import { dismissGdprConsent } from "./lib/gdpr-dismiss";
import {
  detectAntiBotOrCaptcha,
  ensureRunRawDir,
  installPlaywrightSsrfGuard,
  parseFlagArgs,
  resolveRunDir,
  sanitizeUntrustedText,
  writeJsonPretty,
} from "./lib/run-utils";

const GENERIC_SKIP_BRANDS = new Set([
  "",
  "unbranded",
  "unknown",
  "generic",
  "marketplace",
  "ro retailer",
  "de retailer",
  "fr retailer",
  "it retailer",
  "es retailer",
  "eu retailer",
  "amazon",
  "ebay",
  "etsy",
  "etsy seller",
  "emag",
  "walmart",
]);

function extractDomain(rawUrl: string): string {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "").toLowerCase();
  } catch {
    return "";
  }
}

function isMarketplaceDomain(domain: string): boolean {
  return /(amazon|ebay|etsy|walmart|emag|compari|altex|trendyol|idealo|allegro|bol\.com|aliexpress|temu)\./i.test(
    domain
  );
}

function buildMetaAdLibraryUrl(query: string, regionCode: RegionCode): string {
  const country = regionCode === "RO" || regionCode === "DE" || regionCode === "FR" || regionCode === "IT" || regionCode === "ES" || regionCode === "US"
    ? regionCode
    : "ALL";
  return `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${country}&q=${encodeURIComponent(
    query
  )}&search_type=keyword_unordered`;
}

function buildGoogleAdsTransparencyUrl(domainOrBrand: string, regionCode: RegionCode): string {
  const regionParam =
    regionCode === "US"
      ? "US"
      : regionCode === "DE" || regionCode === "FR" || regionCode === "IT" || regionCode === "ES" || regionCode === "RO"
        ? regionCode
        : "anywhere";
  return `https://adstransparency.google.com/?region=${regionParam}&domain=${encodeURIComponent(
    domainOrBrand
  )}`;
}

function parseStartedRunningDate(text: string): { startedAt: string | null; daysActive: number | null } {
  const match = text.match(
    /(?:Started running on|Gestartet am|Diffus[ée]e? depuis le|Iniziata il|Empez[oó] el)\s+([A-Za-z0-9,.\s]{5,24})/i
  );
  if (!match) return { startedAt: null, daysActive: null };
  const rawDate = match[1].trim().replace(/\s+/g, " ");
  const parsed = Date.parse(rawDate);
  if (Number.isNaN(parsed)) {
    return { startedAt: rawDate.slice(0, 32), daysActive: null };
  }
  const days = Math.max(0, Math.round((Date.now() - parsed) / 86_400_000));
  return {
    startedAt: new Date(parsed).toISOString().slice(0, 10),
    daysActive: days <= 3650 ? days : null,
  };
}

function detectAdFormat(text: string, hasVideo: boolean, imgCount: number): CompetitorAd["format"] {
  if (hasVideo) return "video";
  if (imgCount >= 2 || /\bcarousel\b/i.test(text)) return "carousel";
  if (imgCount === 1) return "image";
  if (text.length > 10) return "text";
  return "unknown";
}

async function scrapeMetaAdLibraryBrand(
  page: Page,
  target: { brand: string; domain: string; regionCode: RegionCode; channelType: ChannelType },
  maxAdsPerBrand: number
): Promise<{
  audit: BrandAdAudit;
  ads: CompetitorAd[];
  diagnostic: AdIntelDiagnostic;
}> {
  const searchTerm =
    target.channelType === "independent_dtc" && target.domain && !isMarketplaceDomain(target.domain)
      ? target.domain
      : target.brand;
  const metaAdLibraryUrl = buildMetaAdLibraryUrl(searchTerm, target.regionCode);
  const googleAdsTransparencyUrl = buildGoogleAdsTransparencyUrl(
    !isMarketplaceDomain(target.domain) ? target.domain : target.brand,
    target.regionCode
  );

  try {
    await page.goto(metaAdLibraryUrl, {
      waitUntil: "domcontentloaded",
      timeout: 15000,
    });
    await dismissGdprConsent(page);
    await page.waitForTimeout(2200);

    const html = await page.content();
    const bodyText = await page.evaluate(() => document.body?.innerText?.slice(0, 20000) || "");

    if (
      detectAntiBotOrCaptcha(html) ||
      /you must log in|log in to continue|please verify you are human|unsupported browser/i.test(
        bodyText
      )
    ) {
      return {
        audit: {
          brand: target.brand,
          domain: target.domain || searchTerm,
          regionCode: target.regionCode,
          channelType: target.channelType,
          metaAdLibraryUrl,
          googleAdsTransparencyUrl,
          activeAdsFound: 0,
          longestAdDays: null,
          status: "blocked",
          note: "Meta Ad Library login/bot gate encountered (no bypass attempted)",
        },
        ads: [],
        diagnostic: {
          source: "meta_ad_library",
          brand: target.brand,
          regionCode: target.regionCode,
          status: "blocked",
          count: 0,
          note: "login_or_bot_gate",
        },
      };
    }

    if (/no ads match your search criteria|0 results|keine anzeigen/i.test(bodyText)) {
      return {
        audit: {
          brand: target.brand,
          domain: target.domain || searchTerm,
          regionCode: target.regionCode,
          channelType: target.channelType,
          metaAdLibraryUrl,
          googleAdsTransparencyUrl,
          activeAdsFound: 0,
          longestAdDays: null,
          status: "empty",
        },
        ads: [],
        diagnostic: {
          source: "meta_ad_library",
          brand: target.brand,
          regionCode: target.regionCode,
          status: "empty",
          count: 0,
        },
      };
    }

    const rawCards = await page.evaluate((limit) => {
      const candidates = Array.from(document.querySelectorAll("div")).filter((el) => {
        const txt = el.innerText || "";
        return (
          txt.includes("Started running on") ||
          txt.includes("Gestartet am") ||
          txt.includes("Diffusée depuis le") ||
          txt.includes("Iniziata il") ||
          txt.includes("Empezó el")
        ) && txt.length >= 60 && txt.length <= 2200;
      });
      // Prefer innermost matching cards
      const unique: HTMLElement[] = [];
      for (const el of candidates) {
        const hasChildMatch = candidates.some((other) => other !== el && el.contains(other));
        if (!hasChildMatch) unique.push(el);
      }
      return unique.slice(0, limit).map((el) => {
        const text = (el.innerText || "").replace(/\s+/g, " ").trim();
        const hasVideo = Boolean(el.querySelector("video"));
        const imgCount = el.querySelectorAll("img").length;
        const buttons = Array.from(el.querySelectorAll("a, button"))
          .map((b) => (b.textContent || "").trim())
          .filter((t) => /^(shop now|learn more|buy now|sign up|order now|get offer|jetzt kaufen|mehr dazu|acheter|en savoir plus|acquista|scopri di più|comprar|más información)$/i.test(t));
        const destLink = Array.from(el.querySelectorAll("a[href]"))
          .map((a) => (a as HTMLAnchorElement).href)
          .find((h) => h.startsWith("http") && !h.includes("facebook.com/ads/library"));
        return {
          text,
          hasVideo,
          imgCount,
          cta: buttons[0] || null,
          destLink: destLink || null,
        };
      });
    }, maxAdsPerBrand);

    const ads: CompetitorAd[] = [];
    let longestAdDays: number | null = null;
    for (let i = 0; i < rawCards.length; i++) {
      const card = rawCards[i];
      const { startedAt, daysActive } = parseStartedRunningDate(card.text);
      if (daysActive !== null && (longestAdDays === null || daysActive > longestAdDays)) {
        longestAdDays = daysActive;
      }
      const copySnippet = sanitizeUntrustedText(
        card.text
          .replace(/Library ID:\s*\d+/gi, "")
          .replace(/Active|Inactive/gi, "")
          .trim(),
        320
      );
      if (copySnippet.length < 15) continue;

      const destinationUrl =
        card.destLink && /^https?:\/\//i.test(card.destLink) && !card.destLink.includes("l.facebook.com")
          ? card.destLink
          : null;

      ads.push({
        id: `ad_meta_${target.regionCode.toLowerCase()}_${target.brand.toLowerCase().replace(/[^a-z0-9]+/g, "_").slice(0, 16)}_${i}`,
        brand: target.brand,
        platform: "meta_ad_library",
        regionCode: target.regionCode,
        adLibraryUrl: metaAdLibraryUrl,
        copyText: copySnippet,
        ctaLabel: card.cta,
        format: detectAdFormat(card.text, card.hasVideo, card.imgCount),
        startedAt,
        daysActive,
        isActive: true,
        engagementCount: null,
        destinationUrl,
        provenance: {
          dataType: "verified",
          confidence: daysActive !== null ? "high" : "medium",
          sourceUrls: [metaAdLibraryUrl],
          quotes: [],
          methodology: "Scraped directly from public Meta Ad Library search results (active ads).",
          sampleSize: 1,
        },
      });
    }

    return {
      audit: {
        brand: target.brand,
        domain: target.domain || searchTerm,
        regionCode: target.regionCode,
        channelType: target.channelType,
        metaAdLibraryUrl,
        googleAdsTransparencyUrl,
        activeAdsFound: ads.length,
        longestAdDays,
        status: ads.length > 0 ? "ok" : "empty",
      },
      ads,
      diagnostic: {
        source: "meta_ad_library",
        brand: target.brand,
        regionCode: target.regionCode,
        status: ads.length > 0 ? "ok" : "empty",
        count: ads.length,
      },
    };
  } catch (err) {
    return {
      audit: {
        brand: target.brand,
        domain: target.domain || searchTerm,
        regionCode: target.regionCode,
        channelType: target.channelType,
        metaAdLibraryUrl,
        googleAdsTransparencyUrl,
        activeAdsFound: 0,
        longestAdDays: null,
        status: "error",
        note: err instanceof Error ? err.message.slice(0, 80) : "meta_error",
      },
      ads: [],
      diagnostic: {
        source: "meta_ad_library",
        brand: target.brand,
        regionCode: target.regionCode,
        status: "error",
        count: 0,
        note: err instanceof Error ? err.message.slice(0, 80) : "meta_error",
      },
    };
  }
}

function extractYoutubeHookAds(runDir: string): {
  ads: CompetitorAd[];
  diagnostic: AdIntelDiagnostic;
} {
  const socialPath = path.join(runDir, "raw", "social_raw.json");
  if (!fs.existsSync(socialPath)) {
    return {
      ads: [],
      diagnostic: { source: "youtube_ad_hooks", status: "empty", count: 0, note: "no social_raw.json" },
    };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(socialPath, "utf8"));
    const signals: Array<{
      platform?: string;
      title?: string;
      author?: string;
      url?: string;
      engagementCount?: number;
      keyHooks?: string[];
      publishedAt?: string;
    }> = Array.isArray(raw.signals) ? raw.signals : [];

    const yt = signals
      .filter((s) => s.platform === "youtube" && s.url && /^https?:\/\//i.test(s.url))
      .sort((a, b) => (b.engagementCount ?? 0) - (a.engagementCount ?? 0))
      .slice(0, 6);

    const ads: CompetitorAd[] = yt.map((s, idx) => ({
      id: `ad_yt_hook_${idx}`,
      brand: sanitizeUntrustedText(s.author || "YouTube Creator", 60),
      platform: "youtube_ad_hook",
      regionCode: "US",
      adLibraryUrl: s.url!,
      copyText: sanitizeUntrustedText(
        (s.keyHooks && s.keyHooks[0]) || s.title || "Video hook",
        240
      ),
      ctaLabel: "Watch Hook",
      format: "video",
      startedAt: s.publishedAt?.slice(0, 10) ?? null,
      daysActive: null,
      isActive: true,
      engagementCount: s.engagementCount ?? 0,
      destinationUrl: s.url!,
      provenance: {
        dataType: "verified",
        confidence: (s.engagementCount ?? 0) >= 500 ? "high" : "medium",
        sourceUrls: [s.url!],
        quotes: [],
        methodology: "Extracted directly from scraped high-engagement YouTube titles & opening hooks (organic creator benchmark, not paid ad spend).",
        sampleSize: 1,
      },
    }));

    return {
      ads,
      diagnostic: {
        source: "youtube_ad_hooks",
        status: ads.length > 0 ? "ok" : "empty",
        count: ads.length,
      },
    };
  } catch {
    return {
      ads: [],
      diagnostic: { source: "youtube_ad_hooks", status: "error", count: 0 },
    };
  }
}

function loadRunProducts(runDir: string): ProductItem[] {
  const validatedPath = path.join(runDir, "validated_payload.json");
  if (fs.existsSync(validatedPath)) {
    const parsed = JSON.parse(fs.readFileSync(validatedPath, "utf8"));
    if (Array.isArray(parsed.products)) return parsed.products;
  }
  const commercePath = path.join(runDir, "raw", "commerce_raw.json");
  const dtcPath = path.join(runDir, "raw", "dtc_raw.json");
  const out: ProductItem[] = [];
  if (fs.existsSync(commercePath)) {
    out.push(...(JSON.parse(fs.readFileSync(commercePath, "utf8")).products ?? []));
  }
  if (fs.existsSync(dtcPath)) {
    out.push(...(JSON.parse(fs.readFileSync(dtcPath, "utf8")).products ?? []));
  }
  return out;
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

function seedSnapshotsForExistingRun(runId: string, products: ProductItem[]) {
  if (products.length === 0) return;
  const { db } = getDb();
  const existing = db
    .select({ id: productSnapshots.id })
    .from(productSnapshots)
    .where(eq(productSnapshots.runId, runId))
    .all();
  if (existing.length > 0) return;

  db.insert(productSnapshots)
    .values(
      products.map((p) => ({
        id: `${runId}__snap__${p.id}`.slice(0, 180),
        canonicalUrl: canonicalSnapshotUrl(p.url),
        runId,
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
        capturedAt: p.scrapedAt || new Date().toISOString(),
      }))
    )
    .onConflictDoNothing()
    .run();
}

async function main() {
  const flags = parseFlagArgs(process.argv.slice(2));
  const runId = flags.runId;
  const shouldCommit = flags.commit === "true" || flags.commit === "1";
  const maxBrands = Math.max(1, Math.min(12, Number(flags.maxBrands || 6)));

  if (!runId) {
    console.error(
      "Usage: npx tsx scripts/scrape_ads.ts --runId <runId> [--maxBrands 6] [--commit true]"
    );
    process.exit(1);
  }

  const runDir = resolveRunDir(runId);
  const rawDir = ensureRunRawDir(runId);
  const products = loadRunProducts(runDir);

  // Pick top DTC storefronts first (best Meta Ad Library match), then top-reviewed brands
  const seen = new Set<string>();
  const targets: Array<{
    brand: string;
    domain: string;
    regionCode: RegionCode;
    channelType: ChannelType;
    priority: number;
  }> = [];

  for (const p of products) {
    const cleanBrand = p.brand.trim();
    const domain = extractDomain(p.url);
    const isDtc = p.channelType === "independent_dtc" && !isMarketplaceDomain(domain);
    const key = isDtc ? domain : cleanBrand.toLowerCase();
    if (!key || GENERIC_SKIP_BRANDS.has(cleanBrand.toLowerCase()) && !isDtc) continue;
    if (seen.has(key)) continue;
    seen.add(key);

    targets.push({
      brand: cleanBrand || domain.split(".")[0],
      domain,
      regionCode: p.regionCode,
      channelType: p.channelType,
      priority: (isDtc ? 10_000 : 0) + (p.trackingPixels?.includes("Meta Pixel") ? 5_000 : 0) + p.reviewCount,
    });
  }

  targets.sort((a, b) => b.priority - a.priority);
  const selectedTargets = targets.slice(0, maxBrands);

  const ads: CompetitorAd[] = [];
  const brandsChecked: BrandAdAudit[] = [];
  const diagnostics: AdIntelDiagnostic[] = [];

  let browser: Browser | null = null;
  let context: BrowserContext | null = null;
  try {
    try {
      browser = await chromium.launch({
        channel: "chrome",
        headless: true,
        args: ["--disable-blink-features=AutomationControlled"],
      });
    } catch {
      browser = await chromium.launch({
        headless: true,
        args: ["--disable-blink-features=AutomationControlled"],
      });
    }
    context = await browser.newContext({
      userAgent:
        "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      viewport: { width: 1280, height: 800 },
      locale: "en-US",
    });
    await installPlaywrightSsrfGuard(context);
    const page = await context.newPage();

    for (const target of selectedTargets) {
      const res = await scrapeMetaAdLibraryBrand(page, target, 4);
      brandsChecked.push(res.audit);
      ads.push(...res.ads);
      diagnostics.push(res.diagnostic);
    }
    await page.close();
  } catch (err) {
    diagnostics.push({
      source: "meta_ad_library",
      status: "error",
      count: 0,
      note: err instanceof Error ? err.message.slice(0, 80) : "browser_launch_failed",
    });
  } finally {
    if (context) await context.close().catch(() => {});
    if (browser) await browser.close().catch(() => {});
  }

  // Also include verified high-engagement YouTube hooks from social_raw.json
  const yt = extractYoutubeHookAds(runDir);
  ads.push(...yt.ads);
  diagnostics.push(yt.diagnostic);

  // Sort Meta ads by longevity (daysActive desc), then YouTube hooks by engagement desc
  ads.sort((a, b) => {
    const aMeta = a.platform === "meta_ad_library" ? 1 : 0;
    const bMeta = b.platform === "meta_ad_library" ? 1 : 0;
    if (aMeta !== bMeta) return bMeta - aMeta;
    const aDays = a.daysActive ?? -1;
    const bDays = b.daysActive ?? -1;
    if (aDays !== bDays) return bDays - aDays;
    return (b.engagementCount ?? 0) - (a.engagementCount ?? 0);
  });

  const metaAdsCount = ads.filter((a) => a.platform === "meta_ad_library").length;
  const ytHooksCount = ads.filter((a) => a.platform === "youtube_ad_hook").length;
  const sourceUrls = Array.from(
    new Set([...ads.map((a) => a.adLibraryUrl), ...brandsChecked.map((b) => b.metaAdLibraryUrl)])
  ).slice(0, 12);

  const payload: AdIntel = AdIntelSchema.parse({
    collectedAt: new Date().toISOString(),
    ads,
    brandsChecked,
    diagnostics,
    provenance: {
      dataType: metaAdsCount > 0 || ytHooksCount > 0 ? "verified" : "estimated",
      confidence:
        metaAdsCount >= 3
          ? "high"
          : metaAdsCount >= 1 || ytHooksCount >= 3
            ? "medium"
            : "low",
      sourceUrls,
      quotes: [],
      formula: "daysActive = round((today - startedRunningDate) / 86400s)",
      methodology: `Audited ${brandsChecked.length} competitor brands/domains on public Meta Ad Library (${metaAdsCount} active paid ads captured) and extracted ${ytHooksCount} verified YouTube hook benchmarks. Direct Meta & Google Ads Transparency links provided for manual verification when platforms gate automated requests.`,
      sampleSize: brandsChecked.length + ads.length,
    },
  });

  const outPath = path.join(rawDir, "ad_intel.json");
  writeJsonPretty(outPath, payload);

  if (shouldCommit) {
    const { db } = getDb();
    db.update(runs)
      .set({
        adIntelJson: JSON.stringify(payload),
        updatedAt: new Date().toISOString(),
      })
      .where(eq(runs.id, runId))
      .run();
    seedSnapshotsForExistingRun(runId, products);
  }

  console.log(
    JSON.stringify(
      {
        adIntelFile: path.relative(process.cwd(), outPath),
        committedToDb: shouldCommit,
        brandsChecked: brandsChecked.length,
        metaAdsFound: metaAdsCount,
        youtubeHooksFound: ytHooksCount,
        blockedBrands: brandsChecked.filter((b) => b.status === "blocked").length,
        dataType: payload.provenance.dataType,
        confidence: payload.provenance.confidence,
      },
      null,
      2
    )
  );
}

main().catch((err) => {
  console.error("[scrape_ads] Failed:", err);
  process.exit(1);
});
