#!/bin/bash
# builds pbr-mock.html from index.html: PBR core before the game, modules after; no app.js (no update banner / service worker registration)
cd "$(dirname "$0")"
python3 - <<'PY'
s=open('index.html').read()
a='<script src="app.js" crossorigin="anonymous"></script>'
assert s.count(a)==1
s=s.replace(a,'<script src="pbr/core.js"></script>\n<!-- PBR materials (tex/light/mat) removed from the mock on request; files kept in pbr/ -->\n<script src="pbr/max2.js"></script>\n<script src="pbr/max2wear.js"></script>\n<script src="pbr/npc3d.js"></script>')
s=s.replace("window.APPV='","window.APPV='pbr-mock-",1)
s=s.replace('<title>',"<title>PBR mock · ",1)
s=s.replace("location.href='pupkart.html?mw=1'","location.href='pupkart-mock.html?mw=1'")
open('pbr-mock.html','w').write(s)
# Pupkart test copy: same save sandbox, new Max in the kart, returns to the test island
k=open('pupkart.html').read()
a='<script src="lib/three.min.js"></script>';assert k.count(a)==1
k=k.replace(a,a+'\n<script src="pbr/core.js"></script>',1)
assert k.count("location.replace('index.html?kart=1')")==1
k=k.replace("location.replace('index.html?kart=1')","location.replace('pbr-mock.html?kart=1')")
k=k.replace('</body>','<script src="pbr/max2kart.js"></script>\n<script src="pbr/npc3d.js"></script>\n</body>')
k=k.replace('<title>','<title>MOCK · ',1)
open('pupkart-mock.html','w').write(k)
PY
echo built pbr-mock.html
