import fs from "node:fs";
import path from "node:path";

export type DisplayCurrency = "EUR" | "RON" | "USD";
export type TaxMode = "gross" | "net";

export interface FxRatesFromEur {
  base: "EUR";
  date: string;
  fetchedAt: string;
  source: "frankfurter_ecb" | "cache" | "fallback_static";
  /** Units of currency per 1 EUR (e.g. RON ~ 4.97, USD ~ 1.08) */
  rates: Record<string, number>;
}

/**
 * Fallback EUR-based exchange rates used when Frankfurter/ECB API is unreachable.
 * Units of target currency per 1 EUR.
 */
export const FALLBACK_EUR_RATES: Record<string, number> = {
  EUR: 1.0,
  RON: 4.975,
  USD: 1.082,
  GBP: 0.835,
  PLN: 4.31,
  CHF: 0.935,
  SEK: 11.35,
  CZK: 25.15,
  HUF: 406.0,
  DKK: 7.46,
};

export const COUNTRY_STANDARD_VAT: Record<string, number> = {
  RO: 0.21, // Romania standard VAT (21%; 11% reduced rate for qualifying essentials)
  DE: 0.19,
  FR: 0.20,
  IT: 0.22,
  ES: 0.21,
  NL: 0.21,
  PL: 0.23,
  BE: 0.21,
  AT: 0.20,
  SE: 0.25,
  CZ: 0.21,
  HU: 0.27,
  GB: 0.20,
  UK: 0.20,
  EU: 0.20,
  US: 0.0,
};

export const RO_REDUCED_VAT_RATE = 0.11;

export function getDefaultVatForCountry(countryCode: string): {
  vatIncluded: boolean;
  vatRate: number;
} {
  const code = countryCode.trim().toUpperCase();
  if (code === "US") {
    return { vatIncluded: false, vatRate: 0 };
  }
  const rate = COUNTRY_STANDARD_VAT[code] ?? 0.20;
  return { vatIncluded: true, vatRate: rate };
}

export function inferCountryAndRegionFromUrlOrPlatform(
  url: string,
  platform?: string
): { regionCode: "RO" | "EU" | "US"; countryCode: string } {
  const lowerUrl = url.toLowerCase();
  const plat = (platform || "").toLowerCase();

  if (
    plat === "emag" ||
    plat === "compari_ro" ||
    plat === "altex" ||
    plat === "trendyol" ||
    /\.ro(\/|$|\?)/.test(lowerUrl)
  ) {
    return { regionCode: "RO", countryCode: "RO" };
  }
  if (plat === "amazon_eu" || /\.de(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "EU", countryCode: "DE" };
  }
  if (plat === "idealo") {
    return { regionCode: "EU", countryCode: "DE" };
  }
  if (plat === "allegro" || /\.pl(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "EU", countryCode: "PL" };
  }
  if (plat === "bol" || /\.nl(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "EU", countryCode: "NL" };
  }
  if (/\.co\.uk(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "EU", countryCode: "GB" };
  }
  if (/\.fr(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "EU", countryCode: "FR" };
  }
  if (/\.it(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "EU", countryCode: "IT" };
  }
  if (/\.es(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "EU", countryCode: "ES" };
  }
  if (/\.eu(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "EU", countryCode: "EU" };
  }
  return { regionCode: "US", countryCode: "US" };
}

function getCachePath(): string {
  return path.join(process.cwd(), "data", "fx-cache.json");
}

function readFxCacheIfFresh(todayStr: string): FxRatesFromEur | null {
  try {
    const cachePath = getCachePath();
    if (!fs.existsSync(cachePath)) return null;
    const raw = JSON.parse(fs.readFileSync(cachePath, "utf8")) as FxRatesFromEur;
    if (
      raw &&
      raw.base === "EUR" &&
      raw.rates &&
      raw.fetchedAt &&
      raw.fetchedAt.slice(0, 10) === todayStr
    ) {
      return { ...raw, source: "cache" };
    }
  } catch {
    // Ignore corrupt cache
  }
  return null;
}

function writeFxCache(data: FxRatesFromEur) {
  try {
    const cachePath = getCachePath();
    const dir = path.dirname(cachePath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(cachePath, JSON.stringify(data, null, 2), "utf8");
  } catch {
    // Non-fatal in read-only environments
  }
}

export async function getDailyFxRatesFromEur(): Promise<FxRatesFromEur> {
  const todayStr = new Date().toISOString().slice(0, 10);
  const cached = readFxCacheIfFresh(todayStr);
  if (cached) return cached;

  try {
    const res = await fetch(
      "https://api.frankfurter.app/latest?from=EUR&to=RON,USD,GBP,PLN,CHF,SEK,CZK,HUF,DKK",
      { signal: AbortSignal.timeout(5000) }
    );
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const payload = (await res.json()) as {
      date?: string;
      rates?: Record<string, number>;
    };
    const mergedRates: Record<string, number> = {
      ...FALLBACK_EUR_RATES,
      ...(payload.rates ?? {}),
      EUR: 1.0,
    };
    const result: FxRatesFromEur = {
      base: "EUR",
      date: payload.date || todayStr,
      fetchedAt: new Date().toISOString(),
      source: "frankfurter_ecb",
      rates: mergedRates,
    };
    writeFxCache(result);
    return result;
  } catch {
    return {
      base: "EUR",
      date: todayStr,
      fetchedAt: new Date().toISOString(),
      source: "fallback_static",
      rates: { ...FALLBACK_EUR_RATES },
    };
  }
}

export function getStaticFxRatesFromEur(): FxRatesFromEur {
  return {
    base: "EUR",
    date: new Date().toISOString().slice(0, 10),
    fetchedAt: new Date().toISOString(),
    source: "fallback_static",
    rates: { ...FALLBACK_EUR_RATES },
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function convertAmount(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  fxRates: Record<string, number>
): number {
  const from = fromCurrency.toUpperCase();
  const to = toCurrency.toUpperCase();
  if (from === to) return round2(amount);

  const fromPerEur = from === "EUR" ? 1.0 : fxRates[from] ?? FALLBACK_EUR_RATES[from] ?? 1.0;
  const toPerEur = to === "EUR" ? 1.0 : fxRates[to] ?? FALLBACK_EUR_RATES[to] ?? 1.0;

  const amountInEur = amount / fromPerEur;
  return round2(amountInEur * toPerEur);
}

export function normalizePriceWithVat(params: {
  rawPrice: number;
  rawCurrency: string;
  countryCode: string;
  vatIncludedOverride?: boolean;
  vatRateOverride?: number;
  fxRates?: Record<string, number>;
}): {
  priceUsd: number;
  vatIncluded: boolean;
  vatRate: number;
  netPriceEur: number;
  grossPriceEur: number;
} {
  const rates = params.fxRates ?? FALLBACK_EUR_RATES;
  const defaults = getDefaultVatForCountry(params.countryCode);
  const vatIncluded =
    params.vatIncludedOverride !== undefined
      ? params.vatIncludedOverride
      : defaults.vatIncluded;
  const vatRate =
    params.vatRateOverride !== undefined
      ? params.vatRateOverride
      : defaults.vatRate;

  const baseEur = convertAmount(params.rawPrice, params.rawCurrency, "EUR", rates);
  const grossPriceEur = vatIncluded
    ? round2(baseEur)
    : round2(baseEur * (1 + vatRate));
  const netPriceEur = vatIncluded
    ? round2(baseEur / (1 + vatRate))
    : round2(baseEur);

  const priceUsd = convertAmount(params.rawPrice, params.rawCurrency, "USD", rates);

  return {
    priceUsd,
    vatIncluded,
    vatRate,
    netPriceEur,
    grossPriceEur,
  };
}

export function formatDisplayPriceFromEur(
  netPriceEur: number,
  grossPriceEur: number,
  displayCurrency: DisplayCurrency,
  taxMode: TaxMode,
  fxRates: Record<string, number> = FALLBACK_EUR_RATES
): number {
  const baseEur = taxMode === "net" ? netPriceEur : grossPriceEur;
  return convertAmount(baseEur, "EUR", displayCurrency, fxRates);
}
