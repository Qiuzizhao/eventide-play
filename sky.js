import * as THREE from './vendor/three.module.js';
import {coastalAir} from './mountains.js';

// Each chapter's colour transform is linear in the original RGB. Evaluate
// the three basis colours once per frame, including during chapter fades.
function chapterMatrix(matrix,{x,y,z,w}){
  const a=matrix.elements, mix=THREE.MathUtils.lerp;
  for(let i=0;i<3;i++){
    const r=+(i===0),g=+(i===1),b=+(i===2),lum=.30*r+.52*g+.18*b;
    let R=mix(r,b*.82,x),G=mix(g,g*1.12+r*.12,x),B=mix(b,r*1.1+b*.22,x);
    R=mix(R,r*1.04+lum*.11,y);G=mix(G,g*.52,y);B=mix(B,b*.6+r*.05,y);
    R=mix(R,.32*lum*.57+r*.12,z);G=mix(G,.53*lum*.57+g*.12,z);B=mix(B,.79*lum*.57+b*.12,z);
    a[i*3]=mix(R,r*1.15+lum*.22,w);
    a[i*3+1]=mix(G,g*1.03+lum*.14,w);
    a[i*3+2]=mix(B,b*.98+lum*.13,w);
  }
}

// A periodic directional wave spectrum, baked once. Integer wave numbers
// close the tile exactly. The two slope channels are analytic derivatives
// of the same waves as the elevation and compression channels.
function oceanSpectrum(){
  const size=256, values=new Float32Array(size*size*4);
  const lut=Float32Array.from({length:size},(_,i)=>Math.sin(i*Math.PI*2/size));
  for(let j=0;j<48;j++){
    const theta=1.09*Math.sin(j*2.39996+.16);
    const freq=4.7*Math.pow(5.4,(j+.5)/48);
    const kx=Math.round(freq*Math.sin(theta)),kz=Math.round(freq*Math.cos(theta));
    const phase=(j*j*83+j*37+11)&255, norm=Math.hypot(kx,kz);
    const dx=kx/norm,dz=kz/norm;
    for(let y=0,i=0;y<size;y++){
      for(let x=0,k=phase+y*kz;x<size;x++,i+=4,k+=kx){
        const h=lut[k&255],s=lut[(k+64)&255];
        values[i]-=s*dx;values[i+1]-=s*dz;
        values[i+2]+=h*9/norm;values[i+3]+=h*norm/15;
      }
    }
  }
  const pixels=new Uint8ClampedArray(values.length);
  for(let i=0;i<values.length;i++)pixels[i]=127.5+8*values[i];
  const map=new THREE.DataTexture(new Uint8Array(pixels.buffer),size,size,THREE.RGBAFormat);
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.magFilter=THREE.LinearFilter;map.minFilter=THREE.LinearMipmapLinearFilter;
  map.generateMipmaps=map.needsUpdate=true;
  return map;
}

// The eclipse has a fixed world position. The sea reflects the same ray field
// plus a second camera pass over nearby physical objects.
export async function makeSky(shared) {
  const loader = new THREE.TextureLoader();
  const [fjord, light] = await Promise.all(['fjord','corona'].map(key => loader.loadAsync('./assets/'+key+'.png')));
  const bytes = new Uint8Array(256 * 256 * 2);
  crypto.getRandomValues(bytes.subarray(0,65536));
  crypto.getRandomValues(bytes.subarray(65536));
  const tex = new THREE.DataTexture(bytes,256,256,THREE.RGFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = tex.needsUpdate = true;
  shared.noiseMap={value:tex};
  shared.coast={value:null};
  shared.chapterGrade={value:new THREE.Matrix3()};
  // The same fronts that throw up the spray also bend the ocean mesh.
  shared.tides={value:Array.from({length:6},()=>new THREE.Vector4())};
  const mirror=new THREE.PerspectiveCamera(), target=new THREE.WebGLRenderTarget(768,432,{
    generateMipmaps:true,minFilter:THREE.LinearMipmapLinearFilter
  });
  const projection=new THREE.Matrix4();
  const aim=new THREE.Vector3(), oldClear=new THREE.Color();
  // The eclipse basis is constant over a whole view. Compute it twice
  // per frame instead of reconstructing it for every sky and water pixel.
  const skyFrame=new THREE.Matrix4(),seaFrame=new THREE.Matrix4();
  const sight=new THREE.Vector3(),right=new THREE.Vector3(),up=new THREE.Vector3();
  const origin=new THREE.Vector3(0,3.8,22),seaEye=new THREE.Vector3();
  function eclipseFrame(frame,eye){
    sight.subVectors(core,eye);
    const distance=Math.max(.01,sight.length()),r=460*shared.scale.value;
    sight.divideScalar(distance);
    if(Math.abs(sight.y)>.998)up.set(0,0,1);else up.set(0,1,0);
    right.crossVectors(sight,up).normalize();up.crossVectors(right,sight);
    const limb=Math.sqrt(Math.max(.014*r*r,distance*distance-r*r));
    const apparent=r/THREE.MathUtils.lerp(limb,distance,THREE.MathUtils.smoothstep(distance,2*r,4.2*r));
    const angle=shared.slant.value*THREE.MathUtils.clamp(sight.z*4,-1,1);
    const s=Math.sin(angle),c=Math.cos(angle);
    frame.set(
      c*right.x-s*up.x,s*right.x+c*up.x,sight.x,apparent,
      c*right.y-s*up.y,s*right.y+c*up.y,sight.y,Math.min(.42,.067/apparent),
      c*right.z-s*up.z,s*right.z+c*up.z,sight.z,THREE.MathUtils.smoothstep(eye.distanceTo(origin),9,70),
      0,0,0,1
    );
  }
  const mat = new THREE.ShaderMaterial({
    depthWrite:false, depthTest:true,
    uniforms: {...shared,skyFrame:{value:skyFrame},seaFrame:{value:seaFrame},spectrum:{value:oceanSpectrum()},reflected:{value:target.texture},reflectVP:{value:projection}, fjord:{value:fjord}, corona:{value:light}},
    vertexShader:`
      varying vec2 screen;
      void main(){screen=position.xy;gl_Position=vec4(position.xy,1.,1.);}
    `,
    fragmentShader:`
    #ifdef OCEAN
      varying vec3 surfacePoint;
      varying vec2 crestSlope;
      uniform sampler2D reflected,spectrum,skyLight;
      uniform bool lite;
      uniform mat4 reflectVP;
    #else
      varying vec2 screen;
    #endif
    uniform mat4 skyFrame,seaFrame;
    uniform vec3 feet,eyePosition;
    uniform sampler2D fjord,corona,noiseMap,coast;
    uniform float aspect,lens,t,warp,pulse,age,scale,slant,altitude;
    uniform vec2 hit;
    uniform vec4 mood;
    ${coastalAir}
    const float PI=3.14159265;
    mat2 rotation(float a){float c=cos(a),s=sin(a);return mat2(c,s,-s,c);}
    vec2 noise2(vec2 uv){return texture2D(noiseMap,(uv+.5)/256.).rg-.5;}
    float grain(vec2 p){
      vec3 a=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
      a+=dot(a,a.yzx+33.33);return fract((a.x+a.y)*a.z);
    }
    float gauss(float d){return exp(-d*d);}
    vec3 coronaLight(vec2 p,float r,float lensing){
      // The texture ends at |q.y| < 1.48. Leave ample room for lensing,
      // noise and the belt displacement before rejecting a ray.
      // Adjacent reflected rays can diverge sharply across wave crests.
      // Keep their implicit mip derivatives continuous.
      #ifndef OCEAN
        if(abs(p.y)>1.75)return vec3(0.);
      #endif
      float a=atan(p.y,p.x);
      float spin=(.026+.045*warp)*sin(3.*a+t*.42)+.014*sin(6.*a-t*.28);
      float belt=gauss((p.y+.32)*5.);
      vec2 q=rotation(spin*lensing*(1.-belt))*p;
      // Stretch the outer disc tangentially, leaving the central circle round.
      float wing=max(0.,abs(q.x)-1.33);
      q.x=sign(q.x)*(min(abs(q.x),1.33)+wing/(1.+.34*wing));
      vec2 n=noise2(q*vec2(6.,25.)+vec2(t*.47,.17*t));
      vec2 stream=noise2(vec2(q.x*3.+t*.58,q.y*50.+n.y*.7));
      q+=vec2(n.x*.007+stream.x*.008,n.y*.005+stream.y*.004)*(.25+.75*smoothstep(.99,1.08,r)+belt);
      q.x+=belt*.057*sin(t*.8+p.x*2.)+.009*sin(t*1.7+p.x*6.)*belt;
      q.y+=.008*sin(t*.66+p.x*4.)*belt;
      vec2 uv=q*vec2(.1392,.345)+vec2(.497,.490);
      float edge=smoothstep(0.,.082,min(uv.y,1.-uv.y))*smoothstep(0.,.105,min(uv.x,1.-uv.x));
      vec3 flame=texture2D(corona,uv).rgb*edge;
      float flicker=.96+.12*stream.x+.14*noise2(vec2(p.x*4.+t*.57,r*12.)).r;
      return flame*(flicker*(1.+.22*warp));
    }
    // Camera-facing basis of the event horizon.
    vec3 gravity(vec3 ray,vec3 backdrop,mat4 basis) {
      float front=dot(ray,basis[2].xyz);
      if(front<basis[3].y)return backdrop;
      vec2 p=vec2(dot(ray,basis[0].xyz),dot(ray,basis[1].xyz))/(front*basis[3].x);
      float r=length(p);
      if(r>=6.5)return backdrop;
      float k=1.-smoothstep(2.,6.5,r);
      float lensing=gauss((r-1.)*1.9);
      vec3 flame=coronaLight(p,r,lensing);
      float nd=abs(r-1.);
      float line=gauss((p.y+.33)*5.)*exp(-abs(p.x)*.61);
      float halo=(.185*exp(-2.9*nd)+.052*exp(-.79*nd)+.16*line);
      float glow=.024/(.04+nd);
      vec3 gold=vec3(1.,.655,.324);
      vec3 emission=flame*vec3(1.11,1.08,1.04)+gold*(halo+.34*glow);
      emission*=1.-.18*smoothstep(1.,3.6,r);
      vec3 core=vec3(.003,.006,.013)+vec3(.018,.01,.006)*pow(min(1.,r),4.);
      float mask=smoothstep(.969,1.05,r);
      vec3 base=mix(core,backdrop*(1.-.52*lensing),mask);
      // The fourth chapter leaves a cold, still photon ring. The fifth ignites its core.
      emission=grade(emission);
      if(mood.z>.000001){
        vec3 ice=vec3(.67,.84,1.)*(.82*gauss(nd*96.)+.082*exp(-5.*nd)+.04/(.18+r));
        emission=mix(emission,ice+flame.b*vec3(.15,.26,.38),mood.z);
      }
      if(mood.w>.000001){
        vec3 dawn=vec3(1.,.89,.66)*(1.21/(.61+r*r)+.36*exp(-.4*r));
        emission=mix(emission,dawn+flame*.29,mood.w);
        base+=mood.w*(1.-mask)*vec3(.68,.53,.31);
      }
      if(warp>0.)emission+=vec3(1.,.77,.48)*(.44*gauss((r-1.-warp*2.5)*22.)+.18*exp(-.6*r))*warp;
      return mix(backdrop,base+emission,k*mix(smoothstep(-.016,.065,ray.y),1.,basis[3].z));
    }
    vec3 atmosphere(vec3 ray){
      float lon=atan(ray.x,-ray.z);
      float lat=asin(clamp(ray.y,-1.,1.));
      float az=abs(lon);
      float strip=lon*.598;
      float u=.5+sign(strip)*(.5-abs(mod(abs(strip)+.5,2.)-1.));
      vec2 wind=noise2(vec2(lon*10.,lat*24.)+vec2(t*.054,0.));
      float dusk=smoothstep(.04,2.85,az);
      float clearBand=1.-smoothstep(.19+.11*dusk,.39+.15*dusk,lat);
      float rim=smoothstep(.54,.81,abs(u-.5)*2.);
      clearBand=max(clearBand,rim*(1.-smoothstep(.39,.52,lat)));
      clearBand=max(clearBand,smoothstep(2.76,PI,az));
      float skyWeight=terrainMix*clearBand;
      vec3 painted=vec3(0.);
      if(skyWeight<1.){
        float v=.2098+lat*1.31+.036*smoothstep(.77,1.02,az)*sin(lon*17.);
        vec2 dir=vec2(lon,lat-altitude);
        float range=length(dir)/scale;
        float bend=.04*gauss((range-1.)*2.)*smoothstep(.02,.14,lat);
        vec2 uv=vec2(u,v)-dir*bend*6.+.003*wind*smoothstep(.05,.22,lat);
        vec3 land=texture2D(fjord,uv).rgb;
        land=mix(land,texture2D(fjord,vec2(1.-uv.x,uv.y+.027*cos(lon*7.))).rgb,.52*smoothstep(.712,.858,az));
        land*=mix(vec3(.66,.78,.82),vec3(1.05,1.,.93),smoothstep(.03,.66,land.r));
        land=mix(land,vec3(.012,.028,.048),smoothstep(.75,1.26,v));
        land*=1.-.63*smoothstep(.15,1.9,az);
        painted=land;
      }
      if(skyWeight<=0.)return grade(painted);
      // When leaving the promontory, the painted silhouettes give way to
      // the relief mesh. Keep the high cirrus and the original amber horizon.
      vec3 haze=airLight(dusk);
      vec3 upper=mix(vec3(.12,.215,.26),vec3(.043,.105,.174),dusk);
      vec3 clearSky=mix(haze,upper,1.-exp(-max(0.,lat)*4.9));
      float clouds=noise2(vec2(lon*17.,lat*63.)+2.*wind).x;
      float vapor=.044*clouds+.085*wind.x;
      vec2 behind=noise2(vec2(ray.x*12.,lat*32.)+vec2(t*.054,0.));
      clearSky+=mix(vapor,.09*behind.x,smoothstep(2.38,3.03,az));
      return grade(mix(painted,clearSky,skyWeight));
    }
    #ifdef SKY_LIGHT
    // The reflection needs radiance from all directions, including the
    // half sphere outside the screen. Pack HDR into a filterable RGBA8 map.
    void main(){
      vec2 angle=(screen+vec2(0.,1.))*vec2(PI,.25*PI);
      vec3 ray=vec3(sin(angle.x)*cos(angle.y),sin(angle.y),-cos(angle.x)*cos(angle.y));
      vec3 c=gravity(ray,atmosphere(ray),seaFrame);
      gl_FragColor=vec4(sqrt(clamp(c*.25,0.,1.)),1.);
    }
    #elif defined(OCEAN)
    vec3 water(vec3 d){
      vec2 p=surfacePoint.xz;
      float travel=length(surfacePoint-cameraPosition),down=max(.0,-d.y);
      float foot=distance(p,feet.xz),ground=1.-smoothstep(.0,.7,abs(feet.y+6.5));
      float clock=t*.91;
      // Three independently advected wave bands. Rotating the gradients back
      // as well as the coordinates keeps the reflected sky attached to the sea.
      mat2 crossWind=mat2(.8,.6,-.6,.8),breeze=mat2(.96,-.28,.28,.96);
      vec2 current=noise2(p*.034+clock*vec2(.021,-.05));
      vec4 swell=texture2D(spectrum,(p+3.45*current-vec2(.31,1.74)*clock)/21.7)-.5;
      vec4 chop=texture2D(spectrum,(crossWind*p+.29*swell.rg-vec2(.11,.86)*clock)/5.93)-.5;
      vec4 ripple=texture2D(spectrum,(breeze*p+.059*chop.rg-vec2(-.09,.41)*clock)/1.49)-.5;
      vec2 slope=.35*swell.rg*(1.+.68*swell.b)+.30*(chop.rg*crossWind)+.185*(ripple.rg*breeze);
      slope*=1.+.27*mood.x+.39*current.r;
      slope+=crestSlope;
      vec2 delta=p-feet.xz;
      float wet=0.,imprint=0.,shade=1.;
      if(ground>0. && foot<7.){
        float contact=ground*exp(-foot*1.86);
        float ring=foot*16.-clock*5.4+chop.b*2.6+swell.b*1.7+.66*ripple.g;
        slope+=delta/max(foot,.08)*(.116*contact*sin(ring));
        wet=contact*smoothstep(.13,.29,foot)*smoothstep(.89,.998,cos(ring));
        wet*=.08+.91*smoothstep(-.08,.26,chop.g+.53*ripple.r);
        shade-=.46*exp(-foot*foot*4.)*ground;
        // Keep a narrow reflection of the traveler anchored to the boots.
        vec2 reach=(cameraPosition.xz-feet.xz)*(1.84/(abs(cameraPosition.y+6.5)+1.84));
        vec2 across=delta-reach*clamp(dot(delta,reach)/max(.01,dot(reach,reach)),0.,1.);
        imprint=ground*exp(-2.42*dot(across,across))*(1.-smoothstep(5.,7.,foot));
      }
      vec3 normal=normalize(vec3(slope.x,1.,slope.y));
      float facing=clamp(dot(-d,normal),.0,1.);
      vec3 rd=reflect(d,normal);
      rd.y=abs(rd.y);
      vec3 reflection;
      if(lite){
        vec2 angle=vec2(.5+atan(rd.x,-rd.z)*(.5/PI),asin(min(1.,rd.y))*(2./PI));
        vec3 packedLight=texture2D(skyLight,angle).rgb;
        reflection=packedLight*packedLight*4.;
      }else{
        reflection=gravity(rd,atmosphere(rd),seaFrame);
      }
      // Reproject in camera space so the ripples also work looking sideways.
      vec3 flatRay=vec3(d.x,-d.y,d.z);
      vec4 m=reflectVP*vec4(mix(flatRay,rd,.255-.214*imprint),0.);
      vec2 uv=m.xy/max(.001,m.w)*.5+.5;
      vec4 image=texture2D(reflected,uv,-.73);
      float edge=min(min(uv.x,uv.y),min(1.-uv.x,1.-uv.y));
      float coverage=smoothstep(0.,.035,edge)*step(.001,m.w)*.95;
      reflection=reflection*(1.-coverage*image.a)+image.rgb*coverage;

      // Grazing rays carry the sky. Looking down reveals the cold body of
      // water under the film and, on the shelf, light returning from the bed.
      float reveal=terrainMix;
      vec2 shore=texture2D(coast,coastCoord(p)).rg;
      float bank=shore.g*40.;
      float shelf=exp(-.105*bank)*(.66+.52*shore.r)*reveal;
      float crest=.44*swell.b+.26*chop.b+.18*ripple.a+.31*current.g;
      vec3 deep=vec3(.009,.081,.119)+vec3(.011,.058,.061)*(.42+current.x);
      vec3 body=mix(deep,vec3(.047,.342,.349),shelf);
      body*=max(.38,1.+1.13*crest+.63*slope.y);
      float grazing2=(1.-facing)*(1.-facing);
      float grazing=grazing2*grazing2;
      float fresnel=min(.94,.235+.62*grazing+.22*imprint);
      vec3 oceanTint=mix(grade(body),body*vec3(.52,1.27,1.63),mood.x);
      vec3 sea=mix(oceanTint,reflection*vec3(.90,.97,1.),fresnel);
      // Each facet can catch the core, the wider halo, or both.
      vec3 source=seaFrame[2].xyz;
      float alignment=clamp(dot(rd,source),0.,1.);
      float shine=pow(alignment,420.)*.58+pow(alignment,4100.)*2.55;
      float glow=pow(alignment,39.)*.19;
      vec3 light=grade(vec3(1.,.74,.39));
      sea+=light*(shine+glow)*(.37+.63*grazing2)*(1.-image.a*coverage);
      // The lit side of a steepening wave transmits more blue-green light.
      float ridge=max(0.,crest+.77*slope.y+.26*chop.a+.21*ripple.a+.13);
      vec3 scatter=mix(grade(vec3(.027,.165,.19)),vec3(.033,.223,.313),mood.x);
      sea+=scatter*ridge*(.62+.48*down);
      sea=(sea+mix(scatter,light,.4)*wet)*shade;

      float skyline=max(.48*exp(-down*35.)+.52*exp(-down*127.),reveal*smoothstep(470.,1950.,travel));
      vec3 haze=skyline>.001?atmosphere(normalize(vec3(d.x,.0001,d.z))):sea;
      if(reveal<.001)return mix(sea,haze,skyline);
      if(bank<9.){
        float wash=bank+1.12*swell.b+.47*chop.b+.18*ripple.a;
        float edgeWave=wash-.96-.74*sin(clock*1.34+3.6*current.x+1.1*swell.g+dot(p,vec2(.18,.12)));
        float lace=smoothstep(-.19,.22,chop.a+.65*ripple.a+.24*swell.b);
        float bubbles=gauss((ripple.r+.78*chop.b)*9.);
        float front=gauss(edgeWave*3.4)+.39*gauss((edgeWave-.33)*7.);
        float backwash=gauss((edgeWave-2.31-.72*current.x)*2.21)*(.31+.54*current.y);
        float foam=(front+backwash)*(.32+.53*lace+.38*bubbles)*(.81+.51*current.y)
                  +exp(-.76*bank)*(.3+.32*lace+.32*bubbles);
        vec3 white=mix(grade(vec3(.83,.91,.94)),vec3(.69,.92,1.),mood.x);
        sea=mix(sea,white,clamp(foam,0.,1.)*reveal*(.43+.49*sqrt(down)));
      }
      vec4 veil=coastalVeil(surfacePoint,cameraPosition,t);
      sea=mix(sea,grade(veil.rgb),reveal*veil.a);
      return mix(sea,haze,skyline);
    }
    void main(){
      vec3 rd=normalize(surfacePoint-cameraPosition);
      vec3 col=water(rd);
      // The sea can be behind the eclipse from an elevated vantage point.
      // Intersect the view ray with its finite field before shading the wave.
      vec3 toCore=vec3(0.,3.8,22.)+460.*vec3(0.,sin(altitude),-cos(altitude))-cameraPosition;
      float along=dot(rd,toCore);
      if(cameraPosition.y>9. && along>0. && along<length(surfacePoint-cameraPosition)){
        float weight=smoothstep(9.,39.,cameraPosition.y);
        col=mix(col,gravity(rd,col,skyFrame),weight);
      }
      gl_FragColor=vec4(col+.023*(grain(gl_FragCoord.xy)-.5),1.);
    }
    #else
    void main(){
      vec2 st=screen*vec2(aspect,1.);
      float wave=0.,band=0.;
      if(pulse>0.){
        vec2 delta=st-hit;
        float radius=length(delta);
        wave=radius-1.36*age;
        band=gauss(wave*11.)*pulse;
        st+=delta/max(radius,.0001)*(.043*sin(wave*32.)*band);
      }
      st*=1.-.032*warp*dot(st,st);
      vec3 rd=normalize(vec3(st*lens,-1.)*mat3(viewMatrix));
      vec3 col=gravity(rd,atmosphere(normalize(vec3(rd.x,max(.00001,rd.y),rd.z))),skyFrame);
      if(pulse>0.)col+=band*vec3(.22,.16,.09)*gauss(wave*28.);
      col+=.023*(grain(gl_FragCoord.xy)-.5);
      gl_FragColor=vec4(col,1.);
    }
    #endif`
  });
  const sky = new THREE.Mesh(new THREE.PlaneGeometry(2,2),mat);
  sky.frustumCulled=false;
  sky.renderOrder=1;
  // A graduated ocean grid gives sub-metre spacing near the camera while
  // the outermost band reaches past the horizon. Actual waves write depth.
  const lightMap=new THREE.WebGLRenderTarget(768,192,{depthBuffer:false,wrapS:THREE.RepeatWrapping});
  const dome=new THREE.Mesh(sky.geometry,new THREE.ShaderMaterial({
    uniforms:mat.uniforms,defines:{SKY_LIGHT:1},depthTest:false,depthWrite:false,
    vertexShader:mat.vertexShader,fragmentShader:mat.fragmentShader
  }));
  dome.frustumCulled=false;
  mat.uniforms.skyLight={value:lightMap.texture};
  const seaMat=new THREE.ShaderMaterial({
    uniforms:mat.uniforms,defines:{OCEAN:1},side:THREE.DoubleSide,
    fragmentShader:mat.fragmentShader,
    vertexShader:`
      varying vec3 surfacePoint;
      varying vec2 crestSlope;
      uniform float t;
      uniform vec3 feet;
      uniform vec4 tides[6];
      uniform bool hasTides;
      void main(){
        vec2 a=position.xy;
        vec2 p=cameraPosition.xz+a*(12.+pow(abs(a),vec2(4.))*3600.);
        // Match the long swells' shading normals to their actual displacement.
        // Keep the contact patch under the boots at the gameplay waterline.
        vec3 phase=vec3(dot(p,vec2(.23,.56)),dot(p,vec2(-.54,.83)),dot(p,vec2(.94,1.47)))
                  -vec3(1.49,1.91,2.42)*t;
        vec3 drift=vec3(dot(p,vec2(.16,-.055)),dot(p,vec2(.19,.14)),dot(p,vec2(-.35,.22)))+.29*t;
        phase+=sin(drift);
        float r=length(p-cameraPosition.xz);
        float contact=smoothstep(.76,4.3,distance(feet.xz,p)+max(0.,feet.y+6.5));
        vec3 amp=vec3(.082,.039,.016)*contact*(1.-smoothstep(vec3(30.,19.,11.),vec3(88.,57.,34.),vec3(r)));
        vec3 h=sin(phase)*amp,g=cos(phase)*amp;
        float w=h.x+h.y+h.z;
        vec3 shift=cos(drift);
        crestSlope=-vec2(dot(g,vec3(.23,-.54,.94)+shift*vec3(.16,.19,-.35)),
                         dot(g,vec3(.56,.83,1.47)+shift*vec3(-.055,.14,.22)));
        if(hasTides&&distance(p,feet.xz)<22.){
          for(int i=0;i<6;i++){
            vec4 event=tides[i];
            if(event.w==0.)continue;
            vec2 delta=p-event.xy;
            float radius=length(delta);
            float h=radius-event.z;
            float env=event.w*exp(-abs(h)*3.1);
            w+=.087*env*cos(h*11.);
            crestSlope+=delta/max(.1,radius)*env*sin(h*11.)*.56;
          }
        }
        surfacePoint=vec3(p.x,-6.5+w,p.y);
        gl_Position=projectionMatrix*viewMatrix*vec4(surfacePoint,1.);
      }`
  });
  seaMat.uniforms.hasTides={value:false};
  // The water grid moves with the camera in XZ. Intersect its strips with
  // the four side planes in camera-relative world space. A continuous span
  // per strip keeps all visible cells in one draw, with their original diagonals.
  // Each swell is exactly zero beyond 88 m. Preserve every sample in the
  // central 118 m in each direction (also covers the 22 m splash patch
  // at maximum camera distance). Farther away the surface is planar and
  // the fragment shader still evaluates all three wave bands per pixel.
  const cells=140,band=4,grid=new THREE.PlaneGeometry(2,2,cells,cells);
  const edge=new Float64Array(cells+1),source=grid.index.array;
  const strips=new Uint16Array(source.length);
  const coord=i=>(i<14?i*4:i>126?168+(i-126)*4:i+42)/112-1;
  for(let j=0,k=0;j<=cells;j++)for(let i=0;i<=cells;i++){
    grid.attributes.position.setXY(k++,coord(i),-coord(j));
  }
  for(let i=0;i<=cells;i++){
    const a=grid.attributes.position.getX(i);
    edge[i]=a*(12+3600*a**4);
  }
  for(let row=0,k=0;row<cells;row+=band){
    for(let x=0;x<cells;x++)for(let j=0;j<band;j++){
      const index=((row+j)*cells+x)*6;
      for(let c=0;c<6;c++)strips[k++]=source[index+c];
    }
  }
  grid.index.setUsage(THREE.DynamicDrawUsage);
  const sea=new THREE.Mesh(grid,seaMat);
  sea.frustumCulled=false;sea.renderOrder=.5;
  const clip=new Float64Array(16),ranges=new Int32Array(2*cells/band).fill(-1);
  function lowerBound(x){
    let lo=0,hi=cells;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(edge[mid]<x)lo=mid+1;else hi=mid;
    }
    return lo;
  }
  function visibleGrid(camera,tides){
    const world=camera.matrixWorld.elements,proj=camera.projectionMatrix.elements;
    // All three swells sum to at most .137 m. Each of the six impact rings
    // adds at most .087 * 1.94 m. Leave extra room for GPU float rounding.
    const pad=tides?1.18:.16,dy=-6.5-camera.position.y;
    for(let i=0;i<4;i++){
      const base=i<2?0:4,sign=i%2?-1:1,span=1/proj[base?5:0];
      const nx=sign*world[base]-span*world[8];
      const ny=sign*world[base+1]-span*world[9];
      clip[i*4]=nx;
      clip[i*4+1]=sign*world[base+2]-span*world[10];
      clip[i*4+2]=dy*ny+Math.abs(ny)*pad+.025;
      clip[i*4+3]=nx===0?0:-1/nx;
    }
    let changed=false;
    for(let row=0,k=0;row<cells;row+=band,k+=2){
      const z0=edge[cells-row-band],z1=edge[cells-row];
      let lo=edge[0],hi=edge[cells];
      for(let i=0;i<16;i+=4){
        const nx=clip[i],nz=clip[i+1],b=clip[i+2]+nz*(nz<0?z0:z1);
        if(nx>0)lo=Math.max(lo,b*clip[i+3]);
        else if(nx<0)hi=Math.min(hi,b*clip[i+3]);
        else if(b<0){hi=-Infinity;break}
      }
      const a=lo<=hi?Math.max(0,lowerBound(lo)-1):0;
      const b=lo<=hi?Math.min(cells,lowerBound(hi)+1):0;
      if(ranges[k]!==a||ranges[k+1]!==b){
        ranges[k]=a;ranges[k+1]=b;changed=true;
      }
    }
    if(changed){
      let count=0;
      for(let row=0,k=0;row<cells;row+=band,k+=2){
        if(ranges[k]===ranges[k+1])continue;
        const start=6*(row*cells+ranges[k]*band),length=6*band*(ranges[k+1]-ranges[k]);
        source.set(strips.subarray(start,start+length),count);
        count+=length;
      }
      grid.setDrawRange(0,count);
      if(count){
        grid.index.clearUpdateRanges();grid.index.addUpdateRange(0,count);
        grid.index.needsUpdate=true;
      }
    }
    return grid.drawRange.count>0;
  }
  const previousEye=new THREE.Vector3(),previousRotation=new THREE.Quaternion();
  let lastMirror=-Infinity,previousReveal=0;
  let lastLight=-Infinity,lastReveal=-1;
  const lightEye=new THREE.Vector3();
  function invalidate(){lastLight=lastMirror=-Infinity}
  function setMirrorBudget(limited,lite=false){
    const width=lite?384:limited?576:768;
    if(target.width===width)return;
    target.setSize(width,width*9/16);
    // The new texture has no previous frame to reproject.
    invalidate();
  }
  const reflect=(renderer,scene,camera,now,idle,tracking)=>{
    chapterMatrix(shared.chapterGrade.value,shared.mood.value);
    camera.updateMatrixWorld();
    const altitude=shared.altitude.value;
    core.set(0,3.8+460*Math.sin(altitude),22-460*Math.cos(altitude));
    eclipseFrame(skyFrame,camera.position);
    const distanceSq=core.distanceToSquared(camera.position);
    disk.visible=distanceSq<365*365;
    horizon.geometry=distanceSq<(shared.scale.value*1800)**2?nearHorizon:farHorizon;
    horizon.geometry.boundingSphere.center.copy(core);
    horizon.geometry.boundingSphere.radius=454*shared.scale.value+.01;
    const tides=seaMat.uniforms.hasTides.value=shared.tides.value.some(wave=>wave.w>0);
    sea.visible=visibleGrid(camera,tides);
    if(!sea.visible){lastMirror=-Infinity;return}
    seaEye.copy(camera.position);seaEye.y=-13-seaEye.y;
    eclipseFrame(seaFrame,seaEye);
    // A rotation cannot invalidate this world-space lookup. Refresh on
    // transitions, parallax and changes to the painted coastline. Water
    // normals, sun glints and the directly visible sky animate every frame.
    if(shared.lite.value&&(!tracking||now-lastLight>=66||
        lightEye.distanceToSquared(seaEye)>Math.min(2.25,distanceSq*.000009)||
        Math.abs(lastReveal-shared.terrainMix.value)>.002)){
      renderer.setRenderTarget(lightMap);
      renderer.render(dome,camera);
      renderer.setRenderTarget(null);
      lightEye.copy(seaEye);lastLight=now;lastReveal=shared.terrainMix.value;
    }
    // reflectVP stays paired with its last rendered texture. The water
    // shader projects this frame's world-space reflection rays through it.
    // Cap reuse by elapsed time and accumulated parallax. At 60 Hz
    // a steady camera draws the mirror once every three frames.
    if((idle||tracking)&&now-lastMirror<=(tracking?42:34)&&shared.pulse.value===0){
      const delta=camera.position.distanceToSquared(previousEye);
      const facing=Math.abs(camera.quaternion.dot(previousRotation));
      const a=camera.projectionMatrix.elements,b=mirror.projectionMatrix.elements;
      const still=idle&&!tides&&delta<1e-8&&facing>1-1e-10&&camera.projectionMatrix.equals(mirror.projectionMatrix);
      const glide=tracking&&facing>.999998&&Math.abs(a[0]-b[0])<.001&&Math.abs(a[5]-b[5])<.001&&
        Math.abs(camera.position.y-previousEye.y)<.065&&delta<(camera.position.y>15?2.56:.25)&&
        Math.abs(previousReveal-shared.terrainMix.value)<.001;
      if(still||glide){if(!tracking)lastMirror=-Infinity;return}
    }
    previousReveal=shared.terrainMix.value;
    previousEye.copy(camera.position);
    previousRotation.copy(camera.quaternion);
    lastMirror=now;
    mirror.position.copy(seaEye);
    camera.getWorldDirection(aim);aim.y*=-1;
    mirror.lookAt(aim.add(mirror.position));
    mirror.projectionMatrix.copy(camera.projectionMatrix);
    mirror.updateMatrixWorld();
    projection.multiplyMatrices(mirror.projectionMatrix,mirror.matrixWorldInverse);
    mirror.layers.set(1);
    const alpha=renderer.getClearAlpha();
    renderer.getClearColor(oldClear);
    renderer.setClearColor(0x000000,0);
    renderer.setRenderTarget(target);
    renderer.render(scene,mirror);
    renderer.setRenderTarget(null);
    renderer.setClearColor(oldClear,alpha);
  };
  // The sky and ocean already contain the lensed image. Deposit just its
  // spherical depth before drawing the transparent peaks and orbital dust.
  const farHorizon=new THREE.SphereGeometry(1,64,40),nearHorizon=new THREE.SphereGeometry(1,96,64);
  const horizon=new THREE.Mesh(farHorizon,new THREE.ShaderMaterial({
    uniforms:mat.uniforms,colorWrite:false,depthWrite:true,
    vertexShader:`
      uniform float altitude,scale;
      void main(){
        vec3 center=vec3(0.,3.8,22.)+460.*vec3(0.,sin(altitude),-cos(altitude));
        vec3 p=center+position*scale*454.;
        gl_Position=projectionMatrix*viewMatrix*vec4(p,1.);
      }`,
    fragmentShader:'void main(){gl_FragColor=vec4(0.);}'
  }));
  const core=new THREE.Vector3();
  farHorizon.boundingSphere=nearHorizon.boundingSphere=new THREE.Sphere();
  horizon.renderOrder=2;
  sky.add(horizon);
  // Close to the dark sun the thin annulus resolves into a rotating field of
  // filaments. Its plane and orbiting particles share a world-space centre.
  // Both orbit and world position vary linearly across this flat annulus.
  const disk=new THREE.Mesh(new THREE.RingGeometry(.98,3.82,224,1),new THREE.ShaderMaterial({
    uniforms:mat.uniforms,side:THREE.DoubleSide,depthWrite:false,transparent:true,
    blending:THREE.AdditiveBlending,forceSinglePass:true,
    vertexShader:`
      uniform float altitude,slant,scale;
      varying vec2 orbit;
      varying vec3 world;
      varying float strength;
      void main(){
        vec3 center=vec3(0.,3.8,22.)+460.*vec3(0.,sin(altitude),-cos(altitude));
        vec3 u=vec3(cos(slant),sin(slant),0.);
        vec3 v=vec3(.12*sin(slant),-.12*cos(slant),.9928);
        orbit=position.xy;
        world=center+460.*scale*(position.x*u+position.y*v);
        strength=1.-smoothstep(155.,365.,distance(cameraPosition,center));
        gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
      }`,
    fragmentShader:`
      uniform float t,altitude,scale;
      uniform vec4 mood;
      uniform sampler2D noiseMap;
      varying vec2 orbit;
      varying vec3 world;
      varying float strength;
      void main(){
        if(strength<.001)discard;
        vec3 center=vec3(0.,3.8,22.)+460.*vec3(0.,sin(altitude),-cos(altitude));
        vec3 d=normalize(world-cameraPosition),oc=center-cameraPosition;
        float b=dot(d,oc);
        if(b>0.&&b<length(world-cameraPosition)&&length(oc-b*d)<scale*459.)discard;
        float r=length(orbit);
        float a=atan(orbit.y,orbit.x)-.72*t/pow(r,1.5)+r*.34;
        vec2 flow=vec2(cos(a),sin(a));
        float swirl=texture2D(noiseMap,(flow*5.+vec2(7.,55.)*r)/256.).r;
        float fine=texture2D(noiseMap,(flow*21.+vec2(1.,171.)*r+swirl)/256.).g;
        float fade=smoothstep(.98,1.11,r)*(1.-smoothstep(1.13,3.8,r));
        float flame=(.17+swirl*swirl+.39*pow(fine,4.))*fade;
        vec3 sun=mix(vec3(1.,.631,.265),vec3(.42,.77,1.),mood.x+mood.z);
        sun=mix(sun,vec3(1.,.21,.074),mood.y);
        gl_FragColor=vec4(sun,flame*strength*.92);
      }`
  }));
  disk.frustumCulled=false;disk.renderOrder=3;sky.add(disk);
  return {sky,sea,reflect,invalidate,setMirrorBudget,get mirrorHeight(){return target.height}};
}
