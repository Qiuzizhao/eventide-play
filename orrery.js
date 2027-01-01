import * as THREE from './vendor/three.module.js';

const TAU=2*Math.PI, {sin,cos,abs,ceil}=Math;
const at=(a,r)=>[r*sin(a),r*cos(a)];

// Each engraved stroke is a pair of triangles with a signed distance
// across the stroke. This preserves very fine brass lines at long range.
function engraving(detail){
  const pos=[],data=[],index=[];
  function line(a,b,width=.005,light=.85,end=width){
    const [x,y]=a,[X,Y]=b,dx=X-x,dy=Y-y;
    const d=Math.hypot(dx,dy);
    if(d<1e-7)return;
    const k=pos.length/3, nx=-dy/d,ny=dx/d;
    const margin=.009;
    for(const [u,v,w] of [[x,y,width],[X,Y,end]]){
      for(const side of [-1,1]){
        const offset=(margin+w*.5)*side;
        pos.push(u+nx*offset,v+ny*offset,0);
        data.push(offset,w*.5,light);
      }
    }
    index.push(k,k+1,k+2,k+1,k+3,k+2);
  }
  function arc(r,a=0,b=TAU,w=.005,l=.85,cx=0,cy=0){
    const n=ceil(abs(b-a)*Math.max(detail<16?2.5:detail<30?3.5:6,Math.sqrt(r)*detail));
    let p;
    for(let i=0;i<=n;i++){
      const q=at(a+(b-a)*i/n,r);
      q[0]+=cx;q[1]+=cy;
      if(i)line(p,q,w,l);
      p=q;
    }
  }
  function radial(a,r,R,w,l,e){line(at(a,r),at(a,R),w,l,e)}
  function kite(a,r,h,w,ink,light,fill=false){
    const [x,y]=at(a,r),q=[cos(a)*w,-sin(a)*w];
    for(const sign of [-1,1]){
      const v=[x+q[0]*sign,y+q[1]*sign];
      line(at(a,r-h),v,ink,light);line(v,at(a,r+h),ink,light);
    }
    if(fill){
      radial(a,r-h,r,.001,light,2*w);
      radial(a,r,r+h,2*w,light,.001);
    }
  }
  function geometry(){
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.Float32BufferAttribute(pos,3));
    g.setAttribute('stroke',new THREE.Float32BufferAttribute(data,3));
    g.setIndex(index);return g;
  }
  return {line,arc,radial,kite,geometry};
}

function chapterRing(detail){
  const g=engraving(detail);
  const roman=['XII','I','II','III','IV','V','VI','VII','VIII','IX','X','XI'];
  // A hand-cut serif alphabet keeps the dial independent of system fonts.
  function numeral(text,a){
    const width=c=>c==='I'?.041:.074;
    let x=-[...text].reduce((v,c)=>v+width(c),0)/2;
    const base=1.274;
    const point=(u,v)=>[sin(a)*(base+v)+cos(a)*u,cos(a)*(base+v)-sin(a)*u];
    const stroke=(u,v,U,V,w)=>g.line(point(x+u,v),point(x+U,V),w,1.12);
    const h=.054;
    function serif(u,v,w=.017){stroke(u-w,v,u+w,v,.006)}
    for(const c of text){
      const size=width(c);x+=size/2;
      if(c==='I'){
        stroke(0,-h,0,h,.014);serif(0,h);serif(0,-h);
      }else if(c==='V'){
        stroke(-.029,h,.002,-h,.014);stroke(.002,-h,.029,h,.006);
        serif(-.028,h,.014);serif(.028,h,.012);
      }else{
        stroke(-.03,h,.03,-h,.014);stroke(-.03,-h,.03,h,.0065);
        for(const i of [-1,1])for(const j of [-1,1])serif(i*.029,j*h,.012);
      }
      x+=size/2;
    }
  }
  g.arc(1.175,0,TAU,.004,.74);
  g.arc(1.19,0,TAU,.007,.91);
  g.arc(1.36,0,TAU,.006,.85);
  g.arc(1.383,0,TAU,.0028,.74);
  for(let i=0;i<12;i++){
    const a=i*TAU/12,half=a+TAU/24;
    numeral(roman[i],a);
    g.kite(half,1.27,.028,.011,.004,.95,true);
    g.radial(half,1.19,1.224,.004,.86);
    g.radial(half,1.317,1.359,.004,.86);
    g.arc(1.406,a+.04,a+TAU/12-.04,.008,.88);
    g.kite(a,1.409,.071,.024,.007,1.12);
    g.kite(a,1.409,.036,.011,.003,1.2,true);
    if(i%3===0){
      g.radial(a,1.472,1.57,.013,1.2,.0005);
      g.radial(a,1.335,1.374,.005,1);
      g.arc(.039,0,TAU,.003,.94,...at(a,1.41));
    }
  }
  return g.geometry();
}

function escapement(detail){
  const g=engraving(detail);
  for(let j=0;j<240;j++){
    const major=j%20===0,minute=j%4===0,a=TAU*j/240;
    const size=major?.106:minute?.064:.025;
    g.radial(a,1.159-size,1.159,major?.017:minute?.009:.004,major?1.2:minute?1.08:.81);
    if(major)g.kite(a,1.062,.042,.012,.003,1,true);
  }
  g.arc(1.086,0,TAU,.0035,.74);
  return g.geometry();
}

function astrolabe(detail){
  const g=engraving(detail);
  for(let i=0;i<8;i++){
    const a=i*TAU/8,end=a+TAU/8;
    g.arc(1.527,a+.045,end-.045,.004,.88);
    g.arc(1.545,a+.075,end-.075,.0026,.58);
    g.arc(1.586,a+.225,end-.225,.006,.8);
    for(let j=0;j<37;j++){
      const q=a+.073+j*(TAU/8-.146)/36;
      g.radial(q,1.544,1.544+(j%9===0?.064:j%3===0?.028:.012),j%9?.0035:.007,j%3?.54:.85);
    }
    for(const side of [-1,1]){
      const q=a+side*.045;
      g.line(at(q,1.527),at(a+side*.014,1.51),.005,.78);
    }
    g.kite(a,1.51,.024,.011,.004,1,true);
  }
  return g.geometry();
}

function sigil(corners,detail){
  const g=engraving(detail),n=corners*2;
  for(let j=0;j<n;j++){
    const a=j*TAU/n,b=a+TAU/corners;
    // Counter-rotating polygons cut through a crown of small lunar sigils.
    g.line(at(a,.963),at(b,.963),.012,1.08);
    g.line(at(a,.919),at(b,.919),.0044,.86);
    g.line(at(a,.632),at(a+TAU/n,.632),.005,.82);
    g.kite(a,.793,.13,.041,.008,1);
    g.kite(a,.8,.073,.019,.006,1.07,true);
    const h=a+Math.PI/n;
    g.arc(.077,0,TAU,.009,1,...at(h,.824));
    g.arc(.052,.22+a,4.62+a,.006,.84,...at(h,.824));
    g.radial(h,.779,.858,.01,1.08);
    g.radial(h,.697,.742,.004,.83);
    g.radial(h,.906,.955,.006,.92);
    // Engraved runes: a different set of joints in each sector.
    for(let i=0;i<5;i++){
      const t=a+(i+.5)*TAU/n/5;
      const r=.502,sign=(i+j)%2?1:-1;
      g.radial(t,r-.039,r+.04,.008,.99);
      g.line(at(t,r-.025*sign),at(t+.053,r+.014*sign),.008,1);
      if((i+j)%3)g.line(at(t,r),at(t-.036,r+.028*sign),.008,.9);
      else g.arc(.016,0,TAU,.006,1.2,...at(t-.023,r+.018));
    }
    g.arc(.595,a+.041,a+TAU/n-.041,.009,.92);
    g.kite(a,.59,.046,.016,.004,1,true);
    g.arc(.436,a-.11,a+.11,.014,1.2);
  }
  g.arc(.565,0,TAU,.005,1);g.arc(.443,0,TAU,.004,.79);
  g.arc(.965,0,TAU,.006,.96);
  return g.geometry();
}

function sunWheel(n,detail){
  const g=engraving(detail);
  for(let i=0;i<n;i++){
    const a=i*TAU/n;
    g.line(at(a,.389),at(a+TAU*2/n,.389),.008,.9);
    g.arc(.141,0,TAU,.005,.82,...at(a,.24));
    g.kite(a,.366,.055,.012,.004,.99,true);
  }
  g.arc(.397,0,TAU,.008,1);g.arc(.176,0,TAU,.004,.91);
  return g.geometry();
}

// Every design has five independently animated planes. Wide tapered cuts
// keep the silhouettes readable even when a seal is only 40 pixels across.
function markings(kind,detail,side){
  if(kind==='clock')return [
    chapterRing(detail),escapement(detail),astrolabe(detail),sigil(side<0?4:3,detail),sunWheel(side<0?8:7,detail)
  ];
  const layers=Array.from({length:5},()=>engraving(detail));
  const [rim,ticks,crown,sign,core]=layers;
  const orbit=(g,r,n,size,offset=0)=>{
    g.arc(r,0,TAU,.011,1.2);
    g.arc(r-.043,0,TAU,.004,.83);
    for(let j=0;j<n;j++){
      const a=TAU*j/n+offset,p=at(a,r);
      g.arc(size,0,TAU,.013,1.28,...p);
      g.arc(size*.54,0,TAU,size*.61,1.65,...p);
      g.kite(a,r,size*1.85,size*1.52,.007,.92);
    }
  };
  function blade(g,a,start,end,width){
    const base=at(a,start),tip=at(a,end);
    for(const k of [-1,1]){
      const p=at(a+k*width,start+(end-start)*.32);
      g.line(base,p,.019,1.25);g.line(p,tip,.016,1.4,.003);
      g.line(at(a,start+.045),p,.006,.77);
      g.line(at(a+k*width*.65,start+(end-start)*.32),tip,.009,1);
    }
    g.radial(a,start,end,.049,1.48,.0015);
  }
  if(kind==='orbit'){
    // A hollow armillary sphere. Its three equators actually turn in 3D.
    orbit(rim,1.29,12,.039);
    orbit(ticks,1.195,3,.068,.16);
    orbit(crown,1.58,4,.055,.31);
    orbit(sign,.982,2,.087);
    for(let j=0;j<96;j++){
      const a=j*TAU/96;
      rim.radial(a,1.226,j%8?1.185:1.1,j%8?.008:.022,1.13);
      if(j%12===0)rim.kite(a,1.346,.138,.04,.009,1.23,true);
      if(j%2===0)ticks.radial(a,1.15,1.104,.008,.94);
    }
    for(let j=0;j<24;j++)blade(core,j*TAU/24,.15,j%6?.32:.55,.066);
    core.arc(.16,0,TAU,.034,1.4);core.arc(.085,0,TAU,.114,1.6);
  }else if(kind==='compass'){
    // A wind rose cut through the exterior instead of a circular bezel.
    for(let j=0;j<8;j++){
      const a=j*TAU/8;
      blade(crown,a,.32,j%2?1.35:1.78,j%2?.123:.181);
      blade(sign,a+TAU/16,.26,.85,.15);
      rim.arc(1.17,a+.13,a+TAU/8-.13,.015,1.17);
      rim.arc(1.223,a+.19,a+TAU/8-.19,.006,.99);
      rim.kite(a+TAU/16,1.192,.103,.039,.008,1.24,true);
      ticks.line(at(a,.958),at(a+TAU*3/8,.958),.011,1.22);
      ticks.line(at(a,.9),at(a+TAU*3/8,.9),.005,.9);
      for(let k=0;k<11;k++)rim.radial(a+.15+k*.048,1.105,1.144,.007,.95);
    }
    orbit(core,.263,4,.041);
    core.kite(0,0,.217,.133,.016,1.6,true);
  }else if(kind==='moon'){
    // Engraved lunar phases around a slowly rocking, hatched crescent.
    rim.arc(1.27,0,TAU,.014,1.2);rim.arc(1.315,0,TAU,.006,.92);
    ticks.arc(.933,0,TAU,.011,1.11);ticks.arc(.88,0,TAU,.005,.8);
    for(let j=0;j<12;j++){
      const a=j*TAU/12,[x,y]=at(a,1.1);
      rim.arc(.111,0,TAU,.01,1.16,x,y);
      for(let k=1;k<15;k++){
        const q=Math.PI*k/15,dx=.098*sin(q),v=y+.098*cos(q);
        rim.line([x-dx,v],[x-dx*cos(a),v],.011,1.32);
      }
      crown.arc(1.505,a+.065,a+TAU/12-.065,.008,1.1);
      crown.kite(a,1.479,j%3?.086:.181,.041,.011,1.28,true);
      ticks.kite(a,.892,.062,.024,.008,1);
    }
    let last;
    for(let i=0;i<=92;i++){
      const a=Math.PI*(i/92-.5),v=.724*sin(a);
      const edge=[.27-.89*cos(a),v],cut=[.27-.435*cos(a),v];
      if(last){sign.line(last[0],edge,.022,1.55);sign.line(last[1],cut,.017,1.3)}
      sign.line(edge,cut,i%5?.009:.019,i%5?1.04:1.51);
      last=[edge,cut];
    }
    for(let j=0;j<8;j++){
      const a=j*TAU/8,tip=at(a,j%2?.128:.297);
      core.line([.357,0],[.357+tip[0],tip[1]],.056,1.53,.002);
    }
    core.arc(.182,0,TAU,.007,.99,.357,0);
  }else{
    // An open triangular gate, three apex stones and an elliptical eye.
    for(let j=0;j<3;j++){
      const a=TAU*j/3,b=a+TAU/3;
      for(const r of [1.78,1.66,1.61]){
        rim.line(at(a,r),at(b,r),r===1.78?.025:.011,1.37);
      }
      crown.arc(1.342,a+.34,b-.34,.009,1.19);
      crown.arc(1.39,a+.57,b-.57,.016,1.32);
      rim.arc(.088,0,TAU,.016,1.38,...at(a,1.53));
      rim.kite(a,1.535,.177,.055,.014,1.29,true);
      sign.line(at(a+Math.PI,.788),at(b+Math.PI,.788),.017,1.34);
      for(let k=0;k<24;k++){
        const q=a+.35+k*.061;
        ticks.radial(q,.946,k%4?1.06:1.177,k%4?.012:.019,1.28);
      }
    }
    core.arc(.142,0,TAU,.031,1.36);core.arc(.063,0,TAU,.099,1.53);
    for(const k of [-1,1])for(let j=0;j<40;j++){
      const p=t=>[.5*(2*t-1),k*.216*sin(Math.PI*t)];
      core.line(p(j/40),p((j+1)/40),.016,1.43);
    }
  }
  return layers.map(g=>g.geometry());
}

const palette=`
  uniform vec4 mood;
  uniform float rimRadius;
  vec3 fire(float heat){
    vec3 c=mix(vec3(1.,.205,.017),vec3(1.,.86,.41),heat);
    c=mix(c,vec3(.18,.75,1.)+vec3(.51,.205,.0)*heat,.72*mood.x+.94*mood.z);
    c=mix(c,vec3(1.,.095,.012)+vec3(0.,.32,.06)*heat,mood.y*.9);
    return mix(c,vec3(1.,.73,.31)+vec3(0.,.27,.46)*heat,mood.w*.7);
  }`;
const transparent={transparent:true,depthWrite:false,side:THREE.DoubleSide,forceSinglePass:true};

function lightField(uniforms){
  return new THREE.ShaderMaterial({...transparent,uniforms,
    vertexShader:`
      varying vec2 st;
      varying float fade;
      attribute vec4 sealData;
      varying vec4 settings;
      void main(){
        settings=sealData;
        st=position.xy;
        vec4 p=modelViewMatrix*instanceMatrix*vec4(position,1.);
        fade=smoothstep(.05,7.,-p.z);
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      varying vec2 st;
      varying float fade;
      uniform sampler2D grain;
      varying vec4 settings;
      ${palette}
      vec2 noise(vec2 st){return texture2D(grain,(st+.5)/256.).rg-.5;}
      void main(){
        float pulse=settings.y;
        float r=length(st),a=atan(st.y,st.x),t=settings.x*settings.z;
        if(r>2.22)discard;
        vec2 radial=st/max(.01,r);
        vec2 n=noise(radial*24.+vec2(37.*r-t*2.,r*16.+t*.8));
        vec2 gas=noise(radial*61.+vec2(117.*r-2.*t,73.*r)+4.*n);
        float arc=.5+.5*sin(3.*a-1.95*t+1.43*sin(6.*a-t));
        float flicker=.85+.37*n.x+.22*gas.y+.32*arc;
        float ash=.5+.5*sin(19.*a-5.*t+4.*gas.x);
        float jag=.014*n.x+.021*gas.x;
        float rim=abs(r-rimRadius+jag);
        float sparks=exp(-rim*49.)*(.89+.41*ash+gas.y);
        float haze=exp(-rim*5.2)*(.48+.54*n.y+.29*gas.y);
        float shell=exp(-abs(r-.71*rimRadius+jag*.66)*54.)*.43+exp(-abs(r-.44+jag*.48)*52.)*.39;
        float lattice=.48+.33*sin((r-.42)*40.+sin(8.*a+2.*t))+n.x*.38;
        float fog=(1.-smoothstep(1.33,1.47,r))*smoothstep(.08,.78,r)*(.056+.105*lattice);
        // A pair of incandescent knots races along the engraved edge.
        float theta=.68*t+.3*sin(.8*t);
        vec2 knot=vec2(cos(theta),sin(theta));
        vec2 rel=vec2(dot(st,knot),dot(st,vec2(-knot.y,knot.x)));
        vec2 q=vec2(abs(rel.x)-rimRadius,rel.y);
        float ray=1./(1.+dot(q*q,vec2(1340.,41.)));
        float star=1./(1.+dot(q*q,vec2(36.,9300.)));
        float plume=pow(max(0.,abs(dot(knot,radial))),14.)*exp(-rim*7.5);
        float corona=(.6+1.15*pulse)*(ray+star+.58*plume);
        float heat=flicker*(sparks+haze+shell)+fog+.15*pulse+corona;
        float alpha=.68*sparks+.62*haze+.57*shell+fog+.62*corona;
        vec3 c=fire(smoothstep(.38,1.8,heat))*(.7+heat*.64);
        // Slight smoke absorption lets golden engraving read over the sunlit mist.
        float smoke=(1.-smoothstep(1.31,1.48,r))*(.075+.11*lattice+.075*gas.x);
        float brighten=1.16+pulse*.89;
        gl_FragColor=vec4(mix(vec3(.13,.043,.018),c,alpha/(alpha+smoke+.001)),
          clamp((alpha*brighten+smoke)*fade*settings.w,0.,.91));
      }`
  });
}

function sparkStream(uniforms,size,perSeal){
  const geo=new THREE.InstancedBufferGeometry().copy(new THREE.PlaneGeometry(2,2));
  const count=size*perSeal,seed=new Float32Array(count*4);
  let k=985;
  for(let i=0;i<seed.length;i++)seed[i]=(k=Math.imul(k,1664525)+1013904223>>>0)/4294967296;
  geo.setAttribute('seed',new THREE.InstancedBufferAttribute(seed,4));
  // One matrix and one animation state per emitter, shared by all its sparks.
  for(const [name,width] of [['frame',16],['sealData',4]]){
    const data=new THREE.InstancedBufferAttribute(new Float32Array(size*width),width,false,perSeal);
    geo.setAttribute(name,data.setUsage(THREE.DynamicDrawUsage));
  }
  geo.instanceCount=count;
  const mat=new THREE.ShaderMaterial({...transparent,uniforms,blending:THREE.AdditiveBlending,
    vertexShader:`
      attribute vec4 seed;
      attribute vec4 sealData;
      attribute mat4 frame;
      varying vec2 st;
      varying vec4 glow;
      ${palette}
      void main(){
        st=position.xy;
        float clock=sealData.x,pulse=sealData.y,signum=sealData.z;
        float duration=.29+.94*seed.w;
        float t=fract(clock/duration+seed.x);
        float birth=clock-t*duration;
        float a=6.283185*seed.y+signum*birth*.83;
        vec2 dir=vec2(cos(a),sin(a)),tangent=signum*vec2(-dir.y,dir.x);
        float jet=.52+.48*sin(a*4.-birth*signum*3.+sin(a*7.));
        float radius=rimRadius+.021*(seed.z-.5);
        float speed=(.35+1.83*seed.z*seed.z)*(.53+.84*jet);
        vec2 velocity=tangent*speed+dir*(.068+.42*seed.x*seed.z);
        vec2 gravity=vec2(0.,.62+seed.x*.94);
        float s=t*duration;
        vec2 p=dir*radius+velocity*s-gravity*.5*s*s;
        float depth=(seed.w-.45)*s*.51;
        p+=dir*pulse*t*.44;
        vec2 d=normalize(velocity-gravity*s+.0001);
        float tail=(.011+.1*pow(seed.w,3.))*(1.-.63*t)*(.67+jet*.92);
        float width=.005+.011*seed.x;
        vec2 offset=d*tail*st.x+vec2(-d.y,d.x)*width*st.y;
        vec4 eye=modelViewMatrix*frame*vec4(p+offset,depth,1.);
        float mask=smoothstep(.0,.06,t)*(1.-smoothstep(.04,1.,t));
        float twinkle=.72+.28*cos(seed.y*310.+clock*22.);
        float emission=mask*twinkle*(.56+1.34*jet+2.1*pulse)*smoothstep(1.,9.,-eye.z);
        glow=vec4(fire(.69-.55*t+.29*seed.x),emission*sealData.w);
        gl_Position=projectionMatrix*eye;
      }`,
    fragmentShader:`
      varying vec2 st;varying vec4 glow;
      void main(){
        float v=(1.-st.x*st.x)*(.29*exp(-2.4*st.y*st.y)+1.32*exp(-12.*st.y*st.y));
        gl_FragColor=vec4(glow.rgb,v*glow.a);
      }`
  });
  const mesh=new THREE.Mesh(geo,mat);
  mesh.frustumCulled=false;mesh.renderOrder=9;return mesh;
}

// The five designs occupy flat local planes. Use the spare Z component
// as a layer index and keep their independently animated transforms in a
// uniform palette. At most 8 seals × 5 matrices fit in WebGL 2's minimum
// vertex-uniform budget, with ample room for the camera and scene.
function mergeStrokes(parts){
  const count=parts.reduce((sum,g)=>sum+g.attributes.position.count,0);
  const vertices=new Float32Array(count*3),strokes=new Float32Array(count*3);
  const radiiSq=new Float64Array(parts.length);
  const Index=count>65535?Uint32Array:Uint16Array;
  const indices=new Index(parts.reduce((sum,g)=>sum+g.index.count,0));
  let offset=0,index=0;
  parts.forEach((g,layer)=>{
    const size=g.attributes.position.count;
    vertices.set(g.attributes.position.array,offset*3);
    strokes.set(g.attributes.stroke.array,offset*3);
    for(let j=0;j<size;j++){
      const k=(offset+j)*3;
      radiiSq[layer]=Math.max(radiiSq[layer],vertices[k]**2+vertices[k+1]**2);
      vertices[k+2]=layer;
    }
    for(const i of g.index.array)indices[index++]=offset+i;
    offset+=size;
  });
  return {
    radiiSq,
    position:new THREE.BufferAttribute(vertices,3),
    stroke:new THREE.BufferAttribute(strokes,3),
    index:new THREE.BufferAttribute(indices,1)
  };
}

// The five engraved layers are discs, often much smaller than the light
// field. Reject a whole dial only when one plane excludes all five discs.
// Project each plane normal onto the layer's two transformed axes so
// tilted, pulsing and independently orbiting parts retain their full extent.
function strokesInView(planes,poses,slot,radiiSq,reflected){
  const start=slot*80;
  outer: for(const plane of planes){
    const {x,y,z}=plane.normal,ny=reflected?-y:y;
    const offset=plane.constant+(reflected?-13*y:0)+.005;
    for(let i=0,k=start;i<5;i++,k+=16){
      const d=poses[k+12]*x+poses[k+13]*ny+poses[k+14]*z+offset;
      if(d>=0)continue outer;
      const u=poses[k]*x+poses[k+1]*ny+poses[k+2]*z;
      const v=poses[k+4]*x+poses[k+5]*ny+poses[k+6]*z;
      if(d*d<=radiiSq[i]*(u*u+v*v))continue outer;
    }
    return false;
  }
  return true;
}

// Far dials still spin on five independently tilted planes. Integrate
// subpixel ink once into a mipmapped mask, keeping the emissive colour,
// pulse and moving glints live. Use padded cells to isolate adjacent mips.
function distantInk(strokes){
  const tile=256,canvas=document.createElement('canvas');
  canvas.width=3*tile;canvas.height=2*tile;
  const ctx=canvas.getContext('2d');
  ctx.globalCompositeOperation='lighter';
  const vertices=[],uv=[],indices=[],p=strokes.position.array,w=strokes.stroke.array;
  const scales=[];
  for(let layer=0;layer<5;layer++){
    const r=Math.sqrt(strokes.radiiSq[layer])*1.13;
    scales.push(.5*tile/r);
    for(const y of [-1,1])for(const x of [-1,1]){
      vertices.push(x*r,y*r,layer);
      uv.push((layer%3+.5+.5*x)/3,(Math.floor(layer/3)+.5+.5*y)/2,-1);
    }
    const j=4*layer;
    indices.push(j,j+1,j+2,j+2,j+1,j+3);
  }
  // The two pairs of vertices in each quad are the stroke endpoints.
  for(let i=0;i<p.length;i+=12){
    const layer=p[i+2],k=scales[layer],x=(layer%3+.5)*tile,y=(Math.floor(layer/3)+.5)*tile;
    ctx.beginPath();
    ctx.moveTo(x+(p[i]+p[i+3])*.5*k,y+(p[i+1]+p[i+4])*.5*k);
    ctx.lineTo(x+(p[i+6]+p[i+9])*.5*k,y+(p[i+7]+p[i+10])*.5*k);
    ctx.lineWidth=Math.max(.01,(w[i+1]+w[i+7]+.004)*k);
    ctx.strokeStyle='rgba(255,255,255,'+Math.min(1,w[i+2]*.72)+')';
    ctx.stroke();
  }
  const mask=new THREE.CanvasTexture(canvas);
  mask.flipY=false;
  return {mask,position:new THREE.Float32BufferAttribute(vertices,3),
    stroke:new THREE.Float32BufferAttribute(uv,3),index:new THREE.Uint16BufferAttribute(indices,1)};
}

function engravedGold(uniforms,count){
  return new THREE.ShaderMaterial({...transparent,uniforms,blending:THREE.AdditiveBlending,
    vertexShader:`
      attribute vec3 stroke;
      uniform mat4 poses[${count*5}];
      varying vec3 marks;
      varying vec2 planar;
      varying float fade;
      attribute vec4 sealData;
      varying vec4 settings;
      void main(){
        settings=sealData;
        marks=stroke;planar=position.xy;
        mat4 pose=poses[5*gl_InstanceID+int(position.z)];
        vec4 p=modelViewMatrix*pose*vec4(position.xy,0.,1.);
        fade=smoothstep(1.5,8.,-p.z);
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`
      uniform sampler2D inkMap;
      varying vec3 marks;
      varying vec2 planar;
      varying float fade;
      varying vec4 settings;
      ${palette}
      void main(){
        float clock=settings.x,pulse=settings.y;
        float px=max(.00001,fwidth(marks.x)),d=abs(marks.x);
        float cover=clamp((marks.y-d)/px+.5,0.,1.)*min(1.,marks.y*3.4/px);
        float aura=exp(-d/max(.0001,marks.y+px*.86))*.21;
        float a=atan(planar.y,planar.x);
        float glint=pow(.5+.5*cos(4.*a-2.5*clock+length(planar)*2.),7.);
        float heat=.78+.17*sin(a*5.+clock*2.1)+.37*glint+.34*pulse;
        #ifdef INK_MASK
          float ink=texture2D(inkMap,marks.xy).a*1.62;
        #else
          float ink=(cover+aura)*marks.z;
        #endif
        float alpha=ink*heat*fade*(.87+.14*sin(11.*a+clock*2.1));
        gl_FragColor=vec4(fire(.37+.51*glint+.27*pulse),alpha*1.24*settings.w);
      }`
  });
}

// The two lead dials retain the full engraving. Each bank of distant seals
// shares geometry and draw calls, including its reflections and spark trails.
// Columns: x/depth, elevation/depth, radius/depth, depth, yaw, pitch, luminance.
// The final three numbers, when present, set the framing for tall screens.
const west=[
  [-.412,.251,.077,216,-.213,.126,1, -.131,.062,.032],
  [-.614,.171,.053,148,-.36,-.19,.94, -.212,.169,.038],
  [-.557,.324,.028,282,.12,.41,.84, -.165,.307,.017],
  [-.301,.405,.043,251,.32,-.08,.93, -.099,.440,.028],
  [-.226,.344,.018,378,-.55,.25,.8, -.037,.409,.012],
  [-.271,.227,.021,299,.14,-.35,.81, -.187,.383,.02],
  [-.366,.085,.036,239,-.05,.69,.92, -.046,.038,.016],
  [-.479,.127,.017,336,-.39,.18,.84, -.193,.09,.012],
  [-.652,.283,.021,367,-.27,.24,.8],
  [-.422,.415,.015,415,-.42,-.17,.68, -.157,.489,.011],
  [-.513,.370,.010,361,-.19,.06,.72],
  [-.309,.158,.012,388,.03,.61,.79, -.084,.103,.009],
  [-.247,.061,.013,332,.33,.51,.78],
  [-.787,.317,.048,188,.21,.08,.91],
  [-.832,.215,.024,298,-.18,.38,.76],
  [-.902,.109,.064,164,.31,.42,.95],
  [-1.134,.327,.082,128,.5,-.27,.88],
  [-1.42,.156,.047,234,.73,.31,.82]
];
const east=[
  [.418,.297,.058,164,.3,.32,1, .128,.419,.031],
  [.603,.338,.036,231,.19,-.19,.94, .213,.342,.035],
  [.551,.214,.023,278,-.42,.38,.87, .177,.242,.015],
  [.335,.117,.048,186,.04,.42,.98, .124,.069,.032],
  [.232,.096,.017,297,.54,-.19,.85, .048,.05,.012],
  [.280,.305,.026,313,-.26,.37,.9, .047,.412,.014],
  [.216,.386,.013,391,.23,.37,.75, -.001,.448,.009],
  [.514,.095,.016,342,.47,.56,.82, .188,.134,.014],
  [.656,.137,.038,205,-.35,.58,.93, .226,.05,.018],
  [.481,.422,.016,323,.19,.16,.83, .19,.486,.013],
  [.323,.424,.012,414,-.1,-.37,.76, .075,.481,.009],
  [.610,.263,.012,389,.33,.21,.76],
  [.466,.183,.010,395,-.28,.51,.74, .089,.114,.008],
  [.752,.253,.052,158,-.44,.36,.93],
  [.866,.357,.027,340,-.12,-.28,.77],
  [.931,.164,.066,203,-.87,.04,.9],
  [1.141,.354,.041,276,-.64,.21,.86],
  [1.38,.173,.091,164,-.82,.42,.95]
];

// Two near dials rise above the water, continuing past the edges of the view.
const giantWest=[-.98,.194,.211,98,.45,.25,.94];
const giantEast=[.956,.248,.191,112,-.43,-.11,.95];

function sealBank(scene,u,layout,lead,side,kind='clock'){
  const count=layout.length,detail=lead?61:16;
  const rimRadius={clock:1.424,orbit:1.335,compass:.98,moon:1.354,prism:.881}[kind];
  const uniforms={mood:u.mood,grain:u.noiseMap,rimRadius:{value:rimRadius}};
  const strokes=mergeStrokes(markings(kind,detail,side));
  // The maximum radial error of a chord is about 1/(8*detail²) in
  // dial space. Keep every stroke, glyph and independent animation.
  // Share the same vertex buffers between both views at each scale.
  const fine=strokes,far=mergeStrokes(markings(kind,lead?24:10,side));
  const distant=mergeStrokes(markings(kind,lead?14:7,side));
  const stamp=distantInk(fine);
  const fire=lightField(uniforms);
  // The sea and main camera use different instance lists. Only the small
  // pose/state buffers are per-view; the engraved vertices are shared.
  function view(layer){
    const state=new THREE.InstancedBufferAttribute(new Float32Array(count*4),4);
    state.setUsage(THREE.DynamicDrawUsage);
    const ink=state.clone();
    const poses=new Float32Array(count*5*16);
    const plane=new THREE.PlaneGeometry(4.5,4.5);
    plane.setAttribute('sealData',state);
    const field=new THREE.InstancedMesh(plane,fire,count);
    field.name='火环';field.renderOrder=4;
    field.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    const levels=[fine,far,distant,stamp].map(data=>{
      const g=new THREE.InstancedBufferGeometry();
      g.setAttribute('position',data.position);
      g.setAttribute('stroke',data.stroke);
      g.setIndex(data.index);g.setAttribute('sealData',ink);
      return g;
    });
    const gold=engravedGold({...uniforms,poses:{value:poses}},count);
    const mask=engravedGold({...gold.uniforms,inkMap:{value:stamp.mask}},count);
    mask.defines={INK_MASK:1};
    const marks=new THREE.Mesh(levels[0],gold);
    marks.name='时轮刻纹';marks.renderOrder=6;
    for(const mesh of [field,marks]){
      mesh.frustumCulled=false;mesh.layers.set(layer);scene.add(mesh);
    }
    return {state,ink,poses,field,marks,gold,mask,levels,lod:0,pixels:0};
  }
  const direct=view(0),mirror=view(1);
  const perSeal=lead?2500:430,sparks=sparkStream(uniforms,count,perSeal);
  scene.add(sparks);
  const frames=sparks.geometry.getAttribute('frame'),fireData=sparks.geometry.getAttribute('sealData');
  const point=new THREE.Vector3(),prev=new THREE.Vector3(),local=new THREE.Object3D(),matrix=new THREE.Matrix4();
  const rings=layout.map((spec,i)=>({
    root:new THREE.Object3D(),spec,armed:true,burst:0,
    time:lead?1.23+side:2.5+i*5.37+side,spin:side*(i%2?-1:1)
  }));
  const numerals=0,wheel=1,outer=2,seal=3,heart=4;
  let frontSlot,mirrorSlot;
  function place(layer,root,z,angle,scale=1,x=0,y=0){
    local.position.z=z;local.rotation.set(x,y,angle,'ZXY');local.scale.setScalar(scale);
    local.updateMatrix();
    matrix.multiplyMatrices(root.matrixWorld,local.matrix);
    if(frontSlot>=0)matrix.toArray(direct.poses,(frontSlot*5+layer)*16);
    if(mirrorSlot>=0)matrix.toArray(mirror.poses,(mirrorSlot*5+layer)*16);
  }
  function finish(view,n,engraved){
    // Use the largest visible dial in the batch, with hysteresis around
    // both boundaries so hovering on a threshold cannot cause flicker.
    const mid=lead?335:72,low=lead?115:32;
    const size=view.pixels;
    const useMask=u.lite.value&&size<(view===mirror?100:66)*(view.lod===3?1:.85);
    view.lod=useMask?3:size>mid*(view.lod===0?.85:1)?0:size>low*(view.lod<2?.85:1)?1:2;
    view.marks.material=useMask?view.mask:view.gold;
    view.marks.geometry=view.levels[view.lod];
    view.field.visible=n>0;view.marks.visible=engraved>0;
    view.field.count=n;view.marks.geometry.instanceCount=engraved;
    if(n)view.field.instanceMatrix.needsUpdate=view.state.needsUpdate=true;
    if(engraved)view.ink.needsUpdate=true;
  }
  const bounds=new THREE.Sphere();
  function update(dt,frustum,wave,mainFocal,mirrorFocal){
    direct.pixels=mirror.pixels=0;
    const narrow=THREE.MathUtils.smoothstep(1.31-u.aspect.value,0,.86);
    const lerp=THREE.MathUtils.lerp,m=u.mood.value;
    let crossed=false,visible=0,frontCount=0,mirrorCount=0,frontInk=0,mirrorInk=0;
    for(let i=0;i<count;i++){
      const ring=rings[i],{root,spec,spin}=ring;
      const [x,y,r,d,turn,pitch,light,mx=x,my=y,mr=r]=spec;
      const t=ring.time+=dt*(1+u.warp.value*5)*(1-.84*m.z+.54*m.y)*(lead?1:.77+i%5*.121);
      const giant=spec===giantWest||spec===giantEast;
      const radius=d*lerp(r,mr,narrow);
      root.position.set(d*lerp(x,mx,narrow),3.8+d*lerp(y,my,narrow),22-d);
      if(giant){
        // Keep the eclipse clear across the opening camera's aspect ratios.
        const edge=THREE.MathUtils.clamp((u.aspect.value-1.78)*.36,-.18,.25);
        root.position.x+=side*d*edge;
      }
      root.scale.setScalar(radius);
      root.rotation.set(pitch,turn+.088*sin(.21*t),spin*.23,'YXZ');
      root.updateMatrixWorld(true);
      // Both endpoints must use the same gate pose. A rotating ring or
      // a portrait layout change must not count as the traveler moving.
      matrix.copy(root.matrixWorld).invert();
      point.copy(u.feet.value).applyMatrix4(matrix);
      if(wave.moving&&ring.armed)prev.copy(wave.previous).applyMatrix4(matrix);
      if(wave.moving&&ring.armed&&prev.z*point.z<=0&&prev.z!==point.z){
        const f=prev.z/(prev.z-point.z);
        if(Math.hypot(lerp(prev.x,point.x,f),lerp(prev.y,point.y,f))<1.55){
          ring.burst=1;ring.armed=false;crossed=true;
          wave.origin.copy(root.position);wave.age=0;
        }
      }
      if(abs(point.z)>1.2)ring.armed=true;
      const burst=ring.burst*=Math.exp(-dt*2.65);
      // Keep every portal interactive, but submit only those seen directly
      // or reflected across the water at y = -6.5.
      bounds.center.copy(root.position);bounds.radius=radius*2.4;
      frontSlot=frustum.intersectsSphere(bounds)?frontInk:-1;
      bounds.center.y=-13-bounds.center.y;
      mirrorSlot=frustum.intersectsSphere(bounds)?mirrorInk:-1;
      if(frontSlot<0&&mirrorSlot<0)continue;
      const slot=visible++;
      const near=1-THREE.MathUtils.smoothstep(point.length(),.5,3.15);
      // A slow tide of light passes through the banks. A crossing sends
      // a much stronger pulse out from that exact portal in world space.
      const crest=wave.age*148-root.position.distanceTo(wave.origin);
      const ripple=wave.age<5?Math.exp(-Math.abs(crest)/(crest>0?68:19)):0;
      const beat=(wave.time+9.4-(abs(root.position.x)+.32*d)/102)%9.4;
      const tide=beat<0?0:Math.exp(-beat*1.75)*Math.min(1,beat*5);
      const pulse=Math.min(2,burst+.62*near+.49*u.warp.value+1.45*ripple+1.02*tide);
      const power=lead?light:lerp(light*(.88+.09*cos(t*.78)+.27*tide),1,near);
      fireData.setXYZW(slot,t,pulse,spin,power);
      const a=spin*t*(giant?.52:1);
      // Offset the light field a little behind the strokes.
      matrix.copy(root.matrixWorld);
      const e=matrix.elements;
      e[12]-=.049*e[8];e[13]-=.049*e[9];e[14]-=.049*e[10];
      if(frontSlot>=0){
        direct.state.setXYZW(frontCount,t,pulse,spin,power);
        direct.field.setMatrixAt(frontCount++,matrix);
      }
      if(mirrorSlot>=0){
        mirror.state.setXYZW(mirrorCount,t,pulse,spin,power);
        mirror.field.setMatrixAt(mirrorCount++,matrix);
      }
      const flare=1+burst*.26+.08*ripple;
      const breathing=(1+.063*sin(t*2.4))*(1+burst*1.4);
      if(kind==='orbit'){
        place(numerals,root,0,a*.102);
        place(wheel,root,0,-a*.28,1,.91+.25*sin(a*.56),.26);
        place(outer,root,0,.87+a*.19,flare,.31,1.15+.23*sin(a*.46));
        place(seal,root,0,1.21+a*.34,1,.88,-.44);
        place(heart,root,0,-a*.34,breathing);
      }else{
        const lunar=kind==='moon',prism=kind==='prism',star=kind==='compass';
        place(numerals,root,0,prism?.19*sin(a*.53):a*.083);
        place(wheel,root,.044,-a*.185);
        place(outer,root,-.082,a*(star?.098:.26),flare,.12*cos(t*.42),.11*sin(t*.54));
        place(seal,root,.088,lunar?.24*sin(a*.57)-.32:-a*.27,1+.08*near);
        place(heart,root,.121,lunar?.24*sin(a*.57)-.32:prism?.1*sin(a):a*.44,breathing);
      }
      const nearPlane=frustum.planes[5];
      if(frontSlot>=0&&strokesInView(frustum.planes,direct.poses,frontSlot,strokes.radiiSq,false)){
        const depth=nearPlane.distanceToPoint(root.position)-radius*2;
        direct.pixels=Math.max(direct.pixels,mainFocal*radius/Math.max(.01,depth));
        direct.ink.setXYZW(frontInk++,t,pulse,spin,power);
      }
      if(mirrorSlot>=0&&strokesInView(frustum.planes,mirror.poses,mirrorSlot,strokes.radiiSq,true)){
        const depth=nearPlane.distanceToPoint(bounds.center)-radius*2;
        mirror.pixels=Math.max(mirror.pixels,mirrorFocal*radius/Math.max(.01,depth));
        mirror.ink.setXYZW(mirrorInk++,t,pulse,spin,power);
      }
      root.matrixWorld.toArray(frames.array,slot*16);
    }
    finish(direct,frontCount,frontInk);finish(mirror,mirrorCount,mirrorInk);
    sparks.visible=visible>0;
    if(visible)frames.needsUpdate=fireData.needsUpdate=true;
    sparks.geometry.instanceCount=visible*perSeal;
    return crossed;
  }
  return {rings,update};
}

export function makeOrrery(scene,u,onCross){
  // Keep adjacent silhouettes different in the wide and portrait compositions.
  const banks=[
    sealBank(scene,u,[west[0],giantWest],true,-1),
    sealBank(scene,u,[east[0]],true,1,'orbit'),
    sealBank(scene,u,[giantEast],true,1),
  ];
  const families={
    moon:[west[3],west[7],west[15],east[2],east[9],east[13],east[17]],
    compass:[west[2],west[6],west[10],west[16],east[3],east[6],east[11],east[14]],
    orbit:[west[1],west[9],west[12],east[4],east[7],east[15]],
    prism:[west[4],west[8],west[13],west[17],east[1],east[5],east[12]],
    clock:[west[5],west[11],west[14],east[8],east[10],east[16]]
  };
  for(const [kind,layout] of Object.entries(families))banks.push(sealBank(scene,u,layout,false,1,kind));
  const wave={time:.58,age:10,origin:new THREE.Vector3(),previous:new THREE.Vector3(),ready:false,moving:false};
  const rings=banks.flatMap(bank=>bank.rings);
  const frustum=new THREE.Frustum(),vp=new THREE.Matrix4();
  const plane=new THREE.Plane(),normal=new THREE.Vector3(),hit=new THREE.Vector3();
  return {
    reset(){
      wave.ready=wave.moving=false;wave.age=10;
      for(const ring of rings){ring.armed=true;ring.burst=0}
    },
    update(dt,camera,screenHeight,mirrorHeight){
      camera.updateMatrixWorld();
      frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
      wave.time+=dt;wave.age+=dt;
      const traveled=wave.previous.distanceToSquared(u.feet.value);
      wave.moving=wave.ready&&dt>0&&traveled>1e-12&&traveled<64;
      const focal=.5*camera.projectionMatrix.elements[5];
      for(const bank of banks)if(bank.update(dt,frustum,wave,screenHeight*focal,mirrorHeight*focal))onCross();
      wave.previous.copy(u.feet.value);wave.ready=true;
    },
    pick(ray,limit){
      let destination=null;
      for(const {root} of rings){
        root.getWorldDirection(normal);
        plane.setFromNormalAndCoplanarPoint(normal,root.position);
        if(!ray.intersectPlane(plane,hit))continue;
        const d=ray.origin.distanceTo(hit);
        if(d>.075&&d<limit&&hit.distanceTo(root.position)<1.57*root.scale.x){
          destination=root.position.clone();limit=d;
        }
      }
      return destination;
    }
  };
}
