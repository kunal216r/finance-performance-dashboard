-- ============================================================================
-- Analytical views
-- Assumption: effective tax rate of 22% applied to positive operating profit.
-- All percentages are expressed 0-100 (not fractions) for BI friendliness.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Monthly P&L (Actual)
-- ----------------------------------------------------------------------------
CREATE VIEW vw_monthly_pnl AS
WITH base AS (
    SELECT d.year,
           d.month,
           MIN(d.date_key) AS month_start_key,
           a.account_type,
           SUM(f.amount)   AS amount
    FROM fact_financials f
    JOIN dim_date d     ON d.date_key = f.date_key
    JOIN dim_account a  ON a.account_id = f.account_id
    WHERE f.scenario_id = 'Actual'
    GROUP BY d.year, d.month, a.account_type
),
pivoted AS (
    SELECT year,
           month,
           month_start_key,
           SUM(CASE WHEN account_type = 'Revenue' THEN amount ELSE 0 END) AS revenue,
           SUM(CASE WHEN account_type = 'COGS'    THEN amount ELSE 0 END) AS cogs,
           SUM(CASE WHEN account_type = 'Opex'    THEN amount ELSE 0 END) AS opex
    FROM base
    GROUP BY year, month, month_start_key
),
calc AS (
    SELECT year,
           month,
           month_start_key,
           revenue,
           cogs,
           opex,
           revenue - cogs        AS gross_profit,
           revenue - cogs - opex AS operating_profit
    FROM pivoted
)
SELECT year,
       month,
       year * 100 + month AS month_key,
       month_start_key,
       revenue,
       cogs,
       gross_profit,
       ROUND(CAST(gross_profit * 100.0 / NULLIF(revenue, 0) AS NUMERIC), 1)     AS gross_margin_pct,
       opex,
       operating_profit,
       ROUND(CAST(operating_profit * 100.0 / NULLIF(revenue, 0) AS NUMERIC), 1) AS operating_margin_pct,
       CASE WHEN operating_profit > 0
            THEN ROUND(operating_profit * 0.78, 2)
            ELSE operating_profit END                                             AS net_profit,
       ROUND(CAST((CASE WHEN operating_profit > 0
                        THEN operating_profit * 0.78
                        ELSE operating_profit END) * 100.0 / NULLIF(revenue, 0) AS NUMERIC), 1) AS net_margin_pct,
       ROUND(CAST(opex * 100.0 / NULLIF(revenue, 0) AS NUMERIC), 1)               AS opex_ratio_pct
FROM calc;

-- ----------------------------------------------------------------------------
-- 2. Monthly P&L (Plan / Budget)
-- ----------------------------------------------------------------------------
CREATE VIEW vw_monthly_budget AS
WITH base AS (
    SELECT d.year,
           d.month,
           MIN(d.date_key) AS month_start_key,
           a.account_type,
           SUM(f.amount)   AS amount
    FROM fact_financials f
    JOIN dim_date d     ON d.date_key = f.date_key
    JOIN dim_account a  ON a.account_id = f.account_id
    WHERE f.scenario_id = 'Budget'
    GROUP BY d.year, d.month, a.account_type
),
pivoted AS (
    SELECT year,
           month,
           month_start_key,
           SUM(CASE WHEN account_type = 'Revenue' THEN amount ELSE 0 END) AS revenue,
           SUM(CASE WHEN account_type = 'COGS'    THEN amount ELSE 0 END) AS cogs,
           SUM(CASE WHEN account_type = 'Opex'    THEN amount ELSE 0 END) AS opex
    FROM base
    GROUP BY year, month, month_start_key
),
calc AS (
    SELECT year, month, month_start_key, revenue, cogs, opex,
           revenue - cogs        AS gross_profit,
           revenue - cogs - opex AS operating_profit
    FROM pivoted
)
SELECT year,
       month,
       year * 100 + month AS month_key,
       month_start_key,
       revenue,
       cogs,
       gross_profit,
       ROUND(CAST(gross_profit * 100.0 / NULLIF(revenue, 0) AS NUMERIC), 1)     AS gross_margin_pct,
       opex,
       operating_profit,
       ROUND(CAST(operating_profit * 100.0 / NULLIF(revenue, 0) AS NUMERIC), 1) AS operating_margin_pct,
       CASE WHEN operating_profit > 0
            THEN ROUND(operating_profit * 0.78, 2)
            ELSE operating_profit END                                             AS net_profit,
       ROUND(CAST((CASE WHEN operating_profit > 0
                        THEN operating_profit * 0.78
                        ELSE operating_profit END) * 100.0 / NULLIF(revenue, 0) AS NUMERIC), 1) AS net_margin_pct
FROM calc;

-- ----------------------------------------------------------------------------
-- 3. Actual vs plan variance (monthly)
-- ----------------------------------------------------------------------------
CREATE VIEW vw_monthly_variance AS
SELECT a.month_key,
       a.year,
       a.month,
       a.revenue                                  AS actual_revenue,
       b.revenue                                  AS budget_revenue,
       a.revenue - b.revenue                      AS revenue_variance,
       ROUND(CAST((a.revenue - b.revenue) * 100.0 / NULLIF(b.revenue, 0) AS NUMERIC), 1)   AS revenue_variance_pct,
       a.gross_profit                             AS actual_gross_profit,
       b.gross_profit                             AS budget_gross_profit,
       a.gross_profit - b.gross_profit            AS gross_profit_variance,
       a.opex                                     AS actual_opex,
       b.opex                                     AS budget_opex,
       a.opex - b.opex                            AS opex_variance,
       ROUND(CAST((a.opex - b.opex) * 100.0 / NULLIF(b.opex, 0) AS NUMERIC), 1)           AS opex_variance_pct,
       a.operating_profit                         AS actual_operating_profit,
       b.operating_profit                         AS budget_operating_profit,
       a.operating_profit - b.operating_profit    AS operating_profit_variance,
       ROUND(CAST((a.operating_profit - b.operating_profit) * 100.0
                  / NULLIF(b.operating_profit, 0) AS NUMERIC), 1)                          AS operating_profit_variance_pct,
       ROUND(CAST(a.revenue * 100.0 / NULLIF(b.revenue, 0) AS NUMERIC), 1)                 AS revenue_attainment_pct
FROM vw_monthly_pnl a
JOIN vw_monthly_budget b ON b.month_key = a.month_key;

-- ----------------------------------------------------------------------------
-- 4. Revenue growth (MoM, YoY, rolling 3-month average)
-- ----------------------------------------------------------------------------
CREATE VIEW vw_revenue_growth AS
WITH lagged AS (
    SELECT month_key,
           year,
           month,
           revenue,
           LAG(revenue) OVER (ORDER BY month_key) AS prev_month_revenue,
           LAG(revenue, 12) OVER (ORDER BY month_key) AS prev_year_revenue,
           AVG(revenue) OVER (ORDER BY month_key ROWS BETWEEN 2 PRECEDING AND CURRENT ROW) AS rolling_3m_avg_revenue
    FROM vw_monthly_pnl
)
SELECT month_key,
       year,
       month,
       revenue,
       prev_month_revenue,
       ROUND(CAST((revenue - prev_month_revenue) * 100.0 / NULLIF(prev_month_revenue, 0) AS NUMERIC), 1) AS revenue_mom_pct,
       prev_year_revenue,
       ROUND(CAST((revenue - prev_year_revenue) * 100.0 / NULLIF(prev_year_revenue, 0) AS NUMERIC), 1)    AS revenue_yoy_pct,
       ROUND(CAST(rolling_3m_avg_revenue AS NUMERIC), 0)                                                   AS rolling_3m_avg_revenue
FROM lagged;

-- ----------------------------------------------------------------------------
-- 5. Region performance (all-time actuals)
-- ----------------------------------------------------------------------------
CREATE VIEW vw_region_performance AS
WITH base AS (
    SELECT r.region_id,
           r.region_name,
           COUNT(DISTINCT f.date_key) AS month_count,
           SUM(CASE WHEN a.account_type = 'Revenue' THEN f.amount ELSE 0 END) AS revenue,
           SUM(CASE WHEN a.account_type = 'COGS'    THEN f.amount ELSE 0 END) AS cogs,
           SUM(CASE WHEN a.account_type = 'Opex'    THEN f.amount ELSE 0 END) AS opex
    FROM fact_financials f
    JOIN dim_account a ON a.account_id = f.account_id
    JOIN dim_region r  ON r.region_id = f.region_id
    WHERE f.scenario_id = 'Actual'
    GROUP BY r.region_id, r.region_name
),
headcount AS (
    SELECT region_id, AVG(headcount) AS avg_headcount
    FROM fact_headcount
    GROUP BY region_id
),
calc AS (
    SELECT b.*,
           b.revenue - b.cogs        AS gross_profit,
           b.revenue - b.cogs - b.opex AS operating_profit,
           h.avg_headcount
    FROM base b
    LEFT JOIN headcount h ON h.region_id = b.region_id
)
SELECT region_id,
       region_name,
       month_count,
       revenue,
       cogs,
       gross_profit,
       opex,
       operating_profit,
       ROUND(CAST(gross_profit * 100.0 / NULLIF(revenue, 0) AS NUMERIC), 1)     AS gross_margin_pct,
       ROUND(CAST(operating_profit * 100.0 / NULLIF(revenue, 0) AS NUMERIC), 1) AS operating_margin_pct,
       ROUND(CAST(revenue * 100.0 / SUM(revenue) OVER () AS NUMERIC), 1)         AS revenue_share_pct,
       ROUND(avg_headcount, 0)                                                   AS avg_headcount,
       ROUND((revenue / NULLIF(month_count, 0)) * 12.0 / NULLIF(avg_headcount, 0), 0) AS arr_per_employee
FROM calc;

-- ----------------------------------------------------------------------------
-- 6. Region revenue growth (monthly YoY)
-- ----------------------------------------------------------------------------
CREATE VIEW vw_region_growth AS
WITH monthly AS (
    SELECT d.year,
           d.month,
           d.year * 100 + d.month AS month_key,
           r.region_id,
           r.region_name,
           SUM(f.amount) AS revenue
    FROM fact_financials f
    JOIN dim_date d    ON d.date_key = f.date_key
    JOIN dim_account a ON a.account_id = f.account_id
    JOIN dim_region r  ON r.region_id = f.region_id
    WHERE f.scenario_id = 'Actual' AND a.account_type = 'Revenue'
    GROUP BY d.year, d.month, r.region_id, r.region_name
),
lagged AS (
    SELECT *,
           LAG(revenue, 12) OVER (PARTITION BY region_id ORDER BY month_key) AS revenue_py
    FROM monthly
)
SELECT month_key,
       year,
       month,
       region_id,
       region_name,
       revenue,
       revenue_py,
       ROUND(CAST((revenue - revenue_py) * 100.0 / NULLIF(revenue_py, 0) AS NUMERIC), 1) AS revenue_yoy_pct
FROM lagged;

-- ----------------------------------------------------------------------------
-- 7. Segment performance (all-time actuals)
-- ----------------------------------------------------------------------------
CREATE VIEW vw_segment_performance AS
WITH base AS (
    SELECT s.segment_id,
           s.segment_name,
           SUM(CASE WHEN a.account_type = 'Revenue' THEN f.amount ELSE 0 END) AS revenue,
           SUM(CASE WHEN a.account_type = 'COGS'    THEN f.amount ELSE 0 END) AS cogs,
           SUM(CASE WHEN a.account_type = 'Opex'    THEN f.amount ELSE 0 END) AS opex
    FROM fact_financials f
    JOIN dim_account a ON a.account_id = f.account_id
    JOIN dim_segment s ON s.segment_id = f.segment_id
    WHERE f.scenario_id = 'Actual'
    GROUP BY s.segment_id, s.segment_name
),
calc AS (
    SELECT *,
           revenue - cogs        AS gross_profit,
           revenue - cogs - opex AS operating_profit
    FROM base
)
SELECT segment_id,
       segment_name,
       revenue,
       cogs,
       gross_profit,
       opex,
       operating_profit,
       ROUND(CAST(gross_profit * 100.0 / NULLIF(revenue, 0) AS NUMERIC), 1)     AS gross_margin_pct,
       ROUND(CAST(operating_profit * 100.0 / NULLIF(revenue, 0) AS NUMERIC), 1) AS operating_margin_pct,
       ROUND(CAST(revenue * 100.0 / SUM(revenue) OVER () AS NUMERIC), 1)         AS revenue_share_pct
FROM calc;

-- ----------------------------------------------------------------------------
-- 8. Expense mix (all-time actuals, COGS + Opex by account)
-- ----------------------------------------------------------------------------
CREATE VIEW vw_expense_mix AS
WITH base AS (
    SELECT a.account_id,
           a.account_name,
           a.account_type,
           a.account_group,
           SUM(f.amount) AS amount
    FROM fact_financials f
    JOIN dim_account a ON a.account_id = f.account_id
    WHERE f.scenario_id = 'Actual'
      AND a.account_type IN ('COGS', 'Opex')
    GROUP BY a.account_id, a.account_name, a.account_type, a.account_group
)
SELECT account_id,
       account_name,
       account_type,
       account_group,
       amount,
       ROUND(CAST(amount * 100.0 / SUM(amount) OVER () AS NUMERIC), 1) AS share_of_expenses_pct,
       RANK() OVER (ORDER BY amount DESC)                              AS expense_rank
FROM base;

-- ----------------------------------------------------------------------------
-- 9. Latest-month KPI scorecard vs board targets
-- ----------------------------------------------------------------------------
CREATE VIEW vw_kpi_scorecard AS
WITH latest AS (
    SELECT *
    FROM vw_monthly_pnl
    WHERE month_key = (SELECT MAX(month_key) FROM vw_monthly_pnl)
),
prior_year AS (
    SELECT p.revenue AS revenue_py
    FROM vw_monthly_pnl p
    JOIN latest l ON p.year = l.year - 1 AND p.month = l.month
),
targets AS (
    SELECT MAX(CASE WHEN kpi_code = 'gross_margin_pct'      THEN target_value END) AS gm_target,
           MAX(CASE WHEN kpi_code = 'operating_margin_pct'  THEN target_value END) AS om_target,
           MAX(CASE WHEN kpi_code = 'net_margin_pct'        THEN target_value END) AS nm_target,
           MAX(CASE WHEN kpi_code = 'opex_ratio_pct'        THEN target_value END) AS opex_target,
           MAX(CASE WHEN kpi_code = 'revenue_growth_yoy_pct' THEN target_value END) AS growth_target,
           MAX(CASE WHEN kpi_code = 'rule_of_40'            THEN target_value END) AS r40_target
    FROM kpi_target
    WHERE month_key = (SELECT MAX(month_key) FROM kpi_target)
),
base AS (
    SELECT l.month_key,
           l.revenue,
           l.gross_margin_pct,
           l.operating_margin_pct,
           l.net_margin_pct,
           l.opex_ratio_pct,
           ROUND(CAST((l.revenue - p.revenue_py) * 100.0 / NULLIF(p.revenue_py, 0) AS NUMERIC), 1) AS revenue_growth_yoy_pct,
           t.gm_target,
           t.om_target,
           t.nm_target,
           t.opex_target,
           t.growth_target,
           t.r40_target
    FROM latest l
    LEFT JOIN prior_year p ON 1 = 1
    CROSS JOIN targets t
)
SELECT month_key,
       revenue,
       revenue_growth_yoy_pct,
       growth_target,
       CASE WHEN revenue_growth_yoy_pct >= growth_target        THEN 'On track'
            WHEN revenue_growth_yoy_pct >= growth_target - 2.0  THEN 'At risk'
            ELSE 'Off track' END AS revenue_growth_status,
       gross_margin_pct,
       gm_target,
       CASE WHEN gross_margin_pct >= gm_target        THEN 'On track'
            WHEN gross_margin_pct >= gm_target - 1.0  THEN 'At risk'
            ELSE 'Off track' END AS gross_margin_status,
       operating_margin_pct,
       om_target,
       CASE WHEN operating_margin_pct >= om_target        THEN 'On track'
            WHEN operating_margin_pct >= om_target - 1.0  THEN 'At risk'
            ELSE 'Off track' END AS operating_margin_status,
       net_margin_pct,
       nm_target,
       CASE WHEN net_margin_pct >= nm_target        THEN 'On track'
            WHEN net_margin_pct >= nm_target - 1.0  THEN 'At risk'
            ELSE 'Off track' END AS net_margin_status,
       opex_ratio_pct,
       opex_target,
       CASE WHEN opex_ratio_pct <= opex_target        THEN 'On track'
            WHEN opex_ratio_pct <= opex_target + 1.0  THEN 'At risk'
            ELSE 'Off track' END AS opex_ratio_status,
       ROUND(revenue_growth_yoy_pct + operating_margin_pct, 1) AS rule_of_40,
       r40_target,
       CASE WHEN revenue_growth_yoy_pct + operating_margin_pct >= r40_target        THEN 'On track'
            WHEN revenue_growth_yoy_pct + operating_margin_pct >= r40_target - 2.0  THEN 'At risk'
            ELSE 'Off track' END AS rule_of_40_status
FROM base;
