# Contributing to MarketQuarry

Thank you for your interest in contributing to **MarketQuarry**! Contributions of all kinds—regional marketplace adapters, analytics improvements, UI polish, and bug fixes—are welcome.

## Development Setup

```bash
npm install
npm run db:seed
npm run setup:agents
npm run dev
```

## Core Principles

1. **Shared Zod Contract:** `src/lib/schema.ts` is the single source of truth shared between the Next.js UI, SQLite repository (`src/db/repository.ts`), and CLI scripts. Keep schema changes backward-compatible or update all consumers together.
2. **Verified vs. Estimated Integrity:** Never blur scraped facts (`dataType: "verified"`) with modeled outputs (`dataType: "estimated"`). Modeled outputs must include formulas, confidence levels, and provenance.
3. **Deterministic Math:** All statistics, FX conversions, and VAT stripping belong in `scripts/compute_stats.ts`—never in UI prose or ad-hoc prompts.
4. **No Anti-Bot / CAPTCHA Bypass:** Never add code that solves, clicks through, or bypasses CAPTCHAs or bot challenges. Log blocked sources in `diagnostics` and fall back gracefully.

## Before Opening a Pull Request

Run type-checking and linting to verify everything passes cleanly:

```bash
npm run typecheck
npm run lint
```

If your PR modifies UI components or database queries, also verify the production build:

```bash
npm run build
```

## Adding a New Regional Marketplace Adapter

1. Add or update the adapter in `scripts/scrape_commerce.ts` (preserving `nativePrice`, `nativeCurrency`, and source URL).
2. Ensure regional VAT rates are mapped in `scripts/compute_stats.ts` if introducing a new country/currency.
3. Document the new source in `README.md` and `.agents/skills/web-commerce-scraper/SKILL.md`.
4. Test locally against a sample run and verify with `scripts/validate_and_commit.ts`.
