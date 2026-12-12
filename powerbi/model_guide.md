# Power BI model guide

The Power BI layer reuses the same star schema and numbers as the SQL
warehouse and the website. Everything needed is in this folder plus
`data/exports/`:

```
data/exports/
  fact_financials.csv   fact_headcount.csv   kpi_target.csv
  dim_date.csv   dim_region.csv   dim_segment.csv   dim_account.csv   dim_scenario.csv
dax/measures.dax              -- 60+ DAX measures
dax/calculated_columns.dax    -- columns the measures depend on
powerbi/theme.json            -- dark report theme (Midnight)
powerbi/theme-light.json      -- light report theme (Daylight)
```

Tested with Power BI Desktop (Windows). No gateway or cloud capacity is
required; the model is small enough to refresh from local CSVs.

---

## 1. Import the CSVs

**Get data → Text/CSV** for each file in `data/exports/`, then **Transform
Data** before loading.

| Table | Columns | Types to set |
| --- | --- | --- |
| `fact_financials` | date_key, region_id, segment_id, account_id, scenario_id, amount | `date_key` whole number, IDs text, `amount` decimal number |
| `fact_headcount` | date_key, region_id, headcount, new_hires, exits | `date_key` whole number, others whole number |
| `kpi_target` | month_key, kpi_code, target_value, direction | `month_key` whole number, `target_value` decimal, rest text |
| `dim_date` | date_key, full_date, year, quarter, month, month_name, month_short, day, day_name, is_month_end, fiscal_year, fiscal_quarter | `full_date` **date**, `date_key` whole number, the rest whole number except names |
| `dim_region` | region_id, region_name, macro_region | all text |
| `dim_segment` | segment_id, segment_name, segment_tier | all text |
| `dim_account` | account_id, account_name, account_type, account_group, sort_order | text, `sort_order` whole number |
| `dim_scenario` | scenario_id, scenario_name | text |

Use **English (United States)** locale so decimal points and thousands
separators parse correctly. Do not let Power BI auto-detect `date_key` as a
date; it is an integer key (for example `20260131`).

Rename the query steps if you like, then **Close & Apply**.

---

## 2. Create calculated columns first

Open `dax/calculated_columns.dax` and add these in **Data view → New column**
before building relationships or measures:

- `dim_date[Month Key]` — used by the `kpi_target` relationship.
- `dim_date[Year Month]`, `dim_date[Month Year]`, `dim_date[Month Sort]`,
  `dim_date[Fiscal Period]`, `dim_date[Month Of Year]`.
- `dim_account[P&L Bucket]`, `dim_account[Account Label]`.
- `kpi_target[KPI Label]`, `kpi_target[KPI Order]`.
- `fact_headcount[Net Hires]`, `fact_headcount[Attrition %]`.

After creating `dim_date[Month Year]`, set **Sort by column** to
`dim_date[Month Sort]` so charts order Jan → Dec correctly.

---

## 3. Relationships

Model view → **Manage relationships**. All are many-to-one, single direction,
from the fact table to the dimension.

| From (many) | To (one) | Active |
| --- | --- | --- |
| `fact_financials[date_key]` | `dim_date[date_key]` | yes |
| `fact_financials[region_id]` | `dim_region[region_id]` | yes |
| `fact_financials[segment_id]` | `dim_segment[segment_id]` | yes |
| `fact_financials[account_id]` | `dim_account[account_id]` | yes |
| `fact_financials[scenario_id]` | `dim_scenario[scenario_id]` | yes |
| `fact_headcount[date_key]` | `dim_date[date_key]` | yes |
| `fact_headcount[region_id]` | `dim_region[region_id]` | yes |
| `kpi_target[month_key]` | `dim_date[Month Key]` | yes |

`kpi_target` is a monthly target table, so the relationship is one `dim_date`
row to many target rows (one per KPI), not one-to-one.

Hide every key column from report view (`date_key`, `region_id`, `segment_id`,
`account_id`, `scenario_id`, `month_key`, `Month Key`, `Month Sort`) so users
only see business labels. Hide the raw `fact_financials` table if you prefer a
clean field list; keep the measures visible.

---

## 4. Measures

1. **Home → Enter data**, name the table `_Measures`, keep a single dummy
   column `Placeholder`, load it.
2. Hide `Placeholder`.
3. For every measure in `dax/measures.dax`, use **Modeling → New measure**,
   paste the DAX, and set its home table to `_Measures`.
4. Group measures into display folders if you like: `01 Income statement`,
   `02 Budget & variance`, `03 Time intelligence`, `04 Targets & status`,
   `05 Productivity`, `06 Presentation`.

The file is ordered to be pasted top to bottom; later measures depend on
earlier ones (`[Actual Amount]` → `[Revenue]` → `[Gross Profit]` → …).
`[Latest Month Key]`, `[Selected Period Label]` and `[Performance Summary]`
drive dynamic card titles and narrative text.

Recommended formats:

| Measure group | Format string |
| --- | --- |
| Revenue, COGS, expenses, profit, variance, ARR | `$#,0` (or `$#,0.0,,"M"` for KPI cards) |
| Margin %, growth %, attainment %, share % | `0.0%` |
| `(pts)` measures and Rule of 40 | `0.0` |
| Headcount | `#,0` |

Percent measures return fractions (0.705). Do **not** divide by 100 again.
`Rule of 40` is already expressed in points.

---

## 5. Apply the theme

**View → Themes → Browse for themes** and open `powerbi/theme.json`
(Midnight) or `powerbi/theme-light.json` (Daylight). The theme sets:

- page and visual backgrounds,
- the eight-colour data palette used by the website,
- axis, gridline, legend and label colours,
- 12 px rounded corners and a subtle border on every visual,
- table header and value styling for the P&L matrix.

Fonts fall back to Segoe UI; no custom font files are required.

---

## 6. Report pages (match the dashboard)

The website is the design reference. A four-page report reproduces it:

### Page 1 — Executive overview
- Six KPI cards: Revenue, Total expenses, Gross margin %, Operating margin %,
  Net profit, Rule of 40. Use `[Selected Period Label]` in the page subtitle.
- Clustered column + line: Revenue and Total expenses as columns, Operating
  profit as a line, `dim_date[Month Year]` on the axis.
- Line chart: Gross margin %, Operating margin %, Gross Margin Target,
  Operating Margin Target. Turn on markers for actuals and use dashed lines
  for targets.
- Clustered column: Revenue vs Revenue Budget by month.
- Donut: Account Share of Expenses % by `dim_account[account_name]`.
- Region bar chart: Revenue by `dim_region[region_name]` with
  `[Revenue YoY %]` in the tooltip.
- Matrix: rows `dim_date[Month Year]`, values Revenue, COGS, Gross Profit,
  Opex, Operating Profit, margins, `[Operating Profit Variance]`.
- Slicers: `dim_date[Month Year]` (between Dec 2025 and Nov 2026 by default),
  `dim_region[region_name]`, `dim_segment[segment_name]`,
  `dim_scenario[scenario_id]`.

### Page 2 — Plan vs actual
- Matrix by month: Revenue, Revenue Budget, Revenue Variance %,
  Revenue Attainment %, Opex, Opex Variance %, Operating Profit,
  Operating Profit Variance.
- Waterfall: Revenue → COGS → Gross profit → Opex → Operating profit
  (L12M filter).
- Scatter or bar: `[Revenue Variance %]` by month, conditional colour using
  `[Status Colour]` or a measure-driven rule.

### Page 3 — Regions and segments
- Matrix: `dim_region[region_name]` × Revenue, GM %, OM %, Revenue YoY %,
  Revenue Share %, Headcount Avg, ARR per Employee.
- Matrix: `dim_segment[segment_name]` × Revenue, GM %, OM %, Revenue Share %.
- Line: Revenue by region over time (small multiples work well).
- Bar: `[Region Revenue Rank]` sorted descending.

### Page 4 — KPI scorecard
- Table or matrix: `kpi_target[KPI Label]` with current value, target,
  variance and `* Status` measure.
- Card visuals with `[KPI Status Icon]` and `[Status Colour]` for a compact
  scorecard strip.
- Text box bound to `[Performance Summary]` for the narrative paragraph.

Set page size to **16:9 (1280 × 720)** and keep a 16 px outer margin so the
layout matches the website's panel rhythm.

---

## 7. Validate the model

Create a temporary table visual with `dim_date[Month Year]` filtered to
Dec 2025 – Nov 2026 and check:

| Measure | Expected |
| --- | --- |
| `[Revenue R12M]` | 59,717,832 |
| `[Gross Margin %]` (L12M) | 0.705 |
| `[Operating Margin %]` (L12M) | 0.222 |
| `[Revenue R12M Growth %]` | 0.250 |
| `[Rule of 40]` (latest month context or L12M) | ≈ 47.2 |
| `[Revenue]` latest month (Nov 2026) | 5,783,408 |
| `[Revenue Variance]` latest month | 46,139 |
| `[Headcount Avg]` (Nov 2026) | 154 |

If a measure is blank, the usual causes are: `dim_date` is not marked as the
date table, `dim_date[Month Key]` was not created before the `kpi_target`
relationship, or the `_Measures` table is missing a dependency earlier in
`dax/measures.dax`.

---

## 8. Refresh workflow

1. Edit quotas, seasonality or account mix in `scripts/generate_data.mjs`.
2. Run `node scripts/generate_data.mjs` — rewrites the seed SQL, the CSVs and
   the website payload in one pass.
3. Run `python scripts/build_db.py` — rebuilds `data/finance.db` and prints
   validation totals.
4. In Power BI Desktop press **Refresh**. All CSV paths are relative to the
   `.pbix` location if you keep it in this folder; otherwise update the source
   paths once in Power Query.
5. Publish to a workspace if you need scheduled refresh (a gateway is required
   for local files).

---

## 9. Troubleshooting

| Symptom | Likely cause | Fix |
| --- | --- | --- |
| Revenue doubles | Both Actual and Budget rows are in scope | Always filter `dim_scenario`, or use the `[Revenue]` measure which forces Actual |
| Targets show blank | `dim_date[Month Key]` missing or relationship inactive | Recreate the column and the single-direction relationship |
| Time intelligence returns blanks | `dim_date` not marked as date table, or gaps in dates | Mark `dim_date[full_date]` as the date table; the shipped calendar is contiguous 2024–2026 |
| Margin shows 7050% | SQL points used with a `0.0%` format | Divide by 100 or use the DAX measures, which already return fractions |
| Theme does not apply to a visual | Visual-level formatting overrides the theme | Reset the visual (Format → Reset to default) |
| Slicer shows months out of order | `Month Year` not sorted | Set **Sort by column** = `Month Sort` |
