"""Rebuild corpus_seed/supreme_court_cases.jsonl.gz, the list Advocate Studio
checks case citations against. Run it by hand, about once a month:

    pip install pandas pyarrow
    python scripts/build_case_index.py

Source: Indian Supreme Court Judgments, Registry of Open Data on AWS, taken from
the court's own reports site (scr.sci.gov.in). Licence CC BY 4.0: keep the credit.
The server loads the new list by itself, because VERSION inside it has changed.
"""
import gzip
import io
import json
import sys
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

import pandas as pd

BASE = "https://indian-supreme-court-judgments.s3.ap-south-1.amazonaws.com/metadata/parquet/year={}/metadata.parquet"
OUT = Path(__file__).parents[1] / "corpus_seed" / "supreme_court_cases.jsonl.gz"
COLUMNS = ["title", "petitioner", "respondent", "citation", "case_id", "decision_date", "judge", "path"]


def fetch(year: int) -> pd.DataFrame:
    with urllib.request.urlopen(BASE.format(year), timeout=120) as r:
        return pd.read_parquet(io.BytesIO(r.read()), columns=COLUMNS).assign(part=year)


def main() -> None:
    today = date.today()
    with ThreadPoolExecutor(8) as pool:
        rows = pd.concat(pool.map(fetch, range(1950, today.year + 1)), ignore_index=True).fillna("")
    decided = pd.to_datetime(rows.decision_date, format="%d-%m-%Y", errors="coerce")
    rows["iso"] = decided.dt.strftime("%Y-%m-%d").fillna("")
    cases: dict[str, dict] = {}
    for r in rows.sort_values(["part", "path"]).itertuples():
        # A judgment reported in the year after it was given is listed under both years.
        case = cases.setdefault(r.path, {"_id": r.path, "years": []})
        left, _, right = f"{r.title} ".partition(" versus ")
        case.update(petitioner=" ".join(left.split()),
                    respondent=" ".join((right if right.strip() else r.respondent).split()),
                    scr=r.citation, neutral=r.case_id, date=r.iso, judges=r.judge)
        case["years"].append(r.part)
    if len(cases) < 38_000:
        sys.exit(f"Only {len(cases)} cases. The source looks incomplete, so nothing was written.")
    head = {"version": today.isoformat(), "count": len(cases), "last_decided": max(c["date"] for c in cases.values())}
    with gzip.GzipFile(OUT, "wb", 9, mtime=0) as f:
        for row in [head, *cases.values()]:
            f.write((json.dumps(row, ensure_ascii=False, separators=(",", ":")) + "\n").encode())
    print(head, f"{OUT.stat().st_size / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
