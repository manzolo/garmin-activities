"use strict";
/* Statistics page. Shares state, helpers and the sport filter with app.js. */

const KIND_ORDER = ["walk", "run", "bike", "other"];        // fixed colour slots, never re-ranked
const KIND = {
  walk: { label: "Camminate", one: "camminata", many: "camminate", color: "var(--walk)" },
  run: { label: "Corsa", one: "corsa", many: "corse", color: "var(--run)" },
  bike: { label: "Bici", one: "uscita in bici", many: "uscite in bici", color: "var(--bike)" },
  other: { label: "Altro", one: "attività", many: "attività", color: "var(--other)" },
};
const HEAT = ["#b6d5f8", "#84b9f3", "#519ced", "#2370cd", "#0f4a96"];   // sequential blue
const HEAT_LIMITS = [3, 6, 10, 15];                                         // km per day

const stats = { year: "all" };

const yearOf = (a) => a.start.slice(0, 4);
const kindOf = (a) => sport(a).cls;
const sum = (xs, f) => xs.reduce((s, x) => s + f(x), 0);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

function hours(s) {
  const h = s / 3600;
  return h >= 10 ? `${nf(h, 0)} h` : `${Math.floor(h)} h ${String(Math.round((s % 3600) / 60)).padStart(2, "0")} min`;
}
function pace(sec, km) {
  if (!km) return "—";
  const p = sec / km;
  return `${Math.floor(p / 60)}:${String(Math.round(p % 60)).padStart(2, "0")} /km`;
}

function statsList() {
  return state.list.filter((a) => stats.year === "all" || yearOf(a) === stats.year);
}

function renderStats() {
  if (!$("stats")) return;
  renderYears();
  const list = statsList();
  renderTiles(list);
  renderKinds(list);
  renderBars(list);
  renderHeat(list);
  renderRecords(list);
}

function renderYears() {
  const years = [...new Set(state.list.map(yearOf))].sort();
  if (stats.year !== "all" && !years.includes(stats.year)) stats.year = "all";
  const opts = [["all", "Tutti gli anni"], ...years.map((y) => [y, y])];
  $("years").replaceChildren(...opts.map(([k, label]) => {
    const b = document.createElement("button");
    b.textContent = label;
    b.setAttribute("aria-pressed", String(stats.year === k));
    b.onclick = () => { stats.year = k; renderStats(); $("years").querySelector('[aria-pressed="true"]').focus({ preventScroll: true }); };
    return b;
  }));
}

function renderTiles(list) {
  const days = new Set(list.map(localDate)).size;
  const tiles = [
    [nf(sum(list, (a) => a.distance_km), 0), "km in tutto"],
    [String(list.length), list.length === 1 ? "attività" : "attività"],
    [hours(sum(list, (a) => a.duration_s)), "in movimento"],
    [`${nf(sum(list, (a) => a.ascent_m || 0), 0)} m`, "di dislivello"],
    [String(days), days === 1 ? "giorno attivo" : "giorni attivi"],
  ];
  $("tiles").innerHTML = tiles.map(([v, k]) => `<div class="tile"><b>${v}</b><span>${k}</span></div>`).join("");
}

function renderKinds(list) {
  const out = [];
  for (const k of KIND_ORDER) {
    const acts = list.filter((a) => kindOf(a) === k);
    if (!acts.length) continue;
    const km = sum(acts, (a) => a.distance_km);
    const longest = acts.reduce((m, a) => (a.distance_km > m.distance_km ? a : m));
    const timed = acts.filter((a) => a.distance_km >= 1);
    out.push(`<div class="kind">
      <h4><i style="background:${KIND[k].color}"></i>${KIND[k].label}</h4>
      <p class="big">${acts.length} <small>${acts.length === 1 ? KIND[k].one : KIND[k].many}</small></p>
      <p class="big">${nf(km, 0)} <small>km</small></p>
      <dl>
        <div><dt>media</dt><dd>${nf(km / acts.length)} km</dd></div>
        <div><dt>passo medio</dt><dd>${pace(sum(timed, (a) => a.duration_s), sum(timed, (a) => a.distance_km))}</dd></div>
        <div><dt>la più lunga</dt><dd><a href="#a=${longest.id}">${nf(longest.distance_km, 2)} km, ${fmtDay(longest, true)}</a></dd></div>
      </dl>
    </div>`);
  }
  $("kinds").innerHTML = out.join("") || `<p class="empty">Nessuna attività con questi filtri.</p>`;
}

/* ---- stacked bars: km per month (one year) or per year (all years) ---- */

function buckets(list) {
  if (stats.year === "all") {
    const years = [...new Set(state.list.map(yearOf))].sort();
    return years.map((y) => ({ key: y, label: y, acts: list.filter((a) => yearOf(a) === y) }));
  }
  return MON_SHORT.map((m, i) => {
    const key = `${stats.year}-${String(i + 1).padStart(2, "0")}`;
    return { key, label: m, acts: list.filter((a) => monthKey(a) === key) };
  });
}

function renderBars(list) {
  const bs = buckets(list);
  const kinds = KIND_ORDER.filter((k) => list.some((a) => kindOf(a) === k));
  $("bars-title").textContent = stats.year === "all" ? "Chilometri anno per anno" : `Chilometri mese per mese, ${stats.year}`;
  $("bars-legend").innerHTML = kinds.length > 1
    ? kinds.map((k) => `<span><i style="background:${KIND[k].color}"></i>${KIND[k].label}</span>`).join("") : "";
  const max = Math.max(1, ...bs.map((b) => sum(b.acts, (a) => a.distance_km)));
  const W = 640, H = 220, top = 18, bottom = 24, left = 34;
  const plotH = H - top - bottom;
  const slot = (W - left) / bs.length;
  const bw = Math.min(46, slot * 0.62);
  const nice = niceStep(max);
  let svg = "";
  for (let v = nice; v <= max * 1.001; v += nice) {
    const y = top + plotH - (v / max) * plotH;
    svg += `<line x1="${left}" x2="${W}" y1="${y}" y2="${y}" class="grid"/><text x="${left - 6}" y="${y + 4}" class="axis" text-anchor="end">${nf(v, 0)}</text>`;
  }
  svg += `<line x1="${left}" x2="${W}" y1="${top + plotH}" y2="${top + plotH}" class="base"/>`;
  bs.forEach((b, i) => {
    const x = left + slot * i + (slot - bw) / 2;
    const total = sum(b.acts, (a) => a.distance_km);
    // a hit target the full height of the slot, larger than the mark, drawn under the segments
    svg += `<rect x="${left + slot * i}" y="${top}" width="${slot}" height="${plotH}" fill="transparent" class="hit"
      data-tip="${esc(`${b.label}${stats.year === "all" ? "" : " " + stats.year}: ${nf(total)} km, ${b.acts.length} attività`)}"
      data-bucket="${b.key}"/>`;
    let y = top + plotH;
    const segs = kinds.map((k) => [k, sum(b.acts.filter((a) => kindOf(a) === k), (a) => a.distance_km)]).filter(([, km]) => km > 0);
    segs.forEach(([k, km], si) => {
      const h = (km / max) * plotH;
      const gap = si > 0 ? 2 : 0;                     // 2px surface gap between stacked segments
      const isTop = si === segs.length - 1;
      const hh = Math.max(h - gap, 0.5);
      y -= h;
      const tip = `${b.label}${stats.year === "all" ? "" : " " + stats.year} · ${KIND[k].label}: ${nf(km)} km, ${b.acts.filter((a) => kindOf(a) === k).length} attività`;
      svg += isTop
        ? `<path d="${roundedTop(x, y, bw, hh, 4)}" fill="${KIND[k].color}" class="hit" data-bucket="${b.key}" data-tip="${esc(tip)}"/>`
        : `<rect x="${x}" y="${y}" width="${bw}" height="${hh}" fill="${KIND[k].color}" class="hit" data-bucket="${b.key}" data-tip="${esc(tip)}"/>`;
    });
    if (total > 0) svg += `<text x="${x + bw / 2}" y="${y - 5}" class="val" text-anchor="middle">${nf(total, 0)}</text>`;
    svg += `<text x="${x + bw / 2}" y="${H - 6}" class="axis" text-anchor="middle">${b.label}</text>`;
  });
  $("bars").innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="group" aria-label="${esc($("bars-title").textContent)}">${svg}</svg>`;
  $("bars").querySelectorAll(".hit").forEach((r) => {
    // One keyboard target per bucket; each coloured segment keeps its pointer tooltip.
    if (r.getAttribute("fill") === "transparent") makeChartButton(r);
    r.onclick = () => {
      const k = r.dataset.bucket;
      if (stats.year === "all") { stats.year = k; renderStats(); }
      else { const sec = document.getElementById(`m-${k}`); if (sec) { location.hash = ""; setTimeout(() => sec.scrollIntoView(), 50); } }
    };
  });

  const head = `<tr><th>${stats.year === "all" ? "Anno" : "Mese"}</th>${kinds.map((k) => `<th>${KIND[k].label} (n)</th><th>${KIND[k].label} (km)</th>`).join("")}<th>Totale km</th></tr>`;
  const rows = bs.map((b) => `<tr><td>${b.label}</td>${kinds.map((k) => {
    const acts = b.acts.filter((a) => kindOf(a) === k);
    return `<td>${acts.length || ""}</td><td>${acts.length ? nf(sum(acts, (a) => a.distance_km)) : ""}</td>`;
  }).join("")}<td><b>${nf(sum(b.acts, (a) => a.distance_km))}</b></td></tr>`).join("");
  $("bars-table").innerHTML = `<table>${head}${rows}</table>`;
}

function niceStep(max) {
  const raw = max / 4;
  const p = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * p).find((s) => s >= raw);
}

function roundedTop(x, y, w, h, r) {
  r = Math.min(r, w / 2, h);
  return `M${x},${y + h} V${y + r} Q${x},${y} ${x + r},${y} H${x + w - r} Q${x + w},${y} ${x + w},${y + r} V${y + h} Z`;
}

/* ---- daily heatmap, one row of weeks per year ---- */

function renderHeat(list) {
  const years = stats.year === "all" ? [...new Set(list.map(yearOf))].sort().reverse() : [stats.year];
  const byDay = new Map();
  for (const a of list) {
    const d = localDate(a);
    if (!byDay.has(d)) byDay.set(d, []);
    byDay.get(d).push(a);
  }
  const cell = 11, gap = 2, left = 30;
  const out = years.map((y) => {
    const jan1 = new Date(Number(y), 0, 1);
    const lead = (jan1.getDay() + 6) % 7;
    let rects = "";
    let monthLabels = "";
    for (let d = new Date(jan1); d.getFullYear() === Number(y); d.setDate(d.getDate() + 1)) {
      const doy = Math.round((d - jan1) / 86400000);
      const col = Math.floor((doy + lead) / 7), row = (d.getDay() + 6) % 7;
      const key = `${y}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
      const acts = byDay.get(key);
      const x = left + col * (cell + gap), yy = 16 + row * (cell + gap);
      if (d.getDate() === 1) monthLabels += `<text x="${x}" y="10" class="axis">${MON_SHORT[d.getMonth()]}</text>`;
      if (!acts) { rects += `<rect x="${x}" y="${yy}" width="${cell}" height="${cell}" rx="2" class="empty"/>`; continue; }
      const km = sum(acts, (a) => a.distance_km);
      const step = HEAT_LIMITS.findIndex((l) => km < l);
      const fill = HEAT[step === -1 ? HEAT.length - 1 : step];
      const tip = `${fmtDay(acts[0], true)}: ${acts.map((a) => `${sport(a).label} ${nf(a.distance_km)} km`).join(", ")}`;
      rects += `<rect x="${x}" y="${yy}" width="${cell}" height="${cell}" rx="2" fill="${fill}" class="day" data-id="${acts[0].id}" data-tip="${esc(tip)}"/>`;
    }
    const days = ["lun", "", "mer", "", "ven", "", ""].map((t, i) => t ? `<text x="0" y="${16 + i * (cell + gap) + 9}" class="axis">${t}</text>` : "").join("");
    const w = left + 54 * (cell + gap);
    return `<div class="heat-year"><h4>${y}</h4><svg viewBox="0 0 ${w} ${16 + 7 * (cell + gap)}">${monthLabels}${days}${rects}</svg></div>`;
  });
  $("heat").innerHTML = out.join("") || `<p class="empty">Nessuna attività con questi filtri.</p>`;
  $("heat").querySelectorAll(".day").forEach((r) => { makeChartButton(r); r.onclick = () => open(r.dataset.id); });
  const labels = ["meno di 3 km", "3–6", "6–10", "10–15", "15 km e oltre"];
  $("heat-legend").innerHTML = HEAT.map((c, i) => `<span><i style="background:${c}"></i>${labels[i]}</span>`).join("");
}

/* ---- records ---- */

function renderRecords(list) {
  const pick = (acts, f, better) => acts.reduce((m, a) => (m == null || better(f(a), f(m)) ? a : m), null);
  const runs = list.filter((a) => kindOf(a) === "run");
  const walks = list.filter((a) => kindOf(a) === "walk");
  const recs = [];
  const add = (label, a, value) => { if (a) recs.push(`<li><span>${label}</span><a href="#a=${a.id}">${value}</a><small>${sport(a).icon} ${fmtDay(a, true)}</small></li>`); };
  const longRun = pick(runs, (a) => a.distance_km, (x, y) => x > y);
  add("Corsa più lunga", longRun, longRun && `${nf(longRun.distance_km, 2)} km`);
  const fast = pick(runs.filter((a) => a.distance_km >= 5), (a) => a.duration_s / a.distance_km, (x, y) => x < y);
  add("Corsa più veloce (da 5 km in su)", fast, fast && pace(fast.duration_s, fast.distance_km));
  const longWalk = pick(walks, (a) => a.distance_km, (x, y) => x > y);
  add("Camminata più lunga", longWalk, longWalk && `${nf(longWalk.distance_km, 2)} km`);
  const climb = pick(list.filter((a) => a.ascent_m), (a) => a.ascent_m, (x, y) => x > y);
  add("Più dislivello", climb, climb && `${climb.ascent_m} m`);
  const longest = pick(list, (a) => a.duration_s, (x, y) => x > y);
  add("Più tempo in movimento", longest, longest && fmtDuration(longest.duration_s));
  // best month by km
  const months = groups(list);
  let best = null;
  for (const [k, acts] of months) { const km = sum(acts, (a) => a.distance_km); if (!best || km > best[1]) best = [k, km, acts]; }
  if (best) {
    const [y, m] = best[0].split("-").map(Number);
    recs.push(`<li><span>Mese con più km</span><b>${nf(best[1], 0)} km</b><small>${MONTHS[m - 1]} ${y}, ${best[2].length} attività</small></li>`);
  }
  $("records").innerHTML = recs.join("") || `<li class="empty">Nessun record con questi filtri.</li>`;
}

/* ---- tooltip for every element with data-tip ---- */

function makeChartButton(el) {
  el.setAttribute("tabindex", "0");
  el.setAttribute("role", "button");
  el.setAttribute("aria-label", el.dataset.tip);
  el.onkeydown = (e) => {
    if (e.key === "Enter" || e.key === " ") { e.preventDefault(); el.onclick(); $("tip").hidden = true; }
  };
}

function showTip(target, x, y) {
  const tip = $("tip");
  if (!target) { tip.hidden = true; return; }
  tip.textContent = target.dataset.tip;
  tip.hidden = false;
  tip.style.left = `${Math.max(8, Math.min(x, innerWidth - tip.offsetWidth - 8))}px`;
  tip.style.top = `${Math.max(8, Math.min(y, innerHeight - tip.offsetHeight - 8))}px`;
}

document.addEventListener("mousemove", (e) => {
  showTip(e.target.closest?.("[data-tip]"), e.clientX + 14, e.clientY + 16);
});
document.addEventListener("focusin", (e) => {
  const target = e.target.closest?.("[data-tip]");
  const rect = target?.getBoundingClientRect();
  showTip(target, rect?.left, rect?.bottom + 8);
});
document.addEventListener("focusout", () => { $("tip").hidden = true; });
document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("tip").hidden = true; });
window.addEventListener("scroll", () => {
  const target = document.activeElement.closest?.("[data-tip]");
  const rect = target?.getBoundingClientRect();
  showTip(rect && rect.bottom >= 0 && rect.top < innerHeight ? target : null, rect?.left, rect?.bottom + 8);
}, true);
