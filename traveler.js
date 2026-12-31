import * as THREE from './vendor/three.module.js';
import { makeCostume } from './costume.js';
import { makeScarf } from './scarf.js';
import { makeContact } from './contact.js';

const {sin,cos,PI,hypot,atan,abs,max,min,exp}=Math;
const {clamp,lerp,damp,smoothstep}=THREE.MathUtils;
const vec=()=>new THREE.Vector3(), TAU=2*PI;

// Hinged legs, articulated sleeves and the robe share these joint positions.
// Coordinates are in metres in the traveler's frame, with -Z pointing forward.
export function makeTraveler(){
  const group=new THREE.Group();
  group.name='守望者';
  const surface=makeContact(group);
  const fabric=new THREE.ShaderMaterial({
    side:THREE.DoubleSide,
    vertexShader:`
      attribute vec3 dye;
      varying vec3 tint, norm, world;
      void main(){
        tint=dye;
        world=(modelMatrix*vec4(position,1.)).xyz;
        norm=mat3(modelMatrix)*normal;
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader:`
      varying vec3 tint,norm,world;
      void main(){
        vec3 V=normalize(cameraPosition-world),N=normalize(norm);
        if(dot(N,V)<0.)N=-N;
        float silk=smoothstep(.25,.46,tint.r);
        float sky=.5+.5*N.y;
        float rim=pow(1.-clamp(dot(N,V),0.,1.),3.5);
        vec3 L=normalize(vec3(-.62,.48,-.74));
        float sun=max(0.,dot(N,L));
        float thread=pow(max(0.,dot(normalize(L+V),N)),17.);
        vec3 c=tint*(.52+.55*sky+.27*sun+.16*silk);
        c+=(1.-silk)*vec3(.044,.064,.094)*sky*sky;
        c+=vec3(1.,.61,.32)*(.18*sun*sun+.066*thread+rim*(.24+.3*sky));
        c+=silk*vec3(.125,.018,.004);
        gl_FragColor=sRGBTransferOETF(vec4(pow(max(c,vec3(.0)),vec3(2.2)),1.));
      }`
  });
  const costume=makeCostume(group,fabric),scarf=makeScarf(group,fabric);
  const wind={time:0,weight:0,gust:0};
  const pose={wind,
    pelvis:vec(),neck:vec(),torso:new THREE.Quaternion(),head:new THREE.Quaternion(),
    limbs:[-1,1].map(side=>({side,hip:vec(),knee:vec(),ankle:vec(),shoulder:vec(),elbow:vec(),wrist:vec(),palm:vec(),sole:0,tip:0}))
  };
  const axis=vec(),pole=vec(),knot=vec(),up=vec(),q=new THREE.Quaternion(),rot=new THREE.Euler(0,0,0,'YXZ');
  let phase=0,move=0,run=0,airborne=0,fly=0,hover=0,lead=-1,leadMix=-1,level=0,hang=0,landing=0,turn=0,pressure=0;
  // Solve two fixed-length links in a plane chosen by the knee pole.
  function legIK(b){
    axis.subVectors(b.ankle,b.hip);
    const len=clamp(axis.length(),.13,.846);
    axis.normalize();
    b.ankle.copy(b.hip).addScaledVector(axis,len);
    pole.set(b.side*.14,0,-1);
    pole.addScaledVector(axis,-pole.dot(axis)).normalize();
    const reach=(len*len+.429*.429-.419*.419)/(2*len);
    b.knee.copy(b.hip).addScaledVector(axis,reach)
      .addScaledVector(pole,Math.sqrt(max(0,.429*.429-reach*reach)));
  }
  function armSegment(end,start,side,spread,swing,length){
    const c=cos(spread);
    end.set(side*sin(spread),-c*cos(swing),-c*sin(swing)).multiplyScalar(length).add(start);
  }
  function update(t,energy=0,speed=0,dt=1/60,air=0,glide=0,foot=null,action={}){
    const grounded=action.grounded??air<=0,flying=action.flying??glide>.01;
    const rock=foot?.surface?surface:null;
    if(rock)rock.begin(foot);
    const vy=action.vy??0,stage=action.level??0;
    const groundSpeed=foot?.speed>0?foot.speed:hypot(action.vx??0,action.vz??speed);
    const pace=grounded?groundSpeed:0;
    const slope=foot?.contact??0,grade=(foot?.grade??0)*slope,bank=(foot?.cross??0)*slope;
    const ascent=atan(grade),incline=abs(ascent);
    if(stage!==level){
      if(stage>0){lead=stage>1?-lead:phase<.5?1:-1;hang=0}
      level=stage;
    }
    leadMix=damp(leadMix,lead,18,dt);
    hang=grounded?0:hang+dt;
    const rush=clamp(action.rush??0,0,1);
    move=damp(move,smoothstep(pace,.045,1.05),16,dt);
    run=damp(run,smoothstep(pace,2.15,9),10,dt);
    airborne=damp(airborne,grounded?0:1,grounded?21:17,dt);
    fly=damp(fly,flying?1:0,9,dt);
    // Settle after braking. Let the limbs open faster when taking off again.
    const still=flying&&!grounded?1-smoothstep(hypot(groundSpeed,.68*vy),.35,8):0;
    hover=damp(hover,still,still>hover?6.4:13,dt);
    // The wind keeps ordinary time, even when the celestial clock slows.
    // At cruising speed the traveler's own slipstream takes over.
    wind.time+=dt;
    wind.weight=damp(wind.weight,flying?1-smoothstep(groundSpeed,2,28):0,7,dt);
    wind.gust=.56+.28*sin(wind.time*1.77)+.16*sin(wind.time*3.09+.64);
    landing=damp(landing,clamp((action.landing??0)*7,0,1),23,dt);
    turn=damp(turn,clamp((action.turn??0)*.11,-1,1),8,dt);
    pressure=damp(pressure,min(1,smoothstep(groundSpeed,.3,12)+.15*energy),7,dt);
    const skim=run*(action.water?1:.72);
    // Longer strides at wuxia speeds, without accelerating the feet into a blur.
    const cycle=min(2.48,pace/(1.52+.23*pace));
    const stride=clamp(pace/max(.1,cycle),1.5,5.8);
    const contact=clamp(lerp(.6,.71,run)/stride,.12,.425);
    const oldPhase=phase;
    phase=(phase+dt*cycle)%1;
    const strike=oldPhase>phase?-1:oldPhase<.5&&phase>=.5?1:0;
    const a=TAU*(phase-contact*.5),step=sin(a),swing=cos(a);
    const spring=.5-.5*cos(2*a),breath=sin(t*1.94);
    const falling=smoothstep(-vy,-1.8,6.8);
    const launch=exp(-hang*4.7)*airborne;
    const glideSpeed=smoothstep(groundSpeed,3,39);
    const soaring=max(fly,stage>=2?glide*.86:0)*airborne;
    const flightGesture=soaring*(1-hover);
    const dive=soaring*glideSpeed;
    const bound=airborne*(1-soaring);
    const flourish=action.flourish??0;
    const twist=leadMix*bound*(.47-.73*falling+.32*launch)-.46*flourish;
    const lean=-(.062*move+.236*run+.176*move*ascent+.29*landing+.132*bound+.148*dive);
    const yaw=-.205*step*move+twist+.20*turn+.36*flightGesture*leadMix;
    const roll=-turn*(.135*move+.18*airborne)+.029*swing*move+.12*leadMix*bound+.095*leadMix*flightGesture;
    const bob=move*(-.047+.061*spring+run*(.033*spring-.026));
    // Rotate about the hips in flight, not about a point on the ground.
    up.set(0,1,0).applyQuaternion(q.copy(group.quaternion).invert());
    pose.pelvis.copy(up).multiplyScalar(.896);
    pose.pelvis.x+=-.027*swing*move+.024*atan(bank);
    pose.pelvis.y+=bob-.183*landing+.006*breath+fly*lerp(.049*sin(t*2.35),.012*sin(wind.time*1.53),hover);
    pose.pelvis.z+=.052*landing;
    if(rock&&grounded){
      pose.pelvis.add(rock.downhill);
      // Give the leading shoulder room as the ground turns into a wall.
      pose.pelvis.z+=.12*move*smoothstep(grade,.6,3);
    }
    pose.torso.setFromEuler(rot.set(lean,yaw,roll,'YXZ'));
    pose.neck.set(0,.57,0).applyQuaternion(pose.torso).add(pose.pelvis);
    pose.head.setFromEuler(rot.set(lean*.36+.57*dive+.055*ascent+.018*breath,
      .26*yaw+.23*turn+.027*sin(.83*t),roll*.53,'YXZ'));
    for(const b of pose.limbs){
      const s=b.side,front=(1+s*leadMix)*.5;
      b.hip.copy(pose.pelvis);
      b.hip.x+=s*.093;b.hip.z+=s*.027*step*move;
      const u=(phase+(s===1?.5:0))%1,f=clamp((u-contact)/(1-contact),0,1);
      const lift=sin(PI*f),span=.5*stride*contact;
      const sweep=f*f*(3-2*f);
      let z=u<contact?stride*(u-contact*.5):span*(1-2*sweep)+(.093+.134*run)*sin(TAU*f);
      z=lerp(.051*s,z/hypot(1,grade),move);
      const x=s*(.112+.037*landing+.016*run);
      if(slope&&foot.height){
        const sa=sin(foot.angle),ca=cos(foot.angle),p=group.position;
        const y=foot.height(p.x+x*ca+z*sa,p.z-x*sa+z*ca)-p.y;
        b.sole=damp(b.sole,clamp(y,-.124,.32),39,dt);
      }else b.sole=0;
      const toe=lift*(-.46-.23*run-.51*cos(PI*f))*move;
      const height=lift*(.114+.245*run+.092*incline)*(1+.37*cos(PI*f));
      b.ankle.set(x,.092+height*move+slope*b.sole,z);
      // One knee leads the ascent. The trailing foot opens and reaches for
      // a landing before the hips compress. Hover and fast flight stay distinct.
      const tuck=lerp(lerp(.053,.22,falling),lerp(.46,.024,falling),front);
      const trail=lerp(lerp(.331,.169,falling),lerp(-.25,-.14,falling),front);
      const airY=lerp(-.786+tuck,lerp(-.816,-.478-.242*glideSpeed,front),soaring);
      const airZ=lerp(trail,lerp(.201+.019*glideSpeed,-.213+.241*glideSpeed,front),soaring);
      axis.set(s*lerp(.124+.044*falling,.105,hover),
        lerp(airY,-.837+s*.004,hover),lerp(airZ,.054+s*.047,hover)).add(pose.pelvis);
      b.ankle.lerp(axis,airborne);
      b.tip=lerp(toe+clamp(ascent,-.56,.64)*(1-lift),lerp(-1.08,-.43-.57*soaring,front),airborne);
      b.tip=lerp(b.tip,-.53-.045*s,hover);
      b.roll=0;
      if(rock&&grounded){
        const plant=(1-lift*move)*(1-airborne);
        const cross=foot.gx*cos(foot.angle)-foot.gz*sin(foot.angle);
        const uphill=-foot.gx*sin(foot.angle)-foot.gz*cos(foot.angle);
        b.tip=lerp(b.tip,clamp(atan(uphill),-1.05,1.13),plant);
        b.roll=clamp(atan(cross/hypot(1,uphill)),-.87,.87)*plant;
        rock.joint(b.ankle,.098,plant);
      }
      if(grounded&&(!rock||action.water)){
        // During flight recovery the root still pitches forward. Test the
        // heel and toe in world-up space before solving the knee, so the
        // trailing boot can't dip through the landing surface.
        const c=cos(b.tip),s=sin(b.tip);
        const vertical=c*up.y+s*up.z,forward=c*up.z-s*up.y;
        const sole=.091*max(0,vertical)+.065*abs(up.x)+max(.20*forward,-.092*forward);
        b.ankle.addScaledVector(up,max(0,sole-b.ankle.dot(up)));
      }
      legIK(b);
      if(rock)rock.joint(b.knee,.099);
      if(s===strike&&pace>.16&&airborne<.24)action.onStep?.(b.ankle,pace);

      // Rotation starts at the back and shoulders. The forearm folds in
      // across the chest, then opens into a long balancing gesture in air.
      b.shoulder.set(s*.202,.454,.002).applyQuaternion(pose.torso).add(pose.pelvis);
      const counter=-s*step;
      let swingArm=-.09+move*(counter*(.49+.64*run)-.26-.34*skim);
      let open=.116+.074*move+.102*run+.69*landing;
      let bend=.226+move*(.46+.54*run+.18*counter);
      const jumpSwing=lerp(1.14-1.28*falling,-1.04+.61*falling,front);
      const jumpOpen=lerp(.4+.45*falling,.92+.26*falling,front);
      const flySwing=lerp(.49-.94*glideSpeed,-.77-.43*glideSpeed,front);
      const flyOpen=lerp(.39+.63*glideSpeed,.87-.38*glideSpeed,front)+.08*sin(t*2.2+s)*fly;
      swingArm=lerp(swingArm,lerp(jumpSwing,flySwing,soaring),airborne)-.43*landing;
      bend=lerp(bend,lerp(lerp(.73-.45*falling,.22,front),lerp(1.52-.99*glideSpeed,.24,front),soaring),airborne);
      open=lerp(open,lerp(jumpOpen,flyOpen,soaring),airborne)+s*turn*.1;
      const fold=(1-front)*flightGesture*(1-glideSpeed);
      open=lerp(open,1.25,flourish);
      swingArm+=.09*soaring*sin(t*1.7+2*s);
      swingArm=lerp(swingArm,-.17+s*.026,hover);
      bend=lerp(bend,.225,hover);
      open=lerp(open,.161+s*.012,hover);
      armSegment(b.elbow,b.shoulder,s,open,swingArm,.298);
      armSegment(b.wrist,b.elbow,s,open*.89-.23*move-.18*max(0,counter)*move-.98*fold,swingArm+bend,.255);
      if(rock){
        rock.joint(b.elbow,.096);
        rock.joint(b.wrist,.064);
      }
      armSegment(b.palm,b.wrist,s,open*.72-.14*move-.86*fold,swingArm+bend-.108+.22*airborne*(1-hover),.132);
    }
    Object.assign(pose,{move,airborne,dive,turn,pressure,landing,vy,rush,step});
    costume.update(t,dt,pose,rock);
    knot.set(-.102,.016,.103).applyQuaternion(pose.torso).add(pose.neck);
    scarf.update(t,dt,knot,action,energy,rock,wind);
  }
  function reset(){
    phase=move=run=airborne=fly=hover=wind.time=wind.weight=level=hang=landing=turn=pressure=0;lead=leadMix=-1;
    for(const b of pose.limbs)b.sole=0;
    costume.reset();scarf.reset();update(0);
  }
  reset();
  return {group,update,reset};
}
