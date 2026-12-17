"""Tests for the parsers. Run with:  python -m pytest"""
from pathlib import Path

import pandas as pd
import pytest

from pipeline.parsers import (
    _fy_start, _month_key, apply_series_map, clean_label, file_order,
    parse_manual_csv, parse_ppac_fy_table, ParseError,
)
from pipeline.sample import generate


@pytest.mark.parametrize("text,year", [
    ("2025-26", 2025), ("2025-2026", 2025), ("1998-99", 1998), ("FY 2010/11", 2010),
    ("Period : April-26 to Nov-26", 2026), ("2026-27 (P)", 2026), ("Monthwise", None),
])
def test_financial_year(text, year):
    assert _fy_start(text) == year


def test_month_headings():
    assert _month_key("APR") == "april"
    assert _month_key("SEPT") == "september"
    assert _month_key(pd.Timestamp("2025-07-01")) == "july"
    assert _month_key("TOTAL") is None


def test_clean_label():
    assert clean_label("  TOTAL,\n") == "TOTAL"
    assert clean_label("Numaligarh Refinery\n  Ltd.") == "Numaligarh Refinery Ltd."


def test_series_map_sums_and_drops():
    df = pd.DataFrame({"month": ["2025-04"] * 4, "series": ["MS-VI", "MS Others", "REFINERIES", "LPG"],
                       "value": [10.0, 2.0, 99.0, 5.0]})
    out, unmapped = apply_series_map(df, {"series_map": {"^(REFINERIES)$": None, "^MS": "MS (Petrol)"}})
    assert dict(zip(out.series, out.value)) == {"MS (Petrol)": 12.0, "LPG": 5.0}
    assert unmapped == ["LPG"]


def test_file_order_uses_ppac_timestamp(tmp_path):
    old = tmp_path / "1788266304_PT_crude_processing_H.xls"
    new = tmp_path / "1797314033_PT_crude_processing_current.xls"
    for f in (new, old):
        f.write_text("x")
    assert sorted([new, old], key=file_order) == [old, new]


def test_sample_files_parse_both_layouts(tmp_path):
    root = generate(tmp_path)
    crude = parse_ppac_fy_table(root / "raw" / "crude_oil_prices",
                                {"title": "Crude", "default_series": "Indian Basket"})
    assert set(crude.series) == {"Indian Basket"}
    cons = parse_ppac_fy_table(root / "raw" / "petroleum_consumption",
                               {"title": "Consumption", "drop_rows": ["Total"]})
    assert "Total" not in set(cons.series) and "LPG" in set(cons.series)
    assert cons.month.min() == "2023-04"


def test_empty_manual_csv_is_an_error(tmp_path):
    f = tmp_path / "x.csv"
    f.write_text("month,series,value\n")
    with pytest.raises(ParseError):
        parse_manual_csv(f, {})


REAL = Path(__file__).resolve().parent.parent / "data" / "raw" / "crude_processing"


@pytest.mark.skipif(not any(REAL.glob("*.xls*")), reason="real PPAC files not present")
def test_real_crude_processing_matches_ppac_grand_total():
    """April 2025: PPAC's grand total is 21,863.5 thousand tonnes."""
    import yaml
    cfg = next(d for d in yaml.safe_load((REAL.parents[2] / "config" / "datasets.yaml").read_text())["datasets"]
               if d["id"] == "crude_processing")
    df = parse_ppac_fy_table(REAL, cfg)
    assert df[df.month == "2025-04"].value.sum() == pytest.approx(21863.5, abs=0.1)


def test_worldbank_monthly_real_file():
    """The World Bank Pink Sheet file: header row of names, units row, '1960M01' month labels, '…' for missing."""
    from pipeline.parsers import parse_worldbank_monthly
    root = Path(__file__).resolve().parent.parent
    cfg = {"id": "global_crude_benchmarks", "columns": {"Crude oil, Brent": "Brent", "Crude oil, WTI": "WTI"}}
    df = parse_worldbank_monthly(root / "data" / "raw" / "world_bank", cfg)
    v = df.set_index(["month", "series"])["value"]
    assert v[("2008-07", "Brent")] == 133.9
    assert v[("2020-04", "WTI")] == 16.5
    assert ("1981-12", "WTI") not in v.index      # WTI starts in 1982; '…' is dropped
    assert df["month"].min() == "1960-01"


def test_worldbank_missing_column(tmp_path):
    from openpyxl import Workbook
    from pipeline.parsers import parse_worldbank_monthly, ParseError
    wb = Workbook(); ws = wb.active; ws.title = "Monthly Prices"
    ws.append([None, "Crude oil, Brent"]); ws.append([None, "($/bbl)"]); ws.append(["2026M01", 66.8])
    wb.save(tmp_path / "CMO-Historical-Data-Monthly.xlsx")
    with pytest.raises(ParseError):
        parse_worldbank_monthly(tmp_path, {"columns": {"Crude oil, Brent": "Brent", "Crude oil, Dubai": "Dubai"}})
