"""Download the latest World Bank Commodity Price Data ("Pink Sheet") monthly file.

    python -m pipeline.fetch_worldbank

The World Bank publishes a new file early each month at a new address, so this script
reads the Commodity Markets page, finds the current "CMO-Historical-Data-Monthly.xlsx"
link and saves the file to data/raw/world_bank/. Runs automatically in the monthly
GitHub update.
"""
from __future__ import annotations

import re
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PAGE = "https://www.worldbank.org/en/research/commodity-markets"
TARGET = ROOT / "data" / "raw" / "world_bank" / "CMO-Historical-Data-Monthly.xlsx"
HEADERS = {"User-Agent": "Mozilla/5.0 (Petrolens open-data updater; +https://github.com/nikhil25mar/petrolens)"}


def get(url: str) -> bytes:
    with urllib.request.urlopen(urllib.request.Request(url, headers=HEADERS), timeout=60) as r:
        return r.read()


def main() -> int:
    html = get(PAGE).decode("utf-8", "replace")
    links = re.findall(r'href="([^"]*CMO-Historical-Data-Monthly\.xlsx)"', html)
    if not links:
        print("x Could not find the monthly data link on the World Bank page; keeping the existing file.")
        return 1
    url = links[0] if links[0].startswith("http") else "https://www.worldbank.org" + links[0]
    data = get(url)
    if not data.startswith(b"PK"):          # .xlsx files are zip archives
        print(f"x {url} did not return an Excel file; keeping the existing file.")
        return 1
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    TARGET.write_bytes(data)
    print(f"✓ World Bank prices: saved {len(data):,} bytes from {url}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
