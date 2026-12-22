import type {
  PositioningPoint,
  PricingTierAnalysis,
  ProductItem,
  ProductType,
  Provenance,
  SalesVelocityLeader,
  SalesVelocitySummary,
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

const GENERIC_PLACEHOLDER_BRANDS = new Set([
  "",
  "unknown",
  "unbranded",
  "generic",
  "marketplace",
  "etsy seller",
  "ro retailer",
  "de retailer",
  "fr retailer",
  "it retailer",
  "es retailer",
  "eu retailer",
  "amazon",
  "ebay",
  "lampa",
  "lamp",
  "modern",
  "white",
  "black",
  "rgb",
  "led",
  "set",
  "cordless",
  "reading",
  "portable",
  "mini",
  "smart",
  "wooden",
  "wood",
]);

export function isMeaningfulBrand(brand: string): boolean {
  const clean = brand.trim().toLowerCase();
  if (clean.length < 2) return false;
  if (GENERIC_PLACEHOLDER_BRANDS.has(clean)) return false;
  if (/^\d/.test(clean)) return false;
  return true;
}

export function computeSalesVelocitySummary(
  products: ProductItem[],
  productType: ProductType
): SalesVelocitySummary {
  const lowMult = productType === "physical" ? 35 : 50;
  let observedSalesCount = 0;
  let observedBadgeOrRankCount = 0;
  let totalMonthlyBoughtFloor = 0;
  let totalCumulativeSold = 0;
  const pixelCounts: Record<string, number> = {};
  const dtcProducts = products.filter((p) => p.channelType === "independent_dtc");
  let pixelDetectedDtcCount = 0;

  for (const p of dtcProducts) {
    if (p.trackingPixels && p.trackingPixels.length > 0) {
      pixelDetectedDtcCount++;
      for (const px of p.trackingPixels) {
        pixelCounts[px] = (pixelCounts[px] ?? 0) + 1;
      }
    }
  }

  const leaders: SalesVelocityLeader[] = products.map((p) => {
    const ss = p.salesSignals;
    const monthlyBoughtMin = ss?.monthlyBoughtMin ?? null;
    const soldCountCumulative = ss?.soldCountCumulative ?? null;
    const watcherCount = ss?.watcherCount ?? null;
    const inCartCount = ss?.inCartCount ?? null;
    const bestsellerRank = ss?.bestsellerRank ?? null;
    const badges = ss?.badges ?? [];

    const hasObservedSales = Boolean(
      (monthlyBoughtMin && monthlyBoughtMin > 0) ||
        (soldCountCumulative && soldCountCumulative > 0) ||
        (inCartCount && inCartCount > 0) ||
        bestsellerRank !== null
    );
    const hasBadgeOrRank = hasObservedSales || badges.length > 0 || Boolean(ss?.bsrRank);

    if (hasObservedSales) observedSalesCount++;
    if (hasBadgeOrRank) observedBadgeOrRankCount++;
    if (monthlyBoughtMin && monthlyBoughtMin > 0) totalMonthlyBoughtFloor += monthlyBoughtMin;
    if (soldCountCumulative && soldCountCumulative > 0) totalCumulativeSold += soldCountCumulative;

    const estimatedMonthlyRevFloorUsd =
      monthlyBoughtMin && monthlyBoughtMin > 0
        ? Math.round(monthlyBoughtMin * p.price)
        : Math.round((p.reviewVelocityMonthly ?? 0) * lowMult * p.price);

    return {
      productId: p.id,
      title: p.title,
      brand: p.brand,
      platform: p.platform,
      regionCode: p.regionCode,
      channelType: p.channelType,
      url: p.url,
      price: p.price,
      rating: p.rating,
      reviewCount: p.reviewCount,
      monthlyBoughtMin,
      monthlyBoughtLabel: ss?.monthlyBoughtLabel ?? null,
      soldCountCumulative,
      watcherCount,
      inCartCount,
      bestsellerRank,
      badges,
      velocitySource: ss?.velocitySource ?? (p.reviewVelocityMonthly ? "review_count_36mo_fallback" : "none"),
      estimatedMonthlyRevFloorUsd,
      isObservedSales: hasObservedSales,
    };
  });

  leaders.sort((a, b) => {
    const aBought = a.monthlyBoughtMin ?? 0;
    const bBought = b.monthlyBoughtMin ?? 0;
    if (aBought !== bBought) return bBought - aBought;
    const aSold = a.soldCountCumulative ?? 0;
    const bSold = b.soldCountCumulative ?? 0;
    if (aSold !== bSold) return bSold - aSold;
    const aCart = a.inCartCount ?? 0;
    const bCart = b.inCartCount ?? 0;
    if (aCart !== bCart) return bCart - aCart;
    if (a.reviewCount !== b.reviewCount) return b.reviewCount - a.reviewCount;
    return b.estimatedMonthlyRevFloorUsd - a.estimatedMonthlyRevFloorUsd;
  });

  const topSellers = leaders
    .filter((l) => l.isObservedSales || l.badges.length > 0 || l.reviewCount > 0)
    .slice(0, 12);

  const sourceUrls = Array.from(new Set(topSellers.map((s) => s.url))).slice(0, 12);
  const obsRatio = products.length > 0 ? observedSalesCount / products.length : 0;

  return {
    observedSalesCount,
    observedBadgeOrRankCount,
    totalMonthlyBoughtFloor,
    totalCumulativeSold,
    dtcCount: dtcProducts.length,
    pixelDetectedDtcCount,
    pixelCounts,
    topSellers,
    provenance: {
      dataType: observedSalesCount > 0 ? "verified" : "estimated",
      confidence:
        obsRatio >= 0.4 && observedSalesCount >= 4
          ? "high"
          : observedSalesCount >= 1 || topSellers.length >= 5
            ? "medium"
            : "low",
      sourceUrls,
      quotes: [],
      formula:
        "Amazon monthlyBoughtMin * price (observed floor), falling back to reviewVelocityMonthly * categoryLowMult * price when no sales badge exists.",
      methodology: `Aggregated marketplace sales badges (${observedSalesCount}/${products.length} listings with direct bought/sold/cart/rank signals) and runtime ad-pixel fingerprints (${pixelDetectedDtcCount}/${dtcProducts.length} DTC stores with detected tags).`,
      sampleSize: products.length,
    },
  };
}

export function computeVerifiedPricingTiers(products: ProductItem[]): {
  tiers: PricingTierAnalysis[];
  provenance: Provenance;
} {
  const priced = products.filter((p) => p.price > 0);
  const sourceUrls = Array.from(new Set(priced.map((p) => p.url))).slice(0, 12);
  if (priced.length === 0) {
    return {
      tiers: [],
      provenance: {
        dataType: "verified",
        confidence: "low",
        sourceUrls: [],
        quotes: [],
        methodology: "No priced listings available to compute quartile pricing tiers.",
        sampleSize: 0,
      },
    };
  }

  const sortedPrices = priced.map((p) => p.price).sort((a, b) => a - b);
  const minP = sortedPrices[0];
  const p25 = quantile(sortedPrices, 0.25);
  const med = quantile(sortedPrices, 0.5);
  const p75 = quantile(sortedPrices, 0.75);
  const maxP = sortedPrices[sortedPrices.length - 1];

  const defs = [
    { name: "Entry / Budget (P0–P25)", min: minP, max: p25 },
    { name: "Value Core (P25–P50)", min: p25, max: med },
    { name: "Upper Core (P50–P75)", min: med, max: p75 },
    { name: "Premium / Boutique (P75–P100)", min: p75, max: maxP },
  ];

  // Collapse identical cutpoints when small/flat cohorts occur
  const uniqueDefs: Array<{ name: string; min: number; max: number }> = [];
  for (const d of defs) {
    const prev = uniqueDefs[uniqueDefs.length - 1];
    if (prev && Math.abs(d.max - prev.max) < 0.01 && Math.abs(d.min - prev.min) < 0.01) {
      continue;
    }
    uniqueDefs.push(d);
  }

  const tiersProvenance: Provenance = {
    dataType: "verified",
    confidence: priced.length >= 12 ? "high" : priced.length >= 5 ? "medium" : "low",
    sourceUrls,
    quotes: [],
    formula:
      "Quartile-anchored bands (P0–P25, P25–P50, P50–P75, P75–P100) with exact listingCount, sharePercent, medianRating, and monthlyBoughtMin sums.",
    methodology: `Computed deterministically across ${priced.length} priced scraped listings (no synthetic tier guesses).`,
    sampleSize: priced.length,
  };

  const tiers: PricingTierAnalysis[] = uniqueDefs.map((d, idx) => {
    const isLast = idx === uniqueDefs.length - 1;
    const band = priced.filter((p) =>
      isLast ? p.price >= d.min && p.price <= d.max + 0.001 : p.price >= d.min && p.price < d.max
    );
    const ratings = band
      .map((p) => p.rating)
      .filter((r): r is number => r !== null && r > 0)
      .sort((a, b) => a - b);
    const medianRating = ratings.length > 0 ? round2(quantile(ratings, 0.5)) : null;
    const vels = band
      .map((p) => p.reviewVelocityMonthly)
      .filter((v): v is number => v !== null && v >= 0);
    const avgVel =
      vels.length > 0
        ? round2(vels.reduce((a, b) => a + b, 0) / vels.length)
        : 0;
    const monthlyBoughtFloor = band.reduce(
      (sum, p) => sum + (p.salesSignals?.monthlyBoughtMin ?? 0),
      0
    );
    const dtcCount = band.filter((p) => p.channelType === "independent_dtc").length;
    const mpCount = band.filter((p) => p.channelType === "marketplace").length;
    const sharePercent = round2((band.length / priced.length) * 100);
    const regionsPresent = Array.from(new Set(band.map((p) => p.regionCode))).join(", ");

    const typicalFeatures: string[] = [
      `${band.length} listings (${mpCount} MP · ${dtcCount} DTC)`,
      `Regions: ${regionsPresent || "—"}`,
      medianRating !== null
        ? `Median rating: ${medianRating.toFixed(2)}★ (n=${ratings.length} rated)`
        : "No ratings captured in this band",
    ];
    if (monthlyBoughtFloor > 0) {
      typicalFeatures.push(`Observed floor: ${monthlyBoughtFloor.toLocaleString()}+ units/mo`);
    }

    const gapOpportunity =
      band.length === 0
        ? "Empty band — potential pricing gap to test."
        : medianRating !== null && medianRating < 4.1
          ? `Quality cliff (${medianRating.toFixed(2)}★ median) — strong opening for a higher-reliability offer.`
          : dtcCount > mpCount
            ? `DTC-dominated (${Math.round((dtcCount / band.length) * 100)}% independent stores) — brand/offer differentiation carries pricing power.`
            : monthlyBoughtFloor > 0
              ? `Validated demand floor of ${monthlyBoughtFloor.toLocaleString()}+ units/mo across ${band.length} listings.`
              : `Competitive band averaging ${avgVel} rev/mo; differentiate on bundles or faster local fulfillment.`;

    return {
      tierName: d.name,
      priceRangeLabel: `$${round2(d.min).toFixed(2)}–$${round2(d.max).toFixed(2)}`,
      minPrice: round2(d.min),
      maxPrice: round2(d.max),
      sharePercent,
      typicalFeatures,
      gapOpportunity,
      listingCount: band.length,
      medianRating,
      avgReviewVelocityMonthly: avgVel,
      monthlyBoughtFloor,
      provenance: tiersProvenance,
    };
  });

  return { tiers, provenance: tiersProvenance };
}

export function computeVerifiedPositioningPoints(products: ProductItem[]): {
  points: PositioningPoint[];
  provenance: Provenance;
} {
  const pool = products.filter(
    (p) =>
      p.price > 0 &&
      (p.rating !== null ||
        (p.salesSignals?.monthlyBoughtMin ?? 0) > 0 ||
        p.reviewCount > 0)
  );
  const fallbackPool = pool.length >= 3 ? pool : products.filter((p) => p.price > 0);
  if (fallbackPool.length === 0) {
    return {
      points: [],
      provenance: {
        dataType: "verified",
        confidence: "low",
        sourceUrls: [],
        quotes: [],
        methodology: "Insufficient priced/rated listings to compute objective positioning matrix.",
        sampleSize: 0,
      },
    };
  }

  const prices = fallbackPool.map((p) => p.price).sort((a, b) => a - b);
  const p5 = quantile(prices, 0.05);
  const p95 = quantile(prices, 0.95);
  const priceSpan = Math.max(1, p95 - p5);
  const maxReviews = Math.max(1, ...fallbackPool.map((p) => p.reviewCount));
  const maxBought = Math.max(0, ...fallbackPool.map((p) => p.salesSignals?.monthlyBoughtMin ?? 0));

  const ranked = [...fallbackPool].sort((a, b) => {
    const aScore = (a.salesSignals?.monthlyBoughtMin ?? 0) * 3 + a.reviewCount;
    const bScore = (b.salesSignals?.monthlyBoughtMin ?? 0) * 3 + b.reviewCount;
    return bScore - aScore;
  });

  const selected: ProductItem[] = [];
  const seenBrands = new Set<string>();
  for (const p of ranked) {
    const key = isMeaningfulBrand(p.brand) ? p.brand.toLowerCase() : p.id;
    if (seenBrands.has(key)) continue;
    seenBrands.add(key);
    selected.push(p);
    if (selected.length >= 8) break;
  }

  const points: PositioningPoint[] = selected.map((p) => {
    const xRaw = ((p.price - p5) / priceSpan) * 100;
    const xScore = Math.max(4, Math.min(96, Math.round(xRaw)));

    const ratingNorm = p.rating !== null ? Math.max(0, Math.min(1, (p.rating - 3) / 2)) : 0.35;
    const reviewNorm = Math.log10(p.reviewCount + 1) / Math.log10(maxReviews + 1);
    const boughtNorm =
      maxBought > 0 ? Math.log10((p.salesSignals?.monthlyBoughtMin ?? 0) + 1) / Math.log10(maxBought + 1) : 0;
    const yRaw =
      maxBought > 0
        ? ratingNorm * 50 + reviewNorm * 25 + boughtNorm * 25
        : ratingNorm * 65 + reviewNorm * 35;
    const yScore = Math.max(4, Math.min(96, Math.round(yRaw)));

    const label = isMeaningfulBrand(p.brand)
      ? `${p.brand} (${p.regionCode})`
      : `${p.title.slice(0, 22).trim()} (${p.regionCode})`;
    const salesNote = p.salesSignals?.monthlyBoughtMin
      ? ` · ${p.salesSignals.monthlyBoughtMin.toLocaleString()}+/mo`
      : p.salesSignals?.soldCountCumulative
        ? ` · ${p.salesSignals.soldCountCumulative.toLocaleString()} sold`
        : "";

    return {
      name: label,
      xScore,
      yScore,
      isRecommendedWhiteSpace: false,
      note: `$${p.price.toFixed(2)} · ${p.rating !== null ? `${p.rating.toFixed(1)}★` : "unrated"} · ${p.reviewCount.toLocaleString()} rev${salesNote}`,
      productId: p.id,
      price: p.price,
      rating: p.rating,
      reviewCount: p.reviewCount,
    };
  });

  const ratedCount = fallbackPool.filter((p) => p.rating !== null && p.rating > 0).length;
  return {
    points,
    provenance: {
      dataType: "verified",
      confidence: ratedCount >= 8 ? "high" : ratedCount >= 3 ? "medium" : "low",
      sourceUrls: selected.map((p) => p.url),
      quotes: [],
      formula:
        "X = clamped P5–P95 price percentile; Y = 0.65 * norm(rating 3.0–5.0) + 0.35 * logNorm(reviewCount) [or 0.50/0.25/0.25 with monthlyBoughtMin].",
      methodology: `Computed deterministically from scraped prices, ratings, review counts, and observed sales badges across ${fallbackPool.length} listings (${ratedCount} rated).`,
      sampleSize: fallbackPool.length,
    },
  };
}
