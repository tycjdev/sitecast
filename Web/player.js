import { Config, PixelStreaming } from '@epicgames-ps/lib-pixelstreamingfrontend-ue5.8';
import { initShell, toast } from './shell.js';

// ---------------------------------------------------------------- helpers
const $ = (s) => document.querySelector(s);
const DAY = 864e5;
const dayOf = (iso) => Math.round(Date.parse(iso.slice(0, 10) + 'T00:00:00Z') / DAY);
const isoOf = (d) => new Date(d * DAY).toISOString().slice(0, 10);
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const fmt = (d) => { const t = new Date(d * DAY); return `${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]} ${t.getUTCFullYear()}`; };
const fmtShort = (d) => { const t = new Date(d * DAY); return `${t.getUTCDate()} ${MONTHS[t.getUTCMonth()]} ${String(t.getUTCFullYear()).slice(2)}`; };
const num = (n) => Math.round(n).toLocaleString('en-US');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const el = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstChild; };

const C = {
  complete: '#2dd4bf', active: '#f59e0b', planned: '#71717a', crit: '#ef4444', accent: '#f4f4f5',
  baseline: 'rgba(161,161,170,0.35)', grid: 'rgba(255,255,255,0.05)', text: '#ececef', muted: '#9b9ca3', faint: '#64656c',
};
const DISC_COL = ['#8b80d9', '#9e9e99', '#f2c740', '#339ee6', '#ed7a33', '#4dbf8c'];
const AREA_COL = ['#38bdf8', '#a78bfa', '#f472b6', '#f59e0b', '#22c55e', '#2dd4bf', '#fb7185', '#94a3b8', '#facc15', '#60a5fa', '#c084fc'];

// ---------------------------------------------------------------- state
const S = {
  day: 0, dataDay: 0, start: 0, end: 0,
  mode: 'status', ghost: true, site: true, playing: false, speed: 7,
  hiddenAreas: new Set(), hiddenDiscs: new Set(),
  sel: null,            // {kind:'element'|'activity', i}
  zoom: 'quarter', scrollY: 0, viewStart: 0, collapsed: new Set(),
};
let D = {};             // loaded data
let stream = null, streamUp = false;
let current = null;     // open project id
let onLoaded = null;

// ---------------------------------------------------------------- stream bridge
function send(msg) { if (stream && streamUp) stream.emitUIInteraction(msg); }
let dateTimer = 0;
function sendDate() {
  clearTimeout(dateTimer);
  dateTimer = setTimeout(() => send({ t: 'date', d: isoOf(S.day) }), 30);
}
function startStream() {
  const config = new Config({ initialSettings: {
    AutoPlayVideo: true, AutoConnect: true, StartVideoMuted: true, WaitForStreamer: true,
    HoveringMouse: true, MatchViewportRes: true, SuppressBrowserKeys: false, KeyboardInput: false,
  } });
  try {
    stream = new PixelStreaming(config, { videoElementParent: $('#view') });
  } catch (e) { offline(); return; }
  stream.addEventListener('videoInitialized', () => {
    streamUp = true; $('#nostream').hidden = true;
    if (current) send({ t: 'load', id: current });
  });
  stream.addEventListener('webRtcDisconnected', () => { streamUp = false; offline(); });
  stream.addResponseEventListener('sitecast', onUnreal);
  setTimeout(() => { if (!streamUp) offline(); }, 12000);
}
function offline() { $('#nostream').hidden = false; $('#fps').textContent = 'offline'; }
function pushAll() {
  send({ t: 'mode', m: S.mode });
  send({ t: 'ghost', on: S.ghost });
  send({ t: 'site', on: S.site });
  send({ t: 'date', d: isoOf(S.day) });
  sendFilter();
}
function sendFilter() {
  send({ t: 'filter', areas: [...S.hiddenAreas].map((c) => D.areaIdx[c]), discs: [...S.hiddenDiscs].map((c) => D.discIdx[c]) });
}
function onUnreal(raw) {
  let m; try { m = JSON.parse(raw); } catch { return; }
  if (m.t === 'pick') { m.i >= 0 ? select({ kind: 'element', i: m.i }, false) : select(null, false); }
  else if (m.t === 'stats') { $('#fps').textContent = `${m.fps} fps`; }
  else if (m.t === 'ready') { if (current) send({ t: 'load', id: current }); }
  else if (m.t === 'loaded') {
    if (m.id !== current) return;
    $('#loading3d').hidden = true;
    if (!m.ok) { toast('The 3D view could not load this project. Try Rebuild in Project setup.', 'error'); return; }
    pushAll();
    if (S.sel) select(S.sel, true, false);
    if (onLoaded) onLoaded(m);
  }
}

// ---------------------------------------------------------------- data
async function load(id) {
  const get = (n) => fetch(`/api/projects/${id}/data/${n}`).then((r) => { if (!r.ok) throw Error(`${n} not built`); return r.json(); });
  const [summary, schedule, elements, health, changes] = await Promise.all(['summary', 'schedule', 'elements', 'health', 'changes'].map(get));
  D = { summary, schedule, elements, health, changes };
  D.actIdx = Object.fromEntries(schedule.map((a, i) => [a.code, i]));
  D.areaIdx = Object.fromEntries(summary.areas.map((a, i) => [a.code, i]));
  D.discIdx = Object.fromEntries(summary.discs.map((d, i) => [d.name, i]));
  D.elIdx = Object.fromEntries(elements.map((e) => [e.id, e.i]));
  for (const a of schedule) {
    a.BS = dayOf(a.bs); a.BF = dayOf(a.bf); a.CS = dayOf(a.cs); a.CF = dayOf(a.cf);
    a.els = [];
  }
  for (const e of elements) if (e.act in D.actIdx) schedule[D.actIdx[e.act]].els.push(e.i);
  S.sel = null; S.hiddenAreas.clear(); S.hiddenDiscs.clear(); S.collapsed.clear(); S.scrollY = 0;
  if (S.playing) togglePlay(false);
  if (!summary.revision && S.mode === 'revision') S.mode = 'status';
  S.dataDay = S.day = dayOf(summary.dataDate);
  S.start = Math.min(...schedule.map((a) => Math.min(a.BS, a.CS))) - 14;
  S.end = Math.max(...schedule.map((a) => Math.max(a.BF, a.CF))) + 30;
  S.viewStart = S.dataDay - 120;
  // WBS groups in schedule order
  D.groups = [];
  const seen = {};
  for (const a of schedule) {
    if (!(a.wbs_code in seen)) { seen[a.wbs_code] = D.groups.length; D.groups.push({ code: a.wbs_code, name: a.wbs, acts: [] }); }
    D.groups[seen[a.wbs_code]].acts.push(a);
  }
  for (const g of D.groups) {
    g.CS = Math.min(...g.acts.map((a) => a.CS)); g.CF = Math.max(...g.acts.map((a) => a.CF));
    g.BS = Math.min(...g.acts.map((a) => a.BS)); g.BF = Math.max(...g.acts.map((a) => a.BF));
  }
}

// status of an activity at the viewed date (the past is "as planned in the current schedule")
function statusAt(a, d = S.day) { return d < a.CS ? 'planned' : d > a.CF ? 'complete' : 'active'; }
function pctAt(a, d = S.day) { if (d <= a.CS) return 0; if (d >= a.CF) return 1; return (d - a.CS) / Math.max(1, a.CF - a.CS); }

// ---------------------------------------------------------------- top bar and KPIs
function renderTop() {
  const s = D.summary;
  $('#proj').textContent = `${s.name} · ${s.project}`;
  const fails = D.health.filter((h) => !h.ok).length;
  $('#healthScore').textContent = `${D.health.length - fails}/${D.health.length} checks pass`;
  $('#healthBtn .dot').style.background = fails > 3 ? C.crit : fails ? C.active : '#22c55e';
  $('#kFinish').textContent = fmt(dayOf(s.currentFinish));
  $('#kSlip').innerHTML = s.slipDays > 0 ? `<span style="color:#fca5a5">+${s.slipDays} days</span>` : 'on time';
}
function installedAt(d) {
  let t = 0;
  for (const e of D.elements) {
    const a = D.schedule[D.actIdx[e.act]];
    if (a && e.rev !== 'added') t += e.t * pctAt(a, d);
  }
  return t;
}
function renderDate() {
  const t = new Date(S.day * DAY);
  $('#dateBig').textContent = fmt(S.day);
  const rel = S.day - S.dataDay;
  $('#dateSub').textContent = `${WEEKDAYS[t.getUTCDay()]} · ${rel === 0 ? 'data date' : rel > 0 ? `${rel} days after data date (forecast)` : `${-rel} days before data date`}`;
  const total = D.elements.reduce((s, e) => s + (e.rev === 'added' ? 0 : e.t), 0);
  if (total > 0) {
    const inst = installedAt(S.day);
    $('#kInstalled').textContent = `${Math.round((inst / total) * 100)}% · ${num(inst)} t`;
  } else {  // models without weights: count elements instead
    let n = 0, all = 0;
    for (const e of D.elements) { if (e.rev === 'added') continue; all++; const a = D.schedule[D.actIdx[e.act]]; n += a ? pctAt(a, S.day) : 1; }
    $('#kInstalled').textContent = `${Math.round((n / Math.max(1, all)) * 100)}% · ${num(n)} el.`;
  }
}

// ---------------------------------------------------------------- left panel
function renderLeft() {
  const areas = $('#areas'), discs = $('#discs');
  areas.innerHTML = ''; discs.innerHTML = '';
  D.summary.areas.forEach((a, i) => {
    const r = el(`<div class="row" title="Click to fly there"><i class="sw" style="background:${AREA_COL[i % AREA_COL.length]}"></i><span class="n">${esc(a.name)}</span><span class="c">${a.code}</span><button class="eye" title="Show or hide">${eye(true)}</button></div>`);
    r.onclick = (ev) => {
      if (ev.target.closest('.eye')) { toggle(S.hiddenAreas, a.code, r); return; }
      send({ t: 'view', v: 'area', a: i });
      showArea(a.code);
    };
    areas.append(r);
  });
  D.summary.discs.forEach((d, i) => {
    const r = el(`<div class="row"><i class="sw" style="background:${DISC_COL[i % DISC_COL.length]}"></i><span class="n">${esc(d.name)}</span><span class="c">${num(d.elements)}</span><button class="eye" title="Show or hide">${eye(true)}</button></div>`);
    r.onclick = () => toggle(S.hiddenDiscs, d.name, r);
    discs.append(r);
  });
  document.querySelectorAll('#left .tabs button').forEach((b) => b.onclick = () => {
    document.querySelectorAll('#left .tabs button').forEach((x) => x.classList.toggle('on', x === b));
    areas.hidden = b.dataset.tab !== 'areas'; discs.hidden = b.dataset.tab !== 'discs';
  });
  $('#ghost').onchange = (e) => { S.ghost = e.target.checked; send({ t: 'ghost', on: S.ghost }); };
  $('#site').onchange = (e) => { S.site = e.target.checked; send({ t: 'site', on: S.site }); };
}
function eye(on) {
  return on ? '<svg viewBox="0 0 24 24"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>'
    : '<svg viewBox="0 0 24 24"><path d="M3 3l18 18M10.6 5.1A10 10 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-3 3.9M6.6 6.6C3.9 8.3 2 12 2 12s3.5 7 10 7a9.8 9.8 0 0 0 5.4-1.6"/></svg>';
}
function toggle(set, key, row) {
  set.has(key) ? set.delete(key) : set.add(key);
  row.classList.toggle('off', set.has(key));
  row.querySelector('.eye').innerHTML = eye(!set.has(key));
  sendFilter();
}
function renderLegend() {
  const L = {
    status: [['#c9ccd1', 'Built by this date'], [C.active, 'In progress'], ['rgba(205,207,212,0.35)', 'Future work (ghost)']],
    critical: [[C.crit, 'Critical path (zero float)'], ['#b9bec6', 'Has float']],
    variance: [[C.crit, 'Finishing > 5 days late vs baseline'], ['#22c55e', 'Finishing > 5 days early'], ['#c4c9d0', 'Within 5 days']],
    discipline: D.summary.discs.map((d, i) => [DISC_COL[i % DISC_COL.length], d.name]),
    revision: [['#22c55e', 'Added in rev B'], [C.crit, 'Removed in rev B'], [C.active, 'Changed in rev B'], ['rgba(215,225,235,0.35)', 'Unchanged']],
  }[S.mode];
  $('#legend').innerHTML = `<h4>Legend</h4>${L.map(([c, t]) => `<div class="lg"><i style="background:${c}"></i>${esc(t)}</div>`).join('')}`;
}

// ---------------------------------------------------------------- inspector
function badge(st) { return `<span class="badge b-${st}">${st[0].toUpperCase() + st.slice(1)}</span>`; }
function renderInspector() {
  const box = $('#inspector');
  if (!S.sel) { box.innerHTML = overview(); bindLinks(box); return; }
  if (S.sel.kind === 'element') {
    const e = D.elements[S.sel.i];
    const a = D.schedule[D.actIdx[e.act]];
    box.innerHTML = `
      <div><div class="eyebrow">${esc(e.cls.replace('Ifc', ''))} · ${esc(areaName(e.area))}</div>
        <div class="title">${esc(e.name)}</div><div class="sub">${esc(e.id)}</div></div>
      ${e.rev ? `<div class="badges"><span class="badge ${e.rev === 'added' ? 'b-new' : e.rev === 'removed' ? 'b-bad' : 'b-chg'}">${e.rev === 'added' ? 'Added' : e.rev === 'removed' ? 'Removed' : 'Changed'} in rev B</span></div>` : ''}
      <dl class="kv card"><dt>Discipline</dt><dd>${esc(e.disc)}</dd><dt>Level</dt><dd>${esc(e.level)}</dd>
        <dt>Material</dt><dd>${esc(e.mat)}</dd>${e.t ? `<dt>Weight</dt><dd>${e.t.toLocaleString('en-US', { maximumFractionDigits: 1 })} t</dd>` : ''}
        <dt>Size</dt><dd>${dims(e.box)}</dd></dl>
      ${a ? actCard(a) : '<div class="empty">Not linked to an activity.</div>'}
      <button class="ghost-btn small" data-frame>Fly to element <kbd>F</kbd></button>`;
    box.querySelector('[data-frame]').onclick = () => send({ t: 'select', i: e.i, frame: true });
    bindLinks(box);
    return;
  }
  const a = D.schedule[S.sel.i];
  const st = statusAt(a);
  const late = a.CF - a.BF;
  box.innerHTML = `
    <div><div class="eyebrow">Activity · ${esc(a.wbs)}</div><div class="title">${esc(a.name)}</div><div class="sub">${esc(a.code)}</div></div>
    <div class="badges">${badge(st)}${a.crit ? '<span class="badge b-crit">Critical</span>' : ''}${late > 0 ? `<span class="badge b-bad">+${late} d vs baseline</span>` : ''}${a.cons ? `<span class="badge b-planned">Constraint ${esc(a.cons.type || '')}</span>` : ''}</div>
    ${barsCard(a)}
    <div class="grid2">
      <div class="tile"><small>Duration</small><b>${a.dur} d</b></div>
      <div class="tile"><small>Total float</small><b>${a.tf} d</b></div>
      <div class="tile"><small>Elements</small><b>${num(a.els.length)}</b></div>
      <div class="tile">${a.tonnes ? `<small>Weight</small><b>${num(a.tonnes)} t</b>` : `<small>Elements</small><b>${num(a.els.length)}</b>`}</div>
    </div>
    ${relList('Predecessors', a.pred)}${relList('Successors', a.succ)}
    ${a.els.length ? '<button class="ghost-btn small" data-frame>Fly to its elements</button>' : ''}`;
  const f = box.querySelector('[data-frame]');
  if (f) f.onclick = () => send({ t: 'activity', a: S.sel.i, frame: true });
  bindLinks(box);
}
function overview() {
  const s = D.summary;
  const counts = { complete: 0, active: 0, planned: 0 };
  for (const a of D.schedule) counts[statusAt(a)]++;
  const total = D.schedule.length;
  const next = D.schedule.filter((a) => a.crit && a.CF >= S.day && !a.mile).sort((x, y) => x.CS - y.CS).slice(0, 5);
  const late = D.schedule.filter((a) => a.CF - a.BF > 0 && !a.mile).sort((x, y) => (y.CF - y.BF) - (x.CF - x.BF)).slice(0, 4);
  return `
    <div><div class="eyebrow">Project at ${fmt(S.day)}</div><div class="title">${esc(s.name)}</div><div class="sub">${s.project} · ${num(s.elements)} elements · ${s.activities} activities</div></div>
    <div class="card"><div class="big-num">${Math.round((counts.complete / total) * 100)}%<small>activities complete</small></div>
      <div class="meter"><i style="width:${(counts.complete / total) * 100}%"></i></div>
      <div class="badges">${badge('complete')} ${counts.complete} ${badge('active')} ${counts.active} ${badge('planned')} ${counts.planned}</div></div>
    <div class="grid2">
      <div class="tile"><small>Baseline finish</small><b>${fmtShort(dayOf(s.baselineFinish))}</b></div>
      <div class="tile"><small>Forecast finish</small><b style="color:#fca5a5">${fmtShort(dayOf(s.currentFinish))}</b></div>
      <div class="tile"><small>CPM check vs P6</small><b>${s.floatAgreement[0]}/${s.floatAgreement[1]}</b></div>
      <div class="tile">${s.tonnes ? `<small>Steel and concrete</small><b>${num(s.tonnes)} t</b>` : `<small>Model elements</small><b>${num(s.elements)}</b>`}</div>
    </div>
    <div class="sec"><h4>Next on the critical path</h4><div class="links">${next.map((a) => link(a)).join('') || '<div class="empty">None after this date.</div>'}</div></div>
    <div class="sec"><h4>Biggest slips vs baseline</h4><div class="links">${late.map((a) => link(a, `+${a.CF - a.BF} d`)).join('')}</div></div>`;
}
function link(a, right) { return `<div class="lnk" data-act="${D.actIdx[a.code]}"><span>${esc(a.name)}</span><code>${right || fmtShort(a.CS)}</code></div>`; }
function relList(title, list) {
  if (!list.length) return `<div class="sec"><h4>${title}</h4><div class="empty">None (open end)</div></div>`;
  return `<div class="sec"><h4>${title}</h4><div class="links">${list.map((r) => {
    const a = D.schedule[D.actIdx[r.code]];
    return `<div class="lnk" data-act="${D.actIdx[r.code]}"><span>${esc(a ? a.name : r.code)}</span><code>${r.type}${r.lag ? (r.lag > 0 ? ' +' : ' ') + r.lag + 'd' : ''}</code></div>`;
  }).join('')}</div></div>`;
}
function actCard(a) {
  return `<div class="card click" data-act="${D.actIdx[a.code]}"><div style="display:flex;justify-content:space-between;gap:8px"><div><div class="eyebrow">Built by activity</div><b>${esc(a.name)}</b></div>${badge(statusAt(a))}</div>${barsInner(a)}</div>`;
}
function barsCard(a) { return `<div class="card">${barsInner(a)}</div>`; }
function barsInner(a) {
  const lo = Math.min(a.BS, a.CS), hi = Math.max(a.BF, a.CF, lo + 1);
  const pos = (d) => ((d - lo) / (hi - lo)) * 100;
  const col = a.crit ? C.crit : C.accent;
  return `<div class="bars">
    <div class="lbl"><span>Baseline</span><span>${fmtShort(a.BS)} → ${fmtShort(a.BF)}</span></div>
    <div class="track"><i style="left:${pos(a.BS)}%;width:${Math.max(2, pos(a.BF) - pos(a.BS))}%;background:${C.baseline}"></i></div>
    <div class="lbl"><span>Current</span><span>${fmtShort(a.CS)} → ${fmtShort(a.CF)}</span></div>
    <div class="track"><i style="left:${pos(a.CS)}%;width:${Math.max(2, pos(a.CF) - pos(a.CS))}%;background:${col}"></i></div></div>`;
}
function dims(b) { const f = (v) => (v / 100).toFixed(1); return `${f(b[3] - b[0])} × ${f(b[4] - b[1])} × ${f(b[5] - b[2])} m`; }
function areaName(code) { const a = D.summary.areas.find((x) => x.code === code); return a ? a.name : code; }
function bindLinks(box) {
  box.querySelectorAll('[data-act]').forEach((n) => n.onclick = () => select({ kind: 'activity', i: +n.dataset.act }, true));
}

// ---------------------------------------------------------------- selection
function select(sel, tellUnreal = true, frame = true) {
  S.sel = sel;
  if (tellUnreal) {
    if (!sel) send({ t: 'clear' });
    else if (sel.kind === 'element') send({ t: 'select', i: sel.i, frame });
    else send({ t: 'activity', a: sel.i, frame });
  }
  if (sel && sel.kind === 'activity') scrollToAct(sel.i);
  renderInspector(); drawGantt();
}
function showArea(code) {
  const g = D.groups.find((x) => x.code === code);
  if (g) { S.collapsed.delete(code); scrollToAct(D.actIdx[g.acts[0].code], true); }
}

// ---------------------------------------------------------------- Gantt (canvas)
const G = { canvas: null, ctx: null, w: 0, h: 0, rows: [], nameW: 250, rowH: 24, headH: 34, ppd: 2, hover: null, drag: null };
function zoomPpd() {
  const span = G.w - G.nameW;
  return S.zoom === 'month' ? 7 : S.zoom === 'quarter' ? 2.2 : span / (S.end - S.start);
}
function buildRows() {
  G.rows = [];
  for (const g of D.groups) {
    G.rows.push({ kind: 'group', g });
    if (!S.collapsed.has(g.code)) for (const a of g.acts) G.rows.push({ kind: 'act', a, i: D.actIdx[a.code] });
  }
}
function scrollToAct(i, top = false) {
  buildRows();
  const r = G.rows.findIndex((x) => x.kind === 'act' && x.i === i);
  if (r < 0) return;
  const view = G.h - G.headH;
  const y = r * G.rowH;
  if (top || y < S.scrollY || y > S.scrollY + view - G.rowH) S.scrollY = Math.max(0, y - (top ? 0 : view / 3));
  const a = D.schedule[i];
  const left = S.viewStart, right = S.viewStart + (G.w - G.nameW) / G.ppd;
  if (a.CS < left || a.CS > right - 20) S.viewStart = a.CS - 40;
  clampView();
}
function clampView() {
  const maxY = Math.max(0, G.rows.length * G.rowH - (G.h - G.headH) + 6);
  S.scrollY = Math.min(Math.max(0, S.scrollY), maxY);
  const span = (G.w - G.nameW) / G.ppd;
  S.viewStart = Math.min(Math.max(S.start, S.viewStart), Math.max(S.start, S.end - span));
}
function xOf(d) { return G.nameW + (d - S.viewStart) * G.ppd; }
function dOf(x) { return S.viewStart + (x - G.nameW) / G.ppd; }
function resizeGantt() {
  const r = $('#gantt').getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  G.w = r.width; G.h = r.height;
  G.canvas.width = r.width * dpr; G.canvas.height = r.height * dpr;
  G.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  G.ppd = zoomPpd();
  buildRows(); clampView(); drawGantt();
}
function rr(ctx, x, y, w, h, r) {
  r = Math.min(r, h / 2, w / 2);
  ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
}
function barColour(a) {
  if (S.mode === 'critical') return a.crit ? C.crit : '#6b7a90';
  if (S.mode === 'variance') { const v = a.CF - a.BF; return v > 5 ? C.crit : v < -5 ? '#22c55e' : '#6b7a90'; }
  if (S.mode === 'discipline' || S.mode === 'revision') return a.crit ? C.crit : C.accent;
  const st = statusAt(a);
  return st === 'complete' ? C.complete : st === 'active' ? C.active : a.crit ? '#f87171' : '#7c8ba1';
}
function drawGantt() {
  if (!G.ctx) return;
  const ctx = G.ctx, W = G.w, H = G.h;
  G.ppd = zoomPpd();
  ctx.clearRect(0, 0, W, H);
  ctx.font = '12px "Segoe UI Variable Text", "Segoe UI", system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  const top = G.headH;
  const d0 = Math.floor(dOf(G.nameW)), d1 = Math.ceil(dOf(W));
  // months grid and ruler
  ctx.save();
  ctx.beginPath(); ctx.rect(G.nameW, 0, W - G.nameW, H); ctx.clip();
  const t0 = new Date(d0 * DAY);
  let m = new Date(Date.UTC(t0.getUTCFullYear(), t0.getUTCMonth(), 1));
  const step = G.ppd < 1.2 ? 3 : 1;
  while (m.getTime() / DAY < d1) {
    const d = m.getTime() / DAY, x = xOf(d);
    const isYear = m.getUTCMonth() === 0;
    if (m.getUTCMonth() % step === 0) {
      ctx.fillStyle = isYear ? 'rgba(255,255,255,0.10)' : C.grid;
      ctx.fillRect(Math.round(x), top, 1, H - top);
      ctx.fillStyle = isYear ? C.text : C.muted;
      ctx.fillText(isYear || G.ppd > 3 ? `${MONTHS[m.getUTCMonth()]} ${m.getUTCFullYear()}` : MONTHS[m.getUTCMonth()], x + 6, 16);
    }
    m = new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth() + 1, 1));
  }
  ctx.restore();
  ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fillRect(0, top - 1, W, 1);

  // rows
  ctx.save();
  ctx.beginPath(); ctx.rect(0, top, W, H - top); ctx.clip();
  const first = Math.floor(S.scrollY / G.rowH), last = Math.min(G.rows.length, first + Math.ceil((H - top) / G.rowH) + 1);
  for (let r = first; r < last; r++) {
    const row = G.rows[r], y = top + r * G.rowH - S.scrollY, cy = y + G.rowH / 2;
    const selected = row.kind === 'act' && S.sel && S.sel.kind === 'activity' && S.sel.i === row.i;
    const linked = row.kind === 'act' && S.sel && S.sel.kind === 'element' && D.elements[S.sel.i].act === row.a.code;
    if (selected || linked) { ctx.fillStyle = 'rgba(255,255,255,0.091)'; ctx.fillRect(0, y, W, G.rowH); }
    else if (G.hover && G.hover.r === r) { ctx.fillStyle = 'rgba(255,255,255,0.035)'; ctx.fillRect(0, y, W, G.rowH); }
    if (row.kind === 'group') {
      const g = row.g;
      ctx.fillStyle = 'rgba(255,255,255,0.025)'; ctx.fillRect(0, y, W, G.rowH);
      ctx.fillStyle = C.muted; ctx.font = '600 11px "Segoe UI Variable Text", "Segoe UI", system-ui';
      ctx.fillText(`${S.collapsed.has(g.code) ? '▸' : '▾'}  ${g.name.toUpperCase()}`, 12, cy);
      ctx.font = '12px "Segoe UI Variable Text", "Segoe UI", system-ui';
      const x1 = Math.max(G.nameW, xOf(g.CS)), x2 = xOf(g.CF + 1);
      if (x2 > G.nameW) {
        ctx.fillStyle = 'rgba(161,161,170,0.55)';
        ctx.fillRect(x1, cy - 2, Math.max(2, x2 - x1), 4);
      }
      continue;
    }
    const a = row.a;
    // name column
    ctx.fillStyle = selected ? C.text : '#d4d4d8';
    let name = a.name;
    while (ctx.measureText(name).width > G.nameW - 40 && name.length > 4) name = name.slice(0, -2);
    if (name !== a.name) name = name.trimEnd() + '…';
    ctx.fillText(name, 26, cy);
    if (a.crit) { ctx.fillStyle = C.crit; ctx.beginPath(); ctx.arc(15, cy, 3, 0, 7); ctx.fill(); }
    // bars, clipped to the chart area
    ctx.save(); ctx.beginPath(); ctx.rect(G.nameW, top, W - G.nameW, H - top); ctx.clip();
    if (a.mile) {
      const x = xOf(a.CS);
      ctx.fillStyle = a.crit ? C.crit : '#e4e4e7';
      ctx.beginPath(); ctx.moveTo(x, cy - 6); ctx.lineTo(x + 6, cy); ctx.lineTo(x, cy + 6); ctx.lineTo(x - 6, cy); ctx.closePath(); ctx.fill();
      if (a.BS !== a.CS) { const xb = xOf(a.BS); ctx.strokeStyle = 'rgba(161,161,170,0.7)'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.moveTo(xb, cy - 5); ctx.lineTo(xb + 5, cy); ctx.lineTo(xb, cy + 5); ctx.lineTo(xb - 5, cy); ctx.closePath(); ctx.stroke(); }
      ctx.fillStyle = C.muted; ctx.fillText(fmtShort(a.CS), x + 11, cy);
    } else {
      // baseline: thin bar below
      const bx = xOf(a.BS), bw = Math.max(2, (a.BF - a.BS + 1) * G.ppd);
      ctx.fillStyle = C.baseline; rr(ctx, bx, cy + 5, bw, 3, 1.5); ctx.fill();
      // current bar
      const x = xOf(a.CS), w = Math.max(3, (a.CF - a.CS + 1) * G.ppd);
      const col = barColour(a);
      ctx.globalAlpha = 0.28; ctx.fillStyle = col; rr(ctx, x, cy - 7, w, 11, 3); ctx.fill();
      ctx.globalAlpha = 1;
      const p = pctAt(a);
      if (p > 0) { rr(ctx, x, cy - 7, Math.max(3, w * p), 11, 3); ctx.fill(); }
      if (selected) { ctx.strokeStyle = C.text; ctx.lineWidth = 1.5; rr(ctx, x - 1, cy - 8, w + 2, 13, 4); ctx.stroke(); }
      if (w > 0 && G.ppd >= 2) { ctx.fillStyle = C.faint; ctx.font = '11px "Segoe UI Variable Text", "Segoe UI", system-ui'; ctx.fillText(`${a.dur}d${a.tf > 0 && S.mode === 'critical' ? ` · TF ${a.tf}` : ''}`, x + w + 6, cy - 1); ctx.font = '12px "Segoe UI Variable Text", "Segoe UI", system-ui'; }
    }
    ctx.restore();
  }
  ctx.restore();
  // name column divider
  ctx.fillStyle = 'rgba(255,255,255,0.06)'; ctx.fillRect(G.nameW - 1, 0, 1, H);
  ctx.fillStyle = C.faint; ctx.font = '600 11px "Segoe UI Variable Text", "Segoe UI", system-ui';
  ctx.fillText('ACTIVITY', 14, 16);
  ctx.font = '12px "Segoe UI Variable Text", "Segoe UI", system-ui';

  // data date and playhead
  ctx.save(); ctx.beginPath(); ctx.rect(G.nameW, 0, W - G.nameW, H); ctx.clip();
  const xd = xOf(S.dataDay);
  ctx.strokeStyle = 'rgba(245,158,11,0.75)'; ctx.setLineDash([4, 4]); ctx.lineWidth = 1;
  ctx.beginPath(); ctx.moveTo(xd + 0.5, top); ctx.lineTo(xd + 0.5, H); ctx.stroke(); ctx.setLineDash([]);
  const xp = xOf(S.day);
  ctx.fillStyle = C.accent; ctx.fillRect(Math.round(xp) - 1, top - 6, 2, H);
  const label = fmtShort(S.day);
  const lw = ctx.measureText(label).width + 14;
  ctx.fillStyle = C.accent; rr(ctx, xp - lw / 2, 3, lw, 22, 6); ctx.fill();
  ctx.fillStyle = '#111113'; ctx.font = '600 11.5px "Segoe UI Variable Text", "Segoe UI", system-ui'; ctx.fillText(label, xp - lw / 2 + 7, 14.5);
  ctx.restore();
}
function hitGantt(x, y) {
  if (y < G.headH) return { ruler: true };
  const r = Math.floor((y - G.headH + S.scrollY) / G.rowH);
  if (r < 0 || r >= G.rows.length) return null;
  const row = G.rows[r];
  let onBar = false;
  if (row.kind === 'act') {
    const a = row.a, x1 = xOf(a.CS) - 6, x2 = xOf(a.CF + 1) + 6;
    onBar = x >= x1 && x <= x2;
  }
  return { r, row, onBar, inNames: x < G.nameW };
}
function showTip(h, x, y) {
  const tip = $('#tip');
  if (!h || !h.row || h.row.kind !== 'act' || (!h.onBar && !h.inNames)) { tip.hidden = true; return; }
  const a = h.row.a;
  tip.innerHTML = `<b>${esc(a.name)}</b><dl class="kv"><dt>Code</dt><dd>${a.code}</dd><dt>Current</dt><dd>${fmtShort(a.CS)} → ${fmtShort(a.CF)}</dd><dt>Baseline</dt><dd>${fmtShort(a.BS)} → ${fmtShort(a.BF)}</dd><dt>Float</dt><dd>${a.tf} d${a.crit ? ' · critical' : ''}</dd><dt>Elements</dt><dd>${num(a.els.length)}</dd></dl>`;
  tip.hidden = false;
  const tw = tip.offsetWidth, th = tip.offsetHeight;
  tip.style.left = `${Math.min(x + 14, G.w - tw - 8)}px`;
  tip.style.top = `${Math.max(4, Math.min(y + 14, G.h - th - 4))}px`;
}
function initGantt() {
  G.canvas = $('#gc'); G.ctx = G.canvas.getContext('2d');
  new ResizeObserver(resizeGantt).observe($('#gantt'));
  const pos = (e) => { const r = G.canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  G.canvas.addEventListener('pointerdown', (e) => {
    const [x, y] = pos(e);
    const h = hitGantt(x, y);
    G.canvas.setPointerCapture(e.pointerId);
    if (h && h.ruler && x > G.nameW) { G.drag = { kind: 'scrub' }; setDay(Math.round(dOf(x))); return; }
    G.drag = { kind: 'pan', x, y, vs: S.viewStart, sy: S.scrollY, moved: false, h };
  });
  G.canvas.addEventListener('pointermove', (e) => {
    const [x, y] = pos(e);
    if (G.drag && G.drag.kind === 'scrub') { setDay(Math.round(dOf(x))); return; }
    if (G.drag && G.drag.kind === 'pan') {
      const dx = x - G.drag.x, dy = y - G.drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) G.drag.moved = true;
      if (G.drag.moved) { S.viewStart = G.drag.vs - dx / G.ppd; S.scrollY = G.drag.sy - dy; clampView(); $('#tip').hidden = true; drawGantt(); }
      return;
    }
    const h = hitGantt(x, y);
    const r = h && h.r !== undefined ? h.r : null;
    G.canvas.style.cursor = h && h.ruler && x > G.nameW ? 'ew-resize' : h && (h.onBar || h.inNames || (h.row && h.row.kind === 'group')) ? 'pointer' : 'grab';
    if (!G.hover || G.hover.r !== r) { G.hover = { r }; drawGantt(); }
    showTip(h, x, y);
  });
  G.canvas.addEventListener('pointerleave', () => { G.hover = null; $('#tip').hidden = true; drawGantt(); });
  G.canvas.addEventListener('pointerup', (e) => {
    const d = G.drag; G.drag = null;
    if (!d || d.kind !== 'pan' || d.moved || !d.h || !d.h.row) return;
    const row = d.h.row;
    if (row.kind === 'group') { S.collapsed.has(row.g.code) ? S.collapsed.delete(row.g.code) : S.collapsed.add(row.g.code); buildRows(); clampView(); drawGantt(); return; }
    select({ kind: 'activity', i: row.i }, true);
  });
  G.canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (e.ctrlKey) {
      const [x] = pos(e);
      const anchor = dOf(x);
      const order = ['all', 'quarter', 'month'];
      const i = order.indexOf(S.zoom) + (e.deltaY < 0 ? 1 : -1);
      if (i >= 0 && i < order.length) setZoom(order[i], anchor, x);
      return;
    }
    if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) S.viewStart += (e.deltaX || e.deltaY) / G.ppd;
    else S.scrollY += e.deltaY;
    clampView(); drawGantt();
  }, { passive: false });
}
function setZoom(z, anchor, ax) {
  S.zoom = z;
  document.querySelectorAll('#zoom button').forEach((b) => b.classList.toggle('on', b.dataset.z === z));
  G.ppd = zoomPpd();
  if (anchor !== undefined) S.viewStart = anchor - (ax - G.nameW) / G.ppd;
  else if (z !== 'all') S.viewStart = S.day - ((G.w - G.nameW) / G.ppd) * 0.3;
  clampView(); drawGantt();
}

// ---------------------------------------------------------------- time
function setDay(d, follow = false) {
  S.day = Math.max(S.start, Math.min(S.end, d));
  if (follow && S.zoom !== 'all') {
    const right = S.viewStart + (G.w - G.nameW) / G.ppd;
    if (S.day > right - 30 || S.day < S.viewStart) { S.viewStart = S.day - ((G.w - G.nameW) / G.ppd) * 0.25; clampView(); }
  }
  renderDate(); drawGantt(); sendDate();
  clearTimeout(setDay.t);
  setDay.t = setTimeout(renderInspector, 120);
}
let lastTick = 0;
function tick(t) {
  if (S.playing) {
    const dt = Math.min(0.1, (t - lastTick) / 1000);
    S.acc = (S.acc || 0) + dt * S.speed * 4;   // speed = days per quarter second
    if (S.acc >= 1) { const n = Math.floor(S.acc); S.acc -= n; setDay(S.day + n, true); }
    if (S.day >= S.end) togglePlay(false);
  }
  lastTick = t;
  requestAnimationFrame(tick);
}
function togglePlay(on = !S.playing) {
  S.playing = on;
  $('#play').innerHTML = on ? '<svg viewBox="0 0 24 24"><path d="M7 5h4v14H7zM13 5h4v14h-4z"/></svg>' : '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg>';
  if (on && S.day >= S.end - 1) setDay(S.start);
}

// ---------------------------------------------------------------- modes, health, revisions
function setMode(m) {
  S.mode = m;
  document.querySelectorAll('#modes button').forEach((b) => b.classList.toggle('on', b.dataset.mode === m));
  send({ t: 'mode', m });
  renderLegend(); drawGantt();
  if (m === 'revision') openRevisions(); else if ($('#sheet').dataset.kind === 'rev') closeSheet();
}
function closeSheet() { $('#sheet').hidden = true; $('#sheet').dataset.kind = ''; }
function openHealth() {
  const sh = $('#sheet');
  if (!sh.hidden && sh.dataset.kind === 'health') { closeSheet(); return; }
  sh.dataset.kind = 'health';
  sh.innerHTML = `<div class="sheet-head"><div><h3>Schedule health</h3><p>DCMA-style checks on the remaining work, computed from the P6 export.</p></div><button class="close" title="Close">✕</button></div>
    ${D.health.map((h, i) => `<div class="check" data-h="${i}"><b>${esc(h.name)}</b><small>${esc(h.measure)} · target ${esc(h.threshold)}</small>
      <div class="v"><div style="color:${h.ok ? '#86efac' : '#fca5a5'}">${esc(h.value)}</div><span>${h.ok ? 'pass' : `fail · ${h.acts.length} act.`}</span></div></div>`).join('')}`;
  sh.hidden = false;
  sh.querySelector('.close').onclick = closeSheet;
  sh.querySelectorAll('[data-h]').forEach((n) => n.onclick = () => {
    const h = D.health[+n.dataset.h];
    const ids = h.acts.flatMap((c) => (D.actIdx[c] !== undefined ? D.schedule[D.actIdx[c]].els : []));
    if (h.acts.length) {
      send({ t: 'elements', ids, frame: ids.length > 0 });
      select({ kind: 'activity', i: D.actIdx[h.acts[0]] }, false);
    }
  });
}
function openRevisions() {
  const sh = $('#sheet');
  sh.dataset.kind = 'rev';
  const groups = { added: [], removed: [], changed: [] };
  for (const c of D.changes) groups[c.change].push(c);
  const sec = (k, title, cls) => groups[k].length ? `<div class="sec"><h4>${title} · ${groups[k].length}</h4><div class="links">${groups[k].map((c) => `<div class="lnk" data-el="${D.elIdx[c.id] ?? -1}"><span>${esc(c.name)}</span><code>${esc(c.id)}</code></div>`).join('')}</div></div>` : '';
  sh.innerHTML = `<div class="sheet-head"><div><h3>Revision A → B</h3><p>Compared by element id and a geometry fingerprint. ${D.changes.length} differences.</p></div><button class="close" title="Close">✕</button></div>
    <div class="badges"><span class="badge b-new">${groups.added.length} added</span><span class="badge b-bad">${groups.removed.length} removed</span><span class="badge b-chg">${groups.changed.length} changed</span></div>
    ${sec('changed', 'Changed', 'b-chg')}${sec('added', 'Added', 'b-new')}${sec('removed', 'Removed', 'b-bad')}
    <button class="ghost-btn small" data-all>Show all changes</button>`;
  sh.hidden = false;
  sh.querySelector('.close').onclick = closeSheet;
  sh.querySelector('[data-all]').onclick = () => send({ t: 'frame', ids: D.changes.map((c) => D.elIdx[c.id]).filter((i) => i >= 0) });
  sh.querySelectorAll('[data-el]').forEach((n) => n.onclick = () => { const i = +n.dataset.el; if (i >= 0) select({ kind: 'element', i }, true); });
}

// ---------------------------------------------------------------- search
let results = [], resSel = 0;
function openSearch() { $('#search').hidden = false; $('#q').value = ''; runSearch(''); $('#q').focus(); }
function closeSearch() { $('#search').hidden = true; }
function runSearch(q) {
  q = q.trim().toLowerCase();
  const words = q.split(/\s+/).filter(Boolean);
  const match = (s) => words.every((w) => s.includes(w));
  results = [];
  if (!words.length) {
    results = D.schedule.filter((a) => a.crit && statusAt(a) !== 'complete').slice(0, 8).map((a) => ({ kind: 'activity', i: D.actIdx[a.code], a }));
  } else {
    for (const a of D.schedule) if (match(`${a.code} ${a.name} ${a.wbs}`.toLowerCase())) results.push({ kind: 'activity', i: D.actIdx[a.code], a });
    for (const e of D.elements) {
      if (results.length > 60) break;
      if (match(`${e.id} ${e.name} ${e.cls} ${e.mat} ${e.level} ${areaName(e.area)}`.toLowerCase())) results.push({ kind: 'element', i: e.i, e });
    }
  }
  resSel = 0;
  renderResults();
}
function renderResults() {
  $('#results').innerHTML = results.length ? results.slice(0, 60).map((r, k) => r.kind === 'activity'
    ? `<div class="res ${k === resSel ? 'sel' : ''}" data-k="${k}"><span class="k">Activity</span><span>${esc(r.a.name)}</span><span class="m">${r.a.code}</span></div>`
    : `<div class="res ${k === resSel ? 'sel' : ''}" data-k="${k}"><span class="k">${esc(r.e.cls.replace('Ifc', ''))}</span><span>${esc(r.e.name)} <span class="m">· ${esc(areaName(r.e.area))}</span></span><span class="m">${r.e.id}</span></div>`).join('')
    : '<div class="empty" style="padding:12px">No matches.</div>';
  $('#results').querySelectorAll('[data-k]').forEach((n) => n.onclick = () => pick(+n.dataset.k));
  const s = $('#results .sel'); if (s) s.scrollIntoView({ block: 'nearest' });
}
function pick(k) { const r = results[k]; if (!r) return; closeSearch(); select({ kind: r.kind, i: r.i }, true); }

// ---------------------------------------------------------------- wiring
function wire() {
  document.querySelectorAll('#modes button').forEach((b) => b.onclick = () => setMode(b.dataset.mode));
  document.querySelectorAll('#speed button').forEach((b) => b.onclick = () => {
    S.speed = +b.dataset.s; document.querySelectorAll('#speed button').forEach((x) => x.classList.toggle('on', x === b));
  });
  document.querySelectorAll('#zoom button').forEach((b) => b.onclick = () => setZoom(b.dataset.z));
  $('#play').onclick = () => togglePlay();
  $('#toData').onclick = () => setDay(S.dataDay, true);
  $('#healthBtn').onclick = openHealth;
  $('#searchBtn').onclick = openSearch;
  $('#helpBtn').onclick = () => { $('#help').hidden = false; };
  $('#help').onclick = () => { $('#help').hidden = true; };
  $('#search').onclick = (e) => { if (e.target.id === 'search') closeSearch(); };
  $('#q').oninput = (e) => runSearch(e.target.value);
  $('#q').onkeydown = (e) => {
    if (e.key === 'ArrowDown') { resSel = Math.min(results.length - 1, resSel + 1); renderResults(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { resSel = Math.max(0, resSel - 1); renderResults(); e.preventDefault(); }
    else if (e.key === 'Enter') pick(resSel);
    else if (e.key === 'Escape') closeSearch();
    e.stopPropagation();
  };
  window.addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || document.body.dataset.route !== 'viewer') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); openSearch(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === ' ') { e.preventDefault(); togglePlay(); }
    else if (k === 'ArrowRight') { e.preventDefault(); setDay(S.day + (e.shiftKey ? 7 : 1), true); }
    else if (k === 'ArrowLeft') { e.preventDefault(); setDay(S.day - (e.shiftKey ? 7 : 1), true); }
    else if ('12345'.includes(k) && k.length === 1) setMode(['status', 'critical', 'variance', 'discipline', 'revision'][+k - 1]);
    else if (k === 'h' || k === 'H') send({ t: 'view', v: 'home' });
    else if (k === 't' || k === 'T') send({ t: 'view', v: 'top' });
    else if (k === 'd' || k === 'D') setDay(S.dataDay, true);
    else if (k === 'f' || k === 'F') { if (S.sel) select(S.sel, true, true); }
    else if (k === '?') $('#help').hidden = !$('#help').hidden;
    else if (k === 'Escape') { if (!$('#help').hidden) $('#help').hidden = true; else if (!$('#sheet').hidden) closeSheet(); else select(null, true); }
  });
}

// ---------------------------------------------------------------- projects
let wired = false;
async function openProject(id, meta) {
  current = id;
  await load(id);
  renderTop(); renderLeft(); renderLegend(); renderDate(); renderInspector();
  document.querySelector('#modes [data-mode="revision"]').disabled = !D.summary.revision;
  document.querySelectorAll('#modes button').forEach((x) => x.classList.toggle('on', x.dataset.mode === S.mode));
  if (!wired) { initGantt(); wire(); requestAnimationFrame((t) => { lastTick = t; tick(t); }); wired = true; }
  resizeGantt();   // measure now (the observer fires later) and rebuild rows for this project
  setZoom('quarter');
  $('#loading3d').hidden = !streamUp;
  send({ t: 'load', id, force: !!(meta && meta.force) });
  window.sitecast.D = D;
}
function closeProject() { if (S.playing) togglePlay(false); closeSheet(); closeSearch(); }
// a still from the stream becomes the project card picture
function captureThumb(id) {
  const v = document.querySelector('#view video');
  if (!v || !v.videoWidth) return;
  const c = document.createElement('canvas'); c.width = 640; c.height = 360;
  const sw = v.videoWidth, sh = v.videoHeight, r = Math.min(sw / 16, sh / 9);
  c.getContext('2d').drawImage(v, (sw - 16 * r) / 2, (sh - 9 * r) / 2, 16 * r, 9 * r, 0, 0, 640, 360);
  c.toBlob((b) => b && fetch(`/api/projects/${id}/thumb`, { method: 'PUT', body: b }), 'image/jpeg', 0.82);
}

// ---------------------------------------------------------------- boot
window.sitecast = { S, D, send, setDay, setMode, select, openHealth, openRevisions };
initShell({
  openProject, closeProject, captureThumb, isStreamUp: () => streamUp,
  setLoadedHandler: (fn) => { onLoaded = fn; },
});
startStream();
