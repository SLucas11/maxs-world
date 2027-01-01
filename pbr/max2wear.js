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
var LEGK=.2,WSM=6,LOWQ=false,NKB=null,CX=0,CZ=0,HEM=.152,NECK=.372,UR=3,VR=1;
var ARM=[{b:3,ax:[-.453,-.891,0],cuff:.166},{b:4,ax:[.753,.522,.4],cuff:.143}];   // cuffs just past the last red (jumper) texel of each sleeve
function log(s,e){if(W.err.length<30)W.err.push(s+': '+(e&&e.message||e));console.warn('[max2wear]',s,e)}

// ---------- fabric textures (canvas, made once, shared, kept for the session) ----------
function cnv(n,f){var c=document.createElement('canvas');c.width=c.height=n;var x=c.getContext('2d');f(x,n);var t=new T.CanvasTexture(c);t.wrapS=t.wrapT=T.RepeatWrapping;t.anisotropy=4;if(T.sRGBEncoding&&renderer.outputEncoding===T.sRGBEncoding)t.encoding=T.sRGBEncoding;return t}
function rnd(seed){var s=seed||1;return function(){s=(s*16807)%2147483647;return s/2147483647}}
function noise(x,n,a,seed,sz){var R=rnd(seed);for(var i=0;i<n*n/6;i++){x.fillStyle=R()<.5?'rgba(0,0,0,'+a+')':'rgba(255,255,255,'+a+')';x.fillRect(R()*n,R()*n,sz||1.5,sz||1.5)}}
var TXC={},TX={
 velvet:function(){return TXC.velvet||(TXC.velvet=cnv(256,function(x,n){x.fillStyle='#a8182c';x.fillRect(0,0,n,n);
   // soft vertical folds: light crests and shadowed troughs (tiles across u)
   for(var i=0;i<n;i++){var f=Math.sin(i/n*Math.PI*2*3)*.5+Math.sin(i/n*Math.PI*2*5+1)*.2;x.fillStyle=f>0?'rgba(255,170,170,'+(f*.16)+')':'rgba(40,0,10,'+(-f*.28)+')';x.fillRect(i,0,1,n)}
   noise(x,n,.05,7,1)}))},
 fur:function(){return TXC.fur||(TXC.fur=cnv(256,function(x,n){x.fillStyle='#f6f4ee';x.fillRect(0,0,n,n);var R=rnd(5);for(var i=0;i<2200;i++){var px=R()*n,py=R()*n;x.strokeStyle=R()<.5?'rgba(200,195,185,.5)':'rgba(255,255,255,.95)';x.lineWidth=1.4;x.beginPath();x.moveTo(px,py);x.quadraticCurveTo(px+R()*4-2,py+3,px+R()*4-2,py+5+R()*4);x.stroke()}}))},
 ermine:function(){return TXC.ermine||(TXC.ermine=cnv(256,function(x,n){x.fillStyle='#fbfaf4';x.fillRect(0,0,n,n);var R=rnd(3);
   for(var i=0;i<1400;i++){var px=R()*n,py=R()*n;x.strokeStyle=R()<.5?'rgba(210,205,195,.45)':'rgba(255,255,255,.9)';x.lineWidth=1.2;x.beginPath();x.moveTo(px,py);x.lineTo(px+R()*3-1.5,py+4+R()*3);x.stroke()}
   x.fillStyle='#1a1a1a';for(var j=0;j<3;j++)for(var k=0;k<4;k++){var cx=k*64+32+(j%2)*32,cy=j*85+30;x.beginPath();x.moveTo(cx,cy);x.quadraticCurveTo(cx-6,cy+14,cx-3,cy+20);x.lineTo(cx+3,cy+20);x.quadraticCurveTo(cx+6,cy+14,cx,cy);x.fill()}}))}};
// jacket / hat fabrics (256px): soft knit stitches, twill, quilting, weave. White-ish bases are tinted by the garment colour.
function knit(x,n,col,cw,ch){cw=cw||8;ch=ch||9;for(var j=0;j<n;j+=ch)for(var i=0;i<n;i+=cw){var c=typeof col==='function'?col(i,j):col;x.fillStyle=c;x.fillRect(i,j,cw,ch);
    x.lineCap='round';for(var sd=-1;sd<=1;sd+=2){var x0=i+cw/2,xa=i+cw/2+sd*cw*.42;x.strokeStyle='rgba(0,0,0,.22)';x.lineWidth=cw*.42;x.beginPath();x.moveTo(xa,j+1);x.lineTo(x0,j+ch-1);x.stroke();
      x.strokeStyle='rgba(255,255,255,.2)';x.lineWidth=cw*.16;x.beginPath();x.moveTo(xa-sd*.6,j+1.5);x.lineTo(x0-sd*.6,j+ch-2);x.stroke()}}}
function twill(x,n,a,step){for(var i=-n;i<n*2;i+=step||3){x.strokeStyle=(i/(step||3))%2?'rgba(255,255,255,'+a+')':'rgba(0,0,0,'+a*1.4+')';x.lineWidth=1;x.beginPath();x.moveTo(i,0);x.lineTo(i+n,n);x.stroke()}}
function weave(x,n,a){for(var j=0;j<n;j+=2)for(var i=0;i<n;i+=2){x.fillStyle=((i+j)/2)%2?'rgba(0,0,0,'+a+')':'rgba(255,255,255,'+a+')';x.fillRect(i,j,2,1)}}
function tartan(x,n,base,L){x.fillStyle=base;x.fillRect(0,0,n,n);L.forEach(function(l){x.fillStyle=l[0];for(var i=l[2];i<n;i+=n/3){x.fillRect(i,0,l[1],n);x.fillRect(0,i,n,l[1])}});twill(x,n,.05,2)}
var FAB={
 puffer:function(x,n){x.fillStyle='#e04a44';x.fillRect(0,0,n,n);var ch=n/4;for(var j=0;j<4;j++){var g=x.createLinearGradient(0,j*ch,0,j*ch+ch);g.addColorStop(0,'rgba(60,0,0,.35)');g.addColorStop(.18,'rgba(255,255,255,.0)');g.addColorStop(.5,'rgba(255,220,220,.28)');g.addColorStop(.82,'rgba(255,255,255,0)');g.addColorStop(1,'rgba(60,0,0,.35)');x.fillStyle=g;x.fillRect(0,j*ch,n,ch);
   x.strokeStyle='rgba(90,10,10,.5)';x.setLineDash([3,2]);x.lineWidth=1;x.beginPath();x.moveTo(0,j*ch+.5);x.lineTo(n,j*ch+.5);x.stroke();x.setLineDash([])}noise(x,n,.03,5)},
 jumper:function(x,n){knit(x,n,'#efe6d2');x.strokeStyle='rgba(120,100,70,.28)';x.lineWidth=5;for(var i=20;i<n;i+=64){for(var sd=-1;sd<=1;sd+=2){x.beginPath();for(var y=0;y<=n;y+=4)x.lineTo(i+sd*Math.sin(y*.19)*5,y);x.stroke()}}},
 cardigan:function(x,n){knit(x,n,'#f4b2c8')},
 xjumper:function(x,n){knit(x,n,function(i,j){return j<16||j>=n-24?'#fff6ea':(j>=24&&j<40)||(j>=n-48&&j<n-32)?'#fff6ea':'#c8202a'});
   x.fillStyle='rgba(31,106,58,.95)';for(var i=0;i<4;i++){var cx=i*64+32,cy=n/2+4;x.beginPath();x.moveTo(cx,cy-30);x.lineTo(cx+20,cy+14);x.lineTo(cx-20,cy+14);x.fill();x.fillStyle='rgba(110,60,30,.95)';x.fillRect(cx-4,cy+14,8,8);x.fillStyle='rgba(31,106,58,.95)'}
   x.fillStyle='#ffd23a';for(i=0;i<4;i++){x.beginPath();x.arc(i*64+32,n/2-28,4,0,7);x.fill()}x.fillStyle='rgba(200,32,42,.9)';for(i=0;i<n;i+=16){x.fillRect(i+5,28,6,6);x.fillRect(i+5,n-44,6,6)}},
 rainbowknit:function(x,n){var C=['#ff6a6a','#ffa24a','#ffd84a','#6ad27a','#5aa0ff','#b07ae6'];knit(x,n,function(i,j){return C[Math.floor(j/(n/6))%6]})},
 breton:function(x,n){x.fillStyle='#fbfaf6';x.fillRect(0,0,n,n);x.fillStyle='#1f2f5a';for(var y=8;y<n;y+=32)x.fillRect(0,y,n,13);weave(x,n,.04)},
 tartan:function(x,n){tartan(x,n,'#b0242a',[['rgba(20,40,30,.55)',22,8],['rgba(0,0,0,.4)',6,48],['rgba(255,210,90,.7)',2,62],['rgba(255,255,255,.25)',2,30]])},
 greentartan:function(x,n){tartan(x,n,'#1f5a3a',[['rgba(20,30,60,.55)',22,8],['rgba(200,30,40,.8)',4,48],['rgba(255,215,90,.6)',2,62]])},
 denim:function(x,n){x.fillStyle='#4668a0';x.fillRect(0,0,n,n);twill(x,n,.07,2);noise(x,n,.04,9);x.strokeStyle='#e0a848';x.setLineDash([5,3]);x.lineWidth=1.6;[n*.12,n*.88].forEach(function(y){x.beginPath();x.moveTo(0,y);x.lineTo(n,y);x.stroke()});x.setLineDash([])},
 hawaiian:function(x,n){x.fillStyle='#2a9ad8';x.fillRect(0,0,n,n);var R=rnd(11);for(var i=0;i<14;i++){var cx=R()*n,cy=R()*n;for(var dx=-n;dx<=n;dx+=n)for(var dy=-n;dy<=n;dy+=n){var px=cx+dx,py=cy+dy;if(px<-30||px>n+30||py<-30||py>n+30)continue;
     x.fillStyle='#2f9a4a';for(var k=0;k<3;k++){x.beginPath();x.ellipse(px+Math.cos(k*2.1+i)*15,py+Math.sin(k*2.1+i)*15,13,5,k*2.1+i,0,7);x.fill()}
     x.fillStyle=i%3===0?'#ff5a8a':i%3===1?'#ffd23a':'#ffffff';for(k=0;k<5;k++){x.beginPath();x.ellipse(px+Math.cos(k*1.256)*7,py+Math.sin(k*1.256)*7,7.5,4.5,k*1.256,0,7);x.fill()}x.fillStyle='#fff3a0';x.beginPath();x.arc(px,py,2.6,0,7);x.fill()}}weave(x,n,.025)},
 floralcoat:function(x,n){x.fillStyle='#fff4ea';x.fillRect(0,0,n,n);var R=rnd(55);for(var i=0;i<34;i++){var cx=R()*n,cy=R()*n,c=['#ff7aa8','#ffc83a','#9a7ad8','#ff9a5a'][i%4];x.fillStyle='#7ab85a';x.beginPath();x.ellipse(cx+8,cy+6,5,2.4,.6,0,7);x.fill();x.fillStyle=c;
   for(var k=0;k<5;k++){var a=k/5*6.28;x.beginPath();x.arc(cx+Math.cos(a)*4.5,cy+Math.sin(a)*4.5,4,0,7);x.fill()}x.fillStyle='#fff6c0';x.beginPath();x.arc(cx,cy,2.2,0,7);x.fill()}weave(x,n,.03)},
 fleece:function(x,n){x.fillStyle='#2aa2a2';x.fillRect(0,0,n,n);var R=rnd(4);for(var i=0;i<5000;i++){x.fillStyle=R()<.5?'rgba(255,255,255,.07)':'rgba(0,40,40,.08)';x.beginPath();x.arc(R()*n,R()*n,1+R()*1.8,0,7);x.fill()}},
 cape:function(x,n){FAB._velvet(x,n)},
 _velvet:function(x,n){x.fillStyle='#a8182c';x.fillRect(0,0,n,n);noise(x,n,.05,7,1)},
 // solids: near-white, tinted by o.color
 raincoat:function(x,n){x.fillStyle='#f4f4f4';x.fillRect(0,0,n,n);noise(x,n,.02,2)},
 wax:function(x,n){x.fillStyle='#eeeeee';x.fillRect(0,0,n,n);weave(x,n,.05);var R=rnd(8);for(var i=0;i<40;i++){x.strokeStyle='rgba(255,255,255,.12)';x.lineWidth=2;x.beginPath();var px=R()*n,py=R()*n;x.moveTo(px,py);x.lineTo(px+R()*30-15,py+R()*8);x.stroke()}},
 tux:function(x,n){x.fillStyle='#f0f0f0';x.fillRect(0,0,n,n);twill(x,n,.03,2)},
 santacoat:function(x,n){x.fillStyle='#f2f2f2';x.fillRect(0,0,n,n);noise(x,n,.04,3,1.2)},
 leather:function(x,n){x.fillStyle='#e8e8e8';x.fillRect(0,0,n,n);var R=rnd(6);for(var i=0;i<900;i++){x.strokeStyle=R()<.5?'rgba(0,0,0,.12)':'rgba(255,255,255,.14)';x.lineWidth=1;x.beginPath();var px=R()*n,py=R()*n;x.moveTo(px,py);x.lineTo(px+R()*6-3,py+R()*6-3);x.stroke()}},
 parka:function(x,n){x.fillStyle='#eeeeee';x.fillRect(0,0,n,n);weave(x,n,.06)},
 varsity:function(x,n){x.fillStyle='#f0f0f0';x.fillRect(0,0,n,n);noise(x,n,.05,12,1.2)},
 // hats
 beanie:function(x,n){knit(x,n,function(i,j){return Math.floor(j/(n/4))%2?'#ffffff':'#d8343a'},10,11)},
 pompomhat:function(x,n){knit(x,n,function(i,j){return Math.floor(j/(n/4))%2?'#1f6a3a':'#fbfaf6'},10,11);x.fillStyle='rgba(216,40,58,.9)';for(var i=0;i<n;i+=20){x.fillRect(i+6,n*.5+20,8,8);x.fillRect(i+6,n*.5-28,8,8)}},
 flatcap:function(x,n){x.fillStyle='#a08462';x.fillRect(0,0,n,n);for(var j=0;j<n;j+=4)for(var i=0;i<n;i+=4){x.fillStyle=((i+j)/4)%2?'rgba(255,240,220,.12)':'rgba(0,0,0,.16)';x.fillRect(i,j,2,4)}var R=rnd(2);for(i=0;i<900;i++){x.fillStyle=['#c8a878','#4a3a28','#9a4a2a'][i%3];x.fillRect(R()*n,R()*n,1.5,1.5)}},
 sunhat:function(x,n){x.fillStyle='#ecd394';x.fillRect(0,0,n,n);for(var j=0;j<n;j+=8)for(var i=0;i<n;i+=8){var o=((i+j)/8)%2;x.fillStyle=o?'rgba(150,105,40,.28)':'rgba(255,255,255,.22)';x.fillRect(i,j+(o?0:4),8,4);x.fillStyle='rgba(120,80,30,.18)';x.fillRect(i,j,1,8)}},
 beret:function(x,n){x.fillStyle='#b8283a';x.fillRect(0,0,n,n);noise(x,n,.06,4,1.6)},
 buckethat:function(x,n){FAB.floralcoat(x,n)},
 partyhat:function(x,n){var C=['#ff5a9a','#ffd23a','#3a9aff','#5ad86a'];for(var i=0;i<8;i++){x.fillStyle=C[i%4];x.beginPath();x.moveTo(i*n/8-n,n);x.lineTo(i*n/8,0);x.lineTo(i*n/8+n/8,0);x.lineTo(i*n/8+n/8-n,n);x.fill();x.beginPath();x.moveTo(i*n/8,n);x.lineTo(i*n/8+n,0);x.lineTo(i*n/8+n/8+n,0);x.lineTo(i*n/8+n/8,n);x.fill()}
   var R=rnd(9);x.fillStyle='#fff';for(i=0;i<30;i++){x.beginPath();x.arc(R()*n,R()*n,3,0,7);x.fill()}}};
function fabId(o){if(o&&o.__id)return o.__id;for(var k in CLOTHES)if(CLOTHES[k]===o)return k;return null}
function fabTex(o){var id=fabId(o);if(id&&FAB[id]){var k='f_'+id;return TXC[k]||(TXC[k]=cnv(256,FAB[id]))}return o&&o.tex?o.tex():null}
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
    else{part[i]=0;reg[i]=(W8[i*9+2]<.6&&wLg<.8&&wTl<.8&&y>=HEM&&y<=neckY(x,z))?1:0}}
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
  // cleaned, smoothed skin weights for everything built on the jumper (shell, bands, ribbons): no tail, little leg, sleeves only chest/arm.
  // Shell and trims share them, so hems and cuffs never drift off the cloth when he bends.
  var CWf=new Float32Array(nw*9),cnt=new Float32Array(nw);
  for(i=0;i<nv;i++){var w0=wid[i],pp=part[i];for(k=0;k<9;k++){var q=W8[i*9+k],kp=q;if(k>=7)q=0;else if(k===5||k===6)q*=pp?0:LEGK;else if(pp&&k===2)q=0;CWf[w0*9+k]+=q;CWf[w0*9+(k===2?1:pp&&k>=5?1:0)]+=kp-q}cnt[w0]++}   // removed weight goes to the parent (hips / chest)
  var inS=inW.slice();for(it=0;it<2;it++){var d2=inS.slice();for(i=0;i<nw;i++)if(inS[i])for(k=0;k<adj[i].length;k++)d2[adj[i][k]]=1;inS=d2}   // smooth a little past the cloth edge too
  for(it=0;it<WSM;it++){var nwf=CWf.slice();for(i=0;i<nw;i++){if(!inS[i])continue;var ad=adj[i];if(!ad.length)continue;for(k=0;k<9;k++){var sm=0;for(var a2=0;a2<ad.length;a2++)sm+=CWf[ad[a2]*9+k]/Math.max(1,cnt[ad[a2]]);nwf[i*9+k]=CWf[i*9+k]*.5+sm/ad.length*.5*cnt[i]}}CWf=nwf}
  var CSI=new Uint16Array(nv*4),CSW=new Float32Array(nv*4);
  for(i=0;i<nv;i++){var w1=wid[i],ord=[0,1,2,3,4,5,6,7,8].sort(function(a,b){return CWf[w1*9+b]-CWf[w1*9+a]}),tot=0;for(k=0;k<4;k++)tot+=CWf[w1*9+ord[k]];
    for(k=0;k<4;k++){CSI[i*4+k]=ord[k];CSW[i*4+k]=tot>0?CWf[w1*9+ord[k]]/tot:(k?0:1)}}
  // arm bases for sleeve uvs
  ARM.forEach(function(A){var ax=new T.Vector3().fromArray(A.ax).normalize(),e1=new T.Vector3(0,0,1).cross(ax).normalize(),e2=ax.clone().cross(e1);A.v=ax;A.e1=e1;A.e2=e2;A.j=J[A.b]});
  BA={pa:pa,si:CSI,sw:CSW,osi:si,osw:sw,W8:W8,ix:ix,nv:nv,wid:wid,wp:wp,wn:wn,sp:sp,reg:reg,part:part,cx:cx,cz:cz,wt:wt}}

function neckY(x,z){var NB=NKB.length,f=(Math.atan2(x-CX,z-CZ)/(2*Math.PI)+.5)*NB-.5,i0=Math.floor(f),t=f-i0;return NKB[(i0+NB)%NB]*(1-t)+NKB[(i0+1+NB)%NB]*t}
function uvOf(pt,x,y,z,out){if(pt===0){out[0]=(Math.atan2(x-CX,z-CZ)/(2*Math.PI)+.5)*UR;out[1]=(y-HEM)/(NECK-HEM)*VR}
  else{var A=ARM[pt-1],qx=x-A.j.x,qy=y-A.j.y,qz=z-A.j.z,t=qx*A.v.x+qy*A.v.y+qz*A.v.z,a=qx*A.e1.x+qy*A.e1.y+qz*A.e1.z,b=qx*A.e2.x+qy*A.e2.y+qz*A.e2.z;
    out[0]=Math.atan2(b,a)/(2*Math.PI)+.5;out[1]=1-t/A.cuff*.8}}

// ---------- skinned shell over the jumper, offset d (cached per d, never disposed) ----------
// smooth outer radius of the torso (no tail, legs, arms or head) by angle (0 = back) and height, for cloth that must not follow the tail bulge
var PRF=null;function profR(th,y){if(!PRF){var NA=36,NY=34,tv=torsoVerts(),G=new Float32Array(NA*NY),i,j,k;
    for(k=0;k<tv.length;k+=4){var a=Math.floor(((tv[k]/(2*Math.PI))+.5)*NA)%NA,yy=Math.round((tv[k+1]-.08)/.01);if(yy<0||yy>=NY)continue;if(tv[k+2]>G[yy*NA+a])G[yy*NA+a]=tv[k+2]}
    for(j=0;j<NY;j++)for(i=0;i<NA;i++)if(!G[j*NA+i]){var l=1;while(l<NA&&!G[j*NA+(i+l)%NA]&&!G[j*NA+(i-l+NA)%NA])l++;G[j*NA+i]=Math.max(G[j*NA+(i+l)%NA],G[j*NA+(i-l+NA)%NA])||.1}
    for(k=0;k<2;k++){var H=G.slice();for(j=0;j<NY;j++)for(i=0;i<NA;i++){var sm=0,n=0;for(var dj=-1;dj<=1;dj++)for(var di=-1;di<=1;di++){var jj=j+dj;if(jj<0||jj>=NY)continue;sm+=G[jj*NA+(i+di+NA)%NA];n++}H[j*NA+i]=Math.max(G[j*NA+i],sm/n)}G=H}
    PRF={G:G,NA:NA,NY:NY}}
  var f=((th/(2*Math.PI))+.5)*PRF.NA-.5,i0=Math.floor(f),t=f-i0,fy=Math.max(0,Math.min(PRF.NY-1.001,(y-.08)/.01)),j0=Math.floor(fy),u=fy-j0,NA=PRF.NA,G=PRF.G;
  function g(i,j){return G[j*NA+((i%NA)+NA)%NA]}
  return (g(i0,j0)*(1-t)+g(i0+1,j0)*t)*(1-u)+(g(i0,j0+1)*(1-t)+g(i0+1,j0+1)*t)*u}
function shell(d){var key='s'+d;if(SH[key])return SH[key];var B=BA,P=[],N=[],U=[],SI=[],SW=[],PT=[],uv=[0,0],i,k;
  for(i=0;i<B.ix.length;i+=3){var a=B.ix[i],b=B.ix[i+1],c=B.ix[i+2],n=B.reg[a]+B.reg[b]+B.reg[c];if(n<1)continue;
    var pt=B.part[a]===B.part[b]||B.part[a]===B.part[c]?B.part[a]:B.part[b];var u0=P.length/3;
    [a,b,c].forEach(function(v){var w=B.wid[v],x=B.sp[w*3],y=B.sp[w*3+1],z=B.sp[w*3+2];
      if(!B.reg[v]){var vp=B.part[v];if(vp===0){y=Math.max(HEM-.003,Math.min(neckY(x,z)+.003,y))}else{var A=ARM[vp-1],t=(x-A.j.x)*A.v.x+(y-A.j.y)*A.v.y+(z-A.j.z)*A.v.z;if(t>A.cuff+.003){t-=A.cuff+.003;x-=A.v.x*t;y-=A.v.y*t;z-=A.v.z*t}}}
      uvOf(pt,x,y,z,uv);U.push(uv[0],uv[1]);var e=(B.wp[w*3]-B.sp[w*3])*B.wn[w*3]+(B.wp[w*3+1]-B.sp[w*3+1])*B.wn[w*3+1]+(B.wp[w*3+2]-B.sp[w*3+2])*B.wn[w*3+2];if(e>d*.3&&B.reg[v]){var f=Math.min(1,(e-d*.3)/(d*.7));x+=(B.wp[w*3]-B.sp[w*3])*f;y+=(B.wp[w*3+1]-B.sp[w*3+1])*f;z+=(B.wp[w*3+2]-B.sp[w*3+2])*f;e=e*(1-f)}var dd=Math.max(d,e+d*.7);x+=B.wn[w*3]*dd;y+=B.wn[w*3+1]*dd;z+=B.wn[w*3+2]*dd;
      if(!B.reg[v]){if(pt===0)y=Math.max(HEM-.003,y);else{var A2=ARM[pt-1],t2=(x-A2.j.x)*A2.v.x+(y-A2.j.y)*A2.v.y+(z-A2.j.z)*A2.v.z;if(t2>A2.cuff+.003){t2-=A2.cuff+.003;x-=A2.v.x*t2;y-=A2.v.y*t2;z-=A2.v.z*t2}}}
      var nx=B.wn[w*3],ny=B.wn[w*3+1],nz=B.wn[w*3+2];
      // over the tail root: ignore the tail's bulge, lay the cloth on the smooth torso profile (the tail comes out through it)
      if(pt===0){var ft=Math.min(1,(B.wt(v,7)+B.wt(v,8))/.2);if(ft>0){var th=Math.atan2(x-CX,-(z-CZ)),r0=profR(th,y)+d,sx=Math.sin(th),sz=-Math.cos(th);
        x+=(CX+sx*r0-x)*ft;z+=(CZ+sz*r0-z)*ft;nx+=(sx-nx)*ft;ny*=1-ft;nz+=(sz-nz)*ft;var nl=Math.hypot(nx,ny,nz)||1;nx/=nl;ny/=nl;nz/=nl}}
      P.push(x,y,z);N.push(nx,ny,nz);
      for(k=0;k<4;k++){SI.push(B.si[v*4+k]);SW.push(B.sw[v*4+k])}});PT.push(pt);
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
      for(var m=0;m<4;m++){SI.push(BA.si[nb*4+m]);SW.push(BA.sw[nb*4+m])}}}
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
      for(var m=0;m<4;m++){SI.push(BA.si[nb*4+m]);SW.push(BA.sw[nb*4+m])}}}
  for(i=0;i<NB;i++)for(k=0;k<MS;k++){var v0=i*(MS+1)+k,v1=v0+MS+1;IX.push(v0,v1,v0+1,v1,v1+1,v0+1)}
  var bg=new T.BufferGeometry();bg.setAttribute('position',new T.Float32BufferAttribute(P,3));bg.setAttribute('normal',new T.Float32BufferAttribute(N,3));bg.setAttribute('uv',new T.Float32BufferAttribute(U,2));
  bg.setAttribute('skinIndex',new T.Uint16BufferAttribute(SI,4));bg.setAttribute('skinWeight',new T.Float32BufferAttribute(SW,4));bg.setIndex(IX);bg.computeBoundingSphere();bg.userData.keep=1;return SH[key]=bg}
// open or closed ring round the neckline with a varying, tiltable oval cross-section: folded shirt collars, lying-down hoods.
// phi: 0 = back, degrees. prof(phiDeg) -> [rr (radial half), hh (vertical half), dy, out, tilt]; tilt>0 leans the top outward.
function collarRing(g,a0,a1,prof,key){key='c'+g.id+key;if(SH[key])return SH[key];var NB=LOWQ?18:30,MS=LOWQ?6:8,P=[],N=[],U=[],SI=[],SW=[],IX=[],q=new T.Vector3(),n=new T.Vector3(),i,k;
  for(i=0;i<=NB;i++){var ph=(a0+(a1-a0)*i/NB),pr=ph*Math.PI/180,sx=Math.sin(pr),sz=-Math.cos(pr),f=prof(ph),rr=f[0],hh=f[1],dy=f[2],out=f[3],tl=f[4]||0,ct=Math.cos(tl),st=Math.sin(tl);
    var y=neckY(CX+sx*.05,CZ+sz*.05)-.004+dy,h=hit(g,CX+sx*.5,y,CZ+sz*.5,-sx,0,-sz,0),rad=(h?Math.hypot(h.p.x-CX,h.p.z-CZ):.08)+out;
    var nb=nearest(CX+sx*(rad-out),y,CZ+sz*(rad-out),0);
    for(k=0;k<=MS;k++){var a=k/MS*2*Math.PI,cr=Math.cos(a),sr=Math.sin(a),lr=rr*cr,lu=hh*sr;
      q.set(CX+sx*(rad+lr*ct-lu*st),y+lu*ct+lr*st,CZ+sz*(rad+lr*ct-lu*st));P.push(q.x,q.y,q.z);
      var nr=cr/rr,nu=sr/hh;n.set(sx*(nr*ct-nu*st),nu*ct+nr*st,sz*(nr*ct-nu*st)).normalize();N.push(n.x,n.y,n.z);U.push(i/NB*4,k/MS);
      for(var m=0;m<4;m++){SI.push(BA.si[nb*4+m]);SW.push(BA.sw[nb*4+m])}}}
  for(i=0;i<NB;i++)for(k=0;k<MS;k++){var v0=i*(MS+1)+k,v1=v0+MS+1;IX.push(v0,v0+1,v1,v1,v0+1,v1+1)}
  var bg=new T.BufferGeometry();bg.setAttribute('position',new T.Float32BufferAttribute(P,3));bg.setAttribute('normal',new T.Float32BufferAttribute(N,3));bg.setAttribute('uv',new T.Float32BufferAttribute(U,2));
  bg.setAttribute('skinIndex',new T.Uint16BufferAttribute(SI,4));bg.setAttribute('skinWeight',new T.Float32BufferAttribute(SW,4));bg.setIndex(IX);bg.computeBoundingSphere();bg.userData.keep=1;return SH[key]=bg}
function sm01(t){t=Math.max(0,Math.min(1,t));return t*t*(3-2*t)}
// folded-down shirt / coat collar: thin flap leaning out over the shoulders, open at the front with two little points
function folded(g,m,o){o=o||{};var gap=o.gap||20,w=o.w||1;skinned(collarRing(g,-180+gap,180-gap,function(ph){var fr=sm01((Math.abs(ph)-120)/(180-gap-120));return[.0032,(.017+.008*fr)*w,-.003-.01*fr*w,.0035+.006*w,.95-.35*fr]},'fold'+gap+'_'+w),m)}
// hood lying down on the upper back: a plump soft roll, fattest in the middle of the back, tapering round the sides
function hoodRoll(g,m,edge){skinned(collarRing(g,-105,105,function(ph){var s=Math.cos(ph/105*Math.PI/2);s=Math.pow(s,.7);return[.006+.019*s,.01+.028*s,-.006-.016*s,.004+.016*s,.35*s]},'hood'),m);
  if(edge)skinned(collarRing(g,-108,108,function(ph){var s=Math.pow(Math.cos(ph/108*Math.PI/2),.7);return[.005+.003*s,.005+.004*s,.003+.009*s,.004+.026*s,0]},'hoodE'),edge)}
function nearest(x,y,z,pt){var B=BA,bi=0,bd=1e9;for(var v=0;v<B.nv;v++){if(B.part[v]!==pt||!B.reg[v])continue;   /* cloth vertices only: their weights are the smoothed ones */var dx=B.pa[v*3]-x,dy=B.pa[v*3+1]-y,dz=B.pa[v*3+2]-z,dd=dx*dx+dy*dy+dz*dz;if(dd<bd){bd=dd;bi=v}}return bi}
// shell-surface point: cast a ray (bind space) at the shell; returns {p,n} or null
var _ray=null,_a=null,_b=null,_c=null,_h=null;
function hit(g,ox,oy,oz,dx,dy,dz,pt){if(!_ray){_ray=new T.Ray();_a=new T.Vector3();_b=new T.Vector3();_c=new T.Vector3();_h=new T.Vector3()}
  _ray.origin.set(ox,oy,oz);_ray.direction.set(dx,dy,dz).normalize();var pa=g.attributes.position.array,PT=g.userData.part,best=null,bd=1e9;
  for(var i=0;i<PT.length;i++){if(pt!=null&&PT[i]!==pt)continue;_a.fromArray(pa,i*9);_b.fromArray(pa,i*9+3);_c.fromArray(pa,i*9+6);if(_ray.intersectTriangle(_a,_b,_c,false,_h)){var d=_h.distanceTo(_ray.origin);if(d<bd){bd=d;best={p:_h.clone(),n:_b.clone().sub(_a).cross(_c.clone().sub(_a)).normalize()}}}}
  if(best&&best.n.dot(_ray.direction)>0)best.n.negate();return best}
function skinned(geo,mat){var m=new T.SkinnedMesh(geo,mat);m.bind(M2.mesh.skeleton,M2.mesh.bindMatrix);m.frustumCulled=false;m.castShadow=true;m.receiveShadow=true;M2.mesh.add(m);parts.push(m);return m}
function rigid(obj,bone,p){obj.position.set(p.x,p.y,p.z).sub(M2.J[bone]);M2.B[['hips','chest','head','armL','armR'][bone]].add(obj);obj.traverse(function(o){if(o.isMesh)o.castShadow=true});parts.push(obj);return obj}
function lined(m,k){m.onBeforeCompile=function(sh){sh.fragmentShader=sh.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\nif(!gl_FrontFacing)diffuseColor.rgb*='+(k||.5).toFixed(2)+';')};m.customProgramCacheKey=function(){return 'mwlined'+(k||.5)};return m}
function skinMat(o,extra){var m=new T.MeshStandardMaterial(Object.assign({color:o.color,map:fabTex(o),roughness:o.gloss!=null?o.gloss:.9,metalness:0,side:T.DoubleSide,skinning:true},extra||{}));return lined(m)}

// ---------- jackets ----------
function mat(c,ro,ex){return new T.MeshStandardMaterial(Object.assign({color:c,roughness:ro!=null?ro:.6,metalness:0,skinning:true},ex||{}))}
function rmat(c,ro,met){return new T.MeshStandardMaterial({color:c,roughness:ro!=null?ro:.4,metalness:met||0})}
var V3=function(x,y,z){return new T.Vector3(x,y,z)},UP=null;
// skinned ribbon laid on the shell front along a path(s)->[x,y]; w: width; lift: off the surface
function ribbon(g,path,w,lift,n,dir,key){key='r'+g.id+key;if(SH[key])return SH[key];dir=dir||1;var P=[],N=[],U=[],SI=[],SW=[],IX=[],i,side=new T.Vector3(),tg=new T.Vector3(),rows=0;
  for(i=0;i<=n;i++){var xy=path(i/n),h=hit(g,xy[0],xy[1],dir*.6,0,0,-dir,0);if(!h)continue;
    var nx=i<n?path((i+1)/n):xy,pv=i>0?path((i-1)/n):xy;tg.set(nx[0]-pv[0],nx[1]-pv[1],0).normalize();side.crossVectors(tg,h.n).normalize();
    var nb=nearest(h.p.x,h.p.y,h.p.z,0);for(var k=-1;k<=1;k+=2){var q=h.p.clone().addScaledVector(h.n,lift).addScaledVector(side,k*w/2);P.push(q.x,q.y,q.z);N.push(h.n.x,h.n.y,h.n.z);U.push(k<0?0:1,i/n*2);
      for(var m=0;m<4;m++){SI.push(BA.si[nb*4+m]);SW.push(BA.sw[nb*4+m])}}rows++}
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
 puffer:{d:.017,hem:[.009,.012],cuff:[.009,.011],collar:[.012,.017,'cm'],f:function(g,o,M){skinned(placket(g,.007,HEM,NECK-.004),mat(0xc8ccd0,.3,{metalness:.6}));stick(g,box(rmat(0xc8ccd0,.25,.7),.007,.016,.004),0,NECK-.03,1,.004)}},
 raincoat:{d:.01,collar:0,f:function(g,o,M){hoodRoll(g,M.cm);var tg=rmat(0x6a4428,.7);[.33,.29,.25].forEach(function(y){var t=new T.Group();t.add(blob(tg,.016,.0055,.0055));stick(g,t,0,y,1,.004)});
   var st=band(g,0,V3(0,.205,0),UP,.0025,.006,.0005);if(st)skinned(st,mat(0xd8dce0,.2))}},
 tartan:{collar:0,f:function(g,o,M){folded(g,mat(0x1a1a1e,.5));buttons(g,[.31,.26,.21],M.brass,.028);buttons(g,[.31,.26,.21],M.brass,-.028)}},
 denim:{collar:0,f:function(g,o,M){folded(g,M.cm);buttons(g,[.32,.28,.24,.2],M.brass);pockets(g,M.cmR,.3);skinned(placket(g,.006,HEM,NECK-.02,.012),mat(0xd8a050,.7))}},
 jumper:{collar:[.017,.017,'cm'],hem:[.01,.012,'cm'],cuff:[.009,.011,'cm']},
 wax:{collar:0,f:function(g,o,M){folded(g,mat(0x6a4428,.85));buttons(g,[.32,.27,.22,.18],M.brass);pockets(g,M.tmR,.21,.04)}},
 tux:{collar:[.007,.012,0xffffff],hem:[.004,.006,'cm'],cuff:[.005,.007,0xffffff],f:function(g,o,M){
   skinned(ribbon(g,function(s){return[0,.2+s*.16]},.055,.0012,8,1,'shirt'),mat(0xffffff,.5));
   [-1,1].forEach(function(sd){skinned(ribbon(g,function(s){return[sd*(.018+s*.035),.235+s*.13]},.022,.0022,8,1,'lap'+sd),mat(0x2a2a32,.25))});
   var bt=new T.Group(),bm=rmat(0x111114,.3);[-1,1].forEach(function(sd){var l=blob(bm,.018,.011,.006);l.position.x=sd*.016;l.rotation.z=sd*.35;bt.add(l)});bt.add(blob(bm,.007,.007,.007));stick(g,bt,0,NECK-.016,1,.007);
   buttons(g,[.27,.23],rmat(0x111111,.2),0,.006)}},
 cardigan:{collar:[.009,.012,'cm'],f:function(g,o,M){skinned(placket(g,.016,HEM,NECK-.005),mat(o.trim,.8));buttons(g,[.33,.29,.25,.21],rmat(0xffffff,.3))}},
 hawaiian:{d:.006,hem:[.004,.006,'cm'],cuff:[.004,.006,'cm'],collar:0,f:function(g,o,M){folded(g,M.cm,{gap:24,w:1.1});buttons(g,[.31,.26,.21],rmat(0xf8f4e8,.3))}},
 xjumper:{collar:[.011,.013],hem:[.009,.012],cuff:[.008,.011]},
 santacoat:{d:.011,collar:[.013,.014,0xffffff,'fur'],hem:[.016,.016,0xffffff,'fur'],cuff:[.014,.014,0xffffff,'fur'],f:function(g,o,M){
   skinned(placket(g,.024,HEM,NECK-.01),new T.MeshStandardMaterial({color:0xffffff,map:TX.fur(),roughness:1,skinning:true}));var belt=band(g,0,V3(0,.2,0),UP,.004,.011,.001);if(belt)skinned(belt,mat(0x1a1a1a,.4));
   var bk=new T.Group();bk.add(box(rmat(0xf2c14e,.25,.8),.034,.028,.006));bk.add(box(rmat(0x1a1a1a,.4),.022,.016,.008));stick(g,bk,0,.2,1,.006)}},
 rainbowknit:{hem:[.009,.012],cuff:[.008,.011],collar:[.011,.013]},
 leather:{d:.01,collar:0,f:function(g,o,M){folded(g,mat(0x1c1c20,.35),{gap:34,w:1.2});skinned(ribbon(g,function(s){return[-.045+s*.07,HEM+.004+s*(NECK-HEM-.02)]},.006,.0015,10,1,'zip'),mat(0xc8ccd0,.25,{metalness:.7}));
   stick(g,box(rmat(0xc8ccd0,.25,.7),.008,.018,.004),.012,.32,1,.003);[-1,1].forEach(function(sd){var z=box(rmat(0xc8ccd0,.25,.7),.03,.004,.003);if(stick(g,z,sd*.065,.235,1,.002))z.rotateZ(sd*.25)})}},
 parka:{d:.014,hem:[.009,.012],collar:[.011,.013,0xf2ece0,'fur'],f:function(g,o,M){hoodRoll(g,M.cm,new T.MeshStandardMaterial({color:0xf2ece0,map:TX.fur(),roughness:1,skinning:true}));pockets(g,M.cmR,.21,.04);var tg=rmat(0x3a2a1a,.6);[.33,.28,.23].forEach(function(y){var t=new T.Group();t.add(blob(tg,.013,.005,.005));stick(g,t,0,y,1,.004)})}},
 varsity:{collar:[.009,.012],hem:[.01,.014],cuff:[.009,.013],f:function(g,o,M){var cr=mat(0xfbfaf6,.6);ARM.forEach(function(A,i){[.085,.105].forEach(function(t){var b=band(g,i+1,A.j.clone().addScaledVector(A.v,t),A.v,.002,.004,.001);if(b)skinned(b,cr)})});buttons(g,[.33,.29,.25,.21],rmat(0xfbfaf6,.3))}},
 breton:{d:.006,hem:[.004,.006,'cm'],cuff:[.004,.006,'cm'],collar:[.006,.008]},
 floralcoat:{collar:0,f:function(g,o,M){folded(g,mat(0xff7aa8,.7));buttons(g,[.32,.27,.22],rmat(0xff7aa8,.3))}},
 greentartan:{collar:0,f:function(g,o,M){folded(g,mat(0xc8202a,.55));buttons(g,[.31,.26,.21],M.brass,.028);buttons(g,[.31,.26,.21],M.brass,-.028)}},
 fleece:{d:.01,f:function(g,o,M){skinned(placket(g,.005,NECK-.07,NECK-.004),mat(0xc8ccd0,.3,{metalness:.5}));stick(g,box(rmat(0xc8ccd0,.25,.7),.008,.016,.004),0,NECK-.07,1,.003)}},
 cape:{shell:0,f:function(g,o,M){buildCape(g,o)}}};
// ---------- royal cape: a soft skinned drape over the back and shoulders ----------
// Grid over (angle around the torso, height): angle 0 = middle of the back, + toward +x (the tail side). Radius = the body's own outer
// surface at that spot (hips/chest/torso vertices only), smoothed, never tucking in below a bulge (so it hangs), plus a small standoff and
// a gentle flare toward the hem. Skinned to chest/hips only, so it lies on his back on all fours and curls with him. A notch in the hem
// lets the tail out. Per-frame: a little flutter pushed OUTWARD along the cape normal (never into the body), stronger when moving.
var CAPE_T={wrap:106,side:64,yS:.345,yA:.3,hem:.112,d:.011,flare:.007,sflare:.004,rmax:.122,notch:[24,36,.075],fl:.006,rows:14,cols:30};
var CU=null;
function capeUniforms(){return CU||(CU={mwT:{value:0},mwSpd:{value:0},mwQ:{value:0}})}
function capePatch(m,lining){var U=capeUniforms();m.onBeforeCompile=function(sh){sh.uniforms.mwT=U.mwT;sh.uniforms.mwSpd=U.mwSpd;sh.uniforms.mwQ=U.mwQ;
    sh.vertexShader='attribute vec3 cN;\nattribute vec2 cD;\nuniform float mwT,mwSpd,mwQ;\n'+sh.vertexShader.replace('#include <skinning_vertex>','#include <skinning_vertex>\n'+
      '{vec3 dn=normalize((skinMatrix*vec4(cN,0.)).xyz);float v=cD.x,u=cD.y;float fl=v*v*('+CAPE_T.fl.toFixed(4)+'*(.35+mwSpd)*(.55+.45*sin(mwT*(5.+4.*mwSpd)-v*3.5+u*5.))+'+CAPE_T.sflare.toFixed(4)+'*(1.-mwQ));transformed+=dn*fl;}');
    if(lining)sh.fragmentShader=sh.fragmentShader.replace('#include <color_fragment>','#include <color_fragment>\nif(!gl_FrontFacing)diffuseColor.rgb*=vec3(.62,.5,.52);')};
  m.customProgramCacheKey=function(){return 'mwcape'+(lining?1:0)}}
var TOR=null;
function torsoVerts(){if(TOR)return TOR;var B=BA,L=[];for(var v=0;v<B.nv;v++){var w=B.wt,t=w(v,0)+w(v,1);if(t<.45||w(v,2)>.35||w(v,7)+w(v,8)>.12||w(v,5)+w(v,6)>.3)continue;var x=B.pa[v*3],y=B.pa[v*3+1],z=B.pa[v*3+2];
    L.push(Math.atan2(x-CX,-(z-CZ)),y,Math.hypot(x-CX,z-CZ),v)}return TOR=L}
function capeGeo(){var key='cape';if(SH[key])return SH[key];var C=CAPE_T,NU=LOWQ?20:C.cols,NV=LOWQ?10:C.rows,tv=torsoVerts(),D2R=Math.PI/180,i,j,k;
  function hemY(th){var n=C.notch,q=(th/D2R-n[0])/n[1];return C.hem+(Math.abs(q)<1?n[2]*Math.pow(Math.cos(q*Math.PI/2),1.1):0)}
  function sideA(y){var t=Math.max(0,Math.min(1,(y-C.yA)/(C.yS-C.yA)));t=t*t*(3-2*t);return (C.side+(C.wrap-C.side)*t)*D2R}
  // rows: y from the neckline down to the hem; columns: angle across the row's width
  var TH=[],Y=[],R=[];
  for(j=0;j<=NV;j++){var v=j/NV;for(i=0;i<=NU;i++){var u=i/NU*2-1;
      // the top row follows the neckline; width from the row's height
      var y0=neckY(CX+Math.sin(u*C.wrap*D2R)*.05,CZ-Math.cos(u*C.wrap*D2R)*.05)-.002,th=0,y=y0;
      for(k=0;k<3;k++){var a=sideA(y)*u;th=a;var yh=hemY(th);y=y0+(yh-y0)*Math.pow(v,.92)}
      TH.push(th);Y.push(y);
      // body radius here: outermost torso vertex in a small window
      var r=0,wa=.2,wy=.016;for(k=0;k<tv.length;k+=4){var da=Math.abs(tv[k]-th);if(da>Math.PI)da=2*Math.PI-da;if(da<wa&&Math.abs(tv[k+1]-y)<wy&&tv[k+2]>r)r=tv[k+2]}
      R.push(Math.min(r,C.rmax))}}
  var W=NU+1;
  for(j=0;j<=NV;j++){ // fill holes along the row
    for(i=0;i<W;i++)if(R[j*W+i]<=0){var l=1,rr=1;while(i-l>=0&&R[j*W+i-l]<=0)l++;while(i+rr<W&&R[j*W+i+rr]<=0)rr++;var A0=i-l>=0?R[j*W+i-l]:0,A1=i+rr<W?R[j*W+i+rr]:0;R[j*W+i]=A0&&A1?(A0*rr+A1*l)/(l+rr):A0||A1||.1}}
  // smooth (never inward), then hang: below shoulder level each row only tapers in a touch from the row above
  for(k=0;k<3;k++){var R2=R.slice();for(j=0;j<=NV;j++)for(i=0;i<W;i++){var s=0,n=0;for(var dj=-1;dj<=1;dj++)for(var di=-1;di<=1;di++){var jj=j+dj,ii=i+di;if(jj<0||jj>NV||ii<0||ii>=W)continue;s+=R[jj*W+ii];n++}R2[j*W+i]=Math.max(R[j*W+i],s/n)}R=R2}
  for(j=1;j<=NV;j++)for(i=0;i<W;i++){if(Y[j*W+i]>.3)continue;R[j*W+i]=Math.max(R[j*W+i],R[(j-1)*W+i]-.0035)}
  var P=[],UV=[],CN=[],CD=[],SI=[],SW=[],IX=[],nb,tmp=new T.Vector3();
  var tor=[];for(k=0;k<tv.length;k+=4)tor.push(tv[k+3]);
  function near(x,y,z){var bi=tor[0],bd=1e9;for(var q=0;q<tor.length;q++){var vv=tor[q],dx=BA.pa[vv*3]-x,dy=BA.pa[vv*3+1]-y,dz=BA.pa[vv*3+2]-z,dd=dx*dx+dy*dy+dz*dz;if(dd<bd){bd=dd;bi=vv}}return bi}
  for(j=0;j<=NV;j++){var v=j/NV;for(i=0;i<W;i++){var th=TH[j*W+i],y=Y[j*W+i],rad=R[j*W+i]+C.d+C.flare*Math.pow(v,1.6)*(1-.5*Math.pow(i/NU*2-1,2)),x=CX+Math.sin(th)*rad,z=CZ-Math.cos(th)*rad;
      P.push(x,y,z);UV.push(i/NU*1.6,1-v);CN.push(Math.sin(th),0,-Math.cos(th));CD.push(v,i/NU);
      // skin: nearest torso vertex, only its hips/chest share (the cape ignores legs, arms and tail)
      nb=near(CX+Math.sin(th)*R[j*W+i],y,CZ-Math.cos(th)*R[j*W+i]);var wh=BA.wt(nb,0),wc=BA.wt(nb,1),s=wh+wc;if(s<.05){wc=y>.25?1:0;wh=1-wc;s=1}
      SI.push(0,1,0,0);SW.push(wh/s,wc/s,0,0)}}
  for(j=0;j<NV;j++)for(i=0;i<NU;i++){var a=j*W+i,b=a+1,c=a+W,d=c+1;IX.push(a,c,b,b,c,d)}
  var geo=new T.BufferGeometry();geo.setAttribute('position',new T.Float32BufferAttribute(P,3));geo.setAttribute('uv',new T.Float32BufferAttribute(UV,2));
  geo.setAttribute('cN',new T.Float32BufferAttribute(CN,3));geo.setAttribute('cD',new T.Float32BufferAttribute(CD,2));
  geo.setAttribute('skinIndex',new T.Uint16BufferAttribute(SI,4));geo.setAttribute('skinWeight',new T.Float32BufferAttribute(SW,4));geo.setIndex(IX);geo.computeVertexNormals();
  // winding: outer face must face away from the body
  var na=geo.attributes.normal.array,mid=(Math.floor(NV/2)*W+Math.floor(NU/2))*3;if(na[mid]*CN[mid]+na[mid+2]*CN[mid+2]<0){for(k=0;k<IX.length;k+=3){var t=IX[k+1];IX[k+1]=IX[k+2];IX[k+2]=t}geo.setIndex(IX);geo.computeVertexNormals()}
  geo.computeBoundingSphere();geo.userData.keep=1;geo.userData.W=W;geo.userData.NV=NV;
  // gold piping along both side edges and the hem (same skin + flutter as the cloth under it)
  var path=[];for(j=0;j<=NV;j++)path.push(j*W);for(i=1;i<W;i++)path.push(NV*W+i);for(j=NV-1;j>=0;j--)path.push(j*W+NU);
  var TP=[],TN=[],TU=[],TCN=[],TCD=[],TSI=[],TSW=[],TI=[],MS=6,rr=.0058,pa=P,nn=geo.attributes.normal.array,tg=new T.Vector3(),nrm=new T.Vector3(),bi=new T.Vector3(),q=new T.Vector3();
  for(k=0;k<path.length;k++){var c0=path[k],cp=path[Math.max(0,k-1)],cn=path[Math.min(path.length-1,k+1)];tg.set(pa[cn*3]-pa[cp*3],pa[cn*3+1]-pa[cp*3+1],pa[cn*3+2]-pa[cp*3+2]).normalize();
    nrm.set(nn[c0*3],nn[c0*3+1],nn[c0*3+2]);bi.crossVectors(tg,nrm).normalize();nrm.crossVectors(bi,tg).normalize();
    for(var m=0;m<=MS;m++){var ph=m/MS*Math.PI*2,cs=Math.cos(ph),sn=Math.sin(ph);q.set(pa[c0*3],pa[c0*3+1],pa[c0*3+2]).addScaledVector(nrm,cs*rr*.8+rr*.35).addScaledVector(bi,sn*rr);
      TP.push(q.x,q.y,q.z);tmp.copy(nrm).multiplyScalar(cs).addScaledVector(bi,sn);TN.push(tmp.x,tmp.y,tmp.z);TU.push(k/path.length*20,m/MS);
      TCN.push(CN[c0*3],CN[c0*3+1],CN[c0*3+2]);TCD.push(CD[c0*2],CD[c0*2+1]);for(var e=0;e<4;e++){TSI.push(SI[c0*4+e]);TSW.push(SW[c0*4+e])}}}
  for(k=0;k<path.length-1;k++)for(var m2=0;m2<MS;m2++){var a0=k*(MS+1)+m2,a1=a0+MS+1;TI.push(a0,a1,a0+1,a1,a1+1,a0+1)}
  var tgeo=new T.BufferGeometry();tgeo.setAttribute('position',new T.Float32BufferAttribute(TP,3));tgeo.setAttribute('normal',new T.Float32BufferAttribute(TN,3));tgeo.setAttribute('uv',new T.Float32BufferAttribute(TU,2));
  tgeo.setAttribute('cN',new T.Float32BufferAttribute(TCN,3));tgeo.setAttribute('cD',new T.Float32BufferAttribute(TCD,2));
  tgeo.setAttribute('skinIndex',new T.Uint16BufferAttribute(TSI,4));tgeo.setAttribute('skinWeight',new T.Float32BufferAttribute(TSW,4));tgeo.setIndex(TI);tgeo.computeBoundingSphere();tgeo.userData.keep=1;
  return SH[key]={cape:geo,trim:tgeo}}
function buildCape(g,o){var G=capeGeo();
  var cm=new T.MeshStandardMaterial({color:0xffffff,map:TX.velvet(),roughness:.62,metalness:0,side:T.DoubleSide,skinning:true});capePatch(cm,true);
  var cp=skinned(G.cape,cm);CAPE=cp;
  var gm=new T.MeshStandardMaterial({color:0xffd268,roughness:.3,metalness:.55,emissive:0x3a2600,skinning:true});capePatch(gm,false);skinned(G.trim,gm);
  // ermine collar: a plump soft roll round the neck over the cape's top edge, plus a gold clasp with a ruby
  var er=neckBand(g,.019,.021,.009,.002);if(er)skinned(er,new T.MeshStandardMaterial({color:0xffffff,map:TX.ermine(),roughness:.95,skinning:true}));
  var cl=new T.Group();cl.add(blob(rmat(0xf0c24e,.28,.8),.016,.016,.006));var gem=blob(rmat(0xc8102e,.15,.1),.008,.008,.006);gem.position.z=.004;cl.add(gem);stick(g,cl,0,NECK-.034,1,.019)}

// materials made for a jacket but not handed to any mesh are disposed right away
function buildJacket(id){var o=CLOTHES[id],f=Object.assign({},JK._,JK[id]||{}),d=f.d;if(!UP)UP=V3(0,1,0);
  var g=shell(d),cm=skinMat(o),M={cm:cm,brass:rmat(0xd4a83c,.3,.8),cmR:new T.MeshStandardMaterial({color:o.color,map:fabTex(o),roughness:o.gloss!=null?o.gloss:.9}),tmR:rmat(o.trim||o.color,.6)},n0=parts.length;
  if(f.shell!==0)skinned(g,cm);
  function bmat(sp){var c=sp[2];return c==='cm'?cm:c==null?mat(o.trim||o.color,.6):sp[3]==='fur'?mat(c,1,{map:TX.fur()}):mat(c,.6)}
  var col=f.collar===undefined?[.008,.012]:f.collar,hem=f.hem===undefined?[.007,.01]:f.hem,cuf=f.cuff===undefined?[.007,.01]:f.cuff,bg;
  if(f.shell!==0){
    if(col){bg=neckBand(g,col[0],col[1],.002);if(bg)skinned(bg,bmat(col))}
    if(hem){bg=band(g,0,V3(0,HEM+.002,0),UP,hem[0],hem[1]*1.2,.0025);if(bg)skinned(bg,bmat(hem))}
    if(cuf)ARM.forEach(function(A,i){bg=band(g,i+1,A.j.clone().addScaledVector(A.v,A.cuff-.004),A.v,cuf[0],cuf[1],.002);if(bg)skinned(bg,bmat(cuf))})}
  if(f.f)f.f(g,o,M);
  var used=new Set();for(var i=n0;i<parts.length;i++)parts[i].traverse(function(q){if(q.material)used.add(q.material)});
  [cm,M.brass,M.cmR,M.tmR].forEach(function(m){if(!used.has(m))m.dispose()})}

// ---------- hats: the game's own hat (or a nicer one of ours), fitted onto the big head; the prick ears come out through clean holes ----------
// Fit: s (uniform) or sx/sy/sz, y/z anchor on the head (model units), rx tilt (negative lifts the front off the eyes).
var HAT={_:{s:.74,y:.62,z:-.005,rx:-.18},
 beanie:{sx:.86,sy:.74,sz:.78,y:.6,rx:-.22},pompomhat:{sx:.86,sy:.74,sz:.78,y:.6,rx:-.22},cap:{sx:.84,sy:.8,sz:.8,y:.615,rx:-.16},flatcap:{sx:.8,sy:.8,sz:.76,y:.61,rx:-.1},
 tophat:{s:.62,y:.655,rx:-.1},sunhat:{s:.64,y:.63,rx:-.14},souwester:{s:.78,y:.62,rx:-.14},flowercrown:{sx:.86,sy:.8,sz:.74,y:.635,rx:-.12},bow:{s:.85,y:.6,rx:0},
 beret:{sx:.84,sy:.8,sz:.78,y:.63,rx:-.1},crown:{s:.8,y:.64,rx:-.08},captainhat:{sx:.8,sy:.74,sz:.76,y:.62,rx:-.14},santahat:{sx:.84,sy:.76,sz:.78,y:.61,rx:-.18},elfhat:{sx:.84,sy:.76,sz:.78,y:.61,rx:-.18},
 antlers:{s:.85,y:.62,rx:0},earmuffs:{s:.86,y:.69,rx:0},cowboy:{s:.74,y:.63,rx:-.14},chefhat:{s:.66,y:.64,rx:-.1},buckethat:{sx:.82,sy:.78,sz:.78,y:.61,rx:-.16},
 tricorn:{s:.78,y:.625,rx:-.2},wizardhat:{s:.72,y:.63,rx:-.12},partyhat:{s:.85,y:.64,rx:0}};
// the two prick ears as capsules (bind/model space): base, tip, radius. Hat fragments inside them are dropped = tidy ear holes.
var EARS=[[-.052,.686,-.006,-.228,.768,-.021,.031],[.05,.68,-.006,.222,.774,-.022,.031]],EU=null;
function earUniforms(){return EU||(EU={mwE0a:{value:new THREE.Vector3()},mwE0b:{value:new THREE.Vector3()},mwE1a:{value:new THREE.Vector3()},mwE1b:{value:new THREE.Vector3()},mwER:{value:0}})}
function earUpdate(){if(!EU||!M2||!M2.B)return;var hb=M2.B.head,J2=M2.J[2];hb.updateWorldMatrix(true,false);var v=EU;
  [[v.mwE0a,v.mwE0b,EARS[0]],[v.mwE1a,v.mwE1b,EARS[1]]].forEach(function(q){var e=q[2];q[0].value.set(e[0]-J2.x,e[1]-J2.y,e[2]-J2.z).applyMatrix4(hb.matrixWorld);q[1].value.set(e[3]-J2.x,e[4]-J2.y,e[5]-J2.z).applyMatrix4(hb.matrixWorld)});
  v.mwER.value=EARS[0][6]*hb.matrixWorld.getMaxScaleOnAxis()}
function earPatch(m){var U=earUniforms(),prev=m.onBeforeCompile;m.onBeforeCompile=function(sh){Object.assign(sh.uniforms,U);
    sh.vertexShader='varying vec3 vMwW;\n'+sh.vertexShader.replace('#include <project_vertex>','#include <project_vertex>\nvMwW=(modelMatrix*vec4(transformed,1.)).xyz;');
    sh.fragmentShader='varying vec3 vMwW;\nuniform vec3 mwE0a,mwE0b,mwE1a,mwE1b;uniform float mwER;\nfloat mwCap(vec3 p,vec3 a,vec3 b){vec3 pa=p-a,ba=b-a;float h=clamp(dot(pa,ba)/dot(ba,ba),0.,1.);return length(pa-ba*h);}\n'+
      sh.fragmentShader.replace('void main() {','void main() {\nif(mwCap(vMwW,mwE0a,mwE0b)<mwER||mwCap(vMwW,mwE1a,mwE1b)<mwER)discard;').replace('#include <color_fragment>','#include <color_fragment>\nif(!gl_FrontFacing)diffuseColor.rgb*=.78;')};
  m.customProgramCacheKey=function(){return 'mwear'};m.side=T.DoubleSide;return m}
// our own hats (game hat space: base ~y .05, head radius ~.19)
function hm(c,ro,ex){return new T.MeshStandardMaterial(Object.assign({color:c,roughness:ro!=null?ro:.6,metalness:0},ex||{}))}
function lathe(pts,seg,m){var g=new T.LatheGeometry(pts.map(function(p){return new T.Vector2(p[0],p[1])}),seg||28);
  // outward normals regardless of the profile's direction
  var pa=g.attributes.position,na=g.attributes.normal,k=Math.floor(pa.count/2);if(pa.getX(k)*na.getX(k)+pa.getZ(k)*na.getZ(k)<0){g.dispose();g=new T.LatheGeometry(pts.slice().reverse().map(function(p){return new T.Vector2(p[0],p[1])}),seg||28)}return new T.Mesh(g,m)}
function upMesh(P,IX,m){var bg=new T.BufferGeometry();bg.setAttribute('position',new T.Float32BufferAttribute(P,3));bg.setIndex(IX);bg.computeVertexNormals();var n=bg.attributes.normal,s=0;for(var i=0;i<n.count;i++)s+=n.getY(i);
  if(s<0){for(i=0;i<IX.length;i+=3){var t=IX[i+1];IX[i+1]=IX[i+2];IX[i+2]=t}bg.setIndex(IX);bg.computeVertexNormals()}return new T.Mesh(bg,m)}
var HB={
 tricorn:function(o){var h=new T.Group(),felt=hm(0x2e3040,.75,{map:TXC.felt2||(TXC.felt2=cnv(128,function(x,n){x.fillStyle='#fff';x.fillRect(0,0,n,n);noise(x,n,.07,21,1.4)}))}),gold=hm(0xf0c050,.3,{metalness:.7,emissive:0x2a1a00});
   // crown: soft dome
   h.add(lathe([[0,.25],[.07,.245],[.13,.225],[.165,.18],[.175,.11],[.175,.06]],28,felt));
   // brim folded up into three walls with corners front / back-left / back-right; gold braid along the top edge
   var NA=72,NS=7,P=[],IX=[],edge=[];
   for(var i=0;i<=NA;i++){var a=i/NA*Math.PI*2,lo=((a-Math.PI/2)%(Math.PI*2/3)+Math.PI*2/3)%(Math.PI*2/3)-Math.PI/3,cn=Math.pow(Math.abs(lo)/(Math.PI/3),3),R=.2+.1*cn,H=.13-.085*cn;
     for(var j=0;j<=NS;j++){var t=j/NS,r=.17+(R-.17)*Math.sqrt(t),y=.06+H*t*t;P.push(Math.cos(a)*r,y,Math.sin(a)*r);if(j===NS)edge.push(new T.Vector3(Math.cos(a)*r,y,Math.sin(a)*r))}}
   for(i=0;i<NA;i++)for(j=0;j<NS;j++){var v0=i*(NS+1)+j,v1=v0+NS+1;IX.push(v0,v1,v0+1,v1,v1+1,v0+1)}
   var bg=new T.BufferGeometry();bg.setAttribute('position',new T.Float32BufferAttribute(P,3));bg.setIndex(IX);bg.computeVertexNormals();var br=new T.Mesh(bg,felt);h.add(br);
   var tube=new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(edge,true),90,.009,6,true),gold);h.add(tube);
   // skull & crossbones on the front wall
   var sk=new T.Group(),wh=hm(0xfbfaf4,.5);sk.position.set(0,.175,.163);sk.rotation.x=-.3;h.add(sk);var hd=new T.Mesh(new T.SphereGeometry(.028,14,10),wh);hd.scale.set(1,.95,.5);sk.add(hd);
   [-1,1].forEach(function(s){var b=new T.Mesh(new T.CylinderGeometry(.006,.006,.085,6),wh);b.rotation.z=s*.85;b.position.set(0,-.03,-.004);sk.add(b);var e=new T.Mesh(new T.SphereGeometry(.0065,8,6),hm(0x1a1a1a,.5));e.position.set(s*.01,.004,.012);sk.add(e)});
   return h},
 cowboy:function(o){var h=new T.Group(),c=new T.Color(o.color),m=hm(c,.8,{map:TXC.felt3||(TXC.felt3=cnv(128,function(x,n){x.fillStyle='#fff';x.fillRect(0,0,n,n);noise(x,n,.06,31,1.3)}))});
   // crown with a pinched, dented top
   var cr=lathe([[0,.27],[.06,.255],[.12,.275],[.155,.25],[.165,.15],[.172,.07]],26,m);cr.scale.set(1,1,1.15);h.add(cr);
   var bd=lathe([[.168,.1],[.176,.1],[.178,.135],[.17,.135]],26,hm(0x4a3020,.6));bd.scale.set(1,1,1.15);h.add(bd);
   // brim curling up at the sides, dipping front and back
   var P=[],IX=[],NA=48,NR=6;for(var i=0;i<=NA;i++){var a=i/NA*Math.PI*2,sx=Math.sin(a),cz=Math.cos(a);for(var j=0;j<=NR;j++){var t=j/NR,r=.17+.17*t,x=sx*r,z=cz*r*1.12,y=.07+Math.pow(t,2.2)*(.11*Math.pow(Math.abs(sx),2.5)-.015*Math.abs(cz));P.push(x,y,z)}}
   for(i=0;i<NA;i++)for(j=0;j<NR;j++){var v0=i*(NR+1)+j,v1=v0+NR+1;IX.push(v0,v0+1,v1,v1,v0+1,v1+1)}
   h.add(upMesh(P,IX,m));return h},
 flatcap:function(o){var h=new T.Group(),m=hm(0xffffff,.95,{map:fabTex(Object.assign({__id:'flatcap'},o))});
   var d=lathe([[0,.19],[.08,.185],[.15,.16],[.2,.11],[.215,.06]],30,m);d.scale.set(1,1,1.12);d.position.z=.02;d.rotation.x=.16;h.add(d);
   var P=[],IX=[],NA=14,NR=4;for(var i=0;i<=NA;i++){var a=(i/NA-.5)*2.1;for(var j=0;j<=NR;j++){var r=.2+.07*j/NR*(1-.4*Math.pow(Math.abs(a)/1.05,2));P.push(Math.sin(a)*r,.07-(r-.2)*.5,Math.cos(a)*r*1.12+.02)}}
   for(i=0;i<NA;i++)for(var j2=0;j2<NR;j2++){var v0=i*(NR+1)+j2,v1=v0+NR+1;IX.push(v0,v0+1,v1,v1,v0+1,v1+1)}
   h.add(upMesh(P,IX,m));
   var bt=new T.Mesh(new T.SphereGeometry(.014,8,6),m);bt.position.set(0,.19,.04);h.add(bt);return h},
 cap:function(o){var h=new T.Group(),c=new T.Color(o.color),tx=TXC.cap||(TXC.cap=cnv(256,function(x,n){x.fillStyle='#fff';x.fillRect(0,0,n,n);weave(x,n,.05);x.strokeStyle='rgba(0,0,0,.28)';x.lineWidth=2;for(var i=0;i<6;i++){var X=i/6*n;x.beginPath();x.moveTo(X,0);x.lineTo(X,n);x.stroke();x.setLineDash([3,3]);x.strokeStyle='rgba(255,255,255,.5)';x.beginPath();x.moveTo(X+4,0);x.lineTo(X+4,n);x.stroke();x.setLineDash([]);x.strokeStyle='rgba(0,0,0,.28)'}})),
   m=hm(c,.75,{map:tx});h.add(lathe([[0,.215],[.06,.21],[.12,.185],[.165,.14],[.19,.09],[.195,.055]],30,m));
   var bt=new T.Mesh(new T.SphereGeometry(.018,10,8),m);bt.position.y=.215;h.add(bt);
   // curved bill
   var P=[],IX=[],NA=16,NR=5;for(var i=0;i<=NA;i++){var a=(i/NA-.5)*2.3;for(var j=0;j<=NR;j++){var r=.17+.13*j/NR*(1-.25*Math.pow(Math.abs(a)/1.15,2));P.push(Math.sin(a)*r,.06-(r-.17)*.18-Math.pow(Math.abs(a)/1.15,2)*.012,Math.cos(a)*r)}}
   for(i=0;i<NA;i++)for(j=0;j<NR;j++){var v0=i*(NR+1)+j,v1=v0+NR+1;IX.push(v0,v0+1,v1,v1,v0+1,v1+1)}
   h.add(upMesh(P,IX,hm(c.clone().multiplyScalar(.82),.6)));
   return h}};
function ownClone(g){g.traverse(function(o){if(o.isMesh){o.geometry=o.geometry.clone();o.material=Array.isArray(o.material)?o.material.map(function(m){return m.clone()}):o.material.clone()}});return g}
function buildHat(id){var o=CLOTHES[id],h;if(HB[id])h=HB[id](o);else{var gm=mkGarment(id);if(!gm||!gm.h)return;h=ownClone(gm.h)}
  var f=Object.assign({},HAT._,HAT[id]||{}),w=new T.Group(),tx=fabTex(Object.assign({__id:id},o)),t0=o.tex?o.tex():null;w.add(h);
  h.traverse(function(q){if(!q.isMesh)return;var ms=Array.isArray(q.material)?q.material:[q.material];ms.forEach(function(m){
    if(tx&&m.map&&m.map===t0)m.map=tx;                                   // sharper fabric than the game's 128px one
    if(m.color&&m.color.getHex()===0xffffff&&!m.map&&q.geometry.type==='SphereGeometry'&&/beanie|pompomhat|santahat/.test(id)){m.map=TX.fur();m.roughness=1}  // fluffy pom-poms
    earPatch(m)})});
  w.scale.set(f.sx||f.s,f.sy||f.s,f.sz||f.s);w.rotation.set(f.rx,0,f.rz||0);rigid(w,2,{x:0,y:f.y,z:f.z});earUpdate()}

// ---------- hide the body's own jumper under a jacket (no poke-through where the shoulders fold) ----------
var covU=null,covMat=null;
function coverSetup(){var m=M2.mesh.material;if(covMat===m)return;covMat=m;var g=M2.mesh.geometry;
  // x: 1 = under the jacket (discarded); y: fur just past the hem / cuffs, pulled in a little so it never spikes over the cloth edge
  if(!g.attributes.mwCov){var a=new Float32Array(BA.nv*2);for(var i=0;i<BA.nv;i++){a[i*2]=BA.reg[i];if(BA.reg[i])continue;var pt=BA.part[i],x=BA.pa[i*3],y=BA.pa[i*3+1],z=BA.pa[i*3+2],tk=0;
      if(pt===0){if(y<HEM&&y>HEM-.03)tk=1-(HEM-y)/.03}else{var A=ARM[pt-1],t=(x-A.j.x)*A.v.x+(y-A.j.y)*A.v.y+(z-A.j.z)*A.v.z-A.cuff;if(t>0&&t<.025)tk=1-t/.025}
      a[i*2+1]=tk}g.setAttribute('mwCov',new T.BufferAttribute(a,2))}
  covU=covU||{value:0};var prev=m.onBeforeCompile,pk=m.customProgramCacheKey;
  m.onBeforeCompile=function(sh,r){if(prev)prev.call(this,sh,r);sh.uniforms.mwCover=covU;
    sh.vertexShader='attribute vec2 mwCov;\nuniform float mwCover;\nvarying float vMwCov;\n'+sh.vertexShader.replace('#include <begin_vertex>','#include <begin_vertex>\nvMwCov=mwCov.x;transformed-=normalize(objectNormal)*mwCov.y*.013*mwCover;');
    sh.fragmentShader='uniform float mwCover;\nvarying float vMwCov;\n'+sh.fragmentShader.replace('void main() {','void main() {\nif(mwCover>.5&&vMwCov>.35)discard;')};
  m.customProgramCacheKey=function(){return (pk?pk.call(this):'')+'|mwwear2'};m.needsUpdate=true}
function cover(on){if(covU)covU.value=on?1:0}
// ---------- refit / clear ----------
function disposeObj(root){root.traverse(function(o){if(o.geometry&&!o.geometry.userData.keep)o.geometry.dispose();if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(function(m){m.dispose()})})}
function clear(){parts.forEach(function(p){if(p.parent)p.parent.remove(p);disposeObj(p)});parts.length=0;cover(false);CAPE=null;cur.j=undefined;cur.h=undefined;cur.mesh=null}
function wdNow(){try{return MIR&&MIR.on?MIR.wd||null:(S&&S.wd)||null}catch(e){return null}}
function refit(){clear();if(!M2.active||!M2.mesh||M2.mesh.parent==null)return;if(!BA)analyze(M2.mesh);var wd=wdNow();cur.mesh=M2.mesh;cur.j=wd&&wd.jacket||null;cur.h=wd&&wd.hat||null;W.n++;
  try{if(cur.j&&CLOTHES[cur.j]&&CLOTHES[cur.j].t==='j'){buildJacket(cur.j);coverSetup();cover((JK[cur.j]||{}).shell!==0)}}catch(e){log('jacket '+cur.j,e)}
  try{if(cur.h&&CLOTHES[cur.h]&&CLOTHES[cur.h].t!=='j')buildHat(cur.h)}catch(e){log('hat '+cur.h,e)}}
function check(st){if(!M2.active){if(parts.length||cur.mesh)clear();return}if(CAPE&&st&&CU){var nw=performance.now()/1000,sp=0;try{sp=Math.min(1,(P.spd||0)/3.7)}catch(e){}CU.mwT.value=nw%1000;CU.mwSpd.value+=(sp-CU.mwSpd.value)*.08;CU.mwQ.value=st.quad||0}if(covU&&covU.value&&M2.mesh&&M2.mesh.material!==covMat){coverSetup();cover(true)}if(cur.h&&EU)earUpdate();var wd=wdNow(),j=wd&&wd.jacket||null,h=wd&&wd.hat||null;if(j!==cur.j||h!==cur.h||cur.mesh!==M2.mesh)refit()}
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
