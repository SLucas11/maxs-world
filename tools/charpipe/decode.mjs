// usage: node decode.mjs <in.glb> <outdir>  -> outdir/{pos,nor,uv}.bin (f32) idx.bin (u32) img<i>.<ext> meta.json
import fs from 'fs';import path from 'path';import {fileURLToPath} from 'url';
const here=path.dirname(fileURLToPath(import.meta.url));
const {MeshoptDecoder}=await import(path.join(here,'../mo/js/meshopt_decoder.mjs'));await MeshoptDecoder.ready;
const [inp,out]=process.argv.slice(2);fs.mkdirSync(out,{recursive:true});
const f=fs.readFileSync(inp);const jl=f.readUInt32LE(12);const j=JSON.parse(f.slice(20,20+jl).toString());
const bin=f.slice(20+jl+8);
const views=j.bufferViews.map(bv=>{const e=bv.extensions&&bv.extensions.EXT_meshopt_compression;
  if(!e)return bin.slice(bv.byteOffset||0,(bv.byteOffset||0)+bv.byteLength);
  const src=new Uint8Array(bin.buffer,bin.byteOffset+(e.byteOffset||0),e.byteLength),o=new Uint8Array(e.count*e.byteStride);
  MeshoptDecoder.decodeGltfBuffer(o,e.count,e.byteStride,src,e.mode,e.filter||'NONE');return Buffer.from(o.buffer)});
const CT={5120:Int8Array,5121:Uint8Array,5122:Int16Array,5123:Uint16Array,5125:Uint32Array,5126:Float32Array},NC={SCALAR:1,VEC2:2,VEC3:3,VEC4:4};
function acc(i){const a=j.accessors[i],bv=j.bufferViews[a.bufferView],v=views[a.bufferView],T=CT[a.componentType],n=NC[a.type],stride=(bv.byteStride||n*T.BYTES_PER_ELEMENT)/T.BYTES_PER_ELEMENT;
  const src=new T(v.buffer,v.byteOffset+(a.byteOffset||0),Math.floor((v.byteLength-(a.byteOffset||0))/T.BYTES_PER_ELEMENT)),o=new Float32Array(a.count*n);
  const norm=a.normalized?(T===Int16Array?1/32767:T===Uint16Array?1/65535:T===Int8Array?1/127:T===Uint8Array?1/255:1):1;
  for(let k=0;k<a.count;k++)for(let c=0;c<n;c++){let x=src[k*stride+c]*norm;if(a.normalized&&x<-1)x=-1;o[k*n+c]=x}return o}
// node transforms (Tripo: single node, usually identity; apply matrix/TRS of the mesh node if present)
function nodeMat(nd){if(nd.matrix)return nd.matrix;const t=nd.translation||[0,0,0],r=nd.rotation||[0,0,0,1],s=nd.scale||[1,1,1];const [x,y,z,w]=r;
  return [(1-2*(y*y+z*z))*s[0],2*(x*y+z*w)*s[0],2*(x*z-y*w)*s[0],0, 2*(x*y-z*w)*s[1],(1-2*(x*x+z*z))*s[1],2*(y*z+x*w)*s[1],0, 2*(x*z+y*w)*s[2],2*(y*z-x*w)*s[2],(1-2*(x*x+y*y))*s[2],0, t[0],t[1],t[2],1]}
const P=[],N=[],U=[],I=[];let base=0;const meta={images:[],prims:[]};
j.nodes.forEach(nd=>{if(nd.mesh===undefined)return;const M=nodeMat(nd);j.meshes[nd.mesh].primitives.forEach(p=>{
  const pos=acc(p.attributes.POSITION),nor=p.attributes.NORMAL!==undefined?acc(p.attributes.NORMAL):new Float32Array(pos.length),uv=acc(p.attributes.TEXCOORD_0);
  for(let k=0;k<pos.length;k+=3){const x=pos[k],y=pos[k+1],z=pos[k+2];pos[k]=M[0]*x+M[4]*y+M[8]*z+M[12];pos[k+1]=M[1]*x+M[5]*y+M[9]*z+M[13];pos[k+2]=M[2]*x+M[6]*y+M[10]*z+M[14];
    const a=nor[k],b=nor[k+1],c=nor[k+2];nor[k]=M[0]*a+M[4]*b+M[8]*c;nor[k+1]=M[1]*a+M[5]*b+M[9]*c;nor[k+2]=M[2]*a+M[6]*b+M[10]*c}
  const ia=j.accessors[p.indices],iv=views[ia.bufferView],IT=CT[ia.componentType];const idx=new IT(iv.buffer,iv.byteOffset+(ia.byteOffset||0),ia.count);
  P.push(pos);N.push(nor);U.push(uv);const o=new Uint32Array(idx.length);for(let k=0;k<idx.length;k++)o[k]=idx[k]+base;I.push(o);base+=pos.length/3;meta.prims.push({material:p.material,verts:pos.length/3})})});
if(meta.prims.length>1)console.warn('WARNING: '+meta.prims.length+' primitives merged; only material of the first is used for textures');
const cat=(a,T)=>{const n=a.reduce((s,x)=>s+x.length,0),o=new T(n);let k=0;a.forEach(x=>{o.set(x,k);k+=x.length});return o};
fs.writeFileSync(out+'/pos.bin',cat(P,Float32Array));fs.writeFileSync(out+'/nor.bin',cat(N,Float32Array));fs.writeFileSync(out+'/uv.bin',cat(U,Float32Array));fs.writeFileSync(out+'/idx.bin',cat(I,Uint32Array));
const mat=j.materials&&j.materials[j.meshes[j.nodes.find(n=>n.mesh!==undefined).mesh].primitives[0].material]||{};
const texImg=t=>t===undefined?null:j.textures[t.index].source;
const roles={col:texImg(mat.pbrMetallicRoughness&&mat.pbrMetallicRoughness.baseColorTexture),mr:texImg(mat.pbrMetallicRoughness&&mat.pbrMetallicRoughness.metallicRoughnessTexture),nrm:texImg(mat.normalTexture)};
(j.images||[]).forEach((im,i)=>{const fn='img'+i+(im.mimeType==='image/png'?'.png':'.jpg');fs.writeFileSync(out+'/'+fn,views[im.bufferView]);meta.images.push(fn)});
for(const k in roles)meta[k]=roles[k]===null?null:meta.images[roles[k]];
fs.writeFileSync(out+'/meta.json',JSON.stringify(meta));console.log('decoded verts',base,'tris',I.reduce((s,x)=>s+x.length,0)/3,JSON.stringify(roles));
