import dns from "node:dns/promises";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import type { BrowserContext } from "playwright";
import { REGION_CODES, type ProductType, type RegionCode, type RunStage } from "../../src/lib/schema";
import { initializeOrUpdateRunProgress } from "../../src/db/repository";
import { dismissGdprConsent } from "./gdpr-dismiss";

export function slugifyQuery(query: string): string {
  const base = query
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return base || "market-run";
}

export function generateRunId(slug: string): string {
  const stamp = new Date()
    .toISOString()
    .replace(/[-:T.Z]/g, "")
    .slice(0, 14);
  return `run_${slug.slice(0, 28)}_${stamp}`;
}

const DIGITAL_SAAS_HINTS = [
  "saas",
  "software",
  "app",
  "platform",
  "api",
  "crm",
  "erp",
  "extension",
  "chrome extension",
  "plugin",
  "ai tool",
  "chatbot",
  "automation",
  "analytics",
  "dashboard",
  "cloud",
  "subscription",
  "b2b",
  "workflow",
  "notion",
  "figma",
  "shopify app",
  "newsletter",
  "course",
  "template",
  "sdk",
];

export type MarketRegion = "global" | "us" | "de" | "fr" | "it" | "es" | "ro";

const RO_REGION_HINTS = [
  "romania",
  "romanian",
  "românia",
  "emag",
  "altex",
  "pcgarage",
  "compari",
  "evomag",
  "flanco",
  "bucuresti",
  "bucharest",
  "ron",
  "lei",
  ".ro",
];

const DE_REGION_HINTS = [
  "germany",
  "deutschland",
  "german",
  "idealo",
  "geizhals",
  "amazon.de",
  "ebay.de",
  ".de",
];

const FR_REGION_HINTS = [
  "france",
  "french",
  "français",
  "amazon.fr",
  "ebay.fr",
  ".fr",
];

const IT_REGION_HINTS = [
  "italy",
  "italia",
  "italian",
  "amazon.it",
  "ebay.it",
  ".it",
];

const ES_REGION_HINTS = [
  "spain",
  "españa",
  "spanish",
  "amazon.es",
  "ebay.es",
  ".es",
];

export function detectRegion(
  query: string,
  explicitRegion?: string
): MarketRegion {
  if (
    explicitRegion === "global" ||
    explicitRegion === "us" ||
    explicitRegion === "de" ||
    explicitRegion === "fr" ||
    explicitRegion === "it" ||
    explicitRegion === "es" ||
    explicitRegion === "ro"
  ) {
    return explicitRegion;
  }
  const lower = query.toLowerCase();
  if (RO_REGION_HINTS.some((kw) => lower.includes(kw))) return "ro";
  if (DE_REGION_HINTS.some((kw) => lower.includes(kw))) return "de";
  if (FR_REGION_HINTS.some((kw) => lower.includes(kw))) return "fr";
  if (IT_REGION_HINTS.some((kw) => lower.includes(kw))) return "it";
  if (ES_REGION_HINTS.some((kw) => lower.includes(kw))) return "es";
  return "global";
}

export function parseRegionsList(
  regionsFlag?: string,
  legacyRegionFlag?: string,
  query = ""
): RegionCode[] {
  if (regionsFlag) {
    const rawTokens = regionsFlag
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    if (rawTokens.includes("EU")) {
      console.warn(
        '[regions] "EU" is no longer a supported region. Use individual country codes: DE, FR, IT, ES.'
      );
    }
    const parsed = rawTokens.filter((s): s is RegionCode =>
      (REGION_CODES as readonly string[]).includes(s)
    );
    if (parsed.length > 0) return Array.from(new Set(parsed));
  }
  const single = detectRegion(query, legacyRegionFlag);
  if (single === "ro") return ["RO"];
  if (single === "de") return ["DE"];
  if (single === "fr") return ["FR"];
  if (single === "it") return ["IT"];
  if (single === "es") return ["ES"];
  if (single === "us") return ["US"];
  return [...REGION_CODES];
}

export function detectProductType(
  query: string,
  explicitType?: string
): ProductType {
  if (explicitType === "physical" || explicitType === "digital_saas") {
    return explicitType;
  }
  const lower = query.toLowerCase();
  const matchesDigital = DIGITAL_SAAS_HINTS.some((kw) => lower.includes(kw));
  return matchesDigital ? "digital_saas" : "physical";
}

const RUN_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

export function validateRunId(runId: string): string {
  if (!RUN_ID_PATTERN.test(runId)) {
    throw new Error(`Invalid runId format: ${runId}`);
  }
  return runId;
}

export function resolveRunDir(runId: string): string {
  const safeId = validateRunId(runId);
  const runsRoot = path.resolve(process.cwd(), "data", "runs");
  const candidate = path.resolve(runsRoot, safeId);
  if (!candidate.startsWith(`${runsRoot}${path.sep}`)) {
    throw new Error(`runId escapes runs directory: ${runId}`);
  }
  return candidate;
}

export function ensureRunRawDir(runId: string): string {
  const rawDir = path.join(resolveRunDir(runId), "raw");
  if (!fs.existsSync(rawDir)) {
    fs.mkdirSync(rawDir, { recursive: true });
  }
  return rawDir;
}

export function parseFlagArgs(argv: string[]): Record<string, string> {
  const result: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const eqIdx = token.indexOf("=");
      if (eqIdx > 2) {
        result[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next && !next.startsWith("--")) {
          result[key] = next;
          i++;
        } else {
          result[key] = "true";
        }
      }
    }
  }
  return result;
}

export function recordRunStage(params: {
  id: string;
  slug: string;
  query: string;
  productType: ProductType;
  regions?: RegionCode[];
  includeDtc?: boolean;
  status: RunStage;
  progressPercent: number;
  stageMessage: string;
}) {
  initializeOrUpdateRunProgress({
    id: params.id,
    slug: params.slug,
    query: params.query,
    productType: params.productType,
    regions: params.regions,
    includeDtc: params.includeDtc,
    status: params.status,
    progressPercent: params.progressPercent,
    stageMessage: params.stageMessage,
    rawDir: `data/runs/${params.id}/raw`,
  });
}

export function detectAntiBotOrCaptcha(text: string): boolean {
  const lower = text.toLowerCase();
  // Explicit challenge / block-page phrases (safe to match anywhere)
  if (
    lower.includes("enter the characters you see below") ||
    lower.includes("type the characters you see in this image") ||
    lower.includes("verify you are human") ||
    lower.includes("unusual traffic from your computer") ||
    lower.includes("captcha-delivery.com") ||
    lower.includes("our systems have detected unusual traffic")
  ) {
    return true;
  }

  // Title-based interstitial checks (Cloudflare / Akamai / PerimeterX / Amazon bot walls)
  const titleMatch = lower.match(/<title[^>]*>([\s\S]{0,160}?)<\/title>/);
  const title = titleMatch ? titleMatch[1] : "";
  if (
    title.includes("just a moment") ||
    title.includes("attention required") ||
    title.includes("access denied") ||
    title.includes("robot check") ||
    title.includes("are you a robot") ||
    title.includes("security check") ||
    title.includes("verificare de securitate")
  ) {
    return true;
  }

  // Widget markers (g-recaptcha / hcaptcha / cf-turnstile) appear legitimately inside
  // contact forms, newsletter widgets, and Shopify/WooCommerce/Magento JS bundles.
  // Only treat them as a bot gate when the page lacks real storefront/SERP markup.
  const hasWidgetMarker =
    lower.includes("g-recaptcha") ||
    lower.includes("cf-turnstile") ||
    lower.includes("hcaptcha");
  if (!hasWidgetMarker) return false;

  const looksLikeRealContent =
    lower.includes("application/ld+json") ||
    lower.includes("cdn.shopify.com") ||
    lower.includes("woocommerce") ||
    lower.includes("adaugă în coș") ||
    lower.includes("adauga in cos") ||
    lower.includes("add to cart") ||
    lower.includes("in den warenkorb") ||
    lower.includes("ajouter au panier") ||
    lower.includes("product-item") ||
    lower.includes("price-box") ||
    lower.includes('id="rso"') ||
    lower.includes('id="search"');

  return !looksLikeRealContent;
}

export function isPrivateOrLocalIp(ip: string): boolean {
  const normalized = ip.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!normalized) return true;

  // Unwrap IPv4-mapped IPv6 (e.g. ::ffff:127.0.0.1)
  if (normalized.startsWith("::ffff:")) {
    const v4 = normalized.slice("::ffff:".length);
    if (net.isIPv4(v4)) return isPrivateOrLocalIp(v4);
  }

  if (net.isIPv4(normalized)) {
    const parts = normalized.split(".").map(Number);
    if (parts.length !== 4 || parts.some((n) => Number.isNaN(n))) return true;
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }

  if (net.isIPv6(normalized)) {
    if (normalized === "::" || normalized === "::1") return true;
    if (normalized.startsWith("fe80:") || normalized.startsWith("fc") || normalized.startsWith("fd")) {
      return true;
    }
    return false;
  }

  return false;
}

export function isPrivateOrLocalHost(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) return true;
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal")
  ) {
    return true;
  }
  if (net.isIP(host)) {
    return isPrivateOrLocalIp(host);
  }
  return false;
}

export function isPublicHttpUrl(rawUrl: string): boolean {
  try {
    const u = new URL(rawUrl);
    if (u.protocol !== "http:" && u.protocol !== "https:") return false;
    return !isPrivateOrLocalHost(u.hostname);
  } catch {
    return false;
  }
}

export async function assertSafePublicUrlWithDns(rawUrl: string): Promise<URL> {
  const u = new URL(rawUrl);
  if (u.protocol !== "http:" && u.protocol !== "https:") {
    throw new Error(`Disallowed URL protocol: ${u.protocol}`);
  }
  if (isPrivateOrLocalHost(u.hostname)) {
    throw new Error(`Blocked private/local host: ${u.hostname}`);
  }
  if (!net.isIP(u.hostname)) {
    const records = await dns.lookup(u.hostname, { all: true });
    if (records.length === 0 || records.some((r) => isPrivateOrLocalIp(r.address))) {
      throw new Error(`Blocked private/local DNS resolution for host: ${u.hostname}`);
    }
  }
  return u;
}

export async function installPlaywrightSsrfGuard(context: BrowserContext): Promise<void> {
  await context.route("**/*", async (route) => {
    const reqUrl = route.request().url();
    try {
      const u = new URL(reqUrl);
      if (u.protocol === "http:" || u.protocol === "https:") {
        if (isPrivateOrLocalHost(u.hostname)) {
          await route.abort("blockedbyclient");
          return;
        }
      } else if (u.protocol === "file:") {
        await route.abort("blockedbyclient");
        return;
      }
      await route.continue();
    } catch {
      await route.abort("blockedbyclient");
    }
  });
}

/**
 * Strips invisible/control characters, collapses whitespace, and caps length
 * for untrusted scraped strings before they are stored or read by an LLM.
 */
export function sanitizeUntrustedText(value: string | null | undefined, maxLength = 500): string {
  if (!value) return "";
  return String(value)
    // Remove ASCII control chars (except space) and zero-width / bidirectional override chars
    .replace(/[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

export async function safeFetchText(
  url: string,
  timeoutMs = 12000,
  acceptLanguage = "en-US,en;q=0.9"
): Promise<{ ok: boolean; status: number; text: string; blockedReason?: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    let currentUrl = url;
    let res: Response | null = null;
    for (let hop = 0; hop < 4; hop++) {
      await assertSafePublicUrlWithDns(currentUrl);
      res = await fetch(currentUrl, {
        signal: controller.signal,
        redirect: "manual",
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
          Accept: "text/html,application/json;q=0.9,*/*;q=0.8",
          "Accept-Language": acceptLanguage,
        },
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) break;
        currentUrl = new URL(loc, currentUrl).toString();
        continue;
      }
      break;
    }
    if (!res) {
      return { ok: false, status: 0, text: "", blockedReason: "no_response" };
    }
    const text = await res.text();
    if (res.status === 429) {
      return { ok: false, status: 429, text, blockedReason: "rate_limited_429" };
    }
    if (res.status === 202 && currentUrl.includes("duckduckgo.com")) {
      return { ok: false, status: 202, text: "", blockedReason: "ddg_challenge_202" };
    }
    if (res.status === 403 || res.status === 503) {
      return { ok: false, status: res.status, text, blockedReason: `http_${res.status}` };
    }
    if (detectAntiBotOrCaptcha(text)) {
      return {
        ok: false,
        status: res.status,
        text: "",
        blockedReason: "captcha_or_bot_gate",
      };
    }
    return { ok: res.ok, status: res.status, text };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      text: "",
      blockedReason: err instanceof Error ? err.message : "fetch_failed",
    };
  } finally {
    clearTimeout(timer);
  }
}

export function writeJsonPretty(filePath: string, data: unknown) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  fs.writeFileSync(filePath, JSON.stringify(data, null, 2), "utf8");
}

const TRACKING_QUERY_PARAMS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "fbclid",
  "gclid",
  "yclid",
  "mc_cid",
  "mc_eid",
  "ref",
  "srsltid",
];

/**
 * Normalizes a product URL for deduplication (removes tracking params, hashes, www., trailing slash).
 * Also collapses compari.ro long click-redirect URLs to a compact searchable link when present.
 */
export function canonicalizeProductUrl(rawUrl: string): string {
  try {
    const u = new URL(rawUrl);
    u.hash = "";
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (host.endsWith(".compari.ro") && u.pathname.includes(".click")) {
      return `https://www.compari.ro/`;
    }
    if (host === "compari.ro" && u.pathname.toLowerCase() === "/jump.php") {
      const id = u.searchParams.get("Id");
      if (id) return `https://www.compari.ro/Jump.php?Id=${encodeURIComponent(id)}`;
    }
    for (const p of TRACKING_QUERY_PARAMS) {
      u.searchParams.delete(p);
    }
    const cleanPath = u.pathname.replace(/\/+$/, "") || "/";
    const search = u.searchParams.toString();
    return `https://${host}${cleanPath}${search ? `?${search}` : ""}`;
  } catch {
    return rawUrl.trim().toLowerCase();
  }
}

export function buildProductDedupKey(rawUrl: string, rawTitle: string): string {
  const canonUrl = canonicalizeProductUrl(rawUrl).toLowerCase();
  const titleKey = sanitizeUntrustedText(rawTitle, 120)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .slice(0, 48);
  return `${canonUrl}|${titleKey}`;
}

export interface SearchIndexResult {
  title: string;
  url: string;
  snippet: string;
}

/**
 * Queries DuckDuckGo HTML first and automatically falls back to Bing HTML search
 * when DuckDuckGo returns a 202 anti-bot challenge or error.
 */
function localeHintsFromKl(kl?: string): {
  acceptLanguage: string;
  cc?: string;
  setlang?: string;
} {
  switch ((kl || "").toLowerCase()) {
    case "ro-ro":
      return { acceptLanguage: "ro-RO,ro;q=0.9,en;q=0.7", cc: "RO", setlang: "ro" };
    case "de-de":
      return { acceptLanguage: "de-DE,de;q=0.9,en;q=0.7", cc: "DE", setlang: "de" };
    case "fr-fr":
      return { acceptLanguage: "fr-FR,fr;q=0.9,en;q=0.7", cc: "FR", setlang: "fr" };
    case "it-it":
      return { acceptLanguage: "it-IT,it;q=0.9,en;q=0.7", cc: "IT", setlang: "it" };
    case "es-es":
      return { acceptLanguage: "es-ES,es;q=0.9,en;q=0.7", cc: "ES", setlang: "es" };
    case "us-en":
      return { acceptLanguage: "en-US,en;q=0.9", cc: "US", setlang: "en" };
    default:
      return { acceptLanguage: "en-US,en;q=0.9" };
  }
}

export async function searchWebIndexWithFallback(params: {
  query: string;
  kl?: string;
  maxResults?: number;
  timeoutMs?: number;
}): Promise<{
  ok: boolean;
  engine: "duckduckgo_html" | "bing_html" | "none";
  results: SearchIndexResult[];
  blockedReason?: string;
}> {
  const maxResults = params.maxResults ?? 15;
  const timeoutMs = params.timeoutMs ?? 10000;
  const locale = localeHintsFromKl(params.kl);
  const ddgUrl = `https://html.duckduckgo.com/html/?q=${encodeURIComponent(params.query)}${
    params.kl ? `&kl=${encodeURIComponent(params.kl)}` : ""
  }`;

  const ddgRes = await safeFetchText(ddgUrl, timeoutMs, locale.acceptLanguage);
  let ddgReason = ddgRes.blockedReason || (ddgRes.ok ? "ddg_empty_dom" : "ddg_error");
  if (ddgRes.ok) {
    const results: SearchIndexResult[] = [];
    const regex =
      /<a[^>]*class="result__a"[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>[\s\S]*?(?:<a[^>]*class="result__snippet"[^>]*>([\s\S]*?)<\/a>)?/g;
    let m: RegExpExecArray | null;
    while ((m = regex.exec(ddgRes.text)) !== null && results.length < maxResults) {
      let href = m[1];
      if (href.includes("uddg=")) {
        const u = href.match(/uddg=([^&]+)/);
        if (u) href = decodeURIComponent(u[1]);
      }
      if (!isPublicHttpUrl(href)) continue;
      results.push({
        title: sanitizeUntrustedText(m[2].replace(/<[^>]+>/g, ""), 200),
        url: href,
        snippet: sanitizeUntrustedText((m[3] || "").replace(/<[^>]+>/g, ""), 320),
      });
    }
    if (results.length > 0) {
      return { ok: true, engine: "duckduckgo_html", results };
    }
    ddgReason = "ddg_empty_dom";
  }

  // Fallback: Bing HTML search (locale-scoped via cc/setlang when kl is known)
  const bingLocaleQs =
    locale.cc && locale.setlang ? `&cc=${locale.cc}&setlang=${locale.setlang}` : "";
  const bingUrl = `https://www.bing.com/search?q=${encodeURIComponent(params.query)}${bingLocaleQs}`;
  const bingRes = await safeFetchText(bingUrl, timeoutMs, locale.acceptLanguage);
  let bingReason = bingRes.blockedReason || (bingRes.ok ? "bing_empty_dom" : "bing_error");
  if (bingRes.ok) {
    const results: SearchIndexResult[] = [];
    const blockRegex = /<li[^>]*class="[^"]*\bb_algo\b[^"]*"[^>]*>([\s\S]*?)<\/li>/gi;
    let b: RegExpExecArray | null;
    while ((b = blockRegex.exec(bingRes.text)) !== null && results.length < maxResults) {
      const block = b[1];
      const linkMatch = block.match(/<h2[^>]*>\s*<a[^>]*href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
      if (!linkMatch) continue;
      const href = decodeBingUrl(linkMatch[1].replace(/&amp;/g, "&"));
      if (!isPublicHttpUrl(href)) continue;
      const snipMatch = block.match(/<p[^>]*>([\s\S]*?)<\/p>/i);
      results.push({
        title: sanitizeUntrustedText(linkMatch[2].replace(/<[^>]+>/g, ""), 200),
        url: href,
        snippet: sanitizeUntrustedText((snipMatch?.[1] || "").replace(/<[^>]+>/g, ""), 320),
      });
    }
    if (results.length > 0) {
      return { ok: true, engine: "bing_html", results };
    }
    bingReason = "bing_empty_dom";
  }

  return {
    ok: false,
    engine: "none",
    results: [],
    blockedReason: `ddg=${ddgReason}; bing=${bingReason}`,
  };
}

function decodeBingUrl(rawHref: string): string {
  try {
    const parsed = new URL(rawHref);
    if (parsed.hostname.includes("bing.com") && parsed.pathname.startsWith("/ck/a")) {
      const encoded = parsed.searchParams.get("u");
      if (encoded && encoded.startsWith("a1")) {
        const b64 = encoded.slice(2).replace(/-/g, "+").replace(/_/g, "/");
        const decoded = Buffer.from(b64, "base64").toString("utf8");
        if (decoded.startsWith("http")) return decoded;
      }
    }
  } catch {
    // Keep raw href
  }
  return rawHref;
}

/**
 * Headless Chromium search-index fallback used when plain HTTP fetch hits
 * anti-bot challenges (e.g. ddg_challenge_202) or empty CSR shells.
 * Strictly respects anti-bot gates: never solves or bypasses CAPTCHAs.
 */
export async function searchWebIndexWithPlaywright(
  context: BrowserContext,
  params: {
    query: string;
    kl?: string;
    maxResults?: number;
    timeoutMs?: number;
  }
): Promise<{
  ok: boolean;
  engine: "duckduckgo_pw" | "bing_pw" | "none";
  results: SearchIndexResult[];
  blockedReason?: string;
}> {
  const maxResults = params.maxResults ?? 15;
  const timeoutMs = params.timeoutMs ?? 12000;
  const locale = localeHintsFromKl(params.kl);
  const page = await context.newPage();
  const seen = new Set<string>();
  const collected: SearchIndexResult[] = [];
  let ddgStatus = "skipped";
  let bingStatus = "skipped";

  try {
    // 1. Try DuckDuckGo Web SERP (supports "More Results" pagination)
    try {
      const ddgUrl = `https://duckduckgo.com/?q=${encodeURIComponent(params.query)}${
        params.kl ? `&kl=${encodeURIComponent(params.kl)}` : ""
      }&ia=web`;
      await page.goto(ddgUrl, { waitUntil: "domcontentloaded", timeout: timeoutMs });
      await page.waitForTimeout(1800);
      await dismissGdprConsent(page).catch(() => {});
      const html = await page.content();
      if (detectAntiBotOrCaptcha(html)) {
        ddgStatus = "bot_gate";
      } else {
        for (let pageIdx = 0; pageIdx < 2 && collected.length < maxResults; pageIdx++) {
          const rawLinks = await page.evaluate(() => {
            const anchors = Array.from(
              document.querySelectorAll(
                'a[data-testid="result-title-a"], article h2 a, a.result__a'
              )
            );
            return anchors.map((a) => {
              const container = a.closest("article, li, div.result");
              const snippetEl = container?.querySelector(
                '[data-result="snippet"], .result__snippet, [class*="snippet"]'
              );
              return {
                href: (a as HTMLAnchorElement).href,
                title: (a.textContent || "").replace(/\s+/g, " ").trim(),
                snippet: (snippetEl?.textContent || "")
                  .replace(/\s+/g, " ")
                  .trim()
                  .slice(0, 320),
              };
            });
          });

          for (const link of rawLinks) {
            if (!link.href || !isPublicHttpUrl(link.href)) continue;
            const norm = link.href.split("#")[0];
            if (seen.has(norm)) continue;
            seen.add(norm);
            collected.push({
              title: sanitizeUntrustedText(link.title, 200),
              url: link.href,
              snippet: sanitizeUntrustedText(link.snippet, 320),
            });
            if (collected.length >= maxResults) break;
          }

          if (collected.length >= maxResults) break;
          const moreBtn = page.locator("button#more-results, a.result--more__btn").first();
          if ((await moreBtn.count()) > 0 && (await moreBtn.isVisible({ timeout: 600 }).catch(() => false))) {
            await moreBtn.click({ timeout: 1500 }).catch(() => {});
            await page.waitForTimeout(1400);
          } else {
            break;
          }
        }
        if (collected.length > 0) {
          return { ok: true, engine: "duckduckgo_pw", results: collected };
        }
        ddgStatus = "empty_dom";
      }
    } catch (err) {
      ddgStatus = err instanceof Error ? err.message.slice(0, 80) : "ddg_pw_error";
    }

    // 2. Fallback: Bing Web SERP (paginated up to 2 pages)
    try {
      const bingLocaleQs =
        locale.cc && locale.setlang ? `&cc=${locale.cc}&setlang=${locale.setlang}` : "";
      for (let pageIdx = 0; pageIdx < 2 && collected.length < maxResults; pageIdx++) {
        const first = pageIdx * 10 + 1;
        const bingUrl = `https://www.bing.com/search?q=${encodeURIComponent(
          params.query
        )}${bingLocaleQs}&first=${first}`;
        await page.goto(bingUrl, { waitUntil: "domcontentloaded", timeout: timeoutMs });
        await page.waitForTimeout(1400);
        await dismissGdprConsent(page).catch(() => {});
        const html = await page.content();
        if (detectAntiBotOrCaptcha(html)) {
          bingStatus = "bot_gate";
          break;
        }
        const rawLinks = await page.evaluate(() =>
          Array.from(document.querySelectorAll(".b_algo")).map((el) => {
            const a = el.querySelector("h2 a") as HTMLAnchorElement | null;
            const p = el.querySelector(".b_caption p, p");
            return {
              href: a?.href || "",
              title: (a?.textContent || "").replace(/\s+/g, " ").trim(),
              snippet: (p?.textContent || "").replace(/\s+/g, " ").trim().slice(0, 320),
            };
          })
        );
        for (const link of rawLinks) {
          if (!link.href) continue;
          const resolved = decodeBingUrl(link.href);
          if (!isPublicHttpUrl(resolved)) continue;
          const norm = resolved.split("#")[0];
          if (seen.has(norm)) continue;
          seen.add(norm);
          collected.push({
            title: sanitizeUntrustedText(link.title, 200),
            url: resolved,
            snippet: sanitizeUntrustedText(link.snippet, 320),
          });
          if (collected.length >= maxResults) break;
        }
        if (rawLinks.length === 0) break;
      }
      if (collected.length > 0) {
        return { ok: true, engine: "bing_pw", results: collected };
      }
      if (bingStatus === "skipped") bingStatus = "empty_dom";
    } catch (err) {
      bingStatus = err instanceof Error ? err.message.slice(0, 80) : "bing_pw_error";
    }

    return {
      ok: false,
      engine: "none",
      results: [],
      blockedReason: `ddg_pw=${ddgStatus}; bing_pw=${bingStatus}`,
    };
  } finally {
    await page.close().catch(() => {});
  }
}

export function parseLocalizedQueriesFlags(flags: Record<string, string>): Partial<Record<RegionCode, string>> {
  const out: Partial<Record<RegionCode, string>> = {};
  if (flags["queries-json"] || flags.queriesJson) {
    try {
      const parsed = JSON.parse(flags["queries-json"] || flags.queriesJson);
      for (const code of REGION_CODES) {
        if (parsed[code]) out[code] = String(parsed[code]).trim();
      }
    } catch {
      // Ignore malformed JSON flag
    }
  }
  const roQ = flags["query-ro"] || flags.queryRo;
  const deQ = flags["query-de"] || flags.queryDe;
  const frQ = flags["query-fr"] || flags.queryFr;
  const itQ = flags["query-it"] || flags.queryIt;
  const esQ = flags["query-es"] || flags.queryEs;
  const usQ = flags["query-us"] || flags.queryUs;
  if (roQ) out.RO = roQ.trim();
  if (deQ) out.DE = deQ.trim();
  if (frQ) out.FR = frQ.trim();
  if (itQ) out.IT = itQ.trim();
  if (esQ) out.ES = esQ.trim();
  if (usQ) out.US = usQ.trim();
  return out;
}
