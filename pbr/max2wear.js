// ===== Max's World MOCK: outfits fitted to the new Max (pbr/max2.js) =====
// The game keeps building its classic garments (wearB/wearH/wearS, hidden while the new Max is shown). This module builds fitted copies:
//  jackets: a skinned shell made from the new model's own jumper triangles (same skeleton, offset outward, smoothed) + skinned trims
//           (collar along the neckline, hem, cuffs, stripes, plackets) + small rigid details stuck onto the shell (buttons, pockets, hood, bow tie...).
//           While a jacket is on, the body's jumper fragments are discarded so the shoulders never poke through when the arms fold.
//  hats:    the game's own hat (mkGarment(id).h), cloned and scaled onto the head bone, sitting on top of the head between the prick ears.
// Outfit changes come from wearRefresh (shop, wardrobe, mirror try-on, startGame) and a per-frame check of S.wd / MIR.wd.
(function(){'use strict';
var W=window.MWWEAR={err:[],n:0};
var T,M2,BA=null,cur={j:undefined,h:undefined,mesh:null},parts=[],SH={};
var LOWQ=false,NKB=null,CX=0,CZ=0,HEM=.152,NECK=.372,UR=3,VR=1;
var ARM=[{b:3,ax:[-.453,-.891,0],cuff:.162},{b:4,ax:[.753,.522,.4],cuff:.13}];
function log(s,e){if(W.err.length<30)W.err.push(s+': '+(e&&e.message||e));console.warn('[max2wear]',s,e)}

// ---------- analysis of the new Max mesh (once) ----------
function analyze(mesh){var g=mesh.geometry,pa=g.attributes.position.array,na=g.attributes.normal.array,si=g.attributes.skinIndex.array,sw=g.attributes.skinWeight.array,
  ix=g.index.array,nv=pa.length/3,J=M2.J,i,k,it;
  function wt(v,b){var s=0;for(var k=0;k<4;k++)if(si[v*4+k]===b)s+=sw[v*4+k];return s/255}
  // weld coincident vertices (uv seams) so offsets never crack
  var map={},wid=new Int32Array(nv),nw=0,wp=[],wn=[];
  for(i=0;i<nv;i++){var key=Math.round(pa[i*3]*2e4)+','+Math.round(pa[i*3+1]*2e4)+','+Math.round(pa[i*3+2]*2e4);var w=map[key];if(w===undefined){w=map[key]=nw++;wp.push(pa[i*3],pa[i*3+1],pa[i*3+2]);wn.push(0,0,0)}wid[i]=w;
    wn[w*3]+=na[i*3]/127;wn[w*3+1]+=na[i*3+1]/127;wn[w*3+2]+=na[i*3+2]/127}
  for(i=0;i<nw;i++){var l=Math.hypot(wn[i*3],wn[i*3+1],wn[i*3+2])||1;wn[i*3]/=l;wn[i*3+1]/=l;wn[i*3+2]/=l}
  // region: jumper torso + sleeves;  part: 0 torso, 1 left sleeve, 2 right sleeve
  var reg=new Uint8Array(nv),part=new Uint8Array(nv),cx=0,cz=0,nc=0,W8=new Float32Array(nv*9);
  for(i=0;i<nv;i++)for(k=0;k<9;k++)W8[i*9+k]=wt(i,k);
  for(i=0;i<nv;i++){var y=pa[i*3+1];if(y>HEM&&y<.33&&W8[i*9+2]<.2&&W8[i*9]+W8[i*9+1]>.5){cx+=pa[i*3];cz+=pa[i*3+2];nc++}}cx/=nc||1;cz/=nc||1;
  // neckline: per direction around the torso, just under the lowest head-weighted vertex (lower at the front, under the chin)
  var NB=24,nk=new Float32Array(NB).fill(NECK);
  for(i=0;i<nv;i++){var y=pa[i*3+1];if(W8[i*9+2]<.35||y<.28||y>NECK+.03)continue;var b=Math.floor((Math.atan2(pa[i*3]-cx,pa[i*3+2]-cz)/(2*Math.PI)+.5)*NB)%NB;if(y-.004<nk[b])nk[b]=y-.004}
  for(it=0;it<3;it++){var nn=new Float32Array(NB);for(i=0;i<NB;i++)nn[i]=Math.min(nk[i],(nk[(i+NB-1)%NB]+nk[i]*2+nk[(i+1)%NB])/4);nk=nn}
  NKB=nk;CX=cx;CZ=cz;
  for(i=0;i<nv;i++){var x=pa[i*3],y=pa[i*3+1],z=pa[i*3+2],wT=W8[i*9]+W8[i*9+1],wLg=W8[i*9+5]+W8[i*9+6],wTl=W8[i*9+7]+W8[i*9+8],wL=W8[i*9+3],wR=W8[i*9+4];
    if(wL>wT&&wL>=wR){part[i]=1;var A=ARM[0],j=J[A.b],t=(x-j.x)*A.ax[0]+(y-j.y)*A.ax[1]+(z-j.z)*A.ax[2];reg[i]=t<=A.cuff?1:0}
    else if(wR>wT&&wR>wL){part[i]=2;A=ARM[1];j=J[A.b];t=(x-j.x)*A.ax[0]+(y-j.y)*A.ax[1]+(z-j.z)*A.ax[2];reg[i]=t<=A.cuff?1:0}
    else{part[i]=0;reg[i]=(W8[i*9+2]<.6&&wLg<.5&&wTl<.3&&y>=HEM&&y<=neckY(x,z))?1:0}}
  // smoothed welded positions over the region (irons out the knit/fur relief)
  var inW=new Uint8Array(nw);for(i=0;i<nv;i++)if(reg[i])inW[wid[i]]=1;
  var adj=[];for(i=0;i<nw;i++)adj.push([]);
  for(i=0;i<ix.length;i+=3)for(k=0;k<3;k++){var a=wid[ix[i+k]],b=wid[ix[i+(k+1)%3]];if(adj[a].indexOf(b)<0)adj[a].push(b);if(adj[b].indexOf(a)<0)adj[b].push(a)}
  var sp=wp.slice();for(it=0;it<6;it++){var lam=it%2?-.53:.5,np=sp.slice();for(i=0;i<nw;i++){if(!inW[i])continue;var ad=adj[i],sx=0,sy=0,sz=0;if(!ad.length)continue;
      for(k=0;k<ad.length;k++){sx+=sp[ad[k]*3];sy+=sp[ad[k]*3+1];sz+=sp[ad[k]*3+2]}np[i*3]+=(sx/ad.length-sp[i*3])*lam;np[i*3+1]+=(sy/ad.length-sp[i*3+1])*lam;np[i*3+2]+=(sz/ad.length-sp[i*3+2])*lam}sp=np}
  // normals of the smoothed surface (well behaved even where the fur/knit has spikes)
  var sn=new Float32Array(nw*3),va=new T.Vector3(),vb=new T.Vector3(),vc=new T.Vector3();
  for(i=0;i<ix.length;i+=3){var a0=wid[ix[i]],b0=wid[ix[i+1]],c0=wid[ix[i+2]];va.fromArray(sp,a0*3);vb.fromArray(sp,b0*3).sub(va);vc.fromArray(sp,c0*3).sub(va);vb.cross(vc);
    [a0,b0,c0].forEach(function(q){sn[q*3]+=vb.x;sn[q*3+1]+=vb.y;sn[q*3+2]+=vb.z})}
  for(i=0;i<nw;i++){var l2=Math.hypot(sn[i*3],sn[i*3+1],sn[i*3+2]);if(l2>1e-12&&inW[i]&&(sn[i*3]*wn[i*3]+sn[i*3+1]*wn[i*3+1]+sn[i*3+2]*wn[i*3+2])/l2>-.2){wn[i*3]=sn[i*3]/l2;wn[i*3+1]=sn[i*3+1]/l2;wn[i*3+2]=sn[i*3+2]/l2}}
  // arm bases for sleeve uvs
  ARM.forEach(function(A){var ax=new T.Vector3().fromArray(A.ax).normalize(),e1=new T.Vector3(0,0,1).cross(ax).normalize(),e2=ax.clone().cross(e1);A.v=ax;A.e1=e1;A.e2=e2;A.j=J[A.b]});
  BA={pa:pa,si:si,sw:sw,ix:ix,nv:nv,wid:wid,wp:wp,wn:wn,sp:sp,reg:reg,part:part,cx:cx,cz:cz,wt:wt}}

function neckY(x,z){var NB=NKB.length,f=(Math.atan2(x-CX,z-CZ)/(2*Math.PI)+.5)*NB-.5,i0=Math.floor(f),t=f-i0;return NKB[(i0+NB)%NB]*(1-t)+NKB[(i0+1+NB)%NB]*t}
function uvOf(pt,x,y,z,out){if(pt===0){out[0]=(Math.atan2(x-CX,z-CZ)/(2*Math.PI)+.5)*UR;out[1]=(y-HEM)/(NECK-HEM)*VR}
  else{var A=ARM[pt-1],qx=x-A.j.x,qy=y-A.j.y,qz=z-A.j.z,t=qx*A.v.x+qy*A.v.y+qz*A.v.z,a=qx*A.e1.x+qy*A.e1.y+qz*A.e1.z,b=qx*A.e2.x+qy*A.e2.y+qz*A.e2.z;
    out[0]=Math.atan2(b,a)/(2*Math.PI)+.5;out[1]=1-t/A.cuff*.8}}

// ---------- skinned shell over the jumper, offset d (cached per d, never disposed) ----------
function shell(d){var key='s'+d;if(SH[key])return SH[key];var B=BA,P=[],N=[],U=[],SI=[],SW=[],PT=[],uv=[0,0],i,k;
  for(i=0;i<B.ix.length;i+=3){var a=B.ix[i],b=B.ix[i+1],c=B.ix[i+2],n=B.reg[a]+B.reg[b]+B.reg[c];if(n<1)continue;
    var pt=B.part[a]===B.part[b]||B.part[a]===B.part[c]?B.part[a]:B.part[b];var u0=P.length/3;
    [a,b,c].forEach(function(v){var w=B.wid[v],x=B.sp[w*3],y=B.sp[w*3+1],z=B.sp[w*3+2];
      if(!B.reg[v]){var vp=B.part[v];if(vp===0){y=Math.max(HEM-.003,Math.min(neckY(x,z)+.003,y))}else{var A=ARM[vp-1],t=(x-A.j.x)*A.v.x+(y-A.j.y)*A.v.y+(z-A.j.z)*A.v.z;if(t>A.cuff+.003){t-=A.cuff+.003;x-=A.v.x*t;y-=A.v.y*t;z-=A.v.z*t}}}
      uvOf(pt,x,y,z,uv);U.push(uv[0],uv[1]);var e=(B.wp[w*3]-B.sp[w*3])*B.wn[w*3]+(B.wp[w*3+1]-B.sp[w*3+1])*B.wn[w*3+1]+(B.wp[w*3+2]-B.sp[w*3+2])*B.wn[w*3+2];if(e>d*.3&&B.reg[v]){var f=Math.min(1,(e-d*.3)/(d*.7));x+=(B.wp[w*3]-B.sp[w*3])*f;y+=(B.wp[w*3+1]-B.sp[w*3+1])*f;z+=(B.wp[w*3+2]-B.sp[w*3+2])*f;e=e*(1-f)}var dd=Math.max(d,e+d*.7);x+=B.wn[w*3]*dd;y+=B.wn[w*3+1]*dd;z+=B.wn[w*3+2]*dd;P.push(x,y,z);N.push(B.wn[w*3],B.wn[w*3+1],B.wn[w*3+2]);
      for(k=0;k<4;k++){SI.push(B.si[v*4+k]);SW.push(B.sw[v*4+k]/255)}});PT.push(pt);
    var rep=pt===0?UR:1,ua=U[u0*2],ub=U[u0*2+2],uc=U[u0*2+4],mx=Math.max(ua,ub,uc),mn=Math.min(ua,ub,uc);
    if(mx-mn>rep/2)for(k=0;k<3;k++)if(U[(u0+k)*2]<rep/2)U[(u0+k)*2]+=rep}
  var g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(P,3));g.setAttribute('normal',new T.Float32BufferAttribute(N,3));g.setAttribute('uv',new T.Float32BufferAttribute(U,2));
  g.setAttribute('skinIndex',new T.Uint16BufferAttribute(SI,4));g.setAttribute('skinWeight',new T.Float32BufferAttribute(SW,4));g.computeBoundingSphere();g.userData.keep=1;g.userData.part=PT;
  return SH[key]=g}

// ---------- skinned band (hem / cuff / collar / stripe) along the shell's cross-section at a plane ----------
// o: plane point, a: plane normal (unit), pt: shell part to cut, rr: radial half-thickness, hh: half-height along a, out: push outward
function band(g,pt,o,a,rr,hh,out,key){key=key||('b'+g.id+'|'+[pt,o.x,o.y,o.z,a.x,a.y,a.z,rr,hh,out].map(function(v){return Math.round(v*1e4)}).join(','));if(SH[key])return SH[key];
  var pa=g.attributes.position.array,PT=g.userData.part,e1=new T.Vector3(),e2=new T.Vector3(),pts=[],i,k,tmp=new T.Vector3(),q=new T.Vector3();
  e1.set(Math.abs(a.y)<.9?0:1,Math.abs(a.y)<.9?1:0,0).cross(a).normalize();e2.crossVectors(a,e1);
  for(i=0;i<PT.length;i++){if(PT[i]!==pt)continue;var sd=[0,0,0];for(k=0;k<3;k++)sd[k]=(pa[(i*3+k)*3]-o.x)*a.x+(pa[(i*3+k)*3+1]-o.y)*a.y+(pa[(i*3+k)*3+2]-o.z)*a.z;
    for(k=0;k<3;k++){var k2=(k+1)%3;if((sd[k]<0)!==(sd[k2]<0)){var f=sd[k]/(sd[k]-sd[k2]),b0=(i*3+k)*3,b1=(i*3+k2)*3;
      tmp.set(pa[b0]+(pa[b1]-pa[b0])*f-o.x,pa[b0+1]+(pa[b1+1]-pa[b0+1])*f-o.y,pa[b0+2]+(pa[b1+2]-pa[b0+2])*f-o.z);pts.push(tmp.dot(e1),tmp.dot(e2))}}}
  if(pts.length<6)return null;
  var cx=0,cy=0,n=pts.length/2;for(i=0;i<n;i++){cx+=pts[i*2];cy+=pts[i*2+1]}cx/=n;cy/=n;
  var NB=LOWQ?20:32,R=new Float32Array(NB).fill(-1);for(i=0;i<n;i++){var dx=pts[i*2]-cx,dy=pts[i*2+1]-cy,b=Math.floor((Math.atan2(dy,dx)/(2*Math.PI)+.5)*NB)%NB,r=Math.hypot(dx,dy);if(r>R[b])R[b]=r}
  for(i=0;i<NB;i++)if(R[i]<0){var l=1,r2=1;while(R[(i-l+NB)%NB]<0&&l<NB)l++;while(R[(i+r2)%NB]<0&&r2<NB)r2++;var A0=R[(i-l+NB)%NB],A1=R[(i+r2)%NB];R[i]=(A0*r2+A1*l)/(l+r2)}
  var R2=new Float32Array(NB);for(i=0;i<NB;i++)R2[i]=Math.max(R[i],(R[(i+NB-1)%NB]+R[i]*2+R[(i+1)%NB])/4);
  var MS=8,P=[],N=[],U=[],SI=[],SW=[],IX=[],c=new T.Vector3().copy(o).addScaledVector(e1,cx).addScaledVector(e2,cy);
  for(i=0;i<=NB;i++){var th=((i%NB)+.5)/NB*2*Math.PI-Math.PI,rd=tmp.copy(e1).multiplyScalar(Math.cos(th)).addScaledVector(e2,Math.sin(th)),rad=R2[i%NB]+out;
    var nb=nearest(c.x+rd.x*rad,c.y+rd.y*rad,c.z+rd.z*rad,pt);
    for(k=0;k<=MS;k++){var ph=k/MS*2*Math.PI,cr=Math.cos(ph),sr=Math.sin(ph);q.copy(c).addScaledVector(rd,rad+rr*cr).addScaledVector(a,hh*sr);P.push(q.x,q.y,q.z);
      q.copy(rd).multiplyScalar(cr/rr).addScaledVector(a,sr/hh).normalize();N.push(q.x,q.y,q.z);U.push(i/NB*(pt?2:6),k/MS);
      for(var m=0;m<4;m++){SI.push(BA.si[nb*4+m]);SW.push(BA.sw[nb*4+m]/255)}}}
  for(i=0;i<NB;i++)for(k=0;k<MS;k++){var v0=i*(MS+1)+k,v1=v0+MS+1;IX.push(v0,v1,v0+1,v1,v1+1,v0+1)}
  var bg=new T.BufferGeometry();bg.setAttribute('position',new T.Float32BufferAttribute(P,3));bg.setAttribute('normal',new T.Float32BufferAttribute(N,3));bg.setAttribute('uv',new T.Float32BufferAttribute(U,2));
  bg.setAttribute('skinIndex',new T.Uint16BufferAttribute(SI,4));bg.setAttribute('skinWeight',new T.Float32BufferAttribute(SW,4));bg.setIndex(IX);bg.computeBoundingSphere();bg.userData.keep=1;bg.userData.c=c;return SH[key]=bg}
// collar: a band that follows the neckline curve (lower at the front, under the chin)
function neckBand(g,rr,hh,out,dy){var key='n'+g.id+'|'+[rr,hh,out,dy||0].join(',');if(SH[key])return SH[key];var NB=LOWQ?20:32,L=[],i,k;
  for(i=0;i<NB;i++){var th=(i+.5)/NB*2*Math.PI-Math.PI,sx=Math.sin(th),sz=Math.cos(th),x0=CX+sx*.05,z0=CZ+sz*.05,y=neckY(x0,z0)-.004+(dy||0),h=hit(g,CX+sx*.5,y,CZ+sz*.5,-sx,0,-sz,0);
    L.push(h?Math.hypot(h.p.x-CX,h.p.z-CZ):-1)}
  for(i=0;i<NB;i++)if(L[i]<0){var l=1,r2=1;while(L[(i-l+NB)%NB]<0&&l<NB)l++;while(L[(i+r2)%NB]<0&&r2<NB)r2++;L[i]=(L[(i-l+NB)%NB]*r2+L[(i+r2)%NB]*l)/(l+r2)}
  var MS=8,P=[],N=[],U=[],SI=[],SW=[],IX=[],q=new T.Vector3(),rd=new T.Vector3(),a=new T.Vector3(),c=new T.Vector3();
  for(i=0;i<=NB;i++){var th=((i%NB)+.5)/NB*2*Math.PI-Math.PI,sx=Math.sin(th),sz=Math.cos(th),rad=Math.max(L[i%NB],(L[(i+NB-1)%NB]+L[i%NB]*2+L[(i+1)%NB])/4)+out;
    var y=neckY(CX+sx*.05,CZ+sz*.05)-.004+(dy||0);rd.set(sx,0,sz);c.set(CX,y,CZ);
    a.set(0,1,0);
    var nb=nearest(c.x+sx*rad,y,c.z+sz*rad,0);
    for(k=0;k<=MS;k++){var ph=k/MS*2*Math.PI,cr=Math.cos(ph),sr=Math.sin(ph);q.copy(c).addScaledVector(rd,rad+rr*cr).addScaledVector(a,hh*sr);P.push(q.x,q.y,q.z);
      q.copy(rd).multiplyScalar(cr/rr).addScaledVector(a,sr/hh).normalize();N.push(q.x,q.y,q.z);U.push(i/NB*6,k/MS);
      for(var m=0;m<4;m++){SI.push(BA.si[nb*4+m]);SW.push(BA.sw[nb*4+m]/255)}}}
  for(i=0;i<NB;i++)for(k=0;k<MS;k++){var v0=i*(MS+1)+k,v1=v0+MS+1;IX.push(v0,v1,v0+1,v1,v1+1,v0+1)}
  var bg=new T.BufferGeometry();bg.setAttribute('position',new T.Float32BufferAttribute(P,3));bg.setAttribute('normal',new T.Float32BufferAttribute(N,3));bg.setAttribute('uv',new T.Float32BufferAttribute(U,2));
  bg.setAttribute('skinIndex',new T.Uint16BufferAttribute(SI,4));bg.setAttribute('skinWeight',new T.Float32BufferAttribute(SW,4));bg.setIndex(IX);bg.computeBoundingSphere();bg.userData.keep=1;return SH[key]=bg}
function nearest(x,y,z,pt){var B=BA,bi=0,bd=1e9;for(var v=0;v<B.nv;v++){if(B.part[v]!==pt)continue;var dx=B.pa[v*3]-x,dy=B.pa[v*3+1]-y,dz=B.pa[v*3+2]-z,dd=dx*dx+dy*dy+dz*dz;if(dd<bd){bd=dd;bi=v}}return bi}
// shell-surface point: cast a ray (bind space) at the shell; returns {p,n} or null
var _ray=null,_a=null,_b=null,_c=null,_h=null;
function hit(g,ox,oy,oz,dx,dy,dz,pt){if(!_ray){_ray=new T.Ray();_a=new T.Vector3();_b=new T.Vector3();_c=new T.Vector3();_h=new T.Vector3()}
  _ray.origin.set(ox,oy,oz);_ray.direction.set(dx,dy,dz).normalize();var pa=g.attributes.position.array,PT=g.userData.part,best=null,bd=1e9;
  for(var i=0;i<PT.length;i++){if(pt!=null&&PT[i]!==pt)continue;_a.fromArray(pa,i*9);_b.fromArray(pa,i*9+3);_c.fromArray(pa,i*9+6);if(_ray.intersectTriangle(_a,_b,_c,false,_h)){var d=_h.distanceTo(_ray.origin);if(d<bd){bd=d;best={p:_h.clone(),n:_b.clone().sub(_a).cross(_c.clone().sub(_a)).normalize()}}}}
  if(best&&best.n.dot(_ray.direction)>0)best.n.negate();return best}
function skinned(geo,mat){var m=new T.SkinnedMesh(geo,mat);m.bind(M2.mesh.skeleton,M2.mesh.bindMatrix);m.frustumCulled=false;m.castShadow=true;m.receiveShadow=true;M2.mesh.add(m);parts.push(m);return m}
function rigid(obj,bone,p){obj.position.set(p.x,p.y,p.z).sub(M2.J[bone]);M2.B[['hips','chest','head','armL','armR'][bone]].add(obj);obj.traverse(function(o){if(o.isMesh)o.castShadow=true});parts.push(obj);return obj}
function skinMat(o,extra){var m=new T.MeshStandardMaterial(Object.assign({color:o.color,map:o.tex?o.tex():null,roughness:o.gloss!=null?o.gloss:.9,metalness:0,side:T.DoubleSide,skinning:true},extra||{}));return m}

// ---------- jackets ----------
function mat(c,ro,ex){return new T.MeshStandardMaterial(Object.assign({color:c,roughness:ro!=null?ro:.6,metalness:0,skinning:true},ex||{}))}
function rmat(c,ro,met){return new T.MeshStandardMaterial({color:c,roughness:ro!=null?ro:.4,metalness:met||0})}
var V3=function(x,y,z){return new T.Vector3(x,y,z)},UP=null;
// skinned ribbon laid on the shell front along a path(s)->[x,y]; w: width; lift: off the surface
function ribbon(g,path,w,lift,n,dir,key){key='r'+g.id+key;if(SH[key])return SH[key];dir=dir||1;var P=[],N=[],U=[],SI=[],SW=[],IX=[],i,side=new T.Vector3(),tg=new T.Vector3(),rows=0;
  for(i=0;i<=n;i++){var xy=path(i/n),h=hit(g,xy[0],xy[1],dir*.6,0,0,-dir,0);if(!h)continue;
    var nx=i<n?path((i+1)/n):xy,pv=i>0?path((i-1)/n):xy;tg.set(nx[0]-pv[0],nx[1]-pv[1],0).normalize();side.crossVectors(tg,h.n).normalize();
    var nb=nearest(h.p.x,h.p.y,h.p.z,0);for(var k=-1;k<=1;k+=2){var q=h.p.clone().addScaledVector(h.n,lift).addScaledVector(side,k*w/2);P.push(q.x,q.y,q.z);N.push(h.n.x,h.n.y,h.n.z);U.push(k<0?0:1,i/n*2);
      for(var m=0;m<4;m++){SI.push(BA.si[nb*4+m]);SW.push(BA.sw[nb*4+m]/255)}}rows++}
  for(i=0;i<rows-1;i++){var a=i*2;IX.push(a,a+1,a+2,a+1,a+3,a+2)}
  var rg=new T.BufferGeometry();rg.setAttribute('position',new T.Float32BufferAttribute(P,3));rg.setAttribute('normal',new T.Float32BufferAttribute(N,3));rg.setAttribute('uv',new T.Float32BufferAttribute(U,2));
  rg.setAttribute('skinIndex',new T.Uint16BufferAttribute(SI,4));rg.setAttribute('skinWeight',new T.Float32BufferAttribute(SW,4));rg.setIndex(IX);rg.computeBoundingSphere();rg.userData.keep=1;return SH[key]=rg}
// rigid piece stuck on the shell where a ray from the front (dir 1) or back (dir -1) lands, parented to the nearest body bone, +Z along the surface normal
function stick(g,obj,x,y,dir,lift,pt){pt=pt==null?0:pt;var h=hit(g,x,y,(dir||1)*.6,0,0,-(dir||1),pt);if(!h){disposeObj(obj);return null}
  var v=nearest(h.p.x,h.p.y,h.p.z,pt),bw=-1,bb=1;[0,1,3,4].forEach(function(b){var w=BA.wt(v,b);if(w>bw){bw=w;bb=b}});
  obj.quaternion.setFromUnitVectors(V3(0,0,1),h.n);h.p.addScaledVector(h.n,lift||0);rigid(obj,bb,h.p);return obj}
var SPG0=null,BOXG=null,CAPE=null;function sphG(){return SPG0||(SPG0=new T.SphereGeometry(1,12,8),SPG0.userData.keep=1,SPG0)}function boxG(){return BOXG||(BOXG=new T.BoxGeometry(1,1,1),BOXG.userData.keep=1,BOXG)}
function blob(m,sx,sy,sz){var o=new T.Mesh(sphG(),m);o.scale.set(sx,sy,sz);return o}
function box(m,sx,sy,sz){var o=new T.Mesh(boxG(),m);o.scale.set(sx,sy,sz);return o}
function buttons(g,ys,m,x,r){ys.forEach(function(y){stick(g,blob(m,r||.0085,r||.0085,.0045),x||0,y,1,.001)})}
function pockets(g,m,y,w){[-1,1].forEach(function(s){var o=box(m,w||.034,.012,.004);if(stick(g,o,s*.055,y||.3,1,.001))o.rotateZ(s*-.12)})}
function hood(g,m){var grp=new T.Group();grp.add(blob(m,.085,.05,.04));stick(g,grp,0,NECK-.045,-1,.02)}   // folded-down hood on the upper back
function placket(g,w,y0,y1,x){return ribbon(g,function(s){return[x||0,y0+(y1-y0)*s]},w,.0015,10,1,'pk'+[w,y0,y1,x||0].join(','))}
var JK={
 _:{d:.008},
 puffer:{d:.017,hem:[.009,.012],cuff:[.009,.011],f:function(g,o,M){var cm=M.cm;[.205,.255,.305].forEach(function(y){var b=band(g,0,V3(0,y,0),UP,.006,.007,-.002);if(b)skinned(b,cm)});
   ARM.forEach(function(A,i){[.06,.11].forEach(function(t){var b=band(g,i+1,A.j.clone().addScaledVector(A.v,t),A.v,.005,.007,-.002);if(b)skinned(b,cm)})});skinned(placket(g,.008,HEM,NECK),mat(0xc8ccd0,.3,{metalness:.6}))}},
 raincoat:{d:.01,f:function(g,o,M){hood(g,M.cmR);var tg=rmat(0x6a4428,.7);[.33,.29,.25].forEach(function(y){stick(g,box(tg,.028,.008,.008),0,y,1,.004)});
   var st=band(g,0,V3(0,.205,0),UP,.0025,.006,.0005);if(st)skinned(st,mat(0xd8dce0,.2))}},
 tartan:{f:function(g,o,M){buttons(g,[.31,.26,.21],M.brass,.028);buttons(g,[.31,.26,.21],M.brass,-.028)}},
 denim:{f:function(g,o,M){buttons(g,[.33,.29,.25,.21],M.brass);pockets(g,M.cmR,.31);skinned(placket(g,.006,HEM,NECK-.01,.012),mat(0xd8a050,.7))}},
 jumper:{collar:[.016,.016,'cm'],hem:[.009,.012,'cm'],cuff:[.008,.011,'cm']},
 wax:{f:function(g,o,M){buttons(g,[.33,.28,.23,.19],M.brass);pockets(g,M.tmR,.21,.04)}},
 tux:{collar:[.007,.012,0xffffff],hem:[.004,.006,'cm'],cuff:[.005,.007,0xffffff],f:function(g,o,M){
   skinned(ribbon(g,function(s){return[0,.2+s*.16]},.055,.0012,8,1,'shirt'),mat(0xffffff,.5));
   [-1,1].forEach(function(sd){skinned(ribbon(g,function(s){return[sd*(.018+s*.035),.235+s*.13]},.022,.0022,8,1,'lap'+sd),mat(0x2a2a32,.25))});
   var bt=new T.Group(),bm=rmat(0x111114,.3);[-1,1].forEach(function(sd){var l=blob(bm,.018,.011,.006);l.position.x=sd*.016;l.rotation.z=sd*.35;bt.add(l)});bt.add(blob(bm,.007,.007,.007));stick(g,bt,0,NECK-.016,1,.007);
   buttons(g,[.27,.23],rmat(0x111111,.2),0,.006)}},
 cardigan:{f:function(g,o,M){skinned(placket(g,.016,HEM,NECK-.005),mat(o.trim,.8));buttons(g,[.33,.29,.25,.21],rmat(0xffffff,.3))}},
 hawaiian:{d:.006,hem:0,f:function(g,o,M){buttons(g,[.32,.27,.22],rmat(0xf8f4e8,.3))}},
 xjumper:{collar:[.01,.012],hem:[.008,.012],cuff:[.007,.011]},
 santacoat:{d:.011,collar:[.013,.014,0xffffff,'fur'],hem:[.016,.016,0xffffff,'fur'],cuff:[.014,.014,0xffffff,'fur'],f:function(g,o,M){
   skinned(placket(g,.024,HEM,NECK-.01),mat(0xffffff,1));var belt=band(g,0,V3(0,.2,0),UP,.004,.011,.001);if(belt)skinned(belt,mat(0x1a1a1a,.4));
   var bk=new T.Group();bk.add(box(rmat(0xf2c14e,.25,.8),.034,.028,.006));bk.add(box(rmat(0x1a1a1a,.4),.022,.016,.008));stick(g,bk,0,.2,1,.006)}},
 rainbowknit:{hem:[.008,.012],cuff:[.007,.011],collar:[.01,.012]},
 leather:{d:.01,collar:[.008,.012,0x1c1c20],f:function(g,o,M){skinned(ribbon(g,function(s){return[-.045+s*.07,HEM+.004+s*(NECK-HEM-.02)]},.006,.0015,10,1,'zip'),mat(0xc8ccd0,.25,{metalness:.7}));
   stick(g,box(rmat(0xc8ccd0,.25,.7),.008,.018,.004),.012,.32,1,.003);[-1,1].forEach(function(sd){var z=box(rmat(0xc8ccd0,.25,.7),.03,.004,.003);if(stick(g,z,sd*.065,.235,1,.002))z.rotateZ(sd*.25)})}},
 parka:{d:.014,hem:[.009,.012],collar:[.013,.015,0xf2ece0,'fur'],f:function(g,o,M){hood(g,M.cmR);pockets(g,M.cmR,.21,.04);var tg=rmat(0x3a2a1a,.6);[.33,.28,.23].forEach(function(y){stick(g,box(tg,.022,.007,.007),0,y,1,.004)})}},
 varsity:{collar:[.009,.012],hem:[.01,.014],cuff:[.009,.013],f:function(g,o,M){var cr=mat(0xfbfaf6,.6);ARM.forEach(function(A,i){[.085,.105].forEach(function(t){var b=band(g,i+1,A.j.clone().addScaledVector(A.v,t),A.v,.002,.004,.001);if(b)skinned(b,cr)})});buttons(g,[.33,.29,.25,.21],rmat(0xfbfaf6,.3))}},
 breton:{d:.006,hem:[.004,.006,'cm'],cuff:[.004,.006,'cm'],collar:[.006,.008]},
 floralcoat:{f:function(g,o,M){buttons(g,[.32,.27,.22],rmat(0xff7aa8,.3))}},
 greentartan:{f:function(g,o,M){buttons(g,[.31,.26,.21],M.brass,.028);buttons(g,[.31,.26,.21],M.brass,-.028)}},
 fleece:{d:.01,f:function(g,o,M){skinned(placket(g,.005,NECK-.07,NECK-.004),mat(0xc8ccd0,.3,{metalness:.5}));stick(g,box(rmat(0xc8ccd0,.25,.7),.008,.016,.004),0,NECK-.07,1,.003)}},
 cape:{shell:0,f:function(g,o,M){
   var geo=new T.CylinderGeometry(.125,.165,.22,28,6,true,Math.PI-2,4),pp=geo.attributes.position,v=new T.Vector3();
   for(var i=0;i<pp.count;i++){v.fromBufferAttribute(pp,i);var f=(.11-v.y)/.22,a=Math.atan2(v.x,v.z),r=1+Math.sin(a*9)*.05*f;pp.setXYZ(i,v.x*r,v.y,v.z*r)}geo.computeVertexNormals();
   var cp=new T.Mesh(geo,new T.MeshStandardMaterial({color:o.color,map:o.tex?o.tex():null,roughness:.7,side:T.DoubleSide}));
   cp.position.set(0,-.11,-.018);var grp=new T.Group();grp.add(cp);rigid(grp,1,V3(0,NECK-.005,-.005));CAPE=cp;
   var hemG=new T.TorusGeometry(.165,.006,6,28,4);var hm=new T.Mesh(hemG,rmat(0xf2c14e,.3,.7));hm.rotation.set(Math.PI/2,0,Math.PI/2-2+Math.PI);hm.position.y=-.11;cp.add(hm);
   var er=neckBand(g,.016,.016,.006);if(er)skinned(er,new T.MeshStandardMaterial({color:0xffffff,map:CTEX.ermine(),roughness:.95,skinning:true}));
   stick(g,blob(rmat(0xf2c14e,.25,.8),.014,.014,.008),0,NECK-.03,1,.012)}}};
// materials made for a jacket but not handed to any mesh are disposed right away
function buildJacket(id){var o=CLOTHES[id],f=Object.assign({},JK._,JK[id]||{}),d=f.d;if(!UP)UP=V3(0,1,0);
  var g=shell(d),cm=skinMat(o),M={cm:cm,brass:rmat(0xd4a83c,.3,.8),cmR:new T.MeshStandardMaterial({color:o.color,map:o.tex?o.tex():null,roughness:o.gloss!=null?o.gloss:.9}),tmR:rmat(o.trim||o.color,.6)},n0=parts.length;
  if(f.shell!==0)skinned(g,cm);
  function bmat(sp){var c=sp[2];return c==='cm'?cm:c==null?mat(o.trim||o.color,.6):mat(c,sp[3]==='fur'?1:.6)}
  var col=f.collar===undefined?[.008,.012]:f.collar,hem=f.hem===undefined?[.007,.01]:f.hem,cuf=f.cuff===undefined?[.007,.01]:f.cuff,bg;
  if(f.shell!==0){
    if(col){bg=neckBand(g,col[0],col[1],.002);if(bg)skinned(bg,bmat(col))}
    if(hem){bg=band(g,0,V3(0,HEM+.004,0),UP,hem[0],hem[1],.002);if(bg)skinned(bg,bmat(hem))}
    if(cuf)ARM.forEach(function(A,i){bg=band(g,i+1,A.j.clone().addScaledVector(A.v,A.cuff-.004),A.v,cuf[0],cuf[1],.002);if(bg)skinned(bg,bmat(cuf))})}
  if(f.f)f.f(g,o,M);
  var used=new Set();for(var i=n0;i<parts.length;i++)parts[i].traverse(function(q){if(q.material)used.add(q.material)});
  [cm,M.brass,M.cmR,M.tmR].forEach(function(m){if(!used.has(m))m.dispose()})}

// ---------- hats: the game's own hat, cloned and fitted onto the big head ----------
var HAT={_:{s:.66,y:.645,z:0,rx:0},flatcap:{s:.72,y:.63},
 bow:{s:.85,y:.6},earmuffs:{s:.8},antlers:{s:.85,y:.62},partyhat:{s:.85},flowercrown:{s:.78,y:.63},crown:{s:.78},sunhat:{s:.7},tricorn:{s:.62},beret:{s:.72}};
function ownClone(g){g.traverse(function(o){if(o.isMesh){o.geometry=o.geometry.clone();o.material=Array.isArray(o.material)?o.material.map(function(m){return m.clone()}):o.material.clone()}});return g}
function buildHat(id){var gm=mkGarment(id);if(!gm||!gm.h)return;var f=Object.assign({},HAT._,HAT[id]||{}),h=ownClone(gm.h),w=new T.Group();w.add(h);
  w.scale.setScalar(f.s);w.rotation.set(f.rx,0,f.rz||0);rigid(w,2,{x:0,y:f.y,z:f.z})}

// ---------- hide the body's own jumper under a jacket (no poke-through where the shoulders fold) ----------
var covU=null,covMat=null;
function coverSetup(){var m=M2.mesh.material;if(covMat===m)return;covMat=m;var g=M2.mesh.geometry;
  if(!g.attributes.mwCov){var a=new Float32Array(BA.nv);for(var i=0;i<BA.nv;i++)a[i]=BA.reg[i];g.setAttribute('mwCov',new T.BufferAttribute(a,1))}
  covU=covU||{value:0};var prev=m.onBeforeCompile,pk=m.customProgramCacheKey;
  m.onBeforeCompile=function(sh,r){if(prev)prev.call(this,sh,r);sh.uniforms.mwCover=covU;
    sh.vertexShader='attribute float mwCov;\nvarying float vMwCov;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvMwCov=mwCov;');
    sh.fragmentShader='uniform float mwCover;\nvarying float vMwCov;\n'+sh.fragmentShader.replace('void main() {','void main() {\nif(mwCover>.5&&vMwCov>.5)discard;')};
  m.customProgramCacheKey=function(){return (pk?pk.call(this):'')+'|mwwear'};m.needsUpdate=true}
function cover(on){if(covU)covU.value=on?1:0}
// ---------- refit / clear ----------
function disposeObj(root){root.traverse(function(o){if(o.geometry&&!o.geometry.userData.keep)o.geometry.dispose();if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(function(m){m.dispose()})})}
function clear(){parts.forEach(function(p){if(p.parent)p.parent.remove(p);disposeObj(p)});parts.length=0;cover(false);CAPE=null;cur.j=undefined;cur.h=undefined;cur.mesh=null}
function wdNow(){try{return MIR&&MIR.on?MIR.wd||null:(S&&S.wd)||null}catch(e){return null}}
function refit(){clear();if(!M2.active||!M2.mesh||M2.mesh.parent==null)return;if(!BA)analyze(M2.mesh);var wd=wdNow();cur.mesh=M2.mesh;cur.j=wd&&wd.jacket||null;cur.h=wd&&wd.hat||null;W.n++;
  try{if(cur.j&&CLOTHES[cur.j]&&CLOTHES[cur.j].t==='j'){buildJacket(cur.j);coverSetup();cover((JK[cur.j]||{}).shell!==0)}}catch(e){log('jacket '+cur.j,e)}
  try{if(cur.h&&CLOTHES[cur.h]&&CLOTHES[cur.h].t!=='j')buildHat(cur.h)}catch(e){log('hat '+cur.h,e)}}
function check(st){if(!M2.active){if(parts.length||cur.mesh)clear();return}if(CAPE&&st){var k=1-.18*(st.quad||0);CAPE.scale.set(k,1,k)}if(covU&&covU.value&&M2.mesh&&M2.mesh.material!==covMat){coverSetup();cover(true)}var wd=wdNow(),j=wd&&wd.jacket||null,h=wd&&wd.hat||null;if(j!==cur.j||h!==cur.h||cur.mesh!==M2.mesh)refit()}
var mine=new Set();
function hideClassic(){mine.clear();var L=[];try{L=[wearB,wearH].concat(wearS||[])}catch(e){}L.forEach(function(g){if(g)g.traverse(function(o){if((o.isMesh||o.isSprite||o.isLine||o.isPoints)&&o.layers.mask!==(1<<31)){o.layers.set(31);mine.add(o)}})})}
function unhideClassic(){mine.forEach(function(o){o.layers.set(0)});mine.clear()}
W.refit=refit;W.BA=function(){return BA};W.JK=JK;W.HAT=HAT;W.clear=clear;W.parts=parts;W.shell=shell;

(function wait(){var ok=false;try{ok=window.MWMAX2&&MWMAX2.ready&&MWMAX2.hooks&&typeof mkGarment==='function'&&typeof wearRefresh==='function'}catch(e){}
  if(!ok)return setTimeout(wait,250);T=THREE;M2=MWMAX2;try{LOWQ=!!LOW}catch(e){}
  M2.hooks.attach.push(function(){refit()});M2.hooks.detach.push(function(){clear();unhideClassic()});M2.hooks.drive.push(check);
  // the game's own (classic) garments stay untouched but are hidden at once (max2.js would only catch them on its next 0.8 s sweep)
  var wr=window.wearRefresh;window.wearRefresh=function(){var r=wr.apply(this,arguments);try{if(M2.active){hideClassic();refit()}}catch(e){log('refit',e)}return r};
  if(M2.active)refit()})();
})();
