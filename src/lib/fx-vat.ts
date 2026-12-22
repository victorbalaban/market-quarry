import fs from "node:fs";
import path from "node:path";
import type { RegionCode } from "./schema";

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
  BGN: 1.956,
  TRY: 38.5,
  CAD: 1.49,
  AUD: 1.65,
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
  DK: 0.25,
  FI: 0.255,
  IE: 0.23,
  PT: 0.23,
  GR: 0.24,
  BG: 0.20,
  HR: 0.25,
  SK: 0.23,
  SI: 0.22,
  CZ: 0.21,
  HU: 0.27,
  CH: 0.081,
  GB: 0.20,
  UK: 0.20,
  US: 0.0,
};

export const COUNTRY_DEFAULT_CURRENCY: Record<string, string> = {
  RO: "RON",
  DE: "EUR",
  FR: "EUR",
  IT: "EUR",
  ES: "EUR",
  NL: "EUR",
  BE: "EUR",
  AT: "EUR",
  IE: "EUR",
  PT: "EUR",
  FI: "EUR",
  GR: "EUR",
  SK: "EUR",
  SI: "EUR",
  HR: "EUR",
  PL: "PLN",
  SE: "SEK",
  DK: "DKK",
  CZ: "CZK",
  HU: "HUF",
  CH: "CHF",
  BG: "BGN",
  GB: "GBP",
  UK: "GBP",
  US: "USD",
};

export function getDefaultCurrencyForCountry(countryCode: string): string {
  return COUNTRY_DEFAULT_CURRENCY[countryCode.trim().toUpperCase()] ?? "USD";
}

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
): { regionCode: RegionCode; countryCode: string } {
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
  if (/\.fr(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "FR", countryCode: "FR" };
  }
  if (/\.it(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "IT", countryCode: "IT" };
  }
  if (/\.es(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "ES", countryCode: "ES" };
  }
  if (plat === "idealo" || /\.de(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "DE", countryCode: "DE" };
  }
  if (plat === "amazon_eu") {
    return { regionCode: "DE", countryCode: "DE" };
  }
  if (plat === "allegro" || /\.pl(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "DE", countryCode: "PL" };
  }
  if (plat === "bol" || /\.nl(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "DE", countryCode: "NL" };
  }
  if (/\.co\.uk(\/|$|\?)|\.uk(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "DE", countryCode: "GB" };
  }
  if (/\.at(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "DE", countryCode: "AT" };
  }
  if (/\.be(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "FR", countryCode: "BE" };
  }
  if (/\.cz(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "DE", countryCode: "CZ" };
  }
  if (/\.se(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "DE", countryCode: "SE" };
  }
  if (/\.dk(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "DE", countryCode: "DK" };
  }
  if (/\.hu(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "DE", countryCode: "HU" };
  }
  if (/\.ch(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "DE", countryCode: "CH" };
  }
  if (/\.ie(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "DE", countryCode: "IE" };
  }
  if (/\.pt(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "ES", countryCode: "PT" };
  }
  if (/\.fi(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "DE", countryCode: "FI" };
  }
  if (/\.gr(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "IT", countryCode: "GR" };
  }
  if (/\.bg(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "DE", countryCode: "BG" };
  }
  if (/\.hr(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "DE", countryCode: "HR" };
  }
  if (/\.sk(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "DE", countryCode: "SK" };
  }
  if (/\.si(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "DE", countryCode: "SI" };
  }
  if (/\.eu(\/|$|\?)/.test(lowerUrl)) {
    return { regionCode: "DE", countryCode: "EU" };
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
      "https://api.frankfurter.app/latest?from=EUR&to=RON,USD,GBP,PLN,CHF,SEK,CZK,HUF,DKK,BGN,TRY,CAD,AUD",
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

export function isSupportedCurrency(
  currency: string,
  fxRates: Record<string, number> = FALLBACK_EUR_RATES
): boolean {
  const code = currency.trim().toUpperCase();
  if (code === "EUR") return true;
  const rate = fxRates[code] ?? FALLBACK_EUR_RATES[code];
  return typeof rate === "number" && Number.isFinite(rate) && rate > 0;
}

export function tryConvertAmount(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  fxRates: Record<string, number> = FALLBACK_EUR_RATES
): number | null {
  const from = fromCurrency.trim().toUpperCase();
  const to = toCurrency.trim().toUpperCase();
  if (!Number.isFinite(amount)) return null;
  if (from === to) return round2(amount);
  if (!isSupportedCurrency(from, fxRates) || !isSupportedCurrency(to, fxRates)) {
    return null;
  }
  const fromPerEur = from === "EUR" ? 1.0 : fxRates[from] ?? FALLBACK_EUR_RATES[from];
  const toPerEur = to === "EUR" ? 1.0 : fxRates[to] ?? FALLBACK_EUR_RATES[to];
  return round2((amount / fromPerEur) * toPerEur);
}

export function convertAmount(
  amount: number,
  fromCurrency: string,
  toCurrency: string,
  fxRates: Record<string, number>
): number {
  const converted = tryConvertAmount(amount, fromCurrency, toCurrency, fxRates);
  if (converted !== null) return converted;
  throw new Error(
    `Unsupported FX currency conversion: ${fromCurrency.toUpperCase()} -> ${toCurrency.toUpperCase()}`
  );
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
