"""Run the whole pipeline:  raw files  ->  clean CSVs  ->  website data.

    python -m pipeline.run            # build from your real files in data/
    python -m pipeline.run --sample   # build the prototype from invented sample data
"""
from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

import pandas as pd
import yaml

from .parsers import PARSERS, ParseError

ROOT = Path(__file__).resolve().parent.parent
SITE_DATA = ROOT / "site" / "data"


def summarise(df: pd.DataFrame) -> dict:
    """Latest value per series, with month-on-month and year-on-year change."""
    latest_month = df["month"].max()
    out = []
    for series, g in df.sort_values("month").groupby("series", sort=False):
        g = g.set_index("month")["value"]
        last_m = g.index.max()
        prev = g.iloc[-2] if len(g) > 1 else None
        ly = (pd.Period(last_m, "M") - 12).strftime("%Y-%m")
        out.append({
            "series": series,
            "month": last_m,
            "value": round(float(g.iloc[-1]), 2),
            "mom_pct": round((g.iloc[-1] / prev - 1) * 100, 1) if prev else None,
            "yoy_pct": round((g.iloc[-1] / g[ly] - 1) * 100, 1) if ly in g.index and g[ly] else None,
        })
    return {"latest_month": latest_month, "first_month": df["month"].min(), "series": out}


def check(df: pd.DataFrame, cfg: dict) -> list[str]:
    """Simple quality checks so problems are caught before publishing."""
    warnings = []
    if df["value"].lt(-0.01).any():          # ignore rounding noise like -0.0002
        warnings.append("negative values found")
    for series, g in df.groupby("series"):
        months = pd.PeriodIndex(sorted(g["month"]), freq="M")
        gaps = (months[1:] - months[:-1]).map(lambda d: d.n) if len(months) > 1 else []
        if any(n > 1 for n in gaps):
            warnings.append(f"'{series}' has missing months")
        s = g.sort_values("month")["value"].reset_index(drop=True)
        # Only big series matter here: small ones (LSHS, LDO...) swing a lot naturally.
        floor = 0.25 * s.abs().median()
        big = (s.abs() >= floor) & (s.shift().abs() >= floor)
        jumps = s[big & (s.pct_change().abs() > 0.6)]
        if len(jumps):
            months = sorted(g["month"])
            where = ", ".join(months[i] for i in jumps.index[:3])
            warnings.append(f"'{series}': {len(jumps)} month-on-month jump(s) above 60% ({where}) - check it is real")
    return warnings


def stamp_assets() -> None:
    """Add ?v=<content hash> to the page's script, style and data links, so browsers
    fetch the new files after every update instead of a cached old copy."""
    import hashlib, re
    index = ROOT / "site" / "index.html"
    html = index.read_text(encoding="utf-8")
    for name in ["style.css", "app.js", "data/bundle.js"]:
        digest = hashlib.sha1((ROOT / "site" / name).read_bytes()).hexdigest()[:10]
        html = re.sub(rf'(["\']){re.escape(name)}(\?v=[0-9a-f]*)?(["\'])', rf"\g<1>{name}?v={digest}\g<3>", html)
    index.write_text(html, encoding="utf-8")


def write_seo(catalogue: list, site: dict) -> None:
    """Search-engine support: schema.org Dataset markup (read by Google Dataset Search),
    a plain-HTML dataset list for crawlers that don't run JavaScript, and sitemap.xml."""
    import html as h, re
    base = site.get("url", "").rstrip("/") + "/"
    if not base.startswith("http"):
        return
    author = {"@type": "Person", "name": site.get("author", {}).get("name", site.get("maintainer", "")),
              "url": site.get("author", {}).get("linkedin") or base}
    datasets = []
    for d in catalogue:
        datasets.append({
            "@type": "Dataset", "name": d["title"], "description": d["description"].strip(),
            "url": f"{base}#dataset-{d['id']}", "creator": author,
            "license": "https://creativecommons.org/licenses/by/4.0/", "isAccessibleForFree": True,
            "temporalCoverage": f"{d['first_month']}/{d['latest_month']}",
            "spatialCoverage": {"@type": "Place", "name": "World" if d["id"].startswith("global_") else "India"},
            "variableMeasured": d["unit"],
            "isBasedOn": d["source_url"], "citation": d["source"],
            "distribution": [{"@type": "DataDownload", "encodingFormat": "text/csv", "contentUrl": f"{base}{d['csv']}"}],
        })
    ld = {"@context": "https://schema.org", "@type": "DataCatalog", "name": site["name"],
          "description": site["tagline"], "url": base, "creator": author,
          "license": "https://creativecommons.org/licenses/by/4.0/", "dataset": datasets}
    block = ("<!--SEO-START-->\n  <link rel=\"canonical\" href=\"" + base + "\">\n"
             "  <script type=\"application/ld+json\">" + json.dumps(ld, ensure_ascii=False).replace("</", "<\\/") + "</script>\n  <!--SEO-END-->")
    noscript = ("<!--NOSCRIPT-START--><noscript><div class=\"wrap page\"><h1>" + h.escape(site["name"]) + "</h1><p>" + h.escape(site["tagline"]) +
                ". Petrolens needs JavaScript for charts. The data is available as CSV files:</p><ul>" +
                "".join(f'<li><a href="{h.escape(d["csv"])}">{h.escape(d["title"])}</a> ({h.escape(d["source"])}, '
                        f'{d["first_month"]} to {d["latest_month"]})</li>' for d in catalogue) +
                "</ul></div></noscript><!--NOSCRIPT-END-->")
    index = ROOT / "site" / "index.html"
    page = index.read_text(encoding="utf-8")
    page = re.sub(r"<!--SEO-START-->.*?<!--SEO-END-->", lambda m: block, page, flags=re.S) if "<!--SEO-START-->" in page \
        else page.replace("</head>", "  " + block + "\n</head>", 1)
    page = re.sub(r"<!--NOSCRIPT-START-->.*?<!--NOSCRIPT-END-->", lambda m: noscript, page, flags=re.S) if "<!--NOSCRIPT-START-->" in page \
        else page.replace('<main id="app"></main>', '<main id="app"></main>\n  ' + noscript, 1)
    index.write_text(page, encoding="utf-8")
    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    (ROOT / "site" / "sitemap.xml").write_text(
        '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        f"  <url><loc>{base}</loc><lastmod>{today}</lastmod><changefreq>monthly</changefreq></url>\n</urlset>\n", encoding="utf-8")


def write_downloads(catalogue: list, site: dict, data_root: Path) -> None:
    """Write DATA_DICTIONARY.md and a zip with every dataset, for one-click download."""
    import zipfile
    lines = [f"# {site['name']} - data dictionary", "",
             f"Built {site['generated_at']}. Every CSV has the columns:", "",
             "| Column | Meaning |", "|---|---|",
             "| `month` | Calendar month, `YYYY-MM` |",
             "| `series` | The line on the chart: a product, company or price type |",
             "| `value` | The number, as published by the source |",
             "| `unit` | Unit of `value` |", ""]
    for d in catalogue:
        lines += [f"## {d['title']}  (`{d['id']}.csv`)", "", d["description"].strip(), "",
                  f"- **Source:** {d['source']} - {d['source_url']}",
                  f"- **Unit:** {d['unit']}  ·  **Frequency:** {d['frequency']}  ·  "
                  f"**Coverage:** {d['first_month']} to {d['latest_month']}",
                  "- **Series:** " + ", ".join(s["series"] for s in d["series"])]
        lines += [f"- {n}" for n in (d.get("notes") or [])]
        lines.append("")
    lines += ["## Licence", "", site["licence"] + ". See DATA_LICENSE.md. Please cite the original source too."]
    (SITE_DATA / "DATA_DICTIONARY.md").write_text("\n".join(lines), encoding="utf-8")
    (ROOT / "DATA_DICTIONARY.md").write_text("\n".join(lines), encoding="utf-8")

    zpath = SITE_DATA / "petrolens-data.zip"
    with zipfile.ZipFile(zpath, "w", zipfile.ZIP_DEFLATED) as z:
        for d in catalogue:
            z.write(SITE_DATA / f"{d['id']}.csv", f"{d['id']}.csv")
        z.write(SITE_DATA / "DATA_DICTIONARY.md", "DATA_DICTIONARY.md")
        for extra in [ROOT / "DATA_LICENSE.md", *sorted((data_root / "manual").glob("*_sources.csv"))]:
            if extra.exists():
                z.write(extra, extra.name)


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--sample", action="store_true", help="build from generated sample data")
    args = ap.parse_args(argv)

    config = yaml.safe_load((ROOT / "config" / "datasets.yaml").read_text(encoding="utf-8"))
    if args.sample:
        from .sample import generate
        data_root = generate(ROOT)
    else:
        data_root = ROOT / "data"

    SITE_DATA.mkdir(parents=True, exist_ok=True)
    # Never mix sample numbers into a real build. A dataset that fails to parse may only
    # fall back to its previous file if that file came from an earlier REAL build.
    previous = SITE_DATA / "catalog.json"
    try:
        prev = json.loads(previous.read_text()) if previous.exists() else {}
    except ValueError:      # e.g. a damaged file after a git merge: rebuild from scratch
        print("  ! previous catalog.json is unreadable - ignoring it")
        prev = {}
    real_before = set() if args.sample or prev.get("site", {}).get("is_sample", True) else {
        d["id"] for d in prev.get("datasets", [])}
    if not args.sample:   # remove leftovers of sample builds
        for d in config["datasets"]:
            f = SITE_DATA / f"{d['id']}.csv"
            if f.exists() and d["id"] not in real_before:
                f.unlink()
    catalogue, payload, problems = [], {}, 0
    print(f"Building from: {data_root.relative_to(ROOT)}/\n")

    for cfg in config["datasets"]:
        csv_path = SITE_DATA / f"{cfg['id']}.csv"
        status = "ok"
        try:
            df = PARSERS[cfg["parser"]](data_root, cfg)
            df = df.sort_values(["series", "month"]).reset_index(drop=True)
            # Drop floating-point noise from source files (e.g. 22118.840415645733, -0.0002).
            df["value"] = df["value"].round(3).replace(-0.0, 0.0)
            df.assign(unit=cfg["unit"]).to_csv(csv_path, index=False)
        except ParseError as err:
            problems += 1
            if cfg["id"] in real_before and csv_path.exists():
                status = "stale"
                df = pd.read_csv(csv_path, dtype={"month": str})[["month", "series", "value"]]
                print(f"  ! {cfg['id']}: {err}\n    keeping the previously published file")
            else:
                print(f"  x {cfg['id']}: {err}\n    skipped")
                continue

        warnings = check(df, cfg)
        summary = summarise(df)
        print(f"  {'✓' if status == 'ok' else '!'} {cfg['id']}: {len(df):,} rows, "
              f"{df['series'].nunique()} series, {summary['first_month']} to {summary['latest_month']}")
        for w in warnings:
            print(f"      warning: {w}")

        meta = {k: cfg.get(k) for k in ["id", "title", "category", "unit", "frequency", "source",
                                          "source_url", "description", "updates", "chart", "notes", "partial_latest"]}
        meta.update(status=status, rows=len(df), warnings=warnings, csv=f"data/{cfg['id']}.csv", **summary)
        catalogue.append(meta)
        payload[cfg["id"]] = {
            "months": sorted(df["month"].unique().tolist()),
            "series": {s: dict(zip(g["month"], g["value"].round(3))) for s, g in df.groupby("series", sort=False)},
        }

    if not catalogue:
        print("\nNo dataset could be built. Add source files (see README) or run with --sample.")
        return 1
    sources_file = ROOT / "config" / "sources.yaml"
    sources = yaml.safe_load(sources_file.read_text(encoding="utf-8"))["sections"] if sources_file.exists() else []
    guide_file = ROOT / "config" / "guide.yaml"
    guide = yaml.safe_load(guide_file.read_text(encoding="utf-8")) if guide_file.exists() else {}
    site = dict(config["site"], sources=sources, guide=guide, generated_at=datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M UTC"),
                is_sample=args.sample)
    (SITE_DATA / "catalog.json").write_text(json.dumps({"site": site, "datasets": catalogue}, indent=2))
    # bundle.js lets the site work by simply opening index.html - no server needed.
    (SITE_DATA / "bundle.js").write_text(
        "window.HUB = " + json.dumps({"site": site, "datasets": catalogue, "data": payload}) + ";\n")
    write_downloads(catalogue, site, data_root)
    write_seo(catalogue, site)
    stamp_assets()
    print(f"\nWrote {len(catalogue)} datasets to site/data/"
          + (f"  ({problems} problem(s) - see above)" if problems else ""))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
