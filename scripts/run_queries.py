"""Run the analytics query pack against the SQLite warehouse.

Usage
-----
    python scripts/run_queries.py            # first 12 rows per query
    python scripts/run_queries.py --full     # every row
    python scripts/run_queries.py --file sql/04_analytics_queries.sql

The script splits the .sql file on top-level semicolons, keeps the nearest
"-- Qn." comment as a label, prints a compact result table and exits non-zero
on the first failing statement. stdlib only; no dependencies to install.
"""

from __future__ import annotations

import argparse
import re
import sqlite3
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEFAULT_DB = ROOT / "data" / "finance.db"
DEFAULT_SQL = ROOT / "sql" / "04_analytics_queries.sql"

LABEL_RE = re.compile(r"--\s*(Q\d+\..*)")
MAX_COL = 26


def split_statements(sql: str) -> list[str]:
    """Split on semicolons that are not inside a single-quoted string."""
    out, buf, in_str = [], [], False
    i = 0
    while i < len(sql):
        ch = sql[i]
        if ch == "'":
            if in_str and i + 1 < len(sql) and sql[i + 1] == "'":
                buf.extend((ch, ch))
                i += 2
                continue
            in_str = not in_str
        if ch == ";" and not in_str:
            out.append("".join(buf))
            buf = []
        else:
            buf.append(ch)
        i += 1
    tail = "".join(buf).strip()
    if tail:
        out.append(tail)
    return out


def label_for(stmt: str) -> str:
    matches = LABEL_RE.findall(stmt)
    return matches[-1].strip() if matches else "query"


def format_table(rows: list[sqlite3.Row], headers: list[str], limit: int) -> str:
    shown = rows[:limit]
    cells = [[("" if r[h] is None else str(r[h])) for h in headers] for r in shown]
    widths = []
    for idx, h in enumerate(headers):
        width = max([len(h)] + [len(c[idx]) for c in cells])
        widths.append(min(width, MAX_COL))

    def line(values: list[str]) -> str:
        return "  ".join(v[:w].ljust(w) for v, w in zip(values, widths))

    sep = "  ".join("-" * w for w in widths)
    body = [line([h for h in headers]), sep]
    body.extend(line(c) for c in cells)
    if len(rows) > len(shown):
        body.append(f"... {len(rows) - len(shown)} more rows (use --full)")
    return "\n".join(body)


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--db", type=Path, default=DEFAULT_DB)
    parser.add_argument("--file", type=Path, default=DEFAULT_SQL)
    parser.add_argument("--full", action="store_true", help="print every row")
    args = parser.parse_args()

    if not args.db.exists():
        print(f"Warehouse not found: {args.db}")
        print("Build it first:  python scripts/build_db.py")
        return 1

    sql = args.file.read_text(encoding="utf-8")
    statements = [s for s in split_statements(sql) if s.strip()]

    con = sqlite3.connect(args.db)
    con.row_factory = sqlite3.Row
    cur = con.cursor()

    limit = 10_000 if args.full else 12
    ran = 0
    for stmt in statements:
        label = label_for(stmt)
        try:
            cur.execute(stmt)
            rows = cur.fetchall()
        except sqlite3.Error as exc:
            print(f"\nFAILED {label}\n{exc}")
            return 1
        ran += 1
        headers = [d[0] for d in cur.description] if cur.description else []
        print(f"\n=== {label}")
        if not rows:
            print("(no rows)")
        else:
            print(format_table(rows, headers, limit))

    print(f"\nExecuted {ran} statements from {args.file.name}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
