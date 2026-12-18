import type { ProductItem } from "./schema";

export type DisplayCurrency = "EUR" | "RON" | "USD";
export type TaxMode = "gross" | "net";
export type RegionCode = "RO" | "EU" | "US";
export type RegionFilter = "ALL" | RegionCode;
export type ChannelFilter =
  | "ALL"
  | "marketplace"
  | "price_comparator"
  | "independent_dtc"
  | "social_commerce";

export const CLIENT_FALLBACK_EUR_RATES: Record<string, number> = {
  EUR: 1.0,
  RON: 4.975,
  USD: 1.082,
  GBP: 0.835,
  PLN: 4.31,
  CHF: 0.935,
};

export function convertFromEur(
  amountEur: number,
  targetCurrency: DisplayCurrency,
  fxRatesEur?: Record<string, number>
): number {
  const rates = fxRatesEur ?? CLIENT_FALLBACK_EUR_RATES;
  const rate = rates[targetCurrency] ?? CLIENT_FALLBACK_EUR_RATES[targetCurrency] ?? 1.0;
  return Math.round(amountEur * rate * 100) / 100;
}

export function getProductDisplayPrice(
  product: ProductItem,
  displayCurrency: DisplayCurrency,
  taxMode: TaxMode,
  fxRatesEur?: Record<string, number>
): number {
  const rates = fxRatesEur ?? CLIENT_FALLBACK_EUR_RATES;
  const usdPerEur = rates.USD ?? CLIENT_FALLBACK_EUR_RATES.USD;

  const fallbackGrossEur =
    product.grossPriceEur ?? Math.round((product.price / usdPerEur) * 100) / 100;
  const fallbackNetEur =
    product.netPriceEur ??
    Math.round((fallbackGrossEur / (1 + (product.vatRate ?? 0))) * 100) / 100;

  const baseEur = taxMode === "net" ? fallbackNetEur : fallbackGrossEur;
  return convertFromEur(baseEur, displayCurrency, rates);
}

export function formatCurrencyAmount(
  amount: number,
  currency: DisplayCurrency,
  compact = false
): string {
  if (currency === "RON") {
    const formatted = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: compact && Math.abs(amount) >= 1000 ? 0 : 2,
      maximumFractionDigits: compact && Math.abs(amount) >= 1000 ? 0 : 2,
    }).format(amount);
    return `${formatted} RON`;
  }
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: compact && Math.abs(amount) >= 1000 ? 0 : 2,
  }).format(amount);
}

export function computeFilteredNumericStats(values: number[]) {
  if (values.length === 0) {
    return { min: 0, max: 0, mean: 0, median: 0, p25: 0, p75: 0, iqr: 0 };
  }
  const sorted = [...values].sort((a, b) => a - b);
  const q = (p: number) => {
    if (sorted.length === 1) return sorted[0];
    const pos = (sorted.length - 1) * p;
    const base = Math.floor(pos);
    const rest = pos - base;
    return sorted[base + 1] !== undefined
      ? sorted[base] + rest * (sorted[base + 1] - sorted[base])
      : sorted[base];
  };
  const round2 = (n: number) => Math.round(n * 100) / 100;
  const p25 = round2(q(0.25));
  const p75 = round2(q(0.75));
  return {
    min: round2(sorted[0]),
    max: round2(sorted[sorted.length - 1]),
    mean: round2(sorted.reduce((a, b) => a + b, 0) / sorted.length),
    median: round2(q(0.5)),
    p25,
    p75,
    iqr: round2(p75 - p25),
  };
}
