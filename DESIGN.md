---
name: MarketQuarry
description: Local-first, zero-API-key market intelligence workbench built for auditability and tabular clarity.
colors:
  obsidian-ink: "#18181b"
  deep-ink: "#09090b"
  alabaster-paper: "#fafafa"
  pure-surface: "#ffffff"
  cool-stone: "#f4f4f5"
  graphite-muted: "#52525b"
  hairline-border: "#e4e4e7"
  signal-cobalt: "#2563eb"
  cobalt-ink: "#1d4ed8"
  cobalt-wash: "#eff6ff"
  cobalt-selection: "#dbeafe"
  verified-emerald-bg: "#ecfdf5"
  verified-emerald-ink: "#065f46"
  verified-emerald-border: "#a7f3d0"
  estimated-amber-bg: "#fffbeb"
  estimated-amber-ink: "#92400e"
  estimated-amber-border: "#fcd34d"
  critical-crimson: "#dc2626"
typography:
  display:
    fontFamily: "-apple-system, BlinkMacSystemFont, Inter, Segoe UI, Roboto, sans-serif"
    fontSize: "1.5rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "-0.025em"
  headline:
    fontFamily: "-apple-system, BlinkMacSystemFont, Inter, Segoe UI, Roboto, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 600
    lineHeight: 1.35
    letterSpacing: "-0.015em"
  title:
    fontFamily: "-apple-system, BlinkMacSystemFont, Inter, Segoe UI, Roboto, sans-serif"
    fontSize: "1rem"
    fontWeight: 500
    lineHeight: 1.375
    letterSpacing: "0em"
  body:
    fontFamily: "-apple-system, BlinkMacSystemFont, Inter, Segoe UI, Roboto, sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.5
    letterSpacing: "0em"
  label:
    fontFamily: "-apple-system, BlinkMacSystemFont, Inter, Segoe UI, Roboto, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 500
    lineHeight: 1.2
    letterSpacing: "0.05em"
  mono:
    fontFamily: "ui-monospace, SFMono-Regular, SF Mono, Menlo, Monaco, Consolas, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.4
    letterSpacing: "0em"
rounded:
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "10px"
  xl: "12px"
  pill: "9999px"
spacing:
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "24px"
components:
  button-primary:
    backgroundColor: "{colors.obsidian-ink}"
    textColor: "{colors.alabaster-paper}"
    rounded: "{rounded.md}"
    padding: "0 10px"
    height: "32px"
  button-outline:
    backgroundColor: "{colors.alabaster-paper}"
    textColor: "{colors.deep-ink}"
    rounded: "{rounded.md}"
    padding: "0 10px"
    height: "32px"
  input-default:
    backgroundColor: "transparent"
    textColor: "{colors.deep-ink}"
    rounded: "{rounded.md}"
    padding: "4px 10px"
    height: "32px"
  card-default:
    backgroundColor: "{colors.pure-surface}"
    textColor: "{colors.deep-ink}"
    rounded: "{rounded.xl}"
    padding: "16px"
  badge-verified:
    backgroundColor: "{colors.verified-emerald-bg}"
    textColor: "{colors.verified-emerald-ink}"
    rounded: "{rounded.xs}"
    padding: "2px 8px"
  badge-estimated:
    backgroundColor: "{colors.estimated-amber-bg}"
    textColor: "{colors.estimated-amber-ink}"
    rounded: "{rounded.xs}"
    padding: "2px 8px"
---

# Design System: MarketQuarry

## Overview

**Creative North Star: "The Assay Ledger"**

MarketQuarry is a crisp, editorial, and understated analytical workbench designed for solo e-commerce sellers, indie SaaS builders, and marketing analysts. Every surface behaves like a precision assay ledger: calm alabaster paper, razor-thin hairline frames, and tabular numerals keep attention on verified pricing spreads, regional VAT math, and Voice-of-Customer evidence rather than decorative interface chrome.

The visual philosophy relies on subtle tonal layering, whisper-quiet micro-transitions, and tactile controls built on `shadcn/ui` (`base-nova` over `@base-ui/react`). It explicitly rejects heavy drop shadows, saturated pastel cards, and oversized SaaS marketing chrome so high-density tables, scatter plots, and unit-economics sandboxes remain effortless to scan.

**Key Characteristics:**
- **Swiss-precision tabular clarity:** `tabular-nums` alignment and OpenType `cv02`/`cv03`/`cv04`/`cv11` glyph refinements across every price, rating, and HHI metric.
- **Audit-first integrity cues:** Visual separation between **Verified** scraped evidence (solid emerald) and **Estimated** models (dashed amber) at every KPI and chart.
- **Restrained tonal hierarchy:** Pure white cards (`#ffffff`) lifted over alabaster paper (`#fafafa`) by subtle 1px hairline rings rather than heavy elevation.
- **Whisper-quiet motion:** Smooth 200ms ease-out tab indicator slides and subtle 1px active button press feedback.

## Colors

A disciplined neutral grayscale anchored by Obsidian Ink and Signal Cobalt, reserving chromatic saturation strictly for interactive focus, data series, and provenance states.

### Primary
- **Obsidian Ink** (`#18181b`): Primary action buttons, active toggles, and high-contrast ink anchors.
- **Signal Cobalt** (`#2563eb`): Focus rings, active chart series (`--chart-1`), brand wordmark accent (`Quarry`), and database status icon.

### Secondary
- **Cobalt Ink** (`#1d4ed8`): Interactive accent text paired with **Cobalt Wash** (`#eff6ff`) for selected states and subtle highlights.
- **Cobalt Selection** (`#dbeafe`): Text selection highlight background paired with Deep Ink foreground.

### Tertiary (Data Integrity & Destructive States)
- **Verified Emerald** (`#065f46` ink on `#ecfdf5` tint, `#a7f3d0` solid border): Exclusively denotes `verified` scraped facts and deterministic statistics.
- **Estimated Amber** (`#92400e` ink on `#fffbeb` tint, `#fcd34d` dashed border): Exclusively denotes `estimated` models, HHI/saturation heuristics, and revenue bands.
- **Critical Crimson** (`#dc2626`): Destructive actions, failed run badges, and validation errors.

### Neutral
- **Alabaster Paper** (`#fafafa`): Global application canvas (`--background`) and primary button foreground.
- **Pure Surface** (`#ffffff`): Elevated cards, popovers, sticky header (`95%` opacity with backdrop blur), and active tab pills.
- **Cool Stone** (`#f4f4f5`): Secondary button surfaces, muted table headers, and segmented tab tracks.
- **Hairline Border** (`#e4e4e7`): Structural dividers, input strokes, and table row separators.
- **Graphite Muted** (`#52525b`): Secondary labels, table metadata, and muted chart series (`--chart-2`).
- **Deep Ink** (`#09090b`): Primary headings, body copy, and tabular values.

### Named Rules
**The Provenance Chromatic Rule.** Emerald and dashed amber are reserved exclusively for `DataIntegrityBadge` (`Verified` vs. `Estimated`). Never use emerald or amber for decorative tags or generic status pills.
**The Cobalt Focus Rule.** Signal Cobalt (`#2563eb`) marks keyboard focus rings, primary chart highlights, and the brand mark; avoid competing saturated accents across the same viewport.

## Typography

**Display & Body Font:** System Sans Stack (`-apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif`)
**Label/Mono Font:** System Monospace (`ui-monospace, SFMono-Regular, "SF Mono", Menlo, Monaco, Consolas, monospace`)

**Character:** Clinical, neutral, and highly legible at dense data scales, enhanced with `font-feature-settings: "cv02", "cv03", "cv04", "cv11"` for disambiguated digits and single-story `a`.

### Hierarchy
- **Display** (600 weight, 24px / `1.5rem`, 1.25 line-height, `-0.025em` tracking): Page titles for research runs and index headers.
- **Headline** (600 weight, 18px / `1.125rem`, 1.35 line-height): Major dashboard section headings.
- **Title** (500 weight, 16px / `1rem`, 1.375 line-height): Card titles (`CardTitle`) and drawer headers.
- **Body** (400 weight, 14px / `0.875rem`, 1.5 line-height): Prose synthesis, VoC quotes, and table cells.
- **Label** (500 weight, 11px / `0.6875rem`, `+0.05em` tracking, uppercase): Integrity badges, KPI eyebrows, and table column headers.
- **Mono** (400 weight, 12px / `0.75rem`, 1.4 line-height): Database paths (`data/market.db`), CLI commands, EANs, and currency codes.

### Named Rules
**The Tabular Numerals Rule.** Every numeric column, KPI figure, price, rating, and percentage must apply `.tabular-nums` (`font-variant-numeric: tabular-nums`) so digits align vertically across rows and currency toggles.

## Layout

MarketQuarry uses a centered, single-column application container capped at `1380px` (`max-w-[1380px]`) with `16px` horizontal padding on mobile and `24px` (`sm:px-6`) on larger viewports. The sticky top header sits at a compact `48px` (`h-12`) height, preserving maximum vertical real estate for charts and data tables.

Inside report views, content organizes into `24px` (`py-6`) vertical bands: a compact KPI summary strip, 2-column analytical chart grids on desktop collapsing cleanly to 1 column on narrow viewports, and full-width filterable TanStack tables. Internal card spacing follows a `16px` (`--card-spacing`) rhythm, tightening to `12px` for compact `size="sm"` summary cards.

## Elevation & Depth

Surfaces rely on **subtle tonal layering** rather than cast shadows. At rest, cards sit flush on Alabaster Paper (`#fafafa`) as Pure Surface (`#ffffff`) planes bounded by a crisp 1px hairline ring (`ring-1 ring-foreground/10`). The sticky navigation bar uses translucent white (`bg-card/95`) with `backdrop-blur-sm` and a 1px bottom border to separate scrolling ledger rows cleanly.

### Shadow Vocabulary
- **Active Tab Pill** (`0 1px 2px 0 rgb(0 0 0 / 0.05)`): Subtle lift on the sliding `TabsIndicator` inside `TabsList` to distinguish the active view from its Cool Stone track.
- **Focus Halo** (`0 0 0 3px rgb(37 99 235 / 0.5)`): Crisp Signal Cobalt ring on keyboard focus (`:focus-visible`) across buttons, inputs, and tab triggers.

### Named Rules
**The Hairline-Over-Shadow Rule.** Cards and data panels remain flat at rest with a 1px hairline ring (`ring-foreground/10`). Reserve elevation shadows strictly for active tab pills, floating tooltips, and modal sheets.

## Shapes

The system pairs approachable medium radii (`8px` base `--radius`) on interactive controls with slightly larger `12px` (`rounded-xl`) corners on container cards. Integrity badges tighten to crisp `4px` (`rounded`) rectangles—solid borders for **Verified** facts and **dashed borders** for **Estimated** heuristics—while generic status pills use full `rounded-4xl` capsules.

## Components

Controls are tactile, compact (`32px` default height), and built exclusively from `shadcn/ui` (`base-nova`) primitives.

### Buttons
- **Shape:** Gently rounded (`8px` radius; `6px` for `sm`/`xs`).
- **Primary:** Obsidian Ink (`#18181b`) fill with Alabaster Paper (`#fafafa`) text, `32px` height, `10px` horizontal padding.
- **Hover / Focus:** `80%` primary opacity on hover, `1px` downward press (`translate-y-px`) on active click, and a `3px` Signal Cobalt focus ring on keyboard focus.
- **Secondary / Outline / Ghost:** Outline uses Pure Surface/Alabaster with `#e4e4e7` border and `#f4f4f5` hover wash; Ghost uses transparent rest state with `#f4f4f5` hover.

### Chips & Integrity Badges
- **Style:** `Badge` uses full pill radius (`9999px`) with `20px` height and `8px` horizontal padding.
- **DataIntegrityBadge (Signature):** Compact `4px`-radius uppercase micro-tag (`10px`, `0.05em` tracking). **Verified** renders solid `#ecfdf5` / `#065f46` with a `ShieldCheck` icon; **Estimated** renders dashed `#fffbeb` / `#92400e` with a `FlaskConical` icon. Interactive variants wrap `Button` (`min-h-[26px]`) to open the Provenance Sheet.

### Cards / Containers
- **Corner Style:** Smooth `12px` (`rounded-xl`) corners.
- **Background:** Pure Surface (`#ffffff`) with `#09090b` text; optional `CardFooter` uses `50%` Cool Stone (`#f4f4f5`) separated by a top hairline.
- **Border:** `1px` ring at `10%` foreground opacity (`ring-1 ring-foreground/10`).
- **Internal Padding:** `16px` default (`12px` for `size="sm"`).

### Inputs / Fields
- **Style:** `32px` height, `8px` radius, `1px` `#e4e4e7` border, transparent background, `10px` horizontal padding.
- **Focus:** Transitions border to Signal Cobalt (`#2563eb`) with a `3px` `50%` Cobalt focus halo.

### Navigation & Tabs
- **Sticky AppShell Header (Signature):** `48px` sticky bar (`bg-card/95 backdrop-blur-sm`) featuring the `22px` MarketQuarry logo + two-tone wordmark, optional `/` breadcrumb, monospace `data/market.db` indicator, and `All Runs` link.
- **Animated Tabs:** `32px` Cool Stone (`#f4f4f5`) track with `3px` inner padding and a `200ms ease-out` sliding `TabsIndicator` pill (`#ffffff` with subtle `shadow-sm`).

## Do's and Don'ts

### Do:
- **Do** use `shadcn/ui` primitives from `src/components/ui/` for every button, card, table, tab, input, badge, and dialog.
- **Do** apply `.tabular-nums` to all prices, ratings, counts, percentages, and currency comparisons.
- **Do** include `<TabsIndicator />` inside `<TabsList>` so view switches animate smoothly.
- **Do** mark every modeled metric with a dashed amber `DataIntegrityBadge` (`Estimated`) and every scraped metric with solid emerald (`Verified`).

### Don't:
- **Don't** add heavy drop shadows (`shadow-lg`, `shadow-xl`) to static cards or dashboard panels.
- **Don't** use saturated pastel card backgrounds or decorative gradients behind charts and KPI strips.
- **Don't** hardcode `zinc-*` classes when semantic tokens (`bg-card`, `bg-muted`, `text-foreground`, `text-muted-foreground`, `border-border`) exist.
- **Don't** hand-roll raw `<button>`, `<table>`, or `<input>` elements when a `shadcn/ui` primitive is available.
