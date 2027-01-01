// ===== Max's World PBR MOCK: acnh =====
// "Animal Crossing: New Horizons look": miniature tilt-shift + a gentle colour grade, as cheap post-processing.
//
// HOW: the main renderer's render() is wrapped (own property on that one instance; TRR/PRV untouched). When the game
//  draws scene|sceneIn to the screen we draw it into an RGBA8 target instead (multisampled on WebGL2 when the canvas
//  is antialiased), then
//   1) H blur  : scene RT  -> half-res A   (7 bilinear fetches = 13-tap gaussian, tap spacing grows with screen-y
//                distance from the focus band around the player, never below a small "glow" radius)
//   2) V blur  : A -> B                     (same, vertical)
//   3) composite to the canvas: mix(sharp, blurred, tilt(y)) + soft bloom from B + warm highlights + vignette.
// COLOUR: in r128 tone mapping is applied for any target, and the output encoding follows the TARGET TEXTURE's
//  encoding. The RT's texture.encoding is kept = renderer.outputEncoding, so the RT holds exactly the bytes the
//  canvas would have got (light.js's sRGB+ACES, or the game's linear output when PBR colour is off). The post shaders
//  are raw GLSL working on those display values, no decode/encode -> the in-focus band is colour-identical.
// ALPHA: the canvas is transparent (CSS sky behind it). Everything stays premultiplied RGBA; the vignette is written
//  as "black over" so it darkens the CSS sky too.
(function(){
'use strict';
if(!window.MWPBR||typeof THREE==='undefined')return;
var T=THREE,P=window.MWPBR,Q=new URLSearchParams(location.search);
if(P.feat.acnh===undefined)P.feat.acnh=Q.get('acnh')!=='0';

// read game globals (lexical bindings) without per-frame eval/allocations
var gInside=new Function('try{return !!inside}catch(e){return false}');
var gPlayer=new Function('v','try{v.set(P.x,(P.y||0)+.5,P.z);return true}catch(e){return false}');
var gScene=new Function('try{return scene}catch(e){return null}');
var gSceneIn=new Function('try{return sceneIn}catch(e){return null}');

// ---------- tunables (MWPBR.acnh.K, live) ----------
var K={
  res:.5,          // max blur buffer scale (of the drawing buffer)
  blurH:240,       // ...and at most this many pixels tall, so the look (and cost) is the same on any screen/pixel ratio
  band:.14,        // half-height of the sharp band (fraction of screen height) around the player
  ramp:.4,        // distance over which the blur ramps to full
  maxR:6,        // max blur radius in blur-buffer texels (x2 on screen at res .5)
  top:1.0,bot:.7, // strength above / below the band (background blurs more, like ACNH)
  inside:.3,       // tilt strength indoors
  glowR:1.6,       // min blur radius (feeds the bloom inside the sharp band)
  bloomT:.78,bloom:1.0, // bloom threshold (display luma) and gain
  warm:.02,       // warm shift in the highlights
  vig:.16,         // vignette darkness at the corners
  focusUp:.05,     // focus sits a little above the player (the ground ahead of them stays sharp)
  focusLo:.3,focusHi:.72 // clamp of the focus centre (screen v, 0=bottom)
};
var ST={on:false,lost:false,ms:true,n:0}; // n = post-processed frames (debug)

// ---------- GL objects ----------
var GEN=0,hadOwn=false,rtS=null,rtA=null,rtB=null,qScene=null,qCam=null,quad=null,mBlur=null,mComp=null,orig=null,wrapper=null,R=null;
var dbs=new T.Vector2(),vP=new T.Vector3(),focus=.5,focusT=-1;
var VS='varying vec2 vUv;void main(){vUv=position.xy*.5+.5;gl_Position=vec4(position.xy,0.,1.);}';
// radius(y): tilt profile shared by both shaders
var TILT='uniform float uFocus,uBand,uRamp,uTop,uBot,uStr;\n'+
  'float tilt(float y){float d=y-uFocus;float k=d>0.?uTop:uBot;float t=clamp((abs(d)-uBand)/uRamp,0.,1.);return t*t*(3.-2.*t)*k*uStr;}\n';
var FS_BLUR='precision highp float;uniform sampler2D tSrc;uniform vec2 uDir;uniform float uMaxR,uGlowR;varying vec2 vUv;\n'+TILT+
  'void main(){float r=max(uGlowR,uMaxR*tilt(vUv.y));vec2 s=uDir*(r/5.1765);'+
  'vec4 c=texture2D(tSrc,vUv)*.1964825502;'+
  'c+=(texture2D(tSrc,vUv+s*1.4117647059)+texture2D(tSrc,vUv-s*1.4117647059))*.2969069647;'+
  'c+=(texture2D(tSrc,vUv+s*3.2941176471)+texture2D(tSrc,vUv-s*3.2941176471))*.0944703979;'+
  'c+=(texture2D(tSrc,vUv+s*5.1764705882)+texture2D(tSrc,vUv-s*5.1764705882))*.0103813624;'+
  'gl_FragColor=c;}';
var FS_COMP='precision highp float;uniform sampler2D tSharp,tBlur;uniform float uBloomT,uBloom,uWarm,uVig,uAsp;varying vec2 vUv;\n'+TILT+
  'void main(){vec4 s=texture2D(tSharp,vUv),b=texture2D(tBlur,vUv);float w=clamp(tilt(vUv.y)/max(uStr,.001)*1.6,0.,1.)*step(.001,uStr);'+
  'vec4 c=mix(s,b,w);'+
  'vec3 L=vec3(.2126,.7152,.0722);float kb=max(dot(b.rgb,L)-uBloomT,0.),ks=max(dot(s.rgb,L)-uBloomT,0.);'+
  'c.rgb+=b.rgb*max(kb-ks,0.)/max(1.-uBloomT,.01)*uBloom;'+ // soft glow: only the halo spilling off bright things (flat bright areas keep their value)
  'float l=dot(c.rgb,L);c.rgb+=vec3(1.,.45,-.55)*uWarm*smoothstep(.45,1.,l)*c.a;'+       // warm highlights
  'vec2 q=(vUv-.5)*vec2(uAsp,1.);float v=uVig*smoothstep(.45,1.25,length(q)*1.25);'+                       // vignette as black-over
  'gl_FragColor=vec4(max(c.rgb,0.)*(1.-v),c.a+(1.-c.a)*v);}';

function U(){return {uFocus:{value:.5},uBand:{value:K.band},uRamp:{value:K.ramp},uTop:{value:K.top},uBot:{value:K.bot},uStr:{value:1}}}
function mkMat(fs,extra){var u=U();for(var k in extra)u[k]=extra[k];
  return new T.ShaderMaterial({uniforms:u,vertexShader:VS,fragmentShader:fs,depthTest:false,depthWrite:false,blending:T.NoBlending,toneMapped:false,fog:false,lights:false})}
function build(){if(qScene)return;
  var g=new T.BufferGeometry();g.setAttribute('position',new T.BufferAttribute(new Float32Array([-1,-1,0,3,-1,0,-1,3,0]),3));
  mBlur=mkMat(FS_BLUR,{tSrc:{value:null},uDir:{value:new T.Vector2()},uMaxR:{value:K.maxR},uGlowR:{value:K.glowR}});
  mComp=mkMat(FS_COMP,{tSharp:{value:null},tBlur:{value:null},uBloomT:{value:K.bloomT},uBloom:{value:K.bloom},uWarm:{value:K.warm},uVig:{value:K.vig},uAsp:{value:1}});
  quad=new T.Mesh(g,mBlur);quad.frustumCulled=false;qScene=new T.Scene();qScene.add(quad);qCam=new T.OrthographicCamera(-1,1,1,-1,0,1)}
function rtOpts(){return {minFilter:T.LinearFilter,magFilter:T.LinearFilter,format:T.RGBAFormat,type:T.UnsignedByteType,depthBuffer:false,stencilBuffer:false,generateMipmaps:false}}
function mkTargets(w,h){
  var ms=false;try{ms=R.capabilities.isWebGL2&&!!T.WebGLMultisampleRenderTarget&&R.getContext().getContextAttributes().antialias}catch(e){}
  var o={minFilter:T.LinearFilter,magFilter:T.LinearFilter,format:T.RGBAFormat,type:T.UnsignedByteType,depthBuffer:true,stencilBuffer:true,generateMipmaps:false}; // stencil => DEPTH24_STENCIL8 (r128 gives depth-only targets a 16-bit depth buffer: z-fighting)
  rtS=ms?new T.WebGLMultisampleRenderTarget(w,h,o):new T.WebGLRenderTarget(w,h,o);if(ms)rtS.samples=4;
  var sc=bscale(h),bw=Math.max(1,Math.round(w*sc)),bh=Math.max(1,Math.round(h*sc));
  rtA=new T.WebGLRenderTarget(bw,bh,rtOpts());rtB=new T.WebGLRenderTarget(bw,bh,rtOpts());ST.ms=ms}
function dropTargets(){if(rtS)rtS.dispose();if(rtA)rtA.dispose();if(rtB)rtB.dispose();rtS=rtA=rtB=null}
function bscale(h){return Math.min(K.res,K.blurH/h)}
function fit(){R.getDrawingBufferSize(dbs);var w=dbs.x|0,h=dbs.y|0;if(w<2||h<2)return false;
  if(!rtS){mkTargets(w,h);return true}
  if(rtS.width!==w||rtS.height!==h){var sc=bscale(h),bw=Math.max(1,Math.round(w*sc)),bh=Math.max(1,Math.round(h*sc));rtS.setSize(w,h);rtA.setSize(bw,bh);rtB.setSize(bw,bh)}
  return true}

// focus centre: the player's screen height, smoothed
function updFocus(cam){var f=.5;if(gPlayer(vP)&&cam){vP.project(cam);if(vP.z<1&&vP.z>-1)f=vP.y*.5+.5+K.focusUp}
  f=Math.min(K.focusHi,Math.max(K.focusLo,f));var now=performance.now();
  if(focusT<0||now-focusT>500)focus=f;else focus+=(f-focus)*Math.min(1,(now-focusT)/120);focusT=now}
function setU(m,str){var u=m.uniforms;u.uFocus.value=focus;u.uBand.value=K.band;u.uRamp.value=K.ramp;u.uTop.value=K.top;u.uBot.value=K.bot;u.uStr.value=str}

function post(sc,cam){ST.n++;
  if(!fit())return orig.call(R,sc,cam);
  var enc=R.outputEncoding;if(rtS.texture.encoding!==enc)rtS.texture.encoding=enc; // same program variants as the screen pass
  var info=R.info,ar=info.autoReset;if(ar)info.reset();info.autoReset=false;
  try{
    R.setRenderTarget(rtS);orig.call(R,sc,cam);
    var str=gInside()?K.inside:1;updFocus(cam);
    var ac=R.autoClear;R.autoClear=false;
    setU(mBlur,str);var u=mBlur.uniforms;u.uMaxR.value=K.maxR;u.uGlowR.value=K.glowR;quad.material=mBlur;
    u.tSrc.value=rtS.texture;u.uDir.value.set(1/rtA.width,0);R.setRenderTarget(rtA);orig.call(R,qScene,qCam);
    u.tSrc.value=rtA.texture;u.uDir.value.set(0,1/rtB.height);R.setRenderTarget(rtB);orig.call(R,qScene,qCam);
    setU(mComp,str);var c=mComp.uniforms;c.tSharp.value=rtS.texture;c.tBlur.value=rtB.texture;c.uBloomT.value=K.bloomT;c.uBloom.value=K.bloom;c.uWarm.value=K.warm;c.uVig.value=K.vig;c.uAsp.value=rtS.width/rtS.height;
    quad.material=mComp;R.setRenderTarget(null);orig.call(R,qScene,qCam);R.autoClear=ac;
  }finally{info.autoReset=ar;if(R.getRenderTarget()!==null)R.setRenderTarget(null)}}

function active(){return ST.on&&P.feat.acnh&&!ST.lost&&!!orig&&!!qScene}
function hook(){if(orig)return;R=renderer;hadOwn=Object.prototype.hasOwnProperty.call(R,'render');var o=orig=R.render,os=gScene(),oi=gSceneIn(),me=++GEN;
  wrapper=function(sc,cam){if(me===GEN&&this===R&&active()&&(sc===os||sc===oi)&&this.getRenderTarget()===null&&!(this.xr&&this.xr.isPresenting))return post(sc,cam);return o.call(this,sc,cam)};
  R.render=wrapper}
function unhook(){if(!orig)return;if(R.render===wrapper){if(hadOwn)R.render=orig;else delete R.render}
  // else someone wrapped on top of us: leave the chain alone; our wrapper is a pass-through while inactive
  orig=null;GEN++}
function disposeAll(){dropTargets();if(qScene){quad.geometry.dispose();mBlur.dispose();mComp.dispose();qScene=qCam=quad=mBlur=mComp=null}focusT=-1}

// context loss: three rebuilds its GL state on restore; we just drop our targets and rebuild lazily
var cv=null;
function onLost(){ST.lost=true}
function onRestored(){ST.lost=false;dropTargets()}
function listen(on){try{var c=renderer.domElement;if(on&&!cv){cv=c;c.addEventListener('webglcontextlost',onLost);c.addEventListener('webglcontextrestored',onRestored)}
  else if(!on&&cv){cv.removeEventListener('webglcontextlost',onLost);cv.removeEventListener('webglcontextrestored',onRestored);cv=null}}catch(e){}}

function enable(on){on=!!on;if(on===(!!orig&&!!qScene))return;
  if(on){build();hook();listen(true)}else{unhook();listen(false);disposeAll()}}
function sync(){enable(ST.on&&P.feat.acnh);btn()}

// ---------- panel button ----------
var B=null;
function btn(){if(!B)return;B.style.opacity=P.feat.acnh?1:.4;B.style.background=P.feat.acnh&&P.on?'#c77dd9':'#3a5a8a'}
function addBtn(){var box=document.getElementById('pbrPanel');if(!box){setTimeout(addBtn,300);return}if(B&&box.contains(B))return;
  B=document.createElement('button');B.id='pbrMini';B.textContent='Miniature';
  B.style.cssText='border:0;border-radius:6px;padding:4px 6px;font:600 10px system-ui;background:#3a5a8a;color:#fff';
  var hide=box.querySelector('#pbrHide');if(hide)hide.parentNode.insertBefore(B,hide);else box.appendChild(B);
  B.onclick=function(e){e.stopPropagation();P.feat.acnh=!P.feat.acnh;try{localStorage.setItem('pbr.acnh',P.feat.acnh?'1':'0')}catch(_){}sync()};btn()}

P.acnh={K:K,st:ST,set:function(v){P.feat.acnh=!!v;sync()},
  info:function(){return {active:active(),hooked:!!orig,ms:ST.ms,focus:focus,rt:rtS?[rtS.width,rtS.height]:null,blur:rtA?[rtA.width,rtA.height]:null}},
  resize:function(){dropTargets()}}; // call after changing K.res

P.register({name:'acnh',order:30,
  init:function(){if(Q.get('acnh')===null){try{var v=localStorage.getItem('pbr.acnh');if(v==='0')P.feat.acnh=false}catch(e){}}
    addBtn()},
  global:function(on){ST.on=!!on;sync()}
});
})();
