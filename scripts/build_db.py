"""Build the SQLite warehouse from /sql and print a validation summary.

Usage:
    python scripts/build_db.py

Creates data/finance.db from 01_schema.sql, 02_seed.sql and 03_views.sql.
"""
from __future__ import annotations

import sqlite3
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SQL_DIR = ROOT / "sql"
DB_PATH = ROOT / "data" / "finance.db"


def run_script(conn: sqlite3.Connection, path: Path) -> None:
    print(f"  applying {path.name} ...")
    conn.executescript(path.read_text(encoding="utf-8"))


def show(conn: sqlite3.Connection, title: str, query: str) -> None:
    cur = conn.execute(query)
    cols = [d[0] for d in cur.description]
    rows = cur.fetchall()
    widths = [max(len(str(c)), *(len(f"{r[i]:,.2f}" if isinstance(r[i], float) else str(r[i])) for r in rows)) for i, c in enumerate(cols)]
    print(f"\n{title}")
    print("  " + " | ".join(str(c).ljust(w) for c, w in zip(cols, widths)))
    print("  " + "-+-".join("-" * w for w in widths))
    for r in rows:
        cells = [f"{v:,.2f}" if isinstance(v, float) else str(v) for v in r]
        print("  " + " | ".join(c.ljust(w) for c, w in zip(cells, widths)))


def main() -> None:
    DB_PATH.parent.mkdir(parents=True, exist_ok=True)
    if DB_PATH.exists():
        DB_PATH.unlink()
    print(f"Building {DB_PATH}")

    conn = sqlite3.connect(DB_PATH)
    conn.execute("PRAGMA foreign_keys = ON")
    for name in ("01_schema.sql", "02_seed.sql", "03_views.sql"):
        run_script(conn, SQL_DIR / name)
    conn.commit()

    # --- integrity checks -------------------------------------------------
    facts = conn.execute("SELECT COUNT(*) FROM fact_financials").fetchone()[0]
    months = conn.execute("SELECT COUNT(*) FROM vw_monthly_pnl").fetchone()[0]
    orphans = conn.execute(
        """
        SELECT COUNT(*) FROM fact_financials f
        LEFT JOIN dim_date    d ON d.date_key    = f.date_key
        LEFT JOIN dim_region  r ON r.region_id   = f.region_id
        LEFT JOIN dim_segment s ON s.segment_id  = f.segment_id
        LEFT JOIN dim_account a ON a.account_id  = f.account_id
        WHERE d.date_key IS NULL OR r.region_id IS NULL
           OR s.segment_id IS NULL OR a.account_id IS NULL
        """
    ).fetchone()[0]
    assert facts == 8400, f"unexpected fact count: {facts}"
    assert months == 35, f"unexpected month count: {months}"
    assert orphans == 0, f"orphan fact rows: {orphans}"
    print(f"  OK: {facts:,} facts, {months} months, 0 orphans")

    show(conn, "Latest month P&L (2026-11)", """
        SELECT month_key AS month, revenue, cogs, opex, operating_profit,
               gross_margin_pct AS gm_pct, operating_margin_pct AS om_pct,
               net_margin_pct AS nm_pct
        FROM vw_monthly_pnl ORDER BY month_key DESC LIMIT 1
    """)

    show(conn, "Trailing 12 months", """
        SELECT SUM(revenue) AS revenue, SUM(gross_profit) AS gross_profit,
               SUM(opex) AS opex, SUM(operating_profit) AS operating_profit,
               ROUND(SUM(gross_profit) * 100.0 / SUM(revenue), 1) AS gm_pct,
               ROUND(SUM(operating_profit) * 100.0 / SUM(revenue), 1) AS om_pct
        FROM vw_monthly_pnl WHERE month_key >= 202512
    """)

    show(conn, "Actual vs plan (last 6 months)", """
        SELECT month_key AS month, actual_revenue, budget_revenue,
               revenue_variance_pct AS rev_var_pct,
               actual_opex, budget_opex, opex_variance_pct AS opex_var_pct,
               revenue_attainment_pct AS attainment_pct
        FROM vw_monthly_variance ORDER BY month_key DESC LIMIT 6
    """)

    show(conn, "KPI scorecard (latest month)", """
        SELECT month_key, revenue_growth_yoy_pct AS growth_pct, growth_target,
               gross_margin_pct AS gm_pct, gm_target,
               operating_margin_pct AS om_pct, om_target,
               rule_of_40, r40_target
        FROM vw_kpi_scorecard
    """)

    show(conn, "Region performance", """
        SELECT region_name, revenue, gross_margin_pct AS gm_pct,
               operating_margin_pct AS om_pct, revenue_share_pct AS share_pct,
               arr_per_employee
        FROM vw_region_performance ORDER BY revenue DESC
    """)

    show(conn, "Top expenses", """
        SELECT account_name, account_type, amount, share_of_expenses_pct AS share_pct
        FROM vw_expense_mix ORDER BY expense_rank LIMIT 6
    """)

    conn.close()
    print(f"\nDone. Database ready at {DB_PATH.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
