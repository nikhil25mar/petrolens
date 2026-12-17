"""OPTIONAL: download PPAC 'Historical Report' files automatically.

PPAC loads its tables with JavaScript and starts downloads from script-driven
buttons, so a plain HTTP request is not enough. This script drives a headless
browser (Playwright) to click the buttons for you.

    pip install playwright && python -m playwright install chromium
    python -m pipeline.fetch_ppac                 # all PPAC datasets
    python -m pipeline.fetch_ppac crude_oil_prices

NOTE: written against the page layout seen in Dec 2026 but not yet tested
against the live site. If PPAC changes its page, the manual route always
works: click "Download Historical Report" and save the file into
data/raw/<dataset id>/.
"""
from __future__ import annotations

import sys
from datetime import date
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
BUTTON_TEXT = "Download Historical Report"


def fetch(dataset_ids: list[str] | None = None) -> int:
    from playwright.sync_api import sync_playwright, TimeoutError as PWTimeout

    config = yaml.safe_load((ROOT / "config" / "datasets.yaml").read_text(encoding="utf-8"))
    targets = [d for d in config["datasets"]
               if d["parser"] == "ppac_fy_table" and (not dataset_ids or d["id"] in dataset_ids)]
    failures = 0
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        page = browser.new_page(accept_downloads=True)
        for d in targets:
            out_dir = ROOT / "data" / "raw" / d["id"]
            out_dir.mkdir(parents=True, exist_ok=True)
            try:
                page.goto(d["source_url"], wait_until="networkidle", timeout=60_000)
                with page.expect_download(timeout=60_000) as info:
                    page.get_by_text(BUTTON_TEXT, exact=False).first.click()
                download = info.value
                suffix = Path(download.suggested_filename).suffix or ".xlsx"
                target = out_dir / f"ppac_{date.today():%Y%m%d}{suffix}"
                download.save_as(target)
                print(f"  ✓ {d['id']}: saved {target.relative_to(ROOT)}")
            except PWTimeout:
                failures += 1
                print(f"  x {d['id']}: no download started - download it by hand from {d['source_url']}")
        browser.close()
    return failures


if __name__ == "__main__":
    raise SystemExit(1 if fetch(sys.argv[1:] or None) else 0)
