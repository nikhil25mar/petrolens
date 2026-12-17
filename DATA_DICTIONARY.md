# Petrolens - data dictionary

Built 2026-12-17 17:24 UTC. Every CSV has the columns:

| Column | Meaning |
|---|---|
| `month` | Calendar month, `YYYY-MM` |
| `series` | The line on the chart: a product, company or price type |
| `value` | The number, as published by the source |
| `unit` | Unit of `value` |

## Indian Basket crude oil price  (`crude_oil_prices.csv`)

Monthly average FOB price of the Indian Basket of crude oil since April 2000, the reference price for crude bought by Indian refiners.

- **Source:** Petroleum Planning & Analysis Cell (PPAC) - https://ppac.gov.in/prices/international-prices-of-crude-oil
- **Unit:** $/bbl  ·  **Frequency:** Monthly  ·  **Coverage:** 2000-04 to 2026-12
- **Series:** Indian Basket
- The latest month is a month-to-date average (PPAC averages the daily prices so far) and will change until the month ends.
- From April 2026 the basket's sweet/sour weighting (Brent Dated vs Oman-Dubai average) is set each month from actual refinery imports, after the ministry revised the formula. Earlier years use a fixed yearly ratio, so compare across that break with care.

## Domestic natural gas price  (`domestic_gas_price.csv`)

Government-notified domestic gas price since November 2014, the capped price paid for gas from legacy ONGC/OIL fields (APM), and the ceiling price for gas from difficult fields (deepwater, high-pressure/high-temperature).

- **Source:** PPAC gas price notifications - https://ppac.gov.in/natural-gas/gas-price
- **Unit:** $/MMBtu (GCV)  ·  **Frequency:** Monthly  ·  **Coverage:** 2014-11 to 2026-12
- **Series:** Domestic gas (APM), Domestic gas price (formula), Price ceiling (difficult fields)
- Until March 2023 the price was revised every six months. From April 2023 it is set monthly at 10% of the previous month's Indian Basket crude price.
- The APM price is the formula price capped at $6.50 (April 2023 to March 2025), $6.75 (2025-26) and $7.00 (from April 2026).
- April 2023 shows the price from 8 April under the new formula ($7.92). PPAC notified $9.16 for 1 to 7 April under the old method.
- Every value links back to its PPAC notification in data/manual/domestic_gas_price_sources.csv.

## Consumption of petroleum products  (`petroleum_consumption.csv`)

Monthly consumption of petroleum products in India since 1998, by product (diesel, petrol, LPG, naphtha, ATF, petcoke, bitumen and others).

- **Source:** PPAC - https://ppac.gov.in/consumption/products-wise
- **Unit:** '000 tonnes  ·  **Frequency:** Monthly  ·  **Coverage:** 1998-04 to 2026-11
- **Series:** ATF, Lubricants & Greases, MS (Petrol), Bitumen, LPG, Naphtha, SKO (Kerosene), LDO, Others, Petcoke, FO & LSHS, HSD (Diesel)

## Refinery crude processing  (`crude_processing.csv`)

Crude oil processed by Indian refineries each month since 2010-11, grouped by company. Bina refinery (BORL) is counted with BPCL throughout, as it now is.

- **Source:** PPAC - https://ppac.gov.in/production/crude-processing
- **Unit:** '000 tonnes  ·  **Frequency:** Monthly  ·  **Coverage:** 2010-04 to 2026-11
- **Series:** BPCL, CPCL, Indian Oil (IOCL), Nayara Energy (formerly Essar), Reliance (RIL), Numaligarh (NRL), ONGC group (incl. MRPL), HPCL, HMEL, HRRL (HPCL-Rajasthan)

## Production of petroleum products  (`petroleum_production.csv`)

Monthly output of petroleum products from refineries and fractionators since 2010-11, by product. Fuel grades (BS-III, IV, VI) are combined per product.

- **Source:** PPAC - https://ppac.gov.in/production/petroleum-products
- **Unit:** '000 tonnes  ·  **Frequency:** Monthly  ·  **Coverage:** 2010-04 to 2026-10
- **Series:** ATF, HSD (Diesel), Others, Petcoke, Fuel oil, LPG, LSHS, Lubes, LDO, Bitumen, SKO (Kerosene), Naphtha, MS (Petrol)

## Polymer imports and exports (PE, PP, PVC)  (`polymer_trade.csv`)

Monthly import and export volumes of India's three main commodity polymers since January 2018, with the average customs value per tonne ($/t).

- **Source:** Ministry of Commerce & Industry, TradeStat (HS 3901, 3902, 3904) - https://tradestat.commerce.gov.in/meidb/commoditywise_import
- **Unit:** tonnes  ·  **Frequency:** Monthly  ·  **Coverage:** 2018-01 to 2026-09
- **Series:** PE exports, PE imports $/t, PP exports, PVC exports $/t, PP exports $/t, PE exports $/t, PE imports, PP imports, PVC imports, PP imports $/t, PVC imports $/t, PVC exports
- HS 3901 is polyethylene (PE), 3902 polypropylene and other olefin polymers (PP), and 3904 PVC and other halogenated olefin polymers, all in primary forms.
- Unit values ($/t) are customs value divided by quantity. They track landed prices well but are not quoted market prices. PVC exports are small, specialty-heavy volumes, so their unit value runs far above imports.
- TradeStat revises recent months. Where a month appears in two downloads, the later (revised) figure is kept.

## Global crude oil benchmarks  (`global_crude_benchmarks.csv`)

Monthly average spot prices of the three main global crude benchmarks, Brent, Dubai and WTI, since 1960, with the World Bank's equally weighted average.

- **Source:** World Bank Commodity Price Data (Pink Sheet) - https://www.worldbank.org/en/research/commodity-markets
- **Unit:** $/bbl  ·  **Frequency:** Monthly  ·  **Coverage:** 1960-01 to 2026-11
- **Series:** Brent, Dubai, World average (Brent, Dubai, WTI), WTI
- Prices are monthly averages in nominal US dollars per barrel, not adjusted for inflation.
- Dubai is Dubai Fateh from 1985. Before that the World Bank uses Saudi Arabian Light. WTI starts in January 1982.
- The World Bank revises recent months. Each monthly download replaces earlier values with the latest published ones.

## Global natural gas and LNG benchmarks  (`global_gas_benchmarks.csv`)

Monthly gas prices in the world's three main markets since 1960: the US Henry Hub spot price, the European benchmark and the price Japan pays for imported LNG.

- **Source:** World Bank Commodity Price Data (Pink Sheet) - https://www.worldbank.org/en/research/commodity-markets
- **Unit:** $/MMBtu  ·  **Frequency:** Monthly  ·  **Coverage:** 1960-01 to 2026-11
- **Series:** Europe (TTF), US (Henry Hub), Japan LNG import price
- Prices are monthly averages in nominal US dollars per million British thermal units.
- Europe is the Dutch TTF hub price from April 2015. Earlier values are average import border prices with a spot component.
- Japan LNG is the import price including cost, insurance and freight (CIF), available from 1977. The latest two months are World Bank estimates.

## Licence

Cleaned files released under CC BY 4.0. Original figures from PPAC, the Ministry of Commerce & Industry and the World Bank.. See DATA_LICENSE.md. Please cite the original source too.