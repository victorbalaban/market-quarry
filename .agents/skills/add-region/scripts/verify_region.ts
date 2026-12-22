import fs from "node:fs";
import path from "node:path";
import { REGION_CODES, type RegionCode } from "../../../../src/lib/schema";
import {
  COUNTRY_DEFAULT_CURRENCY,
  COUNTRY_STANDARD_VAT,
  FALLBACK_EUR_RATES,
  inferCountryAndRegionFromUrlOrPlatform,
} from "../../../../src/lib/fx-vat";
import {
  parseLocalizedQueriesFlags,
  parseRegionsList,
} from "../../../../scripts/lib/run-utils";
import { buildLocalizedCommercialQueries } from "../../../../scripts/lib/serp-discovery";

interface CheckResult {
  layer: string;
  status: "pass" | "warn" | "fail";
  detail: string;
}

const REGION_TLD_MAP: Partial<Record<RegionCode, string>> = {
  RO: "ro",
  DE: "de",
  FR: "fr",
  IT: "it",
  ES: "es",
  US: "com",
};

const KNOWN_SOURCE_HINTS: Record<
  string,
  { gdpr: string[]; cta: string[]; shipping: string[]; ytSuffix: string; redditSub: string }
> = {
  RO: {
    gdpr: ["accept[ăa]\\s*toate", "sunt\\s*de\\s*acord"],
    cta: ["adaugă în coș", "adauga in cos"],
    shipping: ["ramburs", "easybox", "livrare gratuita", "în stoc"],
    ytSuffix: "pareri",
    redditSub: "r/Romania",
  },
  DE: {
    gdpr: ["alle\\s*akzeptieren"],
    cta: ["in den warenkorb", "jetzt kaufen"],
    shipping: ["nachnahme", "packstation", "versandkostenfrei", "auf lager"],
    ytSuffix: "erfahrung test",
    redditSub: "r/de",
  },
  FR: {
    gdpr: ["tout\\s*accepter"],
    cta: ["ajouter au panier"],
    shipping: ["paiement", "mondial relay", "livraison gratuite", "en stock"],
    ytSuffix: "avis test",
    redditSub: "r/france",
  },
  IT: {
    gdpr: ["accetta\\s*tutto"],
    cta: ["aggiungi al carrello", "acquista ora"],
    shipping: ["contrassegno", "punto ritiro", "spedizione gratuita", "disponibile"],
    ytSuffix: "recensione",
    redditSub: "r/italy",
  },
  ES: {
    gdpr: ["aceptar\\s*todo"],
    cta: ["añadir al carrito", "comprar ahora"],
    shipping: ["contrareembolso", "punto pack", "gratuito", "agotado"],
    ytSuffix: "reseña opinion",
    redditSub: "r/spain",
  },
  US: {
    gdpr: ["accept\\s*all"],
    cta: ["add to cart", "buy now"],
    shipping: ["cash on delivery", "free shipping", "in stock"],
    ytSuffix: "",
    redditSub: "site:reddit.com",
  },
};

function readRepoFile(relPath: string): string {
  return fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
}

function verifyRegion(code: string): { region: string; checks: CheckResult[]; failed: number; warned: number } {
  const upper = code.trim().toUpperCase();
  const lower = upper.toLowerCase();
  const checks: CheckResult[] = [];

  const scrapeCommerceSrc = readRepoFile("scripts/scrape_commerce.ts");
  const scrapeDtcSrc = readRepoFile("scripts/scrape_independent_dtc.ts");
  const serpSrc = readRepoFile("scripts/lib/serp-discovery.ts");
  const runUtilsSrc = readRepoFile("scripts/lib/run-utils.ts");
  const gdprSrc = readRepoFile("scripts/lib/gdpr-dismiss.ts");
  const fingerprintSrc = readRepoFile("scripts/lib/fingerprint.ts");
  const socialComSrc = readRepoFile("scripts/lib/social-commerce-adapters.ts");
  const socialVocSrc = readRepoFile("scripts/scrape_social.ts");
  const sandboxSrc = readRepoFile("src/components/dashboard/BlueprintSandboxView.tsx");
  const overviewSrc = readRepoFile("src/components/dashboard/OverviewView.tsx");

  // 1. Schema
  const inSchema = (REGION_CODES as readonly string[]).includes(upper);
  checks.push({
    layer: "schema.ts (REGION_CODES)",
    status: inSchema ? "pass" : "fail",
    detail: inSchema
      ? `${upper} present in REGION_CODES`
      : `${upper} missing from REGION_CODES`,
  });

  // 2. FX & VAT
  const hasVat = Object.prototype.hasOwnProperty.call(COUNTRY_STANDARD_VAT, upper);
  const defaultCur = COUNTRY_DEFAULT_CURRENCY[upper];
  const hasFx = Boolean(defaultCur && Object.prototype.hasOwnProperty.call(FALLBACK_EUR_RATES, defaultCur));
  checks.push({
    layer: "fx-vat.ts (VAT + Currency + FX)",
    status: hasVat && defaultCur && hasFx ? "pass" : "fail",
    detail: `vat=${hasVat ? COUNTRY_STANDARD_VAT[upper] : "MISSING"}, currency=${defaultCur ?? "MISSING"}, fxRate=${hasFx ? FALLBACK_EUR_RATES[defaultCur] : "MISSING"}`,
  });

  // 3. URL inference
  const tld = REGION_TLD_MAP[upper as RegionCode] ?? lower;
  const inferred = inferCountryAndRegionFromUrlOrPlatform(`https://www.example.${tld}/product/1`, "shopify_dtc");
  const inferOk = inferred.regionCode === upper && inferred.countryCode === upper;
  checks.push({
    layer: "fx-vat.ts (URL inference)",
    status: inferOk ? "pass" : "fail",
    detail: `example.${tld} -> region=${inferred.regionCode}, country=${inferred.countryCode}`,
  });

  // 4. CLI flags & locale hints
  const parsedList = parseRegionsList(upper);
  const parsedLoc = parseLocalizedQueriesFlags({ [`query-${lower}`]: "test query" });
  const hasLocaleHint =
    runUtilsSrc.includes(`"${lower}-${lower}"`) ||
    (upper === "US" && runUtilsSrc.includes(`"us-en"`));
  const cliOk =
    parsedList.length === 1 &&
    parsedList[0] === upper &&
    (parsedLoc as Record<string, string | undefined>)[upper] === "test query" &&
    hasLocaleHint;
  checks.push({
    layer: "run-utils.ts (CLI + localeHints)",
    status: cliOk ? "pass" : "fail",
    detail: `parseRegionsList=${JSON.stringify(parsedList)}, --query-${lower}=${Boolean((parsedLoc as Record<string, string | undefined>)[upper])}, localeHint=${hasLocaleHint}`,
  });

  // 5. Commerce scrape block & comparator
  const hasCommerceBlock = scrapeCommerceSrc.includes(`regions.includes("${upper}")`);
  const hasContext = scrapeCommerceSrc.includes(`${upper}: ${lower}Context`);
  const hasComparator =
    upper === "US"
      ? true
      : upper === "RO"
        ? scrapeCommerceSrc.includes("scrapeCompariRoAdapter")
        : scrapeCommerceSrc.includes(`domain: "idealo.${lower}"`);
  checks.push({
    layer: "scrape_commerce.ts (Marketplaces + Comparator)",
    status: hasCommerceBlock && hasContext && hasComparator ? "pass" : "fail",
    detail: `regionBlock=${hasCommerceBlock}, localizedContext=${hasContext}, priceComparator=${hasComparator}`,
  });

  // 6. SERP DTC discovery
  const queries = inSchema
    ? buildLocalizedCommercialQueries("test product", [upper as RegionCode], "physical")
    : [];
  const hasLocalTldMap = serpSrc.includes(`${upper}: [`);
  const hasPrimaryTld = upper === "US" || serpSrc.includes(`${upper}: ".${tld}"`);
  const serpOk = queries.length >= 2 && hasLocalTldMap && hasPrimaryTld;
  checks.push({
    layer: "serp-discovery.ts (DTC queries + TLD boost)",
    status: serpOk ? "pass" : "fail",
    detail: `physicalQueries=${queries.length} (${queries.map((q) => q.localizedQuery).join(" | ")}), localTldMap=${hasLocalTldMap}, primaryTldBoost=${hasPrimaryTld}`,
  });

  // 7. Standalone DTC contexts
  const dtcHasContext = scrapeDtcSrc.includes(`${upper}: ${lower}Context`);
  checks.push({
    layer: "scrape_independent_dtc.ts (standalone contexts)",
    status: dtcHasContext ? "pass" : "fail",
    detail: dtcHasContext
      ? `contextsByRegion.${upper} wired`
      : `Missing contextsByRegion.${upper} in standalone main()`,
  });

  // 8. GDPR, ATC CTAs & Shipping signals
  const hints = KNOWN_SOURCE_HINTS[upper];
  if (hints) {
    const gdprOk = hints.gdpr.every((token) => gdprSrc.toLowerCase().includes(token.toLowerCase()));
    const ctaOk = hints.cta.every((token) => scrapeDtcSrc.toLowerCase().includes(token.toLowerCase()));
    const shipOk = hints.shipping.every((token) =>
      fingerprintSrc.toLowerCase().includes(token.toLowerCase())
    );
    checks.push({
      layer: "GDPR + Tier-3 CTAs + Shipping fingerprint",
      status: gdprOk && ctaOk && shipOk ? "pass" : "fail",
      detail: `gdpr=${gdprOk}, atcCta=${ctaOk}, shippingSignals=${shipOk}`,
    });
  } else {
    checks.push({
      layer: "GDPR + Tier-3 CTAs + Shipping fingerprint",
      status: "warn",
      detail: `No built-in token expectations for ${upper}; verify gdpr-dismiss.ts, ADD_TO_CART_CTAS, and fingerprint.ts manually.`,
    });
  }

  // 9. Social commerce & Social VoC
  const hasSocialComKl = socialComSrc.includes(`case "${upper}":`);
  const hasSocialVocSub = hints
    ? socialVocSrc.includes(hints.redditSub)
    : socialVocSrc.includes(`region === "${lower}"`);
  const hasSocialYt =
    upper === "US" ||
    (hints
      ? socialVocSrc.includes(hints.ytSuffix)
      : socialVocSrc.includes(`region === "${lower}"`));
  checks.push({
    layer: "Social Commerce + VoC (Reddit/YT)",
    status: hasSocialComKl && hasSocialVocSub && hasSocialYt ? "pass" : "fail",
    detail: `socialComKl=${hasSocialComKl}, redditSub=${hasSocialVocSub}, ytSuffix=${hasSocialYt}`,
  });

  // 10. UI presets & Overview VAT label
  const hasPhysicalAndSaasPreset = (sandboxSrc.match(new RegExp(`^  ${upper}: \\{`, "gm")) || []).length >= 2;
  const inOverviewVat =
    upper === "US" || overviewSrc.includes(`${upper} (`);
  checks.push({
    layer: "Dashboard UI (Sandbox presets + Overview VAT)",
    status: hasPhysicalAndSaasPreset && inOverviewVat ? "pass" : "fail",
    detail: `sandboxPresets=${hasPhysicalAndSaasPreset}, overviewVatNote=${inOverviewVat}`,
  });

  const failed = checks.filter((c) => c.status === "fail").length;
  const warned = checks.filter((c) => c.status === "warn").length;
  return { region: upper, checks, failed, warned };
}

function main() {
  const args = process.argv.slice(2);
  const allFlag = args.includes("--all");
  const regionIdx = args.indexOf("--region");
  const target = regionIdx >= 0 ? args[regionIdx + 1] : undefined;

  const regionsToCheck = allFlag
    ? [...REGION_CODES]
    : target
      ? [target.toUpperCase()]
      : [...REGION_CODES];

  let totalFailed = 0;
  for (const r of regionsToCheck) {
    const res = verifyRegion(r);
    totalFailed += res.failed;
    console.log(`\n=== Region Parity Check: ${res.region} (failed=${res.failed}, warn=${res.warned}) ===`);
    for (const c of res.checks) {
      const icon = c.status === "pass" ? "PASS" : c.status === "warn" ? "WARN" : "FAIL";
      console.log(`  [${icon}] ${c.layer}: ${c.detail}`);
    }
  }

  if (totalFailed > 0) {
    process.exit(1);
  }
}

main();
