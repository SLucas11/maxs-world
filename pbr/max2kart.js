// ===== Pupkart MOCK: new Max in the driver's seat =====
// Loads the same max2.bin, poses the skeleton sitting with paws on the wheel, bakes that pose into a static mesh
// and hands it to Pupkart as Max's model (only when racing as Max, i.e. no custom dog look).
(function(){'use strict';
var K2=window.MWMAX2KART={ready:false,err:null,tris:0,back:.10,grow:1.2};   // grow: the seated Max is 20% bigger too (matches MWMAX2 GROW); the pup normaliser makes every driver the same size, so this is applied after it   // back: nudge the seated Max this far back into the seat so the wheel clears his tummy
var Q=new URLSearchParams(location.search);if(Q.get('max2')==='0')return;
try{if(localStorage.getItem('max2.on')==='0')return}catch(e){}
function parse(buf){var T=THREE,dv=new DataView(buf);if(dv.getUint32(0,true)!==0x3258414d)throw new Error('bad max2.bin');var hl=dv.getUint32(4,true);
  var d=JSON.parse(new TextDecoder().decode(new Uint8Array(buf,8,hl))),o=8+hl,nv=d.nv,ni=d.ni;
  function take(C,n){var a=new C(buf,o,n);o+=n*C.BYTES_PER_ELEMENT;o=(o+3)&~3;return a}
  d.pos=take(Float32Array,nv*3);d.nor=take(Int8Array,nv*3);d.uv=take(Uint16Array,nv*2);d.idx=take(Uint16Array,ni);d.si=take(Uint8Array,nv*4);d.sw=take(Uint8Array,nv*4);return d}
// arms re-fitted for the 20% bigger Max (grow 1.2), who sits .064 further back in the seat so the wheel still clears his tummy and lands in his paws.
// the grow 1.0 fit was: back .036, armL [-.624,.051,.519] armR [-.006,-.294,-1.819], OFF armL [0,.012,.014] armR [0,-.01,.03], SCL armL [1,1.025,1] armR [1,1.11,1]
// seated pose (bone-local rotations), same conventions as the in-game driver
// legs splayed round the steering column, chest leaning in, paws on the rim at ~10 and 2 o'clock (tuned against Pupkart's wheelSt(): torus r=.17, ~.13 above / .75 ahead of the seat point)
var POSE={hips:[.1,0,0,-.06],legL:[-1.4,0,-.85],legR:[-1.4,0,.85],armL:[-.468,.02,.55],armR:[.275,-.425,-1.832],head:[-.05,0,0],chest:[.296,0,0],tail:[.9,1.6,0],tail2:[.3,0,0]};   // tail swung round behind him (straight out to his side it read as a third arm from the front)
var OFF={armL:[0,.012,.013],armR:[0,-.01,.06]},   // per-bone local position nudges [x,y,z] (model units)
    SCL={armL:[1,1.137,1],armR:[1,1.084,1]};       // per-bone local scale: the right sleeve is modelled a touch shorter, stretch it to reach the rim
function bake(d){var T=THREE,J=d.joint.map(function(j){return new T.Vector3(j[0],j[1],j[2])}),bones={},list=[];
  d.bones.forEach(function(n,i){var b=new T.Object3D();bones[n]=b;list.push(b)});
  d.bones.forEach(function(n,i){var p=d.parent[i],b=bones[n];if(p){bones[p].add(b);b.position.copy(J[i]).sub(J[d.bones.indexOf(p)])}else b.position.copy(J[i])});
  var root=new T.Object3D();root.add(bones.hips);root.updateMatrixWorld(true);
  var inv=list.map(function(b){return new T.Matrix4().copy(b.matrixWorld).invert()});
  d.bones.forEach(function(n){var r=POSE[n];if(r){bones[n].rotation.set(r[0],r[1],r[2]);if(r[3])bones[n].position.y+=r[3]}var sc=SCL[n];if(sc)bones[n].scale.set(sc[0],sc[1],sc[2]);var o=OFF[n];if(o){bones[n].position.x+=o[0];bones[n].position.y+=o[1];bones[n].position.z+=o[2]}});root.updateMatrixWorld(true);
  var M=list.map(function(b,i){return new T.Matrix4().multiplyMatrices(b.matrixWorld,inv[i])});
  var nv=d.nv,P=new Float32Array(nv*3),N=new Float32Array(nv*3),v=new T.Vector3(),n=new T.Vector3(),acc=new T.Vector3(),accn=new T.Vector3(),m3=new T.Matrix3();
  for(var i=0;i<nv;i++){acc.set(0,0,0);accn.set(0,0,0);for(var k=0;k<4;k++){var w=d.sw[i*4+k]/255;if(!w)continue;var bm=M[d.si[i*4+k]];
      v.set(d.pos[i*3],d.pos[i*3+1],d.pos[i*3+2]).applyMatrix4(bm);acc.addScaledVector(v,w);
      n.set(d.nor[i*3]/127,d.nor[i*3+1]/127,d.nor[i*3+2]/127).applyMatrix3(m3.setFromMatrix4(bm));accn.addScaledVector(n,w)}
    accn.normalize();P[i*3]=acc.x;P[i*3+1]=acc.y;P[i*3+2]=acc.z;N[i*3]=accn.x;N[i*3+1]=accn.y;N[i*3+2]=accn.z}
  var g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(P,3));g.setAttribute('normal',new T.BufferAttribute(N,3));
  g.setAttribute('uv',new T.BufferAttribute(d.uv,2,true));g.setIndex(new T.BufferAttribute(d.idx,1));g.computeBoundingSphere();K2.tris=d.ni/3;return g}
var GEO=null,MAT=null;
function mk(){var T=THREE,g=new T.Group();g.userData.max2=1;var m=new T.Mesh(GEO,MAT);m.castShadow=true;g.add(m);return g}
fetch('pbr/max2/max2.bin').then(function(r){if(!r.ok)throw new Error('max2.bin '+r.status);return r.arrayBuffer()}).then(function(buf){
  var T=THREE,d=parse(buf);GEO=bake(d);K2.dbg={POSE:POSE,OFF:OFF,SCL:SCL,d:d,rebake:function(){GEO=bake(d);return GEO}};var touch=matchMedia('(pointer:coarse)').matches,s=touch?512:1024,tl=new T.TextureLoader();
  var col=tl.load('pbr/max2/col'+s+'.jpg'),nrm=tl.load('pbr/max2/nrm'+s+'.jpg');col.flipY=false;nrm.flipY=false;col.encoding=T.sRGBEncoding;
  MAT=new T.MeshStandardMaterial({color:new T.Color(.78,.78,.78),map:col,normalMap:nrm,normalScale:new T.Vector2(.8,.8),roughness:.8,metalness:0});   // Pupkart brightens every driver x1.3; cancel that for the textured modelMAT.userData.max2=1;
  (function hook(){var ok=false;try{ok=typeof MAXDEF!=='undefined'&&typeof sitPose==='function'}catch(e){}if(!ok)return setTimeout(hook,100);
    // the classic seating code tilts four-legged pups back onto their bottoms; the new Max is already baked sitting, so just ground him
    var os=window.sitPose;window.sitPose=function(m){if(m&&m.userData&&m.userData.max2){if(!m.userData.m2g){m.userData.m2g=1;m.scale.multiplyScalar(K2.grow)}m.updateMatrixWorld(true);var b=new THREE.Box3().setFromObject(m);m.position.y-=b.min.y;m.position.z-=b.min.z-.02+K2.back;m.updateMatrixWorld(true);return}return os.apply(this,arguments)};
    MAXDEF.mk=mk;MAXDEF.key='max2';try{if(typeof MWDEF!=='undefined'&&MWDEF&&MW&&!MW.look){MWDEF.mk=mk;MWDEF.key='max2'}}catch(e){}
    K2.ready=true})()}).catch(function(e){K2.err=String(e&&e.message||e);console.warn('[max2kart]',e)});
})();
