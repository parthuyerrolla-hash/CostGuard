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
      ? summary +
        `<p>${f > b ? '<span class="warn">Projected budget overrun of ' + money(f - b)+'</span>' : "Projected spend is within budget."} Showing the latest 30 days below.</p>` +
        breakdown(r.filter((t) => t.day >= sums(r, "day").at(-30)[0]))
      : page === "Explorer"
        ? `<section class="row">${pick("service")}${pick("region")}<label>From<input id="from" type="date"></label><label>Through<input id="to" type="date"></label><button id="csv">Export filtered CSV</button></section><div id="results"></div>`
        : page === "Anomalies"
          ? `<section><h2 class="warn">Spending alerts</h2><p>After the dataset opens, every new service and region gets one alert on its first paid day. On the opening day, only charges reaching a full day of the monthly budget trigger review. Spikes are flagged above 165% of the prior average and three standard deviations above it, using 7–14 observations. Seven consecutive daily increases of at least 3% trigger a growth alert. Savings assume half the excess could be avoided.</p>${table(
              "Date|Reason|Service|Region|Billed|Baseline|Possible savings|Review",
              a.map((t) => [
                t.day, t.reason,
                t.service,
                t.region,
                money(t.cost),
                t.baseline==null?"No history":money(t.baseline),
                t.extra==null?"Unknown":money(t.extra / 2),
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
