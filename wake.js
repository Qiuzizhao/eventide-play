import * as THREE from './vendor/three.module.js';

// Expanding wave fronts, folded water sheets, ballistic spray and slipstream.
// Their clock belongs to the traveler, independent of the sky's time scale.
export function makeWake(scene, u) {
  const {sin, cos, hypot, min, max, random, PI} = Math;
  const sea = -6.5, now = {value: 0};
  const uniforms = {now, dpr: u.dpr, mood: u.mood, noiseMap:u.noiseMap};
  const shader = (vertexShader, fragmentShader) => new THREE.ShaderMaterial({
    uniforms, vertexShader, fragmentShader, side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending, transparent: true, depthWrite: false,
    forceSinglePass: true
  });
  function attach(obj, name) {
    obj.name = name;
    obj.frustumCulled = false;
    obj.renderOrder = 8;
    scene.add(obj);
    return obj;
  }
  function buffer(geo, name, count, size, instanced = false) {
    const Type = instanced ? THREE.InstancedBufferAttribute : THREE.BufferAttribute;
    const a = new Type(new Float32Array(count * size), size);
    a.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute(name, a);
    return a;
  }
  const colors = `
    uniform vec4 mood;
    vec3 sun(float heat) {
      vec3 hue = mix(vec3(.78,.91,1.),vec3(1.,.71,.38),heat);
      hue = mix(hue,vec3(.51,.89,1.),.66*(mood.x + mood.z));
      return mix(hue, vec3(1.,.51,.32), mood.y*.64);
    }`;

  const ringCount = 24;
  const rings = new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(2, 2));
  rings.instanceCount = ringCount;
  const source = buffer(rings, 'origin', ringCount, 4, true);
  const wave = buffer(rings, 'wave', ringCount, 4, true);
  let nextRing = 0, ringEnd = 0, nextFront=0;
  const fronts=u.tides.value.map(()=>({birth:-100,life:1,radius:0}));
  const ripples = attach(new THREE.Mesh(rings, shader(`
    uniform float now;
    attribute vec4 origin, wave;
    varying vec2 st;
    varying vec4 info;
    void main() {
      float f=(now-origin.w)/max(.001,wave.x);
      if(f<0. || f>=1. || wave.y==0.){gl_Position=vec4(2.,2.,2.,1.);return;}
      st=position.xy;
      info=vec4(f,wave.zw,origin.w);
      float size=wave.y*(.08+f*(1.47-.55*f));
      vec3 p=origin.xyz+vec3(st.x,0.,st.y)*size;
      gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
    }`,`
    varying vec2 st;
    varying vec4 info;
    uniform sampler2D noiseMap;
    ${colors}
    float bell(float x){return exp(-x*x);}
    void main() {
      float t=info.x, a=atan(st.y,st.x)+info.w;
      float wobble=.014*sin(a*7.+t*4.)+.009*sin(a*17.-t*4.)+.005*sin(a*31.);
      float r=length(st)+wobble;
      float grain=.58+.24*sin(a*15.+r*21.)+.18*sin(39.*a-r*55.);
      float w=max(.014,.67*fwidth(r));
      float front=bell((r-.88)/w)*min(1.,.028/w);
      float wash=bell((r-.81)/.082);
      float crest=bell((r-.70+.18*t)/max(.018,w))*.48;
      float echoes=bell((r-.51)/.25)*(.5+.5*cos(75.*r+11.*t))*.24;
      float light=(front+.22*wash+crest+echoes)*(.36+grain);
      light+=.62*bell(r*2.4)*(1.-smoothstep(.0,.31,t));
      if(info.z<.8){
        // Lacy foam carried between successive crests, torn by cross waves.
        vec2 uv=st*(15.+20.*t)+info.w*27.;
        vec2 cloud=texture2D(noiseMap,uv/256.).rg;
        vec2 lace=texture2D(noiseMap,(uv*4.1+cloud*3.5)/256.).rg;
        float froth=smoothstep(.49,.79,.45*cloud.x+.55*lace.y);
        float cap=bell((r-.76+(cloud.y-.5)*.18)/.147);
        light+=cap*(.13+.92*froth)*(.55+.6*grain);
        light+=.68*bell((r-.945)/max(.009,w))*(.34+lace.x);
        light+=.38*bell((r-.43)/.28)*froth;
      }
      gl_FragColor=vec4(sun(info.z),light*info.y*pow(1.-t,1.29));
    }`)), '涟漪');
  function ring(x,y,z,radius,life,power,heat) {
    const i = nextRing++ % ringCount;
    if(heat<.8){
      const j=nextFront++%fronts.length;
      u.tides.value[j].set(x,z,0,0);
      Object.assign(fronts[j],{birth:now.value,life,radius});
    }
    source.setXYZW(i,x,y+.044,z,now.value);
    wave.setXYZW(i,life,radius,power,heat);
    source.needsUpdate = wave.needsUpdate = true;
    ringEnd = max(ringEnd,now.value+life);
  }

  // A broken lip curls out from the foot and falls back under gravity.
  // Water running fans the sheets sideways, a hard landing opens a full crown.
  const sheetCount=10;
  const sheets=new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1,1,112,8));
  sheets.instanceCount=0;
  const foot=buffer(sheets,'foot',sheetCount,4,true);
  const push=buffer(sheets,'push',sheetCount,4,true);
  const crown=attach(new THREE.Mesh(sheets,shader(`
    uniform float now;
    attribute vec4 foot,push;
    varying vec4 film;
    varying vec3 point;
    void main(){
      float life=push.z;
      float f=(now-foot.w)/max(.01,life);
      if(f<0.||f>=1.||life<=0.){gl_Position=vec4(2.,2.,2.,1.);return;}
      float strength=push.w,run=step(.01,length(push.xy));
      float a=uv.x*6.2831853;
      float seed=foot.w*37.5;
      float b=a+.13*sin(3.*a+seed)+.053*sin(7.*a-seed);
      vec2 dir=vec2(cos(b),sin(b));
      vec2 delta=push.xy/max(.01,length(push.xy));
      float across=1.-abs(dot(dir,delta));
      float fan=mix(1.,.1+.9*smoothstep(.0,.7,across),run);
      float ridge=.57+.23*sin(7.*a+seed)+.17*cos(13.*a-.9*seed)+.11*sin(27.*a+seed);
      float k=uv.y;
      float rad=.105+strength*(f*(1.99-.59*f)+.18*k+.29*k*k*f);
      rad*=.96+.073*sin(5.*a+seed)+.097*ridge;
      float crest=4.*f*(1.-f)*(.47+.68*ridge)*fan;
      float h=k*crest*strength*mix(.9,.37,run);
      // The tips break outward and the root stays in contact with the surface.
      vec2 offset=dir*(rad+.28*k*k*crest)+push.xy*(now-foot.w)*(.56+.44*k);
      offset+=vec2(-dir.y,dir.x)*(.085*k*sin(11.*a+seed));
      point=foot.xyz+vec3(offset.x,.015+h,offset.y);
      film=vec4(uv.x,k,f,seed);
      gl_Position=projectionMatrix*viewMatrix*vec4(point,1.);
    }`,`
    uniform sampler2D noiseMap;
    varying vec4 film;
    varying vec3 point;
    ${colors}
    void main(){
      float f=film.z,k=film.y;
      vec2 uv=vec2(film.x*68.+film.w,k*6.5-2.*f);
      vec2 n=texture2D(noiseMap,uv/256.).rg;
      vec2 fine=texture2D(noiseMap,(uv*2.88+n*3.4)/256.).rg;
      float tear=.53*n.y+.47*fine.x;
      float mask=smoothstep(.19,.46,tear-.21*f-.17*k+.1*(1.-k));
      vec3 face=normalize(cross(dFdx(point),dFdy(point)));
      vec3 v=normalize(cameraPosition-point);
      float rim=pow(1.-min(abs(dot(face,v)),1.),2.);
      float spec=pow(abs(dot(face,normalize(v+vec3(.03,.36,-.93)))),9.);
      float lace=smoothstep(.78,.99,k)*(.31+.89*fine.y);
      float base=.27*exp(-9.*k);
      float light=(.058+.21*rim+.38*spec+.24*n.x*n.x+.73*lace+.74*base)*mask;
      vec3 shade=mix(vec3(.35,.67,.79),sun(.27),.45+.55*k);
      shade=mix(shade,sun(.95),.62*spec);
      gl_FragColor=vec4(shade,light*smoothstep(.0,.067,f)*(1.-smoothstep(.42,1.,f)));
    }`)),'浪冠');
  crown.visible=false;
  function sheet(x,y,z,force,drag){
    // Keep live sheets in birth order. Expired slots used to process a
    // full 112 x 8 mesh each even though the shader clipped every vertex.
    if(sheets.instanceCount===sheetCount){
      for(const attr of [foot,push])attr.array.copyWithin(0,4);
      sheets.instanceCount--;
    }
    const i=sheets.instanceCount++;
    const life=drag>0?.36+.094*force:.56+.125*force;
    foot.setXYZW(i,x,y,z,now.value);
    push.setXYZW(i,-dx*drag,-dz*drag,life,force);
    foot.needsUpdate=push.needsUpdate=true;
  }

  const capacity = 2304, points = new THREE.BufferGeometry();
  const origin = buffer(points,'position',capacity,3);
  const motion = buffer(points,'motion',capacity,4);
  const optics = buffer(points,'optics',capacity,4);
  const sprayData=[origin,motion,optics];
  let nextDrop=0,uploaded=0,sprayEnd=0;
  const spray = attach(new THREE.Points(points,shader(`
    uniform float now,dpr;
    attribute vec4 motion, optics;
    varying vec4 glint;
    ${colors}
    void main() {
      float t=now-motion.w;
      if(t>=optics.x || t<0.) {gl_Position=vec4(2.,2.,2.,1.);gl_PointSize=1.;return;}
      float f=t/optics.x;
      vec3 p=position+motion.xyz*t;
      p.y-=optics.y*t*t;
      vec4 v=viewMatrix*vec4(p,1.);
      float flicker=.7+.3*sin(t*23.+motion.x*4.);
      glint=vec4(sun(optics.w)+.09,flicker*(1.-smoothstep(.4,1.,f)));
      gl_PointSize=dpr*clamp(optics.z*(1.-.6*f)/max(1.,-v.z),1.4,25.);
      gl_Position=projectionMatrix*v;
    }`,`
    varying vec4 glint;
    void main(){
      vec2 p=(gl_PointCoord-.5)*2.;
      float r=dot(p,p);
      gl_FragColor=vec4(glint.rgb,glint.a*(1.55*exp(-13.*r)+.29*exp(-3.6*r)));
    }`)), '飞沫');
  function drop(x,y,z,vx,vy,vz,life,g,size,heat) {
    const i = nextDrop++ % capacity;
    origin.setXYZ(i,x,y,z);
    motion.setXYZW(i,vx,vy,vz,now.value);
    optics.setXYZW(i,life,g,size,heat);
    sprayEnd = max(sprayEnd,now.value+life);
  }
  let dx=0, dz=-1;
  function burst(x,y,z,strength,water,drag=0) {
    // A spray crown breaks up into groups of beads along shared trajectories.
    if(water)sheet(x,y,z,strength,drag);
    const n = Math.floor(water?21+strength*17:11+strength*13);
    for(let j=0;j<n;++j) {
      const angle=(j+random())*2*PI/n, a=cos(angle), b=sin(angle);
      const speed=(.6+random()*1.95)*strength*(water?1.48:1);
      const up=(1.35+random()*3.6)*Math.sqrt(strength)*(water?(drag>0?1.12:1.54):1);
      const g=water?10.4:3.8;
      for(let k=0;k<(water?6:2);++k) {
        const v=up*(1-k*.14)*(.87+.24*random());
        const h=speed*(.81+random()*.31);
        drop(x+a*.09,y+.06,z+b*.09,a*h-dx*drag,v,b*h-dz*drag,
          min(v/g,.52+random()*.41),g,12+random()**2*(water?91:67),water?random()*.68:.94);
      }
    }
  }
  function step(x,y,z,side,speed) {
    const offset=.117*Math.sign(side), power=min(1.48,.64+speed*.047);
    x-=dz*offset;z+=dx*offset;
    ring(x,y,z,power*2.06,1.26,1.17,.25);
    burst(x,y,z,power,true,min(speed*.22,3.6));
  }
  function launch(x,y,z,level,water) {
    const force=1.15+min(level,3)*.53;
    ring(x,y,z,force*2.18,water?1.4:.54,1.24,water?.48:1);
    if(water)ring(x,y,z,force*2.88,1.03,1.32,.18);
    burst(x,y,z,force,water);
  }
  function land(x,y,z,speed,water) {
    const force=min(2.75,.85+Math.abs(speed)*.072);
    if(water){
      ring(x,y,z,force*2.32,1.52,1.26,.27);
      ring(x,y,z,force*3.21,1.21,1.39,.48);
    }
    burst(x,y,z,force,water);
  }

  // Sample the actual trajectory so that even a sudden turn leaves the
  // old part of the wake suspended in the correct place in world space.
  const length=80, count=8, path=new THREE.BufferGeometry(), index=[];
  const pos=buffer(path,'position',length*count*2,3);
  const direction=buffer(path,'flow',length*count*2,4);
  const silk=buffer(path,'silk',length*count*2,4);
  for(let i=0;i<count*length;i++) {
    if(i%length===0)continue;
    const k=2*i;
    index.push(k-2,k-1,k,k,k-1,k+1);
  }
  path.setIndex(index);
  const lines=attach(new THREE.Mesh(path,shader(`
    attribute vec4 silk,flow;
    varying vec4 strand;
    void main(){
      strand=silk;
      vec4 p=viewMatrix*vec4(position,1.);
      vec3 speed=mat3(viewMatrix)*flow.xyz;
      vec3 across=cross(p.xyz,speed);
      if(dot(across,across)<.00001)across=vec3(1.,0.,0.);
      p.xyz+=normalize(across)*flow.w*silk.x;
      strand.z*=smoothstep(.7,3.2,-p.z);
      gl_Position=projectionMatrix*p;
    }`,`
    varying vec4 strand;
    ${colors}
    void main(){
      float d=strand.x, t=strand.y;
      float lift=smoothstep(.0,.048,t)*(1.-smoothstep(.08,1.,t));
      float intensity=1.29*exp(-105.*d*d)+.61*exp(-18.*d*d)+.19*exp(-3.7*d*d);
      gl_FragColor=vec4(sun(strand.w),strand.z*intensity*lift);
    }`)), '流光');
  const history=Array.from({length},()=>({stamp:-10}));
  let head=0, carry=0, energy=0, trailEnd=0;
  function reset(){
    for(const item of history)item.stamp=-10;
    for(let i=0;i<fronts.length;i++){
      fronts[i].birth=-100;fronts[i].radius=0;
      u.tides.value[i].set(0,0,0,0);
    }
    for(const attr of [wave,push]){
      attr.array.fill(0);attr.needsUpdate=true;
    }
    head=carry=energy=trailEnd=ringEnd=sprayEnd=0;
    nextRing=sheets.instanceCount=nextDrop=nextFront=now.value=dx=0;dz=-1;
    uploaded=0;points.setDrawRange(0,0);
    lines.visible=ripples.visible=crown.visible=spray.visible=false;
  }
  function simulate(dt,p,v,flight,level,water) {
    const t=now.value+=dt;
    for(let j=0;j<fronts.length;j++){
      const {birth,life,radius}=fronts[j],f=min(1,(t-birth)/life);
      const wave=u.tides.value[j];
      wave.z=.88*radius*(.08+f*(1.47-.55*f));
      wave.w=(1-f)**1.65*min(1.94,radius*.34);
    }
    let live=0;
    for(let i=0;i<sheets.instanceCount;i++){
      if(t-foot.getW(i)>=push.getZ(i))continue;
      if(i!==live){
        foot.copyAt(live,foot,i);push.copyAt(live,push,i);
        foot.needsUpdate=push.needsUpdate=true;
      }
      live++;
    }
    sheets.instanceCount=live;
    crown.visible=live>0;
    const horizontal=hypot(v.x,v.z), speed=hypot(horizontal,v.y);
    if(horizontal>.05){dx=v.x/horizontal;dz=v.z/horizontal;}
    const skim=water&&p.y<sea+.62&&p.y>sea-.4;
    const air=!skim && (flight||level>=2);
    const power=skim?min(1,horizontal/10):air?min(1,speed/15):0;
    energy=THREE.MathUtils.damp(energy,power,15,dt);
    ripples.visible=t<ringEnd;
    if(power>0) trailEnd=t+.83;
    if(t>=trailEnd){lines.visible=false;return;}
    const previous=history[head];
    if(previous.stamp>0 && hypot(previous.x-p.x,previous.y-p.y,previous.z-p.z)>max(5,speed*dt*2.5)){
      for (const item of history) item.stamp=-10;
      energy=0;
    }
    if(dt>0) {
      head=(head+1)%length;
      const h=history[head];
      h.x=p.x;h.y=p.y;h.z=p.z;h.dx=dx;h.dz=dz;h.stamp=t;
      h.water=skim;h.power=power?energy:0;
      h.vx=v.x;h.vy=v.y;h.vz=v.z;h.fast=min(1,speed/46);
      carry+=dt*power*(skim?180:230);
      while(carry>=1) {
        --carry;
        const a=random()*PI*2,r=.21+random()*(skim?.28:.69);
        const lift=skim?random()*1.85:.36+random()*.95;
        drop(p.x+cos(a)*r,p.y+lift*.14+(skim?.05:.19+random()*.83),p.z+sin(a)*r,cos(a)*1.1,lift,sin(a)*1.1,
          skim?.12+lift*.075:.25+random()*.56,skim?9:1.1,14+random()**2*66,skim?.29:.86);
      }
    }
    let visible=false;
    for(let i=0;i<length;i++) {
      const h=history[(head+length-i)%length];
      const age=min(1,(t-h.stamp)/(h.water?.68:.78));
      if(age>=1){
        // Terminate each strip at its last sample. A new stroke must not
        // connect the player to an old location after a teleport.
        for(let j=0;j<count;j++){
          const k=(j*length+i)*2;
          for(let b=0;b<2;b++) {
            const last=max(0,k+b-2);
            pos.setXYZ(k+b,i?pos.getX(last):p.x,i?pos.getY(last):p.y,i?pos.getZ(last):p.z);
            silk.setXYZW(k+b,b*2-1,1,0,0);direction.setXYZW(k+b,0,0,1,0);
          }
        }
        continue;
      }
      if(h.power>.01) visible=true;
      for(let j=0;j<count;j++) {
        const side=j%2?1:-1,pair=j>>1;
        const angle=h.stamp*(6.1+pair*.69)+pair*2.04-age*3.7;
        const wind=.154*sin(angle+side*.93)+age*.53*sin(1.36*angle+side*.62);
        const scale=1+.62*h.fast;
        const spread=h.water?.12+age*(1.21+.38*pair)+wind*.61:
          (.15+.081*pair+age*(.86+.37*pair)+wind)*scale;
        const y=h.water?sea+.06+.018*sin(angle):
          h.y+.29+pair*.153+age*(.16+.25*pair)+scale*(.115+.34*age)*cos(angle+side*.67);
        const width=h.water?(.123+.08*age)*(.99-.19*pair):
          (.123+.158*age)*(.97-.143*pair)*scale;
        const k=(j*length+i)*2;
        for(let b=0;b<2;b++){
          const q=b*2-1,dist=side*spread+(h.water?q*width:0);
          pos.setXYZ(k+b,h.x-h.dz*dist,y,h.z+h.dx*dist);
          direction.setXYZW(k+b,h.vx,h.vy,h.vz,h.water?0:width);
          const brightness=(h.water?.43:1.03)*(.87+.13*sin(angle*3.6))*(1-.126*pair);
          silk.setXYZW(k+b,q,age,h.power*brightness,h.water?.23:1-.11*pair);
        }
      }
    }
    lines.visible=visible;
    if(visible) pos.needsUpdate=silk.needsUpdate=direction.needsUpdate=true;
  }
  function update(dt,p,v,flight,level,water){
    simulate(dt,p,v,flight,level,water);
    spray.visible=now.value<sprayEnd;
    // The GPU already moves old droplets. Stream only the newly written
    // part of the ring, splitting it into two spans when it wraps around.
    if(nextDrop!==uploaded){
      const n=min(capacity,nextDrop-uploaded),start=(nextDrop-n)%capacity;
      const first=min(n,capacity-start);
      for(const attr of sprayData){
        const size=attr.itemSize;
        attr.clearUpdateRanges();
        attr.addUpdateRange(start*size,first*size);
        if(first<n)attr.addUpdateRange(0,(n-first)*size);
        attr.needsUpdate=true;
      }
      points.setDrawRange(0,min(nextDrop,capacity));
      uploaded=nextDrop;
    }
  }
  return { step, launch, land, update, reset };
}
