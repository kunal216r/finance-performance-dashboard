# KPI definitions

Northwind Cloud reports one P&L in USD across four regions, three customer
segments and two scenarios (Actual, Budget). Every KPI below exists in three
places that must agree:

| Layer | Location | Format |
| --- | --- | --- |
| SQL warehouse | `sql/03_views.sql`, `sql/04_analytics_queries.sql` | table / view columns |
| Power BI semantic model | `dax/measures.dax` | DAX measures |
| Dashboard | `web/assets/app.js` | client-side aggregation |

The dataset is synthetic: Jan 2024 – Nov 2026, 35 monthly closes, 8,400 GL
rows (4 regions × 3 segments × 7 accounts × 35 months × 2 scenarios).

---

## 1. Data grain and conventions

| Topic | Rule |
| --- | --- |
| Fact grain | One row per month × region × segment × account × scenario. The date dimension is daily, but the generator posts every fact on the month-end date, so all reporting is monthly. |
| Amounts | Positive USD, revenue and expense accounts are distinguished by `dim_account.account_type` (`Revenue`, `COGS`, `Opex`). Expenses are never stored as negatives. |
| Scenario | `dim_scenario.scenario_id` is `Actual` or `Budget`. Budget is the annual operating plan, spread evenly across regions and segments in the same proportions as actuals. |
| Percentages in SQL | Stored as 0–100 with one decimal (for example `70.5`, not `0.705`). |
| Percentages in DAX / web | Stored as fractions (0.705) and formatted with `0.0 %`. Convert SQL points to fractions by dividing by 100. |
| Rounding | Round only at presentation. Ratios are computed from unrounded sums, never by averaging monthly ratios. |
| Tax | Effective 22% applied to positive operating profit only. Loss-making months carry the operating loss through unchanged. |
| Currency | Single currency (USD); no FX translation or constant-currency adjustment. |
| Period-end | Latest loaded month is **Nov 2026**. "L12M" means Dec 2025 – Nov 2026. |
| Fiscal year | Fiscal year equals the calendar year (defined in `dim_date.fiscal_year`). |

---

## 2. Core P&L measures

| KPI | Definition | Formula | SQL source | DAX measure | Target / direction |
| --- | --- | --- | --- | --- | --- |
| Revenue | Total recognised revenue in the period | `SUM(amount) WHERE account_type = 'Revenue'` | `vw_monthly_pnl.revenue` | `[Revenue]` | Budget; higher |
| Cost of revenue (COGS) | Cloud infrastructure, support delivery, payment processing | `SUM(amount) WHERE account_type = 'COGS'` | `vw_monthly_pnl.cogs` | `[COGS]` | Budget; lower |
| Gross profit | Revenue less cost of revenue | `Revenue − COGS` | `vw_monthly_pnl.gross_profit` | `[Gross Profit]` | — |
| Gross margin % | Share of revenue retained after delivery costs | `Gross profit ÷ Revenue` | `vw_monthly_pnl.gross_margin_pct` | `[Gross Margin %]` | 65.0 → 70.1 pts; higher |
| Operating expenses | Sales & marketing, R&D, G&A, customer success | `SUM(amount) WHERE account_type = 'Opex'` | `vw_monthly_pnl.opex` | `[Operating Expenses]` | Budget; lower |
| Total expenses | All cost lines | `COGS + Operating expenses` | derived | `[Total Expenses]` | Budget; lower |
| Opex ratio % | Operating cost intensity | `Operating expenses ÷ Revenue` | `vw_monthly_pnl.opex_ratio_pct` | `[Opex Ratio %]` | 50.0 → 43.4 pts; **lower** is better |
| Operating profit (EBIT) | Profit after all operating costs | `Revenue − COGS − Opex` | `vw_monthly_pnl.operating_profit` | `[Operating Profit]` | Budget; higher |
| Operating margin % | Operating profit per revenue dollar | `Operating profit ÷ Revenue` | `vw_monthly_pnl.operating_margin_pct` | `[Operating Margin %]` | 14.2 → 22.7 pts; higher |
| Net profit | Profit after the effective tax charge | `Operating profit × (1 − 22%)` when positive, otherwise `Operating profit` | `vw_monthly_pnl.net_profit` | `[Net Profit]` | Budget; higher |
| Net margin % | Net profit per revenue dollar | `Net profit ÷ Revenue` | `vw_monthly_pnl.net_margin_pct` | `[Net Margin %]` | 10.6 → 17.1 pts; higher |

All eleven measures are also available for Budget in `vw_monthly_budget` and
`[Revenue Budget]`, `[COGS Budget]`, `[Operating Expenses Budget]`,
`[Gross Profit Budget]`, `[Operating Profit Budget]`, `[Net Profit Budget]`.

---

## 3. Growth, plan and efficiency measures

| KPI | Definition | Formula | SQL source | DAX measure |
| --- | --- | --- | --- | --- |
| Revenue MoM % | Month-over-month growth | `(Revenue − prior month) ÷ prior month` | `vw_revenue_growth.revenue_mom_pct` | `[Revenue MoM %]` |
| Revenue YoY % | Year-over-year growth | `(Revenue − same month last year) ÷ same month last year` | `vw_revenue_growth.revenue_yoy_pct` | `[Revenue YoY %]` |
| Revenue R12M | Rolling twelve-month revenue | `SUM` over the trailing 12 months | `vw_revenue_growth` (window) / Q2 | `[Revenue R12M]` |
| Revenue R12M growth % | Trailing-year growth | `(R12M − R12M LY) ÷ R12M LY` | Q2 in `04_analytics_queries.sql` | `[Revenue R12M Growth %]` |
| Revenue variance | Actual minus plan | `Revenue − Revenue Budget` | `vw_monthly_variance.revenue_variance` | `[Revenue Variance]` |
| Revenue variance % | Plan variance relative to plan | `(Revenue − Revenue Budget) ÷ Revenue Budget` | `vw_monthly_variance.revenue_variance_pct` | `[Revenue Variance %]` |
| Revenue attainment % | Actual as a share of plan | `Revenue ÷ Revenue Budget` | `vw_monthly_variance.revenue_attainment_pct` | `[Revenue Attainment %]` |
| Operating profit variance | EBIT actual minus EBIT plan | `Operating profit − Operating profit Budget` | `vw_monthly_variance.operating_profit_variance` | `[Operating Profit Variance]` |
| Opex under plan | Headroom left in the opex budget | `Operating expenses Budget − Operating expenses` | `vw_monthly_variance.opex_variance` | `[Opex Under Plan]` |
| Gross margin variance (pts) | Margin expansion vs plan | `(GM% − GM% Budget) × 100` | derived | `[Gross Margin Variance (pts)]` |
| Operating leverage (pts) | Revenue growth minus opex growth | `(Revenue YoY% − Opex growth%) × 100` | derived | `[Operating Leverage (pts)]` |
| Expense growth MoM % | Month-over-month cost growth | `(Total expenses − prior month) ÷ prior month` | Q4 | `[Expense Growth MoM %]` |
| Expense share % | Account share of all expenses | `Account amount ÷ total expenses` | `vw_expense_mix.share_of_expenses_pct` | `[Account Share of Expenses %]` |
| ARR | Annual run-rate revenue | `Revenue of latest month × 12` | `vw_region_performance.arr_per_employee` (region) | `[ARR]` |
| Headcount (average) | Average heads in the period | `AVG(fact_headcount.headcount)` | `fact_headcount` | `[Headcount Avg]` |
| Revenue per employee | Annualised revenue productivity | `(Revenue ÷ months) × 12 ÷ average headcount` | Q12 | `[Revenue per Employee]` |
| ARR per employee | Annual run-rate per head | `ARR ÷ average headcount` | `vw_region_performance` | `[ARR per Employee]` |

---

## 4. Composite KPI: Rule of 40

**Definition.** Revenue growth % plus operating margin %, both in points.

```
Rule of 40 = Revenue YoY % × 100 + Operating margin % × 100
```

- SQL: `vw_kpi_scorecard.rule_of_40` (latest month) and Q2 (trailing year).
- DAX: `[Rule of 40] = [Revenue YoY %] * 100 + [Operating Margin %] * 100`.
- Web: computed from the selected period (YoY growth of the period, or LTM
  growth when the window is longer than a year) plus period operating margin.
- Target: **40.0 points**, direction higher.
- On the dashboard the sparkline shows the monthly Rule of 40 for the last
  twelve months; months without a prior-year comparison are omitted.

---

## 5. Target model and status colours

Targets live in `kpi_target`, one row per KPI per month, with `direction`
(`higher` / `lower`). The 2024 targets ramp to the 2026 plan:

| KPI code | Jan 2024 | Nov 2026 | Direction |
| --- | --- | --- | --- |
| `gross_margin_pct` | 65.0 | 70.1 | higher |
| `operating_margin_pct` | 14.2 | 22.7 | higher |
| `net_margin_pct` | 10.6 | 17.1 | higher |
| `opex_ratio_pct` | 50.0 | 48.0 | lower |
| `revenue_growth_yoy_pct` | 24.0 | 24.0 | higher |
| `rule_of_40` | 40.0 | 40.0 | higher |
| `budget_attainment_pct` | 100.0 | 100.0 | higher |

Status bands used by SQL, DAX and the website:

| Status | Rule (higher-is-better KPIs) | Rule (lower-is-better, i.e. opex ratio) |
| --- | --- | --- |
| On track | `actual ≥ target` | `actual ≤ target` |
| At risk | within 1.0 pt below target (2.0 pts for growth and Rule of 40) | within 1.0 pt above target |
| Off track | anything worse | anything worse |

The website applies the same logic in `statusOf()` in `web/assets/app.js`;
Power BI uses the `* Status` measures and `[Status Colour]`.

---

## 6. Validation checks

Run `python scripts/run_queries.py --full` (Q15 is the data-quality gate) and
`python scripts/build_db.py`. Expected results for the shipped dataset:

| Check | Expected |
| --- | --- |
| Fact rows | 8,400 |
| Months loaded | 35 (Jan 2024 – Nov 2026) |
| Scenarios | 2 |
| Target rows | 245 (7 KPIs × 35 months) |
| Duplicate fact keys | 0 |
| Orphan facts (date / account / region / segment / scenario) | 0 |
| L12M revenue | $59,717,832 |
| L12M gross margin | 70.5% |
| L12M operating margin | 22.2% |
| LTM revenue growth | 25.0% |
| Rule of 40 (LTM) | 47.2 |
| Latest month revenue | $5,783,408 |
| Latest month revenue vs plan | +0.8% |

---

## 7. Known limitations

- **Synthetic data.** Seasonality, growth and cost ratios are generated, not
  sampled from a real company. Use the structure and formulas, not the values.
- **No FX.** All regions report in USD; a real group would need a rate table
  and constant-currency measures.
- **Budget is static.** There is no re-forecast, headcount plan or scenario
  switching beyond Actual vs Budget.
- **No balance sheet or cash flow.** ARR, net profit and margins are P&L-only;
  deferred revenue, capex and working capital are out of scope.
- **Monthly grain.** Daily rows exist in `dim_date` only to support standard
  date tables and time intelligence; the fact table is posted at month end.
- **Tax is a flat 22%.** No jurisdictions, credits, or loss carry-forwards.
- **Headcount** is a monthly snapshot; attrition and net hires are helpers and
  are not part of the KPI scorecard.
