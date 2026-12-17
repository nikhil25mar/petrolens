/* Petrolens - front end.
   Reads window.HUB (written by the pipeline into data/bundle.js) and renders
   pages by URL hash: #/  #dataset-<id>  #compare  #guide  #sources  #about */
(() => {
  const HUB = window.HUB;
  const app = document.getElementById("app");
  if (!HUB) {
    app.innerHTML = `<div class="panel">No data found. Please try again later.</div>`;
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
    if (/%/.test(unit)) return `${v > 0 ? "+" : ""}${v.toLocaleString("en-IN", { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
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
  const MONO = Chart.defaults.font.family;   // Plex has tabular figures for numbers

  function drawLines(canvas, labels, lines, unitLabel, stepped = false, type = "line", zeroLine = false) {
    if (chart) chart.destroy();
    const grid = css("--grid"), ink2 = css("--ink-2"), ink3 = css("--ink-3");
    chart = new Chart(canvas, {
      type,
      data: {
        labels: labels.map(l => /^\d{4}-\d{2}$/.test(l) ? monthLabel(l) : l),
        datasets: lines.map(l => ({
          label: l.name, data: l.values, borderColor: l.color, backgroundColor: l.color,
          borderRadius: type === "bar" ? 4 : 0, maxBarThickness: 28, borderSkipped: false,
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
          y: { grid: { color: ctx => (zeroLine && ctx.tick && ctx.tick.value === 0 && /%/.test(unitLabel)) ? ink3 : grid,
                       lineWidth: ctx => (zeroLine && ctx.tick && ctx.tick.value === 0 && /%/.test(unitLabel)) ? 1.5 : 1 }, border: { display: false },
               title: { display: true, text: unitLabel, color: ink3, font: { size: 12 } },
               ticks: { color: ink2, font: { family: MONO, size: 12 }, callback: v => Number.isInteger(v) && !/%/.test(unitLabel) ? v.toLocaleString("en-IN") : fmt(v, unitLabel) } },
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
      <div>
      <h2>${allSources().length} public data sources, in ${sections.length} sections</h2>
      <p class="note">${sections.map(s => esc(s.title)).join(" · ")}</p></div>
      <span class="btn">See all sources</span></a>`;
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

  /* ---------- Plain-language highlights from the latest data ---------- */
  function highlights() {
    const out = [];
    const D = id => HUB.data[id];
    const v = (id, s, m) => (D(id) && D(id).series[s] || {})[m];
    const ly = m => `${+m.slice(0, 4) - 1}${m.slice(4)}`;
    const pct = (a, b) => (a != null && b) ? (a / b - 1) * 100 : null;
    const dir = p => p == null ? "" : `${Math.abs(p).toFixed(1)}% ${p >= 0 ? "higher" : "lower"} than a year earlier`;
    const sumAll = (id, m, keep = () => true) => Object.entries(D(id).series).filter(([s]) => keep(s))
      .reduce((t, [, vals]) => t + (vals[m] || 0), 0);
    const last = id => byId[id] ? byId[id].latest_month : null;
    const link = (id, q = "") => `<a href="#dataset-${id}${q}">See the chart</a>`;

    if (byId.crude_oil_prices) {
      const c = completeMonth(byId.crude_oil_prices, Object.keys(D("crude_oil_prices").series)[0]);
      out.push(`<strong>Crude:</strong> India's crude basket averaged <b>$${fmt(c.value, "$/bbl")} a barrel</b> in ${monthLabel(c.month)}, ${dir(c.yoy_pct)}. ${link("crude_oil_prices")}`);
    }
    if (byId.global_crude_benchmarks) {
      const m = last("global_crude_benchmarks"), b = v("global_crude_benchmarks", "Brent", m), du = v("global_crude_benchmarks", "Dubai", m);
      const ib = byId.crude_oil_prices ? v("crude_oil_prices", Object.keys(D("crude_oil_prices").series)[0], m) : null;
      if (b != null) out.push(`<strong>World oil:</strong> Brent averaged <b>$${fmt(b, "$/bbl")} a barrel</b> in ${monthLabel(m)}, ${dir(pct(b, v("global_crude_benchmarks", "Brent", ly(m))))}${du != null ? `; Gulf crude (Dubai) was $${fmt(du, "$/bbl")}` : ""}${ib != null ? ` and India's basket $${fmt(ib, "$/bbl")}` : ""}. ${link("global_crude_benchmarks")}`);
    }
    if (byId.domestic_gas_price) {
      const m = last("domestic_gas_price"), f = v("domestic_gas_price", "Domestic gas price (formula)", m), a = v("domestic_gas_price", "Domestic gas (APM)", m);
      if (f != null) out.push(`<strong>Gas:</strong> the domestic gas price for ${monthLabel(m)} is <b>$${fmt(f, "$/MMBtu")}/MMBtu</b>, ${dir(pct(f, v("domestic_gas_price", "Domestic gas price (formula)", ly(m))))}${a != null && a < f ? `. Gas from legacy fields (APM) stays capped at $${fmt(a, "$/MMBtu")}` : ""}. ${link("domestic_gas_price")}`);
    }
    if (byId.global_gas_benchmarks) {
      const m = last("global_gas_benchmarks"), g = s => v("global_gas_benchmarks", s, m);
      const jp = g("Japan LNG import price"), eu = g("Europe (TTF)"), us = g("US (Henry Hub)");
      const dom = byId.domestic_gas_price ? v("domestic_gas_price", "Domestic gas price (formula)", m) : null;
      if (jp != null) out.push(`<strong>World gas:</strong> in ${monthLabel(m)} Asian LNG (Japan) cost <b>$${fmt(jp, "$/MMBtu")}/MMBtu</b>, Europe $${fmt(eu, "$/MMBtu")} and the US $${fmt(us, "$/MMBtu")}${dom != null ? `, against India's domestic gas price of $${fmt(dom, "$/MMBtu")}` : ""}. ${link("global_gas_benchmarks")}`);
    }
    if (byId.petroleum_consumption) {
      const m = last("petroleum_consumption"), t = sumAll("petroleum_consumption", m), t0 = sumAll("petroleum_consumption", ly(m));
      const d = pct(v("petroleum_consumption", "HSD (Diesel)", m), v("petroleum_consumption", "HSD (Diesel)", ly(m)));
      const p = pct(v("petroleum_consumption", "MS (Petrol)", m), v("petroleum_consumption", "MS (Petrol)", ly(m)));
      const sg = x => x == null ? "–" : `${x >= 0 ? "+" : "−"}${Math.abs(x).toFixed(1)}%`;
      out.push(`<strong>Fuel demand:</strong> India used <b>${fmt(t / 1000, "x")} million tonnes</b> of petroleum products in ${monthLabel(m)}, ${dir(pct(t, t0))} (diesel ${sg(d)}, petrol ${sg(p)}). ${link("petroleum_consumption", "&v=yoy")}`);
    }
    if (byId.crude_processing) {
      const m = last("crude_processing"), t = sumAll("crude_processing", m), t0 = sumAll("crude_processing", ly(m));
      out.push(`<strong>Refining:</strong> refineries processed <b>${fmt(t / 1000, "x")} million tonnes</b> of crude in ${monthLabel(m)}, ${dir(pct(t, t0))}. ${link("crude_processing")}`);
    }
    if (byId.petroleum_production && byId.petroleum_consumption) {
      const m = [last("petroleum_production"), last("petroleum_consumption")].sort()[0];
      const pr = v("petroleum_production", "HSD (Diesel)", m), co = v("petroleum_consumption", "HSD (Diesel)", m);
      if (pr != null && co != null) out.push(`<strong>Diesel balance:</strong> in ${monthLabel(m)} refineries made <b>${fmt(pr, "tonnes")} thousand tonnes</b> of diesel and India used ${fmt(co, "tonnes")}, leaving about ${fmt(pr - co, "tonnes")} thousand tonnes ${pr >= co ? "available for export" : "to be imported"}. ${link("petroleum_production")}`);
    }
    if (byId.polymer_trade) {
      const m = last("polymer_trade"), imp = s => s.endsWith(" imports");
      const t = sumAll("polymer_trade", m, imp), t0 = sumAll("polymer_trade", ly(m), imp), pe = v("polymer_trade", "PE imports $/t", m);
      out.push(`<strong>Plastics:</strong> India imported <b>${fmt(t, "tonnes")} tonnes</b> of PE, PP and PVC in ${monthLabel(m)}, ${dir(pct(t, t0))}${pe ? `. Polyethylene landed at about $${fmt(pe, "$/t")} a tonne` : ""}. ${link("polymer_trade")}`);
    }
    if (!out.length) return "";
    return `<section class="highlights"><div class="section-head"><div><h2>What the latest data says</h2>
      <p>Written automatically from the newest official figures each time the data is updated.</p></div></div>
      <ul>${out.map(x => `<li>${x}</li>`).join("")}</ul></section>`;
  }

  /* One reading in the home strip: latest value, y/y change and a 24-month trace */
  function reading(id, series, label, color, opts = {}) {
    const ds = byId[id], d = HUB.data[id]; if (!ds || !d) return "";
    const months = d.months.filter(m => !(ds.partial_latest && m === ds.latest_month));   // complete months only
    const get = opts.total ? (m => { const v = Object.values(d.series).map(x => x[m]).filter(x => x != null); return v.length ? v.reduce((a, b) => a + b, 0) : null; })
                           : (m => (d.series[series] || {})[m] ?? null);
    const m = [...months].reverse().find(x => get(x) != null); if (!m) return "";
    const v = get(m), b = get(`${+m.slice(0, 4) - 1}${m.slice(4)}`);
    const pct = b ? (v / b - 1) * 100 : null;
    const vals = months.slice(months.indexOf(m) - 23, months.indexOf(m) + 1).map(get).filter(x => x != null);
    const lo = Math.min(...vals), hi = Math.max(...vals), span = hi - lo || 1;
    const line = vals.map((x, i) => `${i ? "L" : "M"}${(i / (vals.length - 1) * 100).toFixed(1)},${(27 - (x - lo) / span * 24).toFixed(1)}`).join("");
    const shown = opts.scale ? v / opts.scale : v, unit = opts.unit || ds.unit;
    return `<a class="reading" href="#dataset-${id}" title="${esc(ds.title)}">
      <div class="reading-top"><span>${esc(label)}</span><span>${MONTHS[+m.slice(5) - 1]} ${m.slice(2, 4)}</span></div>
      <div class="reading-v">${fmt(shown, opts.fmtUnit || unit)}<small>${esc(unit)}</small></div>
      <div class="reading-row"><span>${pct == null ? "–" : `${pct >= 0 ? "▲" : "▼"} ${Math.abs(pct).toFixed(1)}%`}</span>
      <svg viewBox="0 0 100 30" preserveAspectRatio="none" aria-hidden="true"><path d="${line}" style="stroke:${color}"/></svg></div></a>`;
  }

  function home() {
    const readings = [
      reading("crude_oil_prices", "Indian Basket", "Indian Basket", "var(--crude)"),
      reading("global_crude_benchmarks", "Brent", "Brent", "var(--crude)"),
      reading("global_gas_benchmarks", "Japan LNG import price", "Asian LNG", "var(--gas)"),
      reading("domestic_gas_price", "Domestic gas price (formula)", "Domestic gas", "var(--gas)", { unit: "$/MMBtu" }),
      reading("petroleum_consumption", "HSD (Diesel)", "Diesel demand", "var(--fuel)"),
      reading("crude_processing", null, "Crude refined", "var(--fuel)", { total: true, scale: 1000, unit: "mt", fmtUnit: "x" }),
      reading("polymer_trade", "PE imports $/t", "PE import price", "var(--poly)", { unit: "$/t" }),
    ].filter(Boolean);

    const catalogue = `<div class="cards cards-3">${HUB.datasets.map(d => {
        const lead = leadSeries(d); const unit = lead.series.endsWith(UNIT_SUFFIX) ? "$/t" : d.unit;
        return `<a class="card" href="#dataset-${d.id}">
          <div class="card-cat">${esc(d.category)}</div>
          <div class="card-top"><h3>${esc(d.title)}</h3>
            <div class="card-latest"><b>${fmt(lead.value, unit)} <small>${esc(unit)}</small></b><span>${esc(lead.series.replace(UNIT_SUFFIX, ""))}, ${asOf(d, lead.month)}</span></div></div>
          ${sparkline(d.id, lead.series)}
          <p>${esc(d.description)}</p>
          <div class="card-foot">
            <span>${esc(d.unit)}</span><span>${esc(d.frequency)}</span>
            <span>${monthLabel(d.first_month)} – ${monthLabel(d.latest_month)}</span>
            ${d.status === "stale" ? `<span class="chip stale">Update overdue</span>` : ""}
          </div></a>`; }).join("")}</div>`;

    const hasBrent = byId.global_crude_benchmarks && HUB.data.global_crude_benchmarks.series.Brent;
    app.innerHTML = `
      <section class="home-hero">
        ${readings.length ? `<div class="readings" aria-label="Latest readings">${readings.join("")}</div>
        <div class="wrap readings-note">Latest complete month, change on a year earlier, and the last 24 months. Select a reading to open its dataset.</div>` : ""}
        <div class="wrap hero-grid">
          <div class="hero-copy">
            <h1>India's oil and gas system, reading by reading</h1>
            <p class="lede">${HUB.datasets.length} monthly datasets on crude and gas prices, fuel demand, refinery output and polymer trade,
            cleaned from official sources. Free to chart, compare and download.</p>
            <div class="hero-actions">
              <a class="btn primary" href="#datasets">Browse ${HUB.datasets.length} datasets</a>
              <a class="btn" href="#compare">Compare series</a>
            </div>
          </div>
          <figure class="hero-chart">
            <div class="hero-chart-head"><strong>${hasBrent ? "India pays close to the world price for crude" : "Indian Basket crude oil"}</strong>
              <div class="hero-key"><span><i style="background:var(--crude)"></i>Indian Basket</span>${hasBrent ? `<span><i style="background:#6E8798"></i>Brent</span>` : ""}</div></div>
            <div class="chart-box"><canvas id="chart" role="img" aria-label="Indian Basket crude oil price${hasBrent ? " and Brent" : ""}, monthly, $/bbl"></canvas></div>
            <figcaption>$/bbl, monthly average, last 10 years. Sources: PPAC${hasBrent ? ", World Bank" : ""}.</figcaption>
          </figure>
        </div>
      </section>
      <div class="wrap page">
        ${highlights()}
        <a class="teaser start" href="#guide">
          <div><h2>New to energy data? Start with the guide</h2>
          <p class="note">How crude, refineries, fuels, gas and plastics fit together, which dataset answers which question, and a glossary of every term.</p></div>
          <span class="btn primary">Read the guide</span></a>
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
      const months = cd.months.slice(-120);
      const lines = [];
      if (hasBrent) lines.push({ name: "Brent", color: "#6E8798", values: months.map(m => HUB.data.global_crude_benchmarks.series.Brent[m] ?? null) });
      lines.push({ name: "Indian Basket", color: css("--crude"), values: months.map(m => cd.series[name][m] ?? null) });
      drawLines(document.getElementById("chart"), months, lines, "$/bbl");
      chart.data.datasets.forEach(d => { d.borderWidth = d.label === "Brent" ? 1.6 : 2.4; }); chart.update("none");
    }
    if (location.hash === "#datasets") document.getElementById("datasets").scrollIntoView();
  }


  /* ---------- Views: financial-year aggregation and y/y change ---------- */
  const isPrice = unit => /\$/.test(unit);
  const fyOf = m => { const y = +m.slice(0, 4), n = +m.slice(5); return n >= 4 ? y : y - 1; };
  const fyLabel = y => `FY${y}-${String(y + 1).slice(2)}`;

  /* Returns {labels, keys, get(series)->values[]} for the chosen frequency and view. */
  function buildView(ds, series, freq, view, unitLabel) {
    const d = HUB.data[ds.id];
    let keys, valueOf;
    if (freq === "FY") {
      const byFy = {};
      for (const m of d.months) (byFy[fyOf(m)] ??= []).push(m);
      // complete financial years only (12 months, and the latest month is not a partial one)
      keys = Object.keys(byFy).map(Number).sort().filter(y => byFy[y].length === 12 &&
        !(ds.partial_latest && byFy[y].includes(ds.latest_month)));
      valueOf = (s, y) => {
        const vals = byFy[y].map(m => d.series[s][m]).filter(v => v != null);
        if (vals.length < 12) return null;
        const sum = vals.reduce((a, b) => a + b, 0);
        return +(isPrice(unitLabel) ? sum / vals.length : sum).toFixed(3);
      };
    } else {
      keys = d.months;
      valueOf = (s, m) => d.series[s][m] ?? null;
    }
    const prevKey = k => freq === "FY" ? k - 1 : `${+k.slice(0, 4) - 1}${k.slice(4)}`;
    const get = s => keys.map(k => {
      const v = valueOf(s, k);
      if (view !== "yoy" || v == null) return v;
      const p = (freq === "FY" ? keys.includes(prevKey(k)) : true) ? valueOf(s, prevKey(k)) : null;
      return p ? +((v / p - 1) * 100).toFixed(1) : null;
    });
    return { keys, labels: keys.map(k => freq === "FY" ? fyLabel(k) : monthLabel(k)), get };
  }

  function sliceKeys(n, range, freq) {
    const per = freq === "FY" ? 1 : 12;
    const yrs = { "1Y": 1, "2Y": 2, "5Y": 5, "10Y": 10 }[range];
    return yrs ? Math.max(0, n - yrs * per) : 0;
  }

  function citation(ds) {
    const today = new Date(); const d = `${today.getDate()} ${MONTHS[today.getMonth()]} ${today.getFullYear()}`;
    return `${ds.source}. "${ds.title}", ${monthLabel(ds.first_month)} to ${monthLabel(ds.latest_month)}. ` +
      `Compiled by Petrolens (Nikhil Ranjan), ${location.origin}${location.pathname}#dataset-${ds.id}. Accessed ${d}.`;
  }

  async function copyText(text, btn, done = "Copied ✓") {
    try { await navigator.clipboard.writeText(text); }
    catch { const t = Object.assign(document.createElement("textarea"), { value: text }); document.body.appendChild(t); t.select(); document.execCommand("copy"); t.remove(); }
    const old = btn.innerHTML; btn.textContent = done; setTimeout(() => (btn.innerHTML = old), 1600);
  }

  /* Chart as a PNG with a title, a legend and a source line, for reports and slides. */
  function exportChartPng(title, source, filename) {
    const c = document.getElementById("chart"), ch = Chart.getChart(c);
    const dpr = c.width / c.clientWidth, x0 = 12 * dpr;
    const meas = document.createElement("canvas").getContext("2d"); meas.font = `${13 * dpr}px 'IBM Plex Sans', sans-serif`;
    // legend wraps onto as many rows as it needs
    const rows = [[]]; let lx = x0;
    ch.data.datasets.forEach(d => { const w = meas.measureText(d.label).width + 30 * dpr;
      if (lx + w > c.width - x0 && rows[rows.length - 1].length) { rows.push([]); lx = x0; }
      rows[rows.length - 1].push([d, lx]); lx += w; });
    const top = (60 + rows.length * 22) * dpr, bottom = 40 * dpr;
    const out = document.createElement("canvas"); out.width = c.width; out.height = c.height + top + bottom;
    const x = out.getContext("2d");
    x.fillStyle = css("--surface"); x.fillRect(0, 0, out.width, out.height);
    x.fillStyle = css("--ink"); x.font = `600 ${18 * dpr}px 'IBM Plex Sans Condensed', sans-serif`; x.fillText(title, x0, 26 * dpr);
    x.font = `${13 * dpr}px 'IBM Plex Sans', sans-serif`;
    rows.forEach((r, i) => { const ly = (52 + i * 22) * dpr; r.forEach(([d, px]) => {
      x.fillStyle = d.borderColor; x.fillRect(px, ly - 10 * dpr, 11 * dpr, 11 * dpr);
      x.fillStyle = css("--ink-2"); x.fillText(d.label, px + 16 * dpr, ly); }); });
    x.drawImage(c, 0, top);
    x.fillStyle = css("--ink-3"); x.font = `${12 * dpr}px 'IBM Plex Sans', sans-serif`;
    x.fillText(`Source: ${source}. Chart: Petrolens (nikhil25mar.github.io/petrolens)`, x0, out.height - 14 * dpr);
    out.toBlob(b => saveFile(filename, b));
  }

  function saveFile(name, blob) {
    const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: name });
    document.body.appendChild(a); a.click(); a.remove();
  }

  function datasetPage(arg) {
    const [id, ...params] = (arg || "").split("&");
    const ds = byId[id];
    if (!ds) { app.innerHTML = `<div class="panel">Dataset not found. <a href="#">Back to all datasets</a></div>`; return; }
    const data = HUB.data[id];
    const groups = measures(ds);
    const q = Object.fromEntries(params.map(p => p.split("=")));
    const long = data.months.length > 120;
    const state = {
      measure: groups.some(g => g.key === q.m) ? q.m : groups[0].key,
      range: ["1Y", "2Y", "5Y", "10Y", "All"].includes(q.r) ? q.r : (long ? "5Y" : "All"),
      freq: q.f === "FY" ? "FY" : "M",
      view: q.v === "yoy" ? "yoy" : "level",
      visible: Object.fromEntries(groups.map(g => [g.key, new Set(g.series.slice(0, 6))])),
    };
    if (q.s) { const g = groups.find(x => x.key === state.measure);
      const pick = q.s.split(".").map(Number).filter(i => g.series[i]).map(i => g.series[i]);
      if (pick.length) state.visible[state.measure] = new Set(pick); }

    const seg = (name, opts, cur) => `<div class="seg" role="group" aria-label="${name}">${opts.map(([v, l]) =>
      `<button data-${name}="${v}" aria-pressed="${v === cur}">${l}</button>`).join("")}</div>`;

    app.innerHTML = `
      <div class="crumbs"><a href="#">Datasets</a> / ${esc(ds.category)}</div>
      <div class="page-head">
        <div><h1>${esc(ds.title)}</h1><p class="lede" style="max-width:720px">${esc(ds.description)}</p>
          ${(G.datasets || {})[ds.id] ? `<p class="understand-link"><a href="#dataset-${ds.id}" data-scroll="understand">New to this data? What it means and how to use it ↓</a></p>` : ""}</div>
        <div class="head-actions">
          <details class="menu"><summary class="btn primary">↓ Download</summary>
            <div class="menu-list">
              <button id="dl-wide"><strong>Excel-friendly CSV</strong><span>One column per series, in the view you have selected</span></button>
              <button id="dl-long"><strong>Full dataset CSV</strong><span>Every series and month, one row each (for Python, R)</span></button>
              <button id="dl-png"><strong>Chart image (PNG)</strong><span>For reports and slides</span></button>
              <a href="data/petrolens-data.zip" download><strong>All datasets (zip)</strong><span>Everything on Petrolens</span></a>
            </div></details>
          <a class="btn" id="compare-link" href="#compare" title="Put these series next to series from other datasets">⇄ Compare</a>
          <button class="btn" id="copy-link" title="Copy a link to exactly this view">🔗 Copy link</button>
          <button class="btn" id="copy-cite">❝ Cite</button>
        </div>
      </div>
      <dl class="meta-strip">
        <div><dt>Source</dt><dd><a href="${esc(ds.source_url)}" target="_blank" rel="noopener">${esc(ds.source)}</a></dd></div>
        <div><dt>Unit</dt><dd>${esc(ds.unit)}</dd></div>
        <div><dt>Covers</dt><dd>${monthLabel(ds.first_month)} – ${monthLabel(ds.latest_month)}</dd></div>
        <div><dt>Latest data</dt><dd>${asOf(ds, ds.latest_month)}</dd></div>
        <div><dt>Updated</dt><dd>${esc(ds.frequency)}</dd></div>
      </dl>
      <div class="panel">
        <div class="controls">
          <div class="control-row">
            ${groups.length > 1 ? `<div id="measure">${seg("measure", groups.map(g => [g.key, esc(g.label)]), state.measure)}</div>` : ""}
            <div id="freq">${seg("freq", [["M", "Monthly"], ["FY", "Financial year"]], state.freq)}</div>
            <div id="view">${seg("view", [["level", "Values"], ["yoy", "% change y/y"]], state.view)}</div>
          </div>
          <div id="range"></div>
        </div>
        <div class="legend" id="legend"></div>
        <p class="view-note" id="view-note"></p>
        <div class="chart-box"><canvas id="chart" aria-label="Chart of ${esc(ds.title)}" role="img"></canvas></div>
      </div>
      ${explainer(ds)}
      <div class="two-col">
        <div class="panel"><h2>Latest values</h2><div id="latest"></div></div>
        <div class="panel note">
          ${(ds.notes || []).length ? `<h2>Notes on this data</h2>${ds.notes.map(n => `<p>${esc(n)}</p>`).join("")}` : ""}
          <h2${(ds.notes || []).length ? ' style="margin-top:18px"' : ""}>How this dataset is updated</h2><p>${esc(ds.updates || "")}</p>
          <p>Values are kept as published. Recent months are often provisional; when a newer source file arrives, the revised numbers replace them.</p>
        </div>
      </div>
      <div class="panel">
        <div class="controls"><h2 style="margin:0">Data table <span class="table-sub" id="table-sub"></span></h2><button class="btn" id="toggle-table">Show table</button></div>
        <div id="table" hidden></div>
      </div>`;

    const current = () => {
      const group = groups.find(g => g.key === state.measure);
      const unitLabel = group.key === "unit" ? "$/t" : ds.unit;
      const v = buildView(ds, group.series, state.freq, state.view, unitLabel);
      return { group, unitLabel, v, shownUnit: state.view === "yoy" ? "% change y/y" : unitLabel };
    };

    const syncUrl = () => {
      const g = groups.find(x => x.key === state.measure);
      const sIdx = [...state.visible[state.measure]].map(s => g.series.indexOf(s)).sort((a, b) => a - b).join(".");
      const parts = [`dataset-${id}`];
      if (state.measure !== groups[0].key) parts.push(`m=${state.measure}`);
      if (state.range !== (long ? "5Y" : "All")) parts.push(`r=${state.range}`);
      if (state.freq === "FY") parts.push("f=FY");
      if (state.view === "yoy") parts.push("v=yoy");
      if (sIdx !== g.series.slice(0, 6).map((_, i) => i).join(".")) parts.push(`s=${sIdx}`);
      history.replaceState(null, "", "#" + parts.join("&"));
      const cl = document.getElementById("compare-link");
      if (cl) cl.href = "#compare&s=" + [...state.visible[state.measure]].slice(0, 3).map(x => encodeURIComponent(`${id}:${x}`)).join(",");
    };

    const render = () => {
      const { group, unitLabel, v, shownUnit } = current();
      const vis = state.visible[group.key];
      document.getElementById("range").innerHTML = seg("range",
        [["1Y", "1 yr"], ["2Y", "2 yr"], ["5Y", "5 yr"], ["10Y", "10 yr"], ["All", "All"]].filter(([r]) =>
          !(state.freq === "FY" && (r === "1Y" || r === "2Y"))), state.range);
      document.getElementById("legend").innerHTML = group.series.map(s => {
        const c = colorAt(group.series.indexOf(s));
        return `<button data-series="${esc(s)}" aria-pressed="${vis.has(s)}"><span class="swatch" style="background:${c};border-color:${c}"></span>${esc(s.replace(UNIT_SUFFIX, ""))}</button>`;
      }).join("") + (group.series.length > 1 ? `<span class="legend-hint">Click to show or hide</span>` : "");

      const notes = [];
      if (state.freq === "FY") notes.push(isPrice(unitLabel) ? "Each bar is the average of the 12 months in an April–March financial year." :
        "Each bar is the total of the 12 months in an April–March financial year.", "Only complete financial years are shown.");
      if (state.view === "yoy") notes.push(`Each value is the % change from the same ${state.freq === "FY" ? "financial year" : "month"} a year earlier.`);
      document.getElementById("view-note").textContent = notes.join(" ");

      const from = sliceKeys(v.keys.length, state.range, state.freq);
      const lines = group.series.filter(s => vis.has(s)).map(s => ({
        name: s.replace(UNIT_SUFFIX, ""), color: colorAt(group.series.indexOf(s)), values: v.get(s).slice(from),
      }));
      drawLines(document.getElementById("chart"), v.labels.slice(from), lines, shownUnit,
        ds.chart === "step" && state.freq === "M" && state.view === "level", state.freq === "FY" ? "bar" : "line", true);

      document.getElementById("latest").innerHTML = `<table class="data"><thead><tr>
        <th>Series</th><th class="r">${asOf(ds, ds.latest_month)}</th><th class="r">m/m</th><th class="r">y/y</th></tr></thead><tbody>
        ${group.series.map(s => { const l = latestFor(ds, s); return `<tr><td>${esc(s.replace(UNIT_SUFFIX, ""))}</td>
          <td class="r num">${fmt(l.value, unitLabel)}</td><td class="r">${change(l.mom_pct, "")}</td><td class="r">${change(l.yoy_pct, "")}</td></tr>`; }).join("")}
        </tbody></table><p class="kpi-meta" style="margin:10px 0 0">Unit: ${esc(unitLabel)}</p>`;

      document.getElementById("table-sub").textContent = `· ${state.freq === "FY" ? "financial years" : "months"}, ${state.view === "yoy" ? "% change y/y" : unitLabel}`;
      const cols = group.series.map(s => v.get(s));
      const tf = x => state.view === "yoy" ? (x == null ? "–" : `${x > 0 ? "+" : ""}${x.toFixed(1)}%`) : fmt(x, unitLabel);
      document.getElementById("table").innerHTML = `<div class="table-scroll"><table class="data"><thead><tr><th>${state.freq === "FY" ? "Year" : "Month"}</th>
        ${group.series.map(s => `<th class="r">${esc(s.replace(UNIT_SUFFIX, ""))}</th>`).join("")}</tr></thead><tbody>
        ${v.labels.map((l, i) => [l, i]).reverse().map(([l, i]) => `<tr><td>${l}</td>${cols.map(c => `<td class="r num">${tf(c[i])}</td>`).join("")}</tr>`).join("")}
        </tbody></table></div>`;
      syncUrl();
    };

    const wideCsv = () => {
      const { group, v, shownUnit } = current();
      const head = [state.freq === "FY" ? "financial_year" : "month", ...group.series.map(s => s.replace(UNIT_SUFFIX, ""))];
      const cols = group.series.map(s => v.get(s));
      const rows = v.keys.map((k, i) => [state.freq === "FY" ? fyLabel(k) : k, ...cols.map(c => c[i] ?? "")]);
      const q = x => /[",]/.test(String(x)) ? `"${String(x).replace(/"/g, '""')}"` : x;
      const meta = [`# ${ds.title} - ${shownUnit}${state.freq === "FY" ? " (financial-year " + (isPrice(current().unitLabel) ? "average)" : "total)") : ""}`,
        `# Source: ${ds.source} - ${ds.source_url}`, `# ${citation(ds)}`];
      saveFile(`${ds.id}_${state.freq === "FY" ? "fy" : "monthly"}${state.view === "yoy" ? "_yoy" : ""}.csv`,
        new Blob(["\ufeff" + meta.join("\n") + "\n" + [head, ...rows].map(r => r.map(q).join(",")).join("\n")], { type: "text/csv" }));
    };

    const onClick = e => {
      const b = e.target.closest("button"); if (!b) return;
      const menu = app.querySelector("details.menu");
      if (b.dataset.measure) { state.measure = b.dataset.measure; document.getElementById("measure").innerHTML =
        seg("measure", groups.map(g => [g.key, esc(g.label)]), state.measure); render(); }
      else if (b.dataset.freq) { state.freq = b.dataset.freq;
        if (state.freq === "FY" && (state.range === "1Y" || state.range === "2Y")) state.range = "10Y";
        document.getElementById("freq").innerHTML = seg("freq", [["M", "Monthly"], ["FY", "Financial year"]], state.freq); render(); }
      else if (b.dataset.view) { state.view = b.dataset.view;
        document.getElementById("view").innerHTML = seg("view", [["level", "Values"], ["yoy", "% change y/y"]], state.view); render(); }
      else if (b.dataset.range) { state.range = b.dataset.range; render(); }
      else if (b.dataset.series) { const v = state.visible[state.measure];
        v.has(b.dataset.series) ? v.size > 1 && v.delete(b.dataset.series) : v.add(b.dataset.series); render(); }
      else if (b.id === "dl-wide") { wideCsv(); menu.open = false; }
      else if (b.id === "dl-long") { downloadCsv(ds); menu.open = false; }
      else if (b.id === "dl-png") { exportChartPng(`${ds.title} - ${current().shownUnit}${state.freq === "FY" ? " (financial years)" : ""}`, ds.source, `${ds.id}.png`); menu.open = false; }
      else if (b.id === "copy-link") copyText(location.href, b, "Link copied ✓");
      else if (b.id === "copy-cite") copyText(citation(ds), b, "Citation copied ✓");
      else if (b.id === "toggle-table") { const t = document.getElementById("table");
        t.hidden = !t.hidden; b.textContent = t.hidden ? "Show table" : "Hide table"; }
    };
    const onDocClick = e => { const m = app.querySelector("details.menu"); if (m && m.open && !m.contains(e.target)) m.open = false; };
    app.addEventListener("click", onClick);
    document.addEventListener("click", onDocClick);
    cleanup = () => { app.removeEventListener("click", onClick); document.removeEventListener("click", onDocClick); };
    render();
  }

  /* ---------- Compare: any series from any dataset on one chart ---------- */
  const unitOf = (id, s) => s.endsWith(UNIT_SUFFIX) ? "$/t" : byId[id].unit;
  const unitFamily = u => u.replace(/\s*\(.*\)\s*$/, "");        // "$/MMBtu (GCV)" and "$/MMBtu" compare as one unit
  const seriesLabel = s => s.replace(UNIT_SUFFIX, " (unit value)");
  const MAX_COMPARE = 6;

  const PRESETS = [
    { key: "crude", name: "India's crude vs world benchmarks", mode: "level",
      items: [["crude_oil_prices", "Indian Basket"], ["global_crude_benchmarks", "Brent"], ["global_crude_benchmarks", "Dubai"]] },
    { key: "gas", name: "India's gas price vs world gas", mode: "level",
      items: [["domestic_gas_price", "Domestic gas price (formula)"], ["domestic_gas_price", "Domestic gas (APM)"],
              ["global_gas_benchmarks", "Japan LNG import price"], ["global_gas_benchmarks", "US (Henry Hub)"], ["global_gas_benchmarks", "Europe (TTF)"]] },
    { key: "chain", name: "Crude to plastics (value chain)", mode: "index",
      items: [["crude_oil_prices", "Indian Basket"], ["global_gas_benchmarks", "Japan LNG import price"],
              ["polymer_trade", "PE imports $/t"], ["polymer_trade", "PP imports $/t"], ["polymer_trade", "PVC imports $/t"]] },
    { key: "diesel", name: "Diesel: made vs used", mode: "level", freq: "FY",
      items: [["petroleum_production", "HSD (Diesel)"], ["petroleum_consumption", "HSD (Diesel)"]] },
    { key: "demand", name: "Oil price vs fuel demand growth", mode: "yoy",
      items: [["global_crude_benchmarks", "Brent"], ["petroleum_consumption", "HSD (Diesel)"], ["petroleum_consumption", "MS (Petrol)"]] },
  ];
  const presetItems = p => p.items.filter(([id, s]) => byId[id] && HUB.data[id].series[s]);

  function comparePage(arg) {
    const q = new URLSearchParams((arg || "").replace(/^&/, ""));
    const state = { items: [], mode: null, freq: q.get("f") === "FY" ? "FY" : "M", range: q.get("r") || "overlap", base: q.get("b") };
    const add = (id, s) => {
      if (!byId[id] || !HUB.data[id].series[s] || state.items.length >= MAX_COMPARE) return false;
      if (state.items.some(it => it.id === id && it.s === s)) return false;
      const used = new Set(state.items.map(it => it.slot));
      let slot = 0; while (used.has(slot)) slot++;            // a colour stays with its series while others come and go
      state.items.push({ id, s, slot }); return true;
    };
    const fromUrl = (q.get("s") || "").split(",").filter(Boolean).map(decodeURIComponent).map(k => k.split(":"));
    const preset = PRESETS.find(p => p.key === q.get("p"));
    (fromUrl.length ? fromUrl : preset ? presetItems(preset) : presetItems(PRESETS[0])).forEach(([id, ...rest]) => add(id, rest.join(":")));
    if (preset && !fromUrl.length) { state.mode = preset.mode; if (preset.freq && !q.get("f")) state.freq = preset.freq; }
    if (["level", "index", "yoy"].includes(q.get("v"))) state.mode = q.get("v");

    const sameUnit = () => new Set(state.items.map(it => unitFamily(unitOf(it.id, it.s)))).size <= 1;
    const fixMode = () => { if (!state.mode || (state.mode === "level" && !sameUnit())) state.mode = sameUnit() ? "level" : "index"; };
    fixMode();

    const seg = (name, opts, cur) => `<div class="seg" role="group" aria-label="${name}">${opts.map(([v, l, dis]) =>
      `<button data-${name}="${v}" aria-pressed="${v === cur}"${dis ? ` disabled title="${esc(dis)}"` : ""}>${l}</button>`).join("")}</div>`;
    const options = HUB.datasets.map(d => `<optgroup label="${esc(d.title)}">${Object.keys(HUB.data[d.id].series)
      .sort((a, b) => a.localeCompare(b)).map(s => `<option value="${esc(d.id + ":" + s)}">${esc(seriesLabel(s))}</option>`).join("")}</optgroup>`).join("");

    app.innerHTML = `
      <section class="hero compact">
        <h1>Put any two numbers side by side</h1>
        <p class="lede">Pick up to ${MAX_COMPARE} series from any dataset: India's crude basket against Brent, domestic gas against
        imported LNG, diesel made against diesel used. Different units? Index them to 100 or compare growth rates.</p>
      </section>
      <div class="presets" id="presets"><span class="presets-label">Start from:</span>${PRESETS.filter(p => presetItems(p).length >= 2)
        .map(p => `<button class="btn small" data-preset="${p.key}">${esc(p.name)}</button>`).join("")}</div>
      <div class="panel">
        <div class="compare-pick">
          <div class="picked" id="picked"></div>
          <label class="add-series"><span class="sr-only">Add a series</span>
            <select class="btn" id="add">${""}</select></label>
        </div>
        <div class="controls">
          <div class="control-row">
            <div id="mode"></div>
            <div id="freq"></div>
            <label class="note base-pick" id="base-wrap">Base (= 100)&nbsp;<select id="base" class="btn"></select></label>
          </div>
          <div id="range"></div>
        </div>
        <p class="view-note" id="view-note"></p>
        <div class="chart-box"><canvas id="chart" role="img" aria-label="Comparison chart"></canvas></div>
        <div class="compare-actions">
          <button class="btn" id="dl-csv">↓ CSV of this comparison</button>
          <button class="btn" id="dl-png">↓ Chart image</button>
          <button class="btn" id="copy-link">🔗 Copy link</button>
        </div>
      </div>
      <div class="two-col">
        <div class="panel"><h2>Over the period shown</h2><div id="summary"></div></div>
        <div class="panel note" id="reading"></div>
      </div>
      <div class="panel" id="corr-panel"></div>`;

    const addSel = document.getElementById("add");
    const fillAdd = () => {
      const full = state.items.length >= MAX_COMPARE;
      addSel.innerHTML = `<option value="">${full ? `Maximum ${MAX_COMPARE} series. Remove one to add another` : "+ Add a series…"}</option>${full ? "" : options}`;
      addSel.disabled = full;
      state.items.forEach(it => { const o = addSel.querySelector(`option[value="${CSS.escape(it.id + ":" + it.s)}"]`); if (o) o.disabled = true; });
    };

    /* Each series on its own frequency/view, then lined up on shared keys (months or financial years). */
    const build = () => {
      const view = state.mode === "yoy" ? "yoy" : "level";
      const per = state.items.map(it => {
        const ds = byId[it.id], unit = unitOf(it.id, it.s), v = buildView(ds, [it.s], state.freq, view, unit);
        const vals = v.get(it.s), map = new Map(v.keys.map((k, i) => [k, vals[i]]));
        return { ...it, ds, unit, map };
      });
      const keys = [...new Set(per.flatMap(p => [...p.map.keys()]))].sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
      const has = (p, k) => p.map.get(k) != null;
      const common = keys.filter(k => per.every(p => has(p, k)));
      return { per, keys, common, has };
    };

    const sliceFrom = (keys, common) => {
      if (state.range === "overlap") { const i = keys.indexOf(common[0]); return i < 0 ? 0 : i; }
      if (state.range === "All") return 0;
      return sliceKeys(keys.length, state.range, state.freq);
    };
    const keyLabel = k => state.freq === "FY" ? fyLabel(+k) : monthLabel(k);

    const current = () => {
      const { per, keys, common } = build();
      const from = sliceFrom(keys, common), shown = keys.slice(from);
      const shownCommon = shown.filter(k => common.includes(k));
      if (state.mode === "index" && (!state.base || !shownCommon.includes(state.freq === "FY" ? +state.base : state.base)))
        state.base = shownCommon.length ? String(shownCommon[0]) : null;
      const baseKey = state.base == null ? null : (state.freq === "FY" ? +state.base : state.base);
      const unitLabel = state.mode === "yoy" ? "% change y/y" : state.mode === "index" ? "Index (base = 100)"
        : per.length ? unitFamily(per[0].unit) : "";
      const dup = s => per.filter(x => x.s === s).length > 1;
      const lines = per.map(p => {
        const b = baseKey != null ? p.map.get(baseKey) : null;
        const short = seriesLabel(p.s) + (dup(p.s) ? ` (${p.ds.title.replace(/ of petroleum products$/i, "")})` : "");
        return { name: `${short} · ${p.ds.title}`, short, color: colorAt(p.slot), p,
          values: shown.map(k => { const v = p.map.get(k); if (v == null) return null;
            return state.mode === "index" ? (b ? +(v / b * 100).toFixed(1) : null) : v; }) };
      });
      return { per, shown, shownCommon, lines, unitLabel, baseKey, common };
    };

    const corrOf = (a, b) => {
      const pairs = a.map((x, i) => [x, b[i]]).filter(([x, y]) => x != null && y != null);
      if (pairs.length < 12) return null;
      const n = pairs.length, mx = pairs.reduce((t, [x]) => t + x, 0) / n, my = pairs.reduce((t, [, y]) => t + y, 0) / n;
      let sxy = 0, sxx = 0, syy = 0;
      for (const [x, y] of pairs) { sxy += (x - mx) * (y - my); sxx += (x - mx) ** 2; syy += (y - my) ** 2; }
      return sxx && syy ? { r: sxy / Math.sqrt(sxx * syy), n } : null;
    };

    const syncUrl = () => {
      const parts = ["compare", "s=" + state.items.map(it => encodeURIComponent(`${it.id}:${it.s}`)).join(",")];
      parts.push("v=" + state.mode);
      if (state.freq === "FY") parts.push("f=FY");
      if (state.range !== "overlap") parts.push("r=" + state.range);
      if (state.mode === "index" && state.base) parts.push("b=" + state.base);
      history.replaceState(null, "", "#" + parts.join("&"));
    };

    const render = () => {
      fixMode(); fillAdd();
      const su = sameUnit();
      document.getElementById("picked").innerHTML = state.items.length ? state.items.map(it => {
        const c = colorAt(it.slot);
        return `<span class="pick-chip"><span class="swatch" style="background:${c};border-color:${c}"></span>
          <span><strong>${esc(seriesLabel(it.s))}</strong><small>${esc(byId[it.id].title)} · ${esc(unitOf(it.id, it.s))}</small></span>
          <button data-remove="${esc(it.id + ":" + it.s)}" aria-label="Remove ${esc(seriesLabel(it.s))}" title="Remove">×</button></span>`;
      }).join("") : `<p class="note" style="margin:0">Add at least two series to compare.</p>`;
      document.getElementById("mode").innerHTML = seg("mode", [
        ["level", "Values", su ? "" : "These series are in different units, so their raw values can't share one axis"],
        ["index", "Indexed (= 100)"], ["yoy", "% change y/y"]], state.mode);
      document.getElementById("freq").innerHTML = seg("freq", [["M", "Monthly"], ["FY", "Financial year"]], state.freq);
      document.getElementById("range").innerHTML = seg("range", [["overlap", "Overlap"], ["1Y", "1 yr"], ["2Y", "2 yr"], ["5Y", "5 yr"], ["10Y", "10 yr"], ["All", "All"]]
        .filter(([r]) => !(state.freq === "FY" && (r === "1Y" || r === "2Y"))), state.range);

      const { per, shown, shownCommon, lines, unitLabel, baseKey } = current();
      const baseWrap = document.getElementById("base-wrap"), baseSel = document.getElementById("base");
      baseWrap.hidden = state.mode !== "index";
      baseSel.innerHTML = shownCommon.map(k => `<option value="${k}"${baseKey === k ? " selected" : ""}>${keyLabel(k)}</option>`).join("");

      const notes = [];
      if (state.mode === "index") notes.push(baseKey != null ? `Each line is its own value divided by its value in ${keyLabel(baseKey)}, times 100. A line at 120 is 20% above where it was then.` : "These series have no period in common, so they can't be indexed to the same base.");
      if (state.mode === "yoy") notes.push(`Each point is the % change from the same ${state.freq === "FY" ? "financial year" : "month"} a year earlier. This works across any units.`);
      if (state.freq === "FY") notes.push("Financial years run April to March. Prices are averaged over the year, volumes are added up. Only complete years are shown.");
      if (state.range === "overlap" && per.length > 1) notes.push("Showing the period where every series has data.");
      document.getElementById("view-note").textContent = notes.filter(Boolean).join(" ");

      drawLines(document.getElementById("chart"), shown.map(k => state.freq === "FY" ? fyLabel(+k) : k), lines, unitLabel,
        false, "line", state.mode === "yoy");

      // summary: first and last value of each series inside the period shown
      document.getElementById("summary").innerHTML = per.length ? `<div class="table-scroll"><table class="data"><thead><tr>
        <th>Series</th><th class="r">From</th><th class="r">To</th><th class="r">Change</th></tr></thead><tbody>
        ${per.map((p, pi) => {
          const nm = lines[pi].short;
          const ks = shown.filter(k => p.map.get(k) != null); if (!ks.length) return `<tr><td>${esc(nm)}</td><td colspan="3" class="r note">No data in this period</td></tr>`;
          const a = p.map.get(ks[0]), b = p.map.get(ks[ks.length - 1]);
          const u = state.mode === "yoy" ? "%" : p.unit;
          const ch = state.mode === "yoy" ? `${fmt(b - a, "x")} pts` : (a ? change(+((b / a - 1) * 100).toFixed(1), "") : "–");
          return `<tr><td><span class="swatch" style="background:${colorAt(p.slot)};border-color:${colorAt(p.slot)}"></span> ${esc(nm)}
            <div class="kpi-meta hide-sm">${esc(p.ds.title)}</div></td>
            <td class="r num">${fmt(a, u)}<div class="kpi-meta">${keyLabel(ks[0])}</div></td>
            <td class="r num">${fmt(b, u)}<div class="kpi-meta">${state.freq === "M" ? asOf(p.ds, ks[ks.length - 1]) : keyLabel(ks[ks.length - 1])}</div></td>
            <td class="r">${ch}</td></tr>`; }).join("")}</tbody></table></div>
        <p class="kpi-meta" style="margin:10px 0 0">${state.mode === "yoy" ? "Values are % change y/y; change is in percentage points." : "Values in each series' own unit."}</p>` : "";

      const srcs = [...new Map(per.map(p => [p.ds.source, p.ds.source_url])).entries()];
      document.getElementById("reading").innerHTML = `<h2>Reading this comparison</h2>
        <p>${state.mode === "level" ? "All series share one unit, so the lines can be compared directly." :
             state.mode === "index" ? "Indexing shows how far each series has moved, not how big it is. Use it to see whether one price follows another, and how quickly." :
             "Growth rates remove the effect of different sizes and units. Lines that rise and fall together point to a common driver."}</p>
        <p>Moving together is not proof that one causes the other.</p>
        <h2 style="margin-top:18px">Sources</h2>${srcs.map(([s, u]) => `<p><a href="${esc(u)}" target="_blank" rel="noopener">${esc(s)}</a></p>`).join("")}`;

      // correlation of the plotted values (monthly only, 2+ series, 12+ shared points)
      const cp = document.getElementById("corr-panel");
      const pairs = [];
      if (state.freq === "M") for (let i = 0; i < lines.length; i++) for (let j = i + 1; j < lines.length; j++) {
        const c = corrOf(lines[i].values, lines[j].values); if (c) pairs.push([lines[i], lines[j], c]); }
      cp.hidden = !pairs.length;
      const word = r => { const a = Math.abs(r); return (a >= 0.8 ? "Strong" : a >= 0.5 ? "Moderate" : a >= 0.3 ? "Weak" : "Little or no") + (a >= 0.3 ? (r > 0 ? ", same direction" : ", opposite directions") : " link"); };
      cp.innerHTML = pairs.length ? `<h2>How closely do they move together?</h2>
        <p class="note" style="margin-top:0">Correlation of the ${state.mode === "yoy" ? "% changes" : state.mode === "index" ? "indexed values" : "values"} shown above, month by month.
        +1 means they move in step, 0 means no relationship, −1 means they move in opposite directions.${state.mode !== "yoy" ? " Series that both trend upward over time look correlated even when they aren't linked, so <b>% change y/y</b> is the stricter test." : ""}</p>
        <div class="table-scroll"><table class="data"><thead><tr><th>Pair</th><th class="r">Correlation</th></tr></thead><tbody>
        ${pairs.map(([a, b, c]) => `<tr><td>${esc(a.short)} <span class="note">vs</span> ${esc(b.short)}<div class="kpi-meta">${word(c.r)} · ${c.n} months</div></td><td class="r num corr">${c.r > 0 ? "+" : ""}${c.r.toFixed(2)}</td></tr>`).join("")}
        </tbody></table></div>` : "";
      syncUrl();
    };

    const csv = () => {
      const { shown, lines, unitLabel } = current();
      const head = [state.freq === "FY" ? "financial_year" : "month", ...lines.map(l => `${l.short} [${l.p.ds.title}]${state.mode === "level" ? ` (${l.p.unit})` : ""}`)];
      const rows = shown.map((k, i) => [state.freq === "FY" ? fyLabel(+k) : k, ...lines.map(l => l.values[i] ?? "")]);
      const qq = x => /[",]/.test(String(x)) ? `"${String(x).replace(/"/g, '""')}"` : x;
      const meta = [`# Petrolens comparison - ${unitLabel}${state.mode === "index" && state.base ? ` (base ${keyLabel(state.freq === "FY" ? +state.base : state.base)} = 100)` : ""}`,
        ...[...new Set(lines.map(l => `# Source: ${l.p.ds.source} - ${l.p.ds.source_url}`))], `# ${location.href}`];
      saveFile(`petrolens_comparison_${state.mode}.csv`, new Blob(["\ufeff" + meta.join("\n") + "\n" + [head, ...rows].map(r => r.map(qq).join(",")).join("\n")], { type: "text/csv" }));
    };

    const onClick = e => {
      const b = e.target.closest("button"); if (!b || b.disabled) return;
      if (b.dataset.preset) {
        const p = PRESETS.find(x => x.key === b.dataset.preset);
        state.items = []; presetItems(p).forEach(([id, s]) => add(id, s));
        state.mode = p.mode; state.freq = p.freq || "M"; state.range = "overlap"; state.base = null; render();
        document.getElementById("picked").scrollIntoView({ behavior: "smooth", block: "nearest" });
      }
      else if (b.dataset.remove) { state.items = state.items.filter(it => `${it.id}:${it.s}` !== b.dataset.remove); render(); }
      else if (b.dataset.mode) { state.mode = b.dataset.mode; render(); }
      else if (b.dataset.freq) { state.freq = b.dataset.freq; state.base = null;
        if (state.freq === "FY" && ["1Y", "2Y"].includes(state.range)) state.range = "10Y"; render(); }
      else if (b.dataset.range) { state.range = b.dataset.range; render(); }
      else if (b.id === "dl-csv") csv();
      else if (b.id === "dl-png") exportChartPng(`Comparison - ${current().unitLabel}`,
        [...new Set(state.items.map(it => byId[it.id].source))].join("; "), "petrolens_comparison.png");
      else if (b.id === "copy-link") copyText(location.href, b, "Link copied ✓");
    };
    const onChange = e => {
      if (e.target.id === "add" && e.target.value) { const [id, ...rest] = e.target.value.split(":"); add(id, rest.join(":")); render(); }
      else if (e.target.id === "base") { state.base = e.target.value; render(); }
    };
    app.addEventListener("click", onClick); app.addEventListener("change", onChange);
    cleanup = () => { app.removeEventListener("click", onClick); app.removeEventListener("change", onChange); };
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
    in_hub: { label: "In the hub", cls: "in", means: "Petrolens already builds a dataset from it" },
    next: { label: "Next to add", cls: "next", means: "planned as a Petrolens dataset" },
    reference: { label: "Reference", cls: "ref", means: "worth knowing and using directly; not turned into a Petrolens dataset" },
  };
  const allSources = () => (HUB.site.sources || []).flatMap(sec => sec.sources);

  function sourcesPage() {
    const sections = HUB.site.sources || [];
    const counts = Object.fromEntries(Object.keys(STATUS).map(k => [k, allSources().filter(s => s.status === k).length]));
    let filter = "all";

    app.innerHTML = `
      <section class="hero">
        <h1>Every public source for India's oil, gas and petrochemical data</h1>
        <p class="lede">${allSources().length} sources in ${sections.length} sections: what each one covers, how often it
        updates, why it's useful and what you'd use it for. Every entry was checked against the source's own website in December 2026.</p>
      </section>
      <p class="src-key">${Object.values(STATUS).map(v => `<span><span class="chip status-${v.cls}">${v.label}</span> ${v.means}</span>`).join("")}</p>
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
              <div class="src-block"><h4>What's in it</h4><p>${esc(s.covers)}</p></div>
              ${s.why ? `<div class="src-block"><h4>Why it's useful</h4><p>${esc(s.why)}</p></div>` : ""}
              ${(s.good_for || []).length ? `<div class="src-block"><h4>Good for</h4><ul>${s.good_for.map(u => `<li>${esc(u)}</li>`).join("")}</ul></div>` : ""}
              <dl class="src-meta">
                <div><dt>Updates</dt><dd>${esc(s.frequency)}</dd></div>
                <div><dt>Format</dt><dd>${esc(s.format)}</dd></div>
                <div><dt>Access</dt><dd>${esc(s.access)}</dd></div>
                ${s.latest ? `<div class="src-latest"><dt>Latest when checked${s.checked ? ` (${esc(s.checked)})` : ""}</dt><dd>${esc(s.latest)}</dd></div>` : ""}
              </dl>
              ${ds.length ? `<div class="src-ds">On Petrolens: ${ds.map(id => `<a href="#dataset-${id}">${esc(byId[id].title)}</a>`).join(", ")}</div>` : ""}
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
        <h2>${esc(a.name)}</h2>
        <div class="author-role">${esc(a.role)}</div>
        <p>${esc(a.bio)}</p>
        ${link}
      </div></section>`;
  }

  function about() {
    const a = HUB.site.author || {};
    const first = HUB.datasets.map(d => d.first_month).sort()[0];
    const lastDs = [...HUB.datasets].sort((x, y) => x.latest_month < y.latest_month ? -1 : 1).pop();
    const base = (location.origin + location.pathname).replace(/index\.html$/, "");
    const feedback = a.feedback_url || (a.linkedin ? a.linkedin : "");
    const today = new Date(), accessed = `${today.getDate()} ${MONTHS[today.getMonth()]} ${today.getFullYear()}`;
    const cite = `Ranjan, N. (${today.getFullYear()}). Petrolens: open monthly data on India's oil, gas and petrochemical value chain. ` +
      `${base} (accessed ${accessed}). Original data: PPAC; Ministry of Commerce & Industry; World Bank.`;
    const initials = (a.name || "").split(/\s+/).map(w => w[0]).join("").slice(0, 2).toUpperCase();
    app.innerHTML = `
      <section class="hero about-hero">
        <h1>One clean place for India's oil and gas numbers</h1>
        <p class="lede">Petrolens collects official statistics on India's oil, gas and petrochemicals, cleans them into consistent
        monthly tables, and makes them free to chart, compare and download. It's for analysts, students, journalists and
        businesses who would otherwise rebuild the same spreadsheets themselves.</p>
      </section>
      <div class="about-grid">
        <article class="prose about-main">
          <h2>The problem it solves</h2>
          <p>India publishes a lot of energy data, but it's spread across PDFs, script-driven web tables and trade portals,
          in formats that change from year to year. Product names shift, companies merge, financial years are laid out side
          by side, and units differ between sources. Petrolens does that cleaning once and publishes the result in one shape:
          month, series, value, unit.</p>

          <h2>How the numbers are checked</h2>
          <ol>
            <li><strong>Collect</strong> the official file from each source, keeping the original as published.</li>
            <li><strong>Clean</strong> it into the standard shape, mapping old and new names to one series (for example, Essar and Nayara refineries are one line).</li>
            <li><strong>Check</strong> every build automatically for missing months, negative values and month-on-month jumps above 60%. Each flagged jump is reviewed against real events before publishing.</li>
            <li><strong>Publish</strong> charts and CSVs only when the build passes. If a source can't be read, the site keeps its last good version.</li>
          </ol>
          <p>Some of the checks behind the current data:</p>
          <ul class="checks">
            <li>Refinery crude processing for April 2025 adds up to <b>21,863.5 thousand tonnes</b>, the same as PPAC's own all-India total.</li>
            <li>Petroleum product consumption for April 2026 adds up to <b>18,920 thousand tonnes</b>, matching PPAC's total row.</li>
            <li>World Bank prices were checked value by value against the original file at seven points from 1960 to 2026, including the 2008 peak and the 2020 crash. All matched.</li>
            <li>The domestic gas price series is built from <b>84 government price notices</b> since November 2014. Each value is linked to its PDF notice in the download.</li>
            <li>Large jumps flagged by the checks, such as the 1990 Gulf war and the 2020 oil price crash, were confirmed as real events.</li>
          </ul>

          <h2>When the data updates</h2>
          <p>The site rebuilds automatically around the <b>8th of each month</b>, after PPAC's monthly releases, and downloads the
          World Bank's new prices at the same time. Gas price notices and polymer trade figures are added as soon as they are
          published. The Indian Basket's current month is shown as a month-to-date average, marked "to date", until the month ends.</p>
          <p>Recent months are often provisional at the source. When a source revises a figure, the revised value replaces the
          old one in the next update.</p>

          <h2>Found an error?</h2>
          <p>If a number doesn't match its source, ${feedback ? `<a href="${esc(feedback)}" target="_blank" rel="noopener">tell me</a>` : "tell me"}
          with the dataset, month and the figure you expected. Confirmed errors are fixed in the next update. If Petrolens and
          the original source ever disagree, the original source is right.</p>

          <h2>Use the data</h2>
          <p><a href="data/petrolens-data.zip" download>Download every dataset as one zip</a> (CSV files, a data dictionary and
          source lists), or open any dataset and use <b>Download</b> for an Excel-friendly CSV or a chart image. Each CSV also
          has a permanent link that works in Excel, Python or R, for example
          <code>${esc(base)}data/crude_oil_prices.csv</code>.</p>

          <h2>Licence and how to cite</h2>
          <p>The cleaned files are free to use, share and adapt under <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener">CC BY 4.0</a>,
          as long as you credit Petrolens and the original source. The original figures belong to PPAC, the Ministry of Commerce
          &amp; Industry and the World Bank, under their own terms.</p>
          <div class="cite-box"><p id="cite-text">${esc(cite)}</p><button class="btn" id="copy-cite-about">❝ Copy citation</button></div>

          <h2>Privacy</h2>
          <p>${(HUB.site.analytics || {}).goatcounter
            ? `Petrolens counts page visits with <a href="https://www.goatcounter.com/" target="_blank" rel="noopener">GoatCounter</a>, which works without cookies and doesn't store personal data. It records which pages are viewed, so I can see which data people find useful.`
            : `Petrolens doesn't use cookies or track visitors.`}</p>

          <h2>Disclaimer</h2>
          <p>Petrolens is an independent project. It is not an official Government of India website and is not affiliated with
          PPAC, the Ministry of Petroleum &amp; Natural Gas, the Ministry of Commerce &amp; Industry or the World Bank. Figures are
          reproduced as published, and recent months are often provisional. Check important numbers against the original source.</p>
        </article>

        <aside class="about-side">
          ${a.name ? `<section class="author side-author">
            <div class="author-mark" aria-hidden="true">${esc(initials)}</div>
            <div><h2>${esc(a.name)}</h2><div class="author-role">${esc(a.role)}</div></div>
            <p>${esc(a.bio)}</p>
            <div class="side-actions">
              ${feedback ? `<a class="btn primary" href="${esc(feedback)}" target="_blank" rel="noopener">Send feedback</a>` : ""}
              ${a.linkedin && a.linkedin !== feedback ? `<a class="btn" href="${esc(a.linkedin)}" target="_blank" rel="noopener">LinkedIn ↗</a>` : ""}
              ${a.linkedin && a.linkedin === feedback ? `<span class="kpi-meta">Opens LinkedIn</span>` : ""}
            </div></section>` : ""}
          <dl class="facts">
            <div><dt>Datasets</dt><dd>${HUB.datasets.length}</dd></div>
            <div><dt>Sources listed</dt><dd>${allSources().length}</dd></div>
            <div><dt>Data from</dt><dd>${monthLabel(first)}</dd></div>
            <div><dt>Latest data</dt><dd>${asOf(lastDs, lastDs.latest_month)}</dd></div>
          </dl>
          <p class="note side-links"><a href="#sources">Every source, with what it covers</a><br><a href="#guide">Guide and glossary</a></p>
        </aside>
      </div>`;
    const onClick = e => { const b = e.target.closest("#copy-cite-about"); if (b) copyText(cite, b, "Citation copied ✓"); };
    app.addEventListener("click", onClick);
    cleanup = () => app.removeEventListener("click", onClick);
  }


  /* ---------- router ---------- */
  function route() {
    // Routes: #  #dataset-<id>  #compare&s=..  #guide  #sources  #about  (plain hashes work everywhere)
    let hash = location.hash.replace(/^#\/?/, "");
    if (hash === "value-chain") { history.replaceState(null, "", "#compare&p=chain"); hash = "compare&p=chain"; }  // old links keep working
    const page = hash.startsWith("dataset-") ? "dataset" : hash.startsWith("compare") ? "compare" : hash;
    const arg = page === "dataset" ? hash.slice(8) : page === "compare" ? hash.slice(7) : null;
    document.querySelectorAll("[data-nav]").forEach(a => a.classList.toggle("active",
      (a.dataset.nav === "home" && (!page || page === "dataset" || page === "datasets")) || a.dataset.nav === page));
    if (chart) { chart.destroy(); chart = null; }
    if (cleanup) { cleanup(); cleanup = null; }
    app.className = (!page || page === "datasets") ? "" : "wrap page";
    if (page === "dataset") datasetPage(arg);
    else if (page === "compare") comparePage(arg);
    else if (page === "about") about();
    else if (page === "sources") sourcesPage();
    else if (page === "guide") guidePage();
    else home();
    const titles = { compare: "Compare", sources: "Sources", about: "About & method", guide: "Guide & glossary" };
    const dsId = page === "dataset" ? (arg || "").split("&")[0] : null;
    const dsTitle = dsId && byId[dsId] ? byId[dsId].title : null;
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
  /* Visitor stats (GoatCounter, cookie-free). Only runs when a site code is set in config/datasets.yaml.
     Counts the page (e.g. /petrolens/#compare) without the chart settings after "&". */
  const gcCode = ((HUB.site.analytics || {}).goatcounter || "").trim();
  const countPage = () => {
    if (!gcCode || !window.goatcounter || !window.goatcounter.count) return;
    const page = location.hash.split("&")[0];
    window.goatcounter.count({ path: location.pathname + (page && page !== "#" ? page : ""), title: document.title });
  };
  if (/^[a-z0-9-]+$/i.test(gcCode) && !/^(localhost|127\.0\.0\.1)$/.test(location.hostname) && location.protocol === "https:") {
    window.goatcounter = { no_onload: true };
    const gc = Object.assign(document.createElement("script"), { async: true, src: "https://gc.zgo.at/count.js" });
    gc.dataset.goatcounter = `https://${gcCode}.goatcounter.com/count`;
    gc.addEventListener("load", countPage);
    document.head.appendChild(gc);
  }
  window.addEventListener("hashchange", () => setTimeout(countPage, 0));
  window.addEventListener("hashchange", route);
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", route);
  route();
})();
