// ===== Max's World MOCK: 3D skinned models for the island friends (Bonnie first) =====
// Same idea as pbr/max2.js: the game keeps building and animating each friend's classic model (legs[], head, tail, jaw, eyes);
// this module hides those meshes and hangs a skinned model under the same group, whose 9 bones are driven every frame FROM the
// classic rig. One shared driver, one registry entry per character:
//   MWNPC3D.add('franky',{name:'Franky',bin:'pbr/chars/franky.bin',tex:'pbr/chars/franky',lid:0x9a5e38});
// Where the friend appears it follows automatically: island walk / idle / talk, house interiors (visitor + spouse), wedding,
// playground, surfing, trips, boat; and in Pupkart (when this file is loaded there) as a seated, baked kart driver.
// Walks and idles on all fours like the new Max, stands up to talk (waves hello first), sits / climbs / lies as the classic rig says.
// Height always matches the new Max (reads MWMAX2's scale at runtime) x the entry's rel.
// If a character's .bin can't be loaded the classic model stays. ?npc3d=0 (or the "New friends" panel button) turns it off;
// ?npc3dstub=1 uses max2.bin (tinted) for characters whose own .bin is missing - for testing only.
(function(){'use strict';
if(window.MWNPC3D)return;   // loaded twice: keep the first
var Q=new URLSearchParams(location.search);
var N3=window.MWNPC3D={on:Q.get('npc3d')!=='0',defs:{},chars:{},inst:[],err:[],ready:false};
var HMAX=0.7818603515625;   // max2.bin model height (model units): offsets below were tuned on it and scale with each model's height
var T=null,started=false,live=false,KART=false;
function log(s,e){if(N3.err.length<30)N3.err.push(s+': '+(e&&e.message||e));console.warn('[npc3d]',s,e)}
function low(){try{return LOW}catch(e){return matchMedia('(pointer:coarse)').matches}}
function A(v,d){return typeof v==='number'&&isFinite(v)?v:d}
function G(name){try{return (0,eval)(name)}catch(e){return undefined}}   // read a game global (top-level let/const) without throwing

// ---------- registry ----------
// def: {name, bin, tex (prefix -> _col512/_col1k/_nrm512/_nrm1k.jpg) or col:{lo,hi}, nrm:{lo,hi}, rel (height vs new Max, 1 = same),
//       lid (eyelid fur colour), eyes:{x,y,z,rx,ry,rz,yaw} (model units; header "eyes" wins), arm:{restL,restR,quadL,quadR} (bind-pose fixes),
//       qt (how far forward on all fours), roughness, tint, kartPose:{bone:[rx,ry,rz,dy]}}
N3.add=function(key,def){def=Object.assign({rel:1,lid:0x7a5a40,qt:1.22,roughness:.82},def||{});def.key=key;N3.defs[key]=def;if(live&&N3.on){loadChar(key);if(KART)kartHook()}return N3};
var MAXEYES={x:.053*1.6,y:.352*1.6,z:.073*1.6,rx:.027*1.6,ry:.03*1.6,rz:.013*1.6,yaw:.38};   // the new Max's painted eyes (max2.js)
var ARM0={restL:.1,restR:-1.28,quadL:.61,quadR:-1.97};                                            // max2.bin: right arm is modelled raised
var STUB={bin:'pbr/max2/max2.bin',col:{lo:'pbr/max2/col512.jpg',hi:'pbr/max2/col1024.jpg'},nrm:{lo:'pbr/max2/nrm512.jpg',hi:'pbr/max2/nrm1024.jpg'},eyes:MAXEYES,arm:ARM0};

// ---------- loading (one geometry + one material per character, shared by every instance) ----------
function parse(buf){var dv=new DataView(buf);if(dv.getUint32(0,true)!==0x3258414d)throw new Error('bad header');var hl=dv.getUint32(4,true);
  var d=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,8,hl))),o=8+hl,nv=d.nv,ni=d.ni;
  function take(C,n){var a=new C(buf,o,n);o+=n*C.BYTES_PER_ELEMENT;o=(o+3)&~3;return a}
  d.pos=take(Float32Array,nv*3);d.nor=take(Int8Array,nv*3);d.uv=take(Uint16Array,nv*2);d.idx=take(nv>65535?Uint32Array:Uint16Array,ni);d.si=take(Uint8Array,nv*4);d.sw=take(Uint8Array,nv*4);
  ['hips','chest','head','armL','armR','legL','legR','tail','tail2'].forEach(function(b){if(d.bones.indexOf(b)<0)throw new Error('missing bone '+b)});return d}
function getBin(url){return fetch(url).then(function(r){if(!r.ok)throw new Error(url+' '+r.status);return r.arrayBuffer()}).then(parse)}
function loadChar(key){var def=N3.defs[key];if(N3.chars[key])return N3.chars[key].p;T=THREE;
  var C=N3.chars[key]={key:key,def:def,state:'loading',stub:false};
  var forceStub=Q.get('npc3dstub')==='1'&&Q.get('npc3dstub_'+key)!=='0';
  var p=(forceStub&&def.stubFirst?Promise.reject(new Error('stub first')):getBin(def.bin)).catch(function(e){
      if(!forceStub)throw e;C.stub=true;return getBin(STUB.bin)})
    .then(function(d){C.data=d;var src=C.stub?STUB:def,tl=new T.TextureLoader(),hi=!low();
      var cu=src.col?(hi?src.col.hi:src.col.lo):def.tex+'_col'+(hi?'1k':'512')+'.jpg',nu=src.nrm?(hi?src.nrm.hi:src.nrm.lo):def.tex+'_nrm'+(hi?'1k':'512')+'.jpg';
      if(!C.stub&&!src.col&&d.tex&&d.tex.col&&def.bin){var dir=def.bin.replace(/[^\/]*$/,'');cu=dir+d.tex.col[hi?1:0];nu=dir+d.tex.nrm[hi?1:0]}   // header names the textures (next to the .bin)
      C.eyes=d.eyes?{x:d.eyes[0],y:d.eyes[1],z:d.eyes[2],rx:d.eyes[3]||.043,ry:d.eyes[4]||.048,rz:d.eyes[5]||.021,yaw:d.eyes[6]||.38}:(C.stub?MAXEYES:def.eyes||MAXEYES);
      C.arm=C.stub?ARM0:Object.assign({},ARM0,d.arm||{},def.arm||{});C.hk=(d.height||HMAX)/HMAX;C.J=d.joint.map(function(j){return new T.Vector3(j[0],j[1],j[2])});
      C.bi={};d.bones.forEach(function(n,i){C.bi[n]=i});
      C.gv=contacts(d,C.J);
      if(KART)return kartChar(C,cu,nu);
      var geo=new T.BufferGeometry();geo.setAttribute('position',new T.BufferAttribute(d.pos,3));geo.setAttribute('normal',new T.BufferAttribute(d.nor,3,true));
      geo.setAttribute('uv',new T.BufferAttribute(d.uv,2,true));geo.setIndex(new T.BufferAttribute(d.idx,1));
      geo.setAttribute('skinIndex',new T.BufferAttribute(d.si,4));geo.setAttribute('skinWeight',new T.BufferAttribute(d.sw,4,true));
      geo.computeBoundingSphere();geo.boundingSphere.radius*=1.35;   // poses (all fours, lying) stay inside the culling sphere
      var col=tl.load(cu,undefined,undefined,function(){log(key+' texture',cu)}),nrm=tl.load(nu,undefined,undefined,function(){log(key+' normal map',nu)});
      [col,nrm].forEach(function(t){t.flipY=false;t.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy())});
      var mat=new T.MeshStandardMaterial({map:col,normalMap:nrm,normalScale:new T.Vector2(.8,.8),roughness:def.roughness,metalness:0,skinning:true});
      if(C.stub&&def.stubTint)mat.color.setHex(def.stubTint);else if(def.tint)mat.color.setHex(def.tint);mat.userData.npc3d=key;
      C.geo=geo;C.mat=mat;C.lidGeo=new T.SphereGeometry(1,14,9);C.lidMat=new T.MeshStandardMaterial({color:new T.Color(!C.stub&&typeof d.lid==='string'?d.lid:def.lid),roughness:.9});   // header lid colour wins
      C.lashMat=new T.MeshStandardMaterial({color:0x140e0a,roughness:.7});
      C.state='ready';N3.ready=true;attachAll()})
    .catch(function(e){C.state='fail';log(key+' load (classic model kept)',e)});
  return C.p=p}

// ground contact: a few dozen vertices that can touch the floor (paw ends of arms/legs, underside of the hips). Each frame only these
// are skinned (y only) and the hips are lifted/lowered so the lowest sits on the ground - works for any model's leg length.
function contacts(d,J){var nv=d.nv,best={},want={armL:14,armR:14,legL:14,legR:14,hips:18},out=[];
  for(var i=0;i<nv;i++){var bw=0,bi=0;for(var k=0;k<4;k++){var w=d.sw[i*4+k];if(w>bw){bw=w;bi=d.si[i*4+k]}}var bn=d.bones[bi];if(!want[bn])continue;
    var x=d.pos[i*3],y=d.pos[i*3+1],z=d.pos[i*3+2],sc=bn==='hips'?-y:(x-J[bi].x)*(x-J[bi].x)+(y-J[bi].y)*(y-J[bi].y)+(z-J[bi].z)*(z-J[bi].z);
    (best[bn]=best[bn]||[]).push([sc,i])}
  var seen={};function put(i){if(!seen[i]){seen[i]=1;out.push(i)}}
  for(var bn in best){var L=best[bn];L.sort(function(a,b){return b[0]-a[0]});L.slice(0,want[bn]).forEach(function(e){put(e[1])});   // paw ends / bottom
    var st=Math.max(1,Math.floor(L.length/40));for(var q=0;q<L.length;q+=st)put(L[q][1]);                                       // plus a spread over the limb (the back of a leg touches when sitting)
    L.slice().sort(function(a,b){return d.pos[a[1]*3+1]-d.pos[b[1]*3+1]}).slice(0,10).forEach(function(e){put(e[1])})}            // and its lowest points
  return new Int32Array(out)}
function groundY(I){var C=I.C,d=C.data,B=I.bl,R=I.rel,S=I.skm,inv=I.mesh.skeleton.boneInverses,par=C.pi;
  for(var i=0;i<B.length;i++){B[i].updateMatrix();if(par[i]<0)R[i].copy(B[i].matrix);else R[i].multiplyMatrices(R[par[i]],B[i].matrix);S[i].multiplyMatrices(R[i],inv[i])}
  var mn=1e9,gv=C.gv;for(var j=0;j<gv.length;j++){var v=gv[j],x=d.pos[v*3],y=d.pos[v*3+1],z=d.pos[v*3+2],acc=0;
    for(var k=0;k<4;k++){var w=d.sw[v*4+k];if(!w)continue;var e=S[d.si[v*4+k]].elements;acc+=w*(e[1]*x+e[5]*y+e[9]*z+e[13])}acc/=255;if(acc<mn)mn=acc}
  return mn}

// ---------- one instance per classic model ----------
// I: {key,C,m (classic rig),n (NPC entry),mesh,B,lids[],hidden[],qv,w,pb,md,lastMd,lastSd,yaw,t0,talk0,last}
function build(C,m,n){var B={},bones=[],d=C.data,J=C.J;
  d.bones.forEach(function(nm){var b=new T.Bone();b.name='n3_'+nm;bones.push(b);B[nm]=b});
  d.bones.forEach(function(nm,i){var p=d.parent[i],b=B[nm];if(p){B[p].add(b);b.position.copy(J[i]).sub(J[C.bi[p]])}else b.position.copy(J[i])});
  var mesh=new T.SkinnedMesh(C.geo,C.mat);mesh.name='npc3d_'+C.key;mesh.add(B.hips);mesh.castShadow=true;mesh.receiveShadow=true;
  mesh.updateMatrixWorld(true);mesh.bind(new T.Skeleton(bones));
  if(!C.pi)C.pi=d.parent.map(function(p){return p?C.bi[p]:-1});
  var I={bl:bones,rel:bones.map(function(){return new T.Matrix4()}),skm:bones.map(function(){return new T.Matrix4()}),gl:1,key:C.key,C:C,m:m,n:n,mesh:mesh,B:B,lids:[],hidden:[],qv:1,w:0,pb:0,lastMd:0,lastSd:1,yaw:0,talk0:-9,wasTalk:false,last:0,aRz:C.arm.quadR,aRx:0};
  var E=C.eyes,hj=J[C.bi.head];
  [-1,1].forEach(function(sd){var g=new T.Group();g.position.set(sd*E.x,E.y,E.z).sub(hj);g.rotation.y=sd*E.yaw;B.head.add(g);
    var lid=new T.Mesh(C.lidGeo,C.lidMat),lash=new T.Mesh(C.lidGeo,C.lashMat);lid.castShadow=lash.castShadow=false;g.add(lid);g.add(lash);g.visible=false;
    I.lids.push({g:g,lid:lid,lash:lash,rx:E.rx,ry:E.ry,rz:E.rz})});
  return I}
function hideOld(I){var mesh=I.mesh;I.m.g.traverse(function(o){if(!o.isMesh||o.userData.blob)return;for(var p=o;p;p=p.parent)if(p===mesh)return;
  if(o.layers.mask!==(1<<31)){o.layers.set(31);I.hidden.push(o)}})}
function attach(key,m,n){var C=N3.chars[key];if(!C||C.state!=='ready'||!m||!m.g||m.__n3)return null;
  try{var I=build(C,m,n);m.g.add(I.mesh);hideOld(I);m.__n3=I;N3.inst.push(I);scaleOf(I);dirty();return I}catch(e){log('attach '+key,e);return null}}
function detach(I){try{if(I.mesh.parent)I.mesh.parent.remove(I.mesh);I.hidden.forEach(function(o){o.layers.set(0)});I.hidden.length=0;I.mesh.skeleton.dispose();delete I.m.__n3}catch(e){log('detach',e)}
  var k=N3.inst.indexOf(I);if(k>=0)N3.inst.splice(k,1);dirty()}
function attachAll(){if(!N3.on||KART)return;var NP=G('NPC');if(!NP)return;for(var k in N3.defs){var n=NP[k];if(n&&n.m&&!n.m.__n3)attach(k,n.m,n)}}
function detachAll(){N3.inst.slice().forEach(detach)}
function dirty(){try{SHF=0;renderer.shadowMap.needsUpdate=true}catch(e){}}
N3.set=function(on){N3.on=!!on;try{localStorage.setItem('npc3d.on',on?'1':'0')}catch(e){}if(on){for(var k in N3.defs)loadChar(k);attachAll()}else detachAll();btn()};

// ---------- size: same height as the new Max (x rel) ----------
function maxScale(){var M=window.MWMAX2,s=1.32,bs=1;if(M){if(M.mesh&&M.mesh.scale)s=M.mesh.scale.x;else if(M.S2)s=M.S2;bs=A(M.BS,1)}
  var mx=1;try{mx=A(max.scale.x,1)}catch(e){}return s*(1+(bs-1)*.75)*mx*(M&&M.data&&M.data.height||HMAX)}   // new Max's standing height in world units
function scaleOf(I){var h=(I.C.data.height||HMAX),gs=A(I.m.g.scale.x,1)||1,s=maxScale()*I.C.def.rel/h/gs;if(Math.abs(I.mesh.scale.x-s)>1e-5)I.mesh.scale.setScalar(s)}

// ---------- per-frame drive ----------
function L2(b,x,y,z,k){var r=b.rotation;r.set(r.x+(x-r.x)*k,r.y+(y-r.y)*k,r.z+(z-r.z)*k)}
function wrap(a){while(a>Math.PI)a-=6.2832;while(a<-Math.PI)a+=6.2832;return a}
function drive(I,now,P,WD){var m=I.m,n=I.n,C=I.C,B=I.B,J=C.J,hk=C.hk,AR=C.arm,QT=C.def.qt;
  var dt=I.last?Math.min(.1,now-I.last):.016;I.last=now;if(dt<=0)return;var f=function(r){return 1-Math.exp(-dt*r)};
  var lg=m.legs||[],fl=lg[0]?A(lg[0].lg.rotation.x,0):0,bl=lg[1]?A(lg[1].lg.rotation.x,0):0,fr=lg[2]?A(lg[2].lg.rotation.x,0):0,br=lg[3]?A(lg[3].lg.rotation.x,0):0;
  var lift=0;for(var i=0;i<lg.length;i++)lift=Math.max(lift,A(lg[i].lg.position.y-lg[i].y0,0));
  var mv=n?n.spd>.3:Math.abs(fl)+Math.abs(fr)>.25,talk=!!(n&&n.talk);
  if(talk&&!I.wasTalk)I.talk0=now;I.wasTalk=talk;
  // what the classic code is doing
  var md=0,sd=1,stand=false,wave=0;
  var sitL=Math.abs(fl-.42)<.08&&Math.abs(bl+1.4)<.08,lie=fl<-1.2&&bl>1.2,pitch=A(m.g.rotation.x,0);
  if(n&&n.play){if(pitch<-.6)md=4;else if(sitL)md=1;else if(Math.max(Math.abs(fl),Math.abs(bl))<.02)stand=true}
  else if(n&&n.surf){if(lie)md=5;else stand=true}
  else if(n&&n.sea)stand=true;
  else if(WD){var sp=n&&WD.k===n.k;if(WD.ph==='party'){stand=true;wave=1}else if(sp||(n&&WD.off===n.k))stand=true;else if(/vows|walk/.test(WD.ph))md=1}
  else if(sitL)md=1;
  if(talk){stand=true;if(now-I.talk0<1.6)wave=1}
  var quad=!stand&&!md;
  I.qv+=((quad?1:0)-I.qv)*f(6);var qv=I.qv;I.w+=(wave-I.w)*f(7);var w=I.w;
  var h=B.hips,c=B.chest,hd=B.head,aL=B.armL,aR=B.armR,lL=B.legL,lR=B.legR,t1=B.tail,t2=B.tail2;
  h.position.copy(J[0]);h.rotation.set(0,0,0);h.position.y+=lift*.4*hk;
  var bdr=m.bd?m.bd.rotation:null;c.rotation.set(bdr?A(bdr.x,0):0,0,bdr?A(bdr.z,0)*1.6:0);
  // head: the classic nod/tilt, a nod while the jaw flaps (talking), and a glance toward the player when he's close
  var hr=m.head?m.head.rotation:null,jaw=0;if(m.jaw&&m.jaw.userData.y0!==undefined)jaw=Math.max(0,Math.min(1,(m.jaw.userData.y0-m.jaw.position.y)/.03));
  var yawT=0;if(P&&!mv&&!md&&m.g.parent){var dx=P.x-m.g.position.x,dz=P.z-m.g.position.z,dd=dx*dx+dz*dz;if(dd<16&&dd>.01)yawT=Math.max(-.85,Math.min(.85,wrap(Math.atan2(dx,dz)-A(m.g.rotation.y,0))))}
  I.yaw+=(yawT-I.yaw)*f(4);
  hd.rotation.set((hr?A(hr.x,0):0)+jaw*.12,(hr?A(hr.y,0):0)+I.yaw,hr?A(hr.z,0):0);
  // limbs: front legs -> arms, back legs -> legs (same mapping and all-fours blend as the new Max)
  aL.rotation.set(fl*.8-qv*QT-(talk&&!w?jaw*.25:0),0,AR.restL+(AR.quadL-AR.restL)*qv);
  var rx=fr*.8*(1-w)-.35*w,rz=AR.restR*(1-w)+w*(.1+Math.sin(now*10)*.28);rx+=(fr*.8-QT-rx)*qv;rz+=(AR.quadR-rz)*qv;
  I.aRx+=(rx-I.aRx)*f(20);I.aRz+=(rz-I.aRz)*f(20);aR.rotation.set(I.aRx,0,I.aRz);
  lL.rotation.set(bl*.75-qv*QT,0,0);lR.rotation.set(br*.75-qv*QT,0,0);
  h.rotation.x+=qv*QT;h.position.y-=qv*.012*hk;hd.rotation.x-=qv*QT*.88;
  var wag=m.tail?A(m.tail.rotation.z,0):0;t1.rotation.set(0,wag*1.6,0);t2.rotation.set(0,wag*1.9,0);
  // held poses: 1 sit (playground, wedding guests), 4 climb (ladder), 5 lying on the surfboard
  if(md){I.lastMd=md;I.lastSd=sd}I.pb+=((md?1:0)-I.pb)*f(10);if(I.pb<.002)I.pb=0;
  if(I.pb>0){var M=md||I.lastMd,k=I.pb,hy=J[0].y,hz=0;
    if(M===1){hy=J[0].y-.1*hk;L2(h,.3,0,0,k);L2(lL,-1.45,0,0,k);L2(lR,-1.45,0,0,k);L2(aL,-.35,0,aL.rotation.z,k);L2(aR,-.35,0,AR.restR+.08,k)}
    else if(M===4){var cl=Math.sin(now*11);L2(h,-pitch+.5,0,0,k);L2(aL,-2.35+cl*.45,0,.25,k);L2(aR,-2.35-cl*.45,0,AR.restR+1.03,k);L2(lL,-.35-cl*.35,0,0,k);L2(lR,-.35+cl*.35,0,0,k);L2(hd,-.45,0,0,k)}
    else if(M===5){hy=.2*hk;L2(h,1.5,0,0,k);L2(hd,-1.25,0,0,k);L2(c,-.1,0,0,k);L2(aL,-1.35,0,.35,k);L2(aR,-1.35,0,AR.restR+.93,k);L2(lL,.05,0,.08,k);L2(lR,.05,0,-.08,k)}
    h.position.y+=(hy-h.position.y)*k;h.position.z+=(hz*hk-h.position.z)*k}
  // blink: the classic eyes squash to .15 -> fur-coloured lids slide down
  var es=m.eyes&&m.eyes[0]?A(m.eyes[0].scale.y,1):1,b=Math.max(0,Math.min(1,(1-es)/.85));
  for(i=0;i<I.lids.length;i++){var Ld=I.lids[i];if(b<.04){Ld.g.visible=false;continue}Ld.g.visible=true;
    Ld.lid.scale.set(Ld.rx,Ld.ry*b,Ld.rz);Ld.lid.position.y=-Ld.ry*b;Ld.lash.scale.set(Ld.rx*1.02,Ld.ry*.12,Ld.rz*1.05);Ld.lash.position.y=-Ld.ry*b*2+Ld.ry*.1;Ld.lash.visible=b>.5}
  // keep the paws / bottom on the ground (not while climbing or lying on a board: those poses place the hips themselves)
  var M2=md||I.lastMd,glT=1-(M2===4||M2===5?I.pb:0);I.gl+=(glT-I.gl)*f(10);
  if(I.gl>.01&&I.C.gv.length){var gy=groundY(I);h.position.y-=gy*I.gl}
  I.state=I.state||{};I.state.quad=qv;I.state.md=md;I.state.wave=w;I.state.talk=talk}
N3.frame=function(sc){frame(sc)};   // diagnostics
function rootOf(o){while(o.parent)o=o.parent;return o}
var nextChk=0;
function frame(sc){var now=performance.now()/1000,P=G('P'),WD=G('WED')||null,ins=N3.inst;
  if(now>nextChk){nextChk=now+1;housekeep()}
  for(var i=0;i<ins.length;i++){var I=ins[i];if(!I.m.g.visible||rootOf(I.m.g)!==sc)continue;scaleOf(I);try{drive(I,now,P,WD)}catch(e){log('drive '+I.key,e)}}}
// once a second: attach to friends built later, re-hide parts added to the classic model, free instances whose model is gone
function housekeep(){if(!N3.on)return;attachAll();var NP=G('NPC')||{};
  N3.inst.slice().forEach(function(I){if(I.n&&NP[I.key]&&NP[I.key].m!==I.m){detach(I);return}hideOld(I)})}

// ---------- panel button ----------
var bEl=null;function btn(){var p=document.getElementById('pbrPanel');if(!p||KART)return;if(!bEl){bEl=document.createElement('button');bEl.style.cssText='border:0;border-radius:6px;padding:4px 6px;font:600 10px system-ui;color:#fff';
  bEl.onclick=function(e){e.stopPropagation();N3.set(!N3.on)};var row=p.firstElementChild;row.insertBefore(bEl,row.lastElementChild)}
  bEl.textContent=N3.on?'New friends':'Classic friends';bEl.style.background=N3.on?'#e0527a':'#3a5a8a'}

// ---------- Pupkart: bake a seated driver pose into a static mesh per character ----------
var KPOSE={hips:[.1,0,0,-.06],legL:[-1.4,0,-.85],legR:[-1.4,0,.85],armL:[-.624,.051,.519],armR:[-.006,-.294,-1.819],head:[-.05,0,0],chest:[.296,0,0],tail:[.9,1.6,0],tail2:[.3,0,0]};   // same as max2kart.js
function kartChar(C,cu,nu){var d=C.data,J=C.J,bones={},list=[],pose=Object.assign({},KPOSE,C.def.kartPose||{});
  d.bones.forEach(function(nm){var b=new T.Object3D();bones[nm]=b;list.push(b)});
  d.bones.forEach(function(nm,i){var p=d.parent[i],b=bones[nm];if(p){bones[p].add(b);b.position.copy(J[i]).sub(J[C.bi[p]])}else b.position.copy(J[i])});
  var root=new T.Object3D();root.add(bones.hips);root.updateMatrixWorld(true);var inv=list.map(function(b){return new T.Matrix4().copy(b.matrixWorld).invert()});
  d.bones.forEach(function(nm){var r=pose[nm];if(r){bones[nm].rotation.set(r[0],r[1],r[2]);if(r[3])bones[nm].position.y+=r[3]*C.hk}});root.updateMatrixWorld(true);
  var Mx=list.map(function(b,i){return new T.Matrix4().multiplyMatrices(b.matrixWorld,inv[i])});
  var nv=d.nv,Pp=new Float32Array(nv*3),Nn=new Float32Array(nv*3),v=new T.Vector3(),nn=new T.Vector3(),acc=new T.Vector3(),accn=new T.Vector3(),m3=new T.Matrix3();
  for(var i=0;i<nv;i++){acc.set(0,0,0);accn.set(0,0,0);for(var k=0;k<4;k++){var w=d.sw[i*4+k]/255;if(!w)continue;var bm=Mx[d.si[i*4+k]];
      v.set(d.pos[i*3],d.pos[i*3+1],d.pos[i*3+2]).applyMatrix4(bm);acc.addScaledVector(v,w);nn.set(d.nor[i*3]/127,d.nor[i*3+1]/127,d.nor[i*3+2]/127).applyMatrix3(m3.setFromMatrix4(bm));accn.addScaledVector(nn,w)}
    accn.normalize();Pp[i*3]=acc.x;Pp[i*3+1]=acc.y;Pp[i*3+2]=acc.z;Nn[i*3]=accn.x;Nn[i*3+1]=accn.y;Nn[i*3+2]=accn.z}
  var g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(Pp,3));g.setAttribute('normal',new T.BufferAttribute(Nn,3));g.setAttribute('uv',new T.BufferAttribute(d.uv,2,true));
  g.setIndex(new T.BufferAttribute(d.idx,1));g.computeBoundingSphere();try{SHAREDG.add(g)}catch(e){}
  var tl=new T.TextureLoader(),col=tl.load(cu),nrm=tl.load(nu);col.flipY=false;nrm.flipY=false;col.encoding=T.sRGBEncoding;
  var mat=new T.MeshStandardMaterial({color:new T.Color(.78,.78,.78),map:col,normalMap:nrm,normalScale:new T.Vector2(.8,.8),roughness:.8,metalness:0});   // Pupkart brightens drivers x1.3: cancel it like max2kart
  if(C.stub&&C.def.stubTint)mat.color.multiply(new T.Color(C.def.stubTint));else if(C.def.tint)mat.color.multiply(new T.Color(C.def.tint));
  C.kgeo=g;C.kmat=mat;C.state='ready';N3.ready=true;kartHook()}
function kartHook(){var FR=G('FRIENDS');if(!FR)return;for(var key in N3.chars){var C=N3.chars[key];if(C.state!=='ready'||!C.kgeo)continue;
  FR.forEach(function(f){if(f.n!==C.def.name||f.__n3)return;f.__n3=1;f.key='npc3d:'+key;f.mk=function(){var g=new T.Group();g.userData.npc3d=key;var m=new T.Mesh(C.kgeo,C.kmat);m.castShadow=true;g.add(m);return g}})}}
function kartStart(){var os=window.sitPose;if(typeof os==='function'&&!os.__n3){window.sitPose=function(m){if(m&&m.userData&&m.userData.npc3d){m.updateMatrixWorld(true);var b=new THREE.Box3().setFromObject(m);
    m.position.y-=b.min.y;m.position.z-=b.min.z-.02+.036;m.updateMatrixWorld(true);return}return os.apply(this,arguments)};window.sitPose.__n3=1}
  live=true;for(var k in N3.defs)loadChar(k)}

// ---------- start ----------
function start(){started=true;T=THREE;
  if(!document.getElementById('gameMain')&&typeof G('FRIENDS')!=='undefined'){KART=true;if(!N3.on)return;try{if(localStorage.getItem('npc3d.on')==='0'&&Q.get('npc3d')===null)return}catch(e){}return kartStart()}
  (function wait(){var ok=false;try{ok=window.__ready&&typeof renderer!=='undefined'&&G('NPC')&&G('scene')}catch(e){}if(!ok)return setTimeout(wait,200);
    try{var v=localStorage.getItem('npc3d.on');if(Q.get('npc3d')===null&&v!==null)N3.on=v==='1'}catch(e){}
    var rr=renderer.render,sIn=G('sceneIn'),sc=G('scene');
    renderer.render=function(s){if(N3.inst.length&&(s===sc||s===sIn))try{frame(s)}catch(e){log('frame',e)}return rr.apply(this,arguments)};
    live=true;if(N3.on)for(var k in N3.defs)loadChar(k);setTimeout(btn,600);setInterval(btn,3000)})()}
(function boot(){if(typeof THREE==='undefined')return setTimeout(boot,100);
  if(document.getElementById('gameMain')||document.readyState!=='loading')start();else addEventListener('DOMContentLoaded',start,{once:true})})();

// ---------- characters ----------
N3.add('bonnie',{name:'Bonnie',bin:'pbr/chars/bonnie.bin',tex:'pbr/chars/bonnie',rel:1,lid:0x1c1d24,stubTint:0x55586a});
})();
