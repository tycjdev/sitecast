// Sitecast app shell: projects, project setup (files, linking, build) and routing around the 4D viewer.
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fdate = (iso) => { if (!iso) return '—'; const d = new Date(iso.slice(0, 10) + 'T00:00:00Z'); return `${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const ago = (iso) => {
  if (!iso) return ''; const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'just now'; if (s < 3600) return `${Math.floor(s / 60)} min ago`; if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return fdate(iso);
};
const size = (b) => b > 1 << 30 ? `${(b / 2 ** 30).toFixed(1)} GB` : b > 1 << 20 ? `${(b / 2 ** 20).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`;
const num = (n) => Math.round(n || 0).toLocaleString('en-US');
const icon = {
  plus: '<svg viewBox="0 0 24 24"><path d="M12 5v14M5 12h14"/></svg>',
  back: '<svg viewBox="0 0 24 24"><path d="M15 18l-6-6 6-6"/></svg>',
  cube: '<svg viewBox="0 0 24 24"><path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M12 12l8-4.5M12 12v9M12 12L4 7.5"/></svg>',
  cal: '<svg viewBox="0 0 24 24"><rect x="3.5" y="5" width="17" height="15" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  layers: '<svg viewBox="0 0 24 24"><path d="M12 3l9 5-9 5-9-5z"/><path d="M3 13l9 5 9-5"/></svg>',
  upload: '<svg viewBox="0 0 24 24"><path d="M12 16V4M7 9l5-5 5 5"/><path d="M4 16v2.5A1.5 1.5 0 0 0 5.5 20h13a1.5 1.5 0 0 0 1.5-1.5V16"/></svg>',
  check: '<svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  dots: '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="19" cy="12" r="1.2"/></svg>',
  play: '<svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z" fill="currentColor" stroke="none"/></svg>',
  gear: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg>',
  search: '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg>',
  wand: '<svg viewBox="0 0 24 24"><path d="M15 4V2M15 10V8M11 6h2M17 6h2M4 20L14 10"/></svg>',
  x: '<svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6L6 18"/></svg>',
};
const mark = '<span class="mark" aria-hidden="true"><svg viewBox="0 0 32 32"><polygon points="7,18.5 16,23 16,28 7,23.5" fill="#ffffff"/><polygon points="16,23 25,18.5 25,23.5 16,28" fill="#d4d4d8"/><polygon points="7,13.5 16,18 16,23 7,18.5" fill="#fbbf24"/><polygon points="16,18 25,13.5 25,18.5 16,23" fill="#e89a0c"/><g fill="#ffffff" fill-opacity=".12" stroke="#ffffff" stroke-opacity=".9" stroke-width="1" stroke-linejoin="round"><polygon points="7,8.5 16,13 16,18 7,13.5"/><polygon points="16,13 25,8.5 25,13.5 16,18"/><polygon points="16,4 25,8.5 16,13 7,8.5"/></g></svg></span>';

let V = null;            // viewer hooks from player.js
let route = { name: '', id: null };
let poll = 0;

// ---------------------------------------------------------------- api
async function api(path, opt = {}) {
  const r = await fetch(`/api${path}`, { ...opt, headers: { 'Content-Type': 'application/json', ...(opt.headers || {}) } });
  const t = await r.text(); let body; try { body = t ? JSON.parse(t) : null; } catch { body = t; }
  if (!r.ok) throw Error((body && body.error) || `${r.status} ${r.statusText}`);
  return body;
}
function upload(id, kind, file, onProgress) {
  return new Promise((ok, fail) => {
    const x = new XMLHttpRequest();
    x.open('PUT', `/api/projects/${id}/files/${kind}`);
    x.setRequestHeader('X-Filename', encodeURIComponent(file.name));
    x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    x.onload = () => { let b = {}; try { b = JSON.parse(x.responseText); } catch { } x.status < 300 ? ok(b) : fail(Error(b.error || x.statusText)); };
    x.onerror = () => fail(Error('Upload failed. Is Sitecast still running?'));
    x.send(file);
  });
}

// ---------------------------------------------------------------- toasts and dialogs
export function toast(text, kind = 'info') {
  const box = $('#toasts');
  const n = document.createElement('div');
  n.className = `toast ${kind}`; n.textContent = text;
  box.appendChild(n);
  setTimeout(() => n.classList.add('out'), kind === 'error' ? 6000 : 3200);
  setTimeout(() => n.remove(), kind === 'error' ? 6400 : 3600);
}
function dialog(html, onMount) {
  const wrap = document.createElement('div');
  wrap.className = 'modal';
  wrap.innerHTML = `<div class="modal-card" role="dialog" aria-modal="true">${html}</div>`;
  document.body.appendChild(wrap);
  const close = () => { wrap.remove(); document.removeEventListener('keydown', onKey, true); };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  document.addEventListener('keydown', onKey, true);
  wrap.addEventListener('mousedown', (e) => { if (e.target === wrap) close(); });
  onMount(wrap, close);
  const f = $('input,button.primary', wrap); if (f) f.focus();
  return close;
}
function confirmBox(title, text, okLabel, danger = false) {
  return new Promise((ok) => dialog(`<h3>${esc(title)}</h3><p class="muted">${esc(text)}</p>
    <div class="modal-actions"><button class="btn" data-x>Cancel</button><button class="btn ${danger ? 'danger' : 'primary'}" data-ok>${esc(okLabel)}</button></div>`,
  (w, close) => { $('[data-x]', w).onclick = () => { close(); ok(false); }; $('[data-ok]', w).onclick = () => { close(); ok(true); }; }));
}
function newProjectDialog() {
  dialog(`<h3>New project</h3><p class="muted">You will add the model and the schedule next.</p>
    <form class="form" autocomplete="off">
      <label><span>Project name</span><input name="name" required maxlength="120" placeholder="e.g. Riverside energy-from-waste plant"></label>
      <div class="two"><label><span>Project code <em>optional</em></span><input name="code" maxlength="40" placeholder="e.g. RVS-01"></label>
      <label><span>Client <em>optional</em></span><input name="client" maxlength="120" placeholder="e.g. City utilities"></label></div>
      <div class="modal-actions"><button type="button" class="btn" data-x>Cancel</button><button class="btn primary">Create project</button></div>
    </form>`, (w, close) => {
    $('[data-x]', w).onclick = close;
    $('form', w).onsubmit = async (e) => {
      e.preventDefault();
      const f = Object.fromEntries(new FormData(e.target));
      try { const m = await api('/projects', { method: 'POST', body: JSON.stringify(f) }); close(); go(`#/p/${m.id}/setup`); }
      catch (err) { toast(err.message, 'error'); }
    };
  });
}

// ---------------------------------------------------------------- routing
function go(hash) { if (location.hash === hash) onRoute(); else location.hash = hash; }
function parse() {
  const h = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  if (h[0] === 'p' && h[1]) return { name: h[2] === 'setup' ? 'setup' : 'viewer', id: h[1] };
  return { name: 'home', id: null };
}
async function onRoute() {
  clearTimeout(poll);
  const r = parse();
  if (route.name === 'viewer' && (r.name !== 'viewer' || r.id !== route.id)) V.closeProject();
  route = r;
  document.body.dataset.route = r.name;
  $('#boot').classList.add('gone');
  try {
    if (r.name === 'home') await renderHome();
    else if (r.name === 'setup') await renderSetup(r.id);
    else await openViewer(r.id);
  } catch (e) {
    toast(e.message, 'error');
    if (r.name !== 'home') go('#/');
  }
}

// ---------------------------------------------------------------- home: projects
function statusChip(m) {
  const j = m.job || {};
  if (j.state === 'running') return `<span class="chip run"><i></i>${j.cmd === 'inspect' ? 'Checking' : 'Building'} ${Math.round((j.progress || 0) * 100)}%</span>`;
  return {
    ready: '<span class="chip ok"><i></i>Ready</span>', linking: '<span class="chip warn"><i></i>Needs linking</span>',
    changed: '<span class="chip warn"><i></i>Files changed</span>', error: '<span class="chip bad"><i></i>Needs attention</span>',
  }[m.status] || '<span class="chip"><i></i>Add files</span>';
}
function card(m) {
  const s = m.stats || {};
  const ready = m.status === 'ready' || (m.version && m.status !== 'error');
  const slip = s.slipDays == null ? '' : s.slipDays > 0 ? `<b class="late">+${s.slipDays} d</b>` : s.slipDays < 0 ? `<b class="early">${s.slipDays} d</b>` : '<b class="early">on time</b>';
  const initials = esc((m.name || '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase());
  return `<article class="pcard" data-id="${esc(m.id)}">
    <button class="thumb" data-open title="${ready ? 'Open in 4D' : 'Continue setup'}">
      ${m.thumb ? `<img src="/api/projects/${esc(m.id)}/thumb?v=${encodeURIComponent(m.thumb)}" alt="">` : `<span class="ph"><b>${initials}</b></span>`}
      ${ready ? `<span class="go">${icon.play}Open 4D</span>` : ''}
    </button>
    <div class="pc-body">
      <div class="pc-head"><div><h3>${esc(m.name)}</h3><small>${esc([m.code, m.client].filter(Boolean).join(' · ') || (m.sample ? 'Sample project' : 'No code'))}</small></div>
        <button class="icon-btn" data-menu title="More">${icon.dots}</button></div>
      <div class="pc-stats">
        <div><small>Data date</small><b>${fdate(s.dataDate)}</b></div>
        <div><small>Forecast finish</small><b>${fdate(s.currentFinish)}</b></div>
        <div><small>vs baseline</small>${slip || '<b>—</b>'}</div>
      </div>
      <div class="pc-foot">${statusChip(m)}<span class="muted">${s.elements ? `${num(s.elements)} elements · ${num(s.activities)} activities` : 'No files yet'}</span><span class="muted r">${ago(m.updated)}</span></div>
    </div>
  </article>`;
}
async function renderHome() {
  const list = await api('/projects');
  const page = $('#page');
  page.innerHTML = `
    <header class="apphead"><div class="brand">${mark}<div><b>Sitecast</b><small>4D construction viewer</small></div></div>
      <div class="right"><span class="local" title="Everything runs on this PC. Nothing is uploaded to the internet."><i></i>Local · 127.0.0.1</span>
      <button class="btn primary" id="newBtn">${icon.plus}New project</button></div></header>
    <main class="home">
      <div class="home-title"><div><h1>Projects</h1><p class="muted">Link a BIM model to a Primavera schedule and watch the job get built, day by day.</p></div>
        ${list.length ? `<div class="filter"><span class="si">${icon.search}</span><input id="pq" placeholder="Filter projects"></div>` : ''}</div>
      ${list.length ? `<section class="grid" id="grid">${list.map(card).join('')}</section>` : `
      <section class="empty-state">
        <div class="es-art">${icon.cube}</div><h2>No projects yet</h2>
        <p class="muted">You need two files: the 3D model as <b>IFC</b> (exported from Revit, Tekla, Archicad…) and the schedule as a Primavera <b>XER</b> export.</p>
        <button class="btn primary" id="newBtn2">${icon.plus}Create your first project</button>
      </section>`}
      ${list.some((m) => m.sample) ? '' : '<p class="sample-line muted">New to Sitecast? <button class="link-btn" id="sampleBtn">Add the sample waste-to-energy plant</button> to look around first.</p>'}
      <section class="howto">
        <div><span class="n">1</span><b>Add files</b><p>IFC model, P6 XER schedule, and an optional second model revision to compare.</p></div>
        <div><span class="n">2</span><b>Link</b><p>Sitecast groups the model by area, level and type and suggests the activity that builds each group. You confirm.</p></div>
        <div><span class="n">3</span><b>Explore in 4D</b><p>Scrub time, follow the critical path, see slip against baseline and what changed between revisions.</p></div>
      </section>
    </main>`;
  $('#newBtn').onclick = newProjectDialog;
  if ($('#newBtn2')) $('#newBtn2').onclick = newProjectDialog;
  if ($('#sampleBtn')) $('#sampleBtn').onclick = async () => { await api('/projects/sample', { method: 'POST' }); toast('Sample project added. It takes a few seconds to build.'); renderHome(); };
  if ($('#pq')) $('#pq').oninput = (e) => {
    const q = e.target.value.toLowerCase();
    $$('.pcard').forEach((c) => { const m = list.find((x) => x.id === c.dataset.id); c.hidden = !`${m.name} ${m.code} ${m.client}`.toLowerCase().includes(q); });
  };
  for (const c of $$('.pcard')) {
    const m = list.find((x) => x.id === c.dataset.id);
    $('[data-open]', c).onclick = () => go(m.status === 'ready' || (m.version && m.status !== 'error') ? `#/p/${m.id}` : `#/p/${m.id}/setup`);
    $('[data-menu]', c).onclick = (e) => menu(e.currentTarget, [
      ['Open in 4D', () => go(`#/p/${m.id}`), !m.version],
      ['Project setup', () => go(`#/p/${m.id}/setup`)],
      ['Delete project…', async () => {
        if (await confirmBox(`Delete ${m.name}?`, 'This removes the project and its copied files from this PC. Your original IFC and XER files are not touched.', 'Delete project', true)) {
          try { await api(`/projects/${m.id}`, { method: 'DELETE' }); toast('Project deleted'); renderHome(); } catch (err) { toast(err.message, 'error'); }
        }
      }, false, true],
    ]);
  }
  if (list.some((m) => m.job && m.job.state === 'running')) poll = setTimeout(() => route.name === 'home' && renderHome(), 1000);
}
function menu(anchor, items) {
  $$('.menu').forEach((x) => x.remove());
  const r = anchor.getBoundingClientRect();
  const m = document.createElement('div');
  m.className = 'menu';
  m.innerHTML = items.map(([t, , dis, danger], i) => `<button data-i="${i}" ${dis ? 'disabled' : ''} class="${danger ? 'danger' : ''}">${esc(t)}</button>`).join('');
  m.style.top = `${r.bottom + 6}px`; m.style.left = `${Math.max(8, r.right - 190)}px`;
  document.body.appendChild(m);
  $$('button', m).forEach((b) => b.onclick = () => { m.remove(); items[+b.dataset.i][1](); });
  setTimeout(() => document.addEventListener('mousedown', function off(e) { if (!m.contains(e.target)) { m.remove(); document.removeEventListener('mousedown', off); } }), 0);
}

// ---------------------------------------------------------------- setup: files, linking, build
const L = { id: null, meta: null, cat: null, links: null, filter: 'attention', q: '', saveT: 0, sugOf: {} };
const FILES = [
  ['model', 'Model', 'IFC 2x3 or IFC4', '.ifc', icon.cube, true],
  ['schedule', 'Schedule', 'Primavera P6 XER export', '.xer', icon.cal, true],
  ['revision', 'Revision to compare', 'A later IFC of the same model', '.ifc', icon.layers, false],
];
async function renderSetup(id) {
  const meta = await api(`/projects/${id}`);
  L.id = id; L.meta = meta; L.cat = null; L.links = null;
  if (meta.status !== 'new' && meta.files && meta.files.model && meta.files.schedule) {
    try { [L.cat, L.links] = await Promise.all([api(`/projects/${id}/catalog`), api(`/projects/${id}/links`)]); } catch { L.cat = null; }
  }
  const page = $('#page');
  page.innerHTML = `
    <header class="apphead"><div class="brand"><button class="icon-btn" id="back" title="All projects">${icon.back}</button>${mark}
      <div><b id="pname" title="Rename">${esc(meta.name)}</b><small>Project setup${meta.code ? ` · ${esc(meta.code)}` : ''}</small></div></div>
      <div class="right"><span id="hstatus">${statusChip(meta)}</span><button class="btn" id="open4d" ${meta.version ? '' : 'disabled'}>${icon.play}Open 4D</button></div></header>
    <main class="setup">
      <ol class="steps" id="steps"></ol>
      <section class="block" id="sFiles"><div class="bh"><span class="n">1</span><div><h2>Files</h2><p class="muted">Files are copied into this project on this PC. Replacing one keeps your links.</p></div></div>
        <div class="drops">${FILES.map(([k, t, sub, acc, ic, req]) => `
          <label class="drop" data-kind="${k}"><input type="file" accept="${acc}" hidden>
            <span class="di">${ic}</span><span class="dt"><b>${t}${req ? '' : ' <em>optional</em>'}</b><small>${sub}</small></span>
            <span class="df"></span><span class="dbar"><i></i></span></label>`).join('')}</div></section>
      <section class="block" id="sLink"></section>
      <section class="block" id="sBuild"></section>
    </main>`;
  $('#back').onclick = () => go('#/');
  $('#open4d').onclick = () => go(`#/p/${id}`);
  $('#pname').onclick = () => rename();
  for (const d of $$('.drop')) wireDrop(d);
  paintFiles(); paintLink(); paintBuild(); paintSteps();
  if (meta.job && meta.job.state === 'running') watchJob();
}
function rename() {
  dialog(`<h3>Project details</h3><form class="form" autocomplete="off">
      <label><span>Project name</span><input name="name" required maxlength="120" value="${esc(L.meta.name)}"></label>
      <div class="two"><label><span>Project code</span><input name="code" maxlength="40" value="${esc(L.meta.code || '')}"></label>
      <label><span>Client</span><input name="client" maxlength="120" value="${esc(L.meta.client || '')}"></label></div>
      <div class="modal-actions"><button type="button" class="btn" data-x>Cancel</button><button class="btn primary">Save</button></div></form>`, (w, close) => {
    $('[data-x]', w).onclick = close;
    $('form', w).onsubmit = async (e) => {
      e.preventDefault();
      try { L.meta = await api(`/projects/${L.id}`, { method: 'PATCH', body: JSON.stringify(Object.fromEntries(new FormData(e.target))) }); close(); renderSetup(L.id); }
      catch (err) { toast(err.message, 'error'); }
    };
  });
}
function paintSteps() {
  const m = L.meta, f = m.files || {};
  const filesOk = !!(f.model && f.schedule);
  const cov = coverage();
  const st = [
    ['Files', filesOk ? 'done' : 'now'],
    ['Link', !filesOk || !L.cat ? 'todo' : cov.linked === cov.total ? 'done' : 'now'],
    ['Build', m.status === 'ready' ? 'done' : L.cat ? 'now' : 'todo'],
  ];
  $('#steps').innerHTML = st.map(([t, s], i) => `<li class="${s}"><span>${s === 'done' ? icon.check : i + 1}</span>${t}</li>`).join('<li class="sep"></li>');
  $('#hstatus').innerHTML = statusChip(m);
  $('#open4d').disabled = !m.version;
}
function paintFiles() {
  for (const d of $$('.drop')) {
    const f = (L.meta.files || {})[d.dataset.kind];
    d.classList.toggle('has', !!f);
    $('.df', d).innerHTML = f ? `<span class="fn" title="${esc(f.name)}">${icon.check}${esc(f.name)}</span><small>${size(f.size)} · ${ago(f.uploaded || L.meta.created)}</small>
      ${d.dataset.kind === 'revision' ? '<button class="link-btn" data-rm>Remove</button>' : ''}` : '<span class="hint">Drop a file here or <u>browse</u></span>';
    const rm = $('[data-rm]', d);
    if (rm) rm.onclick = async (e) => { e.preventDefault(); e.stopPropagation(); L.meta = await api(`/projects/${L.id}/files/revision`, { method: 'DELETE' }); paintFiles(); paintBuild(); paintSteps(); };
  }
}
function wireDrop(d) {
  const input = $('input', d);
  const take = async (file) => {
    if (!file) return;
    const kind = d.dataset.kind;
    const want = kind === 'schedule' ? '.xer' : '.ifc';
    if (!file.name.toLowerCase().endsWith(want)) { toast(`Expected a ${want} file for ${kind}.`, 'error'); return; }
    if (L.meta.job && L.meta.job.state === 'running') { toast('Wait for the current job to finish.', 'error'); return; }
    d.classList.add('busy');
    try {
      L.meta = await upload(L.id, kind, file, (p) => { $('.dbar i', d).style.width = `${p * 100}%`; });
      toast(`${file.name} added`);
      paintFiles();
      const f = L.meta.files;
      if (kind !== 'revision' && f.model && f.schedule) await startJob('inspect');
      else { paintBuild(); paintSteps(); }
    } catch (e) { toast(e.message, 'error'); }
    d.classList.remove('busy'); $('.dbar i', d).style.width = '0';
  };
  input.onchange = () => take(input.files[0]);
  d.ondragover = (e) => { e.preventDefault(); d.classList.add('over'); };
  d.ondragleave = () => d.classList.remove('over');
  d.ondrop = (e) => { e.preventDefault(); d.classList.remove('over'); take(e.dataTransfer.files[0]); };
}
async function startJob(cmd) {
  try { L.meta = await api(`/projects/${L.id}/${cmd}`, { method: 'POST' }); } catch (e) { toast(e.message, 'error'); return; }
  if (cmd === 'inspect') { L.cat = null; paintLink(); }
  paintBuild(); paintSteps(); watchJob();
}
function watchJob() {
  clearTimeout(poll);
  const tickJob = async () => {
    if (route.name !== 'setup' || route.id !== L.id) return;
    let m; try { m = await api(`/projects/${L.id}`); } catch { poll = setTimeout(tickJob, 1500); return; }
    L.meta = m;
    const j = m.job || {};
    if (j.state === 'running') { paintJob(j); poll = setTimeout(tickJob, 400); return; }
    if (j.state === 'error') { toast(j.text, 'error'); paintLink(); paintBuild(); paintSteps(); return; }
    if (j.cmd === 'inspect') {
      [L.cat, L.links] = await Promise.all([api(`/projects/${L.id}/catalog`), api(`/projects/${L.id}/links`)]);
      toast(`Model checked: ${num(L.cat.elements)} elements in ${L.cat.groups.length} groups`);
      paintLink(); paintBuild(); paintSteps();
      $('#sLink').scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      paintBuild(); paintSteps();
      toast('4D model is ready');
    }
  };
  poll = setTimeout(tickJob, 300);
}
function paintJob(j) {
  const box = j.cmd === 'inspect' ? $('#sLink') : $('#sBuild');
  let p = $('.job', box);
  if (!p) { paintLink(); paintBuild(); p = $('.job', box); }
  if (!p) return;
  $('.job-bar i', p).style.width = `${Math.round((j.progress || 0) * 100)}%`;
  $('.job-t', p).textContent = `${j.text || 'Working'} · ${Math.round((j.progress || 0) * 100)}%`;
}

// linking ------------------------------------------------------------
function chosen(g) { return (L.links && L.links.groups[g.key]) || null; }
function effective(g) {
  const c = chosen(g);
  if (c) return { act: c, how: 'you' };
  if (g.model === g.count && g.modelAct && !(L.links && L.links.ignoreModelLinks)) return { act: g.modelAct, how: g.modelActs > 1 ? 'model-mixed' : 'model' };
  return { act: null, how: g.suggested ? 'suggested' : 'none' };
}
function coverage() {
  if (!L.cat) return { linked: 0, total: 0, suggested: 0 };
  let linked = 0, suggested = 0;
  for (const g of L.cat.groups) { const e = effective(g); if (e.act) linked += g.count; else if (g.suggested) suggested += g.count; }
  return { linked, total: L.cat.elements, suggested };
}
function actLabel(code) { const a = L.actBy && L.actBy[code]; return a ? a.name : code; }
function paintLink() {
  const box = $('#sLink');
  const j = L.meta.job || {};
  const head = '<div class="bh"><span class="n">2</span><div><h2>Link the model to the schedule</h2><p class="muted">Each row is a group of elements: same area, level and type. Pick the activity that builds it.</p></div></div>';
  if (j.state === 'running' && j.cmd === 'inspect') {
    box.innerHTML = `${head}<div class="job"><div class="job-t">${esc(j.text)}</div><div class="job-bar"><i style="width:${(j.progress || 0) * 100}%"></i></div></div>`;
    return;
  }
  if (!L.cat) {
    const f = L.meta.files || {};
    box.innerHTML = `${head}<div class="wait muted">${f.model && f.schedule
      ? `${L.meta.status === 'error' ? `<b class="bad-t">${esc(j.text || 'The check failed')}</b> ` : ''}<button class="btn" id="reinspect">Check files</button>`
      : 'Add the model and the schedule first.'}</div>`;
    if ($('#reinspect')) $('#reinspect').onclick = () => startJob('inspect');
    return;
  }
  L.actBy = Object.fromEntries(L.cat.activities.map((a) => [a.code, a]));
  const cov = coverage();
  const pct = cov.total ? Math.round((cov.linked / cov.total) * 100) : 0;
  const pending = L.cat.groups.filter((g) => !effective(g).act && g.suggested).length;
  const counts = { attention: 0, linked: 0, all: L.cat.groups.length };
  for (const g of L.cat.groups) effective(g).act ? counts.linked++ : counts.attention++;
  box.innerHTML = `${head}
    <div class="cov">
      <div class="ring" style="--p:${pct}"><b>${pct}%</b><small>linked</small></div>
      <div class="cov-t"><b>${num(cov.linked)} of ${num(cov.total)} elements</b> are linked to an activity.
        <p class="muted">${cov.linked === cov.total ? 'Everything is linked. You can build.' : `${num(cov.total - cov.linked)} still need an activity${pending ? `; Sitecast has a suggestion for ${pending} group${pending > 1 ? 's' : ''}` : ''}. Unlinked elements always show as built.`}</p></div>
      <div class="cov-a">${pending ? `<button class="btn primary" id="acceptAll">${icon.wand}Accept ${pending} suggestion${pending > 1 ? 's' : ''}</button>` : ''}
        <button class="btn" id="reinspect" title="Read the files again">Re-check files</button></div>
    </div>
    <div class="ltools">
      <div class="seg small" id="lf"><button data-f="attention">Needs an activity <em>${counts.attention}</em></button><button data-f="linked">Linked <em>${counts.linked}</em></button><button data-f="all">All <em>${counts.all}</em></button></div>
      <div class="filter"><span class="si">${icon.search}</span><input id="lq" placeholder="Filter by area, level, type or activity" value="${esc(L.q)}"></div>
    </div>
    <div class="ltable" id="ltable"></div>`;
  $$('#lf button').forEach((b) => { b.classList.toggle('on', b.dataset.f === L.filter); b.onclick = () => { L.filter = b.dataset.f; paintLink(); }; });
  $('#lq').oninput = (e) => { L.q = e.target.value; paintRows(); };
  $('#reinspect').onclick = () => startJob('inspect');
  if ($('#acceptAll')) $('#acceptAll').onclick = () => {
    for (const g of L.cat.groups) if (!effective(g).act && g.suggested) L.links.groups[g.key] = g.suggested;
    saveLinks(); paintLink(); paintSteps(); toast(`${pending} suggestions accepted. You can still change any row.`);
  };
  paintRows();
}
function paintRows() {
  const q = L.q.trim().toLowerCase();
  const rows = L.cat.groups.filter((g) => {
    const e = effective(g);
    if (L.filter === 'attention' && e.act) return false;
    if (L.filter === 'linked' && !e.act) return false;
    if (!q) return true;
    return `${g.areaName} ${g.area} ${g.level} ${g.cls} ${g.disc} ${e.act || ''} ${e.act ? actLabel(e.act) : ''}`.toLowerCase().includes(q);
  });
  const t = $('#ltable');
  if (!rows.length) {
    t.innerHTML = `<div class="wait muted">${L.filter === 'attention' ? `${icon.check} Nothing left to link.` : 'No groups match.'}</div>`;
    return;
  }
  let html = '<div class="lrow lhead"><span>Area</span><span>Level</span><span>Element type</span><span class="r">Elements</span><span>Activity</span></div>';
  let lastArea = null;
  for (const g of rows) {
    const e = effective(g);
    const area = g.areaName !== lastArea ? `<b>${esc(g.areaName)}</b>` : '';
    lastArea = g.areaName;
    const how = { you: '', model: '<span class="tag">from model</span>', 'model-mixed': '<span class="tag">from model · several</span>' }[e.how] || '';
    const pick = e.act
      ? `<button class="actpick set" data-k="${esc(g.key)}"><span class="ac">${esc(e.act)}</span><span class="an">${esc(actLabel(e.act))}</span>${how}</button>`
      : g.suggested
        ? `<span class="sugg"><button class="sug-btn" data-accept="${esc(g.key)}" title="Suggested. Click to accept">${icon.wand}<span>${esc(g.suggested)}</span> ${esc(actLabel(g.suggested))}</button><button class="actpick" data-k="${esc(g.key)}" title="Choose a different activity">${icon.search}</button></span>`
        : `<button class="actpick" data-k="${esc(g.key)}"><span class="an muted">Choose activity…</span></button>`;
    html += `<div class="lrow ${e.act ? '' : 'todo'}"><span class="ar">${area}</span><span>${esc(g.level || '—')}</span>
      <span>${esc(g.cls.replace(/^Ifc/, ''))} <small class="muted">${esc(g.disc)}</small></span><span class="r mono">${num(g.count)}</span><span class="ap">${pick}</span></div>`;
  }
  t.innerHTML = html;
  $$('[data-accept]', t).forEach((b) => b.onclick = () => { const g = L.cat.groups.find((x) => x.key === b.dataset.accept); setLink(g.key, g.suggested); });
  $$('.actpick', t).forEach((b) => b.onclick = () => openPicker(b, L.cat.groups.find((x) => x.key === b.dataset.k)));
}
function setLink(key, act) {
  if (act) L.links.groups[key] = act; else delete L.links.groups[key];
  saveLinks();
  const y = $('#ltable') ? window.scrollY : 0;
  paintLink(); paintSteps(); paintBuild();
  window.scrollTo(0, y);
}
function saveLinks() {
  clearTimeout(L.saveT);
  L.saveT = setTimeout(async () => {
    try { L.links = await api(`/projects/${L.id}/links`, { method: 'PUT', body: JSON.stringify(L.links) }); } catch (e) { toast(`Links not saved: ${e.message}`, 'error'); }
  }, 300);
}
function openPicker(anchor, g) {
  $$('.picker').forEach((x) => x.remove());
  const r = anchor.getBoundingClientRect();
  const p = document.createElement('div');
  p.className = 'picker';
  const e = effective(g);
  p.innerHTML = `<div class="pk-h"><b>${esc(g.areaName)} · ${esc(g.level || 'no level')} · ${esc(g.cls.replace(/^Ifc/, ''))}</b><small>${num(g.count)} elements</small></div>
    <div class="filter"><span class="si">${icon.search}</span><input placeholder="Search activities by name, code or WBS"></div>
    <div class="pk-list"></div>
    <div class="pk-f">${chosen(g) ? '<button class="link-btn" data-clear>Clear my choice</button>' : '<span></span>'}<span class="muted"><kbd>↑</kbd><kbd>↓</kbd> <kbd>Enter</kbd></span></div>`;
  document.body.appendChild(p);
  const h = 380, below = window.innerHeight - r.bottom > h + 12;
  p.style.left = `${Math.min(r.left, window.innerWidth - 470)}px`;
  p.style.top = `${below ? r.bottom + 6 : Math.max(8, r.top - h - 6)}px`;
  const input = $('input', p), list = $('.pk-list', p);
  let items = [], sel = 0;
  const draw = () => {
    const q = input.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const acts = L.cat.activities.filter((a) => !a.mile);
    items = acts.filter((a) => q.every((w) => `${a.code} ${a.name} ${a.wbs}`.toLowerCase().includes(w)));
    if (!q.length && g.suggested) items.sort((a, b) => (b.code === g.suggested) - (a.code === g.suggested));
    items = items.slice(0, 200);
    sel = Math.min(sel, Math.max(0, items.length - 1));
    list.innerHTML = items.length ? items.map((a, i) => `<button class="pk-i ${i === sel ? 'sel' : ''} ${a.code === e.act ? 'cur' : ''}" data-i="${i}">
      <span class="ac">${esc(a.code)}</span><span class="an">${esc(a.name)}${a.code === g.suggested ? ' <span class="tag sg">suggested</span>' : ''}</span><small>${esc(a.wbs)} · ${fdate(a.bs)} → ${fdate(a.bf)}</small></button>`).join('')
      : '<div class="wait muted">No activities match.</div>';
    $$('.pk-i', list).forEach((b) => b.onclick = () => done(items[+b.dataset.i].code));
    const s = $('.sel', list); if (s) s.scrollIntoView({ block: 'nearest' });
  };
  const close = () => { p.remove(); document.removeEventListener('mousedown', off, true); };
  const off = (ev) => { if (!p.contains(ev.target)) close(); };
  const done = (code) => { close(); setLink(g.key, code); };
  input.oninput = () => { sel = 0; draw(); };
  input.onkeydown = (ev) => {
    if (ev.key === 'ArrowDown') { sel = Math.min(items.length - 1, sel + 1); draw(); ev.preventDefault(); }
    else if (ev.key === 'ArrowUp') { sel = Math.max(0, sel - 1); draw(); ev.preventDefault(); }
    else if (ev.key === 'Enter' && items[sel]) done(items[sel].code);
    else if (ev.key === 'Escape') close();
  };
  if ($('[data-clear]', p)) $('[data-clear]', p).onclick = () => { close(); setLink(g.key, null); };
  setTimeout(() => document.addEventListener('mousedown', off, true), 0);
  draw(); input.focus();
}

// build --------------------------------------------------------------
function paintBuild() {
  const box = $('#sBuild');
  const m = L.meta, j = m.job || {}, s = m.stats || {};
  const head = '<div class="bh"><span class="n">3</span><div><h2>Build the 4D model</h2><p class="muted">Converts the model for the viewer, reschedules from the data date with critical path, runs the schedule health checks and compares revisions.</p></div></div>';
  if (j.state === 'running' && j.cmd === 'build') {
    box.innerHTML = `${head}<div class="job"><div class="job-t">${esc(j.text)}</div><div class="job-bar"><i style="width:${(j.progress || 0) * 100}%"></i></div></div>`;
    return;
  }
  const cov = coverage();
  const can = !!(L.cat && !(j.state === 'running'));
  const err = j.state === 'error' && j.cmd === 'build' ? `<div class="errbox"><b>The build stopped.</b> ${esc(j.text)} <a href="/api/projects/${esc(L.id)}/log/build" target="_blank">Open the log</a></div>` : '';
  const done = m.status === 'ready' ? `<div class="built">
      <div><small>Elements</small><b>${num(s.elements)}</b></div><div><small>Activities</small><b>${num(s.activities)}</b></div>
      <div><small>Data date</small><b>${fdate(s.dataDate)}</b></div><div><small>Forecast finish</small><b>${fdate(s.currentFinish)}</b></div>
      <div><small>vs baseline</small><b class="${s.slipDays > 0 ? 'late' : 'early'}">${s.slipDays > 0 ? `+${s.slipDays} days` : 'on time'}</b></div>
      <div><small>Unlinked</small><b>${num(s.unlinked)}</b></div></div>` : '';
  box.innerHTML = `${head}${err}${done}
    <div class="build-a">
      <button class="btn ${m.status === 'ready' ? '' : 'primary'}" id="buildBtn" ${can ? '' : 'disabled'}>${m.status === 'ready' ? 'Rebuild' : 'Build 4D model'}</button>
      ${m.status === 'ready' ? `<button class="btn primary" id="openBtn">${icon.play}Open in 4D</button>` : ''}
      <span class="muted">${!L.cat ? 'Link the model first.' : cov.linked < cov.total ? `${num(cov.total - cov.linked)} elements are not linked yet. You can build anyway.` : m.status === 'changed' ? 'Files changed since the last build.' : ''}</span>
    </div>`;
  if ($('#buildBtn')) $('#buildBtn').onclick = () => startJob('build');
  if ($('#openBtn')) $('#openBtn').onclick = () => go(`#/p/${L.id}`);
}

// ---------------------------------------------------------------- viewer
async function openViewer(id) {
  const meta = await api(`/projects/${id}`);
  if (!meta.version) { go(`#/p/${id}/setup`); return; }
  $('#page').innerHTML = '';
  document.title = `${meta.name} · Sitecast 4D`;
  $('#projBack').onclick = () => go('#/');
  $('#setupBtn').onclick = () => go(`#/p/${id}/setup`);
  const force = sessionStorage.getItem(`sc-v-${id}`) !== String(meta.version);
  V.setLoadedHandler((m) => {
    sessionStorage.setItem(`sc-v-${id}`, String(meta.version));
    if (meta.thumbVersion !== meta.version) setTimeout(() => { V.captureThumb(id); api(`/projects/${id}`, { method: 'PATCH', body: JSON.stringify({ thumbVersion: meta.version }) }).catch(() => { }); }, 2500);
  });
  await V.openProject(id, { force });
}

export function initShell(hooks) {
  V = hooks;
  window.addEventListener('hashchange', onRoute);
  onRoute();
}
