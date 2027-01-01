#!/bin/bash
# builds pbr-mock.html from index.html: PBR core before the game, modules after; no app.js (no update banner / service worker registration)
cd "$(dirname "$0")"
python3 - <<'PY'
s=open('index.html').read()
a='<script src="app.js" crossorigin="anonymous"></script>'
assert s.count(a)==1
s=s.replace(a,'<script src="pbr/core.js"></script>\n<script src="pbr/tex.js"></script>\n<script src="pbr/light.js"></script>\n<script src="pbr/mat.js"></script>')
s=s.replace("window.APPV='","window.APPV='pbr-mock-",1)
s=s.replace('<title>',"<title>PBR mock · ",1)
open('pbr-mock.html','w').write(s)
PY
echo built pbr-mock.html
