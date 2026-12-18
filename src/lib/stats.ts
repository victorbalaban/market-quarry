import {
  FALLBACK_EUR_RATES,
  getStaticFxRatesFromEur,
  normalizePriceWithVat,
  type FxRatesFromEur,
} from "./fx-vat";
import type {
  Confidence,
  EanSkuSpread,
  MarketAnalytics,
  PriceHistogramBin,
  ProductItem,
  ProductType,
  RegionCode,
  RegionalPriceStat,
  ScatterPoint,
} from "./schema";

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  if (sorted.length === 1) return sorted[0];
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

export function buildPriceHistogram(prices: number[], binCount = 6): PriceHistogramBin[] {
  if (prices.length === 0) return [];
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  if (min === max) {
    return [
      {
        label: `$${Math.round(min)}`,
        minPrice: round2(min),
        maxPrice: round2(max),
        count: prices.length,
        sharePercent: 100,
      },
    ];
  }

  const rawStep = (max - min) / binCount;
  const step = Math.max(1, Math.ceil(rawStep / 5) * 5);
  const start = Math.floor(min / 5) * 5;
  const bins: PriceHistogramBin[] = [];

  for (let i = 0; i < binCount; i++) {
    const binMin = start + i * step;
    const binMax = binMin + step;
    const isLast = i === binCount - 1;
    const count = prices.filter((p) =>
      isLast ? p >= binMin : p >= binMin && p < binMax
    ).length;

    bins.push({
      label: `$${binMin}–$${binMax}`,
      minPrice: binMin,
      maxPrice: binMax,
      count,
      sharePercent: round2((count / prices.length) * 100),
    });
  }

  return bins;
}

function getNormalizedProductEur(p: ProductItem, fxRates: Record<string, number>) {
  if (p.netPriceEur !== undefined && p.grossPriceEur !== undefined) {
    return { netPriceEur: p.netPriceEur, grossPriceEur: p.grossPriceEur };
  }
  const norm = normalizePriceWithVat({
    rawPrice: p.rawPrice ?? p.nativePrice ?? p.price,
    rawCurrency: p.rawCurrency ?? p.nativeCurrency ?? p.currency,
    countryCode: p.countryCode || p.regionCode || "US",
    vatIncludedOverride: p.vatIncluded,
    vatRateOverride: p.vatRate,
    fxRates,
  });
  return { netPriceEur: norm.netPriceEur, grossPriceEur: norm.grossPriceEur };
}

export function computeMarketAnalytics(
  products: ProductItem[],
  productType: ProductType,
  fxSnapshot?: FxRatesFromEur
): MarketAnalytics {
  const fx = fxSnapshot ?? getStaticFxRatesFromEur();
  const fxRates = fx.rates ?? FALLBACK_EUR_RATES;

  const priced = products.filter((p) => p.price > 0);
  const prices = priced.map((p) => p.price).sort((a, b) => a - b);

  const minPrice = prices.length ? round2(prices[0]) : 0;
  const maxPrice = prices.length ? round2(prices[prices.length - 1]) : 0;
  const meanPrice = prices.length
    ? round2(prices.reduce((acc, p) => acc + p, 0) / prices.length)
    : 0;
  const medianPrice = round2(quantile(prices, 0.5));
  const p25Price = round2(quantile(prices, 0.25));
  const p75Price = round2(quantile(prices, 0.75));
  const iqrPrice = round2(p75Price - p25Price);

  const enrichedEur = priced.map((p) => ({
    product: p,
    ...getNormalizedProductEur(p, fxRates),
  }));

  const netEurSorted = enrichedEur.map((e) => e.netPriceEur).sort((a, b) => a - b);
  const grossEurSorted = enrichedEur.map((e) => e.grossPriceEur).sort((a, b) => a - b);
  const medianNetEur = round2(quantile(netEurSorted, 0.5));
  const medianGrossEur = round2(quantile(grossEurSorted, 0.5));

  const rated = products.filter((p) => p.rating !== null && p.rating > 0);
  const ratings = rated.map((p) => p.rating as number).sort((a, b) => a - b);
  const medianRating = round2(quantile(ratings, 0.5));

  const totalRatedReviews = rated.reduce((acc, p) => acc + p.reviewCount, 0);
  const weightedRating =
    totalRatedReviews > 0
      ? round2(
          rated.reduce((acc, p) => acc + (p.rating as number) * p.reviewCount, 0) /
            totalRatedReviews
        )
      : medianRating;

  const reviewCounts = products.map((p) => p.reviewCount).sort((a, b) => a - b);
  const totalReviews = reviewCounts.reduce((acc, r) => acc + r, 0);
  const medianReviewCount = round2(quantile(reviewCounts, 0.5));

  const velocities = products
    .map((p) => p.reviewVelocityMonthly)
    .filter((v): v is number => v !== null && v >= 0);
  const avgReviewVelocityMonthly = velocities.length
    ? round2(velocities.reduce((acc, v) => acc + v, 0) / velocities.length)
    : 0;

  const brandWeights = new Map<string, number>();
  const weightSum = totalReviews > 0 ? totalReviews : products.length;
  for (const p of products) {
    const w = totalReviews > 0 ? Math.max(1, p.reviewCount) : 1;
    const key = p.brand.trim().toLowerCase();
    brandWeights.set(key, (brandWeights.get(key) ?? 0) + w);
  }
  const adjustedSum =
    Array.from(brandWeights.values()).reduce((a, b) => a + b, 0) || weightSum;
  const shares = Array.from(brandWeights.values())
    .map((w) => (w / adjustedSum) * 100)
    .sort((a, b) => b - a);

  const hhiConcentration = Math.round(
    shares.reduce((acc, s) => acc + s * s, 0)
  );
  const top3BrandSharePercent = round2(
    shares.slice(0, 3).reduce((acc, s) => acc + s, 0)
  );

  const reviewBarrier = Math.min(100, (medianReviewCount / 1500) * 100);
  const concentrationNorm = Math.min(100, (hhiConcentration / 3500) * 100);
  const velocityNorm = Math.min(100, (avgReviewVelocityMonthly / 120) * 100);
  const saturationScore = Math.round(
    reviewBarrier * 0.45 + concentrationNorm * 0.3 + velocityNorm * 0.25
  );

  const saturationLabel =
    saturationScore >= 75
      ? "very_high"
      : saturationScore >= 55
        ? "high"
        : saturationScore >= 30
          ? "moderate"
          : "low";

  const scatterPoints: ScatterPoint[] = enrichedEur.map(
    ({ product: p, netPriceEur, grossPriceEur }) => {
      const ratingVal = p.rating ?? 0;
      let opportunityZone: ScatterPoint["opportunityZone"] = "crowded_core";
      if (ratingVal > 0 && ratingVal < 4.2) {
        opportunityZone = "low_rated_risk";
      } else if (p.price >= p75Price && ratingVal >= 4.4) {
        opportunityZone = "premium_under_served";
      } else if (p.price <= medianPrice && ratingVal >= 4.4) {
        opportunityZone = "value_leader";
      }
      return {
        productId: p.id,
        title: p.title,
        brand: p.brand,
        platform: p.platform,
        regionCode: p.regionCode,
        channelType: p.channelType,
        price: p.price,
        netPriceEur,
        grossPriceEur,
        rating: p.rating,
        reviewCount: p.reviewCount,
        url: p.url,
        opportunityZone,
      };
    }
  );

  // Regional Price Breakdown (RO vs EU vs US)
  const regionList: RegionCode[] = ["RO", "EU", "US"];
  const regionalBreakdown: RegionalPriceStat[] = regionList
    .map((regionCode) => {
      const group = enrichedEur.filter((e) => e.product.regionCode === regionCode);
      if (group.length === 0) return null;
      const nets = group.map((g) => g.netPriceEur).sort((a, b) => a - b);
      const grosses = group.map((g) => g.grossPriceEur).sort((a, b) => a - b);
      const ratedGroup = group.filter(
        (g) => g.product.rating !== null && g.product.rating > 0
      );
      const avgRating =
        ratedGroup.length > 0
          ? round2(
              ratedGroup.reduce((acc, g) => acc + (g.product.rating as number), 0) /
                ratedGroup.length
            )
          : null;

      return {
        regionCode,
        listingCount: group.length,
        medianNetEur: round2(quantile(nets, 0.5)),
        medianGrossEur: round2(quantile(grosses, 0.5)),
        p25NetEur: round2(quantile(nets, 0.25)),
        p75NetEur: round2(quantile(nets, 0.75)),
        avgRating,
        dtcCount: group.filter((g) => g.product.channelType === "independent_dtc").length,
        marketplaceCount: group.filter((g) => g.product.channelType !== "independent_dtc")
          .length,
      };
    })
    .filter((item): item is RegionalPriceStat => item !== null);

  // Channel spread: Marketplace vs Independent DTC vs Price Comparator vs Social Commerce
  const mpNets = enrichedEur
    .filter((e) => e.product.channelType === "marketplace")
    .map((e) => e.netPriceEur)
    .sort((a, b) => a - b);
  const dtcNets = enrichedEur
    .filter((e) => e.product.channelType === "independent_dtc")
    .map((e) => e.netPriceEur)
    .sort((a, b) => a - b);
  const compNets = enrichedEur
    .filter((e) => e.product.channelType === "price_comparator")
    .map((e) => e.netPriceEur)
    .sort((a, b) => a - b);
  const socialNets = enrichedEur
    .filter((e) => e.product.channelType === "social_commerce")
    .map((e) => e.netPriceEur)
    .sort((a, b) => a - b);

  const marketplaceMedianNetEur = mpNets.length ? round2(quantile(mpNets, 0.5)) : null;
  const independentDtcMedianNetEur = dtcNets.length ? round2(quantile(dtcNets, 0.5)) : null;
  const priceComparatorMedianNetEur = compNets.length ? round2(quantile(compNets, 0.5)) : null;
  const socialCommerceMedianNetEur = socialNets.length ? round2(quantile(socialNets, 0.5)) : null;
  const dtcPremiumPercent =
    marketplaceMedianNetEur && independentDtcMedianNetEur && marketplaceMedianNetEur > 0
      ? round2(
          ((independentDtcMedianNetEur - marketplaceMedianNetEur) /
            marketplaceMedianNetEur) *
            100
        )
      : null;

  // EAN / GTIN deduplicated SKU spread
  const byEan = new Map<string, typeof enrichedEur>();
  for (const item of enrichedEur) {
    const ean = item.product.gtinEan?.trim();
    if (!ean) continue;
    const arr = byEan.get(ean) ?? [];
    arr.push(item);
    byEan.set(ean, arr);
  }
  const eanSkuSpreads: EanSkuSpread[] = [];
  for (const [gtinEan, items] of byEan.entries()) {
    if (items.length < 2) continue;
    const nets = items.map((i) => i.netPriceEur);
    const minNetEur = round2(Math.min(...nets));
    const maxNetEur = round2(Math.max(...nets));
    const spreadPercent =
      minNetEur > 0 ? round2(((maxNetEur - minNetEur) / minNetEur) * 100) : 0;
    const regions = Array.from(new Set(items.map((i) => i.product.regionCode)));
    eanSkuSpreads.push({
      gtinEan,
      title: items[0].product.title,
      listingCount: items.length,
      regions,
      minNetEur,
      maxNetEur,
      spreadPercent,
    });
  }

  // Cross-Region Arbitrage / Opportunity Score
  const sortedRegionsByNet = [...regionalBreakdown].sort(
    (a, b) => a.medianNetEur - b.medianNetEur
  );
  const lowestReg = sortedRegionsByNet[0] ?? null;
  const highestReg = sortedRegionsByNet[sortedRegionsByNet.length - 1] ?? null;
  const netSpreadEur =
    lowestReg && highestReg
      ? round2(highestReg.medianNetEur - lowestReg.medianNetEur)
      : 0;
  const spreadPercent =
    lowestReg && lowestReg.medianNetEur > 0
      ? round2((netSpreadEur / lowestReg.medianNetEur) * 100)
      : 0;

  const roStat = regionalBreakdown.find((r) => r.regionCode === "RO");
  const usStat = regionalBreakdown.find((r) => r.regionCode === "US");
  const euStat = regionalBreakdown.find((r) => r.regionCode === "EU");

  const supplyGapBonus =
    roStat && (usStat || euStat)
      ? roStat.listingCount < Math.max(usStat?.listingCount ?? 0, euStat?.listingCount ?? 0)
        ? 18
        : 6
      : 0;
  const dtcGapBonus =
    dtcPremiumPercent !== null && dtcPremiumPercent > 5 ? 12 : 4;
  const opportunityScore = Math.min(
    100,
    Math.round(Math.min(70, spreadPercent * 1.4) + supplyGapBonus + dtcGapBonus)
  );

  const sourceUrls = Array.from(new Set(products.map((p) => p.url))).slice(0, 12);
  const headline =
    lowestReg && highestReg && lowestReg.regionCode !== highestReg.regionCode
      ? `${highestReg.regionCode} trades +${spreadPercent.toFixed(1)}% above ${lowestReg.regionCode} (Net Ex-VAT)`
      : `Single-region cohort (${lowestReg?.regionCode ?? "US"}) median €${medianNetEur.toFixed(2)} Net`;

  const crossRegionSummary =
    lowestReg && highestReg && lowestReg.regionCode !== highestReg.regionCode
      ? `Net Ex-VAT median spans €${lowestReg.medianNetEur.toFixed(2)} (${lowestReg.regionCode}, n=${lowestReg.listingCount}) to €${highestReg.medianNetEur.toFixed(2)} (${highestReg.regionCode}, n=${highestReg.listingCount}). ${
          dtcPremiumPercent !== null
            ? `Independent DTC stores price ${dtcPremiumPercent >= 0 ? "+" : ""}${dtcPremiumPercent.toFixed(1)}% vs. marketplaces.`
            : ""
        }`
      : `Cross-region comparison activates once listings span 2+ regions (RO, EU, US).`;

  // Transparent revenue band estimation
  const lowMult = productType === "physical" ? 35 : 50;
  const midMult = productType === "physical" ? 55 : 90;
  const highMult = productType === "physical" ? 85 : 150;

  const monthlyLowUsd = Math.round(
    products.reduce(
      (acc, p) => acc + (p.reviewVelocityMonthly ?? 0) * lowMult * p.price,
      0
    )
  );
  const monthlyMidUsd = Math.round(
    products.reduce(
      (acc, p) => acc + (p.reviewVelocityMonthly ?? 0) * midMult * p.price,
      0
    )
  );
  const monthlyHighUsd = Math.round(
    products.reduce(
      (acc, p) => acc + (p.reviewVelocityMonthly ?? 0) * highMult * p.price,
      0
    )
  );

  const revenueConfidence: Confidence =
    velocities.length >= Math.max(5, Math.floor(products.length * 0.6))
      ? "medium"
      : "low";

  return {
    sampleCount: products.length,
    pricedCount: priced.length,
    ratedCount: rated.length,
    minPrice,
    maxPrice,
    meanPrice,
    medianPrice,
    p25Price,
    p75Price,
    iqrPrice,
    weightedRating,
    medianRating,
    totalReviews,
    medianReviewCount,
    avgReviewVelocityMonthly,
    saturationScore,
    saturationLabel,
    hhiConcentration,
    top3BrandSharePercent,
    priceHistogram: buildPriceHistogram(prices, 6),
    scatterPoints,
    estimatedMarketRevenue: {
      monthlyLowUsd,
      monthlyMidUsd,
      monthlyHighUsd,
      provenance: {
        dataType: "estimated",
        confidence: revenueConfidence,
        sourceUrls,
        quotes: [],
        formula:
          productType === "physical"
            ? "sum(reviewVelocityMonthly * [35x..85x review-to-order multiplier] * listingPrice)"
            : "sum(reviewVelocityMonthly * [50x..150x review-to-subscriber multiplier] * monthlyPlanPrice)",
        methodology:
          "Derived deterministically from observed monthly review velocity across scraped listings multiplied by category review-propensity bounds. Represents sampled visible cohort only.",
        sampleSize: velocities.length,
      },
    },
    statsProvenance: {
      dataType: "verified",
      confidence: priced.length >= 8 ? "high" : "medium",
      sourceUrls,
      quotes: [],
      formula:
        "Exact descriptive statistics (min, max, mean, p25, median, p75, IQR, Net Ex-VAT EUR medians) computed over scraped listings.",
      methodology: `Computed deterministically across ${products.length} scraped listings (${priced.length} priced, ${rated.length} rated). FX source: ${fx.source} (${fx.date}).`,
      sampleSize: products.length,
    },
    saturationProvenance: {
      dataType: "estimated",
      confidence: products.length >= 10 ? "medium" : "low",
      sourceUrls,
      quotes: [],
      formula:
        "0.45 * min(100, medianReviews/1500*100) + 0.30 * min(100, HHI/3500*100) + 0.25 * min(100, avgVelocity/120*100)",
      methodology:
        "Composite index combining review moat depth, brand Herfindahl-Hirschman Index (HHI) weighted by review volume, and monthly review velocity.",
      sampleSize: products.length,
    },
    fxRatesEur: fxRates,
    fxDate: fx.date,
    fxSource: fx.source,
    medianNetEur,
    medianGrossEur,
    regionalBreakdown,
    channelSpread: {
      marketplaceMedianNetEur,
      independentDtcMedianNetEur,
      priceComparatorMedianNetEur,
      socialCommerceMedianNetEur,
      dtcPremiumPercent,
    },
    eanSkuSpreads,
    crossRegionArbitrage: {
      opportunityScore,
      headline,
      lowestRegion: lowestReg?.regionCode ?? null,
      highestRegion: highestReg?.regionCode ?? null,
      netSpreadEur,
      spreadPercent,
      dtcVsMarketplacePremiumPercent: dtcPremiumPercent,
      summary: crossRegionSummary,
      provenance: {
        dataType: "estimated",
        confidence: regionalBreakdown.length >= 2 ? "medium" : "low",
        sourceUrls,
        quotes: [],
        formula:
          "min(70, ((maxRegionNetEur - minRegionNetEur) / minRegionNetEur) * 140) + supplyGapBonus + dtcGapBonus",
        methodology:
          "Strips regional VAT (RO 21%, DE 19%, FR/UK 20%, NL 21%, PL 23%, US 0%), normalizes to EUR via ECB/Frankfurter rates, and compares median Net Ex-VAT prices across RO, EU, and US.",
        sampleSize: products.length,
      },
    },
  };
}
