"""Schedule maths shared by the generator and the compiler.

Calendar: work days (Mon-Sat by default) minus holidays. Durations are in work days.
CPM works on work-day indices: an activity with ES=i and duration d occupies days i..i+d-1, EF=i+d.
Relationships: FS, SS, FF, SF with lags in work days.
"""
from datetime import date, timedelta


class Calendar:
    def __init__(self, start, workdays=(0, 1, 2, 3, 4, 5), holidays=(), horizon=2400):
        self.start, self.workdays, self.holidays = start, set(workdays), set(holidays)
        self.days, d = [], start
        while len(self.days) < horizon:
            if d.weekday() in self.workdays and d not in self.holidays:
                self.days.append(d)
            d += timedelta(days=1)
        self.index = {d: i for i, d in enumerate(self.days)}

    def date(self, i):
        return self.days[max(0, min(i, len(self.days) - 1))]

    def idx(self, d):
        """first work day on or after d"""
        while d not in self.index:
            d += timedelta(days=1)
        return self.index[d]

    def finish(self, es, dur):
        return self.date(es + dur - 1) if dur > 0 else self.date(es)


def cpm(acts, rels, cal, constraints=None, fixed=None, floor=0):
    """acts: {id: duration}; rels: [(pred, succ, type, lag)]; constraints: {id: earliest start date}.
    Returns {id: dict(es, ef, ls, lf, tf, ff)} in work-day indices, plus project finish index."""
    constraints, fixed = constraints or {}, fixed or {}
    succ, pred = {a: [] for a in acts}, {a: [] for a in acts}
    for p, s, t, lag in rels:
        succ[p].append((s, t, lag)); pred[s].append((p, t, lag))
    order, seen, temp = [], set(), set()

    def visit(n):  # iterative-safe for our sizes
        if n in seen: return
        if n in temp: raise ValueError(f'loop in logic at {n}')
        temp.add(n)
        for p, _, _ in pred[n]: visit(p)
        temp.discard(n); seen.add(n); order.append(n)
    import sys; sys.setrecursionlimit(20000)
    for a in acts: visit(a)

    es, ef = {}, {}
    for a in order:
        d = acts[a]
        if a in fixed:  # complete or in progress: actual start, (actual or forecast) finish
            es[a], ef[a] = fixed[a]
            continue
        s = max(floor, cal.idx(constraints[a]) if a in constraints else 0)
        for p, t, lag in pred[a]:
            if t == 'FS': s = max(s, ef[p] + lag)
            elif t == 'SS': s = max(s, es[p] + lag)
            elif t == 'FF': s = max(s, ef[p] + lag - d)
            elif t == 'SF': s = max(s, es[p] + lag - d)
        es[a], ef[a] = s, s + d
    end = max(ef.values())
    ls, lf = {}, {}
    for a in reversed(order):
        d = acts[a]
        f = end
        for s_, t, lag in succ[a]:
            if t == 'FS': f = min(f, ls[s_] - lag)
            elif t == 'SS': f = min(f, ls[s_] - lag + d)
            elif t == 'FF': f = min(f, lf[s_] - lag)
            elif t == 'SF': f = min(f, lf[s_] - lag + d)
        if a in fixed:
            f = max(f, fixed[a][1])
            d = fixed[a][1] - fixed[a][0]
        lf[a], ls[a] = f, f - d
    out = {}
    for a in acts:
        free = min([(es[s_] - ef[a] - lag) if t == 'FS' else (es[s_] - es[a] - lag) if t == 'SS' else (ef[s_] - ef[a] - lag)
                    for s_, t, lag in succ[a]] or [end - ef[a]])
        out[a] = dict(es=es[a], ef=ef[a], ls=ls[a], lf=lf[a], tf=lf[a] - ef[a], ff=max(0, free))
    return out, end


def health(acts, rels, res, info, cal, data_date):
    open_ = lambda a: info[a].get('status') != 'complete'
    """DCMA-14 style checks on the current schedule. info: {id: dict(name, dur, constraint, status)}.
    Returns a list of checks: id, name, measure, threshold, value, pass, activities (offending ids)."""
    real = [a for a in acts if acts[a] > 0 and open_(a)]  # DCMA: remaining work, milestones excluded
    n = max(1, len(real))
    preds = {a: [r for r in rels if r[1] == a] for a in acts}
    succs = {a: [r for r in rels if r[0] == a] for a in acts}
    first = [a for a in acts if not preds[a]]
    last = [a for a in acts if not succs[a]]
    missing = [a for a in real if not preds[a] or not succs[a]]
    leads = sorted({r[1] for r in rels if r[3] < 0})
    lags = sorted({r[1] for r in rels if r[3] > 0})
    nonfs = sorted({r[1] for r in rels if r[2] != 'FS'})
    hard = [a for a in acts if info[a].get('constraint')]
    hifloat = [a for a in real if res[a]['tf'] > 44]
    negfloat = [a for a in acts if res[a]['tf'] < 0]
    longdur = [a for a in real if acts[a] > 44 and info[a].get('status') != 'complete']
    dd = cal.idx(data_date)
    invalid = [a for a in acts if info[a].get('status') == 'complete' and res[a]['ef'] > dd + 1]
    crit = [a for a in acts if res[a]['tf'] <= 0]
    R = len(rels) or 1
    pct = lambda xs: round(100 * len(xs) / n, 1)
    return [
        dict(id='logic', name='Missing logic', measure='Activities without a predecessor or successor', threshold='≤ 5%', value=f'{pct(missing)}%', ok=pct(missing) <= 5, acts=missing),
        dict(id='leads', name='Leads', measure='Relationships with negative lag', threshold='0', value=str(len(leads)), ok=not leads, acts=leads),
        dict(id='lags', name='Lags', measure='Relationships with positive lag', threshold='≤ 5%', value=f'{round(100*len([r for r in rels if r[3]>0])/R,1)}%', ok=100*len([r for r in rels if r[3]>0])/R <= 5, acts=lags),
        dict(id='rel', name='Relationship types', measure='Finish-to-start share', threshold='≥ 90%', value=f'{round(100*len([r for r in rels if r[2]=="FS"])/R,1)}%', ok=100*len([r for r in rels if r[2]=='FS'])/R >= 90, acts=nonfs),
        dict(id='hard', name='Hard constraints', measure='Activities with a date constraint', threshold='≤ 5%', value=f'{pct(hard)}%', ok=pct(hard) <= 5, acts=hard),
        dict(id='float', name='High float', measure='Total float over 44 days', threshold='≤ 5%', value=f'{pct(hifloat)}%', ok=pct(hifloat) <= 5, acts=hifloat),
        dict(id='negfloat', name='Negative float', measure='Activities behind a constraint', threshold='0', value=str(len(negfloat)), ok=not negfloat, acts=negfloat),
        dict(id='dur', name='High duration', measure='Remaining work over 44 days', threshold='≤ 5%', value=f'{pct(longdur)}%', ok=pct(longdur) <= 5, acts=longdur),
        dict(id='dates', name='Invalid dates', measure='Actuals after the data date', threshold='0', value=str(len(invalid)), ok=not invalid, acts=invalid),
        dict(id='ends', name='Open ends', measure='Start and finish points of the network', threshold='1 each', value=f'{len(first)} / {len(last)}', ok=len(first) == 1 and len(last) == 1, acts=sorted(set(first + last))),
        dict(id='cp', name='Critical path', measure='Activities with zero float', threshold='continuous', value=str(len(crit)), ok=len(crit) > 0, acts=crit),
    ]
