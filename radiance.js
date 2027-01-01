import * as THREE from './vendor/three.module.js';

const {damp,clamp,smoothstep}=THREE.MathUtils, value=v=>({value:v});
const vertexShader=`
  varying vec2 st;
  void main(){st=uv;gl_Position=vec4(position.xy,0.,1.);}
`;

// Extract highlights in display space. Each downsample spreads the same
// energy over a different radius, from bright spray to the outer corona.
const filter=`
  varying vec2 st;
  uniform sampler2D source;
  uniform vec2 stepUV;
  uniform float extract;
  vec3 tap(vec2 d){
    vec3 c=texture2D(source,st+stepUV*d).rgb;
    if(extract==0.)return c;
    float intensity=dot(c,vec3(.31,.55,.14));
    float highlight=max(intensity,max(max(c.r,c.g),c.b)*.88);
    return c*smoothstep(.61,1.,highlight);
  }
  void main(){
    vec3 c=.20*tap(vec2(0.));
    c+=.12*(tap(vec2(.83,.31))+tap(vec2(-.83,-.31))+tap(vec2(.31,-.83))+tap(vec2(-.31,.83)));
    c+=.08*(tap(vec2(1.28,-.62))+tap(vec2(-1.28,.62))+tap(vec2(.62,1.28))+tap(vec2(-.62,-1.28)));
    gl_FragColor=vec4(c,1.);
  }
`;

const composite=`
  varying vec2 st;
  uniform sampler2D frame, closeGlow, haze, halo;
  uniform float aspect, drive, impulse, ageFx, threshold, crossing;
  uniform vec2 center;
  uniform vec4 mood;
  uniform vec2 pixel;
  uniform bool lite;
  // In the bandwidth-limited path filter only high-contrast diagonals,
  // along their tangent. Preserve isolated sparks and the grain of the sea.
  vec3 sampleScene(vec2 uv){
    vec3 c=texture2D(frame,uv).rgb;
    if(!lite)return c;
    vec3 l=texture2D(frame,uv-vec2(pixel.x,0.)).rgb;
    vec3 r=texture2D(frame,uv+vec2(pixel.x,0.)).rgb;
    vec3 b=texture2D(frame,uv-vec2(0.,pixel.y)).rgb;
    vec3 t=texture2D(frame,uv+vec2(0.,pixel.y)).rgb;
    vec2 g=abs(vec2(luminance(r-l),luminance(t-b)));
    float hi=max(g.x,g.y),lo=min(g.x,g.y);
    float amount=.52*smoothstep(.045,.19,lo)*lo/max(.001,hi);
    vec3 along=mix(l+r,t+b,g.x/max(.001,g.x+g.y));
    return mix(c,along*.5,amount);
  }
  void main(){
    // No radial sampling or distance field when the impulse has faded.
    if(drive+impulse+threshold+crossing<.000001){
      vec3 base=sampleScene(st);
      vec3 glow=texture2D(closeGlow,st).rgb*.18+texture2D(haze,st).rgb*.26+texture2D(halo,st).rgb*.38;
      gl_FragColor=vec4(base+glow*.58*(1.-base),1.);
      return;
    }
    vec2 axis=vec2(aspect,1.);
    vec2 offset=st-center;
    float d=length(offset*axis);
    float side=smoothstep(.13,.74,d);
    float ring=d-(.046+ageFx*(1.87-.55*ageFx));
    float front=exp(-abs(ring)*45.)*impulse;
    float bend=.024*front-.004*impulse*exp(-abs(ring+.07)*32.);
    float motion=side*drive;
    vec2 q=st-offset*(bend+.009*motion*d);
    vec2 stride=offset*(.009*motion+.014*front);
    vec3 c=sampleScene(q);
    if(motion+front>.012){
      vec3 smear;
      if(lite){
        smear=(texture2D(frame,q-1.5*stride).rgb+texture2D(frame,q-3.5*stride).rgb)*.5;
      }else{
        smear=(texture2D(frame,q-stride).rgb+texture2D(frame,q-2.*stride).rgb
          +texture2D(frame,q-3.*stride).rgb+texture2D(frame,q-4.*stride).rgb)*.25;
      }
      c=mix(c,smear,min(.58,.46*motion+.37*front));
      c.r=mix(c.r,texture2D(frame,q+stride*.33).r,.39);
      c.b=mix(c.b,texture2D(frame,q-stride*.33).b,.36);
    }
    vec3 bloom=texture2D(closeGlow,q).rgb*.18+texture2D(haze,q).rgb*.26+
               texture2D(halo,q).rgb*.38;
    vec3 tint=mix(vec3(1.,.70,.39),vec3(.39,.8,1.),mood.x+mood.z);
    tint=mix(tint,vec3(1.,.25,.095),mood.y);
    vec3 shine=bloom*(.58+.35*drive+.38*impulse+.48*crossing);
    shine+=tint*(front*.155+.053*impulse*exp(-7.*d));
    shine+=tint*(.12*crossing+.25*threshold)*exp(-d*1.62);
    c+=shine*(1.-c);
    gl_FragColor=vec4(c,1.);
  }
`;

function windField(scene,shared){
  // Narrow shafts of light are actual 3D streaks. Their projected length
  // depends on relative direction, so a side view produces a sideways rush.
  const streaks=new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(2,2));
  const count=245,seed=new Float32Array(count*4);
  for(let i=0;i<seed.length;i++)seed[i]=Math.random();
  streaks.setAttribute('seed',new THREE.InstancedBufferAttribute(seed,4));
  streaks.instanceCount=count;
  const m=new THREE.ShaderMaterial({
    uniforms:shared,transparent:true,blending:THREE.AdditiveBlending,depthWrite:false,
    side:THREE.DoubleSide,forceSinglePass:true,
    vertexShader:`
      attribute vec4 seed;
      uniform vec3 feet,windDir;
      uniform float drive,flowTime,crossing;
      uniform vec4 mood;
      varying vec2 st;
      varying vec4 lum;
      void main(){
        st=position.xy;
        vec3 f=windDir;
        vec3 b=normalize(cross(f,abs(f.y)>.93?vec3(0.,0.,1.):vec3(0.,1.,0.)));
        vec3 n=cross(b,f);
        float a=seed.x*6.283185+.13*flowTime*seed.z;
        float r=1.02+seed.y*seed.y*8.;
        float life=fract(seed.w+flowTime*(.62+.57*seed.z));
        float z=15.-life*30.;
        vec3 axis=cos(a)*b+sin(a)*n;
        vec3 p=feet+vec3(0.,.85,0.)+f*z+axis*r;
        vec3 span=normalize(cross(cameraPosition-p,f));
        float width=.005+.024*seed.z*seed.z;
        p+=span*width*st.x+f*st.y*(.12+drive*(.26+1.74*seed.y)+crossing*2.1);
        float alpha=smoothstep(.0,.16,life)*(1.-smoothstep(.67,1.,life));
        alpha*=smoothstep(1.1,4.3,distance(p,cameraPosition))*(.21+.69*seed.z)*drive;
        vec3 c=mix(vec3(1.,.56,.24),vec3(1.,.94,.78),seed.w);
        c=mix(c,vec3(.49,.84,1.),mood.x+mood.z);
        c=mix(c,vec3(1.,.32,.16),mood.y);
        lum=vec4(c,alpha);
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      varying vec2 st;varying vec4 lum;
      void main(){
        float line=exp(-st.x*st.x*5.)*pow(max(0.,1.-abs(st.y)),1.24);
        gl_FragColor=vec4(lum.rgb,lum.a*line);
      }`
  });
  const mesh=new THREE.Mesh(streaks,m);
  mesh.frustumCulled=false;mesh.renderOrder=12;scene.add(mesh);
  return mesh;
}

function shockFronts(scene,shared){
  // A kicked-off pressure front stays at its launch point as the traveler
  // outruns it. Secondary fronts roll off the high-speed slipstream.
  const waves=new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(2,2));
  const origins=new THREE.InstancedBufferAttribute(new Float32Array(4*10),4);
  const normal=new THREE.InstancedBufferAttribute(new Float32Array(4*10),4);
  waves.setAttribute('birth',origins);waves.setAttribute('normalSpeed',normal);waves.instanceCount=10;
  const m=new THREE.ShaderMaterial({
    uniforms:shared,transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,side:THREE.DoubleSide,forceSinglePass:true,
    vertexShader:`
      attribute vec4 birth,normalSpeed;
      uniform float seconds;
      varying vec2 st;
      varying vec3 data;
      void main(){
        float energy=normalSpeed.w;
        float t=(seconds-birth.w)/(.42+.34*energy);
        if(t<0.||t>=1.||energy==0.){gl_Position=vec4(2.,2.,2.,1.);return;}
        st=position.xy;data=vec3(t,birth.w*19.,energy);
        vec3 f=normalSpeed.xyz;
        vec3 x=normalize(cross(f,abs(f.y)>.92?vec3(0.,0.,1.):vec3(0.,1.,0.)));
        vec3 y=cross(f,x);
        float size=.38+(.85+4.45*energy)*(1.-pow(1.-t,2.55));
        vec3 p=birth.xyz+(st.x*x+st.y*y)*size+f*t*energy*1.65;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      uniform vec4 mood;
      varying vec2 st;varying vec3 data;
      void main(){
        float t=data.x, a=atan(st.y,st.x),r=length(st);
        float curl=a+data.y+t*2.2;
        float swirl=sin(5.*curl+.6*sin(7.*a))+.5*cos(12.*a-8.*t);
        float f=r-.76-(.016+.022*t)*swirl;
        float w=max(.006,fwidth(f)*.72);
        float crest=exp(-abs(f)/w);
        float mist=exp(-abs(f)*16.);
        float filaments=exp(-abs(f+.088+.026*sin(6.*a+6.*t))*88.);
        float teeth=pow(.5+.5*sin(71.*a+r*14.+sin(17.*a)*4.),6.);
        float density=.32+.68*pow(.5+.5*cos(3.*curl+1.4*sin(5.*a-4.*t)),.65);
        float energy=(crest*1.25+mist*(.28+.65*teeth)+filaments*.56)*density*data.z;
        vec3 sun=mix(vec3(1.,.71,.37),vec3(.68,.91,1.),mood.x+mood.z);
        sun=mix(sun,vec3(1.,.31,.1),mood.y);
        gl_FragColor=vec4(mix(sun,vec3(1.),.59*crest),energy*pow(1.-t,1.55));
      }`
  });
  const mesh=new THREE.Mesh(waves,m);
  mesh.frustumCulled=false;mesh.renderOrder=9;scene.add(mesh);
  let next=0,expires=0;
  function fire(pos,dir,strength){
    const i=next++%10;
    expires=Math.max(expires,shared.seconds.value+.42+.34*strength);
    origins.setXYZW(i,pos.x,pos.y+.8,pos.z,shared.seconds.value);
    normal.setXYZW(i,dir.x,dir.y,dir.z,strength);
    origins.needsUpdate=normal.needsUpdate=true;
  }
  fire.update=()=>{mesh.visible=shared.seconds.value<expires};
  fire.reset=()=>{
    expires=next=0;
    normal.array.fill(0);
    normal.needsUpdate=true;
  };
  return fire;
}

export function makeRadiance(renderer,scene,u,reduced){
  const samples=matchMedia('(pointer:coarse)').matches?0:2;
  const full=new THREE.WebGLRenderTarget(1,1,{resolveDepthBuffer:false,samples});
  const gl=renderer.getContext(),discardDepth=[gl.DEPTH_ATTACHMENT];
  const buffers=[4,9,21].map(()=>new THREE.WebGLRenderTarget(1,1,{depthBuffer:false}));
  const resolution=new THREE.Vector2(),point=new THREE.Vector3();
  const shared={...u,seconds:value(0),flowTime:value(0),drive:value(0),impulse:value(0),ageFx:value(5),
    windDir:value(new THREE.Vector3(0,0,-1)),center:value(new THREE.Vector2(.5,.5)),
    crossing:value(0),threshold:value(0)};
  const field=windField(scene,shared),front=shockFronts(scene,shared);
  const screen=new THREE.Scene(),eye=new THREE.Camera();
  const shader=(fragmentShader,uniforms)=>new THREE.ShaderMaterial({vertexShader,fragmentShader,uniforms,depthTest:false,depthWrite:false});
  const blur=shader(filter,{source:value(null),extract:value(0),stepUV:value(new THREE.Vector2())});
  const finish=shader(composite,{...shared,lite:value(false),pixel:value(new THREE.Vector2()),frame:value(full.texture),closeGlow:value(buffers[0].texture),
    haze:value(buffers[1].texture),halo:value(buffers[2].texture)});
  // One oversized triangle covers each post-process target without a
  // shared diagonal. All four passes overwrite the entire destination.
  const triangle=new THREE.BufferGeometry();
  triangle.setAttribute('position',new THREE.Float32BufferAttribute([-1,-1,0,3,-1,0,-1,3,0],3));
  triangle.setAttribute('uv',new THREE.Float32BufferAttribute([0,0,2,0,0,2],2));
  const pass=new THREE.Mesh(triangle,finish);
  pass.frustumCulled=false;screen.add(pass);
  let nextPulse=0,last=0,force=0,gate=0;
  return {
    setLite(enabled){
      finish.uniforms.lite.value=enabled;
      const next=enabled?0:samples;
      if(full.samples===next)return;
      // Release the multisample attachments before allocating the new
      // target, even if its dimensions happen to stay the same.
      full.dispose();
      full.samples=next;
    },
    reset(){
      nextPulse=force=gate=0;last=null;
      shared.drive.value=shared.impulse.value=shared.crossing.value=shared.threshold.value=0;
      shared.ageFx.value=5;
      shared.windDir.value.set(0,0,-1);
      field.visible=false;
      front.reset();
    },
    transit(){gate=1;shared.threshold.value=1.1;},
    render(camera,dt,explorer){
      renderer.getDrawingBufferSize(resolution);
      const {x:w,y:h}=resolution;
      if(full.width!==w||full.height!==h){
        full.setSize(w,h);
        finish.uniforms.pixel.value.set(1/w,1/h);
        buffers.forEach((v,i)=>v.setSize(Math.ceil(w/[4,9,21][i]),Math.ceil(h/[4,9,21][i])));
      }
      const speed=explorer.velocity.length();
      const t=shared.seconds.value+=dt;
      shared.ageFx.value+=dt;
      if(speed>.45)shared.windDir.value.copy(explorer.velocity).normalize();
      const flight=smoothstep(speed,15,55);
      shared.drive.value=damp(shared.drive.value,reduced?0:Math.max(gate,flight),9,dt);
      shared.flowTime.value+=dt*speed/28;
      field.visible=shared.drive.value>.02;
      if(last===null)last=explorer.impact.id;
      if(explorer.impact.id!==last){
        last=explorer.impact.id;force=explorer.impact.power;
        shared.ageFx.value=0;
        if(force>.29)front(explorer.position,shared.windDir.value,force);
        nextPulse=t+.175;
      }
      if(flight>.62&&t>nextPulse&&dt>0){
        front(explorer.position,shared.windDir.value,.36+flight*.22);
        nextPulse=t+.27;
      }
      front.update();
      shared.impulse.value=reduced?0:force*Math.max(0,1-shared.ageFx.value*1.72)**2;
      gate=damp(gate,0,1.8,dt);
      shared.crossing.value=gate;
      shared.threshold.value=damp(shared.threshold.value,0,5.7,dt);
      point.copy(explorer.position);point.y+=.82;point.project(camera);
      shared.center.value.set(.5+.5*point.x,clamp(.5+.5*point.y,.14,.85));
      renderer.setRenderTarget(full);renderer.render(scene,camera);
      // Only resolved colour is sampled below. A tile-based GPU can
      // discard depth instead of writing it back to shared memory.
      gl.invalidateFramebuffer(gl.DRAW_FRAMEBUFFER,discardDepth);
      const clear=renderer.autoClear;
      renderer.autoClear=false;
      pass.material=blur;
      let previous=full;
      for(const buf of buffers){
        blur.uniforms.extract.value=previous===full?1:0;
        blur.uniforms.source.value=previous.texture;
        blur.uniforms.stepUV.value.set(.85/buf.width,.85/buf.height);
        renderer.setRenderTarget(buf);renderer.render(screen,eye);previous=buf;
      }
      pass.material=finish;renderer.setRenderTarget(null);renderer.render(screen,eye);
      renderer.autoClear=clear;
    }
  };
}
