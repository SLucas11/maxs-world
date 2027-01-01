// usage: node simp.mjs <workdir> <inTag|''> <outTag> <targetTris>   reads <in>pos.bin etc, writes <out>_pos.bin...
import fs from 'fs';import path from 'path';import {fileURLToPath} from 'url';
const here=path.dirname(fileURLToPath(import.meta.url));
const {MeshoptSimplifier:S}=await import(path.join(here,'../mo/js/meshopt_simplifier.js'));await S.ready;
const [d,tin,tout,tg]=process.argv.slice(2);const rd=(f,T)=>{const b=fs.readFileSync(path.join(d,tin+f));return new T(b.buffer,b.byteOffset,b.byteLength/T.BYTES_PER_ELEMENT)};
const pos=rd('pos.bin',Float32Array),nor=rd('nor.bin',Float32Array),uv=rd('uv.bin',Float32Array),idx=rd('idx.bin',Uint32Array);
const target=+tg;const t0=Date.now();const nv=pos.length/3;
const attrs=new Float32Array(nv*5);for(let i=0;i<nv;i++){attrs[i*5]=uv[i*2];attrs[i*5+1]=uv[i*2+1];attrs[i*5+2]=nor[i*3];attrs[i*5+3]=nor[i*3+1];attrs[i*5+4]=nor[i*3+2]}
let res=S.simplifyWithAttributes?S.simplifyWithAttributes(idx,pos,3,attrs,5,[.5,.5,.05,.05,.05],null,target*3,0.02,[]):S.simplify(idx,pos,3,target*3,0.02,[]);
let out=res[0];
if(out.length/3>target*1.15){console.warn('simplify stalled at',out.length/3,'- retrying with larger error / sloppy');res=S.simplifyWithAttributes?S.simplifyWithAttributes(idx,pos,3,attrs,5,[.5,.5,.05,.05,.05],null,target*3,0.2,[]):S.simplify(idx,pos,3,target*3,0.2,[]);out=res[0]}
const map=new Int32Array(nv).fill(-1);let n=0;const P=[],N=[],U=[],I=new Uint32Array(out.length);
for(let k=0;k<out.length;k++){const v=out[k];if(map[v]<0){map[v]=n++;P.push(pos[v*3],pos[v*3+1],pos[v*3+2]);N.push(nor[v*3],nor[v*3+1],nor[v*3+2]);U.push(uv[v*2],uv[v*2+1])}I[k]=map[v]}
const w=(f,a)=>fs.writeFileSync(path.join(d,tout+'_'+f),Buffer.from(a.buffer));
w('pos.bin',new Float32Array(P));w('nor.bin',new Float32Array(N));w('uv.bin',new Float32Array(U));w('idx.bin',I);
console.log('simplified',idx.length/3,'->',out.length/3,'tris,',n,'verts, err',res[1].toFixed(5),Date.now()-t0,'ms');
