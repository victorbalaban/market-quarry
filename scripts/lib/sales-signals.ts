import type { SalesSignals, VelocitySource } from "../../src/lib/schema";

export function emptySalesSignals(): SalesSignals {
  return {
    monthlyBoughtMin: null,
    monthlyBoughtLabel: null,
    bsrRank: null,
    bsrCategory: null,
    soldCountCumulative: null,
    watcherCount: null,
    inCartCount: null,
    shopTotalSales: null,
    bestsellerRank: null,
    stockScarcityLabel: null,
    badges: [],
    recentReviewVelocityMonthly: null,
    velocitySource: "none",
  };
}

/**
 * Parses abbreviated or localized integer counts like "1K+", "1.5K+", "1,200", "2.000+".
 */
export function parseAbbreviatedCount(raw: string): number | null {
  if (!raw) return null;
  const cleaned = raw.trim().replace(/\u00a0/g, " ");
  const kMatch = cleaned.match(/(\d+(?:[.,]\d+)?)\s*(k|mii|tsd\.?|mil)\b/i);
  if (kMatch) {
    const num = Number(kMatch[1].replace(",", "."));
    if (Number.isFinite(num) && num > 0) return Math.round(num * 1000);
  }
  const mMatch = cleaned.match(/(\d+(?:[.,]\d+)?)\s*(m|mio\.?|mln)\b/i);
  if (mMatch) {
    const num = Number(mMatch[1].replace(",", "."));
    if (Number.isFinite(num) && num > 0) return Math.round(num * 1_000_000);
  }
  // Handle European thousands separator like "1.200" or "2 500" or US "1,200"
  const intMatch = cleaned.match(/(\d{1,3}(?:[.,\s]\d{3})+|\d+)/);
  if (!intMatch) return null;
  const digits = intMatch[1].replace(/[.,\s]/g, "");
  const val = Number.parseInt(digits, 10);
  return Number.isFinite(val) && val >= 0 ? val : null;
}

/**
 * Extracts localized Amazon search-card / PDP sales signals:
 * - "500+ bought in past month" (EN/DE/FR/IT/ES)
 * - "Best Seller" / "Amazon's Choice" / BSR badges
 * - Limited-time deal / stock scarcity
 */
export function parseAmazonSalesSignals(cardText: string): SalesSignals {
  const sig = emptySalesSignals();
  if (!cardText) return sig;
  const text = cardText.replace(/\s+/g, " ");

  const boughtPatterns = [
    /(\d+(?:[.,]\d+)?\s*(?:k|m)?\+?|\d{1,3}(?:[.,\s]\d{3})+\+?)\s*(?:bought in (?:the )?past month)/i,
    /(\d+(?:[.,]\d+)?\s*(?:k|tsd\.?|mio\.?)?\+?|\d{1,3}(?:[.,\s]\d{3})+\+?)\s*(?:mal\s+im\s+letzten\s+monat\s+gekauft)/i,
    /(\d+(?:[.,]\d+)?\s*(?:k|m)?\+?|\d{1,3}(?:[.,\s]\d{3})+\+?)\s*(?:achet[eé]s?\s+au\s+cours\s+du\s+mois\s+dernier|plus\s+de\s+\d+\s+achet[eé]s)/i,
    /(?:pi[uù]\s+di\s+)?(\d+(?:[.,]\d+)?\s*(?:k|m)?\+?|\d{1,3}(?:[.,\s]\d{3})+\+?)\s*(?:acquistat[ioe]\s+nell['’]ultimo\s+mese)/i,
    /(?:m[aá]s\s+de\s+)?(\d+(?:[.,]\d+)?\s*(?:k|mil)?\+?|\d{1,3}(?:[.,\s]\d{3})+\+?)\s*(?:comprados?\s+el\s+mes\s+pasado)/i,
  ];
  for (const re of boughtPatterns) {
    const match = text.match(re);
    if (match) {
      const count = parseAbbreviatedCount(match[1]);
      if (count !== null && count > 0) {
        sig.monthlyBoughtMin = count;
        sig.monthlyBoughtLabel = match[0].trim().slice(0, 64);
        sig.velocitySource = "observed_monthly_bought";
        break;
      }
    }
  }

  const bsrMatch = text.match(
    /#\s*(\d{1,3}(?:[.,]\d{3})*|\d+)\s+(?:in|en|dans)\s+([A-Za-zÀ-ÿ0-9 &,'/-]{3,48}?)(?:\s*\(|$|\s{2,})/i
  );
  if (bsrMatch) {
    const rank = parseAbbreviatedCount(bsrMatch[1]);
    if (rank && rank > 0) {
      sig.bsrRank = rank;
      sig.bsrCategory = bsrMatch[2].trim().slice(0, 48);
    }
  }

  const badges = new Set<string>();
  if (/\b(#\s*1\s*)?(best\s*seller|nr\.?\s*1\s*bestseller|n[°º]\s*1\s*des\s*ventes|n[°º]\s*1\s*pi[uù]\s*venduto|m[aá]s\s*vendido)\b/i.test(text)) {
    badges.add("Best Seller");
  }
  if (/\b(amazon['’]s\s*choice|amazons?\s*tipp|choix\s*d['’]amazon|scelta\s*amazon|opci[oó]n\s*amazon)\b/i.test(text)) {
    badges.add("Amazon's Choice");
  }
  if (/\b(overall\s*pick|meilleur\s*choix|scelta\s*complessiva|elecci[oó]n\s*general)\b/i.test(text)) {
    badges.add("Overall Pick");
  }
  if (/\b(limited\s*time\s*deal|befristetes\s*angebot|offre\s*[àa]\s*dur[eé]e\s*limit[eé]e|offerta\s*a\s*tempo|oferta\s*flash)\b/i.test(text)) {
    badges.add("Limited Deal");
  }
  sig.badges = Array.from(badges);

  const stockMatch = text.match(
    /\b(only\s+\d+\s+left\s+in\s+stock|nur\s+noch\s+\d+\s+auf\s+lager|plus\s+que\s+\d+\s+en\s+stock|disponibilit[àa]:\s*solo\s+\d+|solo\s+queda[n]?\s+\d+\s+en\s+stock)\b/i
  );
  if (stockMatch) {
    sig.stockScarcityLabel = stockMatch[1].trim().slice(0, 64);
  }

  return sig;
}

/**
 * Extracts localized eBay cumulative sold & watcher counts.
 */
export function parseEbaySalesSignals(cardText: string): SalesSignals {
  const sig = emptySalesSignals();
  if (!cardText) return sig;
  const text = cardText.replace(/\s+/g, " ");

  const soldPatterns = [
    /(\d{1,3}(?:[.,\s]\d{3})+|\d+\+?)\s*(?:sold|verkauft|vendus?|vendut[ioe]|vendidos?)\b/i,
  ];
  for (const re of soldPatterns) {
    const match = text.match(re);
    if (match) {
      const count = parseAbbreviatedCount(match[1]);
      if (count !== null && count > 0) {
        sig.soldCountCumulative = count;
        sig.velocitySource = "ebay_sold";
        break;
      }
    }
  }

  const watcherPatterns = [
    /(\d{1,3}(?:[.,\s]\d{3})+|\d+\+?)\s*(?:watching|watchers?|beobachter|suivent|personnes?\s+suivent|che\s+osservano|osservatori|siguiendo|seguidores)\b/i,
  ];
  for (const re of watcherPatterns) {
    const match = text.match(re);
    if (match) {
      const count = parseAbbreviatedCount(match[1]);
      if (count !== null && count > 0) {
        sig.watcherCount = count;
        break;
      }
    }
  }

  const badges = new Set<string>();
  if (/\b(best\s*seller|top\s*rated|top-bewertung|meilleur\s*vendeur|affidabilit[àa]\s*top)\b/i.test(text)) {
    badges.add("Top Rated");
  }
  if (/\b(last\s+one|almost\s+gone|nur\s+noch\s+1|fast\s+ausverkauft|derni[eè]r|ultim[oa])\b/i.test(text)) {
    badges.add("Low Stock");
    sig.stockScarcityLabel = "Almost gone";
  }
  sig.badges = Array.from(badges);
  return sig;
}

/**
 * Extracts Etsy cart demand, bestseller / star seller badges, and shop total sales.
 */
export function parseEtsySalesSignals(cardText: string): SalesSignals {
  const sig = emptySalesSignals();
  if (!cardText) return sig;
  const text = cardText.replace(/\s+/g, " ");

  const cartMatch = text.match(
    /(\d{1,3}(?:[.,]\d{3})*|\d+\+?)\s*(?:people\s+have\s+this\s+in\s+their\s+cart|in\s+carts?|im\s+warenkorb|dans\s+le\s+panier|nel\s+carrello|en\s+su\s+carrito)/i
  );
  if (cartMatch) {
    const count = parseAbbreviatedCount(cartMatch[1]);
    if (count !== null && count > 0) {
      sig.inCartCount = count;
      sig.velocitySource = "etsy_cart_sales";
    }
  }

  const shopSalesMatch = text.match(
    /(\d+(?:[.,]\d+)?\s*(?:k|m)?|\d{1,3}(?:[.,\s]\d{3})+|\d+)\s*(?:sales|verk[aä]ufe|ventes|vendite|ventas)\b/i
  );
  if (shopSalesMatch) {
    const count = parseAbbreviatedCount(shopSalesMatch[1]);
    if (count !== null && count > 0) {
      sig.shopTotalSales = count;
      if (sig.velocitySource === "none") sig.velocitySource = "etsy_cart_sales";
    }
  }

  const badges = new Set<string>();
  if (/\b(bestseller|best\s*seller|coup\s*de\s*c[œo]ur|superventas)\b/i.test(text)) {
    badges.add("Bestseller");
  }
  if (/\b(star\s*seller|top-verk[aä]ufer|vendeur\s*star)\b/i.test(text)) {
    badges.add("Star Seller");
  }
  if (/\b(popular\s*now|beliebt|tr[eè]s\s*demand[eé]|popolare\s*ora|popular\s*ahora)\b/i.test(text)) {
    badges.add("Popular Now");
  }
  if (/\b(etsy['’]s\s*pick)\b/i.test(text)) {
    badges.add("Etsy's Pick");
  }
  sig.badges = Array.from(badges);
  return sig;
}

/**
 * Extracts eMAG / Trendyol / EU retailer scarcity & popularity badges.
 */
export function parseLocalRetailerSalesSignals(cardText: string): SalesSignals {
  const sig = emptySalesSignals();
  if (!cardText) return sig;
  const text = cardText.replace(/\s+/g, " ");

  const badges = new Set<string>();
  if (/\b(top\s*favorite|best\s*seller|super\s*pret|cel\s*mai\s*vandut|en\s*[cç]ok\s*satan)\b/i.test(text)) {
    badges.add("Top Seller");
  }
  if (/\b(genius)\b/i.test(text)) {
    badges.add("Genius");
  }
  if (/\b(resigilat|refurbished)\b/i.test(text)) {
    badges.add("Refurbished");
  }

  const boughtRoMatch = text.match(
    /(?:peste\s+)?(\d+(?:[.,]\d+)?\s*(?:k|mii)?\+?|\d+)\s*(?:vandut[ei]?|comenzi|cump[aă]rat[ei]?|persoan[eă]\s+au\s+cump[aă]rat|ki[şs]i\s+ald[ıi])/i
  );
  if (boughtRoMatch) {
    const count = parseAbbreviatedCount(boughtRoMatch[1]);
    if (count !== null && count > 0) {
      sig.soldCountCumulative = count;
    }
  }

  const favMatch = text.match(/(\d+(?:[.,]\d+)?\s*(?:k|mii)?)\s*(?:ki[şs]i\s+favoriledi|favorite)\b/i);
  if (favMatch) {
    const count = parseAbbreviatedCount(favMatch[1]);
    if (count !== null && count > 0) {
      sig.watcherCount = count;
    }
  }

  const stockMatch = text.match(
    /\b(ultim(?:ele|ul)\s+\d+\s+produs[e]?|stoc\s+limitat|son\s+\d+\s+[uü]r[uü]n|t[uü]kenmek\s+[uü]zere)\b/i
  );
  if (stockMatch) {
    sig.stockScarcityLabel = stockMatch[1].trim().slice(0, 64);
  }
  sig.badges = Array.from(badges);
  return sig;
}

export function resolveVelocityFromSignals(
  reviewCount: number,
  signals?: SalesSignals | null
): { reviewVelocityMonthly: number | null; velocitySource: VelocitySource } {
  if (signals?.recentReviewVelocityMonthly && signals.recentReviewVelocityMonthly > 0) {
    return {
      reviewVelocityMonthly: Math.round(signals.recentReviewVelocityMonthly * 10) / 10,
      velocitySource: "observed_review_dates",
    };
  }
  if (signals?.monthlyBoughtMin && signals.monthlyBoughtMin > 0) {
    // When we directly observe monthly bought floor, derive conservative implied review velocity
    // (~2.2% review rate) ONLY if no empirical review velocity exists; keep source transparent.
    const impliedFromSales = Math.max(1, Math.round(signals.monthlyBoughtMin * 0.022));
    return {
      reviewVelocityMonthly:
        reviewCount > 0
          ? Math.max(impliedFromSales, Math.min(250, Math.round(reviewCount / 36)))
          : impliedFromSales,
      velocitySource: "observed_monthly_bought",
    };
  }
  if (signals?.soldCountCumulative && signals.soldCountCumulative > 0) {
    return {
      reviewVelocityMonthly:
        reviewCount > 0
          ? Math.min(120, Math.max(1, Math.round(reviewCount / 36)))
          : null,
      velocitySource: "ebay_sold",
    };
  }
  if (reviewCount > 0) {
    return {
      reviewVelocityMonthly: Math.min(120, Math.max(1, Math.round(reviewCount / 36))),
      velocitySource: "review_count_36mo_fallback",
    };
  }
  return {
    reviewVelocityMonthly: null,
    velocitySource: signals?.bestsellerRank
      ? "shopify_bestseller"
      : signals?.inCartCount || signals?.shopTotalSales
        ? "etsy_cart_sales"
        : "none",
  };
}
