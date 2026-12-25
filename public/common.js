const $ = (s) => document.querySelector(s),
  esc = (x) =>
    String(x)
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll('"', "&quot;"),
  money = (x) =>
    Number(x).toLocaleString("en-US", { style: "currency", currency: "USD" });
let data,
  page = pages[0],
  timer,
  busy = false;
const user = (localStorage.user ||= crypto.randomUUID());
function theme() {
  document.body.classList.toggle("dark");
  localStorage.CostGuardDark = document.body.classList.contains("dark");
}
if (localStorage.CostGuardDark === "true") document.body.classList.add("dark");
function toast(msg) {
  $("#toast").textContent = msg;
  clearTimeout(timer);
  timer = setTimeout(() => ($("#toast").textContent = ""), 4000);
}
function modal(html) {
  $("#detail").innerHTML = html;
  $("#panel").showModal();
}
function stats(items) {
  return (
    '<div class="grid">' +
    Object.entries(items)
      .map(
        ([k, v]) =>
          `<section><small>${k}</small><div class="metric">${v}</div></section>`,
      )
      .join("") +
    "</div>"
  );
}
function table(head, items) {
  return items.length
    ? `<table><thead><tr>${head
        .split("|")
        .map((h) => "<th>" + h + "</th>")
        .join(
          "",
        )}</tr></thead><tbody>${items.map((r) => "<tr>" + r.map((x, i) => '<td data-label="' + head.split("|")[i] + '">' + x + "</td>").join("") + "</tr>").join("")}</tbody></table>`
    : "<p>No matching records yet.</p>";
}
function chart(values, labels) {
  let max = Math.max(1, ...values),
    w = 900 / values.length;
  return `<svg viewBox="0 0 900 160" preserveAspectRatio="none" role="img" aria-label="Trend from oldest to newest">${values.map((v, i) => `<rect x="${i * w}" y="${160 - (v / max) * 155}" width="${w * 0.84}" height="${(v / max) * 155}" rx="3" fill="var(--a)" opacity="${0.5 + (0.5 * v) / max}"><title>${labels[i]} · ${v.toFixed(2)}</title></rect>`).join("")}</svg><div class="row"><small class="push">${labels[0]}</small><small>${labels.at(-1)}</small></div>`;
}
function go(p) {
  page = p;
  $("nav").innerHTML = pages
    .map(
      (x) =>
        `<button aria-current="${x === page ? "page" : "false"}" class="${x === page ? "active" : ""}" onclick="go('${x}')">${x}</button>`,
    )
    .join("");
  $("#title").textContent = p === pages[0] ? "Cloud spending" : p;
  render();
}
async function api(action = "state", args = {}, silent = false) {
  if (busy && silent) return;
  busy = true;
  try {
    let r = await fetch("/api/" + action, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(action === "state"
            ? {}
            : { "X-Admin-Token": prompt("Local operator token") || "" }),
        },
        body: JSON.stringify({ ...args, user }),
      }),
      result = await r.json();
    if (!r.ok) throw Error(result.detail || "Request failed");
    $("#status").textContent = "● Connected";
    if (result.message) toast(result.message);
    data = result;
    if (!silent || !document.activeElement.matches("input,select")) go(page);
    return true;
  } catch (e) {
    toast(e.message);
    if (e instanceof TypeError) $("#status").textContent = "Offline";
  } finally {
    busy = false;
  }
}
window.addEventListener("load", () => {
  api();
  if (interval) setInterval(() => api("state", {}, true), interval);
});
