// ===== Max's World PBR MOCK: mat (material enrichment) =====
// Classifies every material the core hands us and gives it physically-plausible roughness/metalness plus surface detail:
//  - materials that already wear a patterned canvas map (house walls/roofs, furniture grain, fabrics, paths, floors, bark,
//    leaves, rocks) get a normal map DERIVED from that same map, so grooves line up with the painted bricks/tiles/planks;
//  - plain-coloured, stretched unit boxes/cylinders get WORLD-SPACE triplanar detail (dominant-axis on phones) from tex.js;
//  - terrainMat gets grass/sand/dirt/rock/snow detail normals using its own surf weights;
//  - sea/river water gets two scrolling normal layers + low roughness so the PMREM sky reflects.
// Everything is restored exactly on switch-off. No top-level bindings: the game owns the global lexical scope.
(function(){
'use strict';
var MW=window.MWPBR;if(!MW||!window.THREE)return;
var TH=window.THREE;
function gv(f){try{return f()}catch(e){return undefined}}
var Q=new URLSearchParams(location.search);

// ---------------------------------------------------------------- state
var ORIG=new WeakMap();      // material -> snapshot of everything we may change
var REC=new WeakMap();       // material -> {cat,kind,mode,U}
var DER=new WeakMap();       // map image -> derived normal(+rough alpha) DataTexture
var DERL=[];                 // derived textures (for dispose)
var KT={};                   // kind -> packed world-detail DataTexture
var TERR=null,WATT=null;     // terrain pair textures / water normal texture
var CATU={};                 // category -> shared uniforms for the world-detail shader
var STATS={};                // category -> material count (this switch-on)
var DOGS=new WeakSet(),dogT=0;
var IMGTAG=null,imgT=0;      // map image -> tag ('h:brick','f:grain','p:cobble','fl:wood','wl:brick','n:bark'...)
var FMCTAG=new WeakMap(),fmcT=0;
var low=false,S=256,maps=true,on=false;
var INJ={};       // injection results by tag (debug)

// ---------------------------------------------------------------- category table
// rough: fixed preset or [min,max] clamp of the author's value; metal: metalness; env: envMapIntensity (only where it matters)
// kind: tex.js kind for world detail; nS: normal strength; rA: roughness variation; aS: albedo detail; dn: normalScale for derived maps
var CAT={
  terrain:{},
  water:{env:1.25},
  wood:{kind:'wood_grain',rough:[.5,.72],nS:.5,rA:.28,aS:.32,dn:.5},
  paint:{kind:'wood_grain',rough:.66,nS:.32,rA:.2,aS:.12,dn:.5},       // merged vertex-coloured trims, fences, piers
  roof:{kind:'roof_tile',rough:.7,nS:.6,rA:.3,aS:.25,dn:1.25},
  metalroof:{kind:'metal_brushed',rough:.42,metal:.45,nS:.25,rA:.25,aS:0,dn:.9,env:1.1},
  brick:{kind:'brick',rough:.86,nS:.6,rA:.25,aS:.2,dn:1.1},
  stone:{kind:'stone_wall',rough:.84,nS:.55,rA:.25,aS:.2,dn:1.1},
  plaster:{kind:'plaster',rough:.9,nS:.3,rA:.15,aS:.1,dn:.55},
  rock:{kind:'rock',rough:.86,nS:.65,rA:.25,aS:.22,dn:1.1},
  path:{kind:'cobble',rough:.84,nS:.55,rA:.25,aS:.2,dn:1.0},
  floor:{kind:'wood_plank',rough:null,nS:.3,rA:.2,aS:.1,dn:.6},       // interior floors keep the game's per-floor roughness
  wallpaper:{kind:'plaster',rough:.9,nS:.2,rA:.1,aS:.06,dn:.35},
  metal:{kind:'metal_brushed',rough:[.2,.42],nS:.14,rA:.35,aS:0,dn:.5,env:1.2},
  glass:{rough:.05,env:1.0},
  foliage:{kind:'leaf',rough:.72,nS:.45,rA:.2,aS:.15,dn:.9},
  bark:{kind:'bark',rough:.9,nS:.7,rA:.2,aS:.2,dn:1.3},
  fabric:{kind:'fabric',rough:.93,nS:.35,rA:.12,aS:.18,dn:.5},
  snow:{kind:'snow',rough:.6,nS:.3,rA:.3,aS:.05,dn:.5},
  sand:{kind:'sand',rough:.9,nS:.45,rA:.2,aS:.15,dn:.8},
  grass:{kind:'grass',rough:.9,nS:.45,rA:.15,aS:.15,dn:.8},
  glossy:{env:1.1},                    // GLO(): ceramics, lacquer, painted toys that the author made shiny
  plastic:{rough:'plastic'},           // plain saturated colours (toys, signs, flowers): a touch smoother, no maps
  print:{},                            // pictures, signs, screens: untouched
  vc:{},                               // other vertex-coloured meshes (fronds, tufts): untouched
  fur:{},                              // dogs: untouched
  skip:{}                              // basic/emissive/sprites/etc.
};
// own fallback tile sizes (metres per tile) when tex.js gives none
var SCALE={grass:2,sand:2,rock:1.5,dirt:2,cobble:1.5,wood_plank:1,wood_grain:.6,bark:.8,roof_tile:1,brick:1,stone_wall:1.5,plaster:1.5,fabric:.25,metal_brushed:.5,water:3,leaf:.5,snow:2};

// ---------------------------------------------------------------- helpers
function hsv(c){var r=c.r,g=c.g,b=c.b,mx=Math.max(r,g,b),mn=Math.min(r,g,b),d=mx-mn,h=0;
  if(d>1e-5){if(mx===r)h=((g-b)/d)%6;else if(mx===g)h=(b-r)/d+2;else h=(r-g)/d+4;h*=60;if(h<0)h+=360}return{h:h,s:mx>0?d/mx:0,v:mx}}
function texImg(t){return t&&t.image||null}

// tag every known canvas-map image by the cache it came from
function buildImgTags(){var m=new Map(),add=function(t,tag){var im=texImg(t);if(im&&!m.has(im))m.set(im,tag)};
  gv(function(){Object.keys(TXC).forEach(function(k){add(TXC[k],'h:'+k.split('|')[0])})});
  gv(function(){Object.keys(FT).forEach(function(k){add(FT[k],'f:'+k)})});
  gv(function(){Object.keys(PATHT).forEach(function(k){add(PATHT[k],'p:'+k)})});
  gv(function(){Object.keys(FTEX).forEach(function(k){if(FTEX[k])m.set(FTEX[k],'fl:'+k)})});
  gv(function(){Object.keys(WTEX).forEach(function(k){if(WTEX[k])m.set(WTEX[k],'wl:'+k)})});
  gv(function(){add(barkTex,'n:bark')});gv(function(){add(leafTex,'n:leaf')});gv(function(){add(natRockT,'n:rock')});
  gv(function(){add(natGrassT,'n:grass')});gv(function(){add(natSandT,'n:sand')});gv(function(){add(grassTex,'n:grass')});gv(function(){add(sandTex,'n:sand')});
  IMGTAG=m;imgT=performance.now()}
function buildFmcTags(){gv(function(){Object.keys(FMC).forEach(function(k){var m=FMC[k];if(m&&m.isMaterial)FMCTAG.set(m,k.charAt(0))})});fmcT=performance.now()}
function buildDogs(){var d=new WeakSet(),mark=function(root){if(!root||!root.traverse)return;root.traverse(function(o){if(!o.material)return;(Array.isArray(o.material)?o.material:[o.material]).forEach(function(mm){if(mm)d.add(mm)})})};
  gv(function(){mark(max)});gv(function(){Object.keys(NPC).forEach(function(k){var n=NPC[k];if(n&&n.m)mark(n.m.g||n.m)})});
  gv(function(){if(CRU&&CRU.tour)CRU.tour.forEach(function(t){mark(t.g||(t.m&&t.m.g))})});gv(function(){if(visitor)mark(visitor.g||visitor.m&&visitor.m.g)});
  // any other furry model (title screen, statues of pets...): climb at most 3 levels from a fur mesh, never into a building/room/island group
  var stop=new Set();MW.scenes().forEach(function(s){stop.add(s)});gv(function(){stop.add(islandG)});gv(function(){stop.add(roomG)});gv(function(){stop.add(ISLG)});gv(function(){stop.add(dynG)});
  gv(function(){BLD.forEach(function(b){if(b.g)stop.add(b.g)})});
  MW.scenes().forEach(function(sc){sc.traverse(function(o){var m=o.material;if(!o.isMesh||!m||Array.isArray(m)||!(m.userData&&m.userData.fur))return;
    var r=o,k=0;while(r.parent&&!stop.has(r.parent)&&k<3){r=r.parent;k++}mark(r)})});
  DOGS=d;dogT=performance.now()}

// ---------------------------------------------------------------- classifier
var HKIND={brick:'brick',stone:'stone',ashlar:'stone',flint:'stone',pebbledash:'plaster',stucco:'plaster',tudor:'plaster',
  siding:'paint',shiplap:'paint',cedarclad:'wood',battens:'paint',logs:'wood',planks:'wood',shackwall:'wood',barrel:'wood',
  shingle:'roof',claytile:'roof',pantile:'roof',slatetile:'roof',fishscale:'roof',scallop:'roof',cedarshake:'roof',thatch:'roof',
  tin:'metalroof',metalroof:'metalroof',copperseam:'metalroof',
  canvas:'fabric',awning:'fabric',awnpink:'fabric',awnteal:'fabric',valance:'fabric',valpink:'fabric',valteal:'fabric'};
function tagCat(tag){var p=tag.split(':'),k=p[1],t=p[0];
  if(t==='h')return HKIND[k]?{cat:HKIND[k],kind:k==='thatch'?'bark':null,sign:k==='brick'?-1:1}:null;
  if(t==='n')return{cat:k==='bark'?'bark':k==='leaf'?'foliage':k==='rock'?'rock':k==='grass'?'grass':'sand',sign:1};
  if(t==='p'){if(/water/.test(k))return{cat:'water',sign:0};
    return{cat:'path',kind:/board|deck|wood/.test(k)?'wood_plank':/sand/.test(k)?'sand':/brick|terra/.test(k)?'brick':/slate|step|stone/.test(k)?'stone_wall':'cobble',sign:1}}
  if(t==='fl'){if(/wood|oak|teak|board|deck|parquet|herring|cherry|walnut|plank|ship/.test(k))return{cat:'floor',kind:'wood_plank',sign:1};
    if(/carpet|rug|sisal|mat$|grassmat|lawn/.test(k))return{cat:'fabric',sign:1};
    if(/stone|slate|quarry|concrete|cement|flag|brick|terra|cobble|pave/.test(k))return{cat:'floor',kind:'stone_wall',sign:1};
    return{cat:'floor',kind:'plaster',sign:1,tile:1}}  // marble, tiles, checks, vinyl
  if(t==='wl'){if(/wood|log|cabin|plank|panel|board/.test(k))return{cat:'wood',sign:1};if(/brick/.test(k))return{cat:'brick',sign:-1};
    if(/stone|museum/.test(k))return{cat:'stone',sign:1};return{cat:'wallpaper',sign:1}}
  if(t==='f'){if(k==='grain'||/rattan|straw|weave|peg|teak|barrel|crate/.test(k))return{cat:/teak/.test(k)?'floor':'wood',kind:/teak/.test(k)?'wood_plank':null,sign:1};
    if(/^fab$|tweed|velvet|plaid|gingham|quilt|knit|rug|runner|carpet|tartan|floral|hawaii|hammo?c?k|jumper|stripe|umb|para|awn|canvas|mat$|towel|blanket|curtain/.test(k))return{cat:'fabric',sign:1};
    if(/stone|tstone|wall/.test(k))return{cat:'stone',sign:1};if(/roof|tile|thatch/.test(k))return{cat:'roof',kind:/thatch/.test(k)?'bark':null,sign:1};
    if(/leaf|hedge|lawn|hay/.test(k))return{cat:'foliage',kind:/lawn/.test(k)?'grass':null,sign:1};if(/water|pool(water)?$/.test(k))return{cat:'water',sign:0};
    return{cat:'print',sign:0}}
  return null}

function classify(m,mesh){
  if(!m||!m.isMeshStandardMaterial||m.isShaderMaterial)return{cat:'skip'};
  if(m.userData&&m.userData.fur)return{cat:'fur'};
  if(performance.now()-dogT>2500)buildDogs();if(DOGS.has(m))return{cat:'fur'};
  var sea=gv(function(){return seaMat}),wm=gv(function(){return wMat});if(m===sea||m===wm)return{cat:'water',water:m===sea?2:1};
  if(m===gv(function(){return TERRM})||(m.hasOwnProperty('customProgramCacheKey')&&gv(function(){return m.customProgramCacheKey()})==='terrainMat'))return{cat:'terrain'};
  var wins=gv(function(){return winMats})||[];
  if(wins.indexOf(m)>=0)return{cat:'glass'};
  if(m.transparent&&!m.alphaTest&&m.opacity<.95){return m.roughness<=.25?{cat:'glass'}:{cat:'skip'}}
  if(m.emissive&&m.emissiveIntensity>.35&&(m.emissive.r+m.emissive.g+m.emissive.b)>.3)return{cat:'skip'};
  if(m.normalMap||m.bumpMap||m.displacementMap)return{cat:'print'};   // already detailed by the author
  if(performance.now()-fmcT>2500)buildFmcTags();
  var ft=FMCTAG.get(m);
  if(m.map){if(!IMGTAG||performance.now()-imgT>2500)buildImgTags();var im=texImg(m.map),tag=im&&IMGTAG.get(im);
    if(tag){var c=tagCat(tag);if(c){c.tag=tag;if(c.cat==='water')return{cat:'water',water:0,tag:tag};if(c.cat==='print')return c;c.mode='der';return c}}
    if(m.metalness>.3)return{cat:'metal'};return{cat:'print',tag:'?map'}}
  if(m.metalness>.3||(m.envMap&&m.envMap===gv(function(){return ENVT})&&m.metalness>.1))return{cat:'metal',mode:'world'};
  if(ft==='g')return{cat:'glass'};if(ft==='w')return{cat:'wood',mode:'world'};if(ft==='f')return{cat:'fabric',mode:'world'};if(ft==='m')return{cat:'metal',mode:'world'};
  if(m.vertexColors){var mg=gv(function(){return[MERGE_M,MERGE_F,mergeVCShallow.m,mergeVCShallow.ml]})||[];
    if(mg.indexOf(m)>=0)return{cat:'paint',mode:'world',vcgate:1};
    if(m===gv(function(){return ROCKM}))return{cat:'rock',mode:'world'};
    return{cat:'vc'}}
  if(ft==='l')return{cat:'glossy'};
  var c2=m.color?hsv(m.color):{h:0,s:0,v:1};
  if(c2.h>=14&&c2.h<=48&&c2.s>.28&&c2.v>.12&&c2.v<.82)return{cat:'wood',mode:'world'};
  if(c2.s<.13&&c2.v>.22&&c2.v<.86&&m.roughness>.5)return{cat:'stone',mode:'world',kind:'rock'};
  if(c2.h>=70&&c2.h<=170&&c2.s>.3&&c2.v<.85&&m.roughness>.5)return{cat:'foliage',mode:'world'};
  if(c2.s<.1&&c2.v>=.86&&m.roughness>.45)return{cat:'paint',mode:'world'};
  if(m.roughness<.35)return{cat:'glossy'};
  return{cat:'plastic'}}

// ---------------------------------------------------------------- procedural fallback textures (tileable)
function hsh(i,j,s){var h=(Math.imul(i,374761393)+Math.imul(j,668265263)+Math.imul(s,1442695041))|0;h=Math.imul(h^(h>>>13),1274126177);return((h^(h>>>16))>>>0)/4294967296}
function vn(x,y,px,py,s){var xi=Math.floor(x),yi=Math.floor(y),fx=x-xi,fy=y-yi,ux=fx*fx*(3-2*fx),uy=fy*fy*(3-2*fy),x0=((xi%px)+px)%px,y0=((yi%py)+py)%py,x1=(x0+1)%px,y1=(y0+1)%py,
  a=hsh(x0,y0,s),b=hsh(x1,y0,s),c=hsh(x0,y1,s),d=hsh(x1,y1,s);return a+(b-a)*ux+(c-a)*uy+(a-b-c+d)*ux*uy}
function fbm(u,v,px,py,oct,s){var a=.5,t=0,n=0;for(var o=0;o<oct;o++){t+=a*vn(u*px,v*py,px,py,s+o*17);n+=a;a*=.5;px*=2;py*=2}return t/n}
function vor(u,v,nx,ny,s){var x=u*nx,y=v*ny,xi=Math.floor(x),yi=Math.floor(y),f1=9,f2=9,id=0;
  for(var j=-1;j<=1;j++)for(var i=-1;i<=1;i++){var cx=xi+i,cy=yi+j,wx=((cx%nx)+nx)%nx,wy=((cy%ny)+ny)%ny,px=cx+.15+.7*hsh(wx,wy,s),py=cy+.15+.7*hsh(wx,wy,s+9),dx=px-x,dy=py-y,d=Math.sqrt(dx*dx+dy*dy);
    if(d<f1){f2=f1;f1=d;id=hsh(wx,wy,s+3)}else if(d<f2)f2=d}return[f1,f2,id]}
function ss(a,b,x){var t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t)}
// returns [height, roughness offset] for a kind at (u,v) in [0,1)
function HGT(kind,u,v){var f,n,r,c,w,e;
  switch(kind){
  case 'grass':n=vor(u,v,14,14,11);return[.55*ss(0,.5,n[1]-n[0])+.45*fbm(u,v,16,16,3,2),0];
  case 'leaf':n=vor(u,v,9,9,21);return[ss(.0,.45,n[1]-n[0])*(.7+.3*n[2])+.15*fbm(u,v,32,32,2,5),0];
  case 'sand':f=fbm(u,v,8,8,3,31);return[.55*(.5+.5*Math.sin(6.2832*(v*7+f*1.4)))+.45*fbm(u,v,64,64,2,7),0];
  case 'dirt':n=vor(u,v,10,10,41);return[.65*fbm(u,v,6,6,4,13)+.35*ss(.25,.05,n[0])*n[2],0];
  case 'rock':f=fbm(u,v,4,4,5,51);return[1-Math.abs(f*2-1)*.8+.25*fbm(u,v,24,24,2,3),0];
  case 'snow':return[fbm(u,v,6,6,3,61)*.8+.2*fbm(u,v,48,48,2,9),.5*(hsh((u*S)|0,(v*S)|0,77)>.985?-1:0)];
  case 'cobble':n=vor(u,v,6,6,71);e=n[1]-n[0];return[ss(0,.18,e)*(.75+.25*n[2])*(1-.35*n[0])+.08*fbm(u,v,32,32,2,4),e<.08?.4:0];
  case 'stone_wall':n=vor(u,v,5,8,81);e=n[1]-n[0];return[ss(0,.22,e)*(.7+.3*n[2])+.1*fbm(u,v,24,24,3,6),e<.1?.4:0];
  case 'brick':{var rows=8,cols=4,ry=v*rows,row=Math.floor(ry),fx=u*cols+(row%2)*.5,fxx=fx-Math.floor(fx),fyy=ry-row,dd=Math.min(fxx*cols*.25*4,(1-fxx)*cols*.25*4,fyy*2,(1-fyy)*2);
    var id=hsh(Math.floor(fx)%cols,row,5);w=ss(.03,.14,dd*.5);return[w*(.8+.2*id)+.12*fbm(u,v,32,32,3,8)*w,w<.5?.45:(id-.5)*.2]}
  case 'roof_tile':{var rr=6,cc=8,yy=v*rr,rw=Math.floor(yy),fy2=yy-rw,xx=u*cc+(rw%2)*.5,fx2=xx-Math.floor(xx),edge=ss(0,.07,Math.min(fx2,1-fx2));
    var rb=1-Math.pow(Math.abs(fx2-.5)*2,3)*.25;return[(.35+.65*fy2)*edge*rb+.06*fbm(u,v,32,32,2,12),edge<.5?.35:0]}
  case 'wood_plank':{var pr=4,py=v*pr,pi=Math.floor(py),pf=py-pi,gap=ss(0,.04,Math.min(pf,1-pf)),off=hsh(pi,1,9);
    f=fbm(u+off,v,2,8,3,91);c=.5+.5*Math.sin(6.2832*(py*5+f*2.2));return[gap*(.75+.25*c),gap<.5?.5:(c-.5)*.25]}
  case 'wood_grain':f=fbm(u,v,3,12,4,101);c=.5+.5*Math.sin(6.2832*(v*10+f*1.6));r=fbm(u,v,2,64,2,5);return[.75*c+.25*r,(c-.5)*.35]
  case 'bark':f=fbm(u,v,3,2,4,111);c=Math.abs(Math.sin(3.1416*(u*9+f*1.8)));return[Math.pow(c,.6)*.8+.2*fbm(u,v,16,8,2,3),(.5-c)*.4];
  case 'plaster':return[.6*fbm(u,v,12,12,4,121)+.4*fbm(u,v,64,64,2,5),0];
  case 'fabric':{var N=32,cu=Math.floor(u*N),cv=Math.floor(v*N),ov=(cu+cv)&1,tu=u*N-cu,tv=v*N-cv;w=ov?Math.sin(3.1416*tv):Math.sin(3.1416*tu);return[.7*w+.3*fbm(u,v,64,64,2,131),(.5-w)*.2]}
  case 'metal_brushed':return[.5+.5*(fbm(u,v,2,128,3,141)-.5)*2,(fbm(u,v,4,96,2,143)-.5)*.8];
  case 'water':return[fbm(u,v,4,4,4,151),0];
  default:return[fbm(u,v,8,8,3,1),0]}}
// pack: R,G = normal xy, B = 0.5 + roughness offset, A = albedo factor/2
function genPacked(kind){var N=S,h=new Float32Array(N*N),ro=new Float32Array(N*N),i,j,mean=0;
  for(j=0;j<N;j++)for(i=0;i<N;i++){var q=HGT(kind,(i+.5)/N,(j+.5)/N);h[j*N+i]=q[0];ro[j*N+i]=q[1];mean+=q[0]}mean/=N*N;
  var bump={grass:3,leaf:3.5,sand:2.5,dirt:3,rock:4,snow:1.6,cobble:5,stone_wall:5,brick:5,roof_tile:5,wood_plank:3.5,wood_grain:1.6,bark:5,plaster:2.2,fabric:2.5,metal_brushed:1,water:2}[kind]||3;
  var o=packFromH(h,ro,mean,bump*N/256*1.0,N);normXY(o,N,.25);return o}
// rescale packed normal xy so the mean slope is `tg` (keeps category strengths comparable across texture sources)
function normXY(o,N,tg,gmax){var s=0,i;for(i=0;i<N*N;i++)s+=Math.hypot(o[i*4]-127.5,o[i*4+1]-127.5);var g=Math.max(.25,Math.min(gmax||8,tg*127.5/Math.max(s/(N*N),1e-3)));
  for(i=0;i<N*N;i++){o[i*4]=Math.max(0,Math.min(255,Math.round(127.5+(o[i*4]-127.5)*g)));o[i*4+1]=Math.max(0,Math.min(255,Math.round(127.5+(o[i*4+1]-127.5)*g)))}}
function packFromH(h,ro,mean,k,N){var out=new Uint8Array(N*N*4),i,j;
  for(j=0;j<N;j++)for(i=0;i<N;i++){var p=j*N+i,l=h[j*N+((i+N-1)%N)],rr=h[j*N+((i+1)%N)],d=h[((j+N-1)%N)*N+i],u=h[((j+1)%N)*N+i],
    nx=-(rr-l)*k,ny=-(u-d)*k,il=1/Math.sqrt(nx*nx+ny*ny+1);nx*=il;ny*=il;
    out[p*4]=Math.round((nx*.5+.5)*255);out[p*4+1]=Math.round((ny*.5+.5)*255);
    out[p*4+2]=Math.max(0,Math.min(255,Math.round((.5+(mean-h[p])*.6+(ro?ro[p]:0))*255)));
    out[p*4+3]=Math.max(0,Math.min(255,Math.round((.5+(h[p]-mean)*.35)*255)))}
  return out}
function mkData(arr,N,wrap){var t=new TH.DataTexture(arr,N,N,TH.RGBAFormat);t.wrapS=t.wrapT=wrap||TH.RepeatWrapping;t.minFilter=TH.LinearMipmapLinearFilter;t.magFilter=TH.LinearFilter;t.generateMipmaps=true;
  t.anisotropy=low?1:Math.min(4,gv(function(){return renderer.capabilities.getMaxAnisotropy()})||1);t.needsUpdate=true;return t}

// read a three texture's pixels into an N*N RGBA array (flipped to match DataTexture orientation when the source uses flipY)
function readPix(t,N){try{var im=t&&t.image;if(!im)return null;var c=document.createElement('canvas');c.width=c.height=N;var x=c.getContext('2d',{willReadFrequently:true});
  if(im.data&&im.width){var w=im.width,hh=im.height,src=im.data,ch=Math.round(src.length/(w*hh))||4,c2=document.createElement('canvas');c2.width=w;c2.height=hh;var x2=c2.getContext('2d'),id=x2.createImageData(w,hh),sc=src instanceof Float32Array?255:1;
    for(var p=0;p<w*hh;p++){for(var k=0;k<3;k++)id.data[p*4+k]=src[p*ch+Math.min(k,ch-1)]*sc;id.data[p*4+3]=255}x2.putImageData(id,0,0);im=c2;if(t.flipY){x.translate(0,N);x.scale(1,-1)}}
  else if(!t.flipY){}else{x.translate(0,N);x.scale(1,-1)}
  x.drawImage(im,0,0,N,N);return x.getImageData(0,0,N,N).data}catch(e){return null}}

// world-detail texture for a kind: tex.js if it has the kind, else our own procedural one
function kindTex(kind){if(KT[kind])return KT[kind];var t=null,sc=SCALE[kind]||1,lib=window.MWPBR_TEX,src='own';
  if(lib&&!Q.has('matown')){try{var e=(!lib.kinds||lib.kinds.indexOf(kind)>=0)&&lib.get(kind);
    if(e&&e.normalMap){var N=S,n=readPix(e.normalMap,N),rg=e.roughnessMap?readPix(e.roughnessMap,N):null,al=e.map?readPix(e.map,N):null;
      if(n){var out=new Uint8Array(N*N*4),rm=0,am=0,i;if(rg){for(i=0;i<N*N;i++)rm+=rg[i*4+1];rm/=N*N}if(al){for(i=0;i<N*N;i++)am+=al[i*4]+al[i*4+1]+al[i*4+2];am/=N*N*3}
        var gs=0;for(i=0;i<N*N;i++)gs+=Math.hypot(n[i*4]-127.5,n[i*4+1]-127.5);var gain=Math.max(1,Math.min(8,.25*127.5/Math.max(gs/(N*N),1e-3)));
        for(i=0;i<N*N;i++){out[i*4]=Math.max(0,Math.min(255,Math.round(127.5+(n[i*4]-127.5)*gain)));out[i*4+1]=Math.max(0,Math.min(255,Math.round(127.5+(n[i*4+1]-127.5)*gain)));out[i*4+2]=rg?Math.max(0,Math.min(255,128+(rg[i*4+1]-rm))):128;
          out[i*4+3]=al&&am>1?Math.max(0,Math.min(255,Math.round((al[i*4]+al[i*4+1]+al[i*4+2])/3/am*128))):128}
        t=mkData(out,N);if(e.scale>0)sc=e.scale;src='tex.js'}}}catch(er){MW.err('mat kind '+kind,er)}}
  if(!t)t=mkData(genPacked(kind),S);t.userData={scale:sc,src:src};return KT[kind]=t}

// normal map (+roughness factor in alpha) derived from a patterned canvas map, aligned with its painted pattern
function derive(map,sign){var im=texImg(map);if(!im)return null;var d=DER.get(im);if(d)return d;
  var W=im.width||0;if(W<16||(im.height||0)<16)return null;var N=Math.min(low?128:256,W);N=Math.pow(2,Math.round(Math.log2(N)));
  var px=readPix(map,N);if(!px)return null;var h=new Float32Array(N*N),i,j,mean=0,va=0;
  for(i=0;i<N*N;i++){h[i]=(px[i*4]*.3+px[i*4+1]*.55+px[i*4+2]*.15)/255;mean+=h[i]}mean/=N*N;
  // blur once so single-pixel speckle does not become noise
  var b=new Float32Array(N*N);for(var pass=0;pass<2;pass++){for(j=0;j<N;j++)for(i=0;i<N;i++){var s=0;for(var dj=-1;dj<=1;dj++)for(var di=-1;di<=1;di++)s+=h[((j+dj+N)%N)*N+((i+di+N)%N)];b[j*N+i]=s/9}if(!pass){var tmp=h;h=b;b=tmp}}
  for(i=0;i<N*N;i++){var q=b[i]-mean;va+=q*q}var sd=Math.max(.025,Math.sqrt(va/(N*N)));
  for(i=0;i<N*N;i++)b[i]=Math.max(-2.5,Math.min(2.5,(b[i]-mean)/sd))*sign;
  var out=new Uint8Array(N*N*4),k=.22*N/128;
  for(j=0;j<N;j++)for(i=0;i<N;i++){var p=j*N+i,l=b[j*N+((i+N-1)%N)],r=b[j*N+((i+1)%N)],dn=b[((j+N-1)%N)*N+i],up=b[((j+1)%N)*N+i],
    nx=-(r-l)*k,ny=-(up-dn)*k,il=1/Math.sqrt(nx*nx+ny*ny+1);
    out[p*4]=Math.round((nx*il*.5+.5)*255);out[p*4+1]=Math.round((ny*il*.5+.5)*255);out[p*4+2]=Math.round(il*255);
    out[p*4+3]=Math.max(0,Math.min(255,Math.round((.8-b[p]*.09)*255)))}
  normXY(out,N,.22,1.6);for(i=0;i<N*N;i++){var ax=out[i*4]/127.5-1,ay=out[i*4+1]/127.5-1;out[i*4+2]=Math.round(Math.sqrt(Math.max(0,1-ax*ax-ay*ay))*127.5+127.5)}
  d=mkData(out,N,map.wrapS);d.wrapT=map.wrapT;DER.set(im,d);DERL.push(d);return d}

// ---------------------------------------------------------------- shader injection
function keyOf(m,orig){return m.hasOwnProperty('customProgramCacheKey')?function(){return orig.key.call(this)}:function(){return String(orig.obc)}}
function hasAll(s,a){for(var i=0;i<a.length;i++)if(s.indexOf(a[i])<0)return false;return true}
var VS_HEAD='varying vec3 mwWP;\nvarying vec3 mwWN;\n';
var VS_BODY='\n{mat4 mwM=modelMatrix;\n#ifdef USE_INSTANCING\nmwM=modelMatrix*instanceMatrix;\n#endif\nmwWP=(mwM*vec4(transformed,1.)).xyz;vec3 mwSc=vec3(dot(mwM[0].xyz,mwM[0].xyz),dot(mwM[1].xyz,mwM[1].xyz),dot(mwM[2].xyz,mwM[2].xyz));mwWN=normalize(mat3(mwM)*(objectNormal/mwSc));}\n';
function injWorld(sh,lowQ,vcg){
  var fs=sh.fragmentShader,vs=sh.vertexShader;
  if(!hasAll(vs,['#include <common>','#include <project_vertex>'])||!hasAll(fs,['#include <common>','#include <color_fragment>','#include <roughnessmap_fragment>','#include <normal_fragment_maps>']))return false;
  sh.vertexShader=vs.replace('#include <common>','#include <common>\n'+VS_HEAD).replace('#include <project_vertex>','#include <project_vertex>'+VS_BODY);
  var D=(lowQ?'#define MW_LOW\n':'')+(vcg?'#define MW_VCG\n':'');
  sh.fragmentShader=fs.replace('#include <common>','#include <common>\n'+D+VS_HEAD+'uniform sampler2D mwT;\nuniform vec4 mwK;\nuniform vec2 mwF;\n')
   .replace('#include <color_fragment>','#include <color_fragment>\n'+
    'vec3 mwA=abs(normalize(mwWN));vec3 mwP=mwWP*mwK.x;float mwFd=clamp(1.-length(mwWP-cameraPosition)*mwF.x,0.,1.);\n'+
    '#ifdef MW_VCG\n{float mx=max(vColor.r,max(vColor.g,vColor.b)),mn=min(vColor.r,min(vColor.g,vColor.b));float br=step(vColor.b,vColor.g)*step(vColor.g,vColor.r)*smoothstep(.15,.35,(mx-mn)/max(mx,.01))*step(.12,mx)*step(mx,.85);mwFd*=mix(.45,1.15,br);}\n#endif\n'+
    '#ifdef MW_LOW\nvec3 mwD=vec3(step(mwA.y,mwA.x)*step(mwA.z,mwA.x),0.,0.);mwD.y=(1.-mwD.x)*step(mwA.z,mwA.y);mwD.z=1.-mwD.x-mwD.y;\n'+
    'vec4 mwS=texture2D(mwT,mwP.zy*mwD.x+mwP.xz*mwD.y+mwP.xy*mwD.z);\n#else\n'+
    'vec3 mwW=mwA*mwA;mwW*=mwW;mwW/=(mwW.x+mwW.y+mwW.z);vec4 mwSX=texture2D(mwT,mwP.zy),mwSY=texture2D(mwT,mwP.xz),mwSZ=texture2D(mwT,mwP.xy);vec4 mwS=mwSX*mwW.x+mwSY*mwW.y+mwSZ*mwW.z;\n#endif\n'+
    'diffuseColor.rgb*=mix(1.,mwS.a*2.,mwK.w*mwFd);')
   .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\nroughnessFactor=clamp(roughnessFactor+(mwS.b-.5)*mwK.z*mwFd,.04,1.);')
   .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n{vec3 wn=normalize((vec4(normal,0.)*viewMatrix).xyz);float st=mwK.y*mwFd;\n'+
    '#ifdef MW_LOW\nvec2 t=(mwS.xy*2.-1.)*st;wn+=mwD.x*vec3(0.,t.y,t.x)+mwD.y*vec3(t.x,0.,t.y)+mwD.z*vec3(t.x,t.y,0.);\n#else\n'+
    'vec2 tx=(mwSX.xy*2.-1.)*st,ty=(mwSY.xy*2.-1.)*st,tz=(mwSZ.xy*2.-1.)*st;wn+=mwW.x*vec3(0.,tx.y,tx.x)+mwW.y*vec3(ty.x,0.,ty.y)+mwW.z*vec3(tz.x,tz.y,0.);\n#endif\n'+
    'normal=normalize((viewMatrix*vec4(normalize(wn),0.)).xyz);}');
  return true}
function injNRA(sh){var fs=sh.fragmentShader;if(fs.indexOf('#include <roughnessmap_fragment>')<0)return false;
  sh.fragmentShader=fs.replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n#ifdef USE_NORMALMAP\nroughnessFactor*=texture2D(normalMap,vUv).a*1.25;\n#endif');return true}
function injTerrain(sh,lowQ){var fs=sh.fragmentShader;
  if(!hasAll(fs,['varying vec3 vSurf;','varying vec3 vWP;','#include <roughnessmap_fragment>','#include <normal_fragment_maps>']))return false;
  var snow=fs.indexOf('float snw=')>=0?'snw':'0.';
  sh.fragmentShader=fs.replace('#include <common>','#include <common>\n'+(lowQ?'#define MW_LOW\n':'')+'uniform sampler2D mwT1;\nuniform sampler2D mwT2;\nuniform vec4 mwTK;\n')
   .replace('#include <roughnessmap_fragment>','#include <roughnessmap_fragment>\n'+
    'float mwG=max(0.,1.-vSurf.x-vSurf.y-vSurf.z);vec2 mwU=vWP.xz*mwTK.x;vec4 mwA1=texture2D(mwT1,mwU);vec4 mwA2=texture2D(mwT2,mwU*1.13+.31);\n'+
    '#ifndef MW_LOW\nvec4 mwR2=texture2D(mwT2,vec2((vWP.x-vWP.z)*.7071,vWP.y)*mwTK.x*1.6);\n#endif\n'+
    'float mwFd=clamp(1.-length(vWP-cameraPosition)*mwTK.w,0.,1.);float mwSn='+snow+';\n'+
    'roughnessFactor=mix(vSurf.x*.96+vSurf.y*.86+vSurf.z*.82+mwG*.92,.55,mwSn);')
   .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n{vec3 wn=normalize((vec4(normal,0.)*viewMatrix).xyz);float st=mwTK.y*mwFd*(1.-mwSn*.75);\n'+
    'vec2 t=((mwA1.xy*2.-1.)*vSurf.x*.9+(mwA1.zw*2.-1.)*vSurf.y*.8+(mwA2.xy*2.-1.)*mwG*1.0)*st;\n'+
    '#ifdef MW_LOW\nt+=(mwA2.zw*2.-1.)*vSurf.z*st*1.2;wn+=vec3(t.x,0.,t.y);\n#else\n'+
    'float sy=smoothstep(.55,.9,abs(wn.y));t+=(mwA2.zw*2.-1.)*vSurf.z*st*1.2*sy;wn+=vec3(t.x,0.,t.y);vec2 tr=(mwR2.zw*2.-1.)*vSurf.z*st*1.4*(1.-sy);wn+=vec3(tr.x*.7071,tr.y,-tr.x*.7071);t+=tr;\n#endif\n'+
    'diffuseColor.rgb*=1.-clamp(dot(t,t)*1.6,0.,.22);\n'+
    'normal=normalize((viewMatrix*vec4(normalize(wn),0.)).xyz);}');
  return true}
function injWater(sh,big){var fs=sh.fragmentShader;if(!hasAll(fs,['varying vec3 vWP;','#include <normal_fragment_maps>','#include <common>']))return false;
  sh.fragmentShader=fs.replace('#include <common>','#include <common>\nuniform sampler2D mwWT;\nuniform vec4 mwWK;\n')
   .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n{vec3 wn=normalize((vec4(normal,0.)*viewMatrix).xyz);vec2 p=vWP.xz*mwWK.x;\n'+
    'vec2 n1=texture2D(mwWT,p+vec2(uTime*.019,uTime*.011)).xy*2.-1.;vec2 n2=texture2D(mwWT,p*1.87+vec2(-uTime*.014,uTime*.021)+.37).xy*2.-1.;\n'+
    'float fd=mwWK.y/(1.+length(cameraPosition-vWP)*.045);wn.xz+=(n1+n2*.7)*fd;normal=normalize((viewMatrix*vec4(normalize(wn),0.)).xyz);}');
  return true}

// shared uniforms per category (world mode)
function catU(cat,kind){var k=cat+'|'+kind;if(CATU[k])return CATU[k];var c=CAT[cat],t=kindTex(kind),sc=t.userData.scale||1;
  return CATU[k]={mwT:{value:t},mwK:{value:new TH.Vector4(1/sc,c.nS||.4,c.rA||.2,c.aS||0)},mwF:{value:new TH.Vector2(1/(low?30:45),0)}}}
function terrU(){if(TERR)return TERR;var N=S,g=kindTex('grass'),s=kindTex('sand'),d=kindTex('dirt'),r=kindTex('rock'),a=new Uint8Array(N*N*4),b=new Uint8Array(N*N*4),
  G=g.image.data,Sd=s.image.data,Dd=d.image.data,Rd=r.image.data,sz=g.image.width;
  // all four share the same size S (own textures) or were resampled to S when read from tex.js
  for(var i=0;i<N*N;i++){a[i*4]=G[i*4];a[i*4+1]=G[i*4+1];a[i*4+2]=Sd[i*4];a[i*4+3]=Sd[i*4+1];b[i*4]=Dd[i*4];b[i*4+1]=Dd[i*4+1];b[i*4+2]=Rd[i*4];b[i*4+3]=Rd[i*4+1]}
  var sc=(g.userData.scale+s.userData.scale+d.userData.scale)/3;
  TERR={mwT1:{value:mkData(a,N)},mwT2:{value:mkData(b,N)},mwTK:{value:new TH.Vector4(1/sc,.9,0,1/(low?28:40))}};return TERR}
function waterU(){if(WATT)return WATT;var t=kindTex('water');WATT={mwWT:{value:t},mwWK:{value:new TH.Vector4(1/(t.userData.scale||7),.32,0,0)}};return WATT}
function patchLive(m,U){if(!U)return;try{var p=renderer.properties.get(m);if(p&&p.uniforms)for(var k in U)p.uniforms[k]=U[k]}catch(e){}}

// ---------------------------------------------------------------- apply / restore
function snap(m){if(ORIG.has(m))return;ORIG.set(m,{roughness:m.roughness,metalness:m.metalness,envMapIntensity:m.envMapIntensity,normalMap:m.normalMap,normalScale:m.normalScale.clone(),
  obcOwn:m.hasOwnProperty('onBeforeCompile'),obc:m.onBeforeCompile,keyOwn:m.hasOwnProperty('customProgramCacheKey'),key:m.customProgramCacheKey})}
function restore(m){var o=ORIG.get(m);if(!o)return;m.roughness=o.roughness;m.metalness=o.metalness;m.envMapIntensity=o.envMapIntensity;m.normalMap=o.normalMap;m.normalScale.copy(o.normalScale);
  if(o.obcOwn)m.onBeforeCompile=o.obc;else delete m.onBeforeCompile;if(o.keyOwn)m.customProgramCacheKey=o.key;else delete m.customProgramCacheKey;ORIG.delete(m);REC.delete(m)}
// winter snow caps (SNOWCAPF) test the shaded normal: make them use the un-detailed normal so grooves don't poke through the snow
function fixSnow(sh){var fs=sh.fragmentShader;if(fs.indexOf('float upN=dot(normal,')<0)return;
  sh.fragmentShader=fs.replace('#include <normal_fragment_maps>','vec3 mwGeoN=normal;\n#include <normal_fragment_maps>').split('float upN=dot(normal,').join('float upN=dot(mwGeoN,')}
function wrap(m,o,tag,fn,U){var prev=o.obc,pk=keyOf(m,o);
  m.onBeforeCompile=function(sh,r){prev.call(this,sh,r);var ok=fn(sh);fixSnow(sh);INJ[tag+(ok?'':'!FAIL')]=(INJ[tag+(ok?'':'!FAIL')]||0)+1;if(ok&&U)for(var k in U)sh.uniforms[k]=U[k]};
  m.customProgramCacheKey=function(){return pk.call(this)+'|'+tag}}
function presets(m,c,cat){
  if(c.rough==='plastic')m.roughness=Math.max(.38,Math.min(.75,m.roughness*.8));
  else if(Array.isArray(c.rough))m.roughness=Math.max(c.rough[0],Math.min(c.rough[1],m.roughness));
  else if(typeof c.rough==='number')m.roughness=c.rough;
  if(c.metal!=null)m.metalness=c.metal;
  if(c.env!=null)m.envMapIntensity=c.env*(cat==='metal'&&m.envMapIntensity>1?m.envMapIntensity/1.1:1)}
function apply(m,mesh){var r=classify(m,mesh),cat=r.cat,c=CAT[cat]||{};STATS[cat]=(STATS[cat]||0)+1;
  if(cat==='skip'||cat==='fur'||cat==='print'||cat==='vc'){REC.set(m,r);return}
  snap(m);var o=ORIG.get(m);r.mode=r.mode||'none';
  if(cat==='water'){m.roughness=r.water===2?.07:.08;m.envMapIntensity=c.env;
    if(maps&&r.water){var U=waterU();wrap(m,o,'mww',function(sh){return injWater(sh)},U);patchLive(m,U);r.mode='water';r.U=U}REC.set(m,r);return}
  if(cat==='terrain'){if(maps){var UT=terrU();wrap(m,o,'mwt'+(low?'L':''),function(sh){return injTerrain(sh,low)},UT);patchLive(m,UT);r.mode='terrain';r.U=UT}REC.set(m,r);return}
  presets(m,c,cat);
  if(cat==='floor'&&r.tile)m.envMapIntensity=1.1;
  if(!maps||!c.kind){r.mode='none';REC.set(m,r);return}
  if(r.mode==='der'){var d=derive(m.map,r.sign||1);if(d){m.normalMap=d;var ns=(c.dn||.8)*(r.tile?.45:1);m.normalScale.set(ns,ns);
      if(!low)wrap(m,o,'mwn',injNRA,null);else if(o.obc===gv(function(){return SNOWCAPF}))wrap(m,o,'mwnL',function(){return true},null)}
    else r.mode='none';REC.set(m,r);return}
  if(r.mode==='world'){var kind=r.kind||c.kind,UW=catU(cat,kind);wrap(m,o,'mwd'+(low?'L':'')+(r.vcgate?'V':''),function(sh){return injWorld(sh,low,r.vcgate)},UW);patchLive(m,UW);r.U=UW}
  REC.set(m,r)}

// ---------------------------------------------------------------- stats (coverage by material and by rough visible area)
function coverage(){var byCat={},area={},sv=new TH.Vector3(),seen=new Set(),tot=0;
  MW.scenes().forEach(function(sc){sc.traverse(function(o){if(!(o.isMesh||o.isInstancedMesh)||!o.visible)return;var g=o.geometry;if(!g)return;if(!g.boundingSphere)g.computeBoundingSphere();
    o.getWorldScale(sv);var rr=(g.boundingSphere?g.boundingSphere.radius:1)*(sv.x+sv.y+sv.z)/3,a=Math.min(rr*rr,4000)*(o.isInstancedMesh?o.count:1);
    (Array.isArray(o.material)?o.material:[o.material]).forEach(function(m){var rc=REC.get(m),cat=rc?rc.cat:'(untouched)';area[cat]=(area[cat]||0)+a;tot+=a;if(!seen.has(m)){seen.add(m);byCat[cat]=(byCat[cat]||0)+1}})})});
  var out={};Object.keys(area).sort(function(a,b){return area[b]-area[a]}).forEach(function(k){out[k]={mats:byCat[k]||0,area:+(area[k]/tot*100).toFixed(1)}});return out}

// ---------------------------------------------------------------- module
var logT=0;
MW.register({name:'mat',order:10,
  init:function(){low=!!gv(function(){return LOW})||Q.get('matlow')==='1';S=low?128:256},
  global:function(v){on=v;
    if(v){maps=MW.feat.maps!==false;STATS={};buildImgTags();buildFmcTags();buildDogs();clearTimeout(logT);
      logT=setTimeout(function(){try{var cv=coverage();MW.matCoverage=cv;console.log('[PBR mat] materials by category',JSON.stringify(STATS),'\n[PBR mat] coverage (mats / % approx area)',JSON.stringify(cv))}catch(e){}},3000)}
    else{clearTimeout(logT);
      // free GPU copies; CPU data stays so switching back on is instant
      Object.keys(KT).forEach(function(k){KT[k].dispose()});DERL.forEach(function(t){t.dispose()});
      if(TERR){TERR.mwT1.value.dispose();TERR.mwT2.value.dispose()}}},
  mat:function(m,mesh,v){if(v)apply(m,mesh);else restore(m)},
  catOf:function(m){var r=REC.get(m);return r?r.cat+(r.mode&&r.mode!=='none'?'/'+r.mode:'')+(r.tag?'/'+r.tag:''):''},
  stats:function(){return{cats:STATS,coverage:coverage(),kinds:Object.keys(KT).map(function(k){return k+':'+KT[k].userData.src}),derived:DERL.length,inj:INJ,low:low,size:S}}
});
MW.mat=MW.mods.filter(function(x){return x.name==='mat'})[0];
})();
