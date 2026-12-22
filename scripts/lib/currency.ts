import {
  FALLBACK_EUR_RATES,
  getDailyFxRatesFromEur,
  convertAmount,
} from "../../src/lib/fx-vat";

export type SupportedCurrency =
  | "USD"
  | "EUR"
  | "RON"
  | "GBP"
  | "PLN"
  | "CHF"
  | "SEK"
  | "CZK"
  | "HUF";

export interface FxTable {
  ratesToUsd: Record<string, number>;
  ratesFromEur: Record<string, number>;
  source: "frankfurter_ecb" | "cache" | "fallback_static";
  fetchedAt: string;
}

export async function loadFxRatesToUsd(): Promise<FxTable> {
  const fx = await getDailyFxRatesFromEur();
  const usdPerEur = fx.rates.USD ?? FALLBACK_EUR_RATES.USD;
  const ratesToUsd: Record<string, number> = { USD: 1.0 };
  for (const [cur, perEur] of Object.entries(fx.rates)) {
    if (perEur > 0) {
      ratesToUsd[cur.toUpperCase()] = Math.round((usdPerEur / perEur) * 100000) / 100000;
    }
  }
  return {
    ratesToUsd,
    ratesFromEur: fx.rates,
    source: fx.source,
    fetchedAt: fx.date,
  };
}

export function detectCurrencyFromText(text: string, fallback = "USD"): string {
  const t = text.toUpperCase();
  if (/\bRON\b|\bLEI\b/.test(t)) return "RON";
  if (/€|\bEUR\b/.test(t)) return "EUR";
  if (/£|\bGBP\b/.test(t)) return "GBP";
  if (/ZŁ|\bPLN\b/.test(t)) return "PLN";
  if (/\bCHF\b/.test(t)) return "CHF";
  if (/\bCZK\b|KČ/.test(t)) return "CZK";
  if (/\bHUF\b/.test(t) || /\d[\d.,]*\s*(?:Ft|FT)\b/.test(text)) return "HUF";
  if (/\bBGN\b|\bЛВ\.?|\bBGL\b/.test(t)) return "BGN";
  if (/\bTRY\b|₺|\bTL\b/.test(t)) return "TRY";
  if (/\bSEK\b/.test(t)) return "SEK";
  if (/\bDKK\b/.test(t)) return "DKK";
  if (/\bCAD\b/.test(t)) return "CAD";
  if (/\bAUD\b/.test(t)) return "AUD";
  if (/\$|\bUSD\b/.test(t)) return "USD";
  return fallback;
}

const EURO_DOT_THOUSANDS_CURRENCIES = new Set([
  "RON",
  "EUR",
  "PLN",
  "CHF",
  "SEK",
  "CZK",
  "HUF",
  "DKK",
  "BGN",
  "TRY",
]);

/**
 * Parses both US ("1,299.99") and European ("1.299,99", "449,99 Lei", "89,90 €", "459 60 RON") price strings.
 */
export function parseLocalizedPrice(
  raw: string | number | null | undefined,
  defaultCurrency = "USD"
): { amount: number; currency: string } | null {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw > 0
      ? { amount: Math.round(raw * 100) / 100, currency: defaultCurrency }
      : null;
  }
  if (!raw) return null;
  const str = String(raw).replace(/\u00a0/g, " ").replace(/\s+/g, " ").trim();
  const currency = detectCurrencyFromText(str, defaultCurrency);

  // Handle superscript/space-split cents like "459 60 RON" or "1 299 00 RON"
  const splitDecimalMatch = str.match(
    /(?:^|[^\d])(\d{1,3}(?:[.\s]\d{3})*|\d+)\s(\d{2})(?=\s*(?:RON|Lei|EUR|€|USD|\$|GBP|£|PLN|zł|CHF|CZK|HUF|BGN|TRY)\b|$)/i
  );
  if (splitDecimalMatch) {
    const intPart = splitDecimalMatch[1].replace(/[.\s]/g, "");
    const val = Number(`${intPart}.${splitDecimalMatch[2]}`);
    if (Number.isFinite(val) && val > 0) {
      return { amount: Math.round(val * 100) / 100, currency };
    }
  }

  const numMatch = str.match(
    /(\d{1,3}(?:[.,\s]\d{3})+(?!\d)(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?)/
  );
  if (!numMatch) return null;

  let token = numMatch[1].replace(/\s+/g, "");
  const lastComma = token.lastIndexOf(",");
  const lastDot = token.lastIndexOf(".");

  if (lastComma > -1 && lastDot > -1) {
    if (lastComma > lastDot) {
      token = token.replace(/\./g, "").replace(",", ".");
    } else {
      token = token.replace(/,/g, "");
    }
  } else if (lastComma > -1) {
    const decimals = token.length - lastComma - 1;
    if (decimals === 1 || decimals === 2) {
      token = token.replace(",", ".");
    } else {
      token = token.replace(/,/g, "");
    }
  } else if (lastDot > -1) {
    const decimals = token.length - lastDot - 1;
    if (decimals === 3 && token.split(".")[0].length >= 1) {
      if (EURO_DOT_THOUSANDS_CURRENCIES.has(currency)) {
        token = token.replace(/\./g, "");
      }
    }
  }

  const val = Number(token);
  if (!Number.isFinite(val) || val <= 0) return null;
  return { amount: Math.round(val * 100) / 100, currency };
}

export function convertToUsd(
  amount: number,
  currency: string,
  fx: FxTable
): number {
  return convertAmount(amount, currency, "USD", fx.ratesFromEur);
}
