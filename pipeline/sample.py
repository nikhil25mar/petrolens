"""Generate SAMPLE input files that mimic the layout of the real sources.

These numbers are invented for testing and for the website prototype.
They are NOT real statistics. The website shows a banner whenever it is
built from sample data.
"""
from __future__ import annotations

import math
import random
from pathlib import Path

import pandas as pd

from .parsers import FY_MONTHS, MONTH_NUM

FIRST_FY, LAST_MONTH = 2023, (2026, 11)   # FY2023-24 ... Nov 2026


def _months():
    for fy in range(FIRST_FY, LAST_MONTH[0] + 1):
        for m in FY_MONTHS:
            num = MONTH_NUM[m]
            year = fy if num >= 4 else fy + 1
            if (year, num) > LAST_MONTH:
                return
            yield fy, m, year, num


def _seasonal(base, num, amp, rng, noise=0.03, trend=0.0, t=0):
    return round(base * (1 + amp * math.cos((num - 5) / 12 * 2 * math.pi)
                         + trend * t + rng.gauss(0, noise)), 1)


def _fy_label(fy):
    return f"{fy}-{str(fy + 1)[2:]}"


def _write_layout_a(path: Path, title: str, label: str, series: dict, amp: float, rng):
    """One sheet per financial year: label | April ... March | Total."""
    sheets = {}
    t = 0
    for fy, m, year, num in _months():
        sheets.setdefault(fy, {s: {} for s in series})
        for s, base in series.items():
            sheets[fy][s][m] = _seasonal(base, num, amp, rng, trend=0.002, t=t)
        t += 1
    with pd.ExcelWriter(path) as xw:
        for fy, rows in sheets.items():
            body = [[f"{title} {_fy_label(fy)} (P)"], [], [label] + [m.title() for m in FY_MONTHS] + ["Total"]]
            for s, vals in rows.items():
                cells = [vals.get(m) for m in FY_MONTHS]
                body.append([s] + cells + [round(sum(v for v in cells if v), 1)])
            body.append(["Total"] + [None] * 13)
            pd.DataFrame(body).to_excel(xw, sheet_name=_fy_label(fy), header=False, index=False)


def generate(root: Path, seed: int = 7) -> Path:
    rng = random.Random(seed)
    out = root / "sample_data"
    for sub in ["raw/crude_oil_prices", "raw/petroleum_consumption", "raw/crude_processing",
                "raw/petroleum_production", "manual"]:
        (out / sub).mkdir(parents=True, exist_ok=True)

    # Crude prices: layout B (one row per FY).
    price, rows = 84.0, {}
    for fy, m, year, num in _months():
        price = max(55, price + rng.gauss(-0.35, 2.4))
        rows.setdefault(_fy_label(fy), {})[m.title()] = round(price, 2)
    grid = [["International Prices of Crude Oil - Indian Basket ($/bbl)"], [],
            ["Year"] + [m.title() for m in FY_MONTHS]]
    grid += [[fy] + [vals.get(m.title()) for m in FY_MONTHS] for fy, vals in rows.items()]
    pd.DataFrame(grid).to_excel(out / "raw/crude_oil_prices/sample_historical.xlsx",
                                header=False, index=False)

    _write_layout_a(out / "raw/petroleum_consumption/sample_historical.xlsx",
                    "Consumption of Petroleum Products", "Products",
                    {"HSD (Diesel)": 7600, "MS (Petrol)": 3350, "LPG": 2550, "Petcoke": 1850,
                     "Naphtha": 1100, "ATF": 760, "Bitumen": 690, "Fuel oil": 540, "Others": 2100},
                    0.07, rng)
    _write_layout_a(out / "raw/crude_processing/sample_historical.xlsx",
                    "Crude Oil Processing", "Sector",
                    {"Public sector": 12100, "Private sector": 8600, "Joint venture": 1650},
                    0.03, rng)
    _write_layout_a(out / "raw/petroleum_production/sample_historical.xlsx",
                    "Production of Petroleum Products", "Products",
                    {"HSD (Diesel)": 9900, "MS (Petrol)": 3850, "Naphtha": 1600, "ATF": 1450,
                     "LPG": 1080, "Petcoke": 1500, "Others": 3500},
                    0.03, rng)

    # Gas prices: manual CSV.
    gas = []
    for fy, m, year, num in _months():
        month = f"{year}-{num:02d}"
        gas.append((month, "Domestic gas (APM)", 6.5 if year < 2025 else 6.75))
        half = 0 if num in (4, 5, 6, 7, 8, 9) else 1
        gas.append((month, "Price ceiling (difficult fields)",
                    round(9.6 + 0.4 * math.sin((fy * 2 + half) * 1.3), 2)))
    pd.DataFrame(gas, columns=["month", "series", "value"]).to_csv(
        out / "manual/domestic_gas_price.csv", index=False)

    # Polymer trade: manual CSV.
    trade, t = [], 0
    bases = {"PE": (165000, 1150, 42000, 1180), "PP": (95000, 1120, 60000, 1100),
             "PVC": (230000, 820, 4000, 900)}
    for fy, m, year, num in _months():
        for product, (imp, imp_px, exp, exp_px) in bases.items():
            for flow, qty, px in [("Imports", imp, imp_px), ("Exports", exp, exp_px)]:
                q = qty * (1 + 0.004 * t + rng.gauss(0, 0.09))
                p = px * (1 - 0.002 * t + rng.gauss(0, 0.03))
                trade.append((f"{year}-{num:02d}", product, flow, round(q), round(q * p / 1e6, 2)))
        t += 1
    pd.DataFrame(trade, columns=["month", "product", "flow", "quantity_tonnes", "value_usd_mn"]
                 ).to_csv(out / "manual/polymer_trade.csv", index=False)
    return out
