// ===== Max's World PBR MOCK: core =====
// Loaded BEFORE the game script. Three jobs:
//  1) sandbox saves: the mock can READ your real island but only ever WRITES under a "pbrmock:" prefix
//  2) module registry: tex.js / light.js / mat.js register here; core walks the scene and hands each material to them
//  3) on-screen panel: PBR on/off, feature switches, live FPS / draw calls / memory
(function(){
'use strict';
// ---------- 1) save sandbox ----------
const PFX='pbrmock:',SP=Storage.prototype,_g=SP.getItem,_s=SP.setItem,_r=SP.removeItem;
SP.getItem=function(k){if(this!==window.localStorage)return _g.call(this,k);const v=_g.call(this,PFX+k);return v!==null?v:_g.call(this,k)};
SP.setItem=function(k,v){if(this!==window.localStorage)return _s.call(this,k,v);return _s.call(this,PFX+k,v)};
SP.removeItem=function(k){if(this!==window.localStorage)return _r.call(this,k);return _r.call(this,PFX+k)};

// ---------- 2) registry ----------
// A module is {name, order, init(), global(on), mat(material, mesh, on), geo(geometry, mesh, on)} - all optional except name.
// mat()/geo() are called once per material/geometry when PBR switches on (and for anything new that appears later),
// and once more with on=false when PBR switches off. Modules must restore exactly what they changed.
const Q=new URLSearchParams(location.search);
const MWPBR=window.MWPBR={
  mods:[],on:false,ready:false,
  feat:{maps:Q.get('maps')!=='0',env:Q.get('env')!=='0',tone:Q.get('tone')!=='0'}, // modules read these
  touchedM:new Set(),touchedG:new Set(),log:[],
  register(m){this.mods.push(m);this.mods.sort((a,b)=>(a.order||0)-(b.order||0));if(this.ready&&m.init)try{m.init()}catch(e){this.err(m.name+' init',e)}},
  err(where,e){const s=where+': '+(e&&e.message||e);this.log.push(s);console.warn('[PBR]',s,e)},
  scenes(){const a=[];try{a.push(scene)}catch(e){}try{a.push(sceneIn)}catch(e){}return a},
  // hand every not-yet-seen material/geometry in the scenes to the modules
  sweep(){if(!this.on)return;const M=this.touchedM,G=this.touchedG,mods=this.mods;let n=0;
    for(const sc of this.scenes())sc.traverse(o=>{if(!(o.isMesh||o.isInstancedMesh||o.isSkinnedMesh))return;
      const g=o.geometry;if(g&&!G.has(g)){G.add(g);for(const m of mods)if(m.geo)try{m.geo(g,o,true)}catch(e){this.err(m.name+' geo',e)}}
      const ms=Array.isArray(o.material)?o.material:[o.material];
      for(const mt of ms){if(!mt||M.has(mt))continue;M.add(mt);n++;for(const m of mods)if(m.mat)try{m.mat(mt,o,true)}catch(e){this.err(m.name+' mat',e)}mt.needsUpdate=true}});
    if(n)this.dirty();return n},
  dirty(){try{SHF=0;renderer.shadowMap.needsUpdate=true}catch(e){}},
  set(on){on=!!on;if(on===this.on||!this.ready)return;const t0=performance.now();
    if(on){this.on=true;for(const m of this.mods)if(m.global)try{m.global(true)}catch(e){this.err(m.name+' global',e)}this.sweep()}
    else{this.on=false;const rev=this.mods.slice().reverse();
      for(const mt of this.touchedM){for(const m of rev)if(m.mat)try{m.mat(mt,null,false)}catch(e){this.err(m.name+' unmat',e)}mt.needsUpdate=true}
      for(const g of this.touchedG)for(const m of rev)if(m.geo)try{m.geo(g,null,false)}catch(e){this.err(m.name+' ungeo',e)}
      this.touchedM.clear();this.touchedG.clear();for(const m of rev)if(m.global)try{m.global(false)}catch(e){this.err(m.name+' unglobal',e)}}
    this.dirty();[300,900,2000,4000].forEach(ms=>setTimeout(()=>this.dirty(),ms));   // shaders finish compiling over the next frames: redraw shadows a few times
    this.lastSwitchMs=performance.now()-t0;try{localStorage.setItem('pbr.on',on?'1':'0')}catch(e){}ui()},
  // re-apply after a feature switch changes
  refresh(){if(!this.on)return;this.set(false);this.set(true)}
};

// ---------- 3) panel + stats ----------
let box,stat;const fr=[];let last=0;
function ui(){if(!box)return;box.querySelector('#pbrBtn').textContent=MWPBR.on?'PBR: ON':'PBR: OFF';box.querySelector('#pbrBtn').style.background=MWPBR.on?'#2fbf71':'#777';
  ['maps','env','tone'].forEach(k=>{const b=box.querySelector('[data-f='+k+']');b.style.opacity=MWPBR.feat[k]?1:.4})}
function mkUI(){box=document.createElement('div');box.id='pbrPanel';
  box.style.cssText='position:fixed;left:max(8px,env(safe-area-inset-left));bottom:max(8px,env(safe-area-inset-bottom));z-index:99999;font:600 11px/1.35 system-ui,sans-serif;color:#fff;background:rgba(10,20,40,.72);border-radius:12px;padding:6px 8px;max-width:230px;pointer-events:auto;user-select:none';
  box.innerHTML='<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap"><button id="pbrBtn" style="border:0;border-radius:8px;padding:6px 10px;font:700 12px system-ui;color:#fff">PBR</button>'+
   ['maps','env','tone'].map(k=>'<button data-f="'+k+'" style="border:0;border-radius:6px;padding:4px 6px;font:600 10px system-ui;background:#3a5a8a;color:#fff">'+{maps:'Textures',env:'Reflections',tone:'Colour'}[k]+'</button>').join('')+
   '<button id="pbrHide" style="border:0;background:none;color:#fff;font:700 13px system-ui;margin-left:auto">–</button></div><div id="pbrStat" style="margin-top:4px;white-space:pre;font-family:ui-monospace,monospace;font-size:10px"></div>';
  document.body.appendChild(box);stat=box.querySelector('#pbrStat');
  box.querySelector('#pbrBtn').onclick=e=>{e.stopPropagation();MWPBR.set(!MWPBR.on)};
  box.querySelectorAll('[data-f]').forEach(b=>b.onclick=e=>{e.stopPropagation();const k=b.dataset.f;MWPBR.feat[k]=!MWPBR.feat[k];MWPBR.refresh();ui()});
  box.querySelector('#pbrHide').onclick=e=>{e.stopPropagation();stat.hidden=!stat.hidden};
  ['pointerdown','touchstart','mousedown'].forEach(ev=>box.addEventListener(ev,e=>e.stopPropagation(),{passive:true}));ui()}
function tick(t){requestAnimationFrame(tick);if(last)fr.push(t-last);last=t;if(fr.length>90)fr.shift();
  if(!stat||stat.hidden||(t|0)%500>20&&fr.length%15)return;
  const a=fr.reduce((x,y)=>x+y,0)/fr.length,w=Math.max(...fr);let inf={};try{inf=renderer.info}catch(e){}
  const heap=performance.memory?(performance.memory.usedJSHeapSize/1048576).toFixed(0)+'MB':'-';let ql='-',pr='-';try{ql=QL.lv;pr=renderer.getPixelRatio().toFixed(2)}catch(e){}
  stat.textContent=(1000/a).toFixed(0)+' fps  avg '+a.toFixed(1)+'ms  worst '+w.toFixed(0)+'ms\ncalls '+(inf.render?inf.render.calls:'-')+'  tris '+(inf.render?(inf.render.triangles/1000).toFixed(0)+'k':'-')+
    '\ntex '+(inf.memory?inf.memory.textures:'-')+'  geo '+(inf.memory?inf.memory.geometries:'-')+'  shaders '+(inf.programs?inf.programs.length:'-')+'\nheap '+heap+'  quality '+ql+'  res '+pr+(MWPBR.log.length?'\n⚠ '+MWPBR.log[MWPBR.log.length-1].slice(0,60):'')}
// test build only: 1,000,000 bones once per save slot so everything can be tried (sandboxed save, never the real one)
// Flag lives in the save itself (S.mockGift1m), so a deleted / brand-new island in the same slot gets it too; saves only ever reach the sandbox.
// Stops cleanly on pages without the island game (pupkart-mock.html).
(function gift(){let S0=null;
  function chk(){let ok=false,cur=null;try{ok=booted&&slot&&typeof S!=='undefined'&&S&&typeof addBones==='function';cur=ok?S:null}catch(e){}   // globals appear once the boot loader injects #gameMain
    if(ok&&cur!==S0){S0=cur;if(!cur.mockGift1m){try{cur.mockGift1m=1;addBones(1000000);save();toast('Test build: 1,000,000 bones added!')}catch(e){MWPBR.err('gift',e)}}}
    setTimeout(chk,1000)}
  function start(){if(document.getElementById('gameMain'))chk()}   // island page only; pupkart-mock.html has no #gameMain -> nothing runs
  if(document.readyState==='loading')addEventListener('DOMContentLoaded',start,{once:true});else start()})();
// start once the game has built the island
(function wait(){let ok=false;try{ok=window.__ready&&typeof renderer!=='undefined'&&typeof scene!=='undefined'}catch(e){}
  if(!ok)return setTimeout(wait,200);MWPBR.ready=true;for(const m of MWPBR.mods)if(m.init)try{m.init()}catch(e){MWPBR.err(m.name+' init',e)}
  mkUI();requestAnimationFrame(tick);
  // no PBR material modules in this build: hide the PBR switches, keep the rest of the panel (miniature look, new Max, stats)
  const hasMat=MWPBR.mods.some(m=>['tex','light','mat'].indexOf(m.name)>=0);MWPBR.hasMat=hasMat;
  if(!hasMat){box.querySelector('#pbrBtn').style.display='none';box.querySelectorAll('[data-f]').forEach(b=>b.style.display='none');MWPBR.set(true);return}setInterval(()=>{try{MWPBR.sweep()}catch(e){MWPBR.err('sweep',e)}},1200);
  let want=Q.get('pbr');if(want===null){try{want=_g.call(localStorage,PFX+'pbr.on')}catch(e){}}if(want!=='0')MWPBR.set(true)})();
})();
