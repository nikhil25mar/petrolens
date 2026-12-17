# India Hydrocarbon Data Hub - data dictionary

Built 2026-12-17 13:17 UTC. Every CSV has the columns:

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

## Licence

Data is from public government sources; cleaned files released under CC BY 4.0. See DATA_LICENSE.md. Please cite the original source too.