"""Generate a synthetic, generic waste-to-energy plant and its construction schedule.

Outputs (Data/out):
  plant_revA.ifc   IFC4 model, revision A (geometry, spatial structure, colours, Sitecast_4D property set)
  plant_revB.ifc   revision B with deliberate design changes (moved, resized, added, removed elements)
  plant.xer        Primavera P6 XER schedule: calendar, WBS, activities, logic, baseline (target) dates,
                   actuals and forecast up to the data date

Everything here is invented. The layout follows the usual order of a grate-fired plant
(tipping hall, bunker, boiler, flue gas treatment, stack, turbine hall, air-cooled condenser),
but no real plant, drawing or project is used.
"""
import math, random, time, uuid, os
from datetime import date, datetime, timedelta
import numpy as np
import ifcopenshell, ifcopenshell.guid
import ifcopenshell.api.root, ifcopenshell.api.unit, ifcopenshell.api.context, ifcopenshell.api.aggregate, ifcopenshell.api.pset
from sched import Calendar, cpm

random.seed(7)
OUT = os.path.join(os.path.dirname(__file__), 'out')
os.makedirs(OUT, exist_ok=True)

START = date(2026, 5, 4)
DATA_DATE = date(2026, 12, 18)
HOLIDAYS = [date(2026, 4, 2), date(2026, 4, 3), date(2026, 5, 1), date(2026, 12, 24), date(2026, 12, 25), date(2026, 12, 31),
            date(2027, 1, 1), date(2027, 2, 6), date(2027, 2, 8), date(2027, 4, 1), date(2027, 4, 2), date(2027, 5, 1),
            date(2027, 12, 24), date(2027, 12, 25), date(2027, 12, 31), date(2028, 1, 1)]
CAL = Calendar(START, holidays=HOLIDAYS)

AREAS = {  # code: name
    'SITE': 'Site and roads', 'TH': 'Tipping hall', 'BK': 'Waste bunker', 'BH': 'Boiler house',
    'FGT': 'Flue gas treatment', 'ST': 'Stack', 'TG': 'Turbine hall', 'ACC': 'Air-cooled condenser',
    'PR': 'Main pipe rack', 'ADM': 'Control and admin building', 'EL': 'Electrical yard',
}
MATERIALS = {  # name: (rgb, density t/m3 or None for explicit)
    'Concrete': ((0.66, 0.65, 0.62), 2.4), 'Steel': ((0.42, 0.47, 0.53), 7.85), 'Grating': ((0.55, 0.57, 0.58), 1.2),
    'Equipment': ((0.86, 0.87, 0.88), 1.0), 'Boiler': ((0.80, 0.33, 0.22), 1.5), 'Pipe': ((0.80, 0.66, 0.30), 2.0),
    'Cladding': ((0.83, 0.86, 0.88), 0.3), 'Asphalt': ((0.25, 0.26, 0.28), 2.3), 'Insulation': ((0.88, 0.89, 0.90), 0.4),
    'Electrical': ((0.30, 0.42, 0.36), 2.0),
}

E = []  # elements: dict(id, name, cls, area, disc, level, mat, shape, origin, axis, ref, prof, depth, act, weight)
_count = {}


def _id(area, kind):
    k = (area, kind); _count[k] = _count.get(k, 0) + 1
    return f'{area}-{kind}-{_count[k]:04d}'


def _unit(v):
    v = np.asarray(v, float); n = np.linalg.norm(v); return v / n


def add(area, disc, cls, mat, shape, origin, axis, ref, prof, depth, act, level='', name='', kind='E', weight=None):
    eid = _id(area, kind)
    if weight is None:
        dens = MATERIALS[mat][1]
        if shape == 'box': vol = prof[0] * prof[1] * depth
        else: vol = math.pi * prof[0] ** 2 * depth
        if mat == 'Steel' and cls in ('IfcColumn', 'IfcBeam', 'IfcMember'):
            vol *= 0.11  # rolled or built-up section, not a solid bar
        if mat in ('Equipment', 'Boiler', 'Pipe', 'Insulation') and shape == 'cyl':
            vol *= 0.12  # shell, not solid
        weight = vol * dens
    E.append(dict(id=eid, name=name or eid, cls=cls, area=area, disc=disc, level=level, mat=mat, shape=shape,
                  origin=list(map(float, origin)), axis=list(map(float, _unit(axis))), ref=list(map(float, _unit(ref))),
                  prof=list(map(float, prof)), depth=float(depth), act=act, weight=round(float(weight), 2)))
    return eid


def box(area, disc, cls, mat, cx, cy, z0, sx, sy, sz, act, level='', name='', kind='E', weight=None):
    return add(area, disc, cls, mat, 'box', (cx, cy, z0), (0, 0, 1), (1, 0, 0), (sx, sy), sz, act, level, name, kind, weight)


def member(area, cls, p1, p2, w, h, act, level='', kind='M', mat='Steel', disc='Structural steel'):
    p1, p2 = np.asarray(p1, float), np.asarray(p2, float)
    ax = _unit(p2 - p1)
    ref = np.array([1.0, 0, 0]) if abs(ax[2]) > 0.95 else _unit(np.cross([0, 0, 1], ax))
    ref = _unit(ref - ax * np.dot(ref, ax))
    return add(area, disc, cls, mat, 'box', p1, ax, ref, (w, h), np.linalg.norm(p2 - p1), act, level, kind=kind)


def cyl(area, disc, cls, mat, p, axis, r, length, act, level='', name='', kind='EQ', weight=None):
    axis = _unit(axis)
    ref = np.array([1.0, 0, 0]) if abs(axis[2]) > 0.95 else _unit(np.cross([0, 0, 1], axis))
    return add(area, disc, cls, mat, 'cyl', p, axis, ref, (r,), length, act, level, name, kind, weight)


# ------------------------------------------------------------------ geometry helpers per structure type
def footings(area, xs, ys, act, size=2.4, depth=1.6):
    for x in xs:
        for y in ys:
            box(area, 'Civil', 'IfcFooting', 'Concrete', x, y, -depth, size, size, depth, act, 'Foundation', kind='F')
            o = size / 2 - 0.45
            for dx, dy in ((-o, -o), (o, -o), (-o, o), (o, o)):
                cyl(area, 'Civil', 'IfcPile', 'Concrete', (x + dx, y + dy, -depth - 14), (0, 0, 1), 0.3, 14, f'{area}-PILE', 'Piles', kind='PL')


def frame(area, xs, ys, levels, tier_act, col=(0.5, 0.5), beam=(0.3, 0.6), brace_every=2, perimeter_only_brace=True, level_names=None, secondary=False):
    """steel frame: column segments and beams per tier, vertical bracing on perimeter bays"""
    for t in range(len(levels) - 1):
        z0, z1, act = levels[t], levels[t + 1], tier_act(t)
        lv = level_names[t + 1] if level_names else f'+{z1:g}'
        for x in xs:
            for y in ys:
                member(area, 'IfcColumn', (x, y, z0), (x, y, z1), *col, act, lv, kind='C')
        for y in ys:
            for a, b in zip(xs, xs[1:]):
                member(area, 'IfcBeam', (a, y, z1), (b, y, z1), *beam, act, lv, kind='B')
        for x in xs:
            for a, b in zip(ys, ys[1:]):
                member(area, 'IfcBeam', (x, a, z1), (x, b, z1), *beam, act, lv, kind='B')
        if secondary:
            for a, b in zip(ys, ys[1:]):
                for c, d in zip(xs, xs[1:]):
                    member(area, 'IfcBeam', (c, (a + b) / 2, z1), (d, (a + b) / 2, z1), 0.2, 0.45, act, lv, kind='SB')
        # X bracing in every other perimeter bay
        for i, (a, b) in enumerate(zip(xs, xs[1:])):
            if i % brace_every == 0:
                for y in (ys[0], ys[-1]):
                    member(area, 'IfcMember', (a, y, z0), (b, y, z1), 0.22, 0.22, act, lv, kind='X')
                    member(area, 'IfcMember', (b, y, z0), (a, y, z1), 0.22, 0.22, act, lv, kind='X')
        for i, (a, b) in enumerate(zip(ys, ys[1:])):
            if i % brace_every == 0:
                for x in (xs[0], xs[-1]):
                    member(area, 'IfcMember', (x, a, z0), (x, b, z1), 0.22, 0.22, act, lv, kind='X')
                    member(area, 'IfcMember', (x, b, z0), (x, a, z1), 0.22, 0.22, act, lv, kind='X')


def grating(area, xs, ys, z, act, level, skip=None):
    for a, b in zip(xs, xs[1:]):
        for c, d in zip(ys, ys[1:]):
            if skip and skip((a + b) / 2, (c + d) / 2): continue
            box(area, 'Structural steel', 'IfcSlab', 'Grating', (a + b) / 2, (c + d) / 2, z + 0.3, b - a - 0.05, d - c - 0.05, 0.06, act, level, kind='G')


def cladding(area, xs, ys, z0, z1, act, gap=lambda side, i: False):
    for i, (a, b) in enumerate(zip(xs, xs[1:])):
        for side, y in (('S', ys[0] - 0.35), ('N', ys[-1] + 0.35)):
            if gap(side, i): continue
            box(area, 'Architectural', 'IfcPlate', 'Cladding', (a + b) / 2, y, z0, b - a - 0.04, 0.12, z1 - z0, act, kind='W')
    for i, (a, b) in enumerate(zip(ys, ys[1:])):
        for side, x in (('W', xs[0] - 0.35), ('E', xs[-1] + 0.35)):
            if gap(side, i): continue
            box(area, 'Architectural', 'IfcPlate', 'Cladding', x, (a + b) / 2, z0, 0.12, b - a - 0.04, z1 - z0, act, kind='W')


def roof(area, xs, ys, z, act):
    for a, b in zip(xs, xs[1:]):
        box(area, 'Architectural', 'IfcRoof', 'Cladding', (a + b) / 2, (ys[0] + ys[-1]) / 2, z + 0.6, b - a - 0.04, ys[-1] - ys[0] + 1.2, 0.15, act, kind='R')


def rng(a, b, step):
    n = int(round((b - a) / step)); return [a + i * step for i in range(n + 1)]


# ------------------------------------------------------------------ the plant
def build(rev='A'):
    E.clear(); _count.clear()
    # SITE roads: ring road
    for (cx, cy, sx, sy) in [(-10, -32, 200, 8), (-10, 72, 200, 8), (-106, 20, 8, 112), (86, 20, 8, 112), (-60, 20, 8, 30)]:
        box('SITE', 'Civil', 'IfcCivilElement', 'Asphalt', cx, cy, -0.2, sx, sy, 0.25, 'SITE-ROAD', 'Grade', kind='RD')

    # TIPPING HALL: portal frame 60 x 30, 14 m eaves
    xs, ys = rng(-95, -41, 6), [-15, 15]
    footings('TH', xs, ys, 'TH-FDN')
    box('TH', 'Civil', 'IfcSlab', 'Concrete', -68, 0, -0.3, 54, 30, 0.3, 'TH-FDN', 'Grade', kind='S')
    frame('TH', xs, ys, [0, 14], lambda t: 'TH-STL', col=(0.6, 0.4), beam=(0.4, 0.9), brace_every=3)
    for x in xs:
        member('TH', 'IfcBeam', (x, -15, 14), (x, 0, 16.5), 0.35, 0.8, 'TH-STL', '+14', kind='RF')
        member('TH', 'IfcBeam', (x, 15, 14), (x, 0, 16.5), 0.35, 0.8, 'TH-STL', '+14', kind='RF')
    cladding('TH', xs, ys, 0, 14, 'TH-CLAD', gap=lambda s, i: s == 'S' and i in (2, 4, 6))
    roof('TH', xs, [-15, 15], 15.2, 'TH-CLAD')

    # WASTE BUNKER: concrete box -35..-11 x -20..20, base -8, walls up to +28 in 7 lifts
    box('BK', 'Civil', 'IfcSlab', 'Concrete', -23, 0, -9.5, 26, 42, 1.5, 'BK-BASE', 'B-8', kind='S')
    lifts = rng(-8, 27, 5)
    for k, (z0, z1) in enumerate(zip(lifts, lifts[1:])):
        act = f'BK-WALL{k + 1}'
        for y0 in rng(-20, 14, 6):
            for x in (-35.5, -10.5):
                box('BK', 'Civil', 'IfcWall', 'Concrete', x, y0 + 3, z0, 1.0, 6, z1 - z0, act, f'+{z1:g}', kind='W')
        for x0 in rng(-35, -17, 6):
            for y in (-20.5, 20.5):
                box('BK', 'Civil', 'IfcWall', 'Concrete', x0 + 3, y, z0, 6, 1.0, z1 - z0, act, f'+{z1:g}', kind='W')
    # bunker crane girders and roof steel
    for y in (-19.5, 19.5):
        member('BK', 'IfcBeam', (-35, y, 27), (-11, y, 27), 0.6, 1.4, 'BK-ROOF', '+27', kind='CG')
    for x in rng(-35, -11, 6):
        member('BK', 'IfcBeam', (x, -20, 32), (x, 20, 32), 0.4, 1.0, 'BK-ROOF', '+32', kind='RF')
        member('BK', 'IfcColumn', (x, -20.5, 27), (x, -20.5, 32), 0.4, 0.4, 'BK-ROOF', '+32', kind='C')
        member('BK', 'IfcColumn', (x, 20.5, 27), (x, 20.5, 32), 0.4, 0.4, 'BK-ROOF', '+32', kind='C')
    roof('BK', rng(-35, -11, 6), [-20.5, 20.5], 32, 'BK-ROOF')
    box('BK', 'Mechanical', 'IfcTransportElement', 'Equipment', -23, 0, 26, 3, 40, 2.2, 'BK-CRANE', '+27', 'Waste crane bridge', kind='EQ', weight=95)

    # BOILER HOUSE: 6 x 5 bays of 6 m, tiers to +45
    bx, by = rng(-10, 26, 6), rng(-15, 15, 6)
    levels = [0, 7.5, 15, 22.5, 30, 37.5, 45]
    names = ['+0', '+7.5', '+15', '+22.5', '+30', '+37.5', '+45']
    footings('BH', bx, by, 'BH-FDN', size=3.2, depth=2.2)
    frame('BH', bx, by, levels, lambda t: f'BH-STL{t + 1}', col=(0.7, 0.7), beam=(0.4, 0.9), level_names=names, secondary=True)
    if rev == 'B':  # added bracing on the internal grid at tier 3 (design change)
        for y in (-3, 3):
            member('BH', 'IfcMember', (-10, y, 15), (-4, y, 22.5), 0.25, 0.25, 'BH-STL3', '+22.5', kind='XB')
            member('BH', 'IfcMember', (-4, y, 15), (-10, y, 22.5), 0.25, 0.25, 'BH-STL3', '+22.5', kind='XB')
    in_boiler = lambda x, y: 0 < x < 18 and -7 < y < 7
    for k, z in enumerate(levels[1:]):
        grating('BH', bx, by, z, f'BH-PLT{k + 1}', names[k + 1], skip=in_boiler)
    # boiler: four stacked pressure-part modules hung from the top steel, drum on top
    for k in range(4):
        z0 = 36 - 9 * k - 8.5
        box('BH', 'Mechanical', 'IfcBoiler', 'Boiler', 8, 0, z0, 11.5, 9.5, 8.5, f'BLR-MOD{k + 1}', f'+{z0 + 8.5:g}', f'Boiler module {k + 1}', kind='BM', weight=260 - 30 * k)
    cyl('BH', 'Mechanical', 'IfcTank', 'Boiler', (1, 0, 41.5), (1, 0, 0), 1.0, 14, 'BLR-DRUM', '+45', 'Steam drum', weight=85)
    box('BH', 'Mechanical', 'IfcBuildingElementProxy', 'Equipment', 8, 0, 0, 12, 9, 5.5, 'BLR-GRATE', '+0', 'Grate and ash discharger', kind='GR', weight=180)
    cladding('BH', bx, by, 0, 45, 'BH-CLAD', gap=lambda s, i: s == 'E' and i in (1, 2))
    roof('BH', bx, by, 45, 'BH-CLAD')

    # FLUE GAS TREATMENT: frame 40 x 24 to +30, equipment inside
    fx, fy = rng(30, 66, 6), rng(-12, 12, 6)
    footings('FGT', fx, fy, 'FGT-FDN', size=2.8)
    frame('FGT', fx, fy, [0, 10, 20, 30], lambda t: f'FGT-STL{t + 1}', col=(0.6, 0.6), beam=(0.35, 0.8), brace_every=2, secondary=True)
    cyl('FGT', 'Mechanical', 'IfcTank', 'Equipment', (36, 0, 4), (0, 0, 1), 4.2, 22, 'FGT-SDA', '+10', 'Spray dryer absorber', weight=140)
    cyl('FGT', 'Mechanical', 'IfcTank', 'Equipment', (36, 0, 0), (0, 0, 1), 1.2, 4, 'FGT-SDA', '+0', 'SDA cone', weight=12)
    bfx = 51 + (2 if rev == 'B' else 0)  # bag filter house moved 2 m east in revision B
    box('FGT', 'Mechanical', 'IfcFilter', 'Equipment', bfx, 0, 10.5, 14, 11, 13, 'FGT-BF', '+10', 'Bag filter house', kind='BF', weight=210)
    for i in range(4):
        box('FGT', 'Mechanical', 'IfcFilter', 'Equipment', bfx - 5.25 + i * 3.5, 0, 7, 2.6, 8, 3.5, 'FGT-BF', '+10', f'Ash hopper {i + 1}', kind='HP', weight=8)
    box('FGT', 'Mechanical', 'IfcFan', 'Equipment', 63, 0, 0, 5, 4.5, 4.5, 'FGT-IDF', '+0', 'Induced draft fan', kind='FN', weight=48)
    box('FGT', 'Electrical', 'IfcElectricMotor', 'Electrical', 63, 4.6, 0, 2.4, 2.2, 2.2, 'FGT-IDF', '+0', 'ID fan motor', kind='MT', weight=11)
    for k in range(3):
        grating('FGT', fx, fy, [10, 20, 30][k], f'FGT-PLT{k + 1}', ['+10', '+20', '+30'][k],
                skip=lambda x, y: (abs(x - 36) < 5 and abs(y) < 5) or (abs(x - 51) < 9.5 and abs(y) < 6) if k < 2 else False)
    # flue ducts: boiler outlet -> SDA top -> bag filter -> ID fan -> stack
    duct = [((26, 0, 38), (36, 0, 38)), ((36, 0, 38), (36, 0, 26)), ((40, -3, 20), (44, -3, 20)), ((58, 0, 16), (63, 0, 16)),
            ((63, 0, 16), (63, 0, 4.5)), ((66, 0, 2.5), (76, 0, 2.5))]
    for p, q in duct:
        cyl('FGT', 'Mechanical', 'IfcDuctSegment', 'Insulation', p, np.subtract(q, p), 1.4, np.linalg.norm(np.subtract(q, p)), 'FGT-DUCT', name='Flue gas duct', kind='DU')

    # STACK: 80 m, eight shell sections
    box('ST', 'Civil', 'IfcFooting', 'Concrete', 76, 0, -3, 12, 12, 3, 'ST-FDN', 'Foundation', 'Stack foundation', kind='F')
    for k in range(8):
        cyl('ST', 'Mechanical', 'IfcChimney', 'Steel', (76, 0, k * 10), (0, 0, 1), 2.4 - k * 0.06, 10, f'ST-SHELL{k + 1}', f'+{(k + 1) * 10}', f'Stack shell section {k + 1}', kind='SH', weight=38 - k * 2)
    for z in (30, 60, 78):
        cyl('ST', 'Structural steel', 'IfcSlab', 'Grating', (76, 0, z), (0, 0, 1), 3.4, 0.15, 'ST-PLAT', f'+{z}', 'Stack platform', kind='PL', weight=4)

    # TURBINE HALL: 36 x 24, to +22, crane girders at +16
    tx, ty = rng(-10, 26, 6), rng(30, 54, 6)
    footings('TG', tx, ty, 'TG-FDN', size=2.6)
    box('TG', 'Civil', 'IfcSlab', 'Concrete', 8, 42, -0.3, 36, 24, 0.3, 'TG-FDN', 'Grade', kind='S')
    box('TG', 'Civil', 'IfcFooting', 'Concrete', 8, 42, 0, 20, 8, 7, 'TG-TABLE', '+7', 'Turbine table', kind='TT', weight=None)
    frame('TG', tx, ty, [0, 11, 22], lambda t: f'TG-STL{t + 1}', col=(0.6, 0.6), beam=(0.35, 0.8), brace_every=3, secondary=True)
    gh = (0.6, 1.6) if rev == 'B' else (0.5, 1.2)  # crane girder deepened in revision B
    for y in (30.6, 53.4):
        member('TG', 'IfcBeam', (-10, y, 16), (26, y, 16), *gh, 'TG-CRANE', '+16', kind='CG')
    box('TG', 'Mechanical', 'IfcTransportElement', 'Equipment', 14, 42, 16.5, 3, 23, 1.8, 'TG-CRANE', '+16', 'Turbine hall overhead crane', kind='EQ', weight=60)
    box('TG', 'Mechanical', 'IfcBuildingElementProxy', 'Equipment', 4, 42, 7, 9, 5, 4.2, 'TG-TURB', '+7', 'Steam turbine', kind='TB', weight=120)
    cyl('TG', 'Electrical', 'IfcElectricGenerator', 'Electrical', (10, 42, 9.2), (1, 0, 0), 2.1, 7, 'TG-GEN', '+7', 'Generator', weight=95)
    cladding('TG', tx, ty, 0, 22, 'TG-CLAD', gap=lambda s, i: s == 'W' and i == 2)
    roof('TG', tx, ty, 22, 'TG-CLAD')

    # AIR-COOLED CONDENSER: legs 5 x 4 at 7.5 m, deck at +18, A-frames and fans
    ax_, ay_ = rng(34, 64, 7.5), rng(30, 52.5, 7.5)
    footings('ACC', ax_, ay_, 'ACC-FDN', size=2.2)
    for x in ax_:
        for y in ay_:
            member('ACC', 'IfcColumn', (x, y, 0), (x, y, 18), 0.9, 0.9, 'ACC-LEGS', '+18', kind='C')
    for y in ay_:
        member('ACC', 'IfcBeam', (34, y, 18), (64, y, 18), 0.4, 1.0, 'ACC-DECK', '+18', kind='B')
    for x in ax_:
        member('ACC', 'IfcBeam', (x, 30, 18), (x, 52.5, 18), 0.4, 1.0, 'ACC-DECK', '+18', kind='B')
    for i, x in enumerate(rng(37.75, 60.25, 7.5)):
        for j, y in enumerate(rng(33.75, 48.75, 7.5)):
            cyl('ACC', 'Mechanical', 'IfcFan', 'Equipment', (x, y, 18.4), (0, 0, 1), 3.2, 1.2, f'ACC-FAN', '+18', f'Condenser fan {i * 3 + j + 1}', weight=6)
    for x in rng(34, 64, 7.5)[:-1]:
        for s in (-1, 1):
            p = np.array([x + 3.75 + s * 3.2, 30, 19.6]); q = p + np.array([-s * 3.0, 0, 7.5])
            add('ACC', 'Mechanical', 'IfcHeatExchanger', 'Equipment', 'box', p, q - p, (0, 1, 0), (22.5, 0.6), np.linalg.norm(q - p), 'ACC-BUNDLE', '+26', 'Finned tube bundle', kind='TB', weight=24)
    cyl('ACC', 'Piping', 'IfcPipeSegment', 'Pipe', (26, 42, 20), (1, 0, 0), 1.6, 26, 'ACC-STEAMDUCT', '+20', 'Exhaust steam duct', weight=40)

    # MAIN PIPE RACK along y = 22 from x -40 to 74
    px = rng(-40, 74, 6)
    footings('PR', px, [19.5, 24.5], 'PR-FDN', size=1.6, depth=1.2)
    zones = [px[i:i + 5] for i in range(0, len(px), 4)]
    for zi, z in enumerate(zones):
        act = f'PR-STL{zi + 1}'
        for x in z:
            for y in (19.5, 24.5):
                member('PR', 'IfcColumn', (x, y, 0), (x, y, 9), 0.35, 0.35, act, '+9', kind='C')
            for h in (6, 9):
                member('PR', 'IfcBeam', (x, 19.5, h), (x, 24.5, h), 0.3, 0.35, act, f'+{h}', kind='B')
        for a, b in zip(z, z[1:]):
            for y in (19.5, 24.5):
                member('PR', 'IfcBeam', (a, y, 9), (b, y, 9), 0.25, 0.3, act, '+9', kind='ST')
    lines = [(20.2, 6.45, 0.3), (21.0, 6.4, 0.25), (21.8, 6.5, 0.35), (22.8, 6.35, 0.2), (23.6, 6.45, 0.3), (20.6, 9.4, 0.2), (21.6, 9.45, 0.25)]
    for li, (y, z, r) in enumerate(lines):
        for zi, xa in enumerate(rng(-40, 68, 12)):
            if rev == 'B' and li == 3 and zi in (6, 7):  # line 4 rerouted: two spools deleted in revision B
                _id('PR', 'P'); continue
            cyl('PR', 'Piping', 'IfcPipeSegment', 'Pipe', (xa, y, z + r), (1, 0, 0), r, 12, f'PR-PIPE{min(zi // 3 + 1, 3)}', f'+{z:g}', f'Line {li + 1} spool {zi + 1}', kind='P', weight=None)
    for xa in rng(-40, 68, 12):
        box('PR', 'Electrical', 'IfcCableCarrierSegment', 'Electrical', xa + 6, 23.2, 9.5, 12, 0.6, 0.12, 'PR-TRAY', '+9', 'Cable tray', kind='CT', weight=0.4)

    # CONTROL AND ADMIN BUILDING: concrete frame 24 x 15, three floors
    cx_, cy_ = rng(-95, -71, 6), rng(30, 45, 5)
    footings('ADM', cx_, cy_, 'ADM-FDN', size=1.8, depth=1.2)
    for f, (z0, z1) in enumerate(zip((0, 4.2, 8.4), (4.2, 8.4, 12.6))):
        act = f'ADM-FRAME{f + 1}'
        for x in cx_:
            for y in cy_:
                member('ADM', 'IfcColumn', (x, y, z0), (x, y, z1), 0.45, 0.45, act, f'+{z1:g}', kind='C', mat='Concrete', disc='Civil')
        box('ADM', 'Civil', 'IfcSlab', 'Concrete', -83, 37.5, z1 - 0.3, 24.6, 15.6, 0.3, act, f'+{z1:g}', kind='S')
    cladding('ADM', cx_, cy_, 0, 12.6, 'ADM-FACADE')

    # ELECTRICAL YARD
    for i, x in enumerate((-2, 10, 22)):
        box('EL', 'Civil', 'IfcFooting', 'Concrete', x, 64, -0.8, 7, 5, 1.1, 'EL-FDN', 'Grade', kind='F')
        box('EL', 'Electrical', 'IfcTransformer', 'Electrical', x, 64, 0.3, 5, 3.2, 3.8, 'EL-TX', '+0', f'Transformer {i + 1}', kind='TX', weight=42)
    return list(E)


# ------------------------------------------------------------------ schedule
ACTS = []  # dict(code, name, wbs, dur, kind) kind: task / start / finish
RELS = []  # (pred, succ, type, lag)
CONSTRAINTS = {}


DUR_FACTOR = 1.7  # plant-scale durations
LONG = {'BLR-WELD', 'EL-CABLE'}  # deliberately long: the health check should flag them


def A(code, name, wbs, dur, kind='task'):
    ACTS.append(dict(code=code, name=name, wbs=wbs, dur=round(dur * DUR_FACTOR) if code in LONG else min(44, round(dur * DUR_FACTOR)), kind=kind)); return code


def L(p, s, t='FS', lag=0):
    if any(r[0] == p and r[1] == s for r in RELS):  # one link per pair, as P6 enforces
        return
    RELS.append((p, s, t, lag))


def chain(codes, t='FS', lag=0):
    for p, s in zip(codes, codes[1:]): L(p, s, t, lag)


def schedule(elements):
    ACTS.clear(); RELS.clear(); CONSTRAINTS.clear()
    n = {}
    for e in elements: n[e['act']] = n.get(e['act'], 0) + 1
    d = lambda act, per_day, lo, hi: max(lo, min(hi, round(n.get(act, 0) / per_day)))

    A('MS-NTP', 'Notice to proceed', 'MS', 0, 'start')
    A('SITE-MOB', 'Mobilise site and temporary facilities', 'SITE', 15)
    A('SITE-EARTH', 'Bulk earthworks and grading', 'SITE', 35)
    A('SITE-ROAD', 'Site roads and paving', 'SITE', 30)
    chain(['MS-NTP', 'SITE-MOB', 'SITE-EARTH'])
    rig = ['BH', 'TH', 'FGT', 'ST', 'TG', 'ACC', 'PR', 'ADM', 'EL']  # one piling rig moves area to area
    for ar in rig:
        A(f'{ar}-PILE', f'{AREAS[ar]} piling', ar, d(f'{ar}-PILE', 16, 5, 30))
    L('SITE-EARTH', 'BH-PILE', 'SS', 15); chain([f'{a}-PILE' for a in rig])

    A('BK-EXC', 'Bunker excavation and dewatering', 'BK', 25); L('SITE-EARTH', 'BK-EXC', 'SS', 10)
    A('BK-BASE', 'Bunker base slab', 'BK', 18); L('BK-EXC', 'BK-BASE')
    walls = [A(f'BK-WALL{k}', f'Bunker walls lift {k}', 'BK', 12) for k in range(1, 8)]
    L('BK-BASE', walls[0]); chain(walls)
    A('BK-ROOF', 'Bunker roof steel and sheeting', 'BK', 20); L(walls[-1], 'BK-ROOF')
    A('BK-CRANE', 'Install waste crane', 'BK', 15); L('BK-ROOF', 'BK-CRANE')

    for ar, nm in (('TH', 'Tipping hall'), ('BH', 'Boiler house'), ('FGT', 'Flue gas treatment'), ('TG', 'Turbine hall'),
                   ('ACC', 'Air-cooled condenser'), ('PR', 'Pipe rack'), ('ADM', 'Admin building'), ('ST', 'Stack'), ('EL', 'Electrical yard')):
        A(f'{ar}-FDN', f'{nm} foundations', ar, d(f'{ar}-FDN', 2, 12, 40)); L(f'{ar}-PILE', f'{ar}-FDN')
    A('TH-STL', 'Tipping hall steel erection', 'TH', 25); L('TH-FDN', 'TH-STL')
    A('TH-CLAD', 'Tipping hall cladding and roof', 'TH', 30); L('TH-STL', 'TH-CLAD')

    bh = [A(f'BH-STL{t}', f'Boiler house steel tier {t}', 'BH', 16) for t in range(1, 7)]
    L('BH-FDN', bh[0]); chain(bh)
    plt = [A(f'BH-PLT{t}', f'Boiler house platforms level {t}', 'BH', 8) for t in range(1, 7)]
    for s, p in zip(bh, plt): L(s, p)
    A('MS-BLR-DEL', 'Boiler pressure parts delivered', 'BLR', 0, 'start'); CONSTRAINTS["MS-BLR-DEL"] = date(2027, 3, 15)
    mods = [A(f'BLR-MOD{k}', f'Lift boiler module {k}', 'BLR', 6) for k in range(1, 5)]
    L(bh[-1], mods[0]); L('MS-BLR-DEL', mods[0]); chain(mods)
    A('BLR-DRUM', 'Lift and set steam drum', 'BLR', 5); L(mods[-1], 'BLR-DRUM')
    A('BLR-GRATE', 'Install grate and ash discharger', 'BLR', 22); L(bh[0], 'BLR-GRATE', 'FS', 0); L('BLR-GRATE', mods[0])
    A('BLR-WELD', 'Pressure part welding', 'BLR', 45); L('BLR-DRUM', 'BLR-WELD')
    A('BLR-HYDRO', 'Boiler hydrostatic test', 'BLR', 5); L('BLR-WELD', 'BLR-HYDRO')
    A('BH-CLAD', 'Boiler house cladding and roof', 'BH', 40); L(bh[-1], 'BH-CLAD', 'FS', 10); L('BLR-DRUM', 'BH-CLAD')

    fg = [A(f'FGT-STL{t}', f'FGT steel tier {t}', 'FGT', 18) for t in range(1, 4)]
    L('FGT-FDN', fg[0]); chain(fg)
    for k, s in enumerate(fg): A(f'FGT-PLT{k + 1}', f'FGT platforms level {k + 1}', 'FGT', 7); L(s, f'FGT-PLT{k + 1}')
    A('FGT-SDA', 'Erect spray dryer absorber', 'FGT', 20); L(fg[1], 'FGT-SDA')
    A('FGT-BF', 'Erect bag filter house', 'FGT', 30); L(fg[1], 'FGT-BF')
    A('FGT-IDF', 'Set induced draft fan and motor', 'FGT', 10); L('FGT-FDN', 'FGT-IDF', 'FS', 20)
    A('FGT-DUCT', 'Flue gas ducts', 'FGT', 35); L('FGT-SDA', 'FGT-DUCT'); L('FGT-BF', 'FGT-DUCT'); L(bh[-1], 'FGT-DUCT')

    sh = [A(f'ST-SHELL{k}', f'Stack shell section {k}', 'ST', 4) for k in range(1, 9)]
    L('ST-FDN', sh[0]); chain(sh)
    A('ST-PLAT', 'Stack platforms and ladders', 'ST', 10); L(sh[-1], 'ST-PLAT')

    A('TG-TABLE', 'Turbine table concrete', 'TG', 30); L('TG-FDN', 'TG-TABLE')
    tg = [A(f'TG-STL{t}', f'Turbine hall steel tier {t}', 'TG', 18) for t in range(1, 3)]
    L('TG-FDN', tg[0]); chain(tg)
    A('TG-CRANE', 'Crane girders and overhead crane', 'TG', 15); L(tg[-1], 'TG-CRANE')
    A('TG-CLAD', 'Turbine hall cladding and roof', 'TG', 30); L('TG-CRANE', 'TG-CLAD')
    A('TG-TURB', 'Set steam turbine', 'TG', 20); L('TG-TABLE', 'TG-TURB'); L('TG-CRANE', 'TG-TURB')
    A('TG-GEN', 'Set generator and align', 'TG', 15); L('TG-TURB', 'TG-GEN')

    A('ACC-LEGS', 'ACC support legs', 'ACC', 20); L('ACC-FDN', 'ACC-LEGS')
    A('ACC-DECK', 'ACC fan deck', 'ACC', 18); L('ACC-LEGS', 'ACC-DECK')
    A('ACC-FAN', 'ACC fans and motors', 'ACC', 20); L('ACC-DECK', 'ACC-FAN', 'FS', -5)  # a lead: a schedule smell on purpose
    A('ACC-BUNDLE', 'ACC tube bundles', 'ACC', 25); L('ACC-DECK', 'ACC-BUNDLE')
    A('ACC-STEAMDUCT', 'Exhaust steam duct', 'ACC', 20); L('ACC-BUNDLE', 'ACC-STEAMDUCT'); L('TG-TURB', 'ACC-STEAMDUCT')

    prs = [A(f'PR-STL{z}', f'Pipe rack steel zone {z}', 'PR', 10) for z in range(1, 1 + len({e["act"] for e in elements if e["act"].startswith("PR-STL")}))]
    L('PR-FDN', prs[0]); chain(prs)
    pipes = [A(f'PR-PIPE{k}', f'Rack piping section {k}', 'PR', 25) for k in range(1, 4)]
    L(prs[-1], pipes[0]); chain(pipes, 'SS', 10)
    A('PR-TRAY', 'Rack cable trays', 'PR', 20); L(prs[-1], 'PR-TRAY')

    adm = [A(f'ADM-FRAME{f}', f'Admin building frame floor {f}', 'ADM', 20) for f in range(1, 4)]
    L('ADM-FDN', adm[0]); chain(adm)
    A('ADM-FACADE', 'Admin building facade', 'ADM', 35); L(adm[-1], 'ADM-FACADE')  # no successor: open end on purpose
    A('ADM-FITOUT', 'Control room fit-out', 'ADM', 50); L('ADM-FACADE', 'ADM-FITOUT', 'SS', 15)

    A('EL-TX', 'Set transformers', 'EL', 10); L('EL-FDN', 'EL-TX')
    A('EL-CABLE', 'Cable pulling and terminations', 'EL', 70); L('PR-TRAY', 'EL-CABLE'); L('TG-CLAD', 'EL-CABLE', 'SS', 10)
    A('MS-ENERG', 'Grid backfeed energised', 'MS', 0, 'finish'); L('EL-TX', 'MS-ENERG'); L('EL-CABLE', 'MS-ENERG', 'SS', 40)

    # crews move between areas: this is what removes unrealistic float
    chain(['TH-STL', 'FGT-STL1', 'FGT-STL2', 'FGT-STL3', 'TG-STL1', 'TG-STL2', 'ACC-LEGS', 'ACC-DECK'] + prs)  # second steel crew
    chain(['TH-CLAD', 'TG-CLAD', 'ADM-FACADE'])  # cladding crew
    chain(['FGT-PLT1', 'FGT-PLT2', 'FGT-PLT3', 'ST-PLAT'])
    chain(['EL-TX', 'PR-TRAY'], 'FS', 0)
    finish_work = {  # area: (last physical activities, finishing duration, pre-commissioning duration)
        'TH': (['TH-CLAD'], 70, 20), 'BK': (['BK-CRANE'], 60, 25), 'FGT': (['FGT-DUCT', 'FGT-PLT3', 'FGT-IDF'], 80, 35),
        'ST': (['ST-PLAT'], 40, 10), 'TG': (['TG-GEN', 'TG-CLAD'], 75, 35), 'ACC': (['ACC-FAN', 'ACC-STEAMDUCT'], 60, 30),
        'PR': (['PR-PIPE3'], 70, 20), 'ADM': (['ADM-FITOUT'], 45, 25), 'BH': (['BH-CLAD', 'BH-PLT6', 'BLR-HYDRO'], 90, 40)}
    pre = []
    for ar, (lasts, fdur, pdur) in finish_work.items():
        A(f'{ar}-FIN', f'{AREAS[ar]}: insulation, painting, E&I', ar, fdur)
        for p in lasts: L(p, f'{ar}-FIN')
        A(f'{ar}-PRECOM', f'{AREAS[ar]}: pre-commissioning', 'COM', pdur); L(f'{ar}-FIN', f'{ar}-PRECOM'); pre.append(f'{ar}-PRECOM')
    A('MS-MC', 'Mechanical completion', 'MS', 0, 'finish')
    feeds = {'BH-PRECOM': 'MS-MC', 'PR-PRECOM': 'MS-MC', 'ADM-PRECOM': 'MS-MC', 'ST-PRECOM': 'MS-MC',
             'TH-PRECOM': 'COM-FIRE', 'BK-PRECOM': 'COM-FIRE', 'FGT-PRECOM': 'COM-FIRE', 'ACC-PRECOM': 'COM-BLOW', 'TG-PRECOM': 'COM-SYNC'}
    for p in ('BK-CRANE', 'TH-CLAD', 'BH-CLAD', 'BLR-HYDRO', 'FGT-DUCT', 'FGT-IDF', 'FGT-PLT3', 'ST-PLAT', 'TG-GEN', 'ACC-FAN', 'ACC-STEAMDUCT',
              'PR-PIPE3', 'EL-CABLE', 'ADM-FITOUT', 'SITE-ROAD', 'BH-PLT6', 'MS-ENERG', 'FGT-PLT1', 'FGT-PLT2') + tuple(plt[:-1]):
        L(p, 'MS-MC')
    L('EL-PILE', 'SITE-ROAD', 'FS', 60)
    A('COM-COLD', 'Cold commissioning', 'COM', 40); L('MS-MC', 'COM-COLD')
    A('COM-FIRE', 'First fire and boiler dry-out', 'COM', 20); L('COM-COLD', 'COM-FIRE')
    A('COM-BLOW', 'Steam blowing', 'COM', 15); L('COM-FIRE', 'COM-BLOW')
    A('COM-SYNC', 'Turbine first synchronisation', 'COM', 10); L('COM-BLOW', 'COM-SYNC')
    A('COM-PERF', 'Reliability run and performance test', 'COM', 30); L('COM-SYNC', 'COM-PERF')
    A('MS-COD', 'Commercial operation', 'MS', 0, 'finish'); L('COM-PERF', 'MS-COD')
    for p, s_ in feeds.items(): L(p, s_)
    return ACTS, RELS, CONSTRAINTS


def progress(acts, rels, constraints):
    """Baseline from planned durations. Current: three real-world problems, then status at the data date."""
    dur = {a['code']: a['dur'] for a in acts}
    base, _ = cpm(dur, rels, CAL, constraints)
    cur_dur = dict(dur); cur_dur['BK-WALL4'] += 6; cur_dur['FGT-STL2'] += 5; cur_dur['TH-PILE'] += 8
    cur_cons = dict(constraints); cur_cons["MS-BLR-DEL"] = date(2027, 4, 12)  # pressure parts four weeks late
    cur, _ = cpm(cur_dur, rels, CAL, cur_cons)
    dd = CAL.idx(DATA_DATE)
    status = {}
    for a in acts:
        c = a['code']; r = cur[c]
        if r['ef'] <= dd and (cur_dur[c] > 0 or r['es'] < dd): status[c] = ('complete', 100, 0)
        elif r['es'] < dd: status[c] = ('active', round(100 * (dd - r['es']) / max(1, cur_dur[c])), r['ef'] - dd)
        else: status[c] = ('planned', 0, cur_dur[c])
    return base, cur, cur_dur, cur_cons, status


# ------------------------------------------------------------------ writers
def write_ifc(elements, path, rev, plain=False):
    """plain=True writes what a design tool would export: storeys and materials, no 4D properties."""
    f = ifcopenshell.file(schema='IFC4')
    proj = ifcopenshell.api.root.create_entity(f, ifc_class='IfcProject', name='Sitecast sample plant')
    units = [ifcopenshell.api.unit.add_si_unit(f, unit_type=t) for t in ('LENGTHUNIT', 'AREAUNIT', 'VOLUMEUNIT', 'MASSUNIT')]
    units[3].Prefix = 'KILO'
    ifcopenshell.api.unit.assign_unit(f, units=units)
    model = ifcopenshell.api.context.add_context(f, context_type='Model')
    body = ifcopenshell.api.context.add_context(f, context_type='Model', context_identifier='Body', target_view='MODEL_VIEW', parent=model)
    site = ifcopenshell.api.root.create_entity(f, ifc_class='IfcSite', name='Sample WtE plant site')
    ifcopenshell.api.aggregate.assign_object(f, products=[site], relating_object=proj)
    pt = lambda v: f.createIfcCartesianPoint([float(x) for x in v])
    dr = lambda v: f.createIfcDirection([float(x) for x in v])
    styles = {}
    for m, (rgb, _) in MATERIALS.items():
        col = f.createIfcColourRgb(None, *rgb)
        styles[m] = f.createIfcSurfaceStyle(m, 'BOTH', [f.createIfcSurfaceStyleShading(col, 0.0)])
    origin0 = f.createIfcAxis2Placement3D(pt((0, 0, 0)), dr((0, 0, 1)), dr((1, 0, 0)))
    up = dr((0, 0, 1))
    buildings, contained = {}, {}
    for code, name in AREAS.items():
        b = ifcopenshell.api.root.create_entity(f, ifc_class='IfcBuilding', name=name)
        b.Description = code
        ifcopenshell.api.aggregate.assign_object(f, products=[b], relating_object=site)
        buildings[code], contained[code] = b, []
    profs, storeys, mats, by_mat = {}, {}, {}, {}
    for e in elements:
        key = (e['shape'], tuple(round(x, 3) for x in e['prof']))
        if key not in profs:
            if e['shape'] == 'box':
                profs[key] = f.createIfcRectangleProfileDef('AREA', None, f.createIfcAxis2Placement2D(f.createIfcCartesianPoint((0.0, 0.0)), None), *e['prof'])
            else:
                profs[key] = f.createIfcCircleProfileDef('AREA', None, f.createIfcAxis2Placement2D(f.createIfcCartesianPoint((0.0, 0.0)), None), e['prof'][0])
        solid = f.createIfcExtrudedAreaSolid(profs[key], origin0, up, e['depth'])
        f.createIfcStyledItem(solid, [styles[e['mat']]], None)
        rep = f.createIfcShapeRepresentation(body, 'Body', 'SweptSolid', [solid])
        place = f.createIfcLocalPlacement(None, f.createIfcAxis2Placement3D(pt(e['origin']), dr(e['axis']), dr(e['ref'])))
        el = f.create_entity(e['cls'], GlobalId=ifcopenshell.guid.new(), Name=e['name'], Tag=e['id'], ObjectPlacement=place,
                             Representation=f.createIfcProductDefinitionShape(None, None, [rep]))
        if plain:
            sk = (e['area'], e['level'] or 'Ground')
            if sk not in storeys:
                st = ifcopenshell.api.root.create_entity(f, ifc_class='IfcBuildingStorey', name=sk[1])
                ifcopenshell.api.aggregate.assign_object(f, products=[st], relating_object=buildings[e['area']])
                storeys[sk] = st; contained[sk] = []
            contained[sk].append(el)
            if e['mat'] not in mats: mats[e['mat']] = f.createIfcMaterial(e['mat'], None, None); by_mat[e['mat']] = []
            by_mat[e['mat']].append(el)
            continue
        pset = ifcopenshell.api.pset.add_pset(f, product=el, name='Sitecast_4D')
        ifcopenshell.api.pset.edit_pset(f, pset=pset, properties={'ElementId': e['id'], 'ActivityId': e['act'], 'Area': e['area'],
                                                                  'Discipline': e['disc'], 'Level': e['level'], 'Material': e['mat'],
                                                                  'WeightTonnes': e['weight'], 'Revision': rev})
        contained[e['area']].append(el)
    for code, els in contained.items():
        if els:
            f.createIfcRelContainedInSpatialStructure(ifcopenshell.guid.new(), None, None, None, els, storeys[code] if plain else buildings[code])
    for m, els in by_mat.items():
        f.createIfcRelAssociatesMaterial(ifcopenshell.guid.new(), None, None, None, els, mats[m])
    f.write(path)


def xdate(d, end=False):
    return f'{d:%Y-%m-%d} {"17:00" if end else "08:00"}'


def write_xer(acts, rels, base, cur, cur_dur, cur_cons, status, path):
    def table(name, fields, rows):
        out = [f'%T\t{name}', '%F\t' + '\t'.join(fields)]
        for r in rows: out.append('%R\t' + '\t'.join('' if r.get(k) is None else str(r.get(k)) for k in fields))
        return out
    serial = lambda d: (d - date(1899, 12, 30)).days
    days = ''.join(f'(0||{i}()({"" if i == 1 else "(0||0(s|08:00|f|12:00)())(0||1(s|13:00|f|17:00)())"}))' for i in range(1, 8))
    exc = ''.join(f'(0||{k}(d|{serial(h)})())' for k, h in enumerate(HOLIDAYS))
    clndr = f'(0||CalendarData()((0||DaysOfWeek()({days}))(0||VIEW(ShowTotal|Y)())(0||Exceptions()({exc}))))'
    now = datetime.now().strftime('%Y-%m-%d %H:%M')
    end_idx = max(v['ef'] for v in cur.values())
    lines = ['ERMHDR\t19.12\t' + DATA_DATE.strftime('%Y-%m-%d') + '\tProject\tsitecast\tSitecast\tdbxDatabaseNoName\tProject Management\tUSD']
    lines += table('CALENDAR', ['clndr_id', 'default_flag', 'clndr_name', 'proj_id', 'base_clndr_id', 'last_chng_date', 'clndr_type', 'day_hr_cnt', 'week_hr_cnt', 'month_hr_cnt', 'year_hr_cnt', 'clndr_data'],
                   [dict(clndr_id=1, default_flag='Y', clndr_name='Site 6-day', proj_id='', base_clndr_id='', last_chng_date=now, clndr_type='CA_Base', day_hr_cnt=8, week_hr_cnt=48, month_hr_cnt=208, year_hr_cnt=2496, clndr_data=clndr)])
    lines += table('PROJECT', ['proj_id', 'proj_short_name', 'clndr_id', 'plan_start_date', 'plan_end_date', 'scd_end_date', 'last_recalc_date', 'last_schedule_date', 'add_date', 'export_flag', 'last_fin_dates_id', 'def_duration_type', 'def_complete_pct_type'],
                   [dict(proj_id=1, proj_short_name='SC-WTE-01', clndr_id=1, plan_start_date=xdate(START), plan_end_date='', scd_end_date=xdate(CAL.date(end_idx - 1), True),
                         last_recalc_date=xdate(DATA_DATE), last_schedule_date=xdate(DATA_DATE), add_date=now, export_flag='Y', last_fin_dates_id='', def_duration_type='DT_FixedDUR2', def_complete_pct_type='CP_Drtn')])
    lines += table('SCHEDOPTIONS', ['schedoptions_id', 'proj_id', 'sched_outer_depend_type', 'sched_open_critical_flag', 'sched_lag_early_start_flag',
                                     'sched_retained_logic', 'sched_setplantoforecast', 'sched_float_type', 'sched_use_expect_end_flag', 'sched_progress_override'],
                   [dict(schedoptions_id=1, proj_id=1, sched_outer_depend_type='SD_Off', sched_open_critical_flag='N', sched_lag_early_start_flag='Y',
                         sched_retained_logic='Y', sched_setplantoforecast='N', sched_float_type='FT_FF', sched_use_expect_end_flag='Y', sched_progress_override='N')])
    wbs_names = {'MS': 'Milestones', 'BLR': 'Boiler pressure parts', 'COM': 'Commissioning', **AREAS}
    used = []
    for a in acts:
        if a['wbs'] not in used: used.append(a['wbs'])
    wbs_rows = [dict(wbs_id=1, proj_id=1, obs_id='', seq_num=0, proj_node_flag='Y', status_code='WS_Open', wbs_short_name='SC-WTE-01', wbs_name='Sample waste-to-energy plant', parent_wbs_id='')]
    wid = {}
    for i, w in enumerate(used):
        wid[w] = 10 + i
        wbs_rows.append(dict(wbs_id=wid[w], proj_id=1, obs_id='', seq_num=i + 1, proj_node_flag='N', status_code='WS_Open', wbs_short_name=w, wbs_name=wbs_names[w], parent_wbs_id=1))
    lines += table('PROJWBS', ['wbs_id', 'proj_id', 'obs_id', 'seq_num', 'proj_node_flag', 'status_code', 'wbs_short_name', 'wbs_name', 'parent_wbs_id'], wbs_rows)
    tid = {a['code']: 1000 + i for i, a in enumerate(acts)}
    rows = []
    for a in acts:
        c = a['code']; b, r = base[c], cur[c]; st, pct, rem = status[c]
        mile = a['kind'] in ('start', 'finish')
        es, ef = CAL.date(r['es']), CAL.finish(r['es'], cur_dur[c])
        cons = cur_cons.get(c)
        rows.append(dict(task_id=tid[c], proj_id=1, wbs_id=wid[a['wbs']], clndr_id=1, phys_complete_pct=pct, complete_pct_type='CP_Drtn',
                         task_type={'task': 'TT_Task', 'start': 'TT_Mile', 'finish': 'TT_FinMile'}[a['kind']], duration_type='DT_FixedDUR2',
                         status_code={'complete': 'TK_Complete', 'active': 'TK_Active', 'planned': 'TK_NotStart'}[st],
                         task_code=c, task_name=a['name'], total_float_hr_cnt=r['tf'] * 8, free_float_hr_cnt=r['ff'] * 8,
                         remain_drtn_hr_cnt=rem * 8, target_drtn_hr_cnt=a['dur'] * 8,
                         cstr_type='CS_MSOA' if cons else '', cstr_date=xdate(cons) if cons else '', cstr_type2='', cstr_date2='',
                         act_start_date=xdate(es) if st != 'planned' else '', act_end_date=xdate(ef, True) if st == 'complete' else '',
                         early_start_date=xdate(es), early_end_date=xdate(ef, True), late_start_date=xdate(CAL.date(r['ls'])), late_end_date=xdate(CAL.finish(r['ls'], cur_dur[c]), True),
                         target_start_date=xdate(CAL.date(b['es'])), target_end_date=xdate(CAL.finish(b['es'], a['dur']), True),
                         restart_date=xdate(es) if st == 'planned' else '', reend_date=xdate(ef, True),
                         driving_path_flag='Y' if r['tf'] <= 0 else 'N', float_path='', float_path_order='', create_date=now, update_date=now,
                         act_work_qty=0, act_equip_qty=0, target_work_qty=0, target_equip_qty=0, rem_late_start_date='', rem_late_end_date='',
                         expect_end_date='', suspend_date='', resume_date=''))
    tf = ['task_id', 'proj_id', 'wbs_id', 'clndr_id', 'phys_complete_pct', 'complete_pct_type', 'task_type', 'duration_type', 'status_code', 'task_code', 'task_name',
          'total_float_hr_cnt', 'free_float_hr_cnt', 'remain_drtn_hr_cnt', 'target_drtn_hr_cnt', 'cstr_type', 'cstr_date', 'cstr_type2', 'cstr_date2', 'act_start_date', 'act_end_date',
          'early_start_date', 'early_end_date', 'late_start_date', 'late_end_date', 'target_start_date', 'target_end_date', 'restart_date', 'reend_date',
          'driving_path_flag', 'float_path', 'float_path_order', 'create_date', 'update_date', 'act_work_qty', 'act_equip_qty', 'target_work_qty', 'target_equip_qty',
          'rem_late_start_date', 'rem_late_end_date', 'expect_end_date', 'suspend_date', 'resume_date']
    lines += table('TASK', tf, rows)
    prow = [dict(task_pred_id=5000 + i, task_id=tid[s], pred_task_id=tid[p], proj_id=1, pred_proj_id=1, pred_type='PR_' + t, lag_hr_cnt=lag * 8, float_path='', aref='', arls='')
            for i, (p, s, t, lag) in enumerate(rels)]
    lines += table('TASKPRED', ['task_pred_id', 'task_id', 'pred_task_id', 'proj_id', 'pred_proj_id', 'pred_type', 'lag_hr_cnt', 'float_path', 'aref', 'arls'], prow)
    lines.append('%E')
    with open(path, 'w', encoding='cp1252', newline='\r\n') as fh:
        fh.write('\n'.join(lines) + '\n')


if __name__ == '__main__':
    t0 = time.time()
    revA = build('A')
    acts, rels, cons = schedule(revA)
    known = {a['code'] for a in acts}
    orphans = sorted({e['act'] for e in revA} - known)
    assert not orphans, f'elements point at missing activities: {orphans}'
    base, cur, cur_dur, cur_cons, status = progress(acts, rels, cons)
    write_ifc(revA, os.path.join(OUT, 'plant_revA.ifc'), 'A')
    write_ifc(revA, os.path.join(OUT, 'plant_plain.ifc'), 'A', plain=True)
    revB = build('B')
    write_ifc(revB, os.path.join(OUT, 'plant_revB.ifc'), 'B')
    write_xer(acts, rels, base, cur, cur_dur, cur_cons, status, os.path.join(OUT, 'plant.xer'))
    endb = CAL.date(max(v['ef'] for v in base.values()) - 1); endc = CAL.date(max(v['ef'] for v in cur.values()) - 1)
    from collections import Counter
    print(f'elements A {len(revA)}  B {len(revB)}  activities {len(acts)}  relationships {len(rels)}')
    print(f'baseline finish {endb}  current finish {endc}  status {Counter(s[0] for s in status.values())}')
    print(f'weight {sum(e["weight"] for e in revA):,.0f} t  in {time.time() - t0:.1f}s')
