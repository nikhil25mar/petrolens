/* Petrolens - front end.
   Reads window.HUB (written by the pipeline into data/bundle.js) and renders
   pages by URL hash: #/  #dataset-<id>  #value-chain  #about            */
(() => {
  const HUB = window.HUB;
  const app = document.getElementById("app");
  if (!HUB) {
    app.innerHTML = `<div class="panel">No data found. Run <code>python -m pipeline.run</code> first.</div>`;
    return;
  }
  const byId = Object.fromEntries(HUB.datasets.map(d => [d.id, d]));
  const MONTHS = ["Jan","Feb","Mar","Apr","May","Jun","Jul","Aug","Sep","Oct","Nov","Dec"];
  const UNIT_SUFFIX = " $/t";
  let chart = null;
  let cleanup = null;   // removes the previous page's event handlers

  /* ---------- helpers ---------- */
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const css = name => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const colorAt = i => css(i < 8 ? `--s${i + 1}` : "--s-other");
  const monthLabel = m => { const [y, n] = m.split("-"); return `${MONTHS[+n - 1]} ${y}`; };
  const fmt = (v, unit = "") => {
    if (v == null || Number.isNaN(v)) return "–";
    let d;
    if (/tonnes|\$\/t\b/.test(unit)) d = 0;          // volumes and $/t: whole numbers
    else if (/\$\/bbl|MMBtu|^\$$/.test(unit)) d = 2;  // prices: two decimals
    else if (/Index/.test(unit)) d = 1;
    else d = Math.abs(v) >= 1000 ? 0 : Math.abs(v) >= 100 ? 1 : 2;
    return v.toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });
  };
  const change = (pct, label) => {
    if (pct == null) return `<span class="change flat">${label} –</span>`;
    const arrow = pct > 0 ? "▲" : pct < 0 ? "▼" : "■";
    return `<span class="change flat" title="${label} change">${arrow} ${Math.abs(pct).toFixed(1)}% ${label}</span>`;
  };
  const latestFor = (ds, series) => ds.series.find(s => s.series === series);
  const asOf = (ds, m) => monthLabel(m) + (ds && ds.partial_latest && m === ds.latest_month ? " (to date)" : "");

  /* Split a dataset's series into measures that can share one y-axis. */
  function measures(ds) {
    const order = [...ds.series].sort((a, b) => b.value - a.value).map(s => s.series);
    const unitSeries = order.filter(s => s.endsWith(UNIT_SUFFIX));
    const base = order.filter(s => !s.endsWith(UNIT_SUFFIX));
    const out = [{ key: "base", label: ds.unit, series: base }];
    if (unitSeries.length) out.push({ key: "unit", label: "Unit value ($/t)", series: unitSeries });
    return out;
  }

  Chart.defaults.font.family = "'IBM Plex Sans', system-ui, -apple-system, 'Segoe UI', sans-serif";
  Chart.defaults.font.family = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif";
  const MONO = Chart.defaults.font.family;   // numbers use Inter's tabular figures

  function drawLines(canvas, labels, lines, unitLabel, stepped = false) {
    if (chart) chart.destroy();
    const grid = css("--grid"), ink2 = css("--ink-2"), ink3 = css("--ink-3");
    chart = new Chart(canvas, {
      type: "line",
      data: {
        labels: labels.map(monthLabel),
        datasets: lines.map(l => ({
          label: l.name, data: l.values, borderColor: l.color, backgroundColor: l.color,
          borderWidth: 2, pointRadius: 0, pointHoverRadius: 5, pointHoverBorderWidth: 2,
          pointHoverBorderColor: css("--surface"), cubicInterpolationMode: "monotone", stepped: stepped ? "middle" : false, spanGaps: false,
        })),
      },
      options: {
        responsive: true, maintainAspectRatio: false, animation: labels.length > 60 ? false : { duration: 250 },
        interaction: { mode: "index", intersect: false },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: css("--surface"), titleColor: css("--ink"), bodyColor: css("--ink"),
            borderColor: css("--line"), borderWidth: 1, padding: 10, boxPadding: 4, usePointStyle: true,
            titleFont: { weight: "600" }, bodyFont: { family: MONO },
            itemSort: (a, b) => b.parsed.y - a.parsed.y,
            callbacks: { label: c => ` ${c.dataset.label}: ${fmt(c.parsed.y, unitLabel)}` },
          },
        },
        scales: {
          x: { grid: { display: false }, border: { color: grid },
               ticks: { color: ink3, maxTicksLimit: canvas.clientWidth < 500 ? 4 : 8, maxRotation: 0, font: { size: 12 } } },
          y: { grid: { color: grid }, border: { display: false },
               title: { display: true, text: unitLabel, color: ink3, font: { size: 12 } },
               ticks: { color: ink2, font: { family: MONO, size: 12 }, callback: v => fmt(v, unitLabel) } },
        },
      },
    });
  }

  function sliceRange(months, range) {
    const n = { "1Y": 12, "2Y": 24, "All": Infinity }[range];
    return months.slice(-Math.min(n, months.length));
  }

  function downloadCsv(ds) {
    const data = HUB.data[ds.id];
    const rows = [["month", "series", "value", "unit"]];
    for (const [s, vals] of Object.entries(data.series))
      for (const m of data.months) if (vals[m] != null)
        rows.push([m, s, vals[m], s.endsWith(UNIT_SUFFIX) ? "$/t" : ds.unit]);
    const csv = rows.map(r => r.map(c => /[",]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c).join(",")).join("\n");
    const a = Object.assign(document.createElement("a"), {
      href: URL.createObjectURL(new Blob([csv], { type: "text/csv" })), download: `${ds.id}.csv`,
    });
    document.body.appendChild(a); a.click(); a.remove();
  }

  function rangeButtons(current) {
    return `<div class="seg" role="group" aria-label="Time range">${["1Y", "2Y", "All"]
      .map(r => `<button data-range="${r}" aria-pressed="${r === current}">${r === "All" ? "All" : r.replace("Y", " yr")}</button>`).join("")}</div>`;
  }

  /* ---------- pages ---------- */
  function sourcesTeaser() {
    const sections = HUB.site.sources || [];
    if (!sections.length) return "";
    return `<a class="teaser" href="#sources">
      <div><div class="eyebrow">Sources</div>
      <h2>${allSources().length} public data sources, in ${sections.length} sections</h2>
      <p class="note">${sections.map(s => esc(s.title)).join(" · ")}</p></div>
      <span class="btn">See all sources →</span></a>`;
  }

  /* Latest COMPLETE month of a series (skips a month-to-date figure), with y/y change */
  function completeMonth(ds, series) {
    const d = HUB.data[ds.id], m = d.months[d.months.length - 2];
    const ly = `${+m.slice(0, 4) - 1}${m.slice(4)}`, v = d.series[series][m], b = d.series[series][ly];
    return { series, month: m, value: v, yoy_pct: b ? +((v / b - 1) * 100).toFixed(1) : null };
  }

  /* Sum of every series in the latest month, with year-on-year change */
  function totalLatest(ds) {
    const d = HUB.data[ds.id], m = d.months[d.months.length - 1];
    const ly = `${+m.slice(0, 4) - 1}${m.slice(4)}`;
    const sum = mm => Object.values(d.series).reduce((t, v) => t + (v[mm] || 0), 0);
    const now = sum(m), before = sum(ly);
    return { series: "All refineries", month: m, value: now, yoy_pct: before ? +((now / before - 1) * 100).toFixed(1) : null };
  }

  /* Tiny SVG sparkline of the last n months of one series */
  function sparkline(id, series, n = 24) {
    const d = HUB.data[id]; if (!d || !d.series[series]) return "";
    const vals = d.months.slice(-n).map(m => d.series[series][m]).filter(v => v != null);
    if (vals.length < 2) return "";
    const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
    const pts = vals.map((v, i) => [(i / (vals.length - 1)) * 100, 28 - ((v - lo) / span) * 24]);
    const line = pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(2)},${y.toFixed(2)}`).join("");
    return `<svg class="spark" viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true">
      <path class="area" d="${line}L100,30L0,30Z"/><path class="line" d="${line}" vector-effect="non-scaling-stroke"/></svg>`;
  }

  /* The series a dataset card leads with: the largest volume/price line */
  function leadSeries(ds) {
    const base = ds.series.filter(s => !s.series.endsWith(UNIT_SUFFIX));
    return [...(base.length ? base : ds.series)].sort((a, b) => b.value - a.value)[0];
  }

  function home() {
    const tiles = [
      ["crude_oil_prices", null, "Indian Basket crude"],
      ["domestic_gas_price", "Domestic gas (APM)", "APM gas price (capped)"],
      ["petroleum_consumption", "HSD (Diesel)", "Diesel consumption"],
      ["polymer_trade", "PE imports $/t", "PE import unit value"],
      ["crude_processing", null, "Refinery crude processed"],
      ["petroleum_production", "HSD (Diesel)", "Diesel production"],
    ].filter(([id]) => byId[id]).slice(0, 4).map(([id, series, label]) => {
      const ds = byId[id]; if (!ds) return "";
      const s = id === "crude_processing" ? totalLatest(ds) : series ? latestFor(ds, series) : ds.series[0]; if (!s) return "";
      const unit = s.series.endsWith(UNIT_SUFFIX) ? "$/t" : ds.unit;
      return `<a class="kpi" href="#dataset-${id}">
        <div class="kpi-label">${esc(label)}</div>
        <div class="kpi-value">${fmt(s.value, unit)}<span class="kpi-unit">${esc(unit)}</span></div>
        <div class="kpi-meta">${asOf(ds, s.month)} · ${change(s.yoy_pct, "y/y")}</div></a>`;
    }).join("");

    // Headline: lead with the finding, as a newspaper would.
    const crudeLatest = byId.crude_oil_prices && byId.crude_oil_prices.series[0];
    const crude = byId.crude_oil_prices && byId.crude_oil_prices.partial_latest
      ? completeMonth(byId.crude_oil_prices, crudeLatest.series) : crudeLatest;
    const headline = crude && crude.yoy_pct != null
      ? `India's crude import price is ${Math.abs(crude.yoy_pct).toFixed(0)}% ${crude.yoy_pct < 0 ? "lower" : "higher"} than a year ago`
      : esc(HUB.site.tagline);

    const catalogue = `<div class="cards cards-3">${HUB.datasets.map(d => {
        const lead = leadSeries(d); const unit = lead.series.endsWith(UNIT_SUFFIX) ? "$/t" : d.unit;
        return `<a class="card" href="#dataset-${d.id}">
          <div class="card-cat">${esc(d.category)}</div>
          <div class="card-top"><h3>${esc(d.title)}</h3>
            <div class="card-latest"><b>${fmt(lead.value, unit)}</b><span>${esc(lead.series.replace(UNIT_SUFFIX, ""))}</span></div></div>
          ${sparkline(d.id, lead.series)}
          <p>${esc(d.description)}</p>
          <div class="card-foot">
            <span>${esc(d.unit)}</span><span>${esc(d.frequency)}</span>
            <span>${monthLabel(d.first_month)} – ${monthLabel(d.latest_month)}</span>
            ${d.status === "stale" ? `<span class="chip stale">Update overdue</span>` : ""}
          </div></a>`; }).join("")}</div>`;

    app.innerHTML = `
      <section class="home-hero">
        <div class="wrap hero-grid">
          <div class="hero-copy">
            <div class="eyebrow">Open data on India's oil, gas and petrochemicals</div>
            <h1>${headline}</h1>
            <p class="lede">${crude ? `The Indian Basket averaged $${fmt(crude.value, "$/bbl")} a barrel in ${monthLabel(crude.month)}. ` : ""}${HUB.datasets.length} monthly datasets covering crude and gas prices, fuel demand, refinery output
            and polymer trade. Cleaned from scattered government reports, free to chart and download.</p>
            <div class="hero-actions">
              <a class="btn primary" href="#datasets">Browse datasets</a>
              <a class="btn" href="#value-chain">See the value chain</a>
            </div>
          </div>
          <figure class="hero-chart" style="margin:0">
            <div class="hero-chart-head"><strong>Indian Basket crude oil</strong><span>$/bbl, monthly average</span></div>
            <div class="chart-box"><canvas id="chart" role="img" aria-label="Indian Basket crude oil price, monthly"></canvas></div>
          </figure>
        </div>
        <div class="wrap"><div class="kpi-strip" style="grid-template-columns:repeat(${(tiles.match(/class="kpi"/g) || []).length || 1}, minmax(0, 1fr))">${tiles}</div></div>
      </section>
      <div class="wrap page">
        <a class="teaser start" href="#guide">
          <div><div class="eyebrow">New to energy data?</div>
          <h2>Start with the guide</h2>
          <p class="note">How crude, refineries, fuels, gas and plastics fit together, which dataset answers which question, and a glossary of every term.</p></div>
          <span class="btn primary">Read the guide →</span></a>
        <div class="section-head" id="datasets" style="margin-top:36px"><div><h2>Datasets</h2>
          <p>Every series is monthly, sourced from official publications and downloadable as CSV.</p></div>
          <div class="hero-actions"><a class="btn primary" href="data/petrolens-data.zip" download>↓ Download all data (zip)</a>
          <a class="btn" href="data/DATA_DICTIONARY.md" target="_blank" rel="noopener">Data dictionary</a></div></div>
        ${catalogue}
        ${sourcesTeaser()}
        ${authorCard()}
      </div>`;

    const cd = HUB.data.crude_oil_prices;
    if (cd) {
      const name = Object.keys(cd.series)[0];
      drawLines(document.getElementById("chart"), cd.months, [{ name, color: css("--brand"),
        values: cd.months.map(m => cd.series[name][m] ?? null) }], "$/bbl");
    }
    if (location.hash === "#datasets") document.getElementById("datasets").scrollIntoView();
  }


  function datasetPage(id) {
    const ds = byId[id];
    if (!ds) { app.innerHTML = `<div class="panel">Dataset not found. <a href="#">Back to all datasets</a></div>`; return; }
    const data = HUB.data[id];
    const groups = measures(ds);
    const state = {
      measure: groups[0].key, range: "All",
      visible: Object.fromEntries(groups.map(g => [g.key, new Set(g.series.slice(0, 6))])),
    };

    app.innerHTML = `
      <div class="crumbs"><a href="#">Datasets</a> / ${esc(ds.category)}</div>
      <div class="page-head">
        <div><h1>${esc(ds.title)}</h1><p class="lede" style="max-width:720px">${esc(ds.description)}</p>
          ${(G.datasets || {})[ds.id] ? `<p class="understand-link"><a href="#dataset-${ds.id}" data-scroll="understand">New to this data? What it means and how to use it ↓</a></p>` : ""}</div>
        <button class="btn primary" id="dl">↓ Download CSV</button>
      </div>
      <dl class="meta-strip">
        <div><dt>Source</dt><dd><a href="${esc(ds.source_url)}" target="_blank" rel="noopener">${esc(ds.source)}</a></dd></div>
        <div><dt>Unit</dt><dd>${esc(ds.unit)}</dd></div>
        <div><dt>Frequency</dt><dd>${esc(ds.frequency)}</dd></div>
        <div><dt>Coverage</dt><dd>${monthLabel(ds.first_month)} – ${monthLabel(ds.latest_month)}</dd></div>
        <div><dt>Rows</dt><dd class="num">${ds.rows.toLocaleString("en-IN")}</dd></div>
      </dl>
      <div class="panel">
        <div class="controls">
          <div>${groups.length > 1 ? `<div class="seg" role="group" aria-label="Measure">${groups.map(g =>
            `<button data-measure="${g.key}" aria-pressed="${g.key === state.measure}">${esc(g.label)}</button>`).join("")}</div>` : ""}</div>
          <div id="range">${rangeButtons(state.range)}</div>
        </div>
        <div class="legend" id="legend"></div>
        <div class="chart-box"><canvas id="chart" aria-label="Chart of ${esc(ds.title)}" role="img"></canvas></div>
      </div>
      ${explainer(ds)}
      <div class="two-col">
        <div class="panel"><h2>Latest values</h2><div id="latest"></div></div>
        <div class="panel note">
          ${(ds.notes || []).length ? `<h2>Notes on this data</h2>${ds.notes.map(n => `<p>${esc(n)}</p>`).join("")}` : ""}
          <h2${(ds.notes || []).length ? ' style="margin-top:18px"' : ""}>How this dataset is updated</h2><p>${esc(ds.how_to_update)}</p>
          <p>Values are kept as published. Recent months are often provisional; when a newer source file arrives, the revised numbers replace them.</p>
        </div>
      </div>
      <div class="panel">
        <div class="controls"><h2 style="margin:0">Full data table</h2><button class="btn" id="toggle-table">Show table</button></div>
        <div id="table" hidden></div>
      </div>`;

    const render = () => {
      const group = groups.find(g => g.key === state.measure);
      const vis = state.visible[group.key];
      const unitLabel = group.key === "unit" ? "$/t" : ds.unit;
      document.getElementById("legend").innerHTML = group.series.map(s => {
        const c = colorAt(group.series.indexOf(s));
        return `<button data-series="${esc(s)}" aria-pressed="${vis.has(s)}"><span class="swatch" style="background:${c};border-color:${c}"></span>${esc(s.replace(UNIT_SUFFIX, ""))}</button>`;
      }).join("") + (group.series.length > 1 ? `<span class="legend-hint">Click to show or hide</span>` : "");

      const months = sliceRange(data.months, state.range);
      const lines = group.series.filter(s => vis.has(s)).map(s => ({
        name: s.replace(UNIT_SUFFIX, ""),
        color: colorAt(group.series.indexOf(s)),
        values: months.map(m => data.series[s][m] ?? null),
      }));
      drawLines(document.getElementById("chart"), months, lines, unitLabel, ds.chart === "step");

      document.getElementById("latest").innerHTML = `<table class="data"><thead><tr>
        <th>Series</th><th class="r">${asOf(ds, ds.latest_month)}</th><th class="r">m/m</th><th class="r">y/y</th></tr></thead><tbody>
        ${group.series.map(s => { const l = latestFor(ds, s); return `<tr><td>${esc(s.replace(UNIT_SUFFIX, ""))}</td>
          <td class="r num">${fmt(l.value, unitLabel)}</td><td class="r">${change(l.mom_pct, "")}</td><td class="r">${change(l.yoy_pct, "")}</td></tr>`; }).join("")}
        </tbody></table><p class="kpi-meta" style="margin:10px 0 0">Unit: ${esc(unitLabel)}</p>`;

      document.getElementById("table").innerHTML = `<div class="table-scroll"><table class="data"><thead><tr><th>Month</th>
        ${group.series.map(s => `<th class="r">${esc(s.replace(UNIT_SUFFIX, ""))}</th>`).join("")}</tr></thead><tbody>
        ${[...data.months].reverse().map(m => `<tr><td>${monthLabel(m)}</td>${group.series.map(s =>
          `<td class="r num">${fmt(data.series[s][m], unitLabel)}</td>`).join("")}</tr>`).join("")}
        </tbody></table></div>`;
    };

    const onClick = e => {
      const b = e.target.closest("button"); if (!b) return;
      if (b.dataset.measure) { state.measure = b.dataset.measure;
        app.querySelectorAll("[data-measure]").forEach(x => x.setAttribute("aria-pressed", x === b)); render(); }
      else if (b.dataset.range) { state.range = b.dataset.range;
        document.getElementById("range").innerHTML = rangeButtons(state.range); render(); }
      else if (b.dataset.series) { const v = state.visible[state.measure];
        v.has(b.dataset.series) ? v.size > 1 && v.delete(b.dataset.series) : v.add(b.dataset.series); render(); }
      else if (b.id === "dl") downloadCsv(ds);
      else if (b.id === "toggle-table") { const t = document.getElementById("table");
        t.hidden = !t.hidden; b.textContent = t.hidden ? "Show table" : "Hide table"; }
    };
    app.addEventListener("click", onClick);
    cleanup = () => app.removeEventListener("click", onClick);
    render();
  }

  function valueChain() {
    const refs = [
      ["crude_oil_prices", null, "Indian Basket crude"],
      ["domestic_gas_price", "Domestic gas (APM)", "Domestic gas (APM)"],
      ["polymer_trade", "PE imports $/t", "PE import unit value"],
      ["polymer_trade", "PP imports $/t", "PP import unit value"],
      ["polymer_trade", "PVC imports $/t", "PVC import unit value"],
    ].filter(([id, s]) => byId[id] && (!s || HUB.data[id].series[s])).map(([id, s, name]) => {
      const series = s ?? Object.keys(HUB.data[id].series)[0];
      return { id, name, unit: series.endsWith(UNIT_SUFFIX) ? "$/t" : byId[id].unit, values: HUB.data[id].series[series] || {} };
    });
    const common = [...new Set(refs.flatMap(r => Object.keys(r.values)))].sort()
      .filter(m => refs.every(r => r.values[m] != null));
    if (refs.length < 2 || !common.length) {
      app.innerHTML = `<section class="hero"><div class="eyebrow">Value chain view</div><h1>From crude to polymer, on one scale</h1>
        <p class="lede">This view compares crude, natural gas and polymer prices on one indexed scale. It switches on once the
        gas price and polymer trade datasets are loaded. For now, see <a href="#dataset-crude_oil_prices">crude oil prices</a>.</p></section>`;
      return;
    }
    const state = { base: common[0], range: "All" };

    app.innerHTML = `
      <section class="hero">
        <div class="eyebrow">Value chain view</div>
        <h1>From crude to polymer, on one scale</h1>
        <p class="lede">Feedstock and product prices indexed to 100 in a base month you choose, so you can see
        how far, and how fast, movements in crude and gas pass through to polymer prices.</p>
      </section>
      <div class="panel">
        <div class="controls">
          <label class="note">Base month (= 100)&nbsp;
            <select id="base" class="btn" style="padding:6px 10px">${common.map(m =>
              `<option value="${m}">${monthLabel(m)}</option>`).join("")}</select></label>
          <div id="range">${rangeButtons(state.range)}</div>
        </div>
        <div class="legend">${refs.map((r, i) => `<span class="chip"><span class="swatch" style="background:${colorAt(i)};border-color:${colorAt(i)}"></span>${esc(r.name)}</span>`).join("")}</div>
        <div class="chart-box"><canvas id="chart" role="img" aria-label="Indexed value chain prices"></canvas></div>
      </div>
      <div class="two-col">
        <div class="panel"><h2>Change since base month</h2><div id="since"></div></div>
        <div class="panel note"><h2>Reading this chart</h2>
          <p>Each line is divided by its own value in the base month and multiplied by 100. A line at 120 is 20% above its base-month level.</p>
          <p>Polymer lines use the average import value per tonne (customs value ÷ quantity). It's a good proxy for landed price but not a quoted market price.</p>
          <p>Only months where every series has data are shown.</p></div>
      </div>`;

    const render = () => {
      const months = sliceRange(common.filter(m => m >= state.base), state.range);
      const lines = refs.map((r, i) => ({ name: r.name, color: colorAt(i),
        values: months.map(m => +(r.values[m] / r.values[state.base] * 100).toFixed(1)) }));
      drawLines(document.getElementById("chart"), months, lines, "Index (base = 100)");
      const last = common[common.length - 1];
      document.getElementById("since").innerHTML = `<table class="data"><thead><tr><th>Series</th>
        <th class="r">${monthLabel(state.base)}</th><th class="r">${monthLabel(last)}</th><th class="r">Change</th></tr></thead><tbody>
        ${refs.map(r => { const a = r.values[state.base], b = r.values[last], p = (b / a - 1) * 100;
          return `<tr><td>${esc(r.name)}</td><td class="r num">${fmt(a, r.unit)}</td><td class="r num">${fmt(b, r.unit)}</td>
          <td class="r">${change(+p.toFixed(1), "")}</td></tr>`; }).join("")}</tbody></table>`;
    };
    document.getElementById("base").addEventListener("change", e => { state.base = e.target.value; render(); });
    document.getElementById("range").addEventListener("click", e => {
      const b = e.target.closest("[data-range]"); if (!b) return;
      state.range = b.dataset.range; document.getElementById("range").innerHTML = rangeButtons(state.range); render();
    });
    render();
  }

  /* ---------- Explainers and Guide ---------- */
  const G = HUB.site.guide || {};
  const glossary = G.glossary || [];
  const termId = t => "term-" + t.toLowerCase().replace(/[^a-z0-9]+/g, "-");

  function explainer(ds) {
    const g = (G.datasets || {})[ds.id];
    if (!g) return "";
    const known = new Set(glossary.map(x => x.term));
    return `<section class="explain" id="understand">
      <h2>Understanding this data</h2>
      <div class="explain-grid">
        <div class="explain-card"><h3>What it is</h3><p>${esc(g.what)}</p></div>
        <div class="explain-card"><h3>Why it matters</h3><p>${esc(g.why)}</p></div>
        <div class="explain-card"><h3>Where it comes from</h3><p>${esc(g.source)}</p>
          <p><a href="${esc(ds.source_url)}" target="_blank" rel="noopener">Open the original source ↗</a></p></div>
        <div class="explain-card"><h3>Who can use it, and how</h3><ul>${(g.uses || []).map(u => {
          const [who, ...rest] = u.split(": "); return rest.length ? `<li><strong>${esc(who)}:</strong> ${esc(rest.join(": "))}</li>` : `<li>${esc(u)}</li>`;
        }).join("")}</ul></div>
      </div>
      <div class="explain-grid two">
        <div class="explain-card tint"><h3>Reading the numbers</h3><ul>${(g.reading || []).map(r => `<li>${esc(r)}</li>`).join("")}</ul></div>
        <div class="explain-card tint"><h3>Terms on this page</h3><dl class="mini-gloss">${(g.terms || []).filter(t => known.has(t)).map(t =>
          `<div><dt><a href="#guide" data-term="${esc(termId(t))}">${esc(t)}</a></dt><dd>${esc(glossary.find(x => x.term === t).def)}</dd></div>`).join("")}</dl></div>
      </div>
    </section>`;
  }

  function guidePage() {
    const chain = [
      ["Crude oil", "Imported mostly from the Gulf and priced off the Indian Basket", ["crude_oil_prices"]],
      ["Refineries", "Crude is processed into fuels and feedstocks", ["crude_processing"]],
      ["Fuels and feedstocks", "Diesel, petrol, LPG, jet fuel, naphtha and more", ["petroleum_production", "petroleum_consumption"]],
      ["Natural gas", "Domestic gas priced by government formula, used for CNG, piped gas, fertiliser and power", ["domestic_gas_price"]],
      ["Polymers", "Naphtha and gas become plastics like PE, PP and PVC. India imports a large share", ["polymer_trade"]],
    ];
    const dsLink = id => byId[id] ? `<a href="#dataset-${id}">${esc(byId[id].title)}</a>` : "";
    app.innerHTML = `
      <section class="hero">
        <div class="eyebrow">Guide</div>
        <h1>How to read India's oil and gas data</h1>
        <p class="lede">New to energy data? Start here: how the pieces fit together, which dataset answers which
        question, and what the jargon means.</p>
      </section>
      <section class="panel">
        <h2>The value chain, from crude to plastics</h2>
        <ol class="chain">${chain.map(([t, d, ids], i) => `<li><span class="chain-n">${i + 1}</span><div><strong>${esc(t)}</strong>
          <p>${esc(d)}</p><p class="chain-ds">${ids.map(dsLink).filter(Boolean).join(" · ")}</p></div></li>`).join("")}</ol>
      </section>
      <section class="panel">
        <h2>Which dataset answers my question?</h2>
        <table class="data"><thead><tr><th>If you want to know…</th><th>Look at</th></tr></thead><tbody>
        ${(G.questions || []).map(q => `<tr><td>${esc(q.q)}</td><td>${q.ids.map(dsLink).filter(Boolean).join("<br>")}</td></tr>`).join("")}
        </tbody></table>
      </section>
      <section class="panel" id="glossary">
        <div class="controls"><h2 style="margin:0">Glossary</h2>
          <input id="gloss-q" class="btn" type="search" placeholder="Search, e.g. APM" aria-label="Search the glossary" style="min-width:260px"></div>
        <dl class="gloss" id="gloss-list">${glossary.map(x => `<div id="${termId(x.term)}"><dt>${esc(x.term)}</dt><dd>${esc(x.def)}</dd></div>`).join("")}</dl>
        <p class="note" id="gloss-empty" hidden>No matching term. Try another word.</p>
      </section>
      <div class="two-col">
        <section class="panel"><h2>Units and rules of thumb</h2><ul class="note">${(G.conversions || []).map(c => `<li>${esc(c)}</li>`).join("")}</ul></section>
        <section class="panel"><h2>Good practice</h2><ul class="note">
          <li>Recent months are often provisional: check the source again before quoting a final number.</li>
          <li>Indian sources use the April–March financial year. This site shows calendar months.</li>
          <li>Each dataset page explains breaks in a series, for example a change in a price formula.</li>
          <li>When you use the data, cite Petrolens and the original government source.</li>
        </ul></section>
      </div>`;
    const q = document.getElementById("gloss-q");
    q.addEventListener("input", () => {
      const v = q.value.trim().toLowerCase(); let shown = 0;
      document.querySelectorAll("#gloss-list > div").forEach(d => { const hit = !v || d.innerText.toLowerCase().includes(v); d.hidden = !hit; shown += hit; });
      document.getElementById("gloss-empty").hidden = shown > 0;
    });
    const t = sessionStorage.getItem("jumpTerm");
    if (t) { sessionStorage.removeItem("jumpTerm"); const el = document.getElementById(t);
      if (el) { setTimeout(() => { el.scrollIntoView({ block: "center" }); el.classList.add("flash"); }, 50); } }
  }

  /* ---------- Sources directory ---------- */
  const STATUS = {
    in_hub: { label: "In the hub", cls: "in" },
    next: { label: "Next to add", cls: "next" },
    reference: { label: "Reference", cls: "ref" },
  };
  const allSources = () => (HUB.site.sources || []).flatMap(sec => sec.sources);

  function sourcesPage() {
    const sections = HUB.site.sources || [];
    const counts = Object.fromEntries(Object.keys(STATUS).map(k => [k, allSources().filter(s => s.status === k).length]));
    let filter = "all";

    app.innerHTML = `
      <section class="hero">
        <div class="eyebrow">Sources</div>
        <h1>Every public source for India's oil, gas and petrochemical data</h1>
        <p class="lede">${allSources().length} sources in ${sections.length} sections: what each one covers, how often it
        updates, and whether the hub already uses it. All are official or widely used public sources.</p>
      </section>
      <div class="src-bar">
        <div class="seg" role="group" aria-label="Filter by status" id="src-filter">
          <button data-filter="all" aria-pressed="true">All (${allSources().length})</button>
          ${Object.entries(STATUS).map(([k, v]) => `<button data-filter="${k}" aria-pressed="false">${v.label} (${counts[k]})</button>`).join("")}
        </div>
        <nav class="src-jump" aria-label="Sections">${sections.map(sec => `<a href="#sources" data-jump="${esc(sec.id)}">${esc(sec.title)}</a>`).join("")}</nav>
      </div>
      <div id="src-list"></div>`;

    const render = () => {
      document.getElementById("src-list").innerHTML = sections.map(sec => {
        const list = sec.sources.filter(s => filter === "all" || s.status === filter);
        if (!list.length) return "";
        return `<section class="src-section" id="src-${esc(sec.id)}">
          <h2>${esc(sec.title)} <span class="src-count">${list.length}</span></h2>
          <p class="note">${esc(sec.intro || "")}</p>
          <div class="cards">${list.map(s => {
            const st = STATUS[s.status] || STATUS.reference;
            const ds = (s.datasets || []).filter(id => byId[id]);
            return `<article class="card src-card">
              <div class="src-head"><h3>${esc(s.name)}</h3><span class="chip status-${st.cls}">${st.label}</span></div>
              <div class="src-pub">${esc(s.publisher)}</div>
              <p>${esc(s.covers)}</p>
              <dl class="src-meta">
                <div><dt>Updates</dt><dd>${esc(s.frequency)}</dd></div>
                <div><dt>Format</dt><dd>${esc(s.format)}</dd></div>
                <div><dt>Access</dt><dd>${esc(s.access)}</dd></div>
              </dl>
              ${ds.length ? `<div class="src-ds">Used for: ${ds.map(id => `<a href="#dataset-${id}">${esc(byId[id].title)}</a>`).join(", ")}</div>` : ""}
              <a class="src-link" href="${esc(s.url)}" target="_blank" rel="noopener">Open source ↗</a>
            </article>`; }).join("")}</div></section>`;
      }).join("");
    };

    const onClick = e => {
      const f = e.target.closest("[data-filter]");
      if (f) { filter = f.dataset.filter;
        document.querySelectorAll("[data-filter]").forEach(b => b.setAttribute("aria-pressed", b === f)); render(); return; }
      const j = e.target.closest("[data-jump]");
      if (j) { e.preventDefault(); document.getElementById(`src-${j.dataset.jump}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); }
    };
    app.addEventListener("click", onClick);
    cleanup = () => app.removeEventListener("click", onClick);
    render();
  }

  /* "Built by" card, from site.author in config/datasets.yaml */
  function authorCard() {
    const a = HUB.site.author;
    if (!a) return "";
    const initials = a.name.split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase();
    const link = /^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(a.linkedin || "")
      ? `<a class="btn primary" href="${esc(a.linkedin)}" target="_blank" rel="noopener">Connect on LinkedIn ↗</a>` : "";
    return `<section class="author" id="author">
      <div class="author-mark" aria-hidden="true">${esc(initials)}</div>
      <div>
        <div class="eyebrow">Built by</div>
        <h2>${esc(a.name)}</h2>
        <div class="author-role">${esc(a.role)}</div>
        <p>${esc(a.bio)}</p>
        ${link}
      </div></section>`;
  }

  function about() {
    app.innerHTML = `<article class="prose">
      <div class="eyebrow">About &amp; method</div>
      <h1>Why this exists</h1>
      <p>India publishes a lot of data on oil, gas and petrochemicals, but it's spread across PDFs, script-driven web
      tables and trade portals, in inconsistent formats. Analysts, small manufacturers, students and journalists end
      up cleaning the same numbers again and again. This hub does that cleaning once, in the open, and shares the
      result as consistent monthly tables.</p>
      <h2>Method</h2>
      <ol>
        <li><strong>Collect</strong> the official file from each source every month.</li>
        <li><strong>Parse</strong> it into one standard shape: month, series, value, unit.</li>
        <li><strong>Check</strong> for gaps, negative numbers and suspicious jumps before publishing.</li>
        <li><strong>Publish</strong> charts and downloadable CSVs. Provisional months are replaced when sources revise them.</li>
      </ol>
      <p>The cleaning code is open, so every number can be traced back to its source file.</p>
      <h2>Sources</h2>
      <p>The datasets below are built today. For the full directory of public sources, including those planned next, see the <a href="#sources">Sources page</a>.</p>
      <table class="data"><thead><tr><th>Dataset</th><th>Source</th><th>Frequency</th></tr></thead><tbody>
      ${HUB.datasets.map(d => `<tr><td><a href="#dataset-${d.id}">${esc(d.title)}</a></td>
        <td><a href="${esc(d.source_url)}" target="_blank" rel="noopener">${esc(d.source)}</a></td><td>${esc(d.frequency)}</td></tr>`).join("")}
      </tbody></table>
      <h2>Use the data</h2>
      <p><a href="data/petrolens-data.zip" download>Download every dataset as one zip</a> (CSV files, data dictionary
      and source lists), or use the permanent CSV links in Python, R or Excel, for example
      <code>https://nikhil25mar.github.io/petrolens/data/crude_oil_prices.csv</code>.</p>
      <h2>Licence</h2><p>${esc(HUB.site.licence)}. Code is MIT-licensed. Please cite this hub and the original source.</p>
      <h2>Disclaimer</h2><p>This is an independent project. It is not an official Government of India website and is not
      affiliated with PPAC, the Ministry of Petroleum &amp; Natural Gas or the Ministry of Commerce &amp; Industry. Figures are
      reproduced as published; recent months are often provisional. Always check important numbers against the original source.</p>
      ${authorCard()}
    </article>`;
  }

  /* ---------- router ---------- */
  function route() {
    // Routes: #  #dataset-<id>  #value-chain  #about  (plain hashes work everywhere)
    const hash = location.hash.replace(/^#\/?/, "");
    const page = hash.startsWith("dataset-") ? "dataset" : hash;
    const arg = page === "dataset" ? hash.slice(8) : null;
    document.querySelectorAll("[data-nav]").forEach(a => a.classList.toggle("active",
      (a.dataset.nav === "home" && (!page || page === "dataset" || page === "datasets")) || a.dataset.nav === page));
    if (chart) { chart.destroy(); chart = null; }
    if (cleanup) { cleanup(); cleanup = null; }
    app.className = (!page || page === "datasets") ? "" : "wrap page";
    if (page === "dataset") datasetPage(arg);
    else if (page === "value-chain") valueChain();
    else if (page === "about") about();
    else if (page === "sources") sourcesPage();
    else if (page === "guide") guidePage();
    else home();
    const titles = { "value-chain": "Value chain", sources: "Sources", about: "About & method", guide: "Guide & glossary" };
    const dsTitle = page === "dataset" && byId[arg] ? byId[arg].title : null;
    document.title = (dsTitle || titles[page]) ? `${dsTitle || titles[page]} · ${HUB.site.name}` : HUB.site.name;
    if (page !== "datasets") window.scrollTo(0, 0);
  }

  document.getElementById("site-name").textContent = HUB.site.name;
  document.title = HUB.site.name;
  document.getElementById("sample-banner").hidden = !HUB.site.is_sample;
  document.getElementById("footer-licence").textContent = HUB.site.licence;
  document.getElementById("footer-name").textContent = HUB.site.name;
  document.getElementById("footer-tagline").textContent = HUB.site.tagline + ".";
  const author = HUB.site.author;
  if (author) {
    document.getElementById("footer-author").textContent = `${author.name} · ${author.role}`;
    if (/^https:\/\/([a-z]+\.)?linkedin\.com\//i.test(author.linkedin || "")) {
      const li = document.getElementById("footer-linkedin");
      li.href = author.linkedin; li.hidden = false;
    }
  }
  document.getElementById("footer-updated").textContent = `Data built ${HUB.site.generated_at}`;
  document.getElementById("footer-ds").innerHTML = HUB.datasets.map(d => `<li><a href="#dataset-${d.id}">${esc(d.title)}</a></li>`).join("");
  document.addEventListener("click", e => {
    const a = e.target.closest("a[data-term], a[data-scroll]");
    if (!a) return;
    if (a.dataset.term) sessionStorage.setItem("jumpTerm", a.dataset.term);
    if (a.dataset.scroll) { e.preventDefault(); document.getElementById(a.dataset.scroll)?.scrollIntoView({ behavior: "smooth" }); }
  });
  window.addEventListener("hashchange", route);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", route);
  route();
})();
