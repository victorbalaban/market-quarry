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
      { code: "DE", label: "Germany (DE)", vatNote: "19% VAT · n=4", netEur: 107.06, grossEur: 127.4 },
      { code: "FR", label: "France (FR)", vatNote: "20% VAT · n=1", netEur: 66.63, grossEur: 79.95 },
      { code: "US", label: "United States (US)", vatNote: "0% VAT · n=7", netEur: 101.65, grossEur: 101.65 },
    ],
  };

  var VIEW_DATA = {
    overview: {
      src: "assets/dashboard-overview.png",
      alt: "MarketQuarry Overview dashboard showing Verified KPI strip, regional Net Ex-VAT median bar chart, and cross-region arbitrage panel",
      url: "http://localhost:3000/runs/portable-espresso-maker-travel-camping",
      title: "Overview & Cross-Region Arbitrage",
      desc: "Verified KPI strip (17 listings, 24,253 reviews, 4.47 weighted rating), per-country Net Ex-VAT median comparison (RO, DE, FR, US), GTIN/EAN spread detection (+18.5% RO over US), and clickable Provenance Sheet drawers.",
      badge: "Assay Ledger · Overview",
      badgeClass: "badge-neutral",
    },
    products: {
      src: "assets/products-table.png",
      alt: "MarketQuarry Products and Competitors TanStack table showing native prices, VAT modes, CMS platforms, and tracking pixels",
      url: "http://localhost:3000/runs/portable-espresso-maker-travel-camping#products",
      title: "Products, Independent DTC & CMS/Pixel Fingerprinting",
      desc: "Filterable TanStack Table combining marketplace listings with SERP page-1 Shopify/WooCommerce DTC stores, native currencies, shipping signals (COD/easybox), and ad pixels.",
      badge: "Assay Ledger · Catalog",
      badgeClass: "badge-neutral",
    },
    voc: {
      src: "assets/voc-social.png",
      alt: "MarketQuarry Voice of Customer and Social view showing ranked buyer pain points, unmet feature requests, and YouTube/Reddit/TikTok evidence",
      url: "http://localhost:3000/runs/portable-espresso-maker-travel-camping#voc",
      title: "Voice of Customer & Social Evidence",
      desc: "Ranked buyer complaints, unmet feature requests, and filterable YouTube, Reddit (incl. country-specific subs), and TikTok evidence cards grounded in verbatim quotes.",
      badge: "Assay Ledger · VoC",
      badgeClass: "badge-cobalt",
    },
    marketing: {
      src: "assets/marketing-sales.png",
      alt: "MarketQuarry Marketing and Sales view showing ad hook swipe file, 2x2 competitive positioning matrix, and SEO keyword clusters",
      url: "http://localhost:3000/runs/portable-espresso-maker-travel-camping#marketing",
      title: "Marketing, Ad Hooks & SEO Keyword Clusters",
      desc: "Ad hook swipe file, 2×2 competitive positioning matrix, pricing tier gap analysis, and localized SEO keyword clusters ready for campaign execution.",
      badge: "Assay Ledger · GTM",
      badgeClass: "badge-cobalt",
    },
    blueprint: {
      src: "assets/blueprint-sandbox.png",
      alt: "MarketQuarry Build Blueprint and Margin Sandbox showing recommended features and interactive unit economics calculator",
      url: "http://localhost:3000/runs/portable-espresso-maker-travel-camping#blueprint",
      title: "Build vs. Beat Blueprint & Margin Sandbox",
      desc: "Actionable P0/P1 product spec grounded in VoC pain points alongside a live Unit Economics sandbox ($139 target price, $38.50 COGS, $14.20 fulfillment, $32.00 CAC).",
      badge: "Assay Ledger · Sandbox",
      badgeClass: "badge-neutral",
    },
  };

  var activeCurrency = "EUR";
  var activeVatMode = "net";
  var activeViewKey = "overview";

  function announce(message) {
    var announcer = document.getElementById("live-announcer");
    if (!announcer) return;
    announcer.textContent = "";
    window.setTimeout(function () {
      announcer.textContent = message;
    }, 20);
  }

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
          ? "Middle 50% (P25–P75) " + low + " – " + high
          : "Includes regional VAT (RO 21%, DE 19%, FR 20%, US 0%)";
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
      var usEur = 101.65;
      var diffEur = roEur - usEur;
      var pct = ((diffEur / usEur) * 100).toFixed(1);
      spreadEl.textContent =
        "RO trades +" + pct + "% above US (" + formatMoney(diffEur, activeCurrency) + " spread)";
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
        announce("Display currency switched to " + activeCurrency);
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
        announce("Tax mode switched to " + (activeVatMode === "net" ? "Net Ex-VAT" : "Gross"));
      });
    });
  }

  function initViewSwitcher() {
    var tabs = Array.prototype.slice.call(document.querySelectorAll("[data-view-tab]"));
    var imgs = document.querySelectorAll("[data-view-img]");
    var tabpanel = document.getElementById("preview-tabpanel");
    var urlEl = document.getElementById("preview-url");
    var titleEl = document.getElementById("preview-caption-title");
    var descEl = document.getElementById("preview-caption-text");
    var badgeEl = document.getElementById("preview-badge");

    function activateTab(tab, moveFocus) {
      var key = tab.getAttribute("data-view-tab") || "overview";
      var view = VIEW_DATA[key];
      if (!view) return;
      activeViewKey = key;

      tabs.forEach(function (t) {
        var isSelected = t === tab;
        t.setAttribute("aria-selected", isSelected ? "true" : "false");
        t.setAttribute("tabindex", isSelected ? "0" : "-1");
      });

      if (tabpanel && tab.id) {
        tabpanel.setAttribute("aria-labelledby", tab.id);
      }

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
      if (moveFocus) {
        tab.focus();
      }
    }

    tabs.forEach(function (tab, idx) {
      tab.addEventListener("click", function () {
        activateTab(tab, false);
      });

      tab.addEventListener("keydown", function (event) {
        var nextIdx = null;
        if (event.key === "ArrowRight") {
          nextIdx = (idx + 1) % tabs.length;
        } else if (event.key === "ArrowLeft") {
          nextIdx = (idx - 1 + tabs.length) % tabs.length;
        } else if (event.key === "Home") {
          nextIdx = 0;
        } else if (event.key === "End") {
          nextIdx = tabs.length - 1;
        }
        if (nextIdx !== null) {
          event.preventDefault();
          activateTab(tabs[nextIdx], true);
        }
      });
    });
  }

  function fallbackCopy(text) {
    return new Promise(function (resolve, reject) {
      var textarea = document.createElement("textarea");
      textarea.value = text;
      textarea.setAttribute("readonly", "");
      textarea.style.position = "fixed";
      textarea.style.opacity = "0";
      document.body.appendChild(textarea);
      textarea.select();
      try {
        var ok = document.execCommand("copy");
        document.body.removeChild(textarea);
        if (ok) resolve();
        else reject(new Error("execCommand copy returned false"));
      } catch (err) {
        document.body.removeChild(textarea);
        reject(err);
      }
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
        if (!text) return;

        var labelEl = btn.querySelector("[data-copy-label]");
        var original = labelEl ? labelEl.textContent : "Copy";

        var writePromise =
          navigator.clipboard && typeof navigator.clipboard.writeText === "function"
            ? navigator.clipboard.writeText(text)
            : fallbackCopy(text);

        writePromise
          .then(function () {
            btn.setAttribute("data-copied", "true");
            if (labelEl) labelEl.textContent = "Copied";
            announce("Copied to clipboard");
            window.setTimeout(function () {
              btn.removeAttribute("data-copied");
              if (labelEl) labelEl.textContent = original;
            }, 1800);
          })
          .catch(function () {
            btn.setAttribute("data-copied", "error");
            if (labelEl) labelEl.textContent = "Failed";
            announce("Copy failed. Select and copy the command manually.");
            window.setTimeout(function () {
              btn.removeAttribute("data-copied");
              if (labelEl) labelEl.textContent = original;
            }, 2200);
          });
      });
    });
  }

  function initMobileMenu() {
    var menuBtn = document.getElementById("mobile-menu-btn");
    var drawer = document.getElementById("mobile-nav-drawer");
    if (!menuBtn || !drawer) return;

    function setOpen(open) {
      menuBtn.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) {
        drawer.removeAttribute("hidden");
      } else {
        drawer.setAttribute("hidden", "");
      }
    }

    menuBtn.addEventListener("click", function () {
      var isOpen = menuBtn.getAttribute("aria-expanded") === "true";
      setOpen(!isOpen);
    });

    drawer.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () {
        setOpen(false);
      });
    });

    document.addEventListener("keydown", function (event) {
      if (event.key === "Escape" && menuBtn.getAttribute("aria-expanded") === "true") {
        setOpen(false);
        menuBtn.focus();
      }
    });
  }

  function initScrollSpy() {
    if (typeof IntersectionObserver === "undefined") return;
    var navLinks = Array.prototype.slice.call(
      document.querySelectorAll('.nav-links a[href^="#"], .mobile-nav-drawer a[href^="#"]')
    );
    var sectionIds = ["pipeline", "dashboard", "regions", "integrity", "quickstart", "faq"];
    var sections = sectionIds
      .map(function (id) {
        return document.getElementById(id);
      })
      .filter(Boolean);
    if (!sections.length) return;

    function setActive(id) {
      navLinks.forEach(function (link) {
        if (link.getAttribute("href") === "#" + id) {
          link.setAttribute("aria-current", "location");
        } else {
          link.removeAttribute("aria-current");
        }
      });
    }

    var observer = new IntersectionObserver(
      function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            setActive(entry.target.id);
          }
        });
      },
      { rootMargin: "-25% 0px -65% 0px", threshold: 0 }
    );

    sections.forEach(function (sec) {
      observer.observe(sec);
    });
  }

  function initLightbox() {
    var dialog = document.getElementById("screenshot-lightbox");
    var zoomBtn = document.getElementById("preview-zoom-btn");
    var imgTrigger = document.getElementById("preview-img-trigger");
    var closeBtn = document.getElementById("lightbox-close");
    var lightboxImg = document.getElementById("lightbox-img");
    var lightboxTitle = document.getElementById("lightbox-title");
    if (!dialog || !lightboxImg) return;

    function openLightbox() {
      var view = VIEW_DATA[activeViewKey] || VIEW_DATA.overview;
      lightboxImg.src = view.src;
      lightboxImg.alt = view.alt;
      if (lightboxTitle) lightboxTitle.textContent = view.title;
      if (typeof dialog.showModal === "function") {
        dialog.showModal();
      } else {
        dialog.setAttribute("open", "");
      }
    }

    function closeLightbox() {
      if (typeof dialog.close === "function" && dialog.open) {
        dialog.close();
      } else {
        dialog.removeAttribute("open");
      }
    }

    if (zoomBtn) zoomBtn.addEventListener("click", openLightbox);
    if (imgTrigger) imgTrigger.addEventListener("click", openLightbox);
    if (closeBtn) closeBtn.addEventListener("click", closeLightbox);
    dialog.addEventListener("click", function (event) {
      if (event.target === dialog) closeLightbox();
    });
  }

  renderSampleMetrics();
  initControls();
  initViewSwitcher();
  initCopyButtons();
  initMobileMenu();
  initScrollSpy();
  initLightbox();
})();
