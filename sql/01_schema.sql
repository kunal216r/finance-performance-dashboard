-- ============================================================================
-- Northwind Cloud | Financial Performance Warehouse
-- Star schema for revenue, cost of revenue, operating expense and targets.
-- Portable across SQLite, DuckDB and PostgreSQL (tested on SQLite).
-- ============================================================================

DROP VIEW  IF EXISTS vw_kpi_scorecard;
DROP VIEW  IF EXISTS vw_revenue_growth;
DROP VIEW  IF EXISTS vw_expense_mix;
DROP VIEW  IF EXISTS vw_segment_performance;
DROP VIEW  IF EXISTS vw_region_growth;
DROP VIEW  IF EXISTS vw_region_performance;
DROP VIEW  IF EXISTS vw_monthly_variance;
DROP VIEW  IF EXISTS vw_monthly_budget;
DROP VIEW  IF EXISTS vw_monthly_pnl;

DROP TABLE IF EXISTS fact_financials;
DROP TABLE IF EXISTS fact_headcount;
DROP TABLE IF EXISTS kpi_target;
DROP TABLE IF EXISTS dim_date;
DROP TABLE IF EXISTS dim_account;
DROP TABLE IF EXISTS dim_segment;
DROP TABLE IF EXISTS dim_region;
DROP TABLE IF EXISTS dim_scenario;

-- ----------------------------------------------------------------------------
-- Dimensions
-- ----------------------------------------------------------------------------

CREATE TABLE dim_date (
    date_key        INTEGER      NOT NULL PRIMARY KEY,   -- YYYYMMDD
    full_date       DATE         NOT NULL,
    year            INTEGER      NOT NULL,
    quarter         INTEGER      NOT NULL CHECK (quarter BETWEEN 1 AND 4),
    month           INTEGER      NOT NULL CHECK (month BETWEEN 1 AND 12),
    month_name      VARCHAR(12)  NOT NULL,
    month_short     VARCHAR(3)   NOT NULL,
    day             INTEGER      NOT NULL CHECK (day BETWEEN 1 AND 31),
    day_name        VARCHAR(9)   NOT NULL,
    is_month_end    INTEGER      NOT NULL DEFAULT 0,
    fiscal_year     INTEGER      NOT NULL,
    fiscal_quarter  INTEGER      NOT NULL
);

CREATE TABLE dim_region (
    region_id    VARCHAR(10)  NOT NULL PRIMARY KEY,
    region_name  VARCHAR(50)  NOT NULL,
    macro_region VARCHAR(30)  NOT NULL
);

CREATE TABLE dim_segment (
    segment_id    VARCHAR(10) NOT NULL PRIMARY KEY,
    segment_name  VARCHAR(50) NOT NULL,
    segment_tier  VARCHAR(20) NOT NULL
);

CREATE TABLE dim_account (
    account_id    VARCHAR(20) NOT NULL PRIMARY KEY,
    account_name  VARCHAR(60) NOT NULL,
    account_type  VARCHAR(10) NOT NULL CHECK (account_type IN ('Revenue', 'COGS', 'Opex')),
    account_group VARCHAR(40) NOT NULL,
    sort_order    INTEGER     NOT NULL
);

CREATE TABLE dim_scenario (
    scenario_id   VARCHAR(10) NOT NULL PRIMARY KEY,
    scenario_name VARCHAR(30) NOT NULL
);

-- ----------------------------------------------------------------------------
-- Facts
-- ----------------------------------------------------------------------------

CREATE TABLE fact_financials (
    date_key     INTEGER       NOT NULL REFERENCES dim_date (date_key),
    region_id    VARCHAR(10)   NOT NULL REFERENCES dim_region (region_id),
    segment_id   VARCHAR(10)   NOT NULL REFERENCES dim_segment (segment_id),
    account_id   VARCHAR(20)   NOT NULL REFERENCES dim_account (account_id),
    scenario_id  VARCHAR(10)   NOT NULL REFERENCES dim_scenario (scenario_id),
    amount       NUMERIC(14,2) NOT NULL CHECK (amount >= 0),
    PRIMARY KEY (date_key, region_id, segment_id, account_id, scenario_id)
);

CREATE TABLE fact_headcount (
    date_key   INTEGER     NOT NULL REFERENCES dim_date (date_key),
    region_id  VARCHAR(10) NOT NULL REFERENCES dim_region (region_id),
    headcount  INTEGER     NOT NULL CHECK (headcount >= 0),
    new_hires  INTEGER     NOT NULL DEFAULT 0,
    exits      INTEGER     NOT NULL DEFAULT 0,
    PRIMARY KEY (date_key, region_id)
);

-- Board-approved KPI targets, one row per KPI per month.
CREATE TABLE kpi_target (
    month_key     INTEGER      NOT NULL,                 -- YYYYMM
    kpi_code      VARCHAR(40)  NOT NULL,
    target_value  NUMERIC(10,2) NOT NULL,
    direction     VARCHAR(10)  NOT NULL CHECK (direction IN ('higher', 'lower')),
    PRIMARY KEY (month_key, kpi_code)
);

CREATE INDEX idx_fact_date     ON fact_financials (date_key);
CREATE INDEX idx_fact_account  ON fact_financials (account_id);
CREATE INDEX idx_fact_region   ON fact_financials (region_id);
CREATE INDEX idx_fact_segment  ON fact_financials (segment_id);
CREATE INDEX idx_fact_scenario ON fact_financials (scenario_id);
CREATE INDEX idx_headcount_region ON fact_headcount (region_id);
