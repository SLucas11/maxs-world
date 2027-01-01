// ===== Max's World MOCK: new Max model (upright Yorkie in a bone jumper) =====
// The game still builds and animates its classic Max (legs, head, tail, body groups). This module hides those meshes and
// adds a skinned version of the new model whose skeleton is driven every frame FROM the classic rig:
//   front legs -> arms, back legs -> legs, headG -> head, bodyG -> chest, tail segments -> tail.
// Poses get an upright-dog translation (sit on the bottom, curl up on the side to sleep), walks on all fours when his paws are empty and stands up to hold a tool or wave; blinks with the classic eyes; tools are held in his right paw (fishing casts, digging, chopping and net swings use his arm).
// Only used for Max himself (no custom dog look). Toggle with the "New Max" button or ?max2=0.
(function(){'use strict';
var Q=new URLSearchParams(location.search);
var M2=window.MWMAX2={on:Q.get('max2')!=='0',active:false,ready:false,err:[]};
var S2=1.32;   // 1.2 matched the classic Max's presence; +10% on request   // the upright model reads smaller than the chunky classic Max: scale up for the same presence on screen
var T,data=null,geo=null,mat=null,mesh=null,bones=null,B={},J=[],hidden=new Set(),oldMouth=null,mouthRel=null,w=0,hideT=0;
var lids=[],qv=0,QT=1.22;   // QT: how far he tips forward onto all fours
var paw=null,HOLD={x:-.95,z:-1.6},aRx=0,aRz=-1.28,hw=0;
var tmpM=new THREE.Matrix4(),tmpV=new THREE.Vector3(),tmpE=new THREE.Euler(),tmpQ=new THREE.Quaternion();
function log(s,e){M2.err.push(s+': '+(e&&e.message||e));console.warn('[max2]',s,e)}
function low(){try{return LOW}catch(e){return false}}

// ---------- load ----------
function load(){T=THREE;return fetch('pbr/max2/max2.bin').then(function(r){if(!r.ok)throw new Error('max2.bin '+r.status);return r.arrayBuffer()}).then(function(buf){
  var dv=new DataView(buf);if(dv.getUint32(0,true)!==0x3258414d)throw new Error('bad max2.bin');var hl=dv.getUint32(4,true);
  data=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,8,hl)));var o=8+hl,nv=data.nv,ni=data.ni;
  function take(T,n){var a=new T(buf,o,n);o+=n*T.BYTES_PER_ELEMENT;o=(o+3)&~3;return a}
  var pos=take(Float32Array,nv*3),nor=take(Int8Array,nv*3),uv=take(Uint16Array,nv*2),idx=take(Uint16Array,ni),si=take(Uint8Array,nv*4),sw=take(Uint8Array,nv*4);
  geo=new T.BufferGeometry();geo.setAttribute('position',new T.BufferAttribute(pos,3));geo.setAttribute('normal',new T.BufferAttribute(nor,3,true));
  geo.setAttribute('uv',new T.BufferAttribute(uv,2,true));geo.setIndex(new T.BufferAttribute(idx,1));
  geo.setAttribute('skinIndex',new T.BufferAttribute(si,4));geo.setAttribute('skinWeight',new T.BufferAttribute(sw,4,true));geo.computeBoundingSphere();
  var s=low()?512:1024,tl=new T.TextureLoader();
  var col=tl.load('pbr/max2/col'+s+'.jpg'),nrm=tl.load('pbr/max2/nrm'+s+'.jpg');[col,nrm].forEach(function(t){t.flipY=false;t.anisotropy=Math.min(4,renderer.capabilities.getMaxAnisotropy())});
  mat=new T.MeshStandardMaterial({map:col,normalMap:nrm,normalScale:new T.Vector2(.8,.8),roughness:.82,metalness:0,skinning:true});mat.userData.max2=1;
  J=data.joint.map(function(j){return new T.Vector3(j[0],j[1],j[2])});
  M2.ready=true})}

function build(){var T=THREE;bones=[];B={};
  data.bones.forEach(function(n,i){var b=new T.Bone();b.name='max2_'+n;bones.push(b);B[n]=b});
  data.bones.forEach(function(n,i){var p=data.parent[i],b=B[n];if(p){B[p].add(b);b.position.copy(J[i]).sub(J[data.bones.indexOf(p)])}else b.position.copy(J[i])});
  mesh=new T.SkinnedMesh(geo,mat);mesh.name='max2';mesh.scale.setScalar(S2);mesh.add(B.hips);mesh.castShadow=true;mesh.receiveShadow=true;mesh.frustumCulled=false;
  mesh.updateMatrixWorld(true);mesh.bind(new T.Skeleton(bones));
  M2.B=B;M2.mesh=mesh;M2.data=data;M2.J=J;M2.S2=S2;
  mouthRel=new T.Vector3().fromArray(data.mouth).sub(J[data.bones.indexOf('head')]);
  // eyelids: fur-coloured caps over the painted eyes, slid down by the classic rig's blink (eyes[i].scale.y)
  var hj=J[data.bones.indexOf('head')],k=data.k||1.6,lg=new T.SphereGeometry(1,16,10),lm=new T.MeshStandardMaterial({color:0xbf9673,roughness:.9,skinning:false}),
      dm=new T.MeshStandardMaterial({color:0x2a1c14,roughness:.7});
  [-1,1].forEach(function(sd){var g=new T.Group();g.position.set(sd*.053*k,.352*k,.073*k).sub(hj);g.rotation.y=sd*.38;B.head.add(g);
    var lid=new T.Mesh(lg,lm),lash=new T.Mesh(lg,dm);lid.castShadow=false;lash.castShadow=false;g.add(lid);g.add(lash);g.visible=false;lids.push({g:g,lid:lid,lash:lash,rx:.027*k,ry:.03*k,rz:.013*k})});
  paw=new T.Object3D();paw.name='max2_paw';B.armR.add(paw);paw.position.set(.066,.028,.03).multiplyScalar(data.k||1.6);
  paw.quaternion.setFromEuler(new T.Euler(HOLD.x,0,HOLD.z)).invert();paw.scale.setScalar(1/S2)}
function tools(){try{return Object.values(toolG)}catch(e){return[]}}
function grabTools(){tools().forEach(function(g){if(g.parent===paw)return;if(!g.userData.m2o)g.userData.m2o={p:g.position.clone(),q:g.quaternion.clone()};paw.add(g);g.position.set(0,0,0)})}
function releaseTools(){tools().forEach(function(g){if(g.parent!==paw)return;var o=g.userData.m2o;try{headG.add(g)}catch(e){}if(o){g.position.copy(o.p);g.quaternion.copy(o.q)}delete g.userData.m2o})}

// ---------- attach / detach ----------
function isMaxLook(L){return !L||L===MAXLOOK}
function inTool(o){var tg=[];try{tg=Object.values(toolG)}catch(e){}for(var p=o;p&&p!==max;p=p.parent)if(tg.indexOf(p)>=0||p===mesh)return true;return false}
function hideOld(){max.traverse(function(o){if(o===mesh||!(o.isMesh||o.isSprite||o.isLine||o.isPoints))return;if(o.userData.blob||inTool(o))return;
  if(o.layers.mask!==(1<<31)){o.layers.set(31);hidden.add(o)}})}
function attach(){if(!M2.ready||!M2.on)return;try{if(!isMaxLook(S&&S.look))return}catch(e){}
  if(!mesh)build();if(mesh.parent!==max)max.add(mesh);
  try{oldMouth=jaw.position.clone();oldMouth.z+=.06}catch(e){oldMouth=new THREE.Vector3(0,-.12,.24)}
  grabTools();hideOld();M2.active=true;fire('attach');try{SHF=0;renderer.shadowMap.needsUpdate=true}catch(e){}}
function detach(){fire('detach');releaseTools();if(mesh&&mesh.parent)mesh.parent.remove(mesh);hidden.forEach(function(o){o.layers.set(0)});hidden.clear();M2.active=false;
  try{headG.position.set(0,.55,.27)}catch(e){}try{SHF=0;renderer.shadowMap.needsUpdate=true}catch(e){}}
M2.hooks={attach:[],detach:[],drive:[]};function fire(k,a){M2.hooks[k].forEach(function(f){try{f(a)}catch(e){if(M2.err.length<20)log('hook '+k,e)}})}
M2.state={};
M2.set=function(on){M2.on=!!on;try{localStorage.setItem('max2.on',on?'1':'0')}catch(e){}if(on)attach();else detach();btn()};

// ---------- per-frame drive (runs right before the game renders the world) ----------
function A(v,d){return typeof v==='number'&&isFinite(v)?v:d}
function drive(){if(!M2.active||!mesh||mesh.parent!==max)return;
  var now=performance.now()/1000,pl=legs,mv=false,g=0,pose=null,sitP=false;try{mv=P.spd>.5;g=gaitPh}catch(e){}try{pose=POSE}catch(e){}
  if(pose)sitP=pose.k==='sit'||pose.k==='bath'||pose.k==='tub';
  // wave when greeting / happy, otherwise arm down
  var want=0;try{if((typeof smileT!=='undefined'&&smileT>.3)||(typeof dlg!=='undefined'&&dlg&&!pose&&!mv))want=1}catch(e){}
  // which tool (if any) is out in his paw
  var tk=null,fi=null,ta=0;try{tools();for(var k in toolG)if(toolG[k].visible){tk=k;break}}catch(e){}try{ta=toolAnim>0?toolAnim:0}catch(e){}
  try{if(tk==='rod'&&F&&F.on&&typeof F.cast==='number'&&/wait|nib|bite/.test(F.ph))fi=F}catch(e){}
  if(tk)want=0;hw+=((tk?1:0)-hw)*.2;
  var quad=!tk&&!want&&!pose;try{if((typeof SURF!=='undefined'&&SURF)||(typeof SEA!=='undefined'&&SEA.on)||(typeof PLAY!=='undefined'&&PLAY))quad=false}catch(e){}
  qv+=((quad?1:0)-qv)*.1;
  w+=(want-w)*.12;
  var h=B.hips,c=B.chest,hd=B.head,aL=B.armL,aR=B.armR,lL=B.legL,lR=B.legR,t1=B.tail,t2=B.tail2;
  h.position.copy(J[0]);h.rotation.set(0,0,0);if(mv)h.position.y+=Math.abs(Math.sin(g))*.016;
  c.rotation.set(A(bodyG.rotation.x,0),0,A(bodyG.rotation.z,0)*1.6);
  var toolNod=ta>0?Math.sin(ta*14)*.35:0;   // the classic rig nods the head to use a mouth tool; the paw does that now
  hd.rotation.set((A(headG.rotation.x,0)-toolNod*hw)*.85,A(headG.rotation.y,0),A(headG.rotation.z,0));
  var fl=pl[0]?A(pl[0].lg.rotation.x,0):0,fr=pl[2]?A(pl[2].lg.rotation.x,0):0,bl=pl[1]?A(pl[1].lg.rotation.x,0):0,br=pl[3]?A(pl[3].lg.rotation.x,0):0;
  aL.rotation.set(fl*.8-qv*QT,0,.1+.51*qv);   // on all fours the left arm swings straight down as a front leg
  var rx=fr*.8*(1-w)-.35*w,rz=-1.28*(1-w)+w*(.1+Math.sin(now*10)*.28);
  if(tk){var hx=HOLD.x+fr*.12,hz=HOLD.z;
    if(fi){var cst=fi.cast;if(cst<1){hx=cst<.4?HOLD.x+(-3.05-HOLD.x)*Math.sin(cst/.4*Math.PI/2):-3.05+2.55*Math.min(1,(cst-.4)/.22)}      // wind up overhead, then throw
      else hx=-1.05+(fi.ph==='bite'?Math.sin(now*32)*.12:0)+(fi.dip>0?.1:0)}                                               // hold the line out; jiggle on a bite
    else if(ta>0)hx=HOLD.x+Math.sin(ta*14)*.75;                                                                          // dig / chop / swing
    rx=rx+(hx-rx)*hw;rz=rz+(hz-rz)*hw}
  rx=rx+(fr*.8-QT-rx)*qv;rz=rz+(-1.97-rz)*qv;   // right arm becomes the other front leg
  aRx+=(rx-aRx)*(fi||ta>0?1:.35);aRz+=(rz-aRz)*(fi||ta>0?1:.35);aR.rotation.set(aRx,0,aRz);
  lL.rotation.set(bl*.75-qv*QT,0,0);lR.rotation.set(br*.75-qv*QT,0,0);
  h.rotation.x+=qv*QT;h.position.y-=qv*.012;hd.rotation.x-=qv*QT*.88;   // tip the body forward from the hips, lift the head to look ahead
  var ts=tailSeg||[],wag0=ts[0]?A(ts[0].rotation.z,0):0,wag2=ts[2]?A(ts[2].rotation.z,0):wag0;
  t1.rotation.set(0,wag0*3.2,0);t2.rotation.set(0,wag2*3.2,0);var tv=tail&&tail.visible!==false?1:.001;t1.scale.setScalar(tv);
  if(pose&&pose.ph==='hold'){
    if(sitP){h.position.y=J[0].y-.1;h.rotation.x=.3;lL.rotation.x=lR.rotation.x=-1.45;aL.rotation.x=aR.rotation.x=-.35;aR.rotation.z=-1.2}
    else if(pose.k==='sleep'){var sd=pose.side||1;h.rotation.set(0,0,sd*1.38);h.position.y=.09;lL.rotation.x=lR.rotation.x=-.9;aL.rotation.x=aR.rotation.x=-.7;aR.rotation.z=-1.1;hd.rotation.y*=.25;hd.rotation.z=0}}
  else if(pose&&(pose.ph==='in'||pose.ph==='out')){lL.rotation.x*=.5;lR.rotation.x*=.5}
  // keep held tools in the new mouth: headG follows the head bone so tool offsets (authored for the old mouth) land correctly
  h.updateMatrix();c.updateMatrix();hd.updateMatrix();tmpM.multiplyMatrices(h.matrix,c.matrix).multiply(hd.matrix);
  tmpV.copy(mouthRel).applyMatrix4(tmpM).multiplyScalar(S2);                       // new mouth, in max-local space
  tmpQ.setFromEuler(headG.rotation);var off=oldMouth.clone().applyQuaternion(tmpQ);headG.position.copy(tmpV).sub(off);
  var es=1;try{es=A(eyes[0].scale.y,1)}catch(e){}var bl=Math.max(0,Math.min(1,(1-es)/.9));
  for(var i=0;i<lids.length;i++){var L=lids[i];if(bl<.04){L.g.visible=false;continue}L.g.visible=true;
    L.lid.scale.set(L.rx,L.ry*bl,L.rz);L.lid.position.y=-L.ry*bl;L.lash.scale.set(L.rx*1.02,L.ry*.12,L.rz*1.05);L.lash.position.y=-L.ry*bl*2+L.ry*.1;L.lash.visible=bl>.5}
  M2.state.quad=qv;M2.state.tool=tk;M2.state.hold=hw;M2.state.wave=w;M2.state.pose=pose;fire('drive',M2.state);
  grabTools();if(now>hideT){hideT=now+.8;hideOld()}}

// ---------- panel button ----------
var bEl=null;function btn(){var p=document.getElementById('pbrPanel');if(!p)return;if(!bEl){bEl=document.createElement('button');bEl.style.cssText='border:0;border-radius:6px;padding:4px 6px;font:600 10px system-ui;color:#fff';
  bEl.onclick=function(e){e.stopPropagation();M2.set(!M2.on)};var row=p.firstElementChild;row.insertBefore(bEl,row.lastElementChild)}
  bEl.textContent=M2.on?'New Max':'Classic Max';bEl.style.background=M2.on?'#e0527a':'#3a5a8a'}

// ---------- start ----------
(function wait(){var ok=false;try{ok=window.__ready&&typeof renderer!=='undefined'&&typeof max!=='undefined'&&typeof setPlayerLook==='function'}catch(e){}
  if(!ok)return setTimeout(wait,200);
  try{var v=localStorage.getItem('max2.on');if(Q.get('max2')===null&&v!==null)M2.on=v==='1'}catch(e){}
  load().then(function(){
    // rebuild hook: the game clears max's children whenever the look changes
    var orig=window.setPlayerLook;window.setPlayerLook=function(L){var r=orig.apply(this,arguments);hidden.clear();M2.active=false;if(M2.on&&isMaxLook(L))attach();return r};
    var rr=renderer.render;renderer.render=function(sc){if(M2.active&&(sc===scene||sc===sceneIn))try{drive()}catch(e){if(M2.err.length<20)log('drive',e)}return rr.apply(this,arguments)};
    if(M2.on)attach();setTimeout(btn,500);setInterval(btn,3000)}).catch(function(e){log('load',e)})})();
})();
