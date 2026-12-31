import * as THREE from './vendor/three.module.js';
import {makeWake} from './wake.js';

const {sin,cos,atan2,hypot,max,min,abs}=Math;
const {lerp,damp,clamp,smoothstep}=THREE.MathUtils;
const $=s=>document.querySelector(s), SEA=-6.5;
const direction=(from,to)=>atan2(sin(to-from),cos(to-from));

export function makeExplorer({scene,orrery,traveler,cliff,peaks,rocks,camera,score,toast,u,active}){
  const impact={id:0,power:0};
  function pulse(power){impact.id++;impact.power=power}
  const keys=new Set(),pos=traveler.group.position,v=new THREE.Vector3(),stick=new THREE.Vector2();
  const wake=makeWake(scene,u),ray=new THREE.Raycaster(),pointer=new THREE.Vector2();
  const view=new THREE.Vector3(),origin=new THREE.Vector3(),core=new THREE.Vector3();
  const seaPlane=new THREE.Plane(new THREE.Vector3(0,1,0),-SEA);
  const horizon=new THREE.Sphere(core),coreHit=new THREE.Vector3();
  const solids=[cliff,...peaks.meshes,...rocks.meshes];
  const shadow=new THREE.Mesh(new THREE.PlaneGeometry(1.7,1.55),new THREE.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{opacity:{value:0}},
    vertexShader:'varying vec2 xy;void main(){xy=uv-.5;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:'uniform float opacity;varying vec2 xy;void main(){gl_FragColor=vec4(.003,.005,.009,opacity*exp(-dot(xy,xy)*18.));}'
  }));
  shadow.rotation.x=-Math.PI/2;shadow.renderOrder=2;scene.add(shadow);
  const travel=new THREE.Vector3(),normal=new THREE.Vector3(),up=new THREE.Vector3(0,0,1);
  // A stride owns its effects. The wake appears under the planted boot
  // even when the player changes direction halfway through a running step.
  const contactPoint=new THREE.Vector3();
  const action={onStep(ankle,speed){
    if(water){
      contactPoint.copy(ankle).applyQuaternion(traveler.group.quaternion).add(pos);
      wake.step(contactPoint.x,SEA,contactPoint.z,0,speed);score.splash(speed,false);
    }else score.step(speed);
  }};
  let spiral=1;
  const footing={grade:0,cross:0,contact:0,angle:0,speed:0,height:peaks.height,nearby:peaks.nearby};
  let hillPitch=0,boomLift=0,clearance=0;
  let grounded=true,water=false,flying=false,level=0,grace=0,held=-1,boost=0,fall=0;
  let yaw=0,face=0,follow=0,started=false,target=null,ride=null,autoTurn=false;
  let returnLook=null,lean=0,footY=0,focusY=0,bank=0,flightPose=0,rush=0;
  let stickId=null,buttonId=null,flightPress=false,runTime=0;
  function terrain(x,z){
    return abs(x)<12&&abs(z)<10?max(SEA,cliff.userData.height(x,z)):max(SEA,peaks.height(x,z));
  }
  function floor(x,z,y){return max(terrain(x,z),rocks.floor(x,z,y))}
  function setFlight(on,announce=true){
    if(on)ride=null;
    flying=on;grounded=false;started=true;level=0;grace=boost=0;
    v.y=on?max(4,min(11,v.y)):-3;
    if(on){score.jump(0);pulse(.42)}else held=-1;
    flightPress=false;
    jumpButton.setAttribute('aria-label',on?'轻按落地，长按上升':'轻按跳跃，长按飞行');
    $('#tapAction').textContent=on?'落地':'跳跃';
    $('#holdAction').textContent=on?'长按上升':'长按飞行';
    $('#actionHint').textContent=on?'落地 · 长按上升':'跳跃 · 长按飞行';
    document.body.classList.toggle('airborne',on);
    if(announce&&on)toast('松开悬停 · 轻按落地',1600);
  }
  function land(speed){
    if(speed>2){
      pulse(min(.96,speed*.027));
      wake.land(pos.x,pos.y,pos.z,speed,water);
      water?score.splash(speed,true):score.land();
      fall=min(.19,speed*.006);
    }
    if(flying)setFlight(false,false);
    grounded=true;grace=.42;boost=0;v.y=0;
  }
  function jump(){
    if(!active()||held>=0)return;
    returnLook=null;target=ride=null;held=0;started=true;flightPress=flying;
    if(flying)return;
    level=min(3,level+1);
    if(level===2)spiral=0;
    const speed=[0,9.4,18.5,32][level];
    const wasWet=water&&grounded;
    wake.launch(pos.x,pos.y,pos.z,level,wasWet);
    if(wasWet)score.splash(speed,true);
    if(level>1){
      const a=inputAngle()??(hypot(v.x,v.z)>1?atan2(-v.x,-v.z):yaw);
      face=a;
      const thrust=level===2?22:54;
      v.x=-sin(a)*thrust;v.z=-cos(a)*thrust;
      boost=level===2?.65:1.52;
      rush=level===2?.48:1;
    }
    grounded=false;water=false;grace=0;v.y=speed;score.jump(level);pulse([0,.23,.72,1.24][level]);
  }
  function release(cancelled=false){
    if(buttonId!==null&&!cancelled)return;
    const landNow=!cancelled&&flightPress&&flying&&held>=0&&held<.25;
    held=-1;flightPress=false;
    if(landNow)setFlight(false,false);
  }
  function input(){
    const has=(a,b)=>Number(keys.has(a)||keys.has(b));
    return [has('KeyD','ArrowRight')-has('KeyA','ArrowLeft')+stick.x,
      has('KeyW','ArrowUp')-has('KeyS','ArrowDown')-stick.y];
  }
  function inputAngle(){
    const [x,z]=input();return hypot(x,z)>.06?yaw-atan2(x,z):null;
  }
  function stop(){
    if(target){
      v.x=v.z=0;
      if(flying)v.y=0;
    }
    keys.clear();stick.set(0,0);stickId=buttonId=null;
    returnLook=null;$('#knob').style.transform='';runTime=0;release(true);target=null;autoTurn=false;
  }
  function reset(){
    stop();if(flying)setFlight(false,false);
    ride=null;
    pos.set(0,0,0);v.set(0,0,0);traveler.group.rotation.set(0,0,0);
    yaw=face=follow=footY=focusY=bank=flightPose=lean=level=boost=rush=grace=fall=0;
    started=water=false;grounded=true;spiral=1;
    travel.set(0,0,0);hillPitch=clearance=boomLift=footing.grade=footing.cross=footing.contact=0;
    wake.reset();traveler.reset();$('#reset').hidden=true;
  }
  function navigateAt(x,y){
    pointer.set(x/innerWidth*2-1,1-y/innerHeight*2);
    ray.setFromCamera(pointer,camera);
    const seaHit=ray.ray.intersectPlane(seaPlane,new THREE.Vector3());
    const hit=ray.intersectObjects(solids,true).find(h=>h.point.y>=SEA-.01&&h.distance>.15);
    let p=null,air=false,eclipse=false,sky=false,stone=null;
    // Pick only what is visible. Once inside the event horizon, allow a
    // click in any direction to steer the traveler back out.
    horizon.radius=454*u.scale.value;
    const depth=min(hit?.distance??Infinity,seaHit?camera.position.distanceTo(seaHit):Infinity);
    const enters=!horizon.containsPoint(camera.position)&&ray.ray.intersectSphere(horizon,coreHit);
    const eclipseDepth=enters?camera.position.distanceTo(coreHit):Infinity;
    const portal=orrery.pick(ray.ray,min(depth,eclipseDepth));
    if(portal){
      const through=portal.clone().sub(pos);
      p=portal.clone().addScaledVector(through.normalize(),42);
      air=true;
    }else if(eclipseDepth<depth){
      // Fly through the event horizon, emerging clear of the far rim.
      p=core.clone().addScaledVector(core.clone().sub(pos).normalize(),125);air=eclipse=true;
    }else if(hit&&(!seaHit||hit.distance<camera.position.distanceTo(seaHit))){
      p=hit.point.clone();air=hit.object.isInstancedMesh;
      if(air){
        stone={mesh:hit.object,index:hit.instanceId};
        if(!rocks.platform(stone.mesh,stone.index,p))return false;
      }
    }else if(seaHit){
      p=seaHit;
      // Grazing rays can hit the infinite sea thousands of metres away.
      const range=hypot(p.x-pos.x,p.z-pos.z);
      if(range>420){p.lerp(pos,1-420/range);p.y=SEA}
    }else{
      sky=true;
      p=pos.clone().addScaledVector(ray.ray.direction,155);
      p.y=min(390,max(pos.y+12,p.y));
    }

    const distance=p.distanceTo(pos);
    if(distance<.35)return false;
    // A nearby tap on the same mountainside should run up the slope.
    const hike=grounded&&!air&&!sky&&distance<38&&hit&&peaks.meshes.includes(hit.object)&&
      abs(peaks.height(pos.x,pos.z)-pos.y)<.04;
    if(held>=0)release(true);
    ride=returnLook=null;boost=0;target={p,sky,eclipse,portal,hike,stone};autoTurn=true;started=true;
    if(!flying&&(air||sky||distance>62||(!hike&&p.y>pos.y+3)))setFlight(true,false);
    return true;
  }
  const joystick=$('#joystick'),jumpButton=$('#jump');
  function moveStick(e){
    if(e.pointerId!==stickId)return;
    const r=joystick.getBoundingClientRect();
    if(!r.width||!r.height){stick.set(0,0);return}
    stick.set((e.clientX-r.x-r.width/2)/(r.width*.34),(e.clientY-r.y-r.height/2)/(r.height*.34)).clampLength(0,1);
    $('#knob').style.transform='translate('+stick.x*r.width*.29+'px,'+stick.y*r.height*.29+'px)';
  }
  joystick.onpointerdown=e=>{if(!active()||stickId!==null)return;stickId=e.pointerId;joystick.setPointerCapture(stickId);moveStick(e)};
  joystick.onpointermove=moveStick;
  jumpButton.onpointerdown=e=>{
    if(!active()||buttonId!==null||held>=0)return;
    buttonId=e.pointerId;jumpButton.setPointerCapture(buttonId);jump();
  };
  for(const e of ['pointerup','lostpointercapture','pointercancel']){
    joystick.addEventListener(e,ev=>{if(stickId===ev.pointerId){stickId=null;stick.set(0,0);$('#knob').style.transform=''}});
    jumpButton.addEventListener(e,ev=>{if(buttonId===ev.pointerId){buttonId=null;release(e!=='pointerup')}});
  }
  function advance(dt){

    if(held>=0){
      held+=dt;
      if(held>.45&&!flying)setFlight(true);
    }
    if(grounded&&(grace-=dt)<=0)level=0;
    const [x,z]=input(),strength=min(1,hypot(x,z));
    let a=strength>.06?yaw-atan2(x,z):null;
    runTime=strength>.06&&stick.lengthSq()===0?min(runTime+dt,1.1):0;
    const sprint=keys.has('ShiftLeft')||keys.has('ShiftRight')?1:
      max(smoothstep(runTime,.22,1.1),smoothstep(stick.length(),.59,.93));
    const sink=keys.has('KeyC');
    let speed=(flying?lerp(22,56,sprint):lerp(5.9,13.6,sprint))*strength;
    // An airborne tap should land without an upward kick.
    let rise=held>=0&&(!flightPress||held>=.25)?23:sink?-23:0;
    if(a!==null||sink){target=ride=null;returnLook=null}
    // Keep a clicked platform in its moving frame while descending and
    // standing still. Manual movement, takeoff and reset detach the rider.
    if(ride){
      const {stone,p}=ride,oldY=p.y;
      if(rocks.platform(stone.mesh,stone.index,p)){
        pos.x=p.x;pos.z=p.z;pos.y+=p.y-oldY;
      }else ride=null;
    }
    if(target?.stone&&!rocks.platform(target.stone.mesh,target.stone.index,target.p)){
      target=null;v.set(0,0,0);
    }
    if(target){
      const {p,sky,eclipse,portal,hike,stone}=target,dx=p.x-pos.x,dz=p.z-pos.z,r=hypot(dx,dz);
      const pass=eclipse||!!portal,waypoint=sky||pass;
      const dy=p.y+(stone ? .72 : 0)-pos.y;
      const arrivedY=(!waypoint&&!stone)||abs(dy)<.26||(dy<0&&pos.y<=footY+.5);
      const tolerance=stone ? .045 : hike ? .065 : .29;
      if(r<tolerance&&arrivedY){
        if(stone)ride=target;
        if(pass){
          const center=portal||core;
          if(autoTurn&&hypot(pos.x-center.x,pos.z-center.z)>.25)returnLook=atan2(pos.x-center.x,pos.z-center.z);
        }
        if(flying){
          if(waypoint)v.y=rise=0;
          else setFlight(false,false);
        }
        target=null;
        v.x=v.z=0;
      }else{
        if(r>.01)a=atan2(-dx,-dz);
        const remaining=hike?hypot(r,(p.y-pos.y)*.7):r;
        speed=min(eclipse?56:portal?44:flying?38:12.5,remaining*4.8);
        if(flying&&(waypoint||stone)){
          // Share arrival time across axes. Horizontal distance alone goes
          // to zero too early when aiming straight up or down through a gate.
          const vertical=pass?29:dy>0?32:25;
          const gain=min(4.8,vertical/max(.01,abs(dy)),r>.01?speed/r:4.8);
          speed=r*gain;rise=dy*gain;
        }else if(flying){
          rise=clamp((p.y+min(4,.95+r*.11)-pos.y)*max(1.6,38/r),-22,26);
        }
      }
    }
    if(returnLook!==null)face+=direction(face,returnLook)*(1-Math.exp(-dt*3));
    if(a!==null){
      started=true;
      face+=direction(face,a)*(1-Math.exp(-dt*15));
    }
    if(boost>0){
      boost=max(0,boost-dt);
      const dir=atan2(-v.x,-v.z),arc=dir+(a===null?0:direction(dir,a)*(1-Math.exp(-dt*4)));
      const force=hypot(v.x,v.z)*Math.exp(-dt*.29);
      v.x=-sin(arc)*force;v.z=-cos(arc)*force;
    }else{
      const brake=a===null&&!water&&abs(peaks.height(pos.x,pos.z)-pos.y)<.025;
      const rate=grounded?(brake?39:16):flying?7.5:level>=2?1.35:5;
      v.x=damp(v.x,a===null?0:-sin(a)*speed,rate,dt);
      v.z=damp(v.z,a===null?0:-cos(a)*speed,rate,dt);
    }
    let dx=v.x*dt,dz=v.z*dt;
    const stride=hypot(dx,dz);
    const base=peaks.height(pos.x,pos.z);
    let ground=peaks.height(pos.x+dx,pos.z+dz);
    // The mountains are a continuous triangulated surface. Spend the step
    // along that surface, not in the horizontal plane. The launch crag and
    // floating stones have genuine drop-offs and keep their own edge logic.
    const onSlope=grounded&&abs(pos.y-base)<.025&&(base>SEA||ground>SEA);
    const rising=!grounded&&!flying&&level>0&&v.y>0;
    if(stride>1e-7&&(onSlope||ground>pos.y)){
      const budget=onSlope?stride:rising?dt*v.y*.65:dt*(flying?32:16);
      let fraction=1;
      for(let i=0;i<4;i++){
        const dy=onSlope?ground-base:max(0,ground-pos.y);
        const cost=onSlope?hypot(stride*fraction,dy*(dy>0?1.03:.88)):dy;
        if(cost<=budget+.0001)break;
        fraction*=budget/cost;
        ground=peaks.height(pos.x+dx*fraction,pos.z+dz*fraction);
      }
      dx*=fraction;dz*=fraction;
    }
    const nextX=pos.x+dx,nextZ=pos.z+dz;
    const h=floor(nextX,nextZ,pos.y+(grounded?.48:.08));
    if(grounded&&!onSlope&&h<pos.y-.45)grounded=false;
    if(flying){
      v.y=damp(v.y,rise,7,dt);
      if(pos.y>380&&v.y>0)v.y*=clamp((420-pos.y)/40,0,1);
    }else if(!grounded)v.y=max(-53,v.y-dt*23.5);
    const lastY=pos.y;
    pos.x=nextX;pos.z=nextZ;
    const y=pos.y+v.y*dt;
    water=h<=SEA+.002;
    if(flying&&!sink&&(rise>=0||target)){
      pos.y=max(h+.48,y);
    }else if(grounded||y<=h){
      pos.y=h;
      if(!grounded)land(abs(v.y));
    }else pos.y=y;
    footY=h;
    travel.set(dx/dt,onSlope?(pos.y-lastY)/dt:0,dz/dt);
    rush=damp(rush,0,2.9,dt);fall=damp(fall,0,10,dt);
  }
  function update(dt,angle,time){
    yaw=angle;
    core.set(0,3.8+460*sin(u.altitude.value),22-460*cos(u.altitude.value));
    const before=face;
    const n=Math.ceil(dt*100);
    for(let j=0;j<n;j++)advance(dt/n);
    const speed=hypot(v.x,v.z);
    const glide=flying||(!grounded&&level>=2);
    // The second air step turns the actor about the waist without steering
    // the player's movement vector or rolling the camera.
    spiral=min(1,spiral+dt/.71);
    const spin=spiral===1?0:2*Math.PI*smoothstep(spiral,0,1);
    const flourish=sin(Math.PI*spiral)**2;
    flightPose=damp(flightPose,glide?1:0,8,dt);
    follow=damp(follow,started?1:0,2.65,dt);
    const tilt=flightPose*smoothstep(speed,1,42);
    lean=damp(lean,tilt,6,dt);
    bank=damp(bank,clamp(direction(face,yaw),-.6,.6)*tilt,5,dt);
    // A short contact patch for the soles, a longer one for the torso.
    // Using different scales keeps each ankle responsive without shaking
    // the shoulders at every triangle boundary.
    const rockY=peaks.height(pos.x,pos.z);
    const mountain=grounded&&!water&&abs(rockY-pos.y)<.025;
    const sx=sin(face),cz=cos(face);
    const gx=mountain?(peaks.height(pos.x+.32,pos.z)-peaks.height(pos.x-.32,pos.z))/.64:0;
    const gz=mountain?(peaks.height(pos.x,pos.z+.32)-peaks.height(pos.x,pos.z-.32))/.64:0;
    const forward=-sx*gx-cz*gz,across=cz*gx-sx*gz;
    footing.grade=damp(footing.grade,clamp(forward,-3,3),13,dt);
    footing.cross=damp(footing.cross,clamp(across,-2,2),13,dt);
    footing.contact=mountain?smoothstep(hypot(gx,gz),.025,.42):0;
    // Include the last part of a descent, before the root touches down.
    // A level triangle can still border a vertical fold within arm's reach.
    footing.surface=peaks.nearSurface?.(pos.x,pos.y,pos.z)??(rockY>SEA&&pos.y-rockY<6);
    footing.gx=gx;footing.gz=gz;
    footing.angle=face;
    footing.speed=mountain?travel.length():0;
    // Carry the jump stage and the real path velocity into the pose solver.
    Object.assign(action,{vx:grounded?travel.x:v.x,vy:grounded?travel.y:v.y,vz:grounded?travel.z:v.z,
      face,grounded,flying,level,landing:fall,turn:(dt?direction(before,face)/dt:0)+flourish*11,rush,water,flourish});
    traveler.group.rotation.set(-.91*lean*(1-.78*flourish),face+spin,.38*bank-.32*flourish-.099*rush,'YXZ');
    traveler.update(time,max(u.warp.value,.7*lean),min(8.9,speed),dt,
      grounded?0:max(.27,pos.y-footY),flightPose,footing,action);
    u.feet.value.copy(pos);
    wake.update(dt,pos,v,flying,grounded?0:level,water&&grounded);
    shadow.visible=!water&&pos.y-footY<3;
    shadow.material.uniforms.opacity.value=.83/(1+max(0,pos.y-footY)*1.8);
    shadow.quaternion.setFromUnitVectors(up,normal.set(-gx,1,-gz).normalize());
    shadow.position.set(pos.x,footY+.035,pos.z);
    focusY=damp(focusY,pos.y,grounded?11:18,dt);
    if(mountain)focusY=clamp(focusY,pos.y-.52,pos.y+.66);
    if(!grounded)focusY=clamp(focusY,pos.y-.63,pos.y+.34);
    const state=flying?'御风':!grounded?['凌空','起跳','踏空','破空'][level]:water?'踏水':'山岩';
    if($('#world').dataset.motion!==state)$('#world').dataset.motion=state;
    if(started)$('#reset').hidden=false;
  }
  function setCamera(dt,a,pitch,zoom,portrait){
    const q=follow,fast=smoothstep(hypot(v.x,v.z),10,54);
    const radius=lerp(22,7.8+1.9*fast+.75*flightPose,q)*Math.exp(-zoom*.64);
    const elevation=clamp(pitch+lerp(-.078-.045*portrait,.072+.123*flightPose,q),-1.23,1.38);
    const initial=lerp(5.53+portrait*.14,1.58,clamp(zoom*.7,0,1));
    const targetY=lerp(initial,focusY+2.23-.36*flightPose-.55*max(0,zoom)-fall,q);
    origin.set(pos.x,targetY,pos.z);
    view.set(sin(a)*cos(elevation),sin(elevation),cos(a)*cos(elevation));
    // On a mountainside the boom sweeps an arc, preserving the size of
    // the traveler. Anticipate ridges ahead of the camera before they hit.
    if(abs(pos.x)>35||abs(pos.z)>35){
      const sx=sin(a),cz=cos(a),aheadX=travel.x*.13,aheadZ=travel.z*.13;
      const behind=peaks.height(pos.x+sx*3,pos.z+cz*3);
      const ahead=peaks.height(pos.x-sx*3,pos.z-cz*3);
      const contact=1-smoothstep(pos.y-footY,.25,3.8);
      const slope=clamp((behind-ahead)/6,-1,1)*contact;
      const adjust=slope*(slope>0?.39:.25);
      hillPitch=damp(hillPitch,adjust,5,dt);
      const desired=clamp(elevation+hillPitch,-1.23,1.39);
      let ideal=desired;
      // A high obstacle outside the sphere cannot force a vertical view.
      // The margin is larger than the hard near-plane clearance so the
      // spring can start lifting the camera before the terrain reaches it.
      for(let i=1;i<=24;i++){
        const d=radius*i/24,x=pos.x+sx*d,z=pos.z+cz*d;
        const high=d<2.8?peaks.height(x,z):max(peaks.height(x,z),peaks.height(x+aheadX,z+aheadZ)-.35);
        const limit=Math.acos(d/(radius+.85));
        const angle=min(limit,atan2(high+1.25-targetY,d));
        ideal=max(ideal,lerp(desired,angle,smoothstep(d,.45,2.6)));
      }
      const lift=damp(boomLift,ideal-desired,ideal>desired+boomLift?9:4.2,dt);
      boomLift+=clamp(lift-boomLift,-dt*1.65,dt*2.4);
      let angle=clamp(desired+boomLift,-1.23,1.49);
      // Resolve only the final camera clearance immediately. Use the
      // existing terrain cutaway for isolated spurs inside the boom.
      for(let i=0;i<40;i++){
        const reach=radius*cos(angle);
        const rock=peaks.height(pos.x+sx*reach,pos.z+cz*reach);
        if(rock+.45<=targetY+radius*sin(angle)+1.4||angle>=1.52)break;
        angle=min(1.52,angle+.024);
      }
      boomLift=max(0,angle-desired);
      const reach=radius*cos(angle);
      const eyeY=targetY+radius*sin(angle);
      const margin=peaks.height(pos.x+sx*reach,pos.z+cz*reach)+.5-eyeY;
      clearance=max(margin,damp(clearance,0,6,dt));
      camera.position.set(pos.x+sx*reach,eyeY+clearance,pos.z+cz*reach);
    }else{
      hillPitch=clearance=boomLift=0;
      // Lift the boom over the original crag on departure, and shorten it if
      // a nearby summit blocks the sightline to the traveler.
      let dist=radius,dy=view.y*dist;
      const sight=lerp(targetY,pos.y+.87,q);
      for(let i=1;i<=14;i++){
        const f=i/14,step=radius*f;
        const obstacle=terrain(pos.x+view.x*step,pos.z+view.z*step)+.32;
        if(lerp(sight,targetY+dy,f)<obstacle){
          if(f>.24&&obstacle-sight>step*.68){dist=max(1.45,step-radius/14);dy=max(view.y*dist,terrain(pos.x+view.x*dist,pos.z+view.z*dist)+.48-targetY);break}
          dy=min(radius*1.24,(obstacle-sight)/f+sight-targetY);
        }
      }
      camera.position.set(pos.x+view.x*dist,max(SEA+.31,targetY+dy),pos.z+view.z*dist);
    }
    camera.lookAt(origin);
    camera.fov=lerp(44+portrait*5,54+portrait*6+fast*8+rush*8,q)-zoom*6.6-u.warp.value*2.7;
    camera.updateProjectionMatrix();
  }
  return {keys,update,camera:setCamera,jump,release,stop,reset,navigateAt,position:pos,velocity:v,impact,
    fly(){release(true);target=null;returnLook=null;setFlight(!flying)},freeLook(){autoTurn=false;returnLook=null},
    get routeAngle(){return returnLook!==null?returnLook:target&&autoTurn&&hypot(pos.x-target.p.x,pos.z-target.p.z)>.3?atan2(pos.x-target.p.x,pos.z-target.p.z):null}};
}
