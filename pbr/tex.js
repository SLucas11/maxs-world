// ===== Max's World PBR MOCK: tex =====
// Procedural, tileable PBR texture library. No image files, no extra WebGL contexts: every set is computed
// into typed arrays on the CPU and uploaded as THREE.DataTexture (RepeatWrapping, mipmaps, anisotropy<=4).
// Sets are generated lazily on the first get(kind) and cached. 256px when LOW (phones/tablets), else 512px.
//
// window.MWPBR_TEX = {
//   size,            // 256 | 512 (decided on first use from LOW)
//   kinds,           // supported kind names
//   get(kind) -> {map, normalMap, roughnessMap, aoMap|null, tint, scale, ...extras}
//   dispose()        // frees every texture and clears the cache
//   (extras: warm(kinds)->Promise generates one set per tick; bytes(); release() frees GPU copies only; stats)
// }
// Returned set:
//   map          sRGB colour map (encoding = sRGBEncoding). EVERY map is a MULTIPLY map: it is meant to be multiplied
//                with the material's existing .color. 'detail' kinds are near-white/grey with subtle variation;
//                'colour' kinds (grass, sand, dirt, snow) carry gentle hue variation too (warm tips, cool hollows),
//                but their average is still near white so the game's own colour still reads. null for water.
//   tint         THREE.Color = average of the map AFTER sRGB decode (i.e. linear, what the shader multiplies by).
//                To keep the same average colour: material.color.multiply(1/tint) (per channel). (1,1,1) for water.
//   normalMap    OpenGL convention (+Y = +v), LinearEncoding, strength baked in (use normalScale 1, tweak 0.5..1.5).
//   roughnessMap LinearEncoding, "ORM" packed: R = ambient occlusion, G = ABSOLUTE roughness (three reads G),
//                B = 0. Set material.roughness = 1 to use the values as authored (<1 scales them down). null for water.
//   aoMap        the SAME texture object as roughnessMap (three reads R) for kinds with real cavities, else null.
//                r128 reads aoMap through the 'uv2' attribute -> geometry needs uv2 (copy of uv).
//   scale        suggested world metres covered by one texture tile.
//   extras       mode ('colour'|'detail'), roughness (mean of G), ms (generation time)
// Also: MWPBR_TEX.bytes() = GPU bytes of everything generated so far (RGBA8 incl. mips), MWPBR_TEX.stats.
(function(){
'use strict';
if(typeof THREE==='undefined')return;

// ---------- tiny numeric toolkit (all tileable: every lattice wraps at the tile edge) ----------
function rng(seed){let a=seed>>>0||1;return function(){a=a+0x6D2B79F5|0;let t=Math.imul(a^a>>>15,1|a);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296}}
function sm(t){return t*t*(3-2*t)}
function clamp01(v){return v<0?0:v>1?1:v}
function sstep(a,b,v){v=(v-a)/(b-a);v=v<0?0:v>1?1:v;return v*v*(3-2*v)}
// value noise with an fx*fy lattice over the tile, out in [0,1]
function vnoise(S,fx,fy,seed,out,amp){
  fx=Math.max(1,fx|0);fy=Math.max(1,fy|0);const R=rng(seed),L=new Float32Array(fx*fy);for(let i=0;i<L.length;i++)L[i]=R();
  const X0=new Int32Array(S),X1=new Int32Array(S),TX=new Float32Array(S);
  for(let x=0;x<S;x++){const g=x*fx/S,i=Math.floor(g);X0[x]=i%fx;X1[x]=(i+1)%fx;TX[x]=sm(g-i)}
  if(!out){out=new Float32Array(S*S);amp=1}
  for(let y=0;y<S;y++){const g=y*fy/S,j=Math.floor(g),ty=sm(g-j),r0=(j%fy)*fx,r1=((j+1)%fy)*fx,o=y*S;
    for(let x=0;x<S;x++){const a=L[r0+X0[x]],b=L[r0+X1[x]],c=L[r1+X0[x]],d=L[r1+X1[x]],tx=TX[x];
      const top=a+(b-a)*tx,bot=c+(d-c)*tx;out[o+x]+=amp*(top+(bot-top)*ty)}}
  return out}
// fractal sum of value noise, normalised to ~[0,1]
function fbm(S,fx,fy,oct,gain,seed){const out=new Float32Array(S*S);let a=1,t=0;
  for(let o=0;o<oct;o++){const mx=S/2;vnoise(S,Math.min(mx,fx),Math.min(mx,fy),seed+o*977,out,a);t+=a;a*=gain;fx*=2;fy*=2}
  for(let i=0;i<out.length;i++)out[i]/=t;return out}
// stretch contrast of an fbm (which clusters around .5) to roughly [0,1]
function norm(A){let lo=1e9,hi=-1e9;for(let i=0;i<A.length;i++){const v=A[i];if(v<lo)lo=v;if(v>hi)hi=v}const k=1/Math.max(1e-6,hi-lo);for(let i=0;i<A.length;i++)A[i]=(A[i]-lo)*k;return A}
// tileable voronoi on an nx*ny grid of jittered points. f1,f2 in pixels, id = cell index, rnd = per-cell random
function voronoi(S,nx,ny,seed,jit){const R=rng(seed),cw=S/nx,ch=S/ny,n=nx*ny,PX=new Float32Array(n),PY=new Float32Array(n),RN=new Float32Array(n);
  for(let j=0;j<ny;j++)for(let i=0;i<nx;i++){const k=j*nx+i;PX[k]=(i+.5+jit*(R()-.5))*cw;PY[k]=(j+.5+jit*(R()-.5))*ch;RN[k]=R()}
  const N=S*S,f1=new Float32Array(N),f2=new Float32Array(N),id=new Int32Array(N);
  for(let y=0;y<S;y++){const cj=Math.floor(y/ch);for(let x=0;x<S;x++){const ci=Math.floor(x/cw);let d1=1e9,d2=1e9,b=0;
    for(let dj=-1;dj<=1;dj++){const jj=cj+dj,wj=(jj+ny)%ny,oy=(jj-wj)*ch;
      for(let di=-1;di<=1;di++){const ii=ci+di,wi=(ii+nx)%nx,k=wj*nx+wi,dx=PX[k]+(ii-wi)*cw-x,dy=PY[k]+oy-y,d=dx*dx+dy*dy;
        if(d<d1){d2=d1;d1=d;b=k}else if(d<d2)d2=d}}
    const o=y*S+x;f1[o]=Math.sqrt(d1);f2[o]=Math.sqrt(d2);id[o]=b}}
  return{f1,f2,id,rnd:RN,n}}
// separable wrap-around box blur (applied twice ~ gaussian)
function blur(S,A,r){r=Math.max(1,r|0);const N=A.length,inv=1/(2*r+1),W=new Int32Array(S+2*r+2);for(let i=0;i<W.length;i++)W[i]=((i-r-1)%S+S)%S;
  let src=A,tmp=new Float32Array(N),dst=new Float32Array(N);
  for(let pass=0;pass<2;pass++){
    for(let y=0;y<S;y++){const o=y*S;let s=0;for(let k=-r;k<=r;k++)s+=src[o+W[k+r+1]];
      for(let x=0;x<S;x++){tmp[o+x]=s*inv;s+=src[o+W[x+2*r+2]]-src[o+W[x+1]]}}
    for(let x=0;x<S;x++){let s=0;for(let k=-r;k<=r;k++)s+=tmp[W[k+r+1]*S+x];
      for(let y=0;y<S;y++){dst[y*S+x]=s*inv;s+=tmp[W[y+2*r+2]*S+x]-tmp[W[y+1]*S+x]}}
    src=dst;if(pass===0)dst=new Float32Array(N)}
  return src}
// bilinear wrap sample of a field at float pixel coords
function samp(S,A,x,y){x=((x%S)+S)%S;y=((y%S)+S)%S;const x0=x|0,y0=y|0,x1=(x0+1)%S,y1=(y0+1)%S,tx=x-x0,ty=y-y0;
  const a=A[y0*S+x0],b=A[y0*S+x1],c=A[y1*S+x0],d=A[y1*S+x1];return(a+(b-a)*tx)*(1-ty)+(c+(d-c)*tx)*ty}

// ---------- kinds ----------
// each returns {h: height 0..1, a: sRGB rgb 0..1 (3 per px), r: roughness 0..1, k: normal strength, ao: AO strength (0 = no aoMap), aoR: cavity blur radius (fraction of S)}
const TAU=Math.PI*2;
function col(a,i,r,g,b){a[i*3]=r;a[i*3+1]=g;a[i*3+2]=b}
const K={
grass:{scale:2,mode:'colour',gen(S){const N=S*S,patch=norm(fbm(S,3,3,4,.55,11)),blade=norm(fbm(S,64,64,2,.45,12)),clump=norm(fbm(S,16,16,2,.5,13)),
    h=new Float32Array(N),a=new Float32Array(N*3),r=new Float32Array(N);
    for(let i=0;i<N;i++){const p=patch[i],b=blade[i],c=clump[i];h[i]=.5*b+.3*c+.2*p;
      const t=.35+.45*p+.2*c,l=.86+.2*b;
      // cool deep green-ish in hollows -> warm buttery tips
      col(a,i,(.80+.2*t)*l,(.88+.12*t)*l,(.74+.12*t)*l);r[i]=.93-.12*b}
    return{h,a,r,k:1.6,ao:.35,aoR:.01}}},
sand:{scale:2,mode:'colour',gen(S){const N=S*S,w=fbm(S,3,3,3,.5,21),fine=norm(fbm(S,48,48,2,.5,22)),grain=vnoise(S,S/2,S/2,23),soft=norm(fbm(S,4,4,3,.5,24)),
    h=new Float32Array(N),a=new Float32Array(N*3),r=new Float32Array(N);
    for(let y=0;y<S;y++)for(let x=0;x<S;x++){const i=y*S+x,rip=.5+.5*Math.sin(TAU*(5*y/S+1*x/S+1.6*w[i])),g=grain[i];
      h[i]=.35*rip+.25*fine[i]+.2*soft[i]+.2*g;
      const l=.93+.06*soft[i]+.05*rip+(g>.93?.05:g<.07?-.07:0);col(a,i,l*1.0,l*.97,l*.90);r[i]=.9-.05*rip}
    return{h,a,r,k:1.2,ao:.2,aoR:.01}}},
rock:{scale:1.5,mode:'detail',gen(S){const N=S*S,f=norm(fbm(S,3,3,5,.55,31)),rn=fbm(S,6,6,3,.5,34),vr=voronoi(S,4,4,32,.9),mask=norm(fbm(S,3,3,2,.5,35)),fine=fbm(S,32,32,2,.5,33),
    h=new Float32Array(N),a=new Float32Array(N*3),r=new Float32Array(N);
    for(let i=0;i<N;i++){const rid=1-Math.abs(2*rn[i]-1),cr=1-(1-sstep(0,S*.012,vr.f2[i]-vr.f1[i]))*sstep(.45,.7,mask[i]),v=f[i];
      h[i]=(.55*v+.3*rid*rid+.15*fine[i])*(.8+.2*cr);
      const l=.82+.1*v+.08*rid+.06*fine[i]-(1-cr)*.12;col(a,i,l*1.01,l,l*.98);r[i]=.9-.22*v*v}
    return{h,a,r,k:2.4,ao:.6,aoR:.012}}},
dirt:{scale:2,mode:'colour',gen(S){const N=S*S,f=norm(fbm(S,4,4,4,.5,41)),pv=voronoi(S,20,20,42,.8),fine=fbm(S,48,48,2,.5,43),damp=norm(fbm(S,2,2,3,.5,44)),
    h=new Float32Array(N),a=new Float32Array(N*3),r=new Float32Array(N),cw=S/20;
    for(let i=0;i<N;i++){const pr=pv.rnd[pv.id[i]],peb=pr>.78?sstep(cw*(.18+.15*pr),cw*.05,pv.f1[i]):0;
      h[i]=.5*f[i]+.25*fine[i]+.22*peb;const d=sstep(.55,.85,damp[i]);
      let l=.88+.07*f[i]+.06*fine[i]-.05*d;if(peb>0)l+=(pr>.9?.1:-.04)*peb;col(a,i,l,l*.96,l*.90);r[i]=.93-.2*peb-.12*d}
    return{h,a,r,k:1.5,ao:.5,aoR:.008}}},
cobble:{scale:1.5,mode:'detail',gen(S){const N=S*S,v=voronoi(S,5,5,51,.75),f=fbm(S,8,8,3,.5,52),spot=norm(fbm(S,24,24,2,.5,53)),
    h=new Float32Array(N),a=new Float32Array(N*3),r=new Float32Array(N),cs=S/5;
    for(let i=0;i<N;i++){const e=v.f2[i]-v.f1[i],rn=v.rnd[v.id[i]],st=sstep(cs*.03,cs*.2,e),dome=Math.sqrt(st);
      h[i]=dome*(.75+.2*rn)+.08*f[i]*st;
      const l=st>.02?(.84+.14*rn+.05*spot[i]-.04*(1-st)):.62,w=(rn-.5)*.06;col(a,i,l*(1+w),l,l*(1-w*.6));
      r[i]=.95-.3*st*(.6+.4*spot[i])}
    return{h,a,r,k:2.6,ao:.85,aoR:.02}}},
wood_plank:{scale:1,mode:'detail',gen(S){const N=S*S,rows=4,rh=S/rows,R=rng(61),grain=fbm(S,2,40,3,.5,62),warp=fbm(S,2,4,2,.5,63),fine=vnoise(S,8,S/2,64),
    h=new Float32Array(N),a=new Float32Array(N*3),r=new Float32Array(N),J=[],T=[];
    for(let k=0;k<rows;k++){J.push([R()*S,R()*S]);T.push([R(),R()])}
    for(let y=0;y<S;y++){const row=Math.floor(y/rh),ly=y-row*rh,ey=Math.min(ly,rh-1-ly);const j=J[row];
      for(let x=0;x<S;x++){const i=y*S+x;
        // which plank along the row (two joints per row) and distance to nearest joint
        let d0=Math.abs(x-j[0]),d1=Math.abs(x-j[1]);d0=Math.min(d0,S-d0);d1=Math.min(d1,S-d1);
        const lo=Math.min(j[0],j[1]),hi=Math.max(j[0],j[1]),seg=(x>=lo&&x<hi)?0:1,tn=T[row][seg];
        const e=Math.min(ey,d0,d1),gap=sstep(0,S*.012,e),bev=sstep(0,S*.03,e);
        const rings=.5+.5*Math.sin(TAU*(3*y/S+tn*5+2.2*warp[i]+.6*grain[i])),g=grain[i];
        h[i]=gap*(.7+.15*bev+.1*g+.05*fine[i]);
        const l=gap>.5?(.86+.1*tn+.08*g-.07*rings*rings+.03*fine[i]):.55+.3*gap;col(a,i,l,l*.985,l*.96);
        r[i]=.62+.12*rings+.08*(1-gap)+.05*fine[i]}}
    return{h,a,r,k:1.6,ao:.6,aoR:.008}}},
wood_grain:{scale:.6,mode:'detail',gen(S){const N=S*S,warp=fbm(S,1,3,3,.5,71),streak=norm(fbm(S,2,96,3,.55,72)),fine=vnoise(S,4,S/2,73),
    h=new Float32Array(N),a=new Float32Array(N*3),r=new Float32Array(N);
    for(let y=0;y<S;y++)for(let x=0;x<S;x++){const i=y*S+x,t=7*y/S+.9*warp[i]+.08*streak[i],fr=t-Math.floor(t),ring=Math.pow(1-Math.min(fr,1-fr)*2,6);
      h[i]=.35*(1-ring)+.45*streak[i]+.2*fine[i];const l=.9-.12*ring+.1*(streak[i]-.5)+.03*fine[i];col(a,i,l,l*.985,l*.955);r[i]=.55+.15*ring+.06*fine[i]}
    return{h,a,r,k:.9,ao:0,aoR:.01}}},
bark:{scale:.8,mode:'detail',gen(S){const N=S*S,w=fbm(S,3,2,3,.5,81),rid=new Float32Array(N),n1=fbm(S,10,2,3,.55,82),n2=fbm(S,20,6,2,.5,83),fine=fbm(S,32,32,2,.5,84),
    h=new Float32Array(N),a=new Float32Array(N*3),r=new Float32Array(N);
    for(let y=0;y<S;y++)for(let x=0;x<S;x++){const i=y*S+x,v=samp(S,n1,x+S*.08*(w[i]-.5)*2,y);rid[i]=1-Math.abs(2*v-1)}
    norm(rid);
    for(let i=0;i<N;i++){const q=Math.pow(rid[i],1.5);h[i]=.7*q+.18*n2[i]+.12*fine[i];const l=.68+.3*q+.05*fine[i];col(a,i,l,l*.97,l*.93);r[i]=.95-.1*q}
    return{h,a,r,k:2.4,ao:.75,aoR:.012}}},
roof_tile:{scale:1,mode:'detail',gen(S){const N=S*S,rows=6,cols=5,rh=S/rows,cw=S/cols,R=rng(91),tv=new Float32Array(rows*cols),f=fbm(S,16,16,2,.5,92);
    for(let k=0;k<tv.length;k++)tv[k]=R();
    const h=new Float32Array(N),a=new Float32Array(N*3),r=new Float32Array(N);
    for(let y=0;y<S;y++){const row=Math.floor(y/rh),ly=(y-row*rh)/rh,off=(row&1)?cw/2:0;
      for(let x=0;x<S;x++){const i=y*S+x,xx=(x+off)%S,c=Math.floor(xx/cw),lx=(xx-c*cw)/cw,u=2*lx-1,rn=tv[row*cols+c];
        // scalloped bottom edge: tile ends at ly = 1 - .28*u^2 ; below it we see the next tile's top (in shadow)
        const edge=1-.28*u*u,ins=sstep(edge,edge-.06,ly),side=sstep(0,.05,1-Math.abs(u));
        const body=ins*side,th=.35+.6*ly;
        h[i]=body*(th+.05*f[i])+(1-body)*(.15*ly);
        const l=body>.5?(.82+.12*rn+.05*f[i]+.06*ly):.6;col(a,i,l,l*.99,l*.97);r[i]=.55+.15*(1-body)+.08*f[i]}}
    return{h,a,r,k:2.2,ao:.7,aoR:.02}}},
brick:{scale:1,mode:'detail',gen(S){const N=S*S,rows=8,cols=4,rh=S/rows,cw=S/cols,R=rng(101),tv=new Float32Array(rows*cols),f=fbm(S,16,16,3,.5,102),sp=norm(fbm(S,48,48,2,.5,103));
    for(let k=0;k<tv.length;k++)tv[k]=R();
    const h=new Float32Array(N),a=new Float32Array(N*3),r=new Float32Array(N),m=rh*.11;
    for(let y=0;y<S;y++){const row=Math.floor(y/rh),ly=y-row*rh,off=(row&1)?cw/2:0,ey=Math.min(ly,rh-ly);
      for(let x=0;x<S;x++){const i=y*S+x,xx=(x+off)%S,c=Math.floor(xx/cw),lx=xx-c*cw,ex=Math.min(lx,cw-lx),e=Math.min(ex,ey),rn=tv[row*cols+c];
        const b=sstep(m*.5,m*1.6,e);h[i]=b*(.8+.08*f[i]+.05*rn)+(1-b)*(.12*sp[i]);
        const l=b>.5?(.8+.14*rn+.06*f[i]-.05*(sp[i]>.8?1:0)):.98;col(a,i,l,l*.98,l*.96);r[i]=b>.5?.78+.1*f[i]:.95}}
    return{h,a,r,k:2.2,ao:.7,aoR:.012}}},
stone_wall:{scale:1.5,mode:'detail',gen(S){const N=S*S,v=voronoi(S,3,6,111,.6),f=fbm(S,8,8,4,.5,112),fine=fbm(S,32,32,2,.5,113),
    h=new Float32Array(N),a=new Float32Array(N*3),r=new Float32Array(N),cs=S/6;
    for(let i=0;i<N;i++){const e=v.f2[i]-v.f1[i],rn=v.rnd[v.id[i]],st=sstep(cs*.04,cs*.3,e);
      h[i]=Math.sqrt(st)*(.7+.2*rn)+.12*f[i]*st+.04*fine[i];
      const l=st>.03?(.78+.16*rn+.06*f[i]):.6+.08*fine[i],w=(rn-.5)*.07;col(a,i,l*(1+w),l,l*(1-w));r[i]=.93-.2*st*f[i]}
    return{h,a,r,k:2.4,ao:.8,aoR:.02}}},
plaster:{scale:1.5,mode:'detail',gen(S){const N=S*S,f=norm(fbm(S,4,4,5,.5,121)),tr=fbm(S,3,8,2,.5,122),fine=vnoise(S,S/4,S/4,123),
    h=new Float32Array(N),a=new Float32Array(N*3),r=new Float32Array(N);
    for(let i=0;i<N;i++){const sw=sstep(.45,.6,tr[i]);h[i]=.5*f[i]+.3*sw+.2*fine[i];const l=.95+.04*f[i]+.02*fine[i];col(a,i,l,l,l*.99);r[i]=.86-.08*sw}
    return{h,a,r,k:.55,ao:0,aoR:.01}}},
fabric:{scale:.25,mode:'detail',gen(S){const N=S*S,T=48,fz=fbm(S,64,64,2,.5,131),sl=fbm(S,4,48,2,.5,132),
    h=new Float32Array(N),a=new Float32Array(N*3),r=new Float32Array(N);
    for(let y=0;y<S;y++)for(let x=0;x<S;x++){const i=y*S+x,u=x*T/S,v=y*T/S,cu=Math.floor(u),cv=Math.floor(v),fu=u-cu,fv=v-cv;
      // plain weave: warp thread over weft on checkerboard cells
      const over=((cu+cv)&1)===0,tw=Math.sin(Math.PI*fu),tf=Math.sin(Math.PI*fv);
      const hw=tw*(over?1:.55)*(.8+.2*Math.sin(Math.PI*fv)),hf=tf*(over?.55:1)*(.8+.2*Math.sin(Math.PI*fu));
      const t=Math.max(hw,hf);h[i]=.8*t+.2*fz[i];const l=.84+.12*t+.04*sl[i]+.03*fz[i];col(a,i,l,l,l);r[i]=.92+.06*(1-t)}
    return{h,a,r,k:1.1,ao:.3,aoR:.004}}},
metal_brushed:{scale:.5,mode:'detail',gen(S){const N=S*S,st=fbm(S,2,S/4,3,.6,141),big=norm(fbm(S,2,6,3,.5,142)),
    h=new Float32Array(N),a=new Float32Array(N*3),r=new Float32Array(N);norm(st);
    for(let i=0;i<N;i++){h[i]=.8*st[i]+.2*big[i];const l=.9+.08*st[i]+.02*big[i];col(a,i,l,l,l);r[i]=.28+.14*st[i]+.08*big[i]}
    return{h,a,r,k:.35,ao:0,aoR:.01}}},
water:{scale:3,mode:'normal',gen(S){const N=S*S,R=rng(151),h=new Float32Array(N),f=fbm(S,6,6,3,.5,152),W=[];
    for(let k=0;k<9;k++){const kx=Math.round((R()*2-1)*6),ky=Math.round((R()*2-1)*6)||1,m=Math.hypot(kx,ky);W.push([kx,ky,R()*TAU,1/m])}
    // sin(ax+by+p) = sin(ax)cos(by+p)+cos(ax)sin(by+p): per-wave row/column tables instead of S*S*9 sin() calls
    for(const w of W){const sx=new Float32Array(S),cx=new Float32Array(S),sy=new Float32Array(S),cy=new Float32Array(S);
      for(let i=0;i<S;i++){const ax=TAU*w[0]*i/S,ay=TAU*w[1]*i/S+w[2];sx[i]=Math.sin(ax)*w[3]*.5;cx[i]=Math.cos(ax)*w[3]*.5;sy[i]=Math.sin(ay);cy[i]=Math.cos(ay)}
      for(let y=0;y<S;y++){const o=y*S,c=cy[y],sn=sy[y];for(let x=0;x<S;x++)h[o+x]+=sx[x]*c+cx[x]*sn}}
    for(let i=0;i<N;i++)h[i]+=f[i]*.6;
    norm(h);return{h,a:null,r:null,k:1.6,ao:0,aoR:.01}}},
leaf:{scale:.5,mode:'detail',gen(S){const N=S*S,n=6,cw=S/n,R=rng(161),L=n*n,CX=new Float32Array(L),CY=new Float32Array(L),CA=new Float32Array(L),SA=new Float32Array(L),PR=new Float32Array(L),f=fbm(S,16,16,2,.5,162),
    h=new Float32Array(N),a=new Float32Array(N*3),r=new Float32Array(N),HL=cw*.9,HW=cw*.46;
    for(let j=0;j<n;j++)for(let i=0;i<n;i++){const k=j*n+i,an=-Math.PI/2+(R()-.5)*1.4;CX[k]=(i+.5+(R()-.5)*.5)*cw;CY[k]=(j+.5+(R()-.5)*.5)*cw;CA[k]=Math.cos(an);SA[k]=Math.sin(an);PR[k]=R()}
    // overlapping pointed leaves: for each pixel the highest-priority leaf covering it wins
    for(let y=0;y<S;y++){const cj=Math.floor(y/cw);for(let x=0;x<S;x++){const ci=Math.floor(x/cw);let best=-1,bu=0,bv=0,bw=1;
      for(let dj=-1;dj<=1;dj++){const jj=cj+dj,wj=(jj+n)%n,oy=(jj-wj)*cw;for(let di=-1;di<=1;di++){const ii=ci+di,wi=(ii+n)%n,k=wj*n+wi;
        if(best>=0&&PR[k]<=PR[best])continue;const dx=x-(CX[k]+(ii-wi)*cw),dy=y-(CY[k]+oy);if(dx*dx+dy*dy>HL*HL)continue;const v=(dx*CA[k]+dy*SA[k])/HL,u=(-dx*SA[k]+dy*CA[k])/HW;
        if(v<-1||v>1)continue;const q2=1-v*v,sq=Math.sqrt(q2),w=sq*Math.sqrt(sq)*(v>0?1-.35*v:1);if(Math.abs(u)<w){best=k;bu=u;bv=v;bw=w}}}
      const i=y*S+x;if(best<0){h[i]=.0;col(a,i,.55,.55,.55);r[i]=.9;continue}
      const q=bu/bw,dome=Math.sqrt(1-q*q),rib=sstep(.12,0,Math.abs(q)),pr=PR[best];
      h[i]=.25+.45*pr+.2*dome-.04*rib+.03*f[i];const l=.8+.14*pr+.05*dome+.07*rib-.08*(1-dome)*(1-dome)+.03*f[i];col(a,i,l*.99,l,l*.97);r[i]=.5+.15*(1-dome)+.05*f[i]}}
    return{h,a,r,k:1.6,ao:.7,aoR:.015}}},
snow:{scale:2,mode:'colour',gen(S){const N=S*S,f=norm(fbm(S,3,3,5,.5,171)),fine=fbm(S,24,24,2,.5,172),sp=vnoise(S,S/2,S/2,173),
    h=new Float32Array(N),a=new Float32Array(N*3),r=new Float32Array(N);
    for(let i=0;i<N;i++){const v=f[i];h[i]=.8*v+.2*fine[i];const l=.9+.1*v;col(a,i,l*(.95+.05*v),l*(.97+.03*v),l);
      r[i]=sp[i]>.96?.25:.72+.08*fine[i]}  // a few glints
    return{h,a,r,k:.9,ao:.35,aoR:.02}}}
};

// ---------- set builder ----------
let SIZE=0;const cache={},made=[],stats={ms:{},total:0};
function size(){if(!SIZE){let low=false;try{low=!!(typeof LOW!=='undefined'?LOW:window.LOW)}catch(e){low=!!window.LOW}SIZE=low?256:512}return SIZE}
function maxAniso(){try{const r=typeof renderer!=='undefined'?renderer:window.renderer;return r?Math.min(4,r.capabilities.getMaxAnisotropy()):1}catch(e){return 1}}
function tex(data,S,srgb){const t=new THREE.DataTexture(data,S,S,THREE.RGBAFormat,THREE.UnsignedByteType,THREE.UVMapping,THREE.RepeatWrapping,THREE.RepeatWrapping,THREE.LinearFilter,THREE.LinearMipmapLinearFilter,maxAniso());
  t.generateMipmaps=true;t.flipY=false;t.encoding=srgb?THREE.sRGBEncoding:THREE.LinearEncoding;t.needsUpdate=true;made.push(t);return t}
function s2l(c){return c<=.04045?c/12.92:Math.pow((c+.055)/1.055,2.4)}
function build(kind){const def=K[kind],S=size(),N=S*S,t0=performance.now(),g=def.gen(S),h=g.h;
  // normal map: wrap-aware Sobel; strength scaled with resolution so 256 and 512 look alike
  const nd=new Uint8Array(N*4),k=g.k*S/256/8,XM=new Int32Array(S),XP=new Int32Array(S);
  for(let x=0;x<S;x++){XM[x]=(x-1+S)%S;XP[x]=(x+1)%S}
  for(let y=0;y<S;y++){const ym=XM[y]*S,y0=y*S,yp=XP[y]*S;
    for(let x=0;x<S;x++){const xm=XM[x],xp=XP[x],a=h[ym+xm],b=h[ym+x],c=h[ym+xp],d=h[y0+xm],e=h[y0+xp],f=h[yp+xm],gg=h[yp+x],hh=h[yp+xp];
      // DataTexture flipY=false: row 0 is v=0, so +y in the array is +v
      const nx=-((c+2*e+hh)-(a+2*d+f))*k,ny=-((f+2*gg+hh)-(a+2*b+c))*k,il=127.5/Math.sqrt(nx*nx+ny*ny+1),o=(y0+x)<<2;
      nd[o]=nx*il+128;nd[o+1]=ny*il+128;nd[o+2]=il+128;nd[o+3]=255}}
  const out={map:null,normalMap:tex(nd,S,false),roughnessMap:null,aoMap:null,tint:new THREE.Color(1,1,1),scale:def.scale,mode:def.mode,roughness:null,ms:0};
  if(g.r){const od=new Uint8Array(N*4);let ao=null;
    if(g.ao>0){const b=blur(S,h,Math.max(1,Math.round(g.aoR*S)));ao=new Float32Array(N);
      let mx=1e-6;for(let i=0;i<N;i++){const c=b[i]-h[i];ao[i]=c>0?c:0;if(ao[i]>mx)mx=ao[i]}
      const q=g.ao/Math.max(mx,.08);for(let i=0;i<N;i++)ao[i]=1-clamp01(ao[i]*q)*.85}
    let rs=0;for(let i=0;i<N;i++){const o=i*4,rr=clamp01(g.r[i]);rs+=rr;od[o]=ao?ao[i]*255+.5:255;od[o+1]=rr*255+.5;od[o+2]=0;od[o+3]=255}
    out.roughnessMap=tex(od,S,false);out.roughness=rs/N;if(ao)out.aoMap=out.roughnessMap}
  if(g.a){const cd=new Uint8Array(N*4),a=g.a,L=new Float32Array(256);for(let i=0;i<256;i++)L[i]=s2l(i/255);let sr=0,sg=0,sb=0;
    for(let i=0;i<N;i++){const o=i*4,j=i*3;let r=a[j]*255+.5|0,gg=a[j+1]*255+.5|0,b=a[j+2]*255+.5|0;r=r<0?0:r>255?255:r;gg=gg<0?0:gg>255?255:gg;b=b<0?0:b>255?255:b;cd[o]=r;cd[o+1]=gg;cd[o+2]=b;cd[o+3]=255;sr+=L[r];sg+=L[gg];sb+=L[b]}
    out.map=tex(cd,S,true);out.tint.setRGB(sr/N,sg/N,sb/N)}
  out.ms=performance.now()-t0;stats.ms[kind]=out.ms;stats.total+=out.ms;return out}

const API=window.MWPBR_TEX={
  get size(){return size()},
  kinds:Object.keys(K),
  stats,
  get(kind){if(!K[kind])return null;return cache[kind]||(cache[kind]=build(kind))},
  // generate a list of kinds one per idle slice (avoids one big hitch when PBR is first switched on); resolves when done
  warm(list){list=(list||this.kinds).filter(k=>K[k]&&!cache[k]);const self=this;
    return new Promise(res=>{(function step(){if(!list.length)return res();self.get(list.shift());setTimeout(step,0)})()})},
  // GPU bytes of all textures generated so far (RGBA8, full mip chain)
  bytes(){let b=0;for(const t of made)b+=t.image.width*t.image.height*4*4/3;return Math.round(b)},
  // frees GPU memory but keeps the generated data, so the next use just re-uploads (used when PBR is switched off)
  release(){for(const t of made)t.dispose()},
  dispose(){for(const t of made)t.dispose();made.length=0;for(const k in cache)delete cache[k];stats.ms={};stats.total=0}
};
// when PBR is switched off, let the GPU copies go (mat.js restores the original materials first: higher order runs first on off)
try{if(window.MWPBR)MWPBR.register({name:'tex',order:-10,global(on){if(!on)API.release()}})}catch(e){}
})();
