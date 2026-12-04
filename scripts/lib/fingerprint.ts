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
  if (lower.includes("gomag") || lower.includes("cdn.gomag.ro")) {
    return "Gomag";
  }
  if (lower.includes("merchantpro") || lower.includes("shopmania")) {
    return "MerchantPro";
  }
  if (
    lower.includes("woocommerce") ||
    lower.includes("wp-content/plugins/woocommerce")
  ) {
    return "WooCommerce";
  }
  if (lower.includes("prestashop") || lower.includes("/modules/ps_")) {
    return "PrestaShop";
  }
  if (lower.includes("opencart") || lower.includes("index.php?route=product/")) {
    return "OpenCart";
  }
  if (lower.includes("shopware") || lower.includes("sw-price")) {
    return "Shopware";
  }
  if (lower.includes("mage/cookies") || lower.includes("magento")) {
    return "Magento";
  }
  return "Custom";
}

export function detectTrackingPixels(html: string): string[] {
  const lower = html.toLowerCase();
  const pixels: string[] = [];

  if (
    lower.includes("connect.facebook.net") ||
    lower.includes("fbq(") ||
    lower.includes("facebook-pixel")
  ) {
    pixels.push("Meta Pixel");
  }
  if (
    lower.includes("analytics.tiktok.com") ||
    lower.includes("ttq.track") ||
    lower.includes("ttq.load")
  ) {
    pixels.push("TikTok Pixel");
  }
  if (
    lower.includes("googletagmanager.com/gtag") ||
    lower.includes("googleadservices.com") ||
    lower.includes("gtag('config'") ||
    lower.includes('gtag("config"')
  ) {
    pixels.push("Google Ads / gtag");
  }
  if (lower.includes("static.klaviyo.com") || lower.includes("_learnq")) {
    pixels.push("Klaviyo");
  }

  return pixels;
}

export function extractShippingSignals(
  html: string,
  bodyText: string,
  jsonLdAvailability?: string | null
): ShippingSignals {
  const combined = `${bodyText}\n${html}`.slice(0, 60000);

  const codAvailable =
    /\b(ramburs|plata la livrare|plata ramburs|cash on delivery|nachnahme|platba p[řr]i p[řr]evzet[íi])\b/i.test(
      combined
    );

  const parcelLockerAvailable =
    /\b(easybox|sameday locker|fanbox|packstation|paczkomat|inpost|parcel locker|lockere)\b/i.test(
      combined
    );

  const freeShipMatch = bodyText.match(
    /((?:livrare|transport)\s+gratuit[aă][^\n.]{0,40}|free\s+(?:us\s+|eu\s+)?shipping[^\n.]{0,40}|versandkostenfrei[^\n.]{0,40}|livraison\s+gratuite[^\n.]{0,40})/i
  );
  const freeShippingThreshold = freeShipMatch
    ? freeShipMatch[1].replace(/\s+/g, " ").trim().slice(0, 72)
    : null;

  let inStock: boolean | null = null;
  const availSource = `${jsonLdAvailability || ""} ${bodyText.slice(0, 4000)}`;
  if (/instock|in stoc|în stoc|in stock|auf lager|en stock/i.test(availSource)) {
    inStock = true;
  } else if (
    /outofstock|stoc epuizat|indisponibil|out of stock|ausverkauft|rupture de stock/i.test(
      availSource
    )
  ) {
    inStock = false;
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
}): StorefrontFingerprint {
  const cmsPlatform = detectCmsPlatform(params.html);
  const trackingPixels = detectTrackingPixels(params.html);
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
