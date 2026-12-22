# MarketQuarry Agent Instructions

MarketQuarry is a local-first, multi-region Market & Product Intelligence web application and agent pipeline powered by your existing AI coding editor subscription—requiring **zero external LLM API keys** inside the webapp.

## Primary Slash Workflow: `/marketquarry <product or niche>`

When the user types `/marketquarry <query> [--regions=RO,DE,FR,IT,ES,US] [--include-dtc=true] [--type=physical|digital_saas]`:

1. Activate `.agents/skills/marketquarry/SKILL.md`.
2. Initialize a run in `data/market.db` via `npx tsx scripts/init_run.ts --query "<query>" [--regions RO,DE,FR,IT,ES,US] [--include-dtc true]`. Ensure `npm run dev` is running on `http://localhost:3000`.
3. Collect commerce and SERP pages 1–4 independent DTC evidence (`npx tsx scripts/scrape_commerce.ts`) across Romania (`emag.ro`, `compari.ro`, `altex.ro`, `trendyol.ro`), Germany (`amazon.de`, `idealo.de`, `etsy.com/de-en`, `ebay.de`), France (`amazon.fr`, `idealo.fr`, `etsy.com/fr`, `ebay.fr`), Italy (`amazon.it`, `idealo.it`, `etsy.com/it`, `ebay.it`), Spain (`amazon.es`, `idealo.es`, `etsy.com/es`, `ebay.es`), US (`amazon.com`, `etsy.com`, `walmart.com`, `ebay.com`), and localized independent storefronts (`dtc_raw.json`).
4. Collect social & Voice-of-Customer evidence (`npx tsx scripts/scrape_social.ts`) across YouTube, Reddit, and TikTok.
5. Compute deterministic FX/VAT market statistics (`npx tsx scripts/compute_stats.ts`), normalizing to Gross and Net (Ex-VAT) `EUR`, `RON`, and `USD` via cached Frankfurter/ECB rates (`data/fx-cache.json`) and computing `regionalBreakdown`, `channelSpread`, `eanSkuSpreads`, and `crossRegionArbitrage`. Never calculate statistics in prose.
6. Synthesize `data/runs/<runId>/synthesis.json` strictly grounded in the scraped files (`painPoints`, `gtm`, `blueprint`), optionally checking with `.agents/skills/gtm-marketing-analyst/scripts/check_synthesis.ts`.
7. Validate against `MarketRunPayloadSchema` (`src/lib/schema.ts`) and commit to SQLite via `npx tsx scripts/validate_and_commit.ts --runId "<runId>"`.
8. Output the direct URL `http://localhost:3000/runs/<slug>` in chat.

## Modular Skills (`.agents/skills/`)

| Skill | Responsibility |
| --- | --- |
| `marketquarry` | Master multi-region orchestrator (`/marketquarry`) |
| `web-commerce-scraper` | Playwright RO/DE/FR/IT/ES/US marketplace & comparator adapters |
| `independent-web-scraper` | SERP page-1 DTC discovery, GDPR dismissal, 4-tier extractor, CMS & pixel fingerprinter |
| `social-video-intel` | YouTube, Reddit, and TikTok VoC & hook collector |
| `market-stats-engine` | Deterministic stats, ECB FX cache, VAT stripping, cross-region arbitrage |
| `gtm-marketing-analyst` | Grounded pain points, ad hooks, SEO clusters, Build vs. Beat spec |
| `run-validator` | Zod schema validation and transactional SQLite commit |
| `add-region` | Checklist & parity verifier for adding new country/market regions |

## Integrity & Compliance Rules

- **Verified vs. Estimated:** Always distinguish scraped facts (`dataType: "verified"`) from modeled outputs (`dataType: "estimated"`), attaching explicit formulas, confidence levels, and source URLs in `provenance`.
- **No Anti-Bot / CAPTCHA Bypass:** Never solve, click through, or bypass CAPTCHAs or bot challenges. Log blocked sources in `diagnostics` and proceed with accessible sources or search-snippet fallbacks.
- **No Unchecked Edits to Shared Contracts:** `src/lib/schema.ts` is the single source of truth shared between the Next.js UI, SQLite repository (`src/db/repository.ts`), and CLI scripts.

## UI Component Standards (`shadcn/ui`)

All frontend UI in `src/components/` and `src/app/` **MUST** use standardized `shadcn/ui` primitives from `src/components/ui/` (`style: "base-nova"` backed by `@base-ui/react` and configured in `components.json`). **Never** hand-roll custom HTML controls when a `shadcn/ui` primitive exists or can be added.

| UI Pattern | Required `shadcn/ui` Primitive | Avoid |
| --- | --- | --- |
| Buttons & link-buttons | `Button` (`render={<Link ... />} nativeButton={false}` for Next.js links) | Raw `<button>` or styled `<Link>` |
| Segmented filters / tabs | `Tabs`, `TabsList`, `TabsTrigger`, `TabsIndicator` (animated) | Custom `role="group"` + `<button>` |
| Data tables | `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell` | Raw `<table>`, `<thead>`, `<tr>`, `<td>` |
| Panels & empty states | `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent` | Ad-hoc `rounded-lg border bg-white` divs |
| Confirmations / dialogs | `AlertDialog` / `Dialog` / `Sheet` | Custom `fixed inset-0` overlay divs |
| Inputs, selects, sliders | `Input`, `Select`, `Slider`, `Label` | Raw `<input>`, `<select>` |
| Tags, status, tooltips | `Badge`, `Tooltip`, `Separator` | Custom pill `<span>` tags |

- **Missing primitives:** Install via `npx shadcn@latest add <component>` rather than building a one-off custom component.
- **Styling tokens:** Prefer semantic theme tokens (`bg-card`, `bg-muted`, `text-foreground`, `text-muted-foreground`, `border-border`) defined in `src/app/globals.css` over hardcoded `zinc-*` utilities.
- **Animated tabs:** Include `<TabsIndicator />` inside `<TabsList>` for smooth sliding selection transitions.

## UI Component Standards (`shadcn/ui`)

All frontend UI in `src/components/` and `src/app/` **MUST** use standardized `shadcn/ui` primitives from `src/components/ui/` (`style: "base-nova"` backed by `@base-ui/react` and configured in `components.json`). **Never** hand-roll custom HTML controls when a `shadcn/ui` primitive exists or can be added.

| UI Pattern | Required `shadcn/ui` Primitive | Avoid |
| --- | --- | --- |
| Buttons & link-buttons | `Button` (`render={<Link ... />} nativeButton={false}` for Next.js links) | Raw `<button>` or styled `<Link>` |
| Segmented filters / tabs | `Tabs`, `TabsList`, `TabsTrigger`, `TabsIndicator` (animated) | Custom `role="group"` + `<button>` |
| Data tables | `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell` | Raw `<table>`, `<thead>`, `<tr>`, `<td>` |
| Panels & empty states | `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent` | Ad-hoc `rounded-lg border bg-white` divs |
| Confirmations / dialogs | `AlertDialog` / `Dialog` / `Sheet` | Custom `fixed inset-0` overlay divs |
| Inputs, selects, sliders | `Input`, `Select`, `Slider`, `Label` | Raw `<input>`, `<select>` |
| Tags, status, tooltips | `Badge`, `Tooltip`, `Separator` | Custom pill `<span>` tags |

- **Missing primitives:** Install via `npx shadcn@latest add <component>` rather than building a one-off custom component.
- **Styling tokens:** Prefer semantic theme tokens (`bg-card`, `bg-muted`, `text-foreground`, `text-muted-foreground`, `border-border`) defined in `src/app/globals.css` over hardcoded `zinc-*` utilities.
- **Animated tabs:** Include `<TabsIndicator />` inside `<TabsList>` for smooth sliding selection transitions.

## UI Component Standards (`shadcn/ui`)

All frontend UI in `src/components/` and `src/app/` **MUST** use standardized `shadcn/ui` primitives from `src/components/ui/` (`style: "base-nova"` backed by `@base-ui/react` and configured in `components.json`). **Never** hand-roll custom HTML controls when a `shadcn/ui` primitive exists or can be added.

| UI Pattern | Required `shadcn/ui` Primitive | Avoid |
| --- | --- | --- |
| Buttons & link-buttons | `Button` (`render={<Link ... />} nativeButton={false}` for Next.js links) | Raw `<button>` or styled `<Link>` |
| Segmented filters / tabs | `Tabs`, `TabsList`, `TabsTrigger`, `TabsIndicator` (animated) | Custom `role="group"` + `<button>` |
| Data tables | `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell` | Raw `<table>`, `<thead>`, `<tr>`, `<td>` |
| Panels & empty states | `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent` | Ad-hoc `rounded-lg border bg-white` divs |
| Confirmations / dialogs | `AlertDialog` / `Dialog` / `Sheet` | Custom `fixed inset-0` overlay divs |
| Inputs, selects, sliders | `Input`, `Select`, `Slider`, `Label` | Raw `<input>`, `<select>` |
| Tags, status, tooltips | `Badge`, `Tooltip`, `Separator` | Custom pill `<span>` tags |

- **Missing primitives:** Install via `npx shadcn@latest add <component>` rather than building a one-off custom component.
- **Styling tokens:** Prefer semantic theme tokens (`bg-card`, `bg-muted`, `text-foreground`, `text-muted-foreground`, `border-border`) defined in `src/app/globals.css` over hardcoded `zinc-*` utilities.
- **Animated tabs:** Include `<TabsIndicator />` inside `<TabsList>` for smooth sliding selection transitions.
