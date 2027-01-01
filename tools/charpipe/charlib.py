"""Character pipeline helpers: component selection, normalisation, landmarks, auto-rig, face features, export."""
import numpy as np, json, struct, os
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components, dijkstra
from PIL import Image

MAGIC = 0x3258414d  # 'MAX2'
MAX_HEIGHT = 0.7818603515625   # Max's model height (pbr/max2/max2.bin header); default for all characters
MAX_RIG_H = MAX_HEIGHT / 1.6    # Max's k=1.6 relates his rig units to model units
ARM_PIVOT = 0.25
BONES = ['hips', 'chest', 'head', 'armL', 'armR', 'legL', 'legR', 'tail', 'tail2']
PARENT = [None, 'hips', 'chest', 'chest', 'chest', 'hips', 'hips', 'hips', 'tail']

def rd(path, dt, c):
    return np.fromfile(path, dt).reshape(-1, c) if c > 1 else np.fromfile(path, dt)

def load_mesh(d, tag=''):
    p = lambda n: os.path.join(d, (tag + '_' if tag else '') + n)
    return dict(P=rd(p('pos.bin'), np.float32, 3).astype(np.float64), N=rd(p('nor.bin'), np.float32, 3).astype(np.float64),
                U=rd(p('uv.bin'), np.float32, 2).astype(np.float64), I=rd(p('idx.bin'), np.uint32, 3).astype(np.int64))

def save_mesh(d, tag, m):
    p = lambda n: os.path.join(d, (tag + '_' if tag else '') + n)
    m['P'].astype(np.float32).tofile(p('pos.bin')); m['N'].astype(np.float32).tofile(p('nor.bin'))
    m['U'].astype(np.float32).tofile(p('uv.bin')); m['I'].astype(np.uint32).tofile(p('idx.bin'))

def weld(P, q=20000):
    k = np.round(P * q).astype(np.int64)
    _, w = np.unique(k, axis=0, return_inverse=True)
    return w.ravel()

# ---------------------------------------------------------------- components
def components(m):
    w = weld(m['P']); n = w.max() + 1; I = m['I']
    e = np.concatenate([I[:, [0, 1]], I[:, [1, 2]]])
    G = coo_matrix((np.ones(len(e), np.int8), (w[e[:, 0]], w[e[:, 1]])), shape=(n, n))
    nc, lab = connected_components(G, directed=False)
    return nc, lab[w[I[:, 0]]]   # per-triangle component

def select_character(m, comp='auto', up=1, log=print):
    """Pick the character out of a Tripo scene: the tallest component (props like beds/kennels are wide, not tall),
    plus every small component sitting inside its bounding box (eyes, nose, loose tufts). comp='all' keeps everything,
    or a comma list of component ids (printed in the log)."""
    nc, tl = components(m)
    P, I = m['P'], m['I']
    info = []
    for c in range(nc):
        vv = P[I[tl == c].ravel()]
        info.append((c, int((tl == c).sum()), vv.min(0), vv.max(0)))
    info.sort(key=lambda x: -x[1])
    for c, n, lo, hi in info[:12]:
        log(f'  component {c}: {n} tris  min {np.round(lo,3)}  max {np.round(hi,3)}')
    if comp == 'all' or nc == 1:
        keep = np.ones(len(I), bool)
    elif comp != 'auto':
        ids = [int(x) for x in str(comp).split(',')]; keep = np.isin(tl, ids)
    else:
        big = [x for x in info if x[1] > 0.02 * len(I)]
        main = max(big, key=lambda x: x[3][up] - x[2][up])
        lo, hi = main[2], main[3]; pad = 0.03 * (hi - lo).max()
        ids = [main[0]] + [c for c, n, a, b in info if c != main[0] and (a >= lo - pad).all() and (b <= hi + pad).all() and n < 0.2 * main[1]]
        log(f'  keeping components {ids} (main {main[0]})')
        keep = np.isin(tl, ids)
    return keep

def submesh(m, keep):
    I = m['I'][keep]; used = np.unique(I); mp = -np.ones(len(m['P']), np.int64); mp[used] = np.arange(len(used))
    return dict(P=m['P'][used], N=m['N'][used], U=m['U'][used], I=mp[I])

# ---------------------------------------------------------------- orientation
AX = {'+X': (1, 0, 0), '-X': (-1, 0, 0), '+Z': (0, 0, 1), '-Z': (0, 0, -1), '+Y': (0, 1, 0), '-Y': (0, -1, 0)}

def rot_front_up(front='+X', up='+Y'):
    """Rotation matrix taking the model's front axis to +Z and its up axis to +Y."""
    f = np.array(AX[front], float); u = np.array(AX[up], float)
    x = np.cross(u, f)   # model's lateral axis that becomes +X
    return np.stack([x, u, f])  # rows: new x,y,z expressed in old coords

def normalise(m, R, height=MAX_HEIGHT, ref=None):
    """Rotate, put feet on y=0, centre on the legs/torso, scale to `height`. Returns transform (R,t,s) so p' = s*(R p) + t."""
    P = m['P'] @ R.T
    y0, y1 = P[:, 1].min(), P[:, 1].max(); h = y1 - y0; s = height / h
    yn = (P[:, 1] - y0) / h
    feet = P[yn < 0.06]; band = P[(yn > 0.15) & (yn < 0.45)]
    cx = (np.percentile(feet[:, 0], 2) + np.percentile(feet[:, 0], 98)) / 2
    cz = np.median(band[:, 2])
    t = -s * np.array([cx, y0, cz])
    return R, t, s

def apply(m, T):
    R, t, s = T
    o = dict(m); o['P'] = s * (m['P'] @ R.T) + t
    n = m['N'] @ R.T; o['N'] = n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    return o

# ---------------------------------------------------------------- texture sampling
def sample(tex, U):
    h, w = tex.shape[:2]
    return tex[np.clip((U[:, 1] * h).astype(int), 0, h - 1), np.clip((U[:, 0] * w).astype(int), 0, w - 1)]

# ---------------------------------------------------------------- landmarks (upright)
def slab(P, y, th):
    return np.abs(P[:, 1] - y) < th

def landmarks_upright(P, H, log=print):
    """Landmarks on an upright biped-ish chibi (feet at y=0, facing +Z). Everything is found in fractions of height."""
    L = {}; h = H
    Y = P[:, 1] / h; X = P[:, 0] / h; Z = P[:, 2] / h
    foot = Y < 0.05
    fz0, fz1 = np.percentile(Z[foot], 3), np.percentile(Z[foot], 97)
    fx = X[foot]; L['foot_x'] = (np.percentile(fx[fx < 0], 50) if (fx < 0).any() else -.06, np.percentile(fx[fx > 0], 50) if (fx > 0).any() else .06)
    # crotch: lowest height where the gap between the legs closes (geometry at x~0 inside the legs' depth range)
    crotch = None
    for y in np.arange(0.05, 0.5, 0.005):
        s = (np.abs(Y - y) < 0.004) & (Z > fz0) & (Z < fz1) & (np.abs(X) < 0.08)
        if s.sum() < 20: continue
        x = np.sort(X[s]); mid = (x[:-1] + x[1:]) / 2; g = np.diff(x)
        g = np.where(np.abs(mid) < 0.03, g, 0)
        if g.max() < 0.006 and (np.abs(X[s]) < 0.01).sum() >= 5: crotch = y; break
    if crotch is None: crotch = 0.18; log('  WARN crotch not found, using .18')
    L['crotch'] = crotch
    # neck: thinnest central column (depth extent of |x|<.07 verts) between the crotch and the top
    best = (9, None); prof = []
    for y in np.arange(crotch + 0.12, 0.8, 0.01):
        s = (np.abs(Y - y) < 0.012) & (np.abs(X) < 0.07)
        if s.sum() < 4: continue
        d = np.percentile(Z[s], 97) - np.percentile(Z[s], 3); prof.append((round(y, 3), round(d, 3)))
        if d < best[0]: best = (d, y)
    L['neck'] = best[1] if best[1] is not None else 0.5
    nk = (np.abs(Y - L['neck']) < 0.015) & (np.abs(X) < 0.07)
    L['neck_z'] = float(np.median(Z[nk])) if nk.any() else 0.
    # torso back plane & tail: geometry well behind the torso below the neck, connected to the lowest-back point
    tb = (Y > crotch) & (Y < L['neck'] - 0.04) & (np.abs(X) < 0.12)
    L['back_z'] = float(np.percentile(Z[tb], 8)); L['front_z'] = float(np.percentile(Z[tb], 95))
    # torso half-width just under the neck (shoulders) and at hip level
    sh = (np.abs(Y - (L['neck'] - 0.04)) < 0.015) & (Z > L['back_z']) & (Z < L['front_z'])
    L['shoulder_hw'] = float(np.percentile(np.abs(X[sh]), 90)) if sh.any() else 0.12
    hp = (np.abs(Y - (crotch + 0.04)) < 0.015) & (Z > L['back_z'])
    L['hip_hw'] = float(np.percentile(np.abs(X[hp]), 95)) if hp.any() else 0.12
    L['neck_profile'] = prof
    return L

def build_upright_rig(m, H, log=print, over=None, full=None):
    """Joint positions + seed vertex sets per bone for the geodesic auto-rig (upright chibi).
    Landmarks are measured on the dense original mesh (`full`) when given; seeds are picked on the simplified mesh."""
    P = m['P']; Pl = P if full is None else full['P'][::max(1, len(full['P']) // 600000)]
    L = landmarks_upright(Pl, H, log); h = H
    Y, X, Z = P[:, 1] / h, P[:, 0] / h, P[:, 2] / h
    cr, nk = L['crotch'], L['neck']
    over = over or {}
    cr = over.get('crotch', cr); nk = over.get('neck', nk); L['crotch'], L['neck'] = cr, nk
    # --- tail: a blob behind the back plane below the neck
    tailm = (Z < L['back_z'] - 0.03) & (Y < nk - 0.05) & (Y > 0.03)
    # keep only the part of it that is not the legs/feet (heels): must be above the heel line or far behind
    tailm &= (Y > 0.08) | (Z < L['back_z'] - 0.08)
    tail_idx = np.where(tailm)[0]
    if over.get('no_tail'): tail_idx = tail_idx[:0]
    L['tail_n'] = len(tail_idx)
    # --- joints (fractions of height; hand-placed Max rig had legs .188, hips .205, chest .276, arms .42, head .487)
    span = nk - cr
    J = {}
    hs = (np.abs(Y - cr - .05) < .02) & (np.abs(X) < .1) & (Z > L['back_z'] - .02)
    J['hips'] = [0, cr + 0.07, float((np.percentile(Z[hs], 95) + np.percentile(Z[hs], 5)) / 2) if hs.sum() > 5 else 0.]
    hz = J['hips'][2]
    J['chest'] = [0, cr + 0.50 * span, hz]
    J['head'] = [0, nk, L['neck_z']]
    lx = [np.median(X[(Y < cr) & (Y > cr - .08) & (X < 0) & (Z > L['back_z'] - .02)]), np.median(X[(Y < cr) & (Y > cr - .08) & (X > 0) & (Z > L['back_z'] - .02)])]
    J['legL'] = [lx[0], cr + 0.03, hz]; J['legR'] = [lx[1], cr + 0.03, hz]
    # arms: hand = most lateral point per side between crotch and neck; shoulder below the neck at ~80% of shoulder half-width
    armseg = {}
    for nm, sg in (('armL', -1), ('armR', 1)):
        band = (Y > cr) & (Y < nk + 0.12) & (X * sg > 0) & (Z > L['back_z'] - .02)
        ii = np.where(band)[0]; tip = ii[np.argmax(X[ii] * sg)]
        sx = sg * max(L['hip_hw'] * 0.9, 0.05)   # torso width at the hips (arms never reach there) -> shoulder socket
        sy = nk - 0.012; J[nm] = [sx, sy, float(np.median(Z[(np.abs(Y - sy) < .02) & (np.abs(X - sx) < .04)])) if ((np.abs(Y - sy) < .02) & (np.abs(X - sx) < .04)).any() else hz]
        armseg[nm] = (np.array(J[nm]), P[tip] / h)
        # pivot a quarter of the way down the arm (like the hand-made Max rig): the upper sleeve then blends into the
        # chest instead of swinging as a rigid plank when the driver lowers/raises the arm
        J[nm] = list(armseg[nm][0] + ARM_PIVOT * (armseg[nm][1] - armseg[nm][0]))
    if len(tail_idx):
        tc = P[tail_idx] / h
        base = tc[tc[:, 2] > np.percentile(tc[:, 2], 80)].mean(0); tip = tc[tc[:, 2] < np.percentile(tc[:, 2], 15)].mean(0)
    else:
        base = np.array([0, cr + .05, L['back_z']]); tip = base + [0, .05, -.1]
    J['tail'] = list(base); J['tail2'] = list((base + tip) / 2)
    for k, v in over.get('joint', {}).items(): J[k] = v
    # --- seeds
    S = {}
    S['head'] = np.where(Y > nk + 0.07)[0]
    S['chest'] = np.where((Y > J['chest'][1]) & (Y < nk - 0.03) & (np.abs(X) < L['hip_hw'] * 0.6) & (Z > L['back_z'] - .01))[0]
    S['hips'] = np.where((Y > cr + 0.015) & (Y < J['chest'][1] - 0.03) & (np.abs(X) < L['hip_hw'] * 0.75) & (Z > L['back_z'] - .01))[0]
    for nm, sg in (('legL', -1), ('legR', 1)):
        S[nm] = np.where((Y < cr - 0.03) & (X * sg > 0.01) & (Z > L['back_z'] - .03))[0]
    for nm in ('armL', 'armR'):
        a, b = armseg[nm]; sg = np.sign(a[0]); seeds = []
        for t in np.linspace(ARM_PIVOT + 0.2, 1, 8):
            c = a * (1 - t) + b * t
            d = np.linalg.norm(P / h - c, axis=1); ok = (X * sg > abs(a[0]) + 0.01) & (d < 0.06)
            if ok.any(): seeds.append(np.where(ok)[0][np.argmin(d[ok])])
        tipd = np.linalg.norm(P / h - b, axis=1); seeds += list(np.where(tipd < 0.03)[0])
        S[nm] = np.array(sorted(set(seeds)), np.int64); L[nm + '_tip'] = list(np.round(b, 3))
        d = b - a; L[nm + '_elev'] = float(np.arctan2(d[1], abs(d[0])))   # arm elevation above horizontal (outward), radians
    # a raised paw can reach above the head-seed line: drop head seeds near either arm (capsule around shoulder->hand)
    near_arm = np.zeros(len(P), bool)
    for nm in ('armL', 'armR'):
        a_, b_ = armseg[nm]; ab = b_ - a_; t = np.clip(((P / h - a_) @ ab) / (ab @ ab), 0, 1)
        near_arm |= np.linalg.norm(P / h - (a_ + t[:, None] * ab), axis=1) < 0.075
    hd0 = len(S['head']); S['head'] = S['head'][~near_arm[S['head']]]
    if hd0 - len(S['head']): log(f'  head seeds: dropped {hd0-len(S["head"])} near a raised arm')
    if len(tail_idx):
        tc = P[tail_idx, 2]; o = np.argsort(-tc)
        S['tail'] = tail_idx[o[:max(3, len(o) // 4)]]; S['tail2'] = tail_idx[o[-max(3, len(o) // 3):]]
    else:
        S['tail'] = S['hips'][:0]; S['tail2'] = S['hips'][:0]
    Jm = {k: (np.array(v, float) * h).tolist() for k, v in J.items()}
    return Jm, S, L

def build_quad_rig(m, H, log=print, over=None, full=None):
    if full is not None: pass
    """On-all-fours model facing +Z: front legs -> armL/armR, back legs -> legL/legR, chest = front half, hips = rear half."""
    P = m['P']; h = H; Y, X, Z = P[:, 1] / h, P[:, 0] / h, P[:, 2] / h; over = over or {}
    L = {}
    low = Y < 0.08
    # split paws front/back by z
    zf = np.percentile(Z[low], 75); zb = np.percentile(Z[low], 25); zm = (zf + zb) / 2
    # belly height: lowest y with geometry at x~0 between the legs
    belly = None
    for y in np.arange(0.05, 0.7, 0.005):
        s = (np.abs(Y - y) < 0.008) & (np.abs(X) < 0.03) & (Z > zb) & (Z < zf)
        if s.sum() >= 2: belly = y; break
    belly = over.get('belly', belly or .3); L['belly'] = belly
    zmin, zmax = Z.min(), Z.max()
    # neck: thinnest vertical extent (height) along z in front half
    best = (9, None)
    for z in np.arange(zm, zmax - 0.05, 0.01):
        s = np.abs(Z - z) < 0.012
        if s.sum() < 4: continue
        d = np.percentile(Y[s], 97) - np.percentile(Y[s], 3)
        if d < best[0]: best = (d, z)
    nz = over.get('neck_z', best[1] if best[1] else zmax - .25); L['neck_z'] = nz
    top = np.percentile(Y[(Z > zb) & (Z < zf)], 95)
    by = (belly + top) / 2
    J = {'hips': [0, by, zb + 0.05], 'chest': [0, by, zm + 0.05 * (zf - zb)], 'head': [0, np.median(Y[np.abs(Z - nz) < .02]), nz]}
    S = {}
    S['head'] = np.where(Z > nz + 0.07)[0]
    S['chest'] = np.where((Z > zm) & (Z < nz - 0.03) & (Y > belly + .01))[0]
    S['hips'] = np.where((Z < zm - 0.02) & (Z > zb - .05) & (Y > belly + .01))[0]
    for nm, sg, front in (('armL', -1, 1), ('armR', 1, 1), ('legL', -1, 0), ('legR', 1, 0)):
        zs = (Z > zm) if front else (Z < zm)
        sel = (Y < belly - 0.03) & (X * sg > 0.01) & zs
        S[nm] = np.where(sel)[0]
        J[nm] = [float(np.median(X[sel])) if sel.any() else sg * .1, belly + .02, float(np.median(Z[sel])) if sel.any() else (zf if front else zb)]
    tailm = (Z < zb - 0.06) & (Y > belly * .5)
    ti = np.where(tailm)[0]; L['tail_n'] = len(ti)
    if len(ti):
        tc = P[ti, 2]; o = np.argsort(-tc); S['tail'] = ti[o[:max(3, len(o) // 4)]]; S['tail2'] = ti[o[-max(3, len(o) // 3):]]
        t = P[ti] / h; base = t[t[:, 2] > np.percentile(t[:, 2], 80)].mean(0); tip = t[t[:, 2] < np.percentile(t[:, 2], 15)].mean(0)
    else:
        S['tail'] = S['tail2'] = np.zeros(0, np.int64); base = np.array([0, by, zb - .05]); tip = base - [0, 0, .1]
    J['tail'] = list(base); J['tail2'] = list((base + tip) / 2)
    for k, v in over.get('joint', {}).items(): J[k] = v
    return {k: (np.array(v, float) * h).tolist() for k, v in J.items()}, S, L

# ---------------------------------------------------------------- weights
def geodesic_weights(m, S, H, sigma=0.0245, log=print, crisp=(('head', 'armL'), ('head', 'armR'), ('tail', 'legL'), ('tail', 'legR'), ('tail2', 'legL'), ('tail2', 'legR'), ('armL', 'hips'), ('armR', 'hips'))):
    """Dijkstra over the welded surface graph from each bone's seed set; soft blend within sigma*H of the nearest bone.
    Pairs in `crisp` never blend (keeps the chin/jumper off the arms, tail off the legs)."""
    P, I = m['P'], m['I']; w = weld(P); n = w.max() + 1
    Pw = np.zeros((n, 3)); Pw[w] = P
    e = np.concatenate([I[:, [0, 1]], I[:, [1, 2]], I[:, [2, 0]]]); a, b = w[e[:, 0]], w[e[:, 1]]
    d = np.linalg.norm(Pw[a] - Pw[b], axis=1) + 1e-7
    G = coo_matrix((np.concatenate([d, d]), (np.concatenate([a, b]), np.concatenate([b, a]))), shape=(n, n)).tocsr()
    D = []
    for nm in BONES:
        s = np.unique(w[S[nm]]) if len(S[nm]) else []
        log(f'  {nm:6s} seeds {len(s)}')
        D.append(dijkstra(G, indices=s, min_only=True) if len(s) else np.full(n, np.inf))
    D = np.array(D); D[~np.isfinite(D)] = 1e3
    # disconnected bits (no path): fall back to euclidean distance to seeds
    bad = D.min(0) >= 1e3
    if bad.any():
        log(f'  {bad.sum()} verts unreachable -> euclidean fallback')
        for bi, nm in enumerate(BONES):
            if len(S[nm]): D[bi, bad] = np.min(np.linalg.norm(Pw[bad][:, None] - P[S[nm]][None], axis=2), 1)
    lab = np.argmin(D, 0); sig = sigma * H
    W = np.exp(-(D - D.min(0)) / sig); W[D - D.min(0) > 3 * sig] = 0
    for x, y in crisp:
        i, j = BONES.index(x), BONES.index(y)
        W[j, lab == i] = 0; W[i, lab == j] = 0
    W /= W.sum(0)
    idx4 = np.argsort(-W, 0)[:4].T; w4 = np.take_along_axis(W.T, idx4, 1); w4 /= w4.sum(1, keepdims=True)
    return idx4[w], w4[w], lab[w]

# ---------------------------------------------------------------- face features (full-res mesh + texture)
def face_features(full, tex, J, H, log=print):
    """Eyes: the white catch-light dots in the painted eyes; iris/eye centre = dark ring centroid around them.
    Mouth: tongue/mouth-pink centroid, else front-most head point in the lower head. Lid colour: fur around the eyes."""
    P, U = full['P'], full['U']; h = H
    hy = J['head'][1]
    head = (P[:, 1] > hy) & (P[:, 2] > J['head'][2])
    ii = np.where(head)[0]
    if len(ii) > 400000: ii = ii[np.random.default_rng(0).choice(len(ii), 400000, replace=False)]
    C = sample(tex, U[ii]).astype(int); Q = P[ii]
    out = {}
    mx, mn = C.max(1), C.min(1); lum = C.mean(1)
    from scipy.spatial import cKDTree
    # catch-lights: small white spots surrounded by dark iris (white fur has light neighbours, so it is rejected)
    white = (mn > 200) & (mx - mn < 45)
    tree = cKDTree(Q)
    wi = np.where(white)[0]
    if len(wi) > 30000: wi = wi[np.random.default_rng(1).choice(len(wi), 30000, replace=False)]
    catch = np.zeros(len(Q), bool)
    if len(wi):
        _, nb = tree.query(Q[wi], k=80)
        nl = lum[nb]; dark = (nl < 85).mean(1); light = (nl > 180).mean(1)
        catch[wi[(dark > 0.3) & (light < 0.45)]] = True
    eyes = []
    for sg in (-1, 1):
        s = catch & (Q[:, 0] * sg > 0.005 * h)
        if s.sum() < 3: continue
        pts = Q[s]
        # densest catch-light cluster on this side
        t2 = cKDTree(pts); dens = np.array([len(x) for x in t2.query_ball_point(pts, 0.03 * h)])
        c = pts[np.argmax(dens)]
        for _ in range(3):
            dd = np.linalg.norm(pts - c, axis=1); c = pts[dd < 0.03 * h].mean(0)
        hl = c
        # eye disc: dark/iris pixels + white within radius of the highlight, excluding far fur
        dd = np.linalg.norm(Q - hl, axis=1); near = dd < 0.07 * h
        lum = C.mean(1)
        furcol = np.median(C[(dd > 0.09 * h) & (dd < 0.13 * h)], 0) if ((dd > .09 * h) & (dd < .13 * h)).any() else np.array([120, 90, 70])
        # iris = pixels that differ from fur colour (hue) or are the catchlight
        diff = np.linalg.norm(C - furcol, axis=1)
        isr = near & ((diff > 45) | white)
        if isr.sum() > 10:
            ep = Q[isr]; c2 = ep.mean(0)
            for _ in range(3):
                d2 = np.linalg.norm(ep - c2, axis=1); r = np.percentile(d2, 80); c2 = ep[d2 < r * 1.2].mean(0)
            rad = np.percentile(np.linalg.norm(ep - c2, axis=1), 72)
        else:
            c2, rad = hl, 0.045 * h
        eyes.append(dict(side=sg, c=c2, hl=hl, r=rad, fur=furcol))
    if len(eyes) == 2:
        L_, R_ = sorted(eyes, key=lambda e: e['side'])
        # enforce symmetry (models are symmetric; averages out texture noise)
        cx = (abs(L_['c'][0]) + abs(R_['c'][0])) / 2; cy = (L_['c'][1] + R_['c'][1]) / 2; cz = (L_['c'][2] + R_['c'][2]) / 2
        r = float(np.clip((L_['r'] + R_['r']) / 2, 0.025 * h, 0.08 * h))
        fur = ((L_['fur'] + R_['fur']) / 2).round().astype(int)
        out['eyes'] = [[-cx, cy, cz], [cx, cy, cz]]; out['eyeR'] = r
        out['lid'] = '#%02x%02x%02x' % tuple(int(x) for x in fur)
        # angle the lids follow: the surface normal around the eye (yaw)
        nn = []
        for e in (L_, R_):
            sel = np.linalg.norm(P[ii] - e['c'], axis=1) < r
            n = full['N'][ii][sel].mean(0) if sel.any() else np.array([0, 0, 1.]); nn.append(n / np.linalg.norm(n))
        out['eyeYaw'] = float(np.arctan2(nn[1][0], nn[1][2]) - np.arctan2(nn[0][0], nn[0][2])) / 2
        log(f'  eyes at ±{cx:.4f},{cy:.4f},{cz:.4f} r {r:.4f} yaw {out["eyeYaw"]:.2f} lid {out["lid"]}')
    else:
        log('  WARN eyes not found (no catch-lights)'); out['eyes'] = None
    # mouth / tongue: densest cluster of saturated pink below the eyes near the centre line
    pink = (C[:, 0] > 150) & (C[:, 0] - C[:, 1] > 60) & (C[:, 2] > 60) & (C[:, 0] - C[:, 2] > 25) & (np.abs(Q[:, 0]) < 0.08 * h)
    if out.get('eyes'): pink &= Q[:, 1] < out['eyes'][0][1] - 0.02 * h
    if pink.sum() > 20:
        pm = Q[pink]; tp = cKDTree(pm); dens = np.array([len(x) for x in tp.query_ball_point(pm, 0.02 * h)])
        cl = pm[np.linalg.norm(pm - pm[np.argmax(dens)], axis=1) < 0.05 * h]
        log(f'  tongue cluster {len(cl)}/{len(pm)} pink verts')
        pm = cl
    if pink.sum() > 20 and len(pm) > 10:
        mo = np.array([0, np.percentile(pm[:, 1], 95), np.percentile(pm[:, 2], 90)])   # top of the tongue = mouth line
        out['mouth'] = mo.tolist(); log(f'  mouth (tongue) {np.round(mo, 4)}')
    else:
        ey = out['eyes'][0][1] if out.get('eyes') else hy + 0.15 * h
        s = (Q[:, 1] < ey - 0.03 * h) & (Q[:, 1] > hy) & (np.abs(Q[:, 0]) < .04 * h)
        mo = Q[s][np.argmax(Q[s][:, 2])] if s.any() else np.array([0, hy + .1 * h, .2 * h])
        mo = np.array([0, mo[1] - 0.02 * h, mo[2]]); out['mouth'] = mo.tolist(); log(f'  mouth (front-most lower head) {np.round(mo, 4)}')
    return out

# ---------------------------------------------------------------- export
def export_bin(path, m, si, sw, hdr):
    P, N, U, I = m['P'], m['N'], m['U'], m['I']
    nv, ni = len(P), I.size
    assert nv < 65536, 'too many verts for u16 indices'
    hdr = dict(hdr); hdr.update(nv=int(nv), ni=int(ni))
    hdr['layout'] = ['pos f32x3', 'nor i8x3', 'uv u16x2', 'idx u16', 'skinIndex u8x4', 'skinWeight u8x4']
    js = json.dumps(hdr, separators=(',', ':')).encode(); js += b' ' * ((4 - len(js) % 4) % 4)
    wq = np.round(sw * 255).astype(np.int64)
    wq[:, 0] += 255 - wq.sum(1)   # exact 255 sum
    parts = [P.astype(np.float32).tobytes(), np.clip(np.round(N * 127), -127, 127).astype(np.int8).tobytes(),
             np.clip(np.round(U * 65535), 0, 65535).astype(np.uint16).tobytes(), I.astype(np.uint16).ravel().tobytes(),
             si.astype(np.uint8).tobytes(), np.clip(wq, 0, 255).astype(np.uint8).tobytes()]
    with open(path, 'wb') as f:
        f.write(struct.pack('<II', MAGIC, len(js))); f.write(js)
        for p in parts:
            f.write(p); f.write(b'\0' * ((4 - len(p) % 4) % 4))
    return os.path.getsize(path)

def read_bin(path):
    b = open(path, 'rb').read(); mg, hl = struct.unpack('<II', b[:8]); assert mg == MAGIC
    hdr = json.loads(b[8:8 + hl]); o = 8 + hl; nv, ni = hdr['nv'], hdr['ni']
    def take(dt, n):
        nonlocal o; a = np.frombuffer(b, dt, n, o); o += n * np.dtype(dt).itemsize; o = (o + 3) & ~3; return a
    return hdr, dict(P=take(np.float32, nv * 3).reshape(-1, 3), N=take(np.int8, nv * 3).reshape(-1, 3), U=take(np.uint16, nv * 2).reshape(-1, 2),
                     I=take(np.uint16, ni).reshape(-1, 3), si=take(np.uint8, nv * 4).reshape(-1, 4), sw=take(np.uint8, nv * 4).reshape(-1, 4))

# Max's driver (pbr/max2.js) rests his arms at rotation.z = +0.10 (armL) and -1.28 (armR). Those values were tuned for
# Max's modelled arm angles; armRest gives the z rotations that put THIS model's arms at the same final angles.
MAX_ELEV = {'armL': -0.958, 'armR': 0.271}   # measured by this pipeline on Max's GLB (see README)
MAX_REST = {'armL': 0.10, 'armR': -1.28}
def arm_rest(L):
    out = []
    for nm in ('armL', 'armR'):
        e = L.get(nm + '_elev')
        if e is None: out.append(MAX_REST[nm]); continue
        # armR (+x): +rz raises the arm; armL (-x): +rz lowers it
        out.append(round(MAX_REST[nm] + (e - MAX_ELEV[nm]) * (1 if nm == 'armL' else -1), 3))
    return out
