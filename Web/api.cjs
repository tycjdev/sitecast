// Sitecast app API: projects, uploads, linking and build jobs. Served on 127.0.0.1:8180 under /api/.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawn } = require('node:child_process');

const APP = path.resolve(__dirname, '..');
const ROOT = process.env.SITECAST_PROJECTS || path.join(APP, 'Projects');
const PY = path.join(APP, 'Data', '.venv', 'Scripts', 'python.exe');
const COMPILE = path.join(APP, 'Data', 'compile.py');
const SAMPLE = path.join(APP, 'Data', 'out');
const KINDS = { model: 'model.ifc', schedule: 'schedule.xer', revision: 'revision.ifc' };
const DATA = new Set(['summary', 'schedule', 'elements', 'health', 'changes']);
const MAX_UPLOAD = 2 * 1024 ** 3;
fs.mkdirSync(ROOT, { recursive: true });

const validId = (id) => typeof id === 'string' && /^[a-z0-9][a-z0-9-]{0,62}$/.test(id);
const dir = (id) => path.join(ROOT, id);
const readJson = (p, d = null) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return d; } };
const writeJson = (p, o) => { fs.writeFileSync(p + '.tmp', JSON.stringify(o, null, 1)); fs.renameSync(p + '.tmp', p); };
const meta = (id) => readJson(path.join(dir(id), 'project.json'));
const save = (id, m) => { m.updated = new Date().toISOString(); writeJson(path.join(dir(id), 'project.json'), m); return m; };
const jobs = new Map();          // id -> child process

function send(res, code, body, type = 'application/json') {
    const data = type === 'application/json' && !Buffer.isBuffer(body) ? JSON.stringify(body) : body;
    res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
    res.end(data);
}
function readBody(req, limit = 1 << 20) {
    return new Promise((ok, fail) => {
        let size = 0; const parts = [];
        req.on('data', (c) => { size += c.length; if (size > limit) { fail(Error('Request too large')); req.destroy(); } else parts.push(c); });
        req.on('end', () => ok(Buffer.concat(parts)));
        req.on('error', fail);
    });
}
function slug(name) {
    const base = String(name || 'project').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'project';
    return `${base}-${crypto.randomBytes(2).toString('hex')}`;
}
function list() {
    return fs.readdirSync(ROOT, { withFileTypes: true }).filter((d) => d.isDirectory() && validId(d.name))
        .map((d) => meta(d.name)).filter(Boolean).sort((a, b) => String(b.updated).localeCompare(String(a.updated)));
}
function create(name, extra = {}) {
    const id = slug(name);
    fs.mkdirSync(path.join(dir(id), 'input'), { recursive: true });
    return save(id, { id, name: String(name).slice(0, 120), created: new Date().toISOString(), status: 'new', files: {}, ...extra });
}

// ---------------------------------------------------------------- jobs: run compile.py and stream progress into project.json
function run(id, cmd, then) {
    if (jobs.has(id)) throw Error('A job is already running for this project');
    const m = meta(id);
    m.job = { cmd, state: 'running', progress: 0, text: cmd === 'inspect' ? 'Reading files' : 'Building', started: new Date().toISOString() };
    m.status = cmd === 'inspect' ? 'inspecting' : 'building';
    save(id, m);
    const logFile = fs.createWriteStream(path.join(dir(id), `${cmd}.log`));
    const p = spawn(PY, ['-u', COMPILE, cmd, '--project', dir(id)], { cwd: path.dirname(COMPILE), windowsHide: true });
    jobs.set(id, p);
    let last = '', lastSave = 0;
    const onLine = (line) => {
        logFile.write(line + '\n');
        const g = /^PROGRESS ([\d.]+) (.*)$/.exec(line);
        if (g) {
            const cur = meta(id); cur.job.progress = +g[1]; cur.job.text = g[2];
            if (Date.now() - lastSave > 250) { save(id, cur); lastSave = Date.now(); }
        } else if (/^ERROR /.test(line)) last = line.slice(6);
        else if (line.trim()) last = last || '';
    };
    let buf = '';
    const feed = (chunk) => { buf += chunk; let i; while ((i = buf.indexOf('\n')) >= 0) { onLine(buf.slice(0, i).replace(/\r$/, '')); buf = buf.slice(i + 1); } };
    p.stdout.on('data', feed); p.stderr.on('data', (c) => logFile.write(c));
    p.on('close', (code) => {
        jobs.delete(id); logFile.end();
        const cur = meta(id); if (!cur) return;
        if (code === 0) {
            cur.job = { cmd, state: 'done', progress: 1, text: 'Done', finished: new Date().toISOString() };
            if (cmd === 'inspect') {
                const cat = readJson(path.join(dir(id), 'catalog.json'), {});
                cur.status = 'linking';
                cur.stats = { elements: cat.elements, groups: (cat.groups || []).length, activities: (cat.activities || []).length, dataDate: cat.dataDate };
            } else {
                const s = readJson(path.join(dir(id), 'data', 'summary.json'), {});
                cur.status = 'ready'; cur.version = (cur.version || 0) + 1;
                cur.stats = { elements: s.elements, activities: s.activities, dataDate: s.dataDate, currentFinish: s.currentFinish,
                    baselineFinish: s.baselineFinish, slipDays: s.slipDays, unlinked: s.unlinked, status: s.status };
            }
        } else {
            cur.job = { cmd, state: 'error', progress: cur.job ? cur.job.progress : 0, text: last || `Stopped with code ${code}. See ${cmd}.log.` };
            cur.status = 'error';
        }
        save(id, cur);
        if (code === 0 && then) then();
    });
}

// ---------------------------------------------------------------- first run: the sample project
function ensureSample(force) {
    if (!force && list().length) return;
    if (list().some((m) => m.sample)) return;
    const need = ['plant_revA.ifc', 'plant.xer', 'plant_revB.ifc'].map((f) => path.join(SAMPLE, f));
    if (!need.every((f) => fs.existsSync(f))) return;
    const m = create('Sample waste-to-energy plant', { sample: true });
    const inp = path.join(dir(m.id), 'input');
    fs.copyFileSync(need[0], path.join(inp, 'model.ifc'));
    fs.copyFileSync(need[1], path.join(inp, 'schedule.xer'));
    fs.copyFileSync(need[2], path.join(inp, 'revision.ifc'));
    m.files = { model: { name: 'plant_revA.ifc', size: fs.statSync(need[0]).size }, schedule: { name: 'plant.xer', size: fs.statSync(need[1]).size },
        revision: { name: 'plant_revB.ifc', size: fs.statSync(need[2]).size } };
    save(m.id, m);
    writeJson(path.join(dir(m.id), 'links.json'), { groups: {}, rules: [] });
    run(m.id, 'inspect', () => run(m.id, 'build'));
}

// ---------------------------------------------------------------- routes
async function handle(req, res) {
    const url = new URL(req.url, 'http://127.0.0.1');
    if (!url.pathname.startsWith('/api/')) return false;
    const parts = url.pathname.split('/').filter(Boolean).slice(1).map(decodeURIComponent);
    const M = req.method;
    try {
        if (parts[0] !== 'projects') return send(res, 404, { error: 'Not found' }), true;
        if (parts.length === 2 && parts[1] === 'sample' && M === 'POST') {
            ensureSample(true);
            return send(res, 200, list()), true;
        }
        if (parts.length === 1) {
            if (M === 'GET') return send(res, 200, list()), true;
            if (M === 'POST') {
                const b = JSON.parse((await readBody(req)).toString() || '{}');
                if (!b.name || !String(b.name).trim()) return send(res, 400, { error: 'Give the project a name' }), true;
                return send(res, 201, create(String(b.name).trim(), { code: String(b.code || '').slice(0, 40), client: String(b.client || '').slice(0, 120) })), true;
            }
        }
        const id = parts[1];
        if (!validId(id) || !fs.existsSync(path.join(dir(id), 'project.json'))) return send(res, 404, { error: 'No such project' }), true;
        const sub = parts[2];
        if (!sub) {
            if (M === 'GET') return send(res, 200, meta(id)), true;
            if (M === 'PATCH') {
                const b = JSON.parse((await readBody(req)).toString() || '{}'); const m = meta(id);
                for (const k of ['name', 'code', 'client']) if (typeof b[k] === 'string') m[k] = b[k].trim().slice(0, 120);
                if (!m.name) return send(res, 400, { error: 'Give the project a name' }), true;
                if (Number.isInteger(b.thumbVersion)) m.thumbVersion = b.thumbVersion;
                return send(res, 200, save(id, m)), true;
            }
            if (M === 'DELETE') {
                if (jobs.has(id)) return send(res, 409, { error: 'Wait for the running job to finish' }), true;
                fs.rmSync(dir(id), { recursive: true, force: true });
                return send(res, 200, { ok: true }), true;
            }
        }
        if (sub === 'files' && M === 'PUT' && KINDS[parts[3]]) {
            const kind = parts[3];
            if (jobs.has(id)) return send(res, 409, { error: 'Wait for the running job to finish' }), true;
            req.socket.server.requestTimeout = 0;  // big models take a while on slow disks
            const size = +req.headers['content-length'] || 0;
            if (size > MAX_UPLOAD) return send(res, 413, { error: 'File is larger than 2 GB' }), true;
            const target = path.join(dir(id), 'input', KINDS[kind]);
            const tmp = target + '.part';
            await new Promise((ok, fail) => { const w = fs.createWriteStream(tmp); req.pipe(w); w.on('finish', ok); w.on('error', fail); req.on('error', fail); });
            const head = Buffer.alloc(64); const fd = fs.openSync(tmp, 'r'); fs.readSync(fd, head, 0, 64, 0); fs.closeSync(fd);
            const text = head.toString('latin1').replace(/^\uFEFF/, '').trimStart();
            const okSig = kind === 'schedule' ? text.startsWith('ERMHDR') : text.startsWith('ISO-10303-21');
            if (!okSig) {
                fs.rmSync(tmp, { force: true });
                return send(res, 400, { error: kind === 'schedule' ? 'That is not a Primavera XER export (it should start with ERMHDR).' : 'That is not an IFC file (it should start with ISO-10303-21). IFC-ZIP and IFCXML are not supported yet.' }), true;
            }
            fs.renameSync(tmp, target);
            const m = meta(id);
            m.files = m.files || {};
            let fname = KINDS[kind]; try { fname = decodeURIComponent(String(req.headers['x-filename'] || fname)); } catch { }
            m.files[kind] = { name: path.basename(fname).slice(0, 200), size: fs.statSync(target).size, uploaded: new Date().toISOString() };
            if (m.status === 'ready' || m.status === 'linking') m.status = 'changed';
            return send(res, 200, save(id, m)), true;
        }
        if (sub === 'files' && M === 'DELETE' && parts[3] === 'revision') {
            fs.rmSync(path.join(dir(id), 'input', KINDS.revision), { force: true });
            const m = meta(id); delete (m.files || {}).revision; if (m.status === 'ready') m.status = 'changed';
            return send(res, 200, save(id, m)), true;
        }
        if ((sub === 'inspect' || sub === 'build') && M === 'POST') {
            const m = meta(id);
            if (!m.files || !m.files.model || !m.files.schedule) return send(res, 400, { error: 'Add a model (IFC) and a schedule (XER) first' }), true;
            run(id, sub);
            return send(res, 202, meta(id)), true;
        }
        if (sub === 'catalog' && M === 'GET') {
            const c = readJson(path.join(dir(id), 'catalog.json'));
            return c ? send(res, 200, c) : send(res, 404, { error: 'Run the model check first' }), true;
        }
        if (sub === 'links') {
            const p = path.join(dir(id), 'links.json');
            if (M === 'GET') return send(res, 200, readJson(p, { groups: {}, rules: [] })), true;
            if (M === 'PUT') {
                const b = JSON.parse((await readBody(req, 8 << 20)).toString());
                const clean = { groups: {}, rules: [], ignoreModelLinks: !!b.ignoreModelLinks };
                for (const [k, v] of Object.entries(b.groups || {})) if (typeof v === 'string' && v) clean.groups[String(k).slice(0, 300)] = v.slice(0, 60);
                for (const r of (b.rules || []).slice(0, 500)) clean.rules.push({ field: String(r.field), op: String(r.op), value: String(r.value).slice(0, 120), activity: String(r.activity).slice(0, 60) });
                writeJson(p, clean);
                return send(res, 200, clean), true;
            }
        }
        if (sub === 'data' && M === 'GET') {
            const name = String(parts[3] || '').replace(/\.json$/, '');
            if (!DATA.has(name)) return send(res, 404, { error: 'Not found' }), true;
            const p = path.join(dir(id), 'data', name + '.json');
            if (!fs.existsSync(p)) return send(res, 404, { error: 'Not built yet' }), true;
            return send(res, 200, fs.readFileSync(p)), true;
        }
        if (sub === 'thumb') {
            const p = path.join(dir(id), 'thumb.jpg');
            if (M === 'GET') return fs.existsSync(p) ? send(res, 200, fs.readFileSync(p), 'image/jpeg') : send(res, 404, { error: 'No thumbnail' }), true;
            if (M === 'PUT') {
                const b = await readBody(req, 4 << 20);
                if (b[0] !== 0xff || b[1] !== 0xd8) return send(res, 400, { error: 'JPEG only' }), true;
                fs.writeFileSync(p, b); const m = meta(id); m.thumb = new Date().toISOString(); save(id, m); return send(res, 200, { ok: true }), true;
            }
        }
        if (sub === 'log' && M === 'GET') {
            const p = path.join(dir(id), `${parts[3] === 'inspect' ? 'inspect' : 'build'}.log`);
            return send(res, 200, fs.existsSync(p) ? fs.readFileSync(p, 'utf8').slice(-20000) : '', 'text/plain; charset=utf-8'), true;
        }
        send(res, 405, { error: 'Not allowed' });
    } catch (e) {
        if (!res.headersSent) send(res, 500, { error: e.message });
    }
    return true;
}

// a job interrupted by a restart is reported, not left "running" forever
for (const m of list()) if (m.job && m.job.state === 'running') { m.job.state = 'error'; m.job.text = 'Interrupted. Run it again.'; m.status = 'error'; save(m.id, m); }
ensureSample();
module.exports = { handle, ROOT };
