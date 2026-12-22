import type { CmsPlatform, ShippingSignals } from "../../src/lib/schema";

export interface StorefrontFingerprint {
  cmsPlatform: CmsPlatform;
  trackingPixels: string[];
  shippingSignals: ShippingSignals;
  metaAdLibraryUrl: string | null;
}

export function detectCmsPlatform(html: string): CmsPlatform {
  const lower = html.toLowerCase();
  if (
    lower.includes("cdn.shopify.com") ||
    lower.includes("shopify.theme") ||
    lower.includes("window.shopify")
  ) {
    return "Shopify";
  }
  if (
    lower.includes("cdn.gomag.ro") ||
    lower.includes("gomag.ro/") ||
    lower.includes("data-gomag")
  ) {
    return "Gomag";
  }
  if (
    lower.includes("cdn.merchantpro.ro") ||
    lower.includes("merchantpro.ro/") ||
    lower.includes("shopmania.biz")
  ) {
    return "MerchantPro";
  }
  if (
    lower.includes("wp-content/plugins/woocommerce") ||
    lower.includes("class=\"woocommerce") ||
    lower.includes("woocommerce-price-amount")
  ) {
    return "WooCommerce";
  }
  if (
    lower.includes("/modules/ps_") ||
    lower.includes("prestashop.urls") ||
    lower.includes('content="prestashop"')
  ) {
    return "PrestaShop";
  }
  if (
    lower.includes("index.php?route=product/") ||
    lower.includes("catalog/view/theme/")
  ) {
    return "OpenCart";
  }
  if (lower.includes("sw-price") || lower.includes("shopware-storefront")) {
    return "Shopware";
  }
  if (
    lower.includes("mage/cookies") ||
    lower.includes("text/x-magento-init") ||
    lower.includes("static/version") && lower.includes("magento_")
  ) {
    return "Magento";
  }
  return "Custom";
}

export function detectTrackingPixels(html: string, networkUrls: string[] = []): string[] {
  const lower = html.toLowerCase();
  const net = networkUrls.map((u) => u.toLowerCase());
  const pixels = new Set<string>();

  const netHas = (needles: string[]) => net.some((u) => needles.some((n) => u.includes(n)));

  if (
    lower.includes("connect.facebook.net") ||
    lower.includes("fbq(") ||
    lower.includes("facebook-pixel") ||
    lower.includes("meta-pixel") ||
    netHas(["connect.facebook.net", "facebook.com/tr", "fbevents.js"])
  ) {
    pixels.add("Meta Pixel");
  }
  if (
    lower.includes("analytics.tiktok.com") ||
    lower.includes("ttq.track") ||
    lower.includes("ttq.load") ||
    netHas(["analytics.tiktok.com", "tiktok.com/api/v2/pixel"])
  ) {
    pixels.add("TikTok Pixel");
  }
  if (
    lower.includes("googletagmanager.com/gtag") ||
    lower.includes("googleadservices.com") ||
    lower.includes("gtag('config'") ||
    lower.includes('gtag("config"') ||
    netHas(["googleadservices.com", "google.com/pagead", "doubleclick.net"])
  ) {
    pixels.add("Google Ads / gtag");
  }
  if (
    lower.includes("google-analytics.com/g/collect") ||
    /g-[a-z0-9]{8,12}/.test(lower) ||
    netHas(["google-analytics.com/g/collect", "analytics.google.com/g/collect"])
  ) {
    pixels.add("GA4");
  }
  if (
    lower.includes("googletagmanager.com/gtm.js") ||
    /gtm-[a-z0-9]{5,10}/.test(lower) ||
    netHas(["googletagmanager.com/gtm.js"])
  ) {
    pixels.add("GTM");
  }
  if (
    lower.includes("static.klaviyo.com") ||
    lower.includes("_learnq") ||
    netHas(["static.klaviyo.com", "a.klaviyo.com"])
  ) {
    pixels.add("Klaviyo");
  }
  if (
    lower.includes("omnisrc.com") ||
    lower.includes("omnisend") ||
    netHas(["omnisrc.com", "omnisendlink.com"])
  ) {
    pixels.add("Omnisend");
  }
  if (
    lower.includes("ct.pinterest.com") ||
    lower.includes("pintrk(") ||
    netHas(["ct.pinterest.com", "s.pinimg.com/ct/"])
  ) {
    pixels.add("Pinterest Tag");
  }
  if (
    lower.includes("sc-static.net/scevent") ||
    lower.includes("snaptr(") ||
    netHas(["sc-static.net/scevent", "tr.snapchat.com"])
  ) {
    pixels.add("Snap Pixel");
  }
  if (
    lower.includes("clarity.ms/tag") ||
    netHas(["clarity.ms/tag", "c.clarity.ms"])
  ) {
    pixels.add("Microsoft Clarity");
  }
  if (
    lower.includes("static.hotjar.com") ||
    netHas(["static.hotjar.com", "script.hotjar.com"])
  ) {
    pixels.add("Hotjar");
  }
  if (
    lower.includes("snap.licdn.com") ||
    netHas(["snap.licdn.com", "px.ads.linkedin.com"])
  ) {
    pixels.add("LinkedIn Insight");
  }
  if (
    lower.includes("web-pixels-manager") ||
    lower.includes("shopify.loadfeatures") && lower.includes("pixel") ||
    netHas(["/wpm/", "monorail-edge.shopifysvc.com"])
  ) {
    pixels.add("Shopify Web Pixels");
  }

  return Array.from(pixels);
}

export function extractShippingSignals(
  html: string,
  bodyText: string,
  jsonLdAvailability?: string | null
): ShippingSignals {
  const combined = `${bodyText}\n${html}`.slice(0, 60000);

  const codAvailable =
    /\b(ramburs|plata la livrare|plata ramburs|cash on delivery|nachnahme|paiement\s+[aà]\s+la\s+livraison|contrassegno|contrareembolso|contra\s+reembolso|platba p[řr]i p[řr]evzet[íi])\b/i.test(
      combined
    );

  const parcelLockerAvailable =
    /\b(easybox|sameday locker|fanbox|packstation|mondial relay|point relais|relais colis|punto ritiro|punto pack|inpost locker|paczkomat|inpost|parcel locker|amazon locker)\b/i.test(
      combined
    );

  // Prefer matches that include an explicit currency amount/threshold
  const freeShipThresholdMatch = bodyText.match(
    /((?:livrare|transport)\s+gratuit[aă][^\n.]{0,24}\d+[^\n.]{0,16}(?:ron|lei|eur|€)|free\s+(?:us\s+|eu\s+)?shipping[^\n.]{0,20}(?:\$|€|£)\d+[^\n.]{0,12}|versandkostenfrei\s+ab\s+\d+[^\n.]{0,12}(?:€|eur)|livraison\s+gratuite[^\n.]{0,20}\d+[^\n.]{0,12}(?:€|eur)|spedizione\s+gratuita[^\n.]{0,20}\d+[^\n.]{0,12}(?:€|eur)|env[íi]o\s+(?:gratis|gratuito)[^\n.]{0,20}\d+[^\n.]{0,12}(?:€|eur))/i
  );
  const freeShipGenericMatch = bodyText.match(
    /\b(livrare gratuita|transport gratuit|free shipping|versandkostenfrei|livraison gratuite|spedizione gratuita|env[íi]o gratis|env[íi]o gratuito)\b/i
  );
  const freeShippingThreshold = freeShipThresholdMatch
    ? freeShipThresholdMatch[1].replace(/\s+/g, " ").trim().slice(0, 72)
    : freeShipGenericMatch
      ? freeShipGenericMatch[1].replace(/\s+/g, " ").trim().slice(0, 48)
      : null;

  let inStock: boolean | null = null;
  if (jsonLdAvailability) {
    if (/instock/i.test(jsonLdAvailability)) inStock = true;
    else if (/outofstock|discontinued/i.test(jsonLdAvailability)) inStock = false;
  } else {
    // Only trust explicit short stock lines (avoid matching FAQ/footer copy like "Produsele în stoc se livrează...")
    const lines = bodyText.slice(0, 4000).split(/\n+/).map((l) => l.trim()).filter((l) => l.length > 0 && l.length <= 36);
    if (lines.some((l) => /^(în stoc|in stoc|in stock|auf lager|en stock|disponibile)\b/i.test(l))) {
      inStock = true;
    } else if (lines.some((l) => /^(stoc epuizat|indisponibil|out of stock|ausverkauft|rupture de stock|esaurito|agotado)\b/i.test(l))) {
      inStock = false;
    }
  }

  return {
    codAvailable,
    parcelLockerAvailable,
    freeShippingThreshold,
    inStock,
  };
}

export function buildMetaAdLibraryUrl(
  storeUrl: string,
  countryCode: string,
  pixels: string[]
): string | null {
  if (!pixels.includes("Meta Pixel")) return null;
  try {
    const host = new URL(storeUrl).hostname.replace(/^www\./, "");
    const country =
      countryCode === "RO" || countryCode === "DE" || countryCode === "FR" || countryCode === "GB" || countryCode === "US"
        ? countryCode
        : "ALL";
    return `https://www.facebook.com/ads/library/?active_status=active&ad_type=all&country=${country}&q=${encodeURIComponent(
      host
    )}`;
  } catch {
    return null;
  }
}

export function fingerprintStorefront(params: {
  html: string;
  bodyText: string;
  url: string;
  countryCode: string;
  jsonLdAvailability?: string | null;
  networkUrls?: string[];
}): StorefrontFingerprint {
  const cmsPlatform = detectCmsPlatform(params.html);
  const trackingPixels = detectTrackingPixels(params.html, params.networkUrls ?? []);
  const shippingSignals = extractShippingSignals(
    params.html,
    params.bodyText,
    params.jsonLdAvailability
  );
  const metaAdLibraryUrl = buildMetaAdLibraryUrl(
    params.url,
    params.countryCode,
    trackingPixels
  );

  return {
    cmsPlatform,
    trackingPixels,
    shippingSignals,
    metaAdLibraryUrl,
  };
}
