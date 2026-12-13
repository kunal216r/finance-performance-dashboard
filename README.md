# Northwind Cloud — Financial Performance Dashboard

**Live dashboard:** <https://kunal216r.github.io/finance-performance-dashboard/>

An end-to-end finance analytics demo for a fictional B2B SaaS company:
a SQL star schema, a Power BI / DAX semantic layer, and a dependency-free
dashboard website. All three layers are generated from one deterministic
dataset, so the numbers agree everywhere.

> First time here? Follow the [complete setup and GitHub guide](docs/setup_and_github_guide.md)
> for VS Code, SQL, Power BI, publishing and troubleshooting.

![Dashboard preview](docs/preview.png)

**Stack:** SQL (portable, SQLite/DuckDB/Postgres) · Power BI + DAX · vanilla
JavaScript + SVG (no CDNs, no build step)

**Dataset:** Jan 2024 – Nov 2026 · 35 monthly closes · 8,400 GL rows ·
4 regions · 3 segments · 7 accounts · Actual + Budget · USD

---

## Highlights

- **Executive dashboard** with six KPI cards, sparklines, period-over-period
  and vs-plan deltas, and a Rule of 40 card.
- **Interactive filters** for period (L12M, YTD, FY2025, FY2024, all), region,
  segment, and Actual/Budget scenario, plus dark and light themes.
- **Charts without libraries**: revenue/expense/profit combo, margin trend
  against targets, actual vs plan, expense-mix donut, region league table.
- **KPI scorecard** with on-track / at-risk / off-track status against
  board-approved monthly targets.
- **Monthly P&L table** with margins, operating profit variance and sticky
  headers/footers.
- **SQL warehouse** with 9 reusable views and a 15-query analytics pack
  covering growth, variance, mix, productivity and data quality.
- **Power BI kit**: import guide, star-schema relationships, 60+ DAX measures,
  calculated columns, and two report themes matching the website.

---

## Repository layout

```
finance-performance-dashboard/
├── .github/workflows/          # GitHub Pages deployment (publishes web/)
├── web/                        # dashboard website (open index.html directly)
│   ├── index.html
│   ├── assets/
│   │   ├── styles.css          # design tokens, layout, components
│   │   ├── charts.js           # SVG combo / line / donut / sparkline kit
│   │   └── app.js              # aggregation, KPI logic, filters, table
│   └── data/
│       ├── finance.js          # window.FINANCE_DATA (works from file://)
│       └── finance.json        # same payload for fetch/API use
├── sql/
│   ├── 01_schema.sql           # tables, constraints, indexes
│   ├── 02_seed.sql             # generated INSERTs (do not hand-edit)
│   ├── 03_views.sql            # P&L, budget, variance, growth, scorecard
│   └── 04_analytics_queries.sql# 15 business questions
├── dax/
│   ├── measures.dax            # 60+ measures: actuals, variance, time intel
│   └── calculated_columns.dax  # required columns (Month Key, labels, sort)
├── powerbi/
│   ├── theme.json              # Midnight (dark)
│   ├── theme-light.json        # Daylight
│   └── model_guide.md          # import, model, pages, validation, fixes
├── data/
│   ├── exports/                # star-schema CSVs for Power BI
│   └── finance.db              # built SQLite warehouse (generated)
├── scripts/
│   ├── generate_data.mjs       # deterministic generator → SQL/CSV/web
│   ├── build_db.py             # builds finance.db and validates totals
│   └── run_queries.py          # runs the analytics pack, prints tables
├── docs/
│   └── kpi_definitions.md      # formulas, targets, conventions, caveats
└── README.md
```

---

## Quick start — dashboard in VS Code

1. **File → Open Folder…** and choose `finance-performance-dashboard`.
2. Accept the recommended extensions when VS Code prompts (Python, SQLite
   viewer, Rainbow CSV, Live Server are listed in `.vscode/extensions.json`).
3. **Terminal → Run Task…** → `Serve dashboard (port 8765)`.
4. Run `Open dashboard in browser`, or open <http://localhost:8765> manually.
5. Use the header controls to switch period, region, segment, scenario and
   theme. Everything is computed in the browser from `web/data/finance.js`.

No Node or Python install is needed just to view the site: double-clicking
`web/index.html` works too, because the data is loaded with a `<script>` tag
instead of `fetch`. A local server is still recommended for a clean URL and
for development.

> Prefer Live Server? Right-click `web/index.html` → **Open with Live Server**.
> The VS Code task uses `python -m http.server` so it has no extension
> dependency.

---

## Quick start — SQL layer

Requires Python 3.10+ (stdlib only, no packages).

```powershell
python scripts/build_db.py      # applies 01, 02, 03 and validates
python scripts/run_queries.py   # runs all 15 analytics queries
python scripts/run_queries.py --full   # print every row
```

`build_db.py` prints the latest month, trailing twelve months and a six-month
actual-vs-plan table. It fails loudly if fact counts, month coverage or
referential integrity checks do not match.

The schema, seed and views are written in portable SQL and tested on SQLite.
DuckDB and PostgreSQL accept the same star schema; only the connection
commands differ. The `exports/` folder gives you the same tables as CSV if you
prefer not to run SQL at all.

Example — trailing twelve months vs the prior year (Q2 in the query pack):

```sql
WITH bounds AS (
    SELECT MAX(year * 12 + month) AS max_ord FROM vw_monthly_pnl
)
SELECT SUM(CASE WHEN p.year * 12 + p.month > b.max_ord - 12 THEN revenue END) AS ltm_revenue,
       SUM(CASE WHEN p.year * 12 + p.month > b.max_ord - 24
                 AND p.year * 12 + p.month <= b.max_ord - 12 THEN revenue END) AS prior_revenue
FROM vw_monthly_pnl p CROSS JOIN bounds b;
```

---

## Quick start — Power BI

1. Open Power BI Desktop and import the eight CSVs from `data/exports/`.
2. Follow [`powerbi/model_guide.md`](powerbi/model_guide.md): create the
   calculated columns, wire the star-schema relationships, mark the date
   table, paste `dax/measures.dax`, then apply `powerbi/theme.json`.
3. Validate with the expected totals in the guide (L12M revenue
   **$59,717,832**, operating margin **22.2%**, Rule of 40 **47.2**).

The guide also includes a four-page report recipe that mirrors the website:
Executive overview, Plan vs actual, Regions & segments, KPI scorecard.

---

## Headline results (shipped dataset)

| Metric | Latest month (Nov 2026) | Trailing 12 months |
| --- | ---: | ---: |
| Revenue | $5.78M | $59.72M |
| Gross margin | 71.4% | 70.5% |
| Operating margin | 24.0% | 22.2% |
| Net margin | 18.7% | 17.3% |
| Revenue growth YoY | +24.6% | +25.0% |
| Rule of 40 | 48.6 | 47.2 |
| Revenue vs plan | +0.8% | +1.0% |

Targets ramp from 2024 to 2026; see
[`docs/kpi_definitions.md`](docs/kpi_definitions.md) for every formula, target
and status threshold, plus the assumptions behind them.

---

## Regenerating the dataset

The generator is the single source of truth. It uses a seeded RNG, so the
same code always produces the same numbers.

```powershell
node scripts/generate_data.mjs   # rewrites seed SQL, CSVs, web payload
python scripts/build_db.py       # rebuilds finance.db and re-validates
```

What it writes:

| Output | Used by |
| --- | --- |
| `sql/02_seed.sql` | SQLite/DuckDB/Postgres build |
| `data/exports/*.csv` | Power BI import |
| `web/data/finance.js`, `web/data/finance.json` | dashboard |
| `data/finance.db` (via `build_db.py`) | SQL analytics |

To change the business story (growth rate, seasonality, region mix, account
split, tax rate), edit the constants at the top of
`scripts/generate_data.mjs`, then rerun the two commands above and refresh
Power BI.

---

## Validation

```powershell
python scripts/build_db.py        # 8,400 facts · 35 months · 0 orphans
python scripts/run_queries.py --full   # Q15 is a data-quality gate
```

Expected: 8,400 fact rows, 35 months, 2 scenarios, 245 target rows, zero
duplicate keys and zero orphan facts. The test suite is intentionally plain
scripts so it runs anywhere without installing a framework.

---

## Publish to GitHub

The folder is already a git repository with an initial commit. To publish:

1. Create an **empty** repository on GitHub (no README, no .gitignore):
   <https://github.com/new> — suggested name `finance-performance-dashboard`.
2. In VS Code open **Terminal → New Terminal** at the project root and run:

```powershell
git remote add origin https://github.com/<your-username>/finance-performance-dashboard.git
git push -u origin main
```

If you prefer the GitHub CLI (`gh`) instead of the web UI:

```powershell
winget install --id GitHub.cli
gh auth login
gh repo create finance-performance-dashboard --public --source . --remote origin --push
```

Use `--private` instead of `--public` if the repository should stay closed.
`data/finance.db` is git-ignored because it is generated; the CSVs and the
website payload are committed so the demo works straight after cloning.

---

## Publishing the dashboard itself

The website is fully static. Any of these work:

- **GitHub Pages (workflow included):** after the first push, open
  **Settings → Pages → Source: GitHub Actions**. The workflow in
  `.github/workflows/deploy-pages.yml` publishes `web/` on every push to
  `main` and gives you `https://<your-username>.github.io/<repo>/`.
- **Netlify / Vercel / Cloudflare Pages:** drag the `web/` folder or point the
  project at it; no build command, publish directory `web`.
- **VS Code Live Server** or `python -m http.server` for local use.

If you host the site in a subfolder, keep `assets/` and `data/` relative — they
already are.

---

## Design notes

- **No external dependencies.** Charts are hand-rolled SVG in
  `web/assets/charts.js`; the site works offline and from `file://`.
- **One dataset, three consumers.** The generator writes SQL, CSV and JSON from
  the same in-memory model to prevent drift between layers.
- **Percent units are explicit.** SQL stores 0–100 points, DAX and the web app
  use fractions; conversions happen at the boundary and are documented.
- **Budget is a scenario, not a separate fact table.** Actual and Budget rows
  share the same grain, which keeps variance queries simple.
- **Accessibility basics.** Skip link, focus-visible rings, semantic table
  markup, `aria-pressed` toggles and reduced-motion support are included;
  charts expose tooltips with the same numbers as the table.

---

## Limitations

Synthetic data, a single currency, a static budget, no balance sheet/cash flow,
and a flat 22% tax rate. The demo is designed to show modelling and
visualisation patterns, not to be a production finance system. See
[`docs/kpi_definitions.md`](docs/kpi_definitions.md#7-known-limitations) for
the full list.

---

## License

Demo project for portfolio and learning use. The company, data and results are
fictional.
