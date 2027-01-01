// ===== Max's World PBR MOCK: light =====
// Lighting, environment reflections and the colour pipeline.
//
// COLOUR (feat.tone): the game's colours are authored for linear output with no tone mapping. While on we render
//  sRGB output + ACES, and convert every authored colour sRGB->linear INSIDE THE SHADERS (so any value the game
//  rewrites per frame - sea colour, window glow, clouds, puddles - stays right without CPU bookkeeping):
//   - lit materials (lambert/phong/standard/physical/toon): diffuseColor (uniform x map x vertex colours x every
//     custom onBeforeCompile tint: terrain, water, trees, fur, snow) is converted once, just before lighting
//     (start of <emissivemap_fragment>), and totalEmissiveRadiance right after it. Map decoding is dropped so
//     Linear-flagged game canvases and sRGB-flagged tex.js maps are both treated as display values.
//   - unlit materials (basic, sprite, points, lines, matcap, shadow) skip tone mapping AND encoding, so labels,
//     clouds, glows, screens and UI sprites come out bit-identical to the original.
//   - fog is mixed after encoding in r128, in display space, exactly like the original -> no fog change needed.
//   - scene/sceneIn backgrounds are glClear colours (never encoded in r128) and the sky is CSS -> unchanged.
//   - lights: converted + rescaled for the duration of each renderer.render(scene|sceneIn) via scene.onBeforeRender /
//     onAfterRender (authored values restored after the draw, zero allocations), so applyTime() can keep writing them.
//   - the game's own extra renderers (TRR icon renderer, PRV creator preview) must NOT see the patched chunks:
//     their render() is wrapped to swap the original chunks back in for the call.
// ENV (feat.env): a tiny procedural sky (gradient + sun glow + green ground) PMREM'd with one PMREMGenerator into
//  scene.environment; a warm room env for sceneIn.environment. Standard materials using the game's ENVT cube get
//  envMap=null while on so they reflect the time-matched env instead (restored off; icon renders get ENVT back).
(function(){
'use strict';
if(!window.MWPBR||typeof THREE==='undefined')return;
var T=THREE,P=window.MWPBR,CH=T.ShaderChunk,SL=T.ShaderLib;

// ---------- tunables (exposed as MWPBR.light.K for live tuning) ----------
var K={
  exposure:1.3,        // ACES exposure (tuned after bench: 1.4 looked hazy at noon)
  gain:1.08,           // post-ACES white gain: ACES never reaches white; the original clipped snow/highlights to 1.0
  sat:1.2,satLo:.85,satA:.1,satB:.5, // saturation after ACES: satLo in the darks -> sat in the brights (linear luma satA..satB)
  hemi:1.0,            // outdoor hemisphere light x (after sRGB->linear colour)
  sun:2.2,             // outdoor sun x (more shadow contrast)
  rim:1.2,             // outdoor rim x
  hemiIn:1.4,sunIn:1.5,point:1.6, // interior hemi / window sun / bulbs + furniture lamps
  ipow:2.2,            // intensities are display-referred too: I' = K * I^ipow (keeps dusk/night/indoor levels)
  nightLift:1.0,       // extra on hemi/sun at full night
  autoExp:1.1,autoMax:2.0,   // was 3: night looked like daytime // outdoor exposure x (0.95/hemi)^autoExp, capped
  exposureIn:1.45,   // was 1.6: window glare      // interior exposure
  hemiEnv:.45,         // hemisphere light x when the PMREM environment supplies ambient too
  env:.55,             // outdoor env radiance scale
  envIn:.55            // indoor env radiance scale
};
var ST={on:false,tone:false,env:false};

function g(name){try{return (0,eval)(name)}catch(e){return undefined}} // read a game global lexical binding (TDZ-safe)

// ---------- 1) shader patches ----------
var LINF=function(v){return v+'='+v+'*('+v+'*('+v+'*0.305306011+0.682171111)+0.012522878);'}; // fast sRGB->linear
var saved=null;
function patch(){if(saved)return;saved={tm:CH.tonemapping_fragment,map:CH.map_fragment,mpp:CH.map_particle_fragment,em:CH.emissivemap_fragment,ph:CH.lights_phong_fragment,lib:{}};
  // ACES desaturates; the original clipped into saturated colour -> small saturation lift after the curve (lit shaders only)
  if(K.sat!==1||K.satLo!==1||K.gain!==1)CH.tonemapping_fragment=CH.tonemapping_fragment.replace('#endif','\t{gl_FragColor.rgb*='+K.gain.toFixed(3)+';float mwl=dot(gl_FragColor.rgb,vec3(.2126,.7152,.0722));gl_FragColor.rgb=max(mix(vec3(mwl),gl_FragColor.rgb,'+K.satLo.toFixed(3)+'+'+(K.sat-K.satLo).toFixed(3)+'*smoothstep('+K.satA.toFixed(3)+','+K.satB.toFixed(3)+',mwl)),0.);}\n#endif');
  CH.map_fragment=CH.map_fragment.replace('texelColor = mapTexelToLinear( texelColor );','');
  CH.map_particle_fragment=CH.map_particle_fragment.replace('diffuseColor *= mapTexelToLinear( mapTexel );','diffuseColor *= mapTexel;');
  CH.emissivemap_fragment=LINF('diffuseColor.rgb')+'\n'+CH.emissivemap_fragment.replace('emissiveColor.rgb = emissiveMapTexelToLinear( emissiveColor ).rgb;','')+'\n'+LINF('totalEmissiveRadiance');
  CH.lights_phong_fragment=CH.lights_phong_fragment.replace('material.specularColor = specular;','material.specularColor = specular*(specular*(specular*0.305306011+0.682171111)+0.012522878);');
  ['basic','sprite','points','dashed','matcap','shadow'].forEach(function(k){var s=SL[k];if(!s)return;saved.lib[k]=s.fragmentShader;
    s.fragmentShader=s.fragmentShader.replace('#include <tonemapping_fragment>','').replace('#include <encodings_fragment>','')})}
function unpatch(){if(!saved)return;CH.tonemapping_fragment=saved.tm;CH.map_fragment=saved.map;CH.map_particle_fragment=saved.mpp;CH.emissivemap_fragment=saved.em;CH.lights_phong_fragment=saved.ph;
  for(var k in saved.lib)SL[k].fragmentShader=saved.lib[k];saved=null}

// other WebGLRenderers the game makes (icons/preview): always original chunks, linear output (what the game has with PBR off)
var RW=new Map(); // renderer -> original render fn
function wrapR(r){if(!r||RW.has(r))return;var orig=r.render;RW.set(r,orig);
  r.render=function(sc,cam){var was=!!saved;if(was)unpatch();var enc=this.outputEncoding;this.outputEncoding=T.LinearEncoding;
    for(var m of ENVM)if(m.envMap===null)m.envMap=ENVT0;
    try{return orig.call(this,sc,cam)}finally{for(var m2 of ENVM)if(m2.envMap===ENVT0)m2.envMap=null;if(was)patch();if(enc!==T.sRGBEncoding)this.outputEncoding=enc}}}
function unwrapAll(){RW.forEach(function(orig,r){r.render=orig;if(r.outputEncoding===T.sRGBEncoding)r.outputEncoding=T.LinearEncoding});RW.clear()}
var RCtor=null;
function hookCtor(){if(RCtor)return;RCtor=T.WebGLRenderer;var C=RCtor;
  var H=function(p){var r=new C(p);wrapR(r);return r};H.prototype=C.prototype;T.WebGLRenderer=H}
function unhookCtor(){if(RCtor){T.WebGLRenderer=RCtor;RCtor=null}}

// ---------- 2) lights: convert + scale for the duration of each main render ----------
var RECS=new WeakMap(),LT=[],swapped=false,scIn=null,scOut=null;
function scanLights(){LT.length=0;var sc=P.scenes();for(var i=0;i<sc.length;i++){var indoor=sc[i]===scIn;
  sc[i].traverse(function(o){if(!o.isLight||o.isAmbientLightProbe)return;var r=RECS.get(o);
    if(!r){r={l:o,c:new T.Color(),gc:o.groundColor?new T.Color():null,i:0,t:0};RECS.set(o,r)}
    r.t=o.isHemisphereLight?(indoor?3:0):o.isDirectionalLight?(indoor?4:(o===g('rim')?2:1)):5;LT.push(r)})}}
function preR(rr,sc){if(swapped)postR();var hI=-1;var nk=0;try{nk=nightK}catch(e){}var lift=1+(K.nightLift-1)*nk,envOn=ST.env;
  for(var i=0;i<LT.length;i++){var r=LT[i],l=r.l;r.c.copy(l.color);r.i=l.intensity;if(r.t===0)hI=r.i;if(r.gc)r.gc.copy(l.groundColor);
    var k=1;if(ST.tone){l.color.convertSRGBToLinear();if(r.gc)l.groundColor.convertSRGBToLinear();
      k=r.t===0?K.hemi*lift:r.t===1?K.sun*lift:r.t===2?K.rim:r.t===3?K.hemiIn:r.t===4?K.sunIn:K.point}
    if(envOn&&(r.t===0||r.t===3))k*=K.hemiEnv;l.intensity=(ST.tone?Math.pow(l.intensity,K.ipow):l.intensity)*k}
  // auto exposure: dusk/night light levels would otherwise sit in the ACES toe (crushed + oversaturated)
  if(ST.tone){var ex=K.exposure;if(sc===scOut&&hI>0)ex*=Math.min(K.autoMax,Math.max(1,Math.pow(.95/hI,K.autoExp)));else if(sc===scIn)ex=K.exposureIn;renderer.toneMappingExposure=ex}
  swapped=true}
function postR(){if(!swapped)return;for(var i=0;i<LT.length;i++){var r=LT[i],l=r.l;l.color.copy(r.c);l.intensity=r.i;if(r.gc)l.groundColor.copy(r.gc)}swapped=false}
function hookScene(s){if(!s)return;s.onBeforeRender=preR;s.onAfterRender=postR}
function unhookScene(s){if(!s)return;postR();if(s.onBeforeRender===preR)delete s.onBeforeRender;if(s.onAfterRender===postR)delete s.onAfterRender}

// ---------- 3) environment ----------
var ENVT0=null,ENVM=new Set(),pm=null,sky=null,envOut=null,envIn=null,lastKey=null,lastGen=0,prevEnv={o:undefined,i:undefined};
var cTop=new T.Color(),cHor=new T.Color(),cGnd=new T.Color(),cSun=new T.Color(),tmpC=new T.Color(),_v=new T.Vector3();
function mkSky(){var mat=new T.ShaderMaterial({side:T.BackSide,depthWrite:false,depthTest:false,fog:false,
    uniforms:{uTop:{value:new T.Color()},uHor:{value:new T.Color()},uGnd:{value:new T.Color()},uSunC:{value:new T.Color()},uSunD:{value:new T.Vector3(0,1,0)},uSunW:{value:24}},
    vertexShader:'varying vec3 vD;void main(){vD=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'uniform vec3 uTop,uHor,uGnd,uSunC,uSunD;uniform float uSunW;varying vec3 vD;void main(){vec3 d=normalize(vD);float y=d.y;'+
      'vec3 c=y>0.?mix(uHor,uTop,pow(clamp(y,0.,1.),.55)):mix(uHor*.55+uGnd*.45,uGnd,smoothstep(0.,.22,-y));'+
      'float s=max(dot(d,uSunD),0.);c+=uSunC*(pow(s,uSunW)*3.+pow(s,3.)*.22);gl_FragColor=linearToOutputTexel(vec4(c,1.));}'});
  var geo=new T.SphereGeometry(40,24,12),mesh=new T.Mesh(geo,mat),s=new T.Scene();s.add(mesh);return {scene:s,mat:mat,geo:geo}}
function gen(top,hor,gnd,sunC,sunD,w,scale){var u=sky.mat.uniforms;
  u.uTop.value.copy(top).multiplyScalar(scale);u.uHor.value.copy(hor).multiplyScalar(scale);u.uGnd.value.copy(gnd).multiplyScalar(scale);
  u.uSunC.value.copy(sunC).multiplyScalar(scale);u.uSunD.value.copy(sunD).normalize();u.uSunW.value=w;
  if(ST.tone){u.uTop.value.convertSRGBToLinear();u.uHor.value.convertSRGBToLinear();u.uGnd.value.convertSRGBToLinear();u.uSunC.value.convertSRGBToLinear()}
  var sh=renderer.shadowMap.needsUpdate,rt=pm.fromScene(sky.scene,0,.1,100);renderer.shadowMap.needsUpdate=sh;return rt}
function cssCol(v,out){var s=document.documentElement.style.getPropertyValue(v).trim();if(s&&s[0]==='#')out.set(s);return out}
// outdoor: sky gradient from the CSS sky applyTime() sets, sun glow from the live sun light
function outKey(){cssCol('--sky1',cTop);cssCol('--sky2',cHor);var h=0.95;try{h=hemi.intensity}catch(e){}
  var day=Math.max(.04,Math.pow(Math.min(1.1,h/.95),2.2));cGnd.setHex(0x78a860).multiplyScalar(day);
  try{cSun.copy(sun.color).multiplyScalar(Math.pow(Math.min(1.2,sun.intensity),1.6)*.9)}catch(e){cSun.setRGB(.8,.75,.6)}
  return [cTop.r,cTop.g,cTop.b,cHor.r,cHor.g,cHor.b,cSun.r,cSun.g,cSun.b,day]}
function genOut(){var key=outKey();try{_v.copy(sun.position).sub(sun.target.position)}catch(e){_v.set(-10,20,12)}
  var rt=gen(cTop,cHor,cGnd,cSun,_v,24,K.env);if(envOut)envOut.dispose();envOut=rt;lastKey=key;lastGen=performance.now();
  try{scene.environment=rt.texture}catch(e){}}
function genIn(){var rt=gen(tmpC.setHex(0xfff2dc),cHor.setHex(0xd2ab82),cGnd.setHex(0x6e4c32),cSun.setHex(0xeaf4ff).multiplyScalar(.6),_v.set(-.5,.45,.75),6,K.envIn);
  if(envIn)envIn.dispose();envIn=rt;try{sceneIn.environment=rt.texture}catch(e){}}
function envMaybe(force){if(!ST.env||!pm)return;var fl=0,ins=false;try{fl=W.flash||0}catch(e){}try{ins=inside}catch(e){}
  if(!force&&(fl>0||ins))return;var now=performance.now(),minGap=(typeof LOW!=='undefined'&&LOW)?30000:10000;
  if(!force&&now-lastGen<minGap)return;var k=outKey(),d=0;if(lastKey)for(var i=0;i<k.length;i++)d=Math.max(d,Math.abs(k[i]-lastKey[i]));else d=1;
  if(force||d>.045)genOut()}

// one-off sanity check of the PMREM output (RGBE in r128): some GPUs/drivers give all-black or un-encoded targets
var PMOK=null,_px=new Uint8Array(4);
function envValid(rt){if(!rt)return false;var ok=false,pts=[[20,20],[130,130],[250,60],[60,250]];
  for(var i=0;i<pts.length;i++){_px[0]=_px[1]=_px[2]=_px[3]=0;try{renderer.readRenderTargetPixels(rt,pts[i][0],pts[i][1],1,1,_px)}catch(e){return true}
    if(_px[3]!==255&&_px[3]>0&&(_px[0]|_px[1]|_px[2]))ok=true}
  return ok}
function dropEnv(){try{if(ST.env||pm||envOut||envIn){scene.environment=prevEnv.o||null;sceneIn.environment=prevEnv.i||null}}catch(e){}
  if(envOut)envOut.dispose();if(envIn)envIn.dispose();envOut=envIn=null;lastKey=null;
  if(sky){sky.geo.dispose();sky.mat.dispose();sky=null}if(pm){pm.dispose();pm=null}}
// ---------- 4) module ----------
var tick=null,tn=0;
function timer(){tn++;try{scanLights()}catch(e){}try{var tr=g('TRR'),pr=g('PRV');if(ST.tone){wrapR(tr);wrapR(pr)}}catch(e){}if(tn%3===0)try{envMaybe(false)}catch(e){P.err('light env',e)}}
P.light={K:K,st:ST,regen:function(){envMaybe(true)},rt:function(){return envOut},info:function(){return {pmok:PMOK,envOut:!!envOut,envIn:!!envIn,lastGen:lastGen,lights:LT.length,wrapped:RW.size}}};

P.register({name:'light',order:20,
  init:function(){try{ENVT0=ENVT}catch(e){ENVT0=null}},
  global:function(on){
    if(on){if(ST.on)return;ST.on=true;ST.tone=!!P.feat.tone;ST.env=!!P.feat.env&&!!renderer.capabilities;scOut=scene;scIn=sceneIn;
      if(ST.tone){ST.sav={enc:renderer.outputEncoding,tm:renderer.toneMapping,ex:renderer.toneMappingExposure};
        renderer.outputEncoding=T.sRGBEncoding;renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=K.exposure;
        patch();hookCtor();try{wrapR(g('TRR'));wrapR(g('PRV'))}catch(e){}}
      hookScene(scOut);hookScene(scIn);scanLights();
      if(ST.env){prevEnv.o=scene.environment;prevEnv.i=sceneIn.environment;
        if(PMOK===false)ST.env=false;else try{pm=new T.PMREMGenerator(renderer);sky=mkSky();genOut();
          if(PMOK===null)PMOK=envValid(envOut);
          if(PMOK)genIn();else{P.err('light','PMREM output unreadable on this GPU - reflections fall back to the game ENVT cube');dropEnv();ST.env=false}}
        catch(e){P.err('light pmrem',e);dropEnv();ST.env=false;PMOK=false}}
      tick=setInterval(timer,1000)}
    else{if(!ST.on)return;clearInterval(tick);tick=null;unhookScene(scOut);unhookScene(scIn);
      dropEnv();
      if(ST.tone){unpatch();unhookCtor();renderer.outputEncoding=ST.sav.enc;renderer.toneMapping=ST.sav.tm;renderer.toneMappingExposure=ST.sav.ex}
      unwrapAll();
      // path textures the game created while on copied renderer.outputEncoding (sRGB); the game never has those with PBR off
      try{var PT=g('PATHT');if(PT)for(var k in PT){var t=PT[k];if(t&&t.encoding===T.sRGBEncoding){t.encoding=T.LinearEncoding}}}catch(e){}
      ENVM.clear();ST.on=ST.tone=ST.env=false}},
  mat:function(m,mesh,on){
    if(on){if(ST.env&&ENVT0&&m.isMeshStandardMaterial&&m.envMap===ENVT0){m.envMap=null;ENVM.add(m)}}
    else if(ENVM.has(m)){if(m.envMap===null)m.envMap=ENVT0;ENVM.delete(m)}}
});
})();
