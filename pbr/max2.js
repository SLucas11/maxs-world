// ===== Max's World MOCK: new Max model (upright Yorkie in a bone jumper) =====
// The game still builds and animates its classic Max (legs, head, tail, body groups). This module hides those meshes and
// adds a skinned version of the new model whose skeleton is driven every frame FROM the classic rig:
//   front legs -> arms, back legs -> legs, headG -> head, bodyG -> chest, tail segments -> tail.
// Poses get an upright-dog translation (sit on the bottom, curl up on the side to sleep), walks on all fours when his paws are empty and stands up to hold a tool or wave; blinks with the classic eyes; tools are held in his right paw (fishing casts, digging, chopping and net swings use his arm).
// Only used for Max himself (no custom dog look). Toggle with the "New Max" button or ?max2=0.
(function(){'use strict';
var Q=new URLSearchParams(location.search);
var M2=window.MWMAX2={on:Q.get('max2')!=='0',active:false,ready:false,err:[]};
var S0=1.32,GROW=1.2,S2=S0*GROW,BS=1;   // S0: the size the poses/tools were fitted at (1.2 matched the classic Max, +10% on request); GROW: whole model +20% on request (head and body together)
   // BS: body-only scale, kept at 1 (body-only growth was rejected)
// Growth pivots: the extra 20% is centred on the point where he touches the thing he's on, so he still sits ON the seat, lies ON the bed with his
// head on the pillow, grips the ladder and lies on the surfboard instead of floating/sinking. [x,y,z] in max-local world units, measured at S0.
// 0 upright / all fours (feet) 1 sitting (bottom) 2 in bed (head on the pillow, side on the mattress) 3 curled up 4 climbing (feet on the rung, paws on the rails) 5 lying on the board
var PIV={0:[0,0,0],1:[0,.03,0],2:[0,.18,.15],3:[-.04,.04,.03],4:[0,0,.2],5:[0,.045,.2]},pv=new THREE.Vector3(),pvT=new THREE.Vector3(),pvP=false;
// play items he leans into while using them (the classic rig stays upright there): grow away from the ladder rails / slide steps, not into them
var PLAYPIV={ladder:[0,0,.3],slide:[0,0,.3]};
var T,data=null,geo=null,mat=null,mesh=null,bones=null,B={},J=[],hidden=new Set(),oldMouth=null,mouthRel=null,w=0,hideT=0;
var lids=[],qv=0,QT=1.22;
// all-fours tuning: QP.aL/aR front-leg arm angles, QP.as arm stretch so the front paws reach the ground, QP.br/bs tuck the chin fur (beard bone) under the muzzle
var QP={aL:.61,as:1.1,asR:1.15,br:0,bs:0,hy:0},RALN=null,_qe=null,_qb=null;
var paw=null,HOLD={x:-.95,z:-1.6},aRx=0,aRz=-1.28,hw=0,pb=0,lastMd=0,lastSd=1;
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
  addBeard();armAlign();mesh.updateMatrixWorld(true);mesh.bind(new T.Skeleton(bones));B.hips.scale.setScalar(BS);B.head.scale.setScalar(1/BS);
  M2.QP=QP;M2.B=B;M2.mesh=mesh;M2.data=data;M2.J=J;M2.S2=S2;M2.BS=BS;
  mouthRel=new T.Vector3().fromArray(data.mouth).sub(J[data.bones.indexOf('head')]);
  // eyelids: fur-coloured caps over the painted eyes, slid down by the classic rig's blink (eyes[i].scale.y)
  var hj=J[data.bones.indexOf('head')],k=data.k||1.6,lg=new T.SphereGeometry(1,16,10),lm=new T.MeshStandardMaterial({color:0xbf9673,roughness:.9,skinning:false}),
      dm=new T.MeshStandardMaterial({color:0x2a1c14,roughness:.7});
  [-1,1].forEach(function(sd){var g=new T.Group();g.position.set(sd*.053*k,.352*k,.073*k).sub(hj);g.rotation.y=sd*.38;B.head.add(g);
    var lid=new T.Mesh(lg,lm),lash=new T.Mesh(lg,dm);lid.castShadow=false;lash.castShadow=false;g.add(lid);g.add(lash);g.visible=false;lids.push({g:g,lid:lid,lash:lash,rx:.027*k,ry:.03*k,rz:.013*k})});
  paw=new T.Object3D();paw.name='max2_paw';B.armR.add(paw);paw.position.set(.066,.028,.03).multiplyScalar(data.k||1.6);
  paw.quaternion.setFromEuler(new T.Euler(HOLD.x,0,HOLD.z)).invert();paw.scale.setScalar(1/(S2*BS))}
// chin fur: the long fur under the muzzle used to be blended head/chest, so on all fours (head up, chest tipped forward) it stretched into a
// curtain under the chin. max2.bin now carries a 'beard' bone (child of the head, hinged under the jaw) holding that fur; QP.br/bs tuck it in.
function addBeard(){if(!B.beard){var b=new THREE.Bone();b.name='max2_beard';B.head.add(b);bones.push(b);B.beard=b}}
function armAlign(){var T=THREE,g=mesh.geometry,P=g.attributes.position.array,si=g.attributes.skinIndex.array,sw=g.attributes.skinWeight.array,d=[new T.Vector3(),new T.Vector3()],ix=[data.bones.indexOf('armL'),data.bones.indexOf('armR')];
  for(var i=0;i<P.length/3;i++)for(var k=0;k<4;k++)for(var a=0;a<2;a++)if(si[i*4+k]===ix[a]&&sw[i*4+k]>153)d[a].add(new T.Vector3(P[i*3]-J[ix[a]].x,P[i*3+1]-J[ix[a]].y,P[i*3+2]-J[ix[a]].z));
  d[0].normalize();d[1].normalize();d[0].x=-d[0].x;RALN=new T.Quaternion().setFromUnitVectors(d[1],d[0]);_qe=new T.Euler();_qb=new T.Quaternion()}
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
  grabTools();hideOld();M2.active=true;blobFit(true);fitItems(true);fire('attach');try{SHF=0;renderer.shadowMap.needsUpdate=true}catch(e){}}
function detach(){fire('detach');releaseTools();if(mesh&&mesh.parent)mesh.parent.remove(mesh);hidden.forEach(function(o){o.layers.set(0)});hidden.clear();M2.active=false;blobFit(false);fitItems(false);
  try{headG.position.set(0,.55,.27)}catch(e){}try{SHF=0;renderer.shadowMap.needsUpdate=true}catch(e){}}
// items refitted to the bigger Max (mock only, put back for Classic Max). furn: indoor furniture by id, isl: island/garden objects by id, scale about their base.
// quilt: the bed covers' bump over his body [x,y,z] multipliers, so the bigger Max stays tucked in.
var BEDA={aL:[-.5,0,.6],aR:[-.5,0,-.6]};M2.BEDA=BEDA;   // arms while in bed (tucked under the covers)
var FIT={furn:{dogbed:1.2},isl:{},quilt:[1.25,1.4,1.3]};M2.FIT=FIT;
function fitOne(g,k,on){if(!g)return;var u=g.userData;if(!u.m2fs)u.m2fs=g.scale.clone();var f=on&&k?k:1;g.scale.set(u.m2fs.x*f,u.m2fs.y*f,u.m2fs.z*f)}
function fitItems(on){try{FM.forEach(function(g,it){if(it&&(FIT.furn[it.id]||g.userData.m2fs))fitOne(g,FIT.furn[it.id],on)})}catch(e){}
  try{ISLOBJ.forEach(function(o){if(o&&o.it&&(FIT.isl[o.it.id]||o.g.userData.m2fs))fitOne(o.g,FIT.isl[o.it.id],on)})}catch(e){}}
function fitQuilt(p){if(!p||p.k!=='sleep'||!p.bulge||p.m2q)return;var q=FIT.quilt;p.m2q=1;p.bulge.scale.x*=q[0];p.bulge.scale.z*=q[2];p.bly*=q[1]}
// live size: M2.S2 is the current model scale (npc3d.js reads it to size Bonnie); M2.grow(g) changes the growth (1 = the old size)
M2.S0=S0;M2.GROW=GROW;M2.S2=S2;M2.PIV=PIV;
M2.grow=function(g){GROW=g;S2=S0*g;M2.GROW=g;M2.S2=S2;if(mesh){mesh.scale.setScalar(S2);paw.scale.setScalar(1/(S2*BS))}blobFit(M2.active)};
// his soft ground shadow (the classic blob under max) grows with him; restored for Classic Max
function blobFit(on){try{max.children.forEach(function(o){if(!o.userData.blob)return;if(!o.userData.m2s)o.userData.m2s=o.scale.clone();var b=o.userData.m2s;o.scale.set(b.x*(on?GROW:1),b.y*(on?GROW:1),b.z)})}catch(e){}}
M2.hooks={attach:[],detach:[],drive:[]};function fire(k,a){M2.hooks[k].forEach(function(f){try{f(a)}catch(e){if(M2.err.length<20)log('hook '+k,e)}})}
M2.state={};
M2.set=function(on){M2.on=!!on;try{localStorage.setItem('max2.on',on?'1':'0')}catch(e){}if(on)attach();else detach();btn()};

// ---------- per-frame drive (runs right before the game renders the world) ----------
function A(v,d){return typeof v==='number'&&isFinite(v)?v:d}
// playground / ladder: read what the classic code is doing from its leg pose (legPose 'sit' = front .42 / back -1.4) and body pitch
function playMode(){var f=0,b=0,nf=0,nb=0,mx=0;for(var i=0;i<legs.length;i++){var l=legs[i].lg;mx=Math.max(mx,Math.abs(l.rotation.x));if(l.position.z>0){f+=l.rotation.x;nf++}else{b+=l.rotation.x;nb++}}f/=nf||1;b/=nb||1;
  if(Math.abs(f-.42)<.06&&Math.abs(b+1.4)<.06)return 'sit';if(A(max.rotation.x,0)<-.6)return 'climb';if(mx<.02)return 'stand';return 'quad'}
function drive(){if(!M2.active||!mesh||mesh.parent!==max)return;
  var now=performance.now()/1000,pl=legs,mv=false,g=0,pose=null,sitP=false;try{mv=P.spd>.5;g=gaitPh}catch(e){}try{pose=POSE}catch(e){}
  if(pose)sitP=pose.k==='sit'||pose.k==='bath'||pose.k==='tub';
  // wave when greeting / happy, otherwise arm down
  var want=0;try{if((typeof smileT!=='undefined'&&smileT>.3)||(typeof dlg!=='undefined'&&dlg&&!pose&&!mv))want=1}catch(e){}
  // which tool (if any) is out in his paw
  var tk=null,fi=null,ta=0;try{tools();for(var k in toolG)if(toolG[k].visible){tk=k;break}}catch(e){}try{ta=toolAnim>0?toolAnim:0}catch(e){}
  try{if(tk==='rod'&&F&&F.on&&typeof F.cast==='number'&&/wait|nib|bite/.test(F.ph))fi=F}catch(e){}
  if(tk)want=0;hw+=((tk?1:0)-hw)*.2;
  var quad=!tk&&!want&&!pose,pm=null,surfLie=false;try{if(typeof PLAY!=='undefined'&&PLAY)pm=playMode()}catch(e){}
  try{if(typeof SURF!=='undefined'&&SURF){quad=false;surfLie=/paddle|wait|wipe/.test(SURF.ph)}else if((typeof SEA!=='undefined'&&SEA.on)||(typeof MIR!=='undefined'&&MIR.on))quad=false;   // boat deck; mirror: stands up to show off the outfit
  else if(pm)quad=pm==='quad'&&!tk}catch(e){}
  qv+=((quad?1:0)-qv)*.1;
  w+=(want-w)*.12;
  var h=B.hips,c=B.chest,hd=B.head,aL=B.armL,aR=B.armR,lL=B.legL,lR=B.legR,t1=B.tail,t2=B.tail2;
  h.position.copy(J[0]);h.rotation.set(0,0,0);if(mv)h.position.y+=Math.abs(Math.sin(g))*.016;
  c.rotation.set(A(bodyG.rotation.x,0),0,A(bodyG.rotation.z,0)*1.6);
  var toolNod=ta>0?Math.sin(ta*14)*.35:0;   // the classic rig nods the head to use a mouth tool; the paw does that now
  hd.rotation.set((A(headG.rotation.x,0)-toolNod*hw)*.85,A(headG.rotation.y,0),A(headG.rotation.z,0));
  var fl=pl[0]?A(pl[0].lg.rotation.x,0):0,fr=pl[2]?A(pl[2].lg.rotation.x,0):0,bl=pl[1]?A(pl[1].lg.rotation.x,0):0,br=pl[3]?A(pl[3].lg.rotation.x,0):0;
  aL.rotation.set(fl*.8-qv*QT,0,.1+(QP.aL-.1)*qv);aL.scale.set(1,1+(QP.as-1)*qv,1);aR.scale.setScalar(1+((QP.asR||1)-1)*qv);   // on all fours the left arm swings straight down as a front leg
  var rx=fr*.8*(1-w)-.35*w,rz=-1.28*(1-w)+w*(.1+Math.sin(now*10)*.28);
  if(tk){var hx=HOLD.x+fr*.12,hz=HOLD.z;
    if(fi){var cst=fi.cast;if(cst<1){hx=cst<.4?HOLD.x+(-3.05-HOLD.x)*Math.sin(cst/.4*Math.PI/2):-3.05+2.55*Math.min(1,(cst-.4)/.22)}      // wind up overhead, then throw
      else hx=-1.05+(fi.ph==='bite'?Math.sin(now*32)*.12:0)+(fi.dip>0?.1:0)}                                               // hold the line out; jiggle on a bite
    else if(ta>0)hx=HOLD.x+Math.sin(ta*14)*.75;                                                                          // dig / chop / swing
    rx=rx+(hx-rx)*hw;rz=rz+(hz-rz)*hw}
  aRx+=(rx-aRx)*(fi||ta>0?1:.35);aRz+=(rz-aRz)*(fi||ta>0?1:.35);aR.rotation.set(aRx,0,aRz);
  if(qv>.001){   // right arm becomes the other front leg: the model's right arm is sculpted raised, so it is first turned to mirror the left arm's rest
    _qe.set(fr*.8-QT,0,-(.1+(QP.aL-.1)));_qb.setFromEuler(_qe).multiply(RALN);aR.quaternion.slerp(_qb,qv)}
  lL.rotation.set(bl*.75-qv*QT,0,0);lR.rotation.set(br*.75-qv*QT,0,0);
  h.rotation.x+=qv*QT;h.position.y-=qv*.012;hd.rotation.x-=qv*QT*.88;h.position.y+=qv*QP.hy;B.beard.rotation.x=qv*QP.br;B.beard.scale.set(1,1-qv*QP.bs,1-qv*QP.bs*.5);   // tip the body forward from the hips, lift the head to look ahead
  var ts=tailSeg||[],wag0=ts[0]?A(ts[0].rotation.z,0):0,wag2=ts[2]?A(ts[2].rotation.z,0):wag0;
  t1.rotation.set(0,wag0*3.2,0);t2.rotation.set(0,wag2*3.2,0);var tv=tail&&tail.visible!==false?1:.001;t1.scale.setScalar(tv);
  // held poses: 1 sit (furniture, swings, seesaw...), 2 in bed (lies along the bed, head on the pillow), 3 curled up (dog bed nap, by the fire),
  // 4 climbing (ladder, slide steps), 5 lying on the surfboard. Blended in/out so landing and getting up don't snap.
  var md=0,sd=1;
  if(pose&&pose.ph==='hold'){sd=pose.side||1;if(sitP)md=1;else if(pose.k==='sleep'){var bd=null;try{bd=BEDS[pose.it.id]}catch(e){}md=bd&&!bd.nap?2:3}else if(pose.k==='warm')md=3}
  else if(pose&&(pose.ph==='in'||pose.ph==='out')){lL.rotation.x*=.5;lR.rotation.x*=.5}
  else if(pm==='sit')md=1;else if(pm==='climb')md=4;else if(surfLie)md=5;
  if(md){lastMd=md;lastSd=sd}pb+=((md?1:0)-pb)*.2;if(pb<.002)pb=0;
  if(pb>0){var m=md||lastMd,s=md?sd:lastSd,k=pb,hy=J[0].y,hz=0,hx=0;
    var L2=function(b,x,y,z){b.rotation.set(b.rotation.x+(x-b.rotation.x)*k,b.rotation.y+(y-b.rotation.y)*k,b.rotation.z+(z-b.rotation.z)*k)};
    if(m===1){hy=J[0].y-.1;L2(h,.3,0,0);L2(lL,-1.45,0,0);L2(lR,-1.45,0,0);L2(aL,-.35,0,aL.rotation.z);L2(aR,-.35,0,-1.2)}
    else if(m===2){hy=.27;hz=-.3;L2(h,1.12,s*1.5,0);L2(lL,-.35,0,0);L2(lR,-.5,0,0);L2(aL,BEDA.aL[0],BEDA.aL[1],BEDA.aL[2]);L2(aR,BEDA.aR[0],BEDA.aR[1],BEDA.aR[2]);L2(hd,-.15,0,0);L2(c,.08,0,0)}
    else if(m===3){hy=pose&&pose.k==='warm'?.19:.24;hz=-.22;L2(h,1.45,s*1.5,0);L2(lL,-1.35,0,0);L2(lR,-1.2,0,0);L2(aL,-1.1,0,.25);L2(aR,-1,0,-.25);L2(hd,.1,0,0);L2(c,.3,0,0)}
    else if(m===4){var cl=Math.sin(now*11);L2(h,-A(max.rotation.x,0)+.5,0,0);L2(aL,-2.35+cl*.45,0,.25);L2(aR,-2.35-cl*.45,0,-.25);L2(lL,-.35-cl*.35,0,0);L2(lR,-.35+cl*.35,0,0);L2(hd,-.45,0,0)}
    else if(m===5){var pd=Math.sin(now*9);hy=.2;L2(h,1.5,0,0);L2(hd,-1.25,0,0);L2(c,-.1,0,0);var st=SURF&&SURF.ph==='paddle';L2(aL,st?-1.55+pd*.9:-1.35,0,.35);L2(aR,st?-1.55-pd*.9:-1.35,0,-.35);L2(lL,.05,0,.08);L2(lR,.05,0,-.08)}
    h.position.set(h.position.x+(hx-h.position.x)*k,h.position.y+(hy-h.position.y)*k,h.position.z+(hz-h.position.z)*k)}
  // longer body/legs: lift the hips so his feet stay on the ground (upright, all fours, sitting, climbing). Lying down (bed, curl, surfboard)
  // he rests on his side/belly and the unscaled head, so the hips keep their height there or he'd hover above the bed/ground.
  // grow about the contact point of the current pose (blended with the feet pivot as he gets on/off)
  var pm0=PIV[0],pm1=PIV[pb>0?(md||lastMd):0]||pm0,pp=null;try{if((!md||md===4)&&PLAY&&PLAY.ph==='play')pp=PLAYPIV[PLAY.id]}catch(e){}
  if(pp)pvT.fromArray(pp);else pvT.set(pm0[0]+(pm1[0]-pm0[0])*pb,pm0[1]+(pm1[1]-pm0[1])*pb,pm0[2]+(pm1[2]-pm0[2])*pb);pv.lerp(pvT,pp||pvP?.15:1);pvP=!!pp;
  mesh.position.copy(pv).multiplyScalar(1-GROW);
  var lie=(md||lastMd)===2||(md||lastMd)===3||(md||lastMd)===5?pb:0;h.position.y*=1+(BS-1)*(1-lie);
  // keep held tools in the new mouth: headG follows the head bone so tool offsets (authored for the old mouth) land correctly
  h.updateMatrix();c.updateMatrix();hd.updateMatrix();tmpM.multiplyMatrices(h.matrix,c.matrix).multiply(hd.matrix);
  tmpV.copy(mouthRel).applyMatrix4(tmpM).multiplyScalar(S2).add(mesh.position);                       // new mouth, in max-local space
  tmpQ.setFromEuler(headG.rotation);var off=oldMouth.clone().applyQuaternion(tmpQ);headG.position.copy(tmpV).sub(off);
  var es=1;try{es=A(eyes[0].scale.y,1)}catch(e){}var bl=Math.max(0,Math.min(1,(1-es)/.9));
  for(var i=0;i<lids.length;i++){var L=lids[i];if(bl<.04){L.g.visible=false;continue}L.g.visible=true;
    L.lid.scale.set(L.rx,L.ry*bl,L.rz);L.lid.position.y=-L.ry*bl;L.lash.scale.set(L.rx*1.02,L.ry*.12,L.rz*1.05);L.lash.position.y=-L.ry*bl*2+L.ry*.1;L.lash.visible=bl>.5}
  M2.state.md=md||(pb>0?lastMd:0);M2.state.pb=pb;M2.state.quad=qv;M2.state.tool=tk;M2.state.hold=hw;M2.state.wave=w;M2.state.pose=pose;fire('drive',M2.state);
  grabTools();fitQuilt(pose);if(now>hideT){hideT=now+.8;hideOld();fitItems(true)}}

var MIRF={fov:1.2,aim:1.22};   // (the normal follow cameras are left alone: at the default zoom he's still small on phone/iPad.) mirror view: fov (tan) widening and look-at height factor for the grown Max
function mirFit(){var o={fov:cam.fov,q:cam.quaternion.clone()},sz=1;try{sz=Math.max(.9,(S.look&&S.look.size)||1)}catch(e){}
  var k=(GROW-1)/.2;   // MIRF is tuned for +20%; scale the correction with the growth
  cam.fov=2*Math.atan(Math.tan(o.fov*Math.PI/360)*(1+(MIRF.fov-1)*k))*180/Math.PI;cam.updateProjectionMatrix();cam.lookAt(P.x,.56*sz*(1+(MIRF.aim-1)*k),P.z);return o}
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
    var rr=renderer.render;renderer.render=function(sc,c){if(M2.active&&(sc===scene||sc===sceneIn)){try{drive()}catch(e){if(M2.err.length<20)log('drive',e)}
      // wardrobe mirror: the game frames a 1.4-tall Max; widen the view and aim higher for the bigger Max (this frame only, the game's camera is put back after)
      var mf=null;try{if(GROW!==1&&MIR.on&&c===cam)mf=mirFit()}catch(e){}if(mf){var r=rr.apply(this,arguments);cam.fov=mf.fov;cam.quaternion.copy(mf.q);cam.updateProjectionMatrix();return r}}
      return rr.apply(this,arguments)};
    if(M2.on)attach();setTimeout(btn,500);setInterval(btn,3000)}).catch(function(e){log('load',e)})})();
})();
