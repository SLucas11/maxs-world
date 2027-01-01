#!/usr/bin/env python3
"""Tripo-style GLB -> Max's World skinned character (.bin + textures + review contact sheet).
usage: python3 make_char.py <in.glb> <name> [--front +X] [--up +Y] [--pose upright|quad] [--tris 8000] [--height 0.78186]
                            [--out /home/claude/maxs-world/pbr/chars] [--comp auto|all|3,5] [--rig over.json] [--no-sheet]
"""
import argparse, os, sys, json, subprocess, time
import numpy as np
from PIL import Image
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE)
import charlib as C

ap = argparse.ArgumentParser()
ap.add_argument('glb'); ap.add_argument('name')
ap.add_argument('--front', default='+X', help='axis the character faces in the GLB (Tripo exports so far: +X)')
ap.add_argument('--up', default='+Y')
ap.add_argument('--pose', default='upright', choices=['upright', 'quad'])
ap.add_argument('--tris', type=int, default=8000)
ap.add_argument('--height', type=float, default=C.MAX_HEIGHT, help='model-space height (Max = 0.78186, renders at the same size with the same scale)')
ap.add_argument('--out', default='/home/claude/maxs-world/pbr/chars')
ap.add_argument('--work', default=None, help='scratch dir (default /home/claude/t/<name>/work)')
ap.add_argument('--sheet', default=None, help='contact sheet dir (default /home/claude/t/<name>)')
ap.add_argument('--comp', default='auto', help="components to keep: auto (tallest + bits inside it), all, or ids like 0,3")
ap.add_argument('--rig', default=None, help='JSON overrides: {"crotch":.2,"neck":.5,"joint":{"head":[x,y,z] (fractions of height)},"no_tail":true}')
ap.add_argument('--sigma', type=float, default=0.0245, help='weight blend width, fraction of height')
ap.add_argument('--no-crop', action='store_true', help='keep the full texture atlas even if the character uses only part of it')
ap.add_argument('--no-sheet', action='store_true')
ap.add_argument('--q', type=int, default=85, help='jpeg quality')
A = ap.parse_args()
name = A.name; work = A.work or f'/home/claude/t/{name}/work'; sheet = A.sheet or f'/home/claude/t/{name}'
os.makedirs(work, exist_ok=True); os.makedirs(A.out, exist_ok=True); os.makedirs(sheet, exist_ok=True)
t0 = time.time(); log = lambda *a: print(f'[{time.time()-t0:6.1f}s]', *a, flush=True)
H = A.height

log('decode', A.glb)
subprocess.run(['node', os.path.join(HERE, 'decode.mjs'), A.glb, work], check=True)
meta = json.load(open(os.path.join(work, 'meta.json')))
full = C.load_mesh(work)
log(f'{len(full["P"])} verts {len(full["I"])} tris; selecting character')
keep = C.select_character(full, A.comp, up='XYZ'.index(A.up[1]), log=log)
if not keep.all():
    full = C.submesh(full, keep); C.save_mesh(work, 'sel', full); stag = 'sel_'
else:
    stag = ''
log(f'character: {len(full["I"])} tris -> simplify to {A.tris}')
subprocess.run(['node', os.path.join(HERE, 'simp.mjs'), work, stag, 'lo', str(A.tris)], check=True)
lo = C.load_mesh(work, 'lo')

# orientation + normalisation (computed on the full-res character, applied to both)
R = C.rot_front_up(A.front, A.up)
T = C.normalise(full, R, H)
full = C.apply(full, T); lo = C.apply(lo, T)

log(f'normalised: height {full["P"][:,1].max():.4f} bbox {np.round(full["P"].min(0),3)} {np.round(full["P"].max(0),3)}')

# texture crop: if the character only uses part of the atlas (scene with props), crop the UV rect and remap
tex_col = Image.open(os.path.join(work, meta['col'])).convert('RGB')
tex_nrm = Image.open(os.path.join(work, meta['nrm'])).convert('RGB') if meta.get('nrm') else None
u0, v0 = lo['U'].min(0); u1, v1 = lo['U'].max(0)
crop = None
if not A.no_crop and (u1 - u0) * (v1 - v0) < 0.7 and u0 >= 0 and v0 >= 0 and u1 <= 1 and v1 <= 1:
    W, Hh = tex_col.size; pad = 8
    box = (max(0, int(u0 * W) - pad), max(0, int(v0 * Hh) - pad), min(W, int(np.ceil(u1 * W)) + pad), min(Hh, int(np.ceil(v1 * Hh)) + pad))
    crop = box; log(f'cropping texture atlas to {box} ({(u1-u0)*(v1-v0)*100:.0f}% used)')
    for m in (lo, full):
        m['U'] = (m['U'] * [W, Hh] - [box[0], box[1]]) / [box[2] - box[0], box[3] - box[1]]
    tex_col = tex_col.crop(box); tex_nrm = tex_nrm.crop(box) if tex_nrm else None

# rig
over = json.load(open(A.rig)) if A.rig else {}
log(f'rig ({A.pose})')
build = C.build_upright_rig if A.pose == 'upright' else C.build_quad_rig
J, S, L = build(lo, H, log=log, over=over, full=full)
log('  landmarks', json.dumps({k: (round(v, 3) if isinstance(v, float) else v) for k, v in L.items() if k != 'neck_profile'}))
si, sw, lab = C.geodesic_weights(lo, S, H, sigma=A.sigma, log=log)
cnt = {b: int((lab == i).sum()) for i, b in enumerate(C.BONES)}; log('  verts per bone', cnt)

# face
log('face features')
ff = C.face_features(full, np.asarray(tex_col), J, H, log=log)

ar = C.arm_rest(L)
hdr = dict(arm=dict(restL=ar[0], restR=ar[1], quadL=round(ar[0] + 0.51, 3), quadR=round(ar[1] - 0.69, 3)), legLen=round(float(min(J['legL'][1], J['legR'][1])), 5), k=round(1.6 * H / C.MAX_HEIGHT, 5), bones=C.BONES, parent=C.PARENT, joint=[[round(float(x), 5) for x in J[b]] for b in C.BONES],
           mouth=[round(float(x), 5) for x in ff['mouth']], height=round(float(full['P'][:, 1].max()), 5), pose=A.pose, name=name,
           src=os.path.basename(A.glb), tex=dict(col=[f'{name}_col512.jpg', f'{name}_col1k.jpg'], nrm=[f'{name}_nrm512.jpg', f'{name}_nrm1k.jpg']))
if ff.get('eyes'):
    # npc3d.js / max2.js lid convention: eyes = [x,y,z,rx,ry,rz,yaw] for the +x eye (mirrored for the other); the lid group sits at
    # the TOP of the eye and the lid cap (radii rx,ry,rz) slides down ry*blink from there. eyeC/eyeR = detected disc centre + radius.
    e, r = ff['eyes'][1], ff['eyeR']
    hdr['eyes'] = [round(float(x), 5) for x in (e[0], e[1] + r, e[2], r * 1.02, r * 1.1, r * 0.5, ff['eyeYaw'])]
    hdr['eyeC'] = [round(float(x), 5) for x in e]; hdr['eyeR'] = round(r, 5); hdr['lid'] = ff['lid']
if ff.get('eyes') and ff['eyes'][0][2] < J['head'][2]:
    log('  WARN the eyes are behind the neck: the model probably faces another way - rerun with a different --front')
out_bin = os.path.join(A.out, name + '.bin')
sz = C.export_bin(out_bin, lo, si, sw, hdr)
tot = sz
for s, tag in ((512, '512'), (1024, '1k')):
    f = os.path.join(A.out, f'{name}_col{tag}.jpg'); tex_col.resize((s, s), Image.LANCZOS).save(f, quality=A.q, optimize=True); tot += os.path.getsize(f)
    if tex_nrm:
        f = os.path.join(A.out, f'{name}_nrm{tag}.jpg'); tex_nrm.resize((s, s), Image.LANCZOS).save(f, quality=A.q, optimize=True); tot += os.path.getsize(f)
log(f'wrote {out_bin} ({sz/1024:.0f} KB), total with textures {tot/1024:.0f} KB')
json.dump(dict(header=hdr, landmarks={k: v for k, v in L.items()}, crop=crop, labels_per_bone=cnt), open(os.path.join(work, 'report.json'), 'w'), indent=1, default=float)
np.save(os.path.join(work, 'lab.npy'), lab)

if not A.no_sheet:
    log('render contact sheets')
    subprocess.run(['node', os.path.join(HERE, 'render.js'), A.out, name, sheet], check=True)
log('done')
