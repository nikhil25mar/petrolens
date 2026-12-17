# Petrolens

Clean, open, monthly data on India's oil, gas and petrochemical value chain:
crude and gas prices, petroleum consumption, refinery output and polymer trade.
Government data lives in PDFs, script-driven web tables and trade portals. This project
cleans it once, in the open, and publishes charts and CSV downloads.

```
raw source files  ──►  pipeline (Python)  ──►  site/data/*.csv + bundle.js  ──►  website
data/raw/…              python -m pipeline.run                                    site/index.html
data/manual/…
```

## Quick start (on your computer)

```bash
pip install -r requirements.txt
python -m pipeline.run --sample     # build the prototype with invented sample data
open site/index.html                # or double-click it; no server needed
```

Every page shows an orange banner while the site is built from sample data.

## Adding real data (monthly routine, about 15 minutes)

| Dataset | What to do | Where it goes |
|---|---|---|
| Crude oil prices | On the [PPAC page](https://ppac.gov.in/prices/international-prices-of-crude-oil), click **Download Historical Report** | `data/raw/crude_oil_prices/` |
| Petroleum consumption | [PPAC page](https://ppac.gov.in/consumption/products-wise), pick each financial year, **Download Historical Report** | `data/raw/petroleum_consumption/` |
| Refinery crude processing | [PPAC page](https://ppac.gov.in/production/crude-processing), **Download Historical Report** | `data/raw/crude_processing/` |
| Product production | [PPAC page](https://ppac.gov.in/production/petroleum-products), **Download Historical Report** | `data/raw/petroleum_production/` |
| Domestic gas price | Read the monthly notification on the [PPAC gas price page](https://ppac.gov.in/natural-gas/gas-price) and add rows | `data/manual/domestic_gas_price.csv` |
| Global crude and gas benchmarks | Nothing: the monthly update downloads the World Bank Pink Sheet file itself. If that fails, download **Monthly prices** from the [World Bank page](https://www.worldbank.org/en/research/commodity-markets) and save it as `CMO-Historical-Data-Monthly.xlsx` | `data/raw/world_bank/` |
| Polymer trade | Look up HS 3901 (PE), 3902 (PP), 3904 (PVC) monthly imports and exports on [TradeStat](https://tradestat.commerce.gov.in/) and add rows | `data/manual/polymer_trade.csv` |

**Keep PPAC's original file names.** They start with an upload timestamp
(e.g. `1797487188_...`); the pipeline uses it to decide which file is newer, so
revised numbers in a newer file replace older ones. Each dataset folder can hold the
historical report plus the current-year file.

Then run `python -m pipeline.run` (no `--sample`). It prints a line per dataset, plus
warnings for gaps, negative values or suspicious jumps (often a units mistake).

**Manual CSV formats**

```csv
# data/manual/domestic_gas_price.csv
month,series,value
2026-12,Domestic gas (APM),6.75
2026-12,Price ceiling (difficult fields),9.72

# data/manual/polymer_trade.csv
month,product,flow,quantity_tonnes,value_usd_mn
2026-10,PE,Imports,171230,182.4
```

(The numbers above only show the format.)

**How the PPAC parser works:** it finds the row of month names (April … March) in any
sheet, reads the financial year from the sheet name, the file name or the title above
the table, and turns the table into `month, series, value` rows. It handles both PPAC
layouts: one row per product, and one row per financial year. When you add a newer file,
its values replace older ones, so revised provisional numbers update automatically.
If a PPAC file isn't recognised, the pipeline says so. Send me the file and I'll adjust
the parser.

### Optional: automatic PPAC downloads

```bash
pip install playwright && python -m playwright install chromium
python -m pipeline.fetch_ppac
```

This drives a headless browser that clicks the download buttons for you. It was written
against the December 2026 page layout but hasn't been tested on the live site yet.
If it fails, the manual route above always works.

## Putting it online (GitHub Pages, free)

1. Create a new **public** repository on GitHub, e.g. `petrolens`.
2. Upload this whole folder (keep the `.github` folder; it's hidden on Mac/Linux).
   ```bash
   git init && git add . && git commit -m "First version"
   git branch -M main
   git remote add origin https://github.com/<your-username>/petrolens.git
   git push -u origin main
   ```
3. In the repository go to **Settings → Pages → Source** and choose **GitHub Actions**.
4. Open the **Actions** tab. The workflow runs on every push and on the 8th of each month.
   The site appears at `https://<your-username>.github.io/india-hydrocarbon-data/`.

Until real files are added, the workflow publishes the sample build with its warning banner.
Once a dataset has real files, only real datasets are published. Sample numbers never mix
into a real build.

## Adding a dataset

Add an entry to `config/datasets.yaml` (id, title, unit, source, parser). If the source is a
PPAC month table, `parser: ppac_fy_table` usually just works. For anything else, use
`parser: manual_csv` with a `month,series,value` file, or write a new parser in
`pipeline/parsers.py` that returns those three columns.

## Sources directory

The website's **Sources** page lists every public source for the sector, grouped into
sections, with what each covers, how often it updates and whether the hub uses it yet.
Edit `config/sources.yaml` to add a source or change its status
(`in_hub`, `next`, `reference`).

## Project layout

```
config/datasets.yaml      what to build: sources, units, descriptions
config/sources.yaml       directory of public sources shown on the Sources page
pipeline/parsers.py       source files → month, series, value
pipeline/run.py           runs parsers, quality checks, writes site/data/
pipeline/sample.py        invented sample inputs (for the prototype and tests)
pipeline/fetch_ppac.py    optional automatic PPAC downloader
pipeline/fetch_worldbank.py  automatic World Bank Pink Sheet download
data/raw/<dataset>/       drop downloaded source files here
data/manual/              hand-maintained CSVs
site/                     the website (HTML, CSS, JS; Chart.js from a CDN)
.github/workflows/        monthly update + deploy to GitHub Pages
```

## Licence

Code: MIT. Cleaned data: CC BY 4.0. Please cite the original government source too.
