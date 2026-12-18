"""Compile an IFC model and a Primavera XER schedule into what the viewer needs.

    python compile.py inspect --project Projects/<id>     element groups + activities for the linking screen
    python compile.py build   --project Projects/<id>     viewer/scene.bin, viewer/model.json, data/*.json
    python compile.py --ifc a.ifc --xer s.xer [--compare b.ifc]   (legacy: writes the built-in sample)

A project folder holds project.json, input/model.ifc, input/schedule.xer, optional input/revision.ifc, links.json.

Works with any IFC2x3/IFC4 file and any P6 XER export:
  - element id: Sitecast_4D.ElementId, else Tag, else GlobalId
  - activity link: Sitecast_4D.ActivityId, else a row in --map (CSV: element id or GlobalId, activity code)
  - area: name of the containing building or storey
Outputs:
  Game/Content/Sitecast/scene.bin    triangle meshes per element (Unreal centimetres, left-handed)
  Game/Content/Sitecast/model.json   element table + activity table for the renderer
  Web/www/data/*.json                elements, schedule, health checks, revision changes, summary
"""
import argparse, csv, re, hashlib, json, math, os, struct, sys, time
from collections import Counter, defaultdict
from datetime import datetime, date
import numpy as np
import ifcopenshell, ifcopenshell.geom, ifcopenshell.util.element as uel
from xerparser import Xer
from sched import Calendar, cpm, health

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
GAME = os.path.join(ROOT, 'Game', 'Content', 'SitecastData')
WEB = os.path.join(ROOT, 'Web', 'www', 'data')

DISC_BY_CLASS = {'IfcPile': 'Civil', 'IfcFooting': 'Civil', 'IfcWall': 'Civil', 'IfcSlab': 'Civil', 'IfcCivilElement': 'Civil',
                 'IfcColumn': 'Structural steel', 'IfcBeam': 'Structural steel', 'IfcMember': 'Structural steel',
                 'IfcPipeSegment': 'Piping', 'IfcDuctSegment': 'Mechanical', 'IfcPlate': 'Architectural', 'IfcRoof': 'Architectural'}


def log(*a):
    print(*a, flush=True)


def element_key(el):
    ps = uel.get_psets(el).get('Sitecast_4D', {})
    return ps.get('ElementId') or el.Tag or el.GlobalId, ps


def placement(el):
    """(area code, area name, level) from the spatial structure: building -> area, storey -> level."""
    c = uel.get_container(el)
    level, b = '', c
    if c is not None and c.is_a('IfcBuildingStorey'):
        level = c.Name or c.LongName or ''
        b = uel.get_aggregate(c)
    if b is None or not b.is_a('IfcBuilding'):
        b = c if c is not None and c.is_a('IfcBuilding') else None
    if b is None:
        return 'MODEL', 'Model', level
    code = b.Description or b.Name or 'B'
    return code, (b.Name or code), level


def material_name(el):
    try:
        m = uel.get_material(el)
        if m is None: return ''
        if m.is_a('IfcMaterial'): return m.Name or ''
        for attr in ('ForLayerSet', 'ForProfileSet'):
            if getattr(m, attr, None) is not None: m = getattr(m, attr)
        for coll in ('MaterialLayers', 'MaterialProfiles', 'MaterialConstituents', 'Materials'):
            items = getattr(m, coll, None) or []
            for it in items:
                mm = getattr(it, 'Material', it)
                if mm is not None and getattr(mm, 'Name', None): return mm.Name
    except Exception:
        pass
    return ''


def meta(el):
    key, ps = element_key(el)
    code, aname, level = placement(el)
    return dict(id=key, guid=el.GlobalId, name=el.Name or key, cls=el.is_a(), area=ps.get('Area') or code, area_name=aname,
                disc=ps.get('Discipline') or DISC_BY_CLASS.get(el.is_a(), 'General'), level=ps.get('Level') or level,
                mat=ps.get('Material') or material_name(el), weight=ps.get('WeightTonnes') or 0, act=ps.get('ActivityId'))


def geometry(path, want_hash=False, progress=None):
    """Triangulate every product in world coordinates. Returns {key: dict(meta..., verts, faces, colour)}."""
    f = ifcopenshell.open(path)
    s = ifcopenshell.geom.settings()
    for k, v in (('use-world-coords', True), ('weld-vertices', False)):
        try: s.set(k, v)
        except Exception: pass
    it = ifcopenshell.geom.iterator(s, f, max(1, os.cpu_count() - 2))
    out = {}
    total = max(1, len(f.by_type('IfcProduct')))
    if it.initialize():
        while True:
            if progress and len(out) % 250 == 0: progress(len(out) / total)
            sh = it.get()
            el = f.by_id(sh.id)
            key = element_key(el)[0]
            g = sh.geometry
            v = np.asarray(g.verts, np.float32).reshape(-1, 3)
            t = np.asarray(g.faces, np.int32).reshape(-1, 3)
            col = None
            if len(g.materials):
                m = g.materials[0]
                try: col = list(m.diffuse.components) if hasattr(m.diffuse, 'components') else list(m.diffuse)
                except Exception: col = None
            out[key] = dict(meta(el), colour=col, verts=v, faces=t)
            if want_hash:
                out[key]['hash'] = hashlib.md5(np.round(v, 3).tobytes()).hexdigest()
            if not it.next():
                break
    return f, out


def read_xer(path):
    x = Xer.reader(path)
    p = max(x.projects.values(), key=lambda q: len(q.tasks))
    dd = p.data_date.date()
    cals = list(x.calendars.values())
    used = Counter(getattr(t.calendar, 'uid', None) for t in p.tasks)
    cal0 = max(cals, key=lambda c: used.get(getattr(c, 'uid', None), 0))
    hol = [h.date() if isinstance(h, datetime) else h for h in getattr(cal0, 'holidays', [])]
    workdays = [i for i, d in enumerate(('Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'))
                if any(getattr(w, 'week_day', None) == d and getattr(w, 'hours', 8) for w in getattr(cal0, 'work_week', {}).values())] or [0, 1, 2, 3, 4, 5]
    start = min(t.target_start_date for t in p.tasks).date()
    cal = Calendar(start, workdays, hol)
    acts, by_id = {}, {}
    for t in p.tasks:
        hrs = (t.target_drtn_hr_cnt or 0)
        acts[t.task_code] = dict(code=t.task_code, name=t.name, wbs=t.wbs.name if t.wbs else '', wbs_code=t.wbs.code if t.wbs else '',
                                 dur=round(hrs / 8), rem=round((t.remain_drtn_hr_cnt or 0) / 8),
                                 status={'TK_Complete': 'complete', 'TK_Active': 'active'}.get(str(t.status.name if hasattr(t.status, 'name') else t.status), None),
                                 raw_status=str(t.status), pct=float(t.phys_complete_pct or 0),
                                 bs=t.target_start_date.date(), bf=t.target_end_date.date(),
                                 as_=t.act_start_date.date() if t.act_start_date else None, af=t.act_end_date.date() if t.act_end_date else None,
                                 cons=t.cstr_date.date() if t.cstr_date and t.cstr_type else None,
                                 xer_tf=None if t.total_float_hr_cnt is None else round(t.total_float_hr_cnt / 8),
                                 mile=t.type.name.endswith('Mile') if hasattr(t.type, 'name') else 'Mile' in str(t.type))
        by_id[t.uid] = t.task_code
    for a in acts.values():  # status from actual dates, independent of enum naming
        a['status'] = 'complete' if a['af'] else 'active' if a['as_'] else 'planned'
    rels = []
    for r in p.relationships:
        rels.append((r.predecessor.task_code, r.successor.task_code, str(r.link)[-2:], int(r.lag or 0)))
    return p, dd, cal, acts, rels


SAMPLE_AREAS = {'SITE': 'Site and roads', 'TH': 'Tipping hall', 'BK': 'Waste bunker', 'BH': 'Boiler house', 'FGT': 'Flue gas treatment',
                'ST': 'Stack', 'TG': 'Turbine hall', 'ACC': 'Air-cooled condenser', 'PR': 'Main pipe rack', 'ADM': 'Control and admin building', 'EL': 'Electrical yard'}
METAL_WORDS = ('steel', 'grating', 'pipe', 'metal', 'alumin', 'iron', 's355', 's275')


def is_metal(e):
    m = (e.get('mat') or '').lower()
    return any(w in m for w in METAL_WORDS) or e['cls'] in ('IfcBeam', 'IfcColumn', 'IfcMember', 'IfcPipeSegment', 'IfcPipeFitting', 'IfcDuctSegment')


def step(frac, text):
    """Progress line the app server reads: PROGRESS <0..1> <text>"""
    print(f'PROGRESS {frac:.3f} {text}', flush=True)


def group_key(e):
    return f"{e['area']}|{e['level']}|{e['cls']}"


def apply_links(elements, links, acts):
    """Link precedence: per-group choice > model property (ActivityId) > rules (first match)."""
    groups = links.get('groups', {})
    rules = links.get('rules', [])
    for e in elements:
        g = groups.get(group_key(e))
        if g and g in acts:  # what the user picked wins
            e['act'] = g; e['link'] = 'group'; continue
        if e['act'] and e['act'] in acts and not links.get('ignoreModelLinks'):
            e['link'] = 'model'; continue
        e['act'] = None; e['link'] = None
        for r in rules:
            v = str(e.get(r.get('field', 'name')) or '').lower(); t = str(r.get('value', '')).lower()
            op = r.get('op', 'contains')
            hit = v == t if op == 'equals' else v.startswith(t) if op == 'starts' else t in v
            if hit and r.get('activity') in acts:
                e['act'] = r['activity']; e['link'] = 'rule'; break


CLASS_WORDS = {'IfcColumn': 'steel column frame structure leg support', 'IfcFan': 'fan', 'IfcHeatExchanger': 'bundle exchanger tube',
               'IfcCableCarrierSegment': 'tray cable', 'IfcDuctSegment': 'duct', 'IfcTransformer': 'transformer', 'IfcTank': 'tank vessel',
               'IfcPump': 'pump', 'IfcBoiler': 'boiler module', 'IfcBeam': 'steel beam frame structure', 'IfcMember': 'steel brace frame structure',
               'IfcFooting': 'foundation footing concrete', 'IfcPile': 'pile piling', 'IfcWall': 'wall concrete', 'IfcSlab': 'slab platform floor concrete',
               'IfcRoof': 'roof cladding', 'IfcPlate': 'cladding roof plate facade', 'IfcPipeSegment': 'pipe piping', 'IfcCivilElement': 'road earthworks civil',
               'IfcStair': 'stair', 'IfcRailing': 'railing', 'IfcDoor': 'door fitout', 'IfcWindow': 'window facade', 'IfcCovering': 'finishes covering'}


def words(t):
    out = set()
    for w in re.findall(r'[a-z0-9]+', str(t).lower()):
        if len(w) > 3 and w.endswith('s'): w = w[:-1]  # foundations -> foundation
        if len(w) > 1: out.add(w)
    return out


def elevation(level):
    m = re.search(r'-?\d+(?:\.\d+)?', str(level))
    return float(m.group()) if m else (-1e6 if 'found' in str(level).lower() else 0.0)


def suggest_all(groups, acts):
    """Best activity per element group by word overlap (area, element type, level), as a starting point the user reviews.
    When the best match is a numbered series (steel tier 1..6), levels are spread over the series in elevation order."""
    cand = {c: words(a['name']) | words(a['wbs']) | words(c.replace('-', ' ')) for c, a in acts.items() if not a['mile']}
    series_rank = defaultdict(list)
    for g in groups: series_rank[(g['area'], g['cls'])].append(g['level'])
    for k in series_rank: series_rank[k] = sorted(set(series_rank[k]), key=elevation)
    for g in groups:
        want_area = words(g['areaName']) | words(g['area'])
        want_kind = words(CLASS_WORDS.get(g['cls'], g['cls'][3:])) | words(g['level'])
        scored = []
        for code, have in cand.items():
            ar, kd = len(want_area & have), len(want_kind & have)
            if ar == 0: continue
            scored.append((2.0 * ar + 1.5 * kd + (0.5 if kd else 0), code))
        if not scored:
            g['suggested'] = None; continue
        top = max(x for x, _ in scored)
        best = [c for x, c in scored if x == top]
        num = lambda c: re.search(r'(\d+)\s*$', acts[c]['name'])
        series = sorted((c for c in best if num(c)), key=lambda c: int(num(c).group(1)))
        if len(series) > 1:
            levels = series_rank[(g['area'], g['cls'])]
            r = levels.index(g['level']); n = len(levels)
            i = 0 if n == 1 else round(r * (len(series) - 1) / (n - 1)) if n > len(series) else min(r, len(series) - 1)
            g['suggested'] = series[i]
        else:
            g['suggested'] = best[0] if top >= 3 else None


def inspect(project):
    """Fast pass (no triangulation): element groups and activities for the linking screen."""
    inp = os.path.join(project, 'input')
    step(0.05, 'Reading schedule')
    proj, dd, cal, acts, rels = read_xer(os.path.join(inp, 'schedule.xer'))
    step(0.3, 'Reading model')
    f = ifcopenshell.open(os.path.join(inp, 'model.ifc'))
    links = load_json(os.path.join(project, 'links.json'), {})
    els = [meta(el) for el in f.by_type('IfcProduct') if el.Representation is not None and not el.is_a('IfcSpatialElement') and not el.is_a('IfcOpeningElement')]
    apply_links(els, dict(links, groups={}, rules=[]), acts)
    G = {}
    for e in els:
        k = group_key(e)
        g = G.setdefault(k, dict(key=k, area=e['area'], areaName=e['area_name'], level=e['level'], cls=e['cls'], disc=e['disc'], count=0, model=0, modelActs=Counter()))
        g['count'] += 1
        if e['link'] == 'model': g['model'] += 1; g['modelActs'][e['act']] += 1
    groups = []
    for g in sorted(G.values(), key=lambda g: (g['areaName'], g['level'], g['cls'])):
        g['modelAct'] = g['modelActs'].most_common(1)[0][0] if g['modelActs'] else None
        g['modelActs'] = len(g.pop('modelActs'))
        groups.append(g)
    suggest_all(groups, acts)
    cat = dict(schema=proj.short_name, projectName=proj.name, dataDate=str(dd), elements=len(els), groups=groups,
               activities=[dict(code=c, name=a['name'], wbs=a['wbs'], mile=a['mile'], bs=str(a['bs']), bf=str(a['bf'])) for c, a in acts.items()],
               schema_ok=True, ifcSchema=f.schema, relationships=len(rels))
    json.dump(cat, open(os.path.join(project, 'catalog.json'), 'w', encoding='utf8'), ensure_ascii=False)
    step(1.0, 'Ready to link')
    log(f'inspect: {len(els)} elements in {len(groups)} groups, {sum(g["model"] for g in groups)} linked by the model, {len(acts)} activities')


def load_json(path, default):
    try:
        with open(path, encoding='utf8') as fh: return json.load(fh)
    except (OSError, ValueError):
        return default


def build(ifc, xer, compare, links, game_dir, web_dir, name=None):
    t0 = time.time()
    os.makedirs(game_dir, exist_ok=True); os.makedirs(web_dir, exist_ok=True)
    log('reading schedule', xer); step(0.03, 'Reading schedule')
    proj, dd, cal, acts, rels = read_xer(xer)
    # lag units: xerparser gives lag in hours
    log(f'  {len(acts)} activities, {len(rels)} relationships, data date {dd}')

    log('triangulating', ifc); step(0.08, 'Converting the 3D model')
    _, G = geometry(ifc, want_hash=bool(compare), progress=lambda f: step(0.08 + 0.6 * f, 'Converting the 3D model'))
    log(f'  {len(G)} elements in {time.time() - t0:.1f}s')

    apply_links(G.values(), links or {}, acts)
    unlinked = [k for k, e in G.items() if not e['act'] or e['act'] not in acts]

    # ---------------- reschedule from the data date with our own CPM (the forecast, not P6's stored dates)
    fixed, durs, cons = {}, {}, {}
    ddi = cal.idx(dd)
    for c, x in acts.items():
        durs[c] = x['rem'] if x['status'] == 'planned' else x['dur']
        if x['cons']: cons[c] = x['cons']
        if x['status'] == 'complete':
            s = cal.idx(x['as_']); fixed[c] = (s, cal.idx(x['af']) + (0 if x['mile'] and x['dur'] == 0 else 1))
        elif x['status'] == 'active':
            s = cal.idx(x['as_']); fixed[c] = (s, max(ddi, s) + x['rem'])
    cur, end = cpm(durs, rels, cal, cons, fixed=fixed, floor=ddi)
    base, bend = cpm(durs, rels, cal, {c: x['bs'] for c, x in acts.items() if x['cons']})
    agree = sum(1 for c, x in acts.items() if x['xer_tf'] is not None and abs(x['xer_tf'] - cur[c]['tf']) <= 1)
    log(f'  CPM: finish {cal.date(end - 1)} (baseline {cal.date(bend - 1)}), float matches P6 file for {agree}/{len(acts)}')

    succ, pred = defaultdict(list), defaultdict(list)
    for p_, s_, t_, lag in rels:
        succ[p_].append(dict(code=s_, type=t_, lag=lag)); pred[s_].append(dict(code=p_, type=t_, lag=lag))
    nel, wt = Counter(), Counter()
    for e in G.values():
        if e['act'] in acts: nel[e['act']] += 1; wt[e['act']] += float(e['weight'] or 0)

    codes = list(acts)
    act_index = {c: i for i, c in enumerate(codes)}
    schedule = []
    for c in codes:
        x, r = acts[c], cur[c]
        cs = cal.date(r['es']); cf = cal.finish(r['es'], r['ef'] - r['es'])
        if x['as_']: cs = x['as_']
        if x['af']: cf = x['af']
        schedule.append(dict(code=c, name=x['name'], wbs=x['wbs'], wbs_code=x['wbs_code'], dur=x['dur'], mile=x['mile'],
                             bs=str(x['bs']), bf=str(x['bf']), cs=str(cs), cf=str(cf), status=x['status'],
                             pct=round(x['pct']), tf=r['tf'], ff=r['ff'], crit=r['tf'] <= 0 and x['status'] != 'complete',
                             var=(cf - x['bf']).days, elements=nel[c], tonnes=round(wt[c], 1),
                             pred=pred[c], succ=succ[c], cons=str(x['cons']) if x['cons'] else None))
    info = {c: dict(name=acts[c]['name'], dur=acts[c]['dur'], constraint=acts[c]['cons'], status=acts[c]['status']) for c in codes}
    checks = health(durs, rels, cur, info, cal, dd)

    # ---------------- revision compare
    changes = []
    if compare:
        log('comparing with', compare); step(0.72, 'Comparing revisions')
        _, G2 = geometry(compare, want_hash=True)
        apply_links(G2.values(), links or {}, acts)
        for k in sorted(set(G) | set(G2)):
            if k not in G2: changes.append(dict(id=k, change='removed', name=G[k]['name'], area=G[k]['area']))
            elif k not in G: changes.append(dict(id=k, change='added', name=G2[k]['name'], area=G2[k]['area']))
            elif G[k]['hash'] != G2[k]['hash']: changes.append(dict(id=k, change='changed', name=G[k]['name'], area=G[k]['area']))
        for c in changes:  # added elements are drawn from revision B
            if c['change'] == 'added': G[c['id']] = dict(G2[c['id']], added=True)
        log(f'  {Counter(c["change"] for c in changes)}')
    change_of = {c['id']: c['change'] for c in changes}

    # ---------------- scene.bin for Unreal: flat-shaded triangles, metres -> centimetres, y flipped
    keys = list(G)
    areas = sorted({G[k]['area'] for k in keys}); discs = sorted({G[k]['disc'] for k in keys})
    mats = sorted({G[k]['mat'] or G[k]['cls'] for k in keys})
    vbuf, nbuf, recs = [], [], []
    first = 0
    lo = np.array([1e9] * 3); hi = -lo
    for k in keys:
        e = G[k]
        v, t = e['verts'], e['faces']
        tri = v[t]  # (n,3,3)
        nrm = np.cross(tri[:, 1] - tri[:, 0], tri[:, 2] - tri[:, 0])
        ln = np.linalg.norm(nrm, axis=1, keepdims=True); ln[ln == 0] = 1; nrm = nrm / ln
        # winding stays as authored: the y mirror and Unreal's left-handed front-face rule cancel out
        p = tri.reshape(-1, 3) * np.array([100, -100, 100], np.float32)
        n = np.repeat(nrm * np.array([1, -1, 1], np.float32), 3, axis=0)
        vbuf.append(p.astype(np.float32)); nbuf.append(n.astype(np.float32))
        lo = np.minimum(lo, p.min(0)); hi = np.maximum(hi, p.max(0))
        recs.append((first, len(p)))
        e['box'] = [*map(float, p.min(0)), *map(float, p.max(0))]
        first += len(p)
    if not keys: raise SystemExit('The model has no elements with geometry.')
    V = np.concatenate(vbuf); N = np.concatenate(nbuf)
    step(0.9, 'Writing viewer data')
    with open(os.path.join(game_dir, 'scene.bin'), 'wb') as fh:
        fh.write(b'SCN1'); fh.write(struct.pack('<II', len(keys), len(V)))
        for (s, c) in recs: fh.write(struct.pack('<II', s, c))
        fh.write(V.tobytes()); fh.write(N.tobytes())

    def colour(e):
        c = e['colour']
        return [round(float(x), 3) for x in c[:3]] if c else [0.7, 0.7, 0.7]
    elems = [dict(i=i, id=k, name=G[k]['name'], cls=G[k]['cls'], area=G[k]['area'], disc=G[k]['disc'], level=G[k]['level'],
                  mat=G[k]['mat'], t=round(float(G[k]['weight'] or 0), 2), act=G[k]['act'] if G[k]['act'] in acts else None,
                  rev=change_of.get(k), col=colour(G[k]), box=[round(x, 1) for x in G[k]['box']]) for i, k in enumerate(keys)]
    model = dict(elements=[dict(a=act_index.get(e['act'], -1), c=e['col'], r={'added': 1, 'removed': 2, 'changed': 3}.get(e['rev'], 0),
                                d=discs.index(e['disc']), ar=areas.index(e['area']), b=e['box'], m=1 if is_metal(e) else 0) for e in elems],
                 activities=[dict(code=s['code'], bs=s['bs'], bf=s['bf'], cs=s['cs'], cf=s['cf'], crit=s['crit'], status=s['status']) for s in schedule],
                 discs=discs, areas=areas, bounds=[*map(float, lo), *map(float, hi)], dataDate=str(dd))
    json.dump(model, open(os.path.join(game_dir, 'model.json'), 'w'), separators=(',', ':'))

    area_names = {}
    for e in G.values(): area_names.setdefault(e['area'], e.get('area_name') or e['area'])
    for code, nm in SAMPLE_AREAS.items(): area_names[code] = area_names.get(code) if area_names.get(code) not in (None, code) else nm
    summary = dict(project=proj.short_name, name=name or proj.name or proj.short_name, dataDate=str(dd),
                   start=str(min(x['bs'] for x in acts.values())), baselineFinish=str(max(x['bf'] for x in acts.values())), currentFinish=str(cal.date(end - 1)),
                   slipDays=(cal.date(end - 1) - max(x['bf'] for x in acts.values())).days, elements=len(elems), activities=len(acts), relationships=len(rels),
                   tonnes=round(sum(e['t'] for e in elems)), unlinked=len(unlinked), floatAgreement=[agree, len(acts)],
                   areas=[dict(code=c, name=area_names.get(c, c), elements=sum(1 for e in elems if e['area'] == c)) for c in areas],
                   discs=[dict(name=d, elements=sum(1 for e in elems if e['disc'] == d)) for d in discs],
                   triangles=int(len(V) / 3), status=dict(Counter(s['status'] for s in schedule)), revision=bool(compare))
    dump = lambda name, obj: json.dump(obj, open(os.path.join(web_dir, name), 'w', encoding='utf8'), ensure_ascii=False, separators=(',', ':'))
    dump('elements.json', elems); dump('schedule.json', schedule); dump('health.json', checks)
    dump('changes.json', changes); dump('summary.json', summary)
    log(f'done: {len(elems)} elements, {len(V) // 3:,} triangles, {len(unlinked)} unlinked, {time.time() - t0:.1f}s')
    log(json.dumps({k: summary[k] for k in ('baselineFinish', 'currentFinish', 'slipDays', 'status', 'floatAgreement')}))
    log('health:', ', '.join(f"{c['name']} {'ok' if c['ok'] else 'FAIL'} ({c['value']})" for c in checks))
    step(1.0, 'Ready')
    return summary


def main():
    if len(sys.argv) > 1 and sys.argv[1] in ('inspect', 'build'):
        ap = argparse.ArgumentParser(); ap.add_argument('cmd'); ap.add_argument('--project', required=True)
        a = ap.parse_args()
        pr = os.path.abspath(a.project); inp = os.path.join(pr, 'input')
        if a.cmd == 'inspect':
            inspect(pr); return
        meta_ = load_json(os.path.join(pr, 'project.json'), {})
        rev = os.path.join(inp, 'revision.ifc')
        build(os.path.join(inp, 'model.ifc'), os.path.join(inp, 'schedule.xer'), rev if os.path.exists(rev) else None,
              load_json(os.path.join(pr, 'links.json'), {}), os.path.join(pr, 'viewer'), os.path.join(pr, 'data'), meta_.get('name'))
        return
    ap = argparse.ArgumentParser()
    ap.add_argument('--ifc', required=True); ap.add_argument('--xer', required=True); ap.add_argument('--compare')
    a = ap.parse_args()
    build(a.ifc, a.xer, a.compare, {}, GAME, WEB, 'Sample waste-to-energy plant')


if __name__ == '__main__':
    try:
        main()
    except SystemExit:
        raise
    except Exception as ex:  # one readable line for the app, full trace for the log
        import traceback; traceback.print_exc()
        print(f'ERROR {type(ex).__name__}: {ex}', flush=True); sys.exit(1)
