import type { Page } from "playwright";

const CONSENT_SELECTORS = [
  "#onetrust-accept-btn-handler",
  "#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll",
  "#CybotCookiebotDialogBodyButtonAccept",
  "#didomi-notice-agree-button",
  ".cky-btn-accept",
  ".qc-cmp2-summary-buttons button[mode='primary']",
  ".cmplz-accept",
  "[data-testid='uc-accept-all-button']",
  "[data-cookiefirst-action='accept']",
  "button[id*='accept-all' i]",
  "button[class*='accept-all' i]",
];

const CONSENT_TEXT_PATTERNS = [
  /accept[ăa]\s*toate/i,
  /accept[ăa]\s*tot/i,
  /sunt\s*de\s*acord/i,
  /accept\s*all/i,
  /allow\s*all/i,
  /alle\s*akzeptieren/i,
  /alles\s*akzeptieren/i,
  /tout\s*accepter/i,
  /accepter\s*et\s*fermer/i,
  /accetta\s*tutto/i,
  /accetta\s*tutti/i,
  /aceptar\s*todo/i,
  /aceptar\s*todas/i,
  /akceptuj\s*wszystko/i,
  /alles\s*accepteren/i,
  /^accept$/i,
  /^agree$/i,
  /^accetto$/i,
  /^aceptar$/i,
];

/**
 * Best-effort dismissal of common EU/RO GDPR and cookie consent overlays before DOM extraction.
 */
export async function dismissGdprConsent(page: Page): Promise<boolean> {
  for (const selector of CONSENT_SELECTORS) {
    try {
      const loc = page.locator(selector).first();
      if ((await loc.count()) > 0 && (await loc.isVisible({ timeout: 250 }))) {
        await loc.click({ timeout: 500 });
        await page.waitForTimeout(200);
        return true;
      }
    } catch {
      // Ignore individual selector errors
    }
  }

  try {
    const clicked = await page.evaluate((patterns) => {
      const regexes = patterns.map((p) => new RegExp(p.source, p.flags));
      const buttons = Array.from(
        document.querySelectorAll("button, a[role='button'], input[type='button']")
      );
      for (const btn of buttons) {
        const text = (btn.textContent || "").replace(/\s+/g, " ").trim();
        if (!text || text.length > 48) continue;
        if (regexes.some((rx) => rx.test(text))) {
          (btn as HTMLElement).click();
          return true;
        }
      }
      return false;
    }, CONSENT_TEXT_PATTERNS.map((r) => ({ source: r.source, flags: r.flags })));

    if (clicked) {
      await page.waitForTimeout(250);
      return true;
    }
  } catch {
    // Ignore evaluation errors on navigating pages
  }

  return false;
}
