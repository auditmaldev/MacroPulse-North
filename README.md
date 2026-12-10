# MacroPulse North — Canadian Macroeconomic Hub

A data-driven, accessible, and searchable Canadian macroeconomic dashboard featuring a **crimson red, black, and white** gradient aesthetic, **Apple Liquid Glass** UI surfaces & motion, multicoloured semantic indicators, and header dropdown navigation — built for **GitHub + Render Static Site** deployment.

## Features
- **Dashboard Homepage + Header Dropdown Tabs:** Explore key Canadian vitals at a glance on the homepage, or hover/click any header dropdown (`GDP ▾`, `Labour ▾`, `Inflation ▾`, `Markets ▾`, `Housing ▾`, `Tools ▾`) for live previews and instant deep-dive jumps.
- **Apple Liquid Glass UI & Multicoloured Semantics:** Frosted specular glass cards, pointer-tracking sheen, spring transitions, and color-coded status indicators (green = growth/on-target, crimson = elevated/risk, amber = watch/hike, cyan/violet = yields/wages), plus a 20×20px disappearing background grid-square trail.
- **Official Canadian Data Sources:** Wired to **Statistics Canada Web Data Service (WDS)**, **Bank of Canada Valet API**, and **CMHC** housing starts. Includes a 1-click **Sync BoC** live refresh and an automated weekday GitHub Actions workflow.
- **Search, Compare, Scaling & Exports:** `⌘K` / `/` Command Palette search, Side-by-Side Compare with direct Y-axis scaling, Bank of Canada Taylor Rule Simulator, and 2× PNG / CSV exports on every chart.

## Local Preview
```bash
cd public
python3 -m http.server 8080
# Open http://localhost:8080
```

## Deploy to Render
1. Push this folder to a GitHub repository (e.g. `macropulse-north`).
2. In Render, click **New → Blueprint** and connect your repository.
3. Render automatically reads `render.yaml` (`staticPublishPath: public`, strict CSP/HSTS headers, `pullRequestPreviewsEnabled: false`).
