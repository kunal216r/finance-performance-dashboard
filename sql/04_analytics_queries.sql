-- ============================================================================
-- Northwind Cloud | Analytics query pack
-- ----------------------------------------------------------------------------
-- Business questions answered with the shipped star schema. Every query runs
-- against data/finance.db (SQLite) and stays within portable SQL that also
-- works on DuckDB and PostgreSQL (window functions, CASE, NULLIF, no dialect
-- specific date functions). Percentages are 0-100 to match the views.
--
-- Conventions
--   m_ord = year * 12 + month   -- dense month ordinal, simplifies offsets
--   LTM   = trailing twelve months ending at the latest loaded month
-- ============================================================================


-- ----------------------------------------------------------------------------
-- Q1. Executive scorecard for the latest closed month
--     "Where do we stand against the board plan right now?"
-- ----------------------------------------------------------------------------
SELECT month_key,
       revenue,
       revenue_growth_yoy_pct,
       growth_target,
       revenue_growth_status,
       gross_margin_pct,
       gm_target,
       gross_margin_status,
       operating_margin_pct,
       om_target,
       operating_margin_status,
       net_margin_pct,
       nm_target,
       net_margin_status,
       opex_ratio_pct,
       opex_target,
       opex_ratio_status,
       rule_of_40,
       r40_target,
       rule_of_40_status
FROM vw_kpi_scorecard;
-- Expected shape: one row (2026-11), seven KPI pairs plus statuses.


-- ----------------------------------------------------------------------------
-- Q2. LTM vs prior LTM: growth, margin expansion and Rule of 40
--     "How is the trailing year tracking against the year before?"
-- ----------------------------------------------------------------------------
WITH bounds AS (
    SELECT MAX(year * 12 + month) AS max_ord FROM vw_monthly_pnl
),
scoped AS (
    SELECT p.*, p.year * 12 + p.month AS m_ord, b.max_ord
    FROM vw_monthly_pnl p
    CROSS JOIN bounds b
),
agg AS (
    SELECT
        SUM(CASE WHEN m_ord > max_ord - 12 THEN revenue          ELSE 0 END) AS ltm_revenue,
        SUM(CASE WHEN m_ord > max_ord - 12 THEN cogs             ELSE 0 END) AS ltm_cogs,
        SUM(CASE WHEN m_ord > max_ord - 12 THEN opex             ELSE 0 END) AS ltm_opex,
        SUM(CASE WHEN m_ord > max_ord - 12 THEN operating_profit ELSE 0 END) AS ltm_operating_profit,
        SUM(CASE WHEN m_ord > max_ord - 24 AND m_ord <= max_ord - 12
                 THEN operating_profit ELSE 0 END)                            AS prior_operating_profit,
        SUM(CASE WHEN m_ord > max_ord - 24 AND m_ord <= max_ord - 12
                 THEN revenue ELSE 0 END)                                     AS prior_revenue
    FROM scoped
)
SELECT ltm_revenue,
       ltm_cogs,
       ltm_revenue - ltm_cogs                    AS ltm_gross_profit,
       ltm_opex,
       ltm_operating_profit,
       ROUND((ltm_revenue - ltm_cogs) * 100.0 / NULLIF(ltm_revenue, 0), 1) AS gross_margin_pct,
       ROUND(ltm_operating_profit * 100.0 / NULLIF(ltm_revenue, 0), 1)     AS operating_margin_pct,
       prior_revenue,
       prior_operating_profit,
       ROUND((ltm_revenue - prior_revenue) * 100.0 / NULLIF(prior_revenue, 0), 1) AS revenue_growth_pct,
       ROUND(ltm_operating_profit * 100.0 / NULLIF(ltm_revenue, 0)
             - prior_operating_profit * 100.0 / NULLIF(prior_revenue, 0), 1)       AS margin_change_pts,
       ROUND((ltm_revenue - prior_revenue) * 100.0 / NULLIF(prior_revenue, 0)
             + ltm_operating_profit * 100.0 / NULLIF(ltm_revenue, 0), 1)           AS rule_of_40
FROM agg;


-- ----------------------------------------------------------------------------
-- Q3. Monthly revenue trend with MoM, YoY and three-month rolling average
--     "Is growth accelerating or fading?"
-- ----------------------------------------------------------------------------
SELECT month_key,
       revenue,
       revenue_mom_pct,
       revenue_yoy_pct,
       rolling_3m_avg_revenue
FROM vw_revenue_growth
ORDER BY month_key DESC
LIMIT 12;


-- ----------------------------------------------------------------------------
-- Q4. Plan variance by month (last six closes)
--     "Which months beat plan and which missed?"
-- ----------------------------------------------------------------------------
SELECT month_key,
       actual_revenue,
       budget_revenue,
       revenue_variance,
       revenue_variance_pct,
       revenue_attainment_pct,
       actual_opex,
       budget_opex,
       opex_variance_pct,
       actual_operating_profit,
       budget_operating_profit,
       operating_profit_variance
FROM vw_monthly_variance
ORDER BY month_key DESC
LIMIT 6;


-- ----------------------------------------------------------------------------
-- Q5. Best and worst revenue months versus plan
--     "Where did we over- or under-deliver most?"
-- ----------------------------------------------------------------------------
WITH ranked AS (
    SELECT month_key,
           actual_revenue,
           budget_revenue,
           revenue_variance_pct,
           revenue_attainment_pct,
           ROW_NUMBER() OVER (ORDER BY revenue_variance_pct DESC) AS best_rank,
           ROW_NUMBER() OVER (ORDER BY revenue_variance_pct ASC)  AS worst_rank
    FROM vw_monthly_variance
)
SELECT 'Best' AS bucket, month_key, actual_revenue, budget_revenue,
       revenue_variance_pct, revenue_attainment_pct
FROM ranked
WHERE best_rank <= 3
UNION ALL
SELECT 'Worst', month_key, actual_revenue, budget_revenue,
       revenue_variance_pct, revenue_attainment_pct
FROM ranked
WHERE worst_rank <= 3
ORDER BY bucket DESC, revenue_variance_pct DESC;


-- ----------------------------------------------------------------------------
-- Q6. Region league table for the trailing twelve months
--     "Which regions carry growth, and how large is each?"
-- ----------------------------------------------------------------------------
WITH bounds AS (
    SELECT MAX(d.year * 12 + d.month) AS max_ord
    FROM fact_financials f
    JOIN dim_date d    ON d.date_key = f.date_key
    JOIN dim_account a ON a.account_id = f.account_id
    WHERE f.scenario_id = 'Actual' AND a.account_type = 'Revenue'
),
monthly AS (
    SELECT r.region_name,
           d.year * 12 + d.month AS m_ord,
           SUM(f.amount)         AS revenue
    FROM fact_financials f
    JOIN dim_date d    ON d.date_key = f.date_key
    JOIN dim_account a ON a.account_id = f.account_id
    JOIN dim_region r  ON r.region_id = f.region_id
    WHERE f.scenario_id = 'Actual' AND a.account_type = 'Revenue'
    GROUP BY r.region_name, d.year * 12 + d.month
),
rolled AS (
    SELECT m.region_name,
           SUM(CASE WHEN m.m_ord > b.max_ord - 12 THEN m.revenue ELSE 0 END) AS ltm_revenue,
           SUM(CASE WHEN m.m_ord > b.max_ord - 24 AND m.m_ord <= b.max_ord - 12
                    THEN m.revenue ELSE 0 END)                                AS prior_ltm_revenue
    FROM monthly m
    CROSS JOIN bounds b
    GROUP BY m.region_name
)
SELECT region_name,
       ltm_revenue,
       prior_ltm_revenue,
       ROUND((ltm_revenue - prior_ltm_revenue) * 100.0
             / NULLIF(prior_ltm_revenue, 0), 1)                         AS revenue_yoy_pct,
       ROUND(ltm_revenue * 100.0 / SUM(ltm_revenue) OVER (), 1)         AS revenue_share_pct
FROM rolled
ORDER BY ltm_revenue DESC;


-- ----------------------------------------------------------------------------
-- Q7. Segment profitability for the trailing twelve months
--     "Which customer segment is most profitable, not just largest?"
-- ----------------------------------------------------------------------------
WITH bounds AS (
    SELECT MAX(d.year * 12 + d.month) AS max_ord
    FROM fact_financials f
    JOIN dim_date d    ON d.date_key = f.date_key
    JOIN dim_account a ON a.account_id = f.account_id
    WHERE f.scenario_id = 'Actual'
),
base AS (
    SELECT s.segment_name,
           SUM(CASE WHEN a.account_type = 'Revenue' THEN f.amount ELSE 0 END) AS revenue,
           SUM(CASE WHEN a.account_type = 'COGS'    THEN f.amount ELSE 0 END) AS cogs,
           SUM(CASE WHEN a.account_type = 'Opex'    THEN f.amount ELSE 0 END) AS opex
    FROM fact_financials f
    JOIN dim_date d    ON d.date_key = f.date_key
    JOIN dim_account a ON a.account_id = f.account_id
    JOIN dim_segment s ON s.segment_id = f.segment_id
    CROSS JOIN bounds b
    WHERE f.scenario_id = 'Actual'
      AND d.year * 12 + d.month > b.max_ord - 12
    GROUP BY s.segment_name
),
calc AS (
    SELECT segment_name,
           revenue,
           cogs,
           opex,
           revenue - cogs        AS gross_profit,
           revenue - cogs - opex AS operating_profit
    FROM base
)
SELECT segment_name,
       revenue,
       gross_profit,
       operating_profit,
       ROUND(gross_profit * 100.0 / NULLIF(revenue, 0), 1)     AS gross_margin_pct,
       ROUND(operating_profit * 100.0 / NULLIF(revenue, 0), 1) AS operating_margin_pct,
       ROUND(revenue * 100.0 / SUM(revenue) OVER (), 1)        AS revenue_share_pct
FROM calc
ORDER BY operating_profit DESC;


-- ----------------------------------------------------------------------------
-- Q8. Expense mix for the trailing twelve months with cumulative share
--     "What are the biggest cost lines, and how concentrated are they?"
-- ----------------------------------------------------------------------------
WITH bounds AS (
    SELECT MAX(d.year * 12 + d.month) AS max_ord
    FROM fact_financials f
    JOIN dim_date d    ON d.date_key = f.date_key
    JOIN dim_account a ON a.account_id = f.account_id
    WHERE f.scenario_id = 'Actual'
),
base AS (
    SELECT a.account_name,
           a.account_type,
           SUM(f.amount) AS amount
    FROM fact_financials f
    JOIN dim_date d    ON d.date_key = f.date_key
    JOIN dim_account a ON a.account_id = f.account_id
    CROSS JOIN bounds b
    WHERE f.scenario_id = 'Actual'
      AND a.account_type IN ('COGS', 'Opex')
      AND d.year * 12 + d.month > b.max_ord - 12
    GROUP BY a.account_name, a.account_type
)
SELECT account_name,
       account_type,
       amount,
       ROUND(amount * 100.0 / SUM(amount) OVER (), 1) AS share_of_expenses_pct,
       ROUND(SUM(amount) OVER (ORDER BY amount DESC
                               ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW)
             * 100.0 / SUM(amount) OVER (), 1)         AS cumulative_share_pct
FROM base
ORDER BY amount DESC;


-- ----------------------------------------------------------------------------
-- Q9. Quarterly P&L (calendar quarters)
--     "How does the business trend by quarter?"
-- ----------------------------------------------------------------------------
WITH base AS (
    SELECT d.year,
           d.quarter,
           a.account_type,
           SUM(f.amount) AS amount
    FROM fact_financials f
    JOIN dim_date d    ON d.date_key = f.date_key
    JOIN dim_account a ON a.account_id = f.account_id
    WHERE f.scenario_id = 'Actual'
    GROUP BY d.year, d.quarter, a.account_type
),
pivoted AS (
    SELECT year,
           quarter,
           SUM(CASE WHEN account_type = 'Revenue' THEN amount ELSE 0 END) AS revenue,
           SUM(CASE WHEN account_type = 'COGS'    THEN amount ELSE 0 END) AS cogs,
           SUM(CASE WHEN account_type = 'Opex'    THEN amount ELSE 0 END) AS opex
    FROM base
    GROUP BY year, quarter
),
calc AS (
    SELECT year, quarter, revenue, cogs, opex,
           revenue - cogs        AS gross_profit,
           revenue - cogs - opex AS operating_profit
    FROM pivoted
)
SELECT year,
       quarter,
       year * 10 + quarter                                              AS year_quarter,
       revenue,
       gross_profit,
       opex,
       operating_profit,
       ROUND(gross_profit * 100.0 / NULLIF(revenue, 0), 1)             AS gross_margin_pct,
       ROUND(operating_profit * 100.0 / NULLIF(revenue, 0), 1)         AS operating_margin_pct
FROM calc
ORDER BY year, quarter;


-- ----------------------------------------------------------------------------
-- Q10. Margin bridge for the trailing twelve months
--      "How does each dollar of revenue travel from gross to operating?"
-- ----------------------------------------------------------------------------
WITH bounds AS (
    SELECT MAX(year * 12 + month) AS max_ord FROM vw_monthly_pnl
),
ltm AS (
    SELECT SUM(revenue)          AS revenue,
           SUM(cogs)             AS cogs,
           SUM(gross_profit)     AS gross_profit,
           SUM(opex)             AS opex,
           SUM(operating_profit) AS operating_profit
    FROM vw_monthly_pnl p
    CROSS JOIN bounds b
    WHERE p.year * 12 + p.month > b.max_ord - 12
)
SELECT 1 AS sort_order, 'Revenue'          AS line_item, revenue           AS amount, 100.0 AS pct_of_revenue FROM ltm
UNION ALL
SELECT 2, 'Cost of revenue',  -cogs,              ROUND(-cogs * 100.0 / revenue, 1)                    FROM ltm
UNION ALL
SELECT 3, 'Gross profit',      gross_profit,       ROUND(gross_profit * 100.0 / revenue, 1)            FROM ltm
UNION ALL
SELECT 4, 'Operating expense', -opex,              ROUND(-opex * 100.0 / revenue, 1)                   FROM ltm
UNION ALL
SELECT 5, 'Operating profit',  operating_profit,   ROUND(operating_profit * 100.0 / revenue, 1)        FROM ltm
ORDER BY sort_order;


-- ----------------------------------------------------------------------------
-- Q11. Biggest account-level movers (LTM vs prior LTM)
--      "Which lines are driving the P&L change?"
-- ----------------------------------------------------------------------------
WITH bounds AS (
    SELECT MAX(d.year * 12 + d.month) AS max_ord
    FROM fact_financials f
    JOIN dim_date d ON d.date_key = f.date_key
    WHERE f.scenario_id = 'Actual'
),
monthly AS (
    SELECT a.account_name,
           a.account_type,
           d.year * 12 + d.month AS m_ord,
           SUM(f.amount)         AS amount
    FROM fact_financials f
    JOIN dim_date d    ON d.date_key = f.date_key
    JOIN dim_account a ON a.account_id = f.account_id
    WHERE f.scenario_id = 'Actual'
    GROUP BY a.account_name, a.account_type, d.year * 12 + d.month
),
movers AS (
    SELECT m.account_name,
           m.account_type,
           SUM(CASE WHEN m.m_ord > b.max_ord - 12 THEN m.amount ELSE 0 END) AS ltm_amount,
           SUM(CASE WHEN m.m_ord > b.max_ord - 24 AND m.m_ord <= b.max_ord - 12
                    THEN m.amount ELSE 0 END)                              AS prior_ltm_amount
    FROM monthly m
    CROSS JOIN bounds b
    GROUP BY m.account_name, m.account_type
)
SELECT account_name,
       account_type,
       ltm_amount,
       prior_ltm_amount,
       ltm_amount - prior_ltm_amount                                        AS change_amount,
       ROUND((ltm_amount - prior_ltm_amount) * 100.0
             / NULLIF(prior_ltm_amount, 0), 1)                              AS change_pct
FROM movers
ORDER BY ABS(ltm_amount - prior_ltm_amount) DESC
LIMIT 10;


-- ----------------------------------------------------------------------------
-- Q12. Revenue per employee by quarter (annualised)
--      "Is the team getting more or less productive?"
-- ----------------------------------------------------------------------------
WITH revenue AS (
    SELECT d.year,
           d.quarter,
           SUM(f.amount) AS revenue
    FROM fact_financials f
    JOIN dim_date d    ON d.date_key = f.date_key
    JOIN dim_account a ON a.account_id = f.account_id
    WHERE f.scenario_id = 'Actual' AND a.account_type = 'Revenue'
    GROUP BY d.year, d.quarter
),
heads AS (
    SELECT d.year,
           d.quarter,
           AVG(h.headcount) AS avg_headcount
    FROM fact_headcount h
    JOIN dim_date d ON d.date_key = h.date_key
    GROUP BY d.year, d.quarter
)
SELECT r.year,
       r.quarter,
       r.revenue,
       ROUND(h.avg_headcount, 0)                                    AS avg_headcount,
       ROUND(r.revenue * 4.0 / NULLIF(h.avg_headcount, 0), 0)       AS annualised_revenue_per_employee
FROM revenue r
JOIN heads h ON h.year = r.year AND h.quarter = r.quarter
ORDER BY r.year, r.quarter;


-- ----------------------------------------------------------------------------
-- Q13. Operating margin: actual versus board target, latest twelve months
--      "Are we closing the gap to the margin plan?"
-- ----------------------------------------------------------------------------
SELECT p.month_key,
       p.operating_margin_pct,
       t.target_value                                        AS operating_margin_target,
       ROUND(p.operating_margin_pct - t.target_value, 1)     AS gap_pts
FROM vw_monthly_pnl p
JOIN kpi_target t ON t.month_key = p.month_key
WHERE t.kpi_code = 'operating_margin_pct'
ORDER BY p.month_key DESC
LIMIT 12;


-- ----------------------------------------------------------------------------
-- Q14. Full-year outlook from year-to-date run rate
--      "Where does the current fiscal year land if nothing changes?"
-- ----------------------------------------------------------------------------
WITH latest AS (
    SELECT MAX(year) AS year, MAX(month) AS last_month
    FROM vw_monthly_pnl
),
ytd AS (
    SELECT SUM(p.revenue)          AS revenue,
           SUM(p.operating_profit) AS operating_profit,
           COUNT(*)                AS months_booked
    FROM vw_monthly_pnl p
    CROSS JOIN latest l
    WHERE p.year = l.year AND p.month <= l.last_month
),
plan AS (
    SELECT SUM(revenue) AS budget_revenue
    FROM vw_monthly_budget b
    CROSS JOIN latest l
    WHERE b.year = l.year AND b.month <= l.last_month
)
SELECT ytd.months_booked,
       ytd.revenue                                              AS ytd_revenue,
       plan.budget_revenue                                      AS ytd_budget_revenue,
       ROUND(ytd.revenue * 100.0 / NULLIF(plan.budget_revenue, 0), 1) AS ytd_attainment_pct,
       ROUND(ytd.revenue * 12.0 / NULLIF(ytd.months_booked, 0), 0)    AS annualised_revenue,
       ROUND(ytd.operating_profit * 12.0 / NULLIF(ytd.months_booked, 0), 0) AS annualised_operating_profit
FROM ytd
CROSS JOIN plan;


-- ----------------------------------------------------------------------------
-- Q15. Data-quality gate
--      "Is the warehouse safe to publish?"
-- ----------------------------------------------------------------------------
SELECT 'fact rows'                AS check_name, CAST(COUNT(*) AS INTEGER) AS value FROM fact_financials
UNION ALL
SELECT 'duplicate fact keys', CAST(COUNT(*) AS INTEGER) FROM (
    SELECT date_key, region_id, segment_id, account_id, scenario_id
    FROM fact_financials
    GROUP BY date_key, region_id, segment_id, account_id, scenario_id
    HAVING COUNT(*) > 1
)
UNION ALL
SELECT 'orphan facts (date)', CAST(COUNT(*) AS INTEGER)
FROM fact_financials f
LEFT JOIN dim_date d ON d.date_key = f.date_key
WHERE d.date_key IS NULL
UNION ALL
SELECT 'orphan facts (account)', CAST(COUNT(*) AS INTEGER)
FROM fact_financials f
LEFT JOIN dim_account a ON a.account_id = f.account_id
WHERE a.account_id IS NULL
UNION ALL
SELECT 'months loaded', CAST(COUNT(DISTINCT year * 100 + month) AS INTEGER) FROM vw_monthly_pnl
UNION ALL
SELECT 'scenarios', CAST(COUNT(*) AS INTEGER) FROM dim_scenario
UNION ALL
SELECT 'target rows', CAST(COUNT(*) AS INTEGER) FROM kpi_target;
