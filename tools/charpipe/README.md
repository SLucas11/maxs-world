# Character pipeline: Tripo GLB → Max's World skinned character

```
python3 make_char.py <in.glb> <name> [--front +X] [--pose upright|quad] [--tris 8000] [--height 0.78186]
                     [--out /home/claude/maxs-world/pbr/chars] [--comp auto|all|0,3] [--rig over.json] [--no-sheet]
```

It takes about 15 s per model. It writes:

| file | what |
|---|---|
| `<out>/<name>.bin` | skinned mesh in the max2.bin format (below) |
| `<out>/<name>_col512.jpg`, `_col1k.jpg` | base colour (flipY=false, sRGB) |
| `<out>/<name>_nrm512.jpg`, `_nrm1k.jpg` | tangent-space normal map |
| `/home/claude/t/<name>/<name>_views.png` | turntable, weight colours, joint/eye/mouth markers, face close-up |
| `/home/claude/t/<name>/<name>_poses.png` | rig test: driver rest, walk, all fours, head turn/up, arms raise, hold tool, sit, tail wag, curl |
| `/home/claude/t/<name>/work/report.json` | landmarks, header, verts per bone (for debugging) |

Extra review tiles: `TILES="pose,view,t|w|m,zoom,targetY;..." COLS=5 node render.js <charsDir> <name> <outDir>` writes `<name>_custom.png`. Poses and views are listed in `render.html`. `t` = textured, `w` = weight colours, `m` = textured + markers.

Only the installed tools are used: node (the meshoptimizer JS in `../mo/js`, playwright for renders) and python (numpy/scipy/PIL).

## Steps
1. **decode.mjs**: reads the GLB, undoes EXT_meshopt_compression / KHR_mesh_quantization, applies node transforms and dumps pos/nor/uv/idx plus the textures.
2. **Pick the character** (`charlib.select_character`): it finds the connected components, keeps the *tallest* large one (props such as beds and kennels are wide, not tall) and adds any small pieces inside its bounding box. The log lists the components. Use `--comp all` or `--comp 2,5` to override.
3. **simp.mjs**: meshopt `simplifyWithAttributes` down to `--tris` (8000), keeping UV seams.
4. **Normalise**: rotates `--front` to +Z (and `--up` to +Y), puts the feet on y=0, centres on the feet/torso and scales to `--height`. The default is Max's height, 0.78186, so every character renders at Max's size with the same scale factor (npc3d `rel` adjusts from there).
5. **Landmarks** (on the dense mesh, in fractions of height):
   - crotch: where the gap between the legs closes
   - neck: thinnest part of the central column
   - torso back plane
   - hip width
   - hand tips: the most lateral points
   - tail: geometry behind the back plane, below the neck
6. **Joints + seeds → geodesic auto-rig**: Dijkstra on the welded surface from each bone's seed set, with a soft blend of 0.0245×height. Head↔arms, tail↔legs and arms↔hips never blend. Head seeds near a raised arm are dropped, because a waving paw can reach above the head line. Each arm pivots a quarter of the way down the arm, like the hand-made Max rig, so the upper sleeve blends into the chest.
7. **Face** (dense mesh + texture):
   - eyes: white catch-light dots that have dark pixels around them; white fur is rejected. The eye disc is found around them.
   - mouth: densest saturated-pink (tongue) cluster below the eyes. If there is none, the front-most lower-head point is used.
   - lid colour: fur sampled around the eyes.
8. **Export** + textures (cropped to the used UV rect when the character uses <70 % of the atlas) + contact sheets.

## .bin format (identical to pbr/max2/max2.bin, extra header fields are additive)
`u32 magic 0x3258414d`, `u32 headerLen`, JSON header, then each array padded to 4 bytes:
`pos f32×3·nv`, `nor i8×3·nv` (normalized), `uv u16×2·nv` (normalized), `idx u16·ni`, `skinIndex u8×4·nv`, `skinWeight u8×4·nv` (normalized, sums to 255).

Header (model units, feet at y=0, facing +Z, +X = the character's left = armR side):
- `nv, ni, layout`
- `bones` – always `hips chest head armL armR legL legR tail tail2`
- `parent` – `[null,hips,chest,chest,chest,hips,hips,hips,tail]`
- `joint` – world bind positions per bone
- `height` – model height
- `k` – 1.6·height/0.78186, Max's k, for offsets written in Max's rig units
- `mouth [x,y,z]` – top of the tongue / mouth line: held items, speech bubbles
- `eyes [x,y,z,rx,ry,rz,yaw]` – npc3d/max2 lid convention for the +X eye (mirror x for the other). The lid group sits at the **top** of the eye and the cap (radii rx,ry,rz) slides down ry·blink.
- `eyeC [x,y,z]`, `eyeR` – detected eye-disc centre (+X eye) and radius
- `lid "#rrggbb"` – sampled fur colour around the eyes (texture value; the lit fur reads darker)
- `arm {restL,restR,quadL,quadR}` – arm z-rotations that reproduce Max's driver look for this model's modelled arm angles. Max = `.10/-1.28/.61/-1.97`. `quad* = rest* + .51 / -.69`.
- `legLen` – hip-joint height. Scale the sit drop by it (Max's driver uses `.1`, which is `.68·legLen` at Max's proportions).
- `pose` (upright|quad), `name`, `src`, `tex {col:[512,1k], nrm:[512,1k]}`

## Checking a new character
1. Look at `_views.png`:
   - weight colours: head blue, chest yellow, hips white, armL red, armR green, legL magenta, legR orange, tail cyan, tail2 brown
   - markers: cyan eye discs, yellow lid anchors, red mouth, magenta joints
2. Look at `_poses.png`. Arms should hang at the side in "driver rest". The head turn must carry the ears and chin fur and leave the jumper behind. The tail wag must not move the legs.
3. If the character faces the wrong way, the log warns ("eyes behind the neck"). Rerun with `--front -X/+Z/-Z`.
4. If a landmark is off, pass `--rig over.json`, for example `{"crotch":0.12,"neck":0.42,"joint":{"head":[0,0.43,0.09]},"no_tail":true}`. Values are fractions of height.

## Notes
- `MAX_ELEV` in charlib.py is the arm elevation this pipeline measures on Max's GLB. It calibrates `arm.rest*` so Max gets exactly `.10/-1.28`. Don't change it unless the arm landmark code changes; if it does, re-run on Max and copy the new `armL_elev/armR_elev` from the log.
- `--pose quad` (model standing on all fours) is a first pass. It maps front legs → armL/armR, back legs → legL/legR, chest = front half, hips = rear half. It has only been smoke-tested (it runs); no quadruped model was available, so check the sheets. The current drivers assume an upright bind pose, so a quad model also needs driver changes.
- Verified on the Max GLB, output `maxpipe` in /home/claude/t/maxpipe:
  - `compare_poses.png` shows the original max2.bin against the pipeline result.
  - Pipeline eyes `[.0857,.575,.116,.043,.046,.021,.35]` against the hand-tuned `[.0848,.563,.117,.043,.048,.021,.38]`.
