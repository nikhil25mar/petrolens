"""Parsers that turn raw source files into one standard long table.

Every parser returns a DataFrame with exactly these columns:
    month   - "YYYY-MM"
    series  - name of the line on the chart (product, sector, price type...)
    value   - float
"""
from __future__ import annotations

import re
from pathlib import Path

import pandas as pd

STANDARD_COLUMNS = ["month", "series", "value"]

# Indian financial year runs April -> March.
FY_MONTHS = ["april", "may", "june", "july", "august", "september",
             "october", "november", "december", "january", "february", "march"]
MONTH_NUM = {m: i for i, m in zip([4, 5, 6, 7, 8, 9, 10, 11, 12, 1, 2, 3], FY_MONTHS)}
FY_PATTERN = re.compile(r"((?:19|20)\d{2})\s*[-–/]\s*(\d{2,4})")


class ParseError(Exception):
    pass


def _month_key(cell) -> str | None:
    """Map a header cell like 'April', 'Apr', 'SEPT' or a date (2025-04-01) to a month name."""
    if cell is None or (isinstance(cell, float) and pd.isna(cell)):
        return None
    if hasattr(cell, "month") and hasattr(cell, "year"):      # real dates used as headings
        return next(m for m, n in MONTH_NUM.items() if n == cell.month)
    text = str(cell).strip().lower()
    for m in FY_MONTHS:
        if text.startswith(m[:3]):
            return m
    return None


SHORT_FY_PATTERN = re.compile(r"\bApr[a-z]*[\s'’-]*(\d{2})\b", re.I)   # "April-26 to Nov-26"


def _fy_start(text) -> int | None:
    """'2025-26', '2025-2026', 'FY 2025/26', 'April-26 to Nov-26' -> start year."""
    if text is None:
        return None
    match = FY_PATTERN.search(str(text))
    if match:
        return int(match.group(1))
    match = SHORT_FY_PATTERN.search(str(text))
    return 2000 + int(match.group(1)) if match else None


PPAC_STAMP = re.compile(r"(?:^|[_-])(1[5-9]\d{8})_")


def file_order(path: Path) -> tuple:
    """Order source files oldest first, so newer releases overwrite older ones.
    PPAC file names start with an upload timestamp (e.g. 1797487188_...), which
    survives git checkouts; file modification time is only a fallback."""
    match = PPAC_STAMP.search(path.name)
    return (int(match.group(1)) if match else int(path.stat().st_mtime), path.name)


def _to_number(cell) -> float | None:
    if cell is None:
        return None
    if isinstance(cell, (int, float)):
        return None if pd.isna(cell) else float(cell)
    text = str(cell).replace(",", "").replace("*", "").strip()
    if text in {"", "-", "--", "NA", "N.A.", "n.a."}:
        return None
    try:
        return float(text)
    except ValueError:
        return None


def _read_any(path: Path) -> dict[str, pd.DataFrame]:
    """Read every sheet of an Excel file (or a CSV) with no header row assumed."""
    if path.suffix.lower() == ".csv":
        return {path.stem: pd.read_csv(path, header=None, dtype=object)}
    return pd.read_excel(path, sheet_name=None, header=None, dtype=object)


def _find_header_row(grid: pd.DataFrame) -> tuple[int, dict[int, str]] | None:
    """Find the row that holds the month names. Returns (row index, {col: month})."""
    for r in range(min(len(grid), 40)):
        months = {c: _month_key(v) for c, v in grid.iloc[r].items()}
        months = {c: m for c, m in months.items() if m}
        if len(set(months.values())) >= 10:
            return r, months
    return None


def clean_label(text) -> str:
    """Tidy a row label: collapse spaces and line breaks, drop trailing ':' ',' '*'."""
    return re.sub(r"\s+", " ", str(text)).strip().rstrip(":,*").strip()


def apply_series_map(df: pd.DataFrame, cfg: dict) -> tuple[pd.DataFrame, list[str]]:
    """Rename series using cfg['series_map'] (regex -> name) and add up rows that map
    to the same name (e.g. 'MS-VI' + 'MS Others' -> 'MS (Petrol)').
    A name of null drops the row. Returns the new frame and any unmapped labels."""
    rules = [(re.compile(pat, re.I), name) for pat, name in (cfg.get("series_map") or {}).items()]
    if not rules:
        return df, []
    unmapped, mapping = set(), {}
    for label in df["series"].unique():
        for rx, name in rules:
            if rx.search(label):
                mapping[label] = name
                break
        else:
            mapping[label] = label
            unmapped.add(label)
    df = df.assign(series=df["series"].map(mapping)).dropna(subset=["series"])
    df = df.groupby(["month", "series"], as_index=False)["value"].sum()
    return df[STANDARD_COLUMNS], sorted(unmapped)


def parse_ppac_fy_table(raw_dir: Path, cfg: dict) -> pd.DataFrame:
    """Parse PPAC 'Historical Report' tables laid out by financial year.

    Handles the two layouts PPAC uses:
      A) one row per series, months across, one FY per sheet/file
         (e.g. Products | April ... March | Total)
      B) one row per financial year, months across
         (e.g. Year | April ... March) -> series = cfg['default_series']
    """
    files = sorted(
        [p for p in raw_dir.glob("*") if p.suffix.lower() in {".xlsx", ".xls", ".csv"}],
        key=file_order,
    )
    if not files:
        raise ParseError(f"No .xlsx/.xls/.csv files found in {raw_dir}")

    drop = {d.strip().lower() for d in cfg.get("drop_rows", [])}
    records = []
    for path in files:
        for sheet_name, grid in _read_any(path).items():
            header = _find_header_row(grid)
            if header is None:
                continue
            hr, month_cols = header
            label_col = min(c for c in grid.columns if c not in month_cols) if any(
                c not in month_cols for c in grid.columns) else grid.columns[0]

            # FY for layout A: look in the sheet name, the cells above the header, then the file name.
            context = [sheet_name] + [
                str(v) for v in grid.iloc[:hr].values.ravel() if pd.notna(v)] + [path.stem]
            sheet_fy = next((fy for fy in map(_fy_start, context) if fy), None)

            for r in range(hr + 1, len(grid)):
                label = grid.iat[r, grid.columns.get_loc(label_col)]
                if label is None or (isinstance(label, float) and pd.isna(label)):
                    continue
                label = clean_label(label)
                if not label or label.lower() in drop or _to_number(label) is not None:
                    continue
                row_fy = _fy_start(label)
                if row_fy:                      # layout B
                    fy, series = row_fy, cfg.get("default_series", cfg["title"])
                elif sheet_fy:                  # layout A
                    fy, series = sheet_fy, label
                else:
                    continue
                for c, m in month_cols.items():
                    value = _to_number(grid.iat[r, grid.columns.get_loc(c)])
                    if value is None:
                        continue
                    year = fy if MONTH_NUM[m] >= 4 else fy + 1
                    records.append((f"{year}-{MONTH_NUM[m]:02d}", series, value))

    if not records:
        raise ParseError(
            f"Files found in {raw_dir} but no month table was recognised. "
            "Check that the file has a header row with month names (April ... March).")
    df = pd.DataFrame(records, columns=STANDARD_COLUMNS)
    # Later files (newer downloads) win over older ones: PPAC revises provisional numbers.
    df = df.drop_duplicates(["month", "series"], keep="last").reset_index(drop=True)
    df, unmapped = apply_series_map(df, cfg)
    df.attrs["unmapped"] = unmapped
    return df


def parse_manual_csv(path: Path, cfg: dict) -> pd.DataFrame:
    """CSV with columns month, series, value (one row per month and series)."""
    if not path.exists():
        raise ParseError(f"Missing file {path}")
    df = pd.read_csv(path, dtype={"month": str, "series": str})
    missing = set(STANDARD_COLUMNS) - set(df.columns)
    if missing:
        raise ParseError(f"{path} is missing columns: {', '.join(sorted(missing))}")
    df["month"] = pd.to_datetime(df["month"]).dt.strftime("%Y-%m")
    df["value"] = pd.to_numeric(df["value"], errors="coerce")
    df = df.dropna(subset=["value"])[STANDARD_COLUMNS]
    if df.empty:
        raise ParseError(f"{path} has no data rows yet")
    return df


def parse_polymer_trade_csv(path: Path, cfg: dict) -> pd.DataFrame:
    """CSV with columns month, product, flow, quantity_tonnes, value_usd_mn.

    Produces volume series ("PE imports") plus unit-value series
    ("PE imports $/t") used by the value-chain view.
    """
    if not path.exists():
        raise ParseError(f"Missing file {path}")
    df = pd.read_csv(path, dtype={"month": str})
    need = {"month", "product", "flow", "quantity_tonnes", "value_usd_mn"}
    if need - set(df.columns):
        raise ParseError(f"{path} is missing columns: {', '.join(sorted(need - set(df.columns)))}")
    df["month"] = pd.to_datetime(df["month"]).dt.strftime("%Y-%m")
    df["quantity_tonnes"] = pd.to_numeric(df["quantity_tonnes"], errors="coerce")
    df["value_usd_mn"] = pd.to_numeric(df["value_usd_mn"], errors="coerce")
    df["name"] = df["product"].str.strip() + " " + df["flow"].str.strip().str.lower()

    volume = df[["month", "name", "quantity_tonnes"]].rename(
        columns={"name": "series", "quantity_tonnes": "value"})
    unit = df[df["quantity_tonnes"] > 0].assign(
        series=lambda d: d["name"] + " $/t",
        value=lambda d: d["value_usd_mn"] * 1e6 / d["quantity_tonnes"],
    )[STANDARD_COLUMNS]
    out = pd.concat([volume, unit]).dropna(subset=["value"])[STANDARD_COLUMNS]
    if out.empty:
        raise ParseError(f"{path} has no data rows yet")
    return out


WB_MONTH = re.compile(r"^(\d{4})M(\d{2})$")


def parse_worldbank_monthly(raw_dir: Path, cfg: dict) -> pd.DataFrame:
    """Parse the World Bank Pink Sheet ('CMO-Historical-Data-Monthly.xlsx').

    Sheet 'Monthly Prices': a header row with series names (e.g. 'Crude oil, Brent'),
    then a units row, then one row per month labelled like '2026M11'. Missing values
    are shown as '…'. cfg['columns'] maps the World Bank names to the names we show.
    """
    files = sorted(raw_dir.glob("*.xlsx"), key=file_order)
    if not files:
        raise ParseError(f"No World Bank .xlsx file in {raw_dir}")
    grid = pd.read_excel(files[-1], sheet_name="Monthly Prices", header=None, dtype=object)
    wanted = cfg["columns"]
    header_row = next((r for r in range(min(len(grid), 20))
                       if any(clean_label(v) in wanted for v in grid.iloc[r] if pd.notna(v))), None)
    if header_row is None:
        raise ParseError(f"None of {list(wanted)} found in the 'Monthly Prices' sheet")
    cols = {c: wanted[clean_label(v)] for c, v in grid.iloc[header_row].items()
            if pd.notna(v) and clean_label(v) in wanted}
    missing = set(wanted.values()) - set(cols.values())
    if missing:
        raise ParseError(f"World Bank file is missing columns: {', '.join(sorted(missing))}")
    records = []
    for r in range(header_row + 1, len(grid)):
        m = WB_MONTH.match(str(grid.iat[r, 0]).strip())
        if not m:
            continue
        month = f"{m.group(1)}-{m.group(2)}"
        for c, name in cols.items():
            v = _to_number(grid.iat[r, grid.columns.get_loc(c)])
            if v is not None:
                records.append((month, name, v))
    if not records:
        raise ParseError("World Bank file has no monthly rows")
    return pd.DataFrame(records, columns=STANDARD_COLUMNS)


PARSERS = {
    # data_root is the folder holding raw/ and manual/ (data/ or sample_data/)
    "ppac_fy_table": lambda data_root, cfg: parse_ppac_fy_table(data_root / "raw" / cfg["id"], cfg),
    "manual_csv": lambda data_root, cfg: parse_manual_csv(data_root / cfg["file"], cfg),
    "polymer_trade_csv": lambda data_root, cfg: parse_polymer_trade_csv(data_root / cfg["file"], cfg),
    "worldbank_monthly": lambda data_root, cfg: parse_worldbank_monthly(data_root / "raw" / cfg.get("raw_dir", cfg["id"]), cfg),
}
