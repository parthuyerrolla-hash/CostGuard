const pages = ["Overview", "Explorer", "Anomalies", "Forecast", "Reports"],
  interval = 0;
function sums(rows, key) {
  let a = new Map();
  for (let r of rows) a.set(r[key], (a.get(r[key]) || 0) + r.cost);
  return [...a];
}
function exportRows(rows) {
  let a = document.createElement("a");
  a.href = URL.createObjectURL(
    new Blob([[Object.keys(rows[0]), ...rows.map(Object.values)].join("\n")], {
      type: "text/csv",
    }),
  );
  a.download = "costguard.csv";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
async function upload() {
  let f = $("input[type=file]").files[0];
  if (
    f &&
    confirm("Replace demo bills with this CSV?") &&
    (await api("import", { csv: await f.text() }))
  )
    go("Overview");
}
async function inject() {
  if (await api("inject")) go("Anomalies");
}
function render() {
  let {
    records: r,
    alerts: a,
    budget: b,
    spent: s,
    month: m,
    forecast: f,
    nextCost: n,
    mae,
    exhaustion,
  } = data;
  let summary = stats({
    [m + " spend"]: money(s),
    "Month-end estimate": money(f),
    "Budget left": money(b - s),
    "Alerts detected": a.length,
  });
  function breakdown(rows) {
    let d = sums(rows, "day");
    return d.length
      ? `<section><h2>Daily spend · USD</h2>${chart(
          d.map((x) => x[1]),
          d.map((x) => x[0]),
        )}</section><section><h2>Service totals</h2>${table(
          "Service|Spend|Share",
          sums(rows, "service")
            .sort((a, b) => b[1] - a[1])
            .map(([k, v]) => [
              k,
              money(v),
              ((100 * v) / (rows.reduce((s, t) => s + t.cost, 0) || 1)).toFixed(
                1,
              ) + "%",
            ]),
        )}</section>`
      : "<p>No records in this range.</p>";
  }
  let pick = (k) =>
    `<label>${k}<select id="${k}"><option value="">All</option>${sums(r, k)
      .map(([x]) => "<option>" + x + "</option>")
      .join("")}</select></label>`;
  let advice = {
    Compute: "Review instance sizing",
    Storage: "Review storage retention",
    Network: "Inspect outbound traffic",
    Logging: "Review log retention",
    Database: "Check database capacity",
  };
  $("#content").innerHTML =
    page === "Overview"
      ? billOverview(r, a, f, b)
      : page === "Explorer"
        ? `<section class="row">${pick("service")}${pick("region")}<label>From<input id="from" type="date"></label><label>Through<input id="to" type="date"></label><button id="csv">Export filtered CSV</button></section><div id="results"></div>`
        : page === "Anomalies"
          ? `<section><h2 class="warn">Spending alerts</h2><p>After the dataset opens, every new service and region gets one alert on its first paid day. On the opening day, only charges reaching a full day of the monthly budget trigger review. Spikes are flagged above 165% of the prior average and three standard deviations above it, using 7–14 observations. Seven consecutive daily increases of at least 3% trigger a growth alert. Savings assume half the excess could be avoided.</p>${table(
              "Date|Reason|Service|Region|Billed|Baseline|Possible savings|Review",
              a.map((t) => [
                t.day,
                t.reason,
                t.service,
                t.region,
                money(t.cost),
                t.baseline == null ? "No history" : money(t.baseline),
                t.extra == null ? "Unknown" : money(t.extra / 2),
                Object.hasOwn(advice, t.service)
                  ? advice[t.service]
                  : "Inspect usage",
              ]),
            )}</section>`
          : page === "Forecast"
            ? summary +
              `<section><h2>Monthly budget</h2><p>The opening-day review threshold is the monthly budget divided by the number of days in that month.</p><form class="row" onsubmit="event.preventDefault();api('budget',{amount:this.amount.value})"><input type="number" min="1" step=".01" name="amount" required aria-label="Budget" value="${b}"><button>Set budget</button></form><p>Estimated exhaustion · ${exhaustion}</p></section>` +
              stats({
                "Next month": money(n),
                "Daily mean absolute error": money(mae),
              }) +
              "<p>Forecasts use the median of the last 14 daily totals. Error compares each of the last 14 days with a forecast made from the preceding 14 days.</p>"
            : `<section><h2>Billing data · ${sums(r, "day").length} days</h2><p>Import at least 90 consecutive days using day,service,region,cost. Use YYYY-MM-DD and USD. Download the current data for a template.</p><input type="file" accept=".csv" aria-label="CSV"><button onclick="upload()">Import CSV</button></section><section class="row"><button onclick="exportRows(data.records)">Download billing CSV</button><button onclick="exportRows([{month:data.month,spent:data.spent,budget:data.budget,forecast:data.forecast,mae:data.mae}])">Download summary</button></section>`;
  if (page === "Explorer") {
    let filter = () => {
      let rows = r.filter(
        (t) =>
          ["service", "region"].every(
            (k) => !$("#" + k).value || $("#" + k).value === t[k],
          ) &&
          t.day >= $("#from").value &&
          (!$("#to").value || t.day <= $("#to").value),
      );
      $("#results").innerHTML = breakdown(rows);
      $("#csv").onclick = () =>
        rows.length ? exportRows(rows) : toast("No records");
    };
    $("#content").onchange = filter;
    filter();
  } else $("#content").onchange = null;
}

// Each point and category is calculated from the currently displayed window.
let metricIndex = 0,
  span = 1,
  splitBy = 0,
  chartRows = [];
function chooseMetric(kind, index) {
  if (kind === "series") metricIndex = index;
  if (kind === "span") span = index;
  if (kind === "breakdown") splitBy = index;
  render();
  document.getElementById(kind + index)?.focus({ preventScroll: true });
}
function options(kind, labels, chosen) {
  return `<div class="segments" role="group" aria-label="${kind}">${labels.map((s, i) => `<button id="${kind}${i}" aria-pressed="${i === chosen}" onclick="chooseMetric('${kind}',${i})">${s}</button>`).join("")}</div>`;
}
function graphPoint(i) {
  const row = chartRows[i];
  if (!row) return;
  const area = document.querySelector(".plot");
  area.querySelector(".guide").style.left = row.at + "%";
  const out = area.querySelector("output");
  out.textContent = row.label + " · " + row.text;
  out.style.left = Math.max(16, Math.min(84, row.at)) + "%";
  area.querySelector("input").setAttribute("aria-valuetext", out.textContent);
}
function trend(values, labels, format) {
  const max = Math.max(1, Math.ceil((Math.max(...values) * 1.04) / 4) * 4),
    avg = values.reduce((s, v) => s + v, 0) / values.length;
  chartRows = values.map((v, i) => ({
    at: (i * 100) / Math.max(values.length - 1, 1),
    top: 100 - (100 * v) / max,
    label: labels[i],
    text: format(v),
  }));
  const line = chartRows.map((r) => r.at * 8 + "," + r.top * 2).join(" ");
  const peak = chartRows[values.indexOf(Math.max(...values))];
  const ticks = Array.from({ length: 5 }, (_, i) =>
    Math.round(((values.length - 1) * i) / 4),
  );
  const axis = (v) =>
    v >= 1000 ? (v / 1000).toFixed(1) + "k" : Math.round(v * 10) / 10;
  return `<div class="graph"><div class="axis">${[1, 0.75, 0.5, 0.25, 0].map((v) => `<span>${axis(v * max)}</span>`).join("")}</div>
 <div class="plot" onpointermove="graphPoint(Math.round(Math.min(1,Math.max(0,(event.clientX-this.getBoundingClientRect().left)/this.clientWidth))*${values.length - 1}))">
 <svg aria-hidden="true" viewBox="0 0 800 200" preserveAspectRatio="none">
 <defs><linearGradient id="fillArea" x1="0" y1="0" x2="0" y2="1"><stop stop-color="var(--a)" stop-opacity=".24"/><stop offset="1" stop-color="var(--a)" stop-opacity=".01"/></linearGradient></defs>
 ${[0, 50, 100, 150, 200].map((y) => `<path d="M0 ${y}H800" stroke="var(--line)" stroke-dasharray="3 4"/>`).join("")}
 <polygon points="0,200 ${line} 800,200" fill="url(#fillArea)"/>
 <path d="M0 ${200 - (200 * avg) / max}H800" stroke="var(--sub)" stroke-dasharray="6 6" vector-effect="non-scaling-stroke"/>
 <polyline points="${line}" stroke="var(--tone)" fill="none" stroke-width="2.2" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>
 </svg><span class="peak" style="left:${peak.at}%;top:${peak.top}%"></span><div class="guide"></div><output></output>
 <input aria-label="Inspect chart" type="range" min="0" max="${values.length - 1}" value="${values.length - 1}" onfocus="graphPoint(this.value)" oninput="graphPoint(this.value)">
 </div><div class="dates">${ticks.map((i) => `<span>${esc(labels[i])}</span>`).join("")}</div></div>`;
}
function dashboard(model) {
  const {
    title,
    ranges,
    metrics,
    labels,
    panel,
    groups,
    items,
    format,
    note,
    legend,
  } = model;
  const selected = metrics[metricIndex];
  const total = items.reduce((s, t) => s + t[1], 0);
  return `<div class="dash">
 <section class="primary-chart"><div class="cap"><h2>${title}</h2>${options("span", ranges, span)}</div>
 <div class="strip">${metrics.map(([key, display], i) => `<button id="series${i}" aria-pressed="${metricIndex === i}" onclick="chooseMetric('series',${i})"><small>${key}</small><strong>${display}</strong></button>`).join("")}</div>
 <div class="legend"><b>${selected[4]}</b><small>Mean ${selected[3](selected[2].reduce((s, v) => s + v, 0) / labels.length)}</small></div>
 ${trend(selected[2], labels, selected[3])}
 <div class="note">${legend}</div></section>
 <section class="distribution"><div class="cap"><h2>${panel}</h2></div><div class="mix"><small>${note}</small><strong>${format(total)}</strong>
 ${options("breakdown", groups, splitBy)}
 <div class="mixrows">${items
   .slice(0, 6)
   .map(
     ([name, v, alert]) =>
       `<div class="item"><div class="line"><span>${esc(String(name))}</span><b>${format(v)}</b></div><div class="bar"><div class="${alert ? "attention" : ""}" style="width:${total ? (v * 100) / total : 0}%"></div></div></div>`,
   )
   .join("")}</div>
 ${items.length > 6 ? "<small>Top six categories shown</small>" : ""}</div></section></div>`;
}
function billOverview(records, alerts, forecast, budget) {
  const daily = sums(records, "day")
    .sort((a, b) => a[0].localeCompare(b[0]))
    .slice(-[7, 30, 90][span]);
  const start = daily[0][0];
  const rows = records.filter((t) => t.day >= start);
  const totals = daily.map((x) => x[1]);
  let balance = 0;
  const cumulative = totals.map((v) => (balance += v));
  const flagged = daily.map(
    ([day]) => alerts.filter((t) => t.day === day).length,
  );
  const labels = daily.map(([day]) =>
    new Date(day + "T00:00:00Z").toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    }),
  );
  const items = sums(rows, splitBy ? "region" : "service").sort(
    (a, b) => b[1] - a[1],
  );
  return dashboard({
    title: "Spending trend",
    ranges: ["7D", "30D", "90D"],
    labels,
    metrics: [
      [
        "Daily average",
        money(balance / daily.length),
        totals,
        money,
        "Daily spend",
      ],
      ["Total spend", money(balance), cumulative, money, "Cumulative spend"],
      [
        "Alerts",
        flagged.reduce((s, t) => s + t, 0),
        flagged,
        (v) => String(+v.toFixed(1)),
        "Daily alerts",
      ],
    ],
    panel: "Cost breakdown",
    groups: ["Service", "Region"],
    items,
    format: money,
    note: daily.length + " days of charges",
    legend: `<b>Month-end estimate ${money(forecast)}</b>${forecast > budget ? '<span class="warn">Over budget by ' + money(forecast - budget) + "</span>" : "Within " + money(budget) + " budget"}`,
  });
}
