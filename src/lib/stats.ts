import {
  FALLBACK_EUR_RATES,
  getStaticFxRatesFromEur,
  normalizePriceWithVat,
  type FxRatesFromEur,
} from "./fx-vat";
import {
  computeSalesVelocitySummary,
  computeVerifiedPositioningPoints,
  computeVerifiedPricingTiers,
  isMeaningfulBrand,
  quantile,
} from "./marketing-metrics";
import {
  REGION_CODES,
  type Confidence,
  type EanSkuSpread,
  type MarketAnalytics,
  type PriceHistogramBin,
  type ProductItem,
  type ProductType,
  type RegionCode,
  type RegionalPriceStat,
  type ScatterPoint,
} from "./schema";

export {
  computeSalesVelocitySummary,
  computeVerifiedPositioningPoints,
  computeVerifiedPricingTiers,
  quantile,
};

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export function buildPriceHistogram(prices: number[], binCount = 6): PriceHistogramBin[] {
  if (prices.length === 0) return [];
  const sorted = [...prices].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  if (min === max) {
    return [
      {
        label: `$${Math.round(min)}`,
        minPrice: round2(min),
        maxPrice: round2(max),
        count: sorted.length,
        sharePercent: 100,
      },
    ];
  }

  // Clamp extreme luxury outliers when sample >= 8 so core market distribution stays readable.
  const p75 = quantile(sorted, 0.75);
  const p95 = quantile(sorted, 0.95);
  const iqr = Math.max(0, p75 - quantile(sorted, 0.25));
  const upperFence = Math.max(p95, p75 + iqr * 3);
  const shouldClampOutliers = sorted.length >= 8 && p75 > 0 && max > upperFence * 1.6 && max > p75 * 4;

  const effectiveMax = shouldClampOutliers ? Math.ceil(upperFence / 5) * 5 : max;
  const coreBinCount = shouldClampOutliers ? Math.max(3, binCount - 1) : binCount;
  const rawStep = (effectiveMax - min) / coreBinCount;
  const step = Math.max(1, Math.ceil(rawStep / 5) * 5);
  const start = Math.floor(min / 5) * 5;
  const bins: PriceHistogramBin[] = [];

  for (let i = 0; i < coreBinCount; i++) {
    const binMin = start + i * step;
    const binMax = binMin + step;
    const isLastCore = i === coreBinCount - 1;
    const count = sorted.filter((p) =>
      !shouldClampOutliers && isLastCore ? p >= binMin : p >= binMin && p < binMax
    ).length;

    bins.push({
      label: `$${binMin}–$${binMax}`,
      minPrice: binMin,
      maxPrice: binMax,
      count,
      sharePercent: round2((count / sorted.length) * 100),
    });
  }

  if (shouldClampOutliers) {
    const overflowStart = start + coreBinCount * step;
    const overflowCount = sorted.filter((p) => p >= overflowStart).length;
    bins.push({
      label: `$${overflowStart}+`,
      minPrice: overflowStart,
      maxPrice: round2(max),
      count: overflowCount,
      sharePercent: round2((overflowCount / sorted.length) * 100),
    });
  }

  return bins;
}

const VALID_GTIN_RE = /^(?:\d{8}|\d{12,14})$/;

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
  const identifiableBrandProducts = products.filter((p) => isMeaningfulBrand(p.brand));
  const brandPool = identifiableBrandProducts.length >= 3 ? identifiableBrandProducts : products;
  const poolReviews = brandPool.reduce((acc, p) => acc + p.reviewCount, 0);
  const weightSum = poolReviews > 0 ? poolReviews : brandPool.length;
  for (const p of brandPool) {
    const w = poolReviews > 0 ? Math.max(1, p.reviewCount) : 1;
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

  // Use rated-cohort review depth when >50% of listings are unrated DTC/comparators
  const ratedReviewCounts = rated.map((p) => p.reviewCount).sort((a, b) => a - b);
  const effectiveReviewDepth =
    medianReviewCount > 0 ? medianReviewCount : quantile(ratedReviewCounts, 0.5);
  const reviewBarrier = Math.min(100, (effectiveReviewDepth / 1500) * 100);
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

  // Regional Price Breakdown (RO, DE, FR, IT, ES, US)
  const regionList: RegionCode[] = [...REGION_CODES];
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

  // EAN / GTIN deduplicated SKU spread (strictly numeric GTIN-8/12/13/14; excludes merchant SKUs)
  const byEan = new Map<string, typeof enrichedEur>();
  for (const item of enrichedEur) {
    const ean = item.product.gtinEan?.trim().replace(/[\s-]/g, "");
    if (!ean || !VALID_GTIN_RE.test(ean)) continue;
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

  // Cross-Region Arbitrage / Opportunity Score (requires >= 3 listings per region)
  const eligibleRegions = regionalBreakdown.filter((r) => r.listingCount >= 3);
  const sortedRegionsByNet = [...eligibleRegions].sort(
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

  // Check marketplace-only parity to warn when channel mix skews the cross-region spread
  const mpByRegion = regionList
    .map((regionCode) => {
      const grp = enrichedEur
        .filter(
          (e) =>
            e.product.regionCode === regionCode &&
            e.product.channelType === "marketplace"
        )
        .map((e) => e.netPriceEur)
        .sort((a, b) => a - b);
      if (grp.length < 2) return null;
      return { regionCode, count: grp.length, medianNetEur: round2(quantile(grp, 0.5)) };
    })
    .filter((r): r is { regionCode: RegionCode; count: number; medianNetEur: number } => r !== null);

  const channelMixSkewed =
    lowestReg !== null &&
    highestReg !== null &&
    Math.abs(
      lowestReg.dtcCount / Math.max(1, lowestReg.listingCount) -
        highestReg.dtcCount / Math.max(1, highestReg.listingCount)
    ) >= 0.35;

  const roStat = regionalBreakdown.find((r) => r.regionCode === "RO");
  const otherRegionStats = regionalBreakdown.filter((r) => r.regionCode !== "RO");
  const maxOtherCount = otherRegionStats.reduce(
    (max, r) => Math.max(max, r.listingCount),
    0
  );

  const supplyGapBonus =
    roStat && otherRegionStats.length > 0
      ? roStat.listingCount < maxOtherCount
        ? 18
        : 6
      : 0;
  const dtcGapBonus =
    dtcPremiumPercent !== null && dtcPremiumPercent > 5 ? 12 : 4;
  const opportunityScore =
    eligibleRegions.length >= 2
      ? Math.min(
          100,
          Math.round(Math.min(70, spreadPercent * 1.4) + supplyGapBonus + dtcGapBonus)
        )
      : 0;

  const sourceUrls = Array.from(new Set(products.map((p) => p.url))).slice(0, 12);
  const headline =
    lowestReg && highestReg && lowestReg.regionCode !== highestReg.regionCode
      ? `${highestReg.regionCode} trades +${spreadPercent.toFixed(1)}% above ${lowestReg.regionCode} (Net Ex-VAT)`
      : `Insufficient multi-region sample (need n>=3 in 2+ regions); median €${medianNetEur.toFixed(2)} Net`;

  const mpParityNote =
    mpByRegion.length >= 2
      ? ` Marketplace-only medians: ${mpByRegion
          .map((m) => `${m.regionCode} €${m.medianNetEur.toFixed(2)} (n=${m.count})`)
          .join(" vs ")}.`
      : "";

  const crossRegionSummary =
    lowestReg && highestReg && lowestReg.regionCode !== highestReg.regionCode
      ? `Net Ex-VAT median spans €${lowestReg.medianNetEur.toFixed(2)} (${lowestReg.regionCode}, n=${lowestReg.listingCount}) to €${highestReg.medianNetEur.toFixed(2)} (${highestReg.regionCode}, n=${highestReg.listingCount}).${
          dtcPremiumPercent !== null
            ? ` Independent DTC stores price ${dtcPremiumPercent >= 0 ? "+" : ""}${dtcPremiumPercent.toFixed(1)}% vs. marketplaces.`
            : ""
        }${mpParityNote}${
          channelMixSkewed
            ? " Note: channel mix differs materially across regions (DTC vs marketplace share)."
            : ""
        }`
      : `Cross-region comparison activates once 2+ regions have at least 3 listings each.`;

  // Transparent revenue band estimation anchored on verified monthly bought badges when present
  const lowMult = productType === "physical" ? 35 : 50;
  const midMult = productType === "physical" ? 55 : 90;
  const highMult = productType === "physical" ? 85 : 150;

  let observedMonthlyBoughtCount = 0;
  const monthlyLowUsd = Math.round(
    products.reduce((acc, p) => {
      const bought = p.salesSignals?.monthlyBoughtMin;
      if (bought && bought > 0) {
        observedMonthlyBoughtCount++;
        return acc + bought * p.price;
      }
      return acc + (p.reviewVelocityMonthly ?? 0) * lowMult * p.price;
    }, 0)
  );
  const monthlyMidUsd = Math.round(
    products.reduce((acc, p) => {
      const bought = p.salesSignals?.monthlyBoughtMin;
      if (bought && bought > 0) return acc + bought * 1.45 * p.price;
      return acc + (p.reviewVelocityMonthly ?? 0) * midMult * p.price;
    }, 0)
  );
  const monthlyHighUsd = Math.round(
    products.reduce((acc, p) => {
      const bought = p.salesSignals?.monthlyBoughtMin;
      if (bought && bought > 0) return acc + bought * 2.2 * p.price;
      return acc + (p.reviewVelocityMonthly ?? 0) * highMult * p.price;
    }, 0)
  );

  const revenueConfidence: Confidence =
    observedMonthlyBoughtCount >= Math.max(5, Math.floor(products.length * 0.4))
      ? "high"
      : observedMonthlyBoughtCount >= 2 ||
          velocities.length >= Math.max(5, Math.floor(products.length * 0.6))
        ? "medium"
        : "low";

  const salesVelocitySummary = computeSalesVelocitySummary(products, productType);
  const verifiedPricingTiersWrap = computeVerifiedPricingTiers(products);
  const verifiedPositioningWrap = computeVerifiedPositioningPoints(products);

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
        dataType:
          observedMonthlyBoughtCount >= Math.max(5, Math.floor(products.length * 0.4))
            ? "verified"
            : "estimated",
        confidence: revenueConfidence,
        sourceUrls,
        quotes: [],
        formula:
          observedMonthlyBoughtCount > 0
            ? "Observed monthlyBoughtMin * price ([1.0x..2.2x]) where available, else reviewVelocityMonthly * categoryMult * price."
            : productType === "physical"
              ? "sum(reviewVelocityMonthly * [35x..85x review-to-order multiplier] * listingPrice)"
              : "sum(reviewVelocityMonthly * [50x..150x review-to-subscriber multiplier] * monthlyPlanPrice)",
        methodology:
          observedMonthlyBoughtCount > 0
            ? `Anchored on ${observedMonthlyBoughtCount} listing(s) with directly scraped monthly-bought badges (${salesVelocitySummary.totalMonthlyBoughtFloor.toLocaleString()}+ verified units/mo floor) plus review-velocity fallback for remaining ${products.length - observedMonthlyBoughtCount} listings.`
            : "Derived deterministically from observed monthly review velocity across scraped listings multiplied by category review-propensity bounds. Represents sampled visible cohort only.",
        sampleSize: Math.max(observedMonthlyBoughtCount, velocities.length),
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
        "0.45 * min(100, effectiveReviewDepth/1500*100) + 0.30 * min(100, HHI/3500*100) + 0.25 * min(100, avgVelocity/120*100)",
      methodology: `Composite index combining rated-cohort review depth (falls back to rated median when unrated DTC/comparators push global median to 0), brand HHI over ${brandPool.length} identifiable-brand listings (excludes placeholder words like 'Lampa'/'Modern'/'RGB'), and capped monthly review velocity.`,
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
        confidence: eligibleRegions.length >= 2 && !channelMixSkewed ? "medium" : "low",
        sourceUrls,
        quotes: [],
        formula:
          "min(70, ((maxRegionNetEur - minRegionNetEur) / minRegionNetEur) * 140) + supplyGapBonus + dtcGapBonus",
        methodology:
          "Strips regional VAT (RO 21%, DE 19%, FR 20%, IT 22%, ES 21%, US 0%), normalizes to EUR via ECB/Frankfurter rates, and compares median Net Ex-VAT prices across RO, DE, FR, IT, ES, and US.",
        sampleSize: products.length,
      },
    },
    salesVelocitySummary,
    verifiedPricingTiers: verifiedPricingTiersWrap.tiers,
    verifiedPricingTiersProvenance: verifiedPricingTiersWrap.provenance,
    verifiedPositioningPoints: verifiedPositioningWrap.points,
    verifiedPositioningProvenance: verifiedPositioningWrap.provenance,
  };
}
