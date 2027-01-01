import * as THREE from './vendor/three.module.js';

// The stone shader derives its flat normal from the fragment position.
// Identical corners can share a vertex even across a hard edge. Keep the
// original triangle soup for support tests and picking.
function indexedStone(position){
  const vertices=[],index=[],seen=new Map();
  for(let i=0;i<position.count;i++){
    const x=position.getX(i),y=position.getY(i),z=position.getZ(i);
    const key=x+','+y+','+z;
    let slot=seen.get(key);
    if(slot===undefined){
      slot=vertices.length/3;
      seen.set(key,slot);
      vertices.push(x,y,z);
    }
    index.push(slot);
  }
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));
  return geometry.setIndex(index);
}

export function cosmos(scene,u) {
  let state=659412;
  const random=()=>((state=Math.imul(1664525,state)+1013904223>>>0)/4294967296);
  const signed=()=>random()*2-1;
  const cloud=new THREE.BufferGeometry();
  const particles=[], data=[];
  for(let i=0;i<23000;i++){
    const az=signed()*Math.PI;
    const y=random()**1.36*.98;
    const k=Math.sqrt(1-y*y);
    particles.push(k*Math.sin(az),y,-k*Math.cos(az));
    data.push(random()**5,random()*6.28,0);
  }
  for(let i=0;i<2400;i++){
    particles.push(signed()*46,signed()*16+10,signed()*42);
    data.push(random()**3,random()*6.28,1);
  }
  for(let i=0;i<6600;i++){
    const r=1.12+random()**1.5*3.6,theta=signed()*Math.PI;
    particles.push(r,theta,signed()*random()**2);
    data.push(random()**4,random()*6.28,2);
  }
  cloud.setAttribute('position',new THREE.Float32BufferAttribute(particles,3));
  cloud.setAttribute('seed',new THREE.Float32BufferAttribute(data,3));
  const starMat=new THREE.ShaderMaterial({
    uniforms:u,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
    vertexShader:`
    attribute vec3 seed;
    uniform float t,warp,dpr,altitude,slant,scale,pulse,age,aspect;
    uniform vec2 hit;
    uniform vec4 mood;
    varying vec4 light;
    varying float flare;
    void main(){
      vec3 p=position;
      float z=seed.x,h=seed.y,alpha=1.;
      float radius=1.;
      vec3 tint;
      float blink=.72+.28*sin(1.4*t+h*20.);
      vec3 origin=vec3(0.,3.8,22.);
      vec3 axis=vec3(0.,sin(altitude),-cos(altitude));
      if(seed.z<.5){
        vec3 toCore=origin+460.*axis-cameraPosition;
        float along=dot(toCore,p);
        float r=along>0.?length(toCore-along*p)/(460.*scale):2.;
        alpha=smoothstep(.99,1.08,r)*smoothstep(.045,.32,p.y)*(.47+.52*z)*blink;
        tint=mix(vec3(.63,.79,1.),vec3(1.,.85,.68),fract(h*3.7));
        radius=.85+z*2.4+step(.983,z)*4.;
        p=p*350.+cameraPosition;
      }else if(seed.z<1.5){
        p.y=mod(p.y+5.+t*(.18+.15*z)+.8*sin(t*.4+h),31.)-5.;
        p.x+=.86*cos(h+t*.24);
        p.z+=.93*sin(h+t*.28);
        // Wrap distant embers back into the neighbourhood of the camera.
        vec3 extent=vec3(92.,31.,84.);
        vec3 anchor=vec3(cameraPosition.x,max(10.5,cameraPosition.y),cameraPosition.z);
        p=anchor+mod(p-anchor+extent*.5,extent)-extent*.5;
        float d=distance(p,cameraPosition);
        radius=clamp((19.+z*110.)/max(1.,d),1.,21.);
        alpha=smoothstep(1.8,9.,d)*(1.-smoothstep(26.,54.,d))*(.39+.59*z)*blink;
        alpha*=1.-smoothstep(12.5,15.5,abs(p.y-anchor.y));
        alpha*=1.-smoothstep(.41,.5,max(abs(p.x-anchor.x)/92.,abs(p.z-anchor.z)/84.));
        tint=mix(vec3(1.,.56,.19),vec3(1.,.91,.64),z);
      }else{
        float r=p.x;
        float a=p.y-t*(.051+warp*.11)/pow(r,1.5);
        vec2 v=r*vec2(cos(a),sin(a)*.22)+vec2(0.,p.z*.45-.12);
        v=mat2(cos(slant),sin(slant),-sin(slant),cos(slant))*v;
        p=normalize(vec3(v.x*scale,sin(altitude)+v.y*scale,-cos(altitude)+v.y*scale*.18));
        alpha=smoothstep(1.,1.13,length(v))*smoothstep(.005,.084,p.y)*(1.-smoothstep(2.,4.65,r))*(.28+.71*z)*blink*(1.-mood.z);
        // Give the stream a near and far side without moving its original
        // angular silhouette as seen from the first cliff.
        p=origin+p*(460.+sin(a)*r*39.+position.z*8.);
        float d=distance(cameraPosition,p);
        alpha*=smoothstep(1.,5.,d);
        tint=vec3(1.,.68,.35);
        radius=(1.+2.5*z)*clamp(460./max(1.,d),1.,9.);
      }
      tint=mix(tint,vec3(.38,.81,1.),mood.x+mood.z);
      tint=mix(tint,vec3(1.,.34,.13),mood.y);
      vec4 outPos=projectionMatrix*viewMatrix*vec4(p,1.);
      if(seed.z<.5)outPos.z=outPos.w*.999999;
      float impulse=0.;
      if(pulse>0. || warp>0.){
        vec2 delta=outPos.xy/max(.01,outPos.w)-hit/vec2(aspect,1.);
        float wave=length(delta*vec2(aspect,1.))-age*1.36;
        impulse=pulse*exp(-wave*wave*22.);
        outPos.xy+=delta*outPos.w*(.32*impulse+.15*warp*z);
      }
      light=vec4(tint,alpha*(1.+impulse*3.+warp));
      flare=step(.98,z)*step(seed.z,.5);
      gl_Position=outPos;
      gl_PointSize=dpr*radius*(1.+warp*.65);
    }`,
    fragmentShader:`
      varying vec4 light;
      varying float flare;
      void main(){
        vec2 p=gl_PointCoord*2.-1.;
        float d=dot(p,p);
        float m=exp(-3.8*d)+.54*exp(-14.*d)+flare*.68*exp(-abs(p.x*p.y)*36.-d*2.);
        gl_FragColor=vec4(light.rgb,m*light.a);
      }`
  });
  const motes=new THREE.Points(cloud,starMat);
  motes.frustumCulled=false; motes.renderOrder=10;
  scene.add(motes);
  filaments(scene,u);

  // Suspended basalt: six fractured silhouettes, each sharing one instance buffer.
  const masses=[
    [-17.4,9.2,-11,1.2],[-15.8,8.1,-12,.34],[-18.6,10.6,-12,.24],
    [23.4,15.5,-27,1.85],[21.1,14.3,-27,.42],[23.4,13.6,-29,.26],
    [16.5,5.2,-9,.69],[-8.4,6.9,-2,.33],[9.6,8.2,-4,.27],
    [-33.4,21.6,-39,.86],[36.,10.2,-40,1.1],[-19.,4.7,-9,.7]
  ];
  for(let i=0;i<390;i++){
    const z=13+random()*95;
    const x=Math.sign(signed())*(.158+random()*.82);
    const y=.123+x*.15+signed()*random()**2*.23;
    masses.push([x*z,y*z+3.8,22-z,(.00047+.0066*random()**4)*z]);
  }
  for(let i=0;i<170;i++){
    const a=random()*6.28,r=27+random()*57;
    masses.push([Math.sin(a)*r,random()*27-3,Math.cos(a)*r,.07+random()**4*1.12]);
  }
  const stone=new THREE.ShaderMaterial({
    uniforms:u,
    vertexShader:`
      varying vec3 vert,local;
      void main(){
        vert=(instanceMatrix*vec4(position,1.)).xyz;
        local=position;
        gl_Position=projectionMatrix*viewMatrix*vec4(vert,1.);
      }`,
    fragmentShader:`
      varying vec3 vert,local;
      uniform sampler2D noiseMap;uniform vec4 mood;
      void main(){
        vec3 N=normalize(cross(dFdx(vert),dFdy(vert)));
        vec3 L=normalize(vec3(-vert.x*.031,.33,-.97));
        vec2 uv=vec2(local.x-local.z,local.y+local.x*.2);
        vec2 grain=texture2D(noiseMap,uv*.11).rg-.5;
        float rough=.6+.8*grain.r+.3*grain.g;
        float rim=pow(max(dot(N,L),0.),1.55);
        float sky=max(0.,N.y);
        vec3 glow=mix(vec3(1.,.58,.26),vec3(.42,.74,1.),mood.x+mood.z);
        float edge=pow(1.-abs(dot(N,normalize(cameraPosition-vert))),3.);
        vec3 stone=vec3(.024,.035,.057)+rough*(vec3(.126,.171,.195)*sky+rim*glow);
        stone+=glow*edge*(.058+.30*max(dot(N,L),0.))*rough;
        float mist=smoothstep(18.,136.,distance(cameraPosition,vert));
        if(vert.y < -6.5)discard;
        gl_FragColor=vec4(mix(stone,glow*.38+vec3(.04,.08,.13),mist*.87),1.);
      }`
  });
  const helper=new THREE.Object3D();
  const meshes=[],batches=[],stones=[],platforms=[];
  const supports=new Map();
  function fracture(k,detail){
    const g=new THREE.IcosahedronGeometry(1,detail);
    const attr=g.attributes.position;
    for(let i=0;i<attr.count;i++){
      const x=attr.getX(i),y=attr.getY(i),z=attr.getZ(i);
      const r=.86+.24*Math.sin(x*7.5+k)*Math.sin(y*8.3-z*3)+.13*Math.cos(15*z-23*x+5*k);
      attr.setXYZ(i,(x+y*.16)*r,y*r,z*r);
    }
    g.computeBoundingSphere();
    return g;
  }
  function batchFor(g,count){
    const batch=new THREE.InstancedMesh(indexedStone(g.attributes.position),stone,count);
    batch.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    batch.frustumCulled=false;batch.layers.enable(1);
    batch.name='悬岩';
    batches.push(batch);
    scene.add(batch);
    return batch;
  }
  for(let k=0;k<6;k++){
    const g=fracture(k,k<2?3:1);
    const selected=masses.filter((_,i)=>i%6===k);
    const mesh=new THREE.InstancedMesh(g,stone,selected.length);
    const byId=new Map();
    supports.set(mesh,byId);
    // Tiny chips are visible dust, not destinations. Do not let them
    // intercept clicks on a larger platform or a gate behind them.
    const cast=mesh.raycast;
    mesh.raycast=function(raycaster,hits){
      // Only the picker reads this stable-ID table. Synchronize the
      // rideable stones on demand, even when they lie outside both views.
      update();
      for(const s of byId.values())this.setMatrixAt(s.i,transform(s));
      this.boundingSphere=null;
      const first=hits.length;
      cast.call(this,raycaster,hits);
      let n=first;
      for(let j=first;j<hits.length;j++)if(byId.has(hits[j].instanceId))hits[n++]=hits[j];
      hits.length=n;
    };
    // Keep stable instance IDs for raycasts and riders. Each camera draws
    // only a packed subset of this table with an indexed render mesh.
    const batch=batchFor(g,selected.length);
    // Same fracture function and corner samples at half the subdivision.
    // Only the two dense families need a second batch.
    const small=k<2?batchFor(fracture(k,1),selected.length):null;
    mesh.name=batch.name;
    meshes.push(mesh);
    selected.forEach(([x,y,z,s],i)=>{
      if(z<14 && Math.hypot(x/(22-z),(y-3.8)/(22-z)-.2)<.19){
        x=Math.sign(x)*(.225*(22-z)+Math.abs(x)*.4);
        s*=.53;
      }
      helper.position.set(x,y,z);
      helper.rotation.set(random()*2,random()*6,signed()*1.2);
      s*=.81;
      helper.scale.set(s*(.46+.37*random()),s*(.8+.6*random()),s*.72);
      helper.updateMatrix();mesh.setMatrixAt(i,helper.matrix);
      const h=x+y*.11+z*.54;
      const item={mesh,batch,small,i,x,y,z,h,cx:x,cy:y,dirty:true,spin:Math.sin(h),base:helper.matrix.clone(),
        matrix:new THREE.Matrix4(),radius:1.4*Math.max(...helper.scale.toArray())};
      stones.push(item);
      if(s>=.20){platforms.push(item);byId.set(i,item)}
    });

  }

  // A bound needs only the animated center. Defer the two rotations until
  // a camera, the picker or a support query actually needs this surface.
  const rz=new THREE.Matrix4(),rx=new THREE.Matrix4();
  let lastTime, lastWarp;
  const lastMood=new THREE.Vector4();
  function update(){
    const t=u.t.value,m=u.mood.value,w=u.warp.value;
    if(t===lastTime&&w===lastWarp&&m.equals(lastMood))return;
    lastTime=t;lastWarp=w;lastMood.copy(m);
    const pull=.18*w+.22*m.y;
    for(const s of stones){
      const x=s.x+.28*Math.cos(t*.15+s.h);
      const y=s.y+.33*Math.sin(t*.24+s.h)+m.x*2.3*s.spin+m.y*3.1+m.w*4;
      s.cx=x*(1-pull);s.cy=y+(4-s.z*.2-y)*pull;
      s.sampleX=NaN;s.dirty=true;
    }
  }
  function transform(s){
    if(s.dirty){
      const a=.075*lastTime*s.spin;
      rz.makeRotationZ(a);rx.makeRotationX(a*.6);
      s.matrix.multiplyMatrices(s.base,rx).multiply(rz).setPosition(s.cx,s.cy,s.z);
      s.dirty=false;
    }
    return s.matrix;
  }
  const frustum=new THREE.Frustum(),vp=new THREE.Matrix4(),sphere=new THREE.Sphere();
  const resolution=new THREE.Vector2();
  function prepareView(renderer,camera){
    frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    const target=renderer.getRenderTarget();
    const height=target?target.height:renderer.getDrawingBufferSize(resolution).y;
    const focal=height*.5*camera.projectionMatrix.elements[5];
    const reflection=!camera.layers.isEnabled(0);
    const key=reflection?'smallMirror':'smallMain',limit=u.lite.value?(reflection?9:5):reflection?4:2;
    const view=camera.matrixWorldInverse.elements;
    for(const batch of batches)batch.count=0;
    for(const s of stones){
      sphere.center.set(s.cx,s.cy,s.z);
      sphere.radius=s.radius;
      if(sphere.center.y+s.radius< -6.5||!frustum.intersectsSphere(sphere))continue;
      let batch=s.batch;
      if(s.small){
        const depth=-(view[2]*s.cx+view[6]*s.cy+view[10]*s.z+view[14]);
        const pixels=s.radius*focal/Math.max(.01,depth-s.radius);
        s[key]=pixels<limit*(s[key]?1:.8);
        if(s[key])batch=s.small;
      }
      batch.setMatrixAt(batch.count++,transform(s));
    }
    for(const batch of batches){
      batch.visible=batch.count>0;
      if(batch.visible)batch.instanceMatrix.needsUpdate=true;
    }
  }
  const ray=new THREE.Ray(),inverse=new THREE.Matrix4();
  const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),point=new THREE.Vector3();
  function topAt(s,x,z){
    // A physics frame can contain multiple substeps and a platform
    // follow query. The same ray needs a single mesh intersection.
    if(x===s.sampleX&&z===s.sampleZ)return s.top;
    inverse.copy(transform(s)).invert();
    ray.origin.set(x,s.cy+s.radius+.1,z);
    ray.direction.set(0,-1,0);
    ray.applyMatrix4(inverse);
    const pos=s.mesh.geometry.attributes.position;
    let top=-Infinity;
    for(let i=0;i<pos.count;i+=3){
      a.fromBufferAttribute(pos,i);b.fromBufferAttribute(pos,i+1);c.fromBufferAttribute(pos,i+2);
      if(ray.intersectTriangle(a,b,c,true,point)){
        top=Math.max(top,point.applyMatrix4(s.matrix).y);
      }
    }
    s.sampleX=x;s.sampleZ=z;s.top=top;
    return top;
  }
  // Follow one instance across rotations and chapter transitions. A floor
  // query alone could silently switch to a different rock overhead.
  function platform(mesh,index,out){
    const s=supports.get(mesh)?.get(index);
    if(!s)return false;
    update();
    const x=s.cx,z=s.z,y=topAt(s,x,z);
    if(y< -6.5||!Number.isFinite(y))return false;
    out.set(x,y,z);
    return true;
  }
  function floor(x,z,ceiling=Infinity){
    update();
    let best=-Infinity;
    for(const s of platforms){
      if(Math.abs(z-s.z)>s.radius)continue;
      if(Math.abs(x-s.cx)>s.radius||s.cy-s.radius>ceiling||s.cy+s.radius<best)continue;
      const top=topAt(s,x,z);
      if(top<=ceiling&&top>=-6.5)best=Math.max(best,top);
    }
    return best;
  }
  update();
  const before=scene.onBeforeRender;
  scene.onBeforeRender=function(renderer,world,camera){
    before.apply(this,arguments);
    update();
    prepareView(renderer,camera);
  };
  return {floor,platform,meshes,update};
}

// Intermittent threads of hot dust travel in tilted orbits. Different
// inclinations give each thread a near and a far side during transit.
function filaments(scene,u){
  // Retain the original closely spaced samples around the bright head,
  // then interpolate the long, gently curved tail with longer spans.
  const segments=24;
  const geo=new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(1,1,segments,1));
  for(let i=0;i<=segments;i++){
    const t=i<=6?i/60:.1+(i-6)/20;
    geo.attributes.uv.setX(i,t);
    geo.attributes.uv.setX(i+segments+1,t);
  }
  const count=142,phase=new Float32Array(4*count);
  let seed=31576;
  const rnd=()=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296);
  for(let i=0;i<phase.length;i++)phase[i]=rnd();
  geo.instanceCount=count;
  geo.setAttribute('phase',new THREE.InstancedBufferAttribute(phase,4));
  const mat=new THREE.ShaderMaterial({
    uniforms:u,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,
    side:THREE.DoubleSide,forceSinglePass:true,
    vertexShader:`
      attribute vec4 phase;
      uniform float altitude,scale,slant,t,warp;
      uniform vec4 mood;
      varying vec2 coord;
      varying vec4 glow;
      vec3 orbit(float angle,float radius,float tilt){
        vec3 sun=vec3(0.,3.8,22.)+460.*vec3(0.,sin(altitude),-cos(altitude));
        float s=sin(angle),c=cos(angle);
        vec2 p=vec2(c,s*tilt+.028*sin(angle*3.+phase.x*23.));
        p=mat2(cos(slant),sin(slant),-sin(slant),cos(slant))*p;
        return sun+460.*scale*radius*vec3(p,s*sqrt(1.-tilt*tilt));
      }
      void main(){
        float radius=1.115+pow(phase.z,1.54)*3.12;
        float tilt=mix(.06,.38,phase.y);
        float a=phase.x*6.283185-t*(.23+phase.w*.39+warp*.28)/pow(radius,1.5);
        float trail=uv.x;
        a+=trail*(.043+.47*pow(phase.y,2.))/radius;
        vec3 p=orbit(a,radius,tilt);
        vec3 tangent=normalize(orbit(a+.002,radius,tilt)-p);
        vec3 across=normalize(cross(tangent,cameraPosition-p));
        float pulse=.5+.5*sin(t*(.58+phase.w*.44)+phase.z*27.);
        float power=pow(pulse,4.)*smoothstep(.0,6.,p.y);
        power*=smoothstep(3.,24.,distance(cameraPosition,p));
        float head=exp(-trail*trail*610.);
        p+=across*position.y*(.65+1.84*phase.w+head*1.36);
        vec3 hue=mix(vec3(1.,.54,.19),vec3(1.,.94,.69),phase.x);
        hue=mix(hue,vec3(.33,.76,1.),mood.x+mood.z);
        hue=mix(hue,vec3(1.,.21,.09),mood.y);
        glow=vec4(hue,power*(.46+.56*phase.w)*(1.+warp)*(.96-.6*mood.z));
        coord=vec2(trail,position.y*2.);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      varying vec2 coord;
      varying vec4 glow;
      void main(){
        float x=coord.x,y=coord.y;
        float head=exp(-620.*x*x-9.*y*y);
        float intensity=(.98*exp(-43.*y*y)+.16*exp(-4.*y*y))*(1.-x)*(1.-x);
        gl_FragColor=vec4(glow.rgb+.32*head,(intensity+1.6*head)*glow.a);
      }`
  });
  const mesh=new THREE.Mesh(geo,mat);
  mesh.renderOrder=7;mesh.frustumCulled=false;scene.add(mesh);
}
