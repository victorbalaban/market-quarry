(function () {
  "use strict";

  // Seeded demo figures verified from src/db/seed-data.ts (portable-espresso-maker-travel-camping)
  var FX_FROM_EUR = {
    EUR: { symbol: "€", rate: 1, decimals: 2 },
    RON: { symbol: "RON ", rate: 4.975, decimals: 0 },
    USD: { symbol: "$", rate: 1.082, decimals: 2 },
  };

  var DEMO_DATA = {
    overallNetEur: 109.06,
    overallGrossEur: 114.9,
    iqrNetLowEur: 73.95,
    iqrNetHighEur: 124.42,
    regions: [
      { code: "RO", label: "Romania (RO)", vatNote: "21% VAT · n=5", netEur: 120.44, grossEur: 145.73 },
      { code: "EU", label: "Europe (EU)", vatNote: "19–23% VAT · n=5", netEur: 96.55, grossEur: 114.9 },
      { code: "US", label: "United States (US)", vatNote: "0% VAT · n=7", netEur: 101.65, grossEur: 101.65 },
    ],
  };

  var VIEW_DATA = {
    overview: {
      src: "assets/dashboard-overview.png",
      alt: "MarketQuarry Overview dashboard showing Verified KPI strip, regional Net Ex-VAT median bar chart, and cross-region arbitrage panel",
      url: "http://localhost:3000/runs/portable-espresso-maker-travel-camping",
      title: "Overview & Cross-Region Arbitrage",
      desc: "Verified KPI strip (17 listings, 24,253 reviews, 4.47 weighted rating), regional Net Ex-VAT median comparison, and GTIN/EAN cross-region spread detection (+24.7% RO over EU).",
      badge: "VERIFIED + ESTIMATED",
      badgeClass: "badge-verified",
    },
    products: {
      src: "assets/products-table.png",
      alt: "MarketQuarry Products and Competitors TanStack table showing native prices, VAT modes, CMS platforms, and tracking pixels",
      url: "http://localhost:3000/runs/portable-espresso-maker-travel-camping#products",
      title: "Products, Independent DTC & CMS/Pixel Fingerprinting",
      desc: "Filterable TanStack Table combining marketplace listings with SERP page-1 Shopify/WooCommerce DTC stores, native currencies, shipping signals (COD/easybox), and ad pixels.",
      badge: "VERIFIED EVIDENCE",
      badgeClass: "badge-verified",
    },
    blueprint: {
      src: "assets/blueprint-sandbox.png",
      alt: "MarketQuarry Build Blueprint and Margin Sandbox showing recommended features and interactive unit economics calculator",
      url: "http://localhost:3000/runs/portable-espresso-maker-travel-camping#blueprint",
      title: "Build vs. Beat Blueprint & Margin Sandbox",
      desc: "Actionable P0/P1 product spec grounded in VoC pain points alongside a live Unit Economics sandbox ($139 target price, $38.50 COGS, $14.20 fulfillment, $32.00 CAC).",
      badge: "GROUNDED MODEL",
      badgeClass: "badge-estimated",
    },
  };

  var activeCurrency = "EUR";
  var activeVatMode = "net";

  function formatMoney(eurValue, currency) {
    var cfg = FX_FROM_EUR[currency] || FX_FROM_EUR.EUR;
    var converted = eurValue * cfg.rate;
    var formatted = converted.toLocaleString("en-US", {
      minimumFractionDigits: cfg.decimals,
      maximumFractionDigits: cfg.decimals,
    });
    return cfg.symbol + formatted;
  }

  function renderSampleMetrics() {
    var medianEl = document.getElementById("sample-median-value");
    var medianSubEl = document.getElementById("sample-median-sub");
    var medianModeBadge = document.getElementById("sample-vat-label");
    var spreadEl = document.getElementById("sample-arbitrage-spread");

    if (medianEl) {
      var overallEur = activeVatMode === "net" ? DEMO_DATA.overallNetEur : DEMO_DATA.overallGrossEur;
      medianEl.textContent = formatMoney(overallEur, activeCurrency);
    }

    if (medianSubEl) {
      var low = formatMoney(DEMO_DATA.iqrNetLowEur, activeCurrency);
      var high = formatMoney(DEMO_DATA.iqrNetHighEur, activeCurrency);
      medianSubEl.textContent =
        activeVatMode === "net"
          ? "IQR (P25–P75) " + low + " – " + high
          : "Includes regional VAT (RO 21%, DE 19%, NL 21%)";
    }

    if (medianModeBadge) {
      medianModeBadge.textContent = activeVatMode === "net" ? "Net Ex-VAT" : "Gross Median";
    }

    var valuesEur = DEMO_DATA.regions.map(function (r) {
      return activeVatMode === "net" ? r.netEur : r.grossEur;
    });
    var maxEur = Math.max.apply(null, valuesEur);

    DEMO_DATA.regions.forEach(function (region) {
      var valEur = activeVatMode === "net" ? region.netEur : region.grossEur;
      var barEl = document.getElementById("bar-" + region.code);
      var priceEl = document.getElementById("price-" + region.code);
      if (barEl) {
        var widthPct = Math.round((valEur / maxEur) * 100);
        barEl.style.width = widthPct + "%";
      }
      if (priceEl) {
        priceEl.textContent = formatMoney(valEur, activeCurrency);
      }
    });

    if (spreadEl) {
      var roEur = activeVatMode === "net" ? 120.44 : 145.73;
      var euEur = activeVatMode === "net" ? 96.55 : 114.9;
      var diffEur = roEur - euEur;
      var pct = ((diffEur / euEur) * 100).toFixed(1);
      spreadEl.textContent =
        "RO trades +" + pct + "% above EU (" + formatMoney(diffEur, activeCurrency) + " spread)";
    }
  }

  function initControls() {
    var currencyButtons = document.querySelectorAll("[data-currency]");
    currencyButtons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        activeCurrency = btn.getAttribute("data-currency") || "EUR";
        currencyButtons.forEach(function (b) {
          b.setAttribute("aria-pressed", b === btn ? "true" : "false");
        });
        renderSampleMetrics();
      });
    });

    var vatButtons = document.querySelectorAll("[data-vat-mode]");
    vatButtons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        activeVatMode = btn.getAttribute("data-vat-mode") || "net";
        vatButtons.forEach(function (b) {
          b.setAttribute("aria-pressed", b === btn ? "true" : "false");
        });
        renderSampleMetrics();
      });
    });
  }

  function initViewSwitcher() {
    var tabs = document.querySelectorAll("[data-view-tab]");
    var imgs = document.querySelectorAll("[data-view-img]");
    var urlEl = document.getElementById("preview-url");
    var titleEl = document.getElementById("preview-caption-title");
    var descEl = document.getElementById("preview-caption-text");
    var badgeEl = document.getElementById("preview-badge");

    tabs.forEach(function (tab) {
      tab.addEventListener("click", function () {
        var key = tab.getAttribute("data-view-tab") || "overview";
        var view = VIEW_DATA[key];
        if (!view) return;

        tabs.forEach(function (t) {
          t.setAttribute("aria-selected", t === tab ? "true" : "false");
        });

        imgs.forEach(function (img) {
          if (img.getAttribute("data-view-img") === key) {
            img.removeAttribute("hidden");
          } else {
            img.setAttribute("hidden", "");
          }
        });
        if (urlEl) urlEl.textContent = view.url;
        if (titleEl) titleEl.textContent = view.title;
        if (descEl) descEl.textContent = view.desc;
        if (badgeEl) {
          badgeEl.textContent = view.badge;
          badgeEl.className = "badge " + view.badgeClass;
        }
      });
    });
  }

  function initCopyButtons() {
    var buttons = document.querySelectorAll("[data-copy-target]");
    buttons.forEach(function (btn) {
      btn.addEventListener("click", function () {
        var targetId = btn.getAttribute("data-copy-target");
        var target = targetId ? document.getElementById(targetId) : null;
        if (!target) return;

        var text = (target.textContent || "").trim();
        if (!text || !navigator.clipboard) return;

        navigator.clipboard.writeText(text).then(function () {
          var labelEl = btn.querySelector("[data-copy-label]");
          var original = labelEl ? labelEl.textContent : "Copy";
          btn.setAttribute("data-copied", "true");
          if (labelEl) labelEl.textContent = "Copied";
          window.setTimeout(function () {
            btn.removeAttribute("data-copied");
            if (labelEl) labelEl.textContent = original;
          }, 1800);
        });
      });
    });
  }

  renderSampleMetrics();
  initControls();
  initViewSwitcher();
  initCopyButtons();
})();
