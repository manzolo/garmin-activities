"use strict";

const SPORTS = {
  running: { label: "Corsa", icon: "🏃", cls: "run", color: "var(--run)", hex: "#f47230" },
  walking: { label: "Camminata", icon: "🚶", cls: "walk", color: "var(--walk)", hex: "#257de0" },
  hiking: { label: "Escursione", icon: "🥾", cls: "walk", color: "var(--walk)", hex: "#257de0" },
  cycling: { label: "Bici", icon: "🚴", cls: "bike", color: "var(--bike)", hex: "#00b894" },
};
const OTHER = { label: "Attività", icon: "⏱️", cls: "other", color: "var(--other)", hex: "#f2a600" };
const MONTHS = ["gennaio", "febbraio", "marzo", "aprile", "maggio", "giugno", "luglio",
  "agosto", "settembre", "ottobre", "novembre", "dicembre"];
const MON_SHORT = ["gen", "feb", "mar", "apr", "mag", "giu", "lug", "ago", "set", "ott", "nov", "dic"];
const DOW = ["lun", "mar", "mer", "gio", "ven", "sab", "dom"];

const $ = (id) => document.getElementById(id);
const sport = (a) => SPORTS[a.sport] || OTHER;
const localDate = (a) => a.start.slice(0, 10);          // the server already sends Europe/Rome time
const localTime = (a) => a.start.slice(11, 16);
const monthKey = (a) => a.start.slice(0, 7);
const nf = (n, d = 1) => n.toLocaleString("it-IT", { minimumFractionDigits: d, maximumFractionDigits: d });

function fmtDuration(s) {
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = Math.round(s % 60);
  return h ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}`
           : `${m}:${String(sec).padStart(2, "0")}`;
}
function fmtPace(a) {
  if (!a.distance_km || a.distance_km < 0.05) return "—";
  const p = a.duration_s / a.distance_km;
  return `${Math.floor(p / 60)}:${String(Math.round(p % 60)).padStart(2, "0")} /km`;
}
function fmtDay(a, withYear) {
  const [y, m, d] = localDate(a).split("-").map(Number);
  const dow = DOW[(new Date(y, m - 1, d).getDay() + 6) % 7];
  return `${dow} ${d} ${withYear ? MONTHS[m - 1] + " " + y : MON_SHORT[m - 1]}`;
}

const state = { view: "grid", all: [], list: [], filter: "all", current: null, calMonth: null, map: null, layer: null };

/* ---------- loading ---------- */

async function load() {
  const res = await fetch("/api/activities");
  const data = await res.json();
  state.all = data.activities;
  const status = [];
  if (data.scanning) status.push(`Lettura dei file: ${data.done} di ${data.total}…`);
  if (data.errors) status.push(`${data.errors} file non letti`);
  $("status").textContent = status.join(" · ");
  applyFilter();
  if (data.scanning) setTimeout(load, 1500);
  else route();
}

function applyFilter() {
  state.list = state.all.filter((a) => state.filter === "all" || sport(a).cls === state.filter);
  renderFilters();
  renderTotals();
  renderGrid();
  renderScrubber();
  if (typeof renderStats === "function") renderStats();
}

/* ---------- grid ---------- */

function renderFilters() {
  const present = new Set(state.all.map((a) => sport(a).cls));
  const opts = [["all", "Tutte"], ["run", "Corsa"], ["walk", "Camminate"], ["bike", "Bici"], ["other", "Altro"]]
    .filter(([k]) => k === "all" || present.has(k));
  $("filters").replaceChildren(...opts.map(([k, label]) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.dataset.sport = k;
    b.setAttribute("aria-pressed", String(state.filter === k));
    b.onclick = () => { state.filter = k; applyFilter(); $("filters").querySelector('[aria-pressed="true"]').focus({ preventScroll: true }); };
    return b;
  }));
}

function renderTotals() {
  const km = state.list.reduce((s, a) => s + a.distance_km, 0);
  const first = state.list[0], last = state.list[state.list.length - 1];
  const days = new Set(state.list.map(localDate)).size;
  $("totals").innerHTML = `<div><b>${nf(km, 0)}<small> km</small></b><span>di strada percorsa</span></div><div><b>${state.list.length}</b><span>attività nel diario</span></div><div><b>${days}</b><span>giorni in movimento</span></div>`;
  $("archive-range").textContent = first ? `${fmtDay(first, true)} — ${fmtDay(last, true)}` : "Nessuna attività";
}

function thumbSvg(points, color, cls = "") {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("viewBox", "0 0 125 100");
  if (cls) svg.setAttribute("class", cls);
  svg.setAttribute("aria-hidden", "true");
  if (!points || points.length < 2) {
    const label = document.createElementNS(ns, "text");
    label.setAttribute("x", "62.5"); label.setAttribute("y", "55");
    label.setAttribute("text-anchor", "middle"); label.setAttribute("class", "thumb-empty");
    label.textContent = "Senza tracciato GPS";
    svg.append(label);
    return svg;
  }
  const k = Math.cos((points[0][0] * Math.PI) / 180);
  const xy = points.map(([lat, lon]) => [lon * k, -lat]);
  const xs = xy.map((p) => p[0]), ys = xy.map((p) => p[1]);
  const minX = Math.min(...xs), minY = Math.min(...ys);
  const w = Math.max(...xs) - minX || 1e-9, h = Math.max(...ys) - minY || 1e-9;
  const s = Math.min(105 / w, 80 / h);
  const ox = (125 - w * s) / 2, oy = (100 - h * s) / 2;
  const line = document.createElementNS(ns, "polyline");
  line.setAttribute("points", xy.map(([x, y]) => `${(ox + (x - minX) * s).toFixed(1)},${(oy + (y - minY) * s).toFixed(1)}`).join(" "));
  line.setAttribute("fill", "none");
  line.setAttribute("stroke", color);
  line.setAttribute("stroke-width", "2.2");
  line.setAttribute("stroke-linejoin", "round");
  line.setAttribute("stroke-linecap", "round");
  const halo = line.cloneNode();
  halo.setAttribute("stroke", "#fff"); halo.setAttribute("stroke-width", "5");
  svg.append(halo, line);
  const start = document.createElementNS(ns, "circle");
  start.setAttribute("cx", (ox + (xy[0][0] - minX) * s).toFixed(1));
  start.setAttribute("cy", (oy + (xy[0][1] - minY) * s).toFixed(1));
  start.setAttribute("r", "2.6"); start.setAttribute("fill", color);
  start.setAttribute("stroke", "#fff"); start.setAttribute("stroke-width", "1.2");
  svg.append(start);
  return svg;
}

function groups(list) {
  const out = new Map();
  for (const a of list) {
    const k = monthKey(a);
    if (!out.has(k)) out.set(k, []);
    out.get(k).push(a);
  }
  return out;
}

function renderGrid() {
  const frag = document.createDocumentFragment();
  const byMonth = [...groups(state.list)].reverse();          // newest first, like a photo roll
  for (const [k, acts] of byMonth) {
    const [y, m] = k.split("-").map(Number);
    const sec = document.createElement("section");
    sec.className = "month";
    sec.id = `m-${k}`;
    const km = acts.reduce((s, a) => s + a.distance_km, 0);
    sec.innerHTML = `<h2>${MONTHS[m - 1]} ${y}<small>${acts.length} attività · ${nf(km)} km</small></h2>`;
    const cards = document.createElement("div");
    cards.className = "cards";
    for (const a of [...acts].reverse()) {
      const sp = sport(a);
      const b = document.createElement("button");
      b.className = "card";
      b.dataset.id = a.id;
      b.title = `${sp.label} — ${fmtDay(a, true)} ${localTime(a)}`;
      const preview = document.createElement("div");
      preview.className = "preview";
      preview.append(thumbSvg(a.thumb, sp.color));
      const badge = document.createElement("span");
      badge.className = "sport-badge";
      badge.style.setProperty("--sport", sp.color);
      badge.textContent = sp.label;
      preview.append(badge);
      b.append(preview);
      const meta = document.createElement("div");
      meta.className = "meta";
      meta.innerHTML = `<div class="day">${fmtDay(a)} · ${localTime(a)}</div>
        <div class="km">${nf(a.distance_km, 2)} <small>km</small><span>${fmtDuration(a.duration_s)}</span></div>`;
      b.append(meta);
      b.onclick = () => open(a.id);
      cards.append(b);
    }
    sec.append(cards);
    frag.append(sec);
  }
  if (!byMonth.length) {
    const empty = document.createElement("p");
    empty.className = "empty"; empty.textContent = "Nessuna attività da mostrare.";
    frag.append(empty);
  }
  $("grid").replaceChildren(frag);
}

function renderScrubber() {
  const frag = document.createDocumentFragment();
  let lastYear = null;
  for (const k of [...groups(state.list).keys()].reverse()) {
    const [y, m] = k.split("-");
    if (y !== lastYear) {
      const ya = document.createElement("a");
      ya.className = "year";
      ya.textContent = y;
      ya.href = `#m-${k}`;
      ya.onclick = (e) => { e.preventDefault(); $(`m-${k}`).scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" }); };
      frag.append(ya);
      lastYear = y;
    }
    const a = document.createElement("a");
    a.className = "mon";
    a.textContent = MON_SHORT[Number(m) - 1];
    a.href = `#m-${k}`;
    a.onclick = (e) => { e.preventDefault(); $(`m-${k}`).scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" }); };
    frag.append(a);
  }
  $("scrubber").replaceChildren(frag);
}

/* ---------- viewer ---------- */

function ensureMap() {
  if (state.map) return;
  state.map = L.map("map", { zoomControl: true });
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  }).addTo(state.map);
  state.layer = L.layerGroup().addTo(state.map);
}

let viewerReturnFocus = null;

async function open(id, push = true) {
  const res = await fetch(`/api/activities/${encodeURIComponent(id)}`);
  if (!res.ok) { close(); return; }
  const a = await res.json();
  state.current = a;
  state.calMonth = monthKey(a);
  if (push && location.hash !== `#a=${id}`) history.pushState(null, "", `#a=${id}`);
  const opening = $("viewer").hidden;
  if (opening) viewerReturnFocus = document.activeElement;
  $("viewer").hidden = false;
  document.querySelectorAll(".top, #grid-intro, #gridview, #stats").forEach((el) => { el.inert = true; });
  document.body.style.overflow = "hidden";
  ensureMap();
  state.map.invalidateSize();
  drawTrack(a);
  renderPanel(a);
  renderCalendar();
  if (opening) $("close").focus({ preventScroll: true });
}

function close(push = true) {
  $("viewer").hidden = true;
  document.body.style.overflow = "";
  document.querySelectorAll(".top, #grid-intro, #gridview, #stats").forEach((el) => { el.inert = false; });
  if (push) history.pushState(null, "", state.view === "stats" ? "#stats" : location.pathname);
  if (state.view === "stats") {
    if (viewerReturnFocus?.isConnected) viewerReturnFocus.focus({ preventScroll: true });
    return;
  }
  const card = state.current && document.querySelector(`.card[data-id="${state.current.id}"]`);
  if (card) card.scrollIntoView({ block: "center" }), card.focus({ preventScroll: true });
}

function drawTrack(a) {
  state.layer.clearLayers();
  const has = a.track && a.track.length > 1;
  $("no-track").hidden = has;
  if (!has) { state.map.setView([42.5, 12.5], 6); return; }
  const color = sport(a).hex;
  const line = L.polyline(a.track, { color, weight: 4, opacity: 0.9 }).addTo(state.layer);
  L.circleMarker(a.track[0], { radius: 7, color: "#fff", weight: 2, fillColor: "#2f7d5b", fillOpacity: 1 })
    .bindTooltip("Partenza").addTo(state.layer);
  L.circleMarker(a.track[a.track.length - 1], { radius: 7, color: "#fff", weight: 2, fillColor: "#1d1f1e", fillOpacity: 1 })
    .bindTooltip("Arrivo").addTo(state.layer);
  state.map.fitBounds(line.getBounds(), { padding: [30, 30] });
}

function indexInList(id) { return state.list.findIndex((x) => x.id === id); }

function renderPanel(a) {
  const sp = sport(a);
  const i = indexInList(a.id);
  $("v-title").textContent = `${sp.label} · ${nf(a.distance_km, 2)} km`;
  $("v-sport").textContent = sp.label;
  $("v-sport").style.setProperty("--sport", sp.color);
  $("v-sub").textContent = `${fmtDay(a, true)}, ore ${localTime(a)}${a.truncated ? " · file incompleto" : ""}`;
  $("prev").disabled = i <= 0;
  $("next").disabled = i < 0 || i >= state.list.length - 1;
  $("pos").textContent = i >= 0 ? `${i + 1} di ${state.list.length}` : "";
  const speed = a.duration_s ? (a.distance_km / (a.duration_s / 3600)) : 0;
  const rows = [
    ["Distanza", `${nf(a.distance_km, 2)} km`],
    ["Durata", fmtDuration(a.duration_s)],
    a.sport === "cycling" ? ["Velocità", `${nf(speed)} km/h`] : ["Passo", fmtPace(a)],
    ["Dislivello", a.ascent_m != null ? `${a.ascent_m} m` : "—"],
    ["FC media", a.avg_hr ? `${a.avg_hr} bpm` : "—"],
    ["FC max", a.max_hr ? `${a.max_hr} bpm` : "—"],
    ["Calorie", a.calories ? `${a.calories}` : "—"],
    ["Tempo totale", fmtDuration(a.elapsed_s)],
  ];
  $("v-stats").innerHTML = rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join("");
  renderChart(a.series || {});
}

function renderChart(s) {
  const svg = $("v-chart");
  const x = (s.km && s.km.some((v) => v != null)) ? s.km : s.t;
  const parts = [];
  const legend = [];
  const scaleX = (v, xmin, xmax) => ((v - xmin) / (xmax - xmin || 1)) * 320;
  if (x && x.length > 1) {
    const xs = x.filter((v) => v != null);
    const xmin = Math.min(...xs), xmax = Math.max(...xs);
    const path = (vals, top, bottom) => {
      const pts = vals.map((v, i) => (v == null || x[i] == null) ? null : [scaleX(x[i], xmin, xmax), v]).filter(Boolean);
      if (pts.length < 2) return null;
      const ys = pts.map((p) => p[1]);
      const lo = Math.min(...ys), hi = Math.max(...ys);
      return pts.map(([px, v]) => [px, bottom - ((v - lo) / (hi - lo || 1)) * (bottom - top)]);
    };
    const alt = path(s.alt || [], 40, 115);
    if (alt) {
      const d = `M${alt[0][0]},120 ` + alt.map(([a, b]) => `L${a.toFixed(1)},${b.toFixed(1)}`).join(" ") + ` L${alt[alt.length - 1][0]},120 Z`;
      parts.push(`<path d="${d}" fill="#d9d4c7" stroke="none"/>`);
      const vals = (s.alt || []).filter((v) => v != null);
      legend.push(`<b style="background:#d9d4c7"></b>quota ${Math.round(Math.min(...vals))}–${Math.round(Math.max(...vals))} m`);
    }
    const hr = path(s.hr || [], 8, 100);
    if (hr) {
      parts.push(`<polyline points="${hr.map(([a, b]) => `${a.toFixed(1)},${b.toFixed(1)}`).join(" ")}" fill="none" stroke="#c0392b" stroke-width="1.3" vector-effect="non-scaling-stroke"/>`);
      const vals = (s.hr || []).filter((v) => v != null);
      legend.push(`<b style="background:#c0392b"></b>battito ${Math.min(...vals)}–${Math.max(...vals)} bpm`);
    }
  }
  svg.innerHTML = parts.join("");
  $("v-legend").innerHTML = legend.length ? legend.join("") : "Nessun dato di quota o battito";
}

/* ---------- calendar: only months that have activities ---------- */

function monthsWithActivities() { return [...groups(state.list).keys()]; }

function renderCalendar() {
  const key = state.calMonth;
  const [y, m] = key.split("-").map(Number);
  $("cal-title").textContent = `${MONTHS[m - 1]} ${y}`;
  const months = monthsWithActivities();
  $("cal-prev").disabled = !months.some((k) => k < key);
  $("cal-next").disabled = !months.some((k) => k > key);

  const byDay = new Map();
  for (const a of state.list) if (monthKey(a) === key) {
    const d = Number(localDate(a).slice(8, 10));
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(a);
  }
  const cells = DOW.map((d) => `<span class="dow">${d}</span>`);
  const lead = (new Date(y, m - 1, 1).getDay() + 6) % 7;
  for (let i = 0; i < lead; i++) cells.push("<span></span>");
  const days = new Date(y, m, 0).getDate();
  const curDay = state.current && monthKey(state.current) === key ? Number(localDate(state.current).slice(8, 10)) : null;
  for (let d = 1; d <= days; d++) {
    const acts = byDay.get(d);
    if (!acts) { cells.push(`<span class="d">${d}</span>`); continue; }
    const cls = ["d", "has", sport(acts[0]).cls, d === curDay ? "current" : ""].join(" ");
    const title = acts.map((a) => `${sport(a).label} ${nf(a.distance_km)} km`).join(", ");
    cells.push(`<button class="${cls}" data-day="${d}" title="${title}">${d}</button>`);
  }
  const grid = $("cal-grid");
  grid.innerHTML = cells.join("");
  grid.querySelectorAll("button[data-day]").forEach((b) => {
    b.onclick = () => {
      const acts = byDay.get(Number(b.dataset.day));
      // a second click on a day with several activities moves to the next one of that day
      const at = acts.findIndex((a) => a.id === state.current.id);
      open(acts[(at + 1) % acts.length].id);
    };
  });
}

function shiftCalendar(dir) {
  const months = monthsWithActivities();
  const key = state.calMonth;
  const target = dir < 0 ? months.filter((k) => k < key).pop() : months.find((k) => k > key);
  if (target) { state.calMonth = target; renderCalendar(); }
}

function step(dir) {
  if (!state.current) return;
  const i = indexInList(state.current.id);
  const j = i + dir;
  if (i >= 0 && j >= 0 && j < state.list.length) open(state.list[j].id);
}

/* ---------- routing and keys ---------- */

function setView(view) {
  state.view = view;
  $("stats").hidden = view !== "stats";
  $("grid-intro").hidden = view === "stats";
  $("gridview").hidden = view === "stats";
  $("tab-grid").classList.toggle("on", view === "grid");
  $("tab-stats").classList.toggle("on", view === "stats");
  for (const name of ["grid", "stats"]) {
    if (view === name) $(`tab-${name}`).setAttribute("aria-current", "page");
    else $(`tab-${name}`).removeAttribute("aria-current");
  }
}

function route() {
  const m = location.hash.match(/^#a=(.+)$/);
  if (m) { open(decodeURIComponent(m[1]), false); return; }
  setView(location.hash === "#stats" ? "stats" : "grid");
  if (!$("viewer").hidden) close(false);
}

window.addEventListener("popstate", route);
document.addEventListener("keydown", (e) => {
  if ($("viewer").hidden) return;
  if (e.key === "Tab") {
    const focusable = [...$("viewer").querySelectorAll('button:not(:disabled), a[href], [tabindex="0"]')].filter((el) => el.getClientRects().length);
    const at = focusable.indexOf(document.activeElement);
    if (e.shiftKey && at <= 0) { e.preventDefault(); focusable.at(-1)?.focus(); }
    else if (!e.shiftKey && (at === focusable.length - 1 || at < 0)) { e.preventDefault(); focusable[0]?.focus(); }
  }
  else if (e.key === "ArrowLeft") { e.preventDefault(); step(-1); }
  else if (e.key === "ArrowRight") { e.preventDefault(); step(1); }
  else if (e.key === "ArrowUp") { e.preventDefault(); shiftCalendar(-1); }
  else if (e.key === "ArrowDown") { e.preventDefault(); shiftCalendar(1); }
  else if (e.key === "Escape") close();
});
$("prev").onclick = () => step(-1);
$("next").onclick = () => step(1);
$("close").onclick = () => close();
$("cal-prev").onclick = () => shiftCalendar(-1);
$("cal-next").onclick = () => shiftCalendar(1);

load();
