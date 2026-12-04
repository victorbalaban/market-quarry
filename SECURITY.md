# Security Policy

## Local-First Architecture

MarketQuarry runs locally on your machine (`http://localhost:3000`) backed by a local SQLite database (`data/market.db`). It does **not** require or store external LLM API keys inside the web application.

## Reporting a Vulnerability

If you discover a security vulnerability (for example, in SQLite query handling, CSV/Markdown export sanitization, or Playwright scraper input handling):

1. **Do not** open a public GitHub issue with exploit details.
2. Report the issue privately via **GitHub Security Advisories** ("Report a vulnerability" under the repository's **Security** tab).
3. Include steps to reproduce, affected files, and any suggested remediation.

We will acknowledge receipt and work on a fix promptly.
