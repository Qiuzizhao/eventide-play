import * as THREE from './vendor/three.module.js';
import {makeTraveler} from './traveler.js';
import {makeCliff} from './cliff.js';
import {makeExplorer} from './explore.js';
import {makeMountains} from './mountains.js';
import {makeSky} from './sky.js';
import {cosmos} from './debris.js';
import {makeOrrery} from './orrery.js';
import {makeRadiance} from './radiance.js';
import {Score} from './audio.js';


const $=s=>document.querySelector(s);
const canvas=$('#world'),help=$('#help'),track=$('#track'), score=new Score();
const chapters=['日蚀之海','潮汐逆流','引力坍缩','万籁俱寂','初光回响'];
const clamp=THREE.MathUtils.clamp, damp=THREE.MathUtils.damp;
const mobile=matchMedia('(pointer:coarse)').matches;
const reduced=matchMedia('(prefers-reduced-motion: reduce)').matches;
// The ordinary URL adapts automatically. The lightweight URL also bounds
// the first frame on high-DPI laptops, before any timings are available.
const preferLite=new URLSearchParams(location.search).get('quality')==='lite';
let lite=preferLite;
// Optional local telemetry. No network requests.
const monitor=new URLSearchParams(location.search).has('stats')?document.createElement('output'):null;
if(monitor){
  monitor.style.cssText='position:fixed;bottom:10px;left:10px;z-index:20;pointer-events:none;font:12px/1.6 monospace;color:#fff;background:#061320cf;padding:2px 9px;border-radius:4px';
  document.body.append(monitor);
}
const value=v=>({value:v});
const u={lite:value(lite),terrainMix:value(0),eyePosition:value(new THREE.Vector3()),feet:value(new THREE.Vector3()),t:value(0),aspect:value(1),lens:value(1),dpr:value(1),warp:value(0),pulse:value(0),age:value(5),
  hit:value(new THREE.Vector2()),mood:value(new THREE.Vector4(0,0,0,0)),scale:value(.162),slant:value(.14),altitude:value(.2)};
let index=0,playing=true,phase=0,time=1,hold=0,last=performance.now(),warp=0,flash=0;
const ZOOM_FAR=-.75,ZOOM_NEAR=1.35;
let yaw=0,pitch=0,zoom=ZOOM_FAR,aimX=0,aimY=0,aimZ=ZOOM_FAR,mx=0,my=0,px=0,py=0;
let perf=1,renderer,scene,peaks,camera,traveler,lastToast,charge=false,orrery,radiance,atmosphere,explorer,inside=false;
const gestures=new Map();
let anchor,pinch=0,moved=false,contextLost=false,dirty=true;
const canPlay=()=>playing&&!help.open&&!contextLost&&!document.hidden;
// Interrupted gestures must never complete as a new click, charge or jump.
function cancelInput(){
  dirty=true;
  charge=moved=false;pinch=hold=0;
  for(const id of gestures.keys())if(canvas.hasPointerCapture(id))canvas.releasePointerCapture(id);
  gestures.clear();
  $('.charge').style.opacity=0;
  explorer?.stop();
}
function interrupt(){
  cancelInput();
  sampleTime=frames=slowWindows=fastWindows=0;
  meterStarted=false;meterTime=meterFrames=meterPeak=0;
  score.setActive(false);
}
const moods=[0,0,0,0,0];
const moonPaths=[
  '<circle cx="12" cy="12" r="7.6" fill="currentColor" stroke="none"/>',
  '<path d="M12 2A10 10 0 1 1 12 22Q25 12 12 2" fill="currentColor" stroke="none"/>',
  '<path d="M12 2A10 10 0 1 1 12 22Z" fill="currentColor" stroke="none"/>',
  '<path d="M12 2A10 10 0 1 1 12 22Q-1 12 12 2" fill="currentColor" stroke="none"/>',
  '<circle cx="12" cy="12" r="10" fill="currentColor"/>'
];
function label(el,str,key){el.setAttribute('aria-label',str);el.title=str+(key?' ('+key+')':'')}
function toast(message,duration=1800){
  $('#toast').textContent=message;$('#toast').style.opacity=1;clearTimeout(lastToast);
  lastToast=setTimeout(()=>$('#toast').style.opacity=0,duration);
}
function home(){
  explorer?.freeLook();
  aimX=Math.round(yaw/(2*Math.PI))*2*Math.PI;aimY=mx=my=0;aimZ=ZOOM_FAR;
  $('#reset').hidden=true;
}
function select(n,silent=false){
  dirty=true;
  index=(n+5)%5;
  $('#chapter').textContent=chapters[index];
  $('#current').textContent='0'+(index+1);
  $('#elapsed').style.width=index*25+'%';
  track.querySelectorAll('button').forEach((b,i)=>b.setAttribute('aria-current',i===index?'true':'false'));
  if(!silent){
    score.chime(index);flash=reduced?0:1;
    $('.caption').animate([{opacity:0,transform:'translateY(7px)'},{opacity:1,transform:'none'}],{duration:650,easing:'ease-out'});
  }
}
chapters.forEach((name,i)=>{
  const b=document.createElement('button');b.setAttribute('aria-label',name);
  b.innerHTML='<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/>'+moonPaths[i]+'</svg>';
  b.onclick=()=>select(i);track.append(b);
});
track.addEventListener('click',e=>{
  if(e.target.closest('button'))return;
  const rect=track.querySelector('.ruler').getBoundingClientRect();
  select(Math.round(clamp((e.clientX-rect.x)/rect.width,0,1)*(chapters.length-1)));
});
function paintPlay(){
  label($('#play'),playing?'暂停游戏':'继续游戏','P');
  $('#play path').setAttribute('d',playing?'M7 5h3v14H7zm7 0h3v14h-3z':'M7 4l13 8-13 8z');
}
$('#play').onclick=()=>{playing=!playing;interrupt();paintPlay();toast(playing?'继续探索':mobile?'已暂停':'已暂停 · 按 P 继续')};
$('#prev').onclick=()=>select(index-1);$('#next').onclick=()=>select(index+1);
$('#reset').onclick=()=>{
  interrupt();
  explorer?.reset();orrery?.reset();radiance?.reset();
  home();yaw=aimX;zoom=aimZ;pitch=px=py=flash=warp=0;
  inside=false;u.age.value=5;u.warp.value=u.pulse.value=0;
  clearTimeout(lastToast);$('#toast').style.opacity=0;
};
const soundButton=$('#sound');
function setSound(on){
  score.setEnabled(on);
  soundButton.setAttribute('aria-pressed',on);
  label(soundButton,on?'关闭声音':'开启声音','M');
}
function unlockSound(){
  score.unlock().catch(()=>{
    if(!score.enabled)return;
    setSound(false);
    toast('当前浏览器无法播放声音');
  });
}
soundButton.onclick=()=>{
  setSound(!score.enabled);
  if(score.enabled)unlockSound();
};
// Capture before jump/navigation handlers. A touch may only authorize
// audio on release, so retry then if the context is still suspended.
function enableOnGesture(e){
  if(!score.enabled||score.ctx?.state==='running'||!canPlay())return;
  if(e.type==='keydown'){
    if(e.repeat||e.altKey||e.ctrlKey||e.metaKey||e.code==='KeyM')return;
  }else if(soundButton.contains(e.target))return;
  unlockSound();
}
for(const event of ['pointerdown','pointerup','keydown','touchend']){
  addEventListener(event,enableOnGesture,{capture:true,passive:true});
}
$('#guide').onclick=()=>{interrupt();help.showModal()};
$('#close').onclick=()=>help.close();
help.onclick=e=>{
  if(e.target!==help)return;
  const r=help.getBoundingClientRect();
  if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)help.close();
};
$('#full').onclick=async()=>{
  try{document.fullscreenElement?await document.exitFullscreen():await document.documentElement.requestFullscreen()}
  catch{toast('当前窗口不支持全屏')}
};
document.addEventListener('fullscreenchange',()=>{
  const full=!!document.fullscreenElement;
  label($('#full'),full?'退出全屏':'全屏','F');
  $('#full path').setAttribute('d',full?'M9 4v5H4m11-5v5h5m0 6h-5v5m-6 0v-5H4':'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5');
});
if(!document.fullscreenEnabled)$('#full').hidden=true;
addEventListener('keydown',e=>{
  if(e.altKey||e.ctrlKey||e.metaKey||!explorer||contextLost)return;
  if(help.open){if(e.code==='KeyH'&&!e.repeat)help.close();return}
  const code=e.code;
  if(['KeyW','KeyS','KeyA','KeyD','KeyC','ShiftLeft','ShiftRight','ArrowUp','ArrowDown','ArrowLeft','ArrowRight'].includes(code)){
    e.preventDefault();if(canPlay()&&!e.repeat)explorer.keys.add(code);return;
  }
  if(code==='Space'){e.preventDefault();if(!e.repeat&&canPlay())explorer.jump();return}
  if(e.repeat)return;
  if(code==='KeyG'&&canPlay()){explorer.fly();return}
  if(code==='Home'){e.preventDefault();$('#reset').click();toast('已返回起点');return}
  if(code==='Escape'){document.body.classList.remove('clean');cancelInput()}
  if(code==='KeyR'&&!e.shiftKey){home();return}
  if(code==='KeyI')document.body.classList.toggle('clean');
  const b={KeyF:'#full',KeyR:'#reset',KeyH:'#guide',KeyM:'#sound',KeyQ:'#prev',KeyE:'#next',KeyP:'#play'}[code];
  if(b){e.preventDefault();$(b).click()}
});
addEventListener('keyup',e=>{
  explorer?.keys.delete(e.code);
  if(e.code==='Space')explorer?.release();
});
function separation(){
  const [a,b]=[...gestures.values()];
  return Math.hypot(a.x-b.x,a.y-b.y);
}
function ripple(x,y,note=index){
  u.hit.value.set((x/innerWidth*2-1)*u.aspect.value,1-y/innerHeight*2);
  u.age.value=0;score.chime(note);
}
canvas.addEventListener('pointerdown',e=>{
  if(!explorer||contextLost||(e.button!==0&&e.button!==2)||gestures.size>=2)return;
  canvas.setPointerCapture(e.pointerId);
  gestures.set(e.pointerId,{x:e.clientX,y:e.clientY});
  if(gestures.size===2){pinch=separation();charge=false;moved=true;return}
  anchor={x:e.clientX,y:e.clientY,start:performance.now()};moved=false;charge=e.button===0&&canPlay();hold=0;
  $('.charge').style.left=e.clientX+'px';$('.charge').style.top=e.clientY+'px';
});
canvas.addEventListener('pointermove',e=>{
  const p=gestures.get(e.pointerId);
  if(!p){if(!mobile&&!reduced){mx=(e.clientX/innerWidth-.5)*.034;my=(e.clientY/innerHeight-.5)*.018}return}
  const dx=e.clientX-p.x,dy=e.clientY-p.y;
  p.x=e.clientX;p.y=e.clientY;
  if(gestures.size===2){
    const d=separation();aimZ=clamp(aimZ+Math.log(Math.max(d,1)/Math.max(pinch,1)),ZOOM_FAR,ZOOM_NEAR);pinch=d;
  }else{
    if(Math.hypot(p.x-anchor.x,p.y-anchor.y)>(e.pointerType==='touch'?10:5)){moved=true;charge=false}
    if(!moved)return;
    explorer?.freeLook();
    const speed=3.32/Math.max(440,innerHeight);
    aimX-=dx*speed;aimY=clamp(aimY+dy*speed*.66,-1.15,1.22);
  }
  $('#reset').hidden=false;
});
function stop(e){
  if(!gestures.has(e.pointerId))return;
  gestures.delete(e.pointerId);
  if(!moved&&charge&&e.type==='pointerup'){
    if(canPlay()&&explorer?.navigateAt(e.clientX,e.clientY)){
      aimY=clamp(aimY,-.32,.46);
    }else ripple(e.clientX,e.clientY);
  }
  charge=false;
}
for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,stop);
addEventListener('blur',interrupt);
addEventListener('pagehide',interrupt);
document.addEventListener('visibilitychange',()=>{
  if(document.hidden)interrupt();
  else {last=performance.now();dirty=true}
});
canvas.addEventListener('webglcontextlost',e=>{
  e.preventDefault();contextLost=true;interrupt();
  if(help.open)help.close();
  $('#status').textContent='正在恢复画面…';
  document.body.classList.remove('ready');
});
canvas.addEventListener('webglcontextrestored',()=>{
  // Three reinstates the GL resources in its own restoration handler.
  // Resume on the following frame, after that handler has completed.
  requestAnimationFrame(()=>{
    if(!renderer||renderer.getContext().isContextLost())return;
    contextLost=false;last=performance.now();
    if(camera&&radiance){atmosphere.invalidate();resize();document.body.classList.add('ready')}
  });
});
canvas.addEventListener('wheel',e=>{
  e.preventDefault();aimZ=clamp(aimZ-clamp(e.deltaY*(e.deltaMode?16:1),-150,150)*.00145,ZOOM_FAR,ZOOM_NEAR);
  $('#reset').hidden=false;
},{passive:false});
canvas.addEventListener('contextmenu',e=>e.preventDefault());

function resize(){
  dirty=true;
  const w=Math.max(1,innerWidth),h=Math.max(1,innerHeight);
  camera.aspect=u.aspect.value=w/h;
  const pixels=lite?1440000*perf*perf:3200000;
  u.dpr.value=Math.min(devicePixelRatio,1.85,Math.sqrt(pixels/(w*h)));
  // Set size and pixel ratio together to avoid allocating a second canvas
  // at the old dimensions on a high-DPI display.
  renderer.setDrawingBufferSize(w,h,u.dpr.value);
}
let sampleTime=0,frames=0,underLoad=false,slowWindows=0,fastWindows=0;
let meterStarted=false,meterTime=0,meterFrames=0,meterPeak=0;
function reportFrame(seconds){
  // Start after the first browser callback, excluding initial shader compilation.
  if(!meterStarted){meterStarted=true;return}
  meterTime+=seconds;meterFrames++;meterPeak=Math.max(meterPeak,seconds);
  if(meterTime<1)return;
  monitor.textContent=(meterFrames/meterTime).toFixed(1)+' FPS · '+canvas.width+'×'+canvas.height+' · 最慢帧 '+(meterPeak*1000).toFixed(1)+' ms';
  meterTime=meterFrames=meterPeak=0;
}
// Target 60 Hz. Start at 720p on a large laptop display. Scale the
// pixel budget, never the native DPR of an already smaller display.
const budgets=[.5,.56,.63,.71,.8,.9,1];
let tier=4,probeTime=-Infinity,retryDelay=8000;
function setLite(enabled){
  lite=u.lite.value=enabled;
  radiance.setLite(lite);
  atmosphere.setMirrorBudget(underLoad||lite,lite);
  slowWindows=fastWindows=0;
  tier=4;
  perf=lite?budgets[tier]:1;
  resize();
}
function tuneFrameBudget(real){
  sampleTime+=Math.min(real,.05);
  frames++;
  if(sampleTime<.80)return;
  const fps=frames/sampleTime;
  sampleTime=frames=0;
  slowWindows=fps<57.5?slowWindows+1:0;
  fastWindows=fps>=59?fastWindows+1:0;
  const strained=fps<49||slowWindows>=2;
  if(strained){
    underLoad=true;
    if(last-probeTime<4000){
      retryDelay=Math.min(120000,retryDelay*2);
      probeTime=-Infinity;
    }
    if(!lite){setLite(true);return}
    // Skip tiers that would render exactly the same native image.
    const native=innerWidth*innerHeight*Math.min(devicePixelRatio,1.85)**2;
    let next=Math.max(0,tier-(fps<36?2:1));
    while(next>0&&1440000*budgets[next]**2>=native)next--;
    if(next===tier||1440000*budgets[next]**2>=native)return;
    tier=next;
  }else{
    if(fastWindows>=3)underLoad=false;
    if(!lite){atmosphere.setMirrorBudget(underLoad);return}
    // Probe conservatively on vsync-capped displays. Avoid a continuous
    // cycle of reallocations when a faster tier just misses 60 Hz.
    if(fastWindows*.8<(fps>=72&&retryDelay===8000?2.4:retryDelay/1000))return;
    if(tier===budgets.length-1){
      if(!preferLite){probeTime=last;setLite(false)}
      return;
    }
    if(canvas.width>=Math.floor(innerWidth*Math.min(devicePixelRatio,1.85))){tier=budgets.length-1;perf=1;return}
    probeTime=last;
    tier++;
  }
  slowWindows=fastWindows=0;
  perf=budgets[tier];
  resize();
}
const chargeRing=$('.charge'),powerMeter=$('#power');
const eyeAtStart=new THREE.Vector3(0,3.8,22.);
const blend=(a,b,c,d,e)=>a*moods[0]+b*moods[1]+c*moods[2]+d*moods[3]+e*moods[4];
function animate(now){
  const real=(now-last)*.001,dt=clamp(real,0,.07);
  last=now;
  if(document.hidden||contextLost)return;
  const active=canPlay();
  // Paused scenes can still orbit, zoom, resize and switch chapters.
  // Reuse the last composited image only after all transitions converge.
  if(!active&&!dirty&&moods[index]>.999999&&flash+warp<.00001&&u.pulse.value===0
    &&Math.abs(aimX-yaw)+Math.abs(aimY-pitch)+Math.abs(aimZ-zoom)+Math.abs(mx-px)+Math.abs(my-py)<.000001)return;
  dirty=active;
  if(monitor&&active&&real>0&&document.body.classList.contains('ready'))reportFrame(real);
  if(active&&real<.5&&real>0&&now>900)tuneFrameBudget(real);
  if(charge||hold){
    hold=charge&&active?clamp((now-anchor.start-240)/1500,0,1):0;
    chargeRing.style.opacity=hold>0?1:0;
    powerMeter.style.strokeDashoffset=1-hold;
  }
  if(hold>=1){charge=false;moved=true;select(index+1);ripple(anchor.x,anchor.y)}
  flash=damp(flash,0,3.5,dt);
  warp=damp(warp,Math.max(hold,flash*.7),7,dt);
  u.warp.value=warp;
  score.setActive(active&&document.hasFocus());
  if(active){
    time+=dt*(1+warp*8)*(.99-.86*moods[3]);
  }
  u.age.value+=dt;
  u.pulse.value=Math.max(0,1-u.age.value*.75);
  const rate=reduced?12:2.4;
  for(let j=0;j<5;j++)moods[j]=damp(moods[j],index===j?1:0,rate,dt);
  phase=blend(0,1,2,3,4);
  u.t.value=time;u.mood.value.set(moods[1],moods[2],moods[3],moods[4]);
  const portrait=clamp((1.25-camera.aspect)/.75,0,1);
  u.slant.value=blend(.155,-.29,.52,.025,-.11)+.015*Math.sin(time*.11)+warp*.17;
  u.scale.value=blend(.158,.132,.209,.068,.112)*(1.-portrait*.21)*(1+.009*Math.sin(time*.45)+warp*.11);
  u.altitude.value=blend(.197,.201,.242,.212,.14)+portrait*.039;
  const route=explorer.routeAngle;
  if(route!==null&&active){
    const delta=route-aimX;
    aimX+=Math.atan2(Math.sin(delta),Math.cos(delta))*(1-Math.exp(-3.1*dt));
    $('#reset').hidden=false;
  }
  yaw=damp(yaw,aimX,7.6,dt);pitch=damp(pitch,aimY,7.6,dt);zoom=damp(zoom,aimZ,8,dt);
  px=damp(px,mx,3,dt);py=damp(py,my,3,dt);
  const gameDt=active?dt:0;
  explorer.update(gameDt,yaw+px,time);
  explorer.camera(dt,yaw+px,pitch+py,zoom,portrait);
  u.lens.value=Math.tan(camera.fov*Math.PI/360);
  const feet=explorer.position;
  const r=Math.hypot(feet.x,feet.y-3.8-460*Math.sin(u.altitude.value),feet.z-22+460*Math.cos(u.altitude.value));
  if(active&&!inside&&r<440*u.scale.value){
    inside=true;radiance.transit();select(index+1);score.complete();toast('穿过日蚀 · '+chapters[index],2400);
  }else if(r>117)inside=false;
  score.update(time,phase,explorer.velocity.length());
  u.eyePosition.value.copy(camera.position);
  const smooth=THREE.MathUtils.smoothstep;
  u.terrainMix.value=Math.max(smooth(feet.length(),1.8,12),smooth(camera.position.distanceTo(eyeAtStart),7,18));
  // The opening matte covers the entire relief. Keep its meshes pickable.
  peaks.material.visible=u.terrainMix.value>=.002;
  orrery.update(gameDt,camera,canvas.height,atmosphere.mirrorHeight);
  const stable=active&&moods[index]>.99999&&flash+warp<.00001;
  const idle=stable&&underLoad&&explorer.velocity.lengthSq()<.0001;
  atmosphere.reflect(renderer,scene,camera,now,idle,stable&&lite);
  radiance.render(camera,gameDt,explorer);
}
async function init(){
  // Depth and MSAA live on the scene targets. Only the opaque composite
  // quad reaches the default framebuffer.
  renderer=new THREE.WebGLRenderer({canvas,antialias:false,depth:false,powerPreference:'high-performance',alpha:false});
  scene=new THREE.Scene();camera=new THREE.PerspectiveCamera(44,1,.075,4800);
  atmosphere=await makeSky(u);
  const cliff=makeCliff();
  traveler=makeTraveler();
  scene.add(traveler.group,cliff,atmosphere.sky,atmosphere.sea);
  const rocks=cosmos(scene,u);
  peaks=makeMountains(scene,u);
  for(const obj of [cliff,traveler.group,...peaks.meshes,...rocks.meshes]){
    obj.traverse(o=>o.layers.enable(1));
  }
  orrery=makeOrrery(scene,u,()=>{
    score.chime(index);radiance.transit();
  });
  explorer=makeExplorer({scene,orrery,traveler,cliff,peaks,rocks,camera,score,toast,u,active:canPlay});
  radiance=makeRadiance(renderer,scene,u,reduced);
  setLite(preferLite);addEventListener('resize',resize);
  moods[0]=1;select(0,true);paintPlay();
  await renderer.compileAsync(scene,camera);
  animate(performance.now());
  if(!contextLost)document.body.classList.add('ready');
  renderer.setAnimationLoop(animate);
}
init().catch(error=>{
  console.error(error);
  $('#status').textContent=renderer?'场景加载失败，请刷新重试':'请在支持 WebGL 2 的浏览器中打开';
});
