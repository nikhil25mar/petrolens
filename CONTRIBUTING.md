# Contributing

Thanks for helping. The most useful contributions are:

1. **Reporting a data error.** Open an issue with the "Report a data error" form. Tell us
   the dataset, the month, the value you see, the value in the original source, and a
   link to that source.
2. **Requesting a dataset.** Use the "Request a dataset" form and link the public source.
3. **Adding a dataset or fixing a parser** with a pull request (see below).

## Run it locally

```bash
pip install -r requirements.txt
python -m pipeline.run            # build from the files in data/
python -m pytest                  # run the tests
open site/index.html              # or double-click it
```

## How the project is laid out

- `config/datasets.yaml` – one entry per dataset: source, unit, parser, notes.
- `config/sources.yaml` – the public sources listed on the website's Sources page.
- `pipeline/parsers.py` – turns source files into `month, series, value` rows.
- `pipeline/run.py` – runs the parsers and quality checks, then writes `site/data/`.
- `data/raw/<dataset>/` – original source files. **Keep the publisher's file name**: PPAC
  names start with an upload timestamp, which decides which file is newer.
- `data/manual/` – hand-maintained CSVs, each with a matching `*_sources.csv` that links
  every value to the document it came from.

## Adding a dataset

1. Add an entry to `config/datasets.yaml`. If the source is a PPAC month table,
   `parser: ppac_fy_table` usually just works. Otherwise use `manual_csv` or write a parser
   that returns the three standard columns.
2. Put the source file(s) in `data/raw/<id>/` (or the CSV in `data/manual/`).
3. Run `python -m pipeline.run` and read its quality warnings.
4. Check at least two months against the source by hand, and say which ones in your pull
   request.
5. Add a test in `tests/` if you changed a parser.

## Ground rules

- Publish numbers **as the source publishes them**. Don't estimate or fill gaps; explain
  breaks and revisions in the dataset's `notes`.
- Every number must be traceable to a public source.
- Be kind in issues and reviews.
