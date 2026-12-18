import dns from "node:dns/promises";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import type { BrowserContext } from "playwright";
import type { ProductType, RegionCode, RunStage } from "../../src/lib/schema";
import { initializeOrUpdateRunProgress } from "../../src/db/repository";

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

export type MarketRegion = "global" | "us" | "eu" | "ro";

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

const EU_REGION_HINTS = [
  "europe",
  "european",
  "eu ",
  " eu",
  "germany",
  "deutschland",
  "france",
  "spain",
  "italy",
  "poland",
  "netherlands",
  "uk",
  "idealo",
  "allegro",
  "geizhals",
  "eur",
  "euro",
];

export function detectRegion(
  query: string,
  explicitRegion?: string
): MarketRegion {
  if (
    explicitRegion === "global" ||
    explicitRegion === "us" ||
    explicitRegion === "eu" ||
    explicitRegion === "ro"
  ) {
    return explicitRegion;
  }
  const lower = query.toLowerCase();
  if (RO_REGION_HINTS.some((kw) => lower.includes(kw))) return "ro";
  if (EU_REGION_HINTS.some((kw) => lower.includes(kw))) return "eu";
  return "global";
}

export function parseRegionsList(
  regionsFlag?: string,
  legacyRegionFlag?: string,
  query = ""
): RegionCode[] {
  if (regionsFlag) {
    const parsed = regionsFlag
      .split(",")
      .map((s) => s.trim().toUpperCase())
      .filter((s): s is RegionCode => s === "RO" || s === "EU" || s === "US");
    if (parsed.length > 0) return Array.from(new Set(parsed));
  }
  const single = detectRegion(query, legacyRegionFlag);
  if (single === "ro") return ["RO"];
  if (single === "eu") return ["EU"];
  if (single === "us") return ["US"];
  return ["RO", "EU", "US"];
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
  return (
    lower.includes("enter the characters you see below") ||
    lower.includes("type the characters you see in this image") ||
    lower.includes("g-recaptcha") ||
    lower.includes("cf-turnstile") ||
    lower.includes("hcaptcha") ||
    lower.includes("verify you are human") ||
    lower.includes("unusual traffic from your computer")
  );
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
  timeoutMs = 12000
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
          "Accept-Language": "en-US,en;q=0.9",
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
