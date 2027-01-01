import * as THREE from './vendor/three.module.js';

// Traced ridgelines. Each control point records x, z, crest height above
// low tide, and distance to the foot of the slope. The principal needles
// lie on the same viewing rays as the summits in the original panorama.
const ridges = [
  [[-77,-365,9,28],[-128,-353,24,42],[-171,-292,41,57],[-156,-256,28,51],[-147,-212,53,58],[-178,-198,34,56],[-155,-142,83,79],[-188,-115,63,65],[-178,-62,41,58],[-221,17,40,70],[-188,80,25,44]],
  [[-251,-354,16,42],[-224,-283,42,65],[-258,-237,69,88],[-246,-173,53,68],[-205,-118,77,77],[-241,-85,44,62],[-284,-65,34,49]],
  [[-115,-278,10,24],[-116,-233,17,29],[-130,-220,13,32],[-96,-147,21,32],[-137,-101,41,42],[-106,-82,24,43],[-111,-63,32,44],[-93,-30,12,31]],
  [[-156,-142,77,32],[-128,-123,35,24],[-124,-99,16,19]],
  [[-177,-261,41,33],[-154,-274,29,26],[-136,-307,19,20]],
  [[93,-396,12,34],[135,-373,23,41],[148,-312,27,46],[161,-269,50,63],[185,-217,43,58],[194,-186,68,59],[179,-142,79,76],[205,-106,44,65],[176,-81,59,57],[208,-31,45,69],[198,14,21,35]],
  [[246,-336,11,37],[278,-285,30,73],[246,-240,48,65],[267,-171,72,77],[240,-146,67,54],[268,-83,52,85],[316,-61,32,61]],
  [[114,-281,9,21],[151,-233,17,31],[128,-192,27,30],[152,-146,34,46],[111,-96,41,50],[107,-48,23,40],[131,-15,27,38],[109,29,14,32]],
  [[180,-141,74,42],[149,-138,38,30],[133,-149,18,20]],
  [[-283,56,12,39],[-239,115,37,70],[-176,129,46,62],[-138,171,56,61],[-131,222,30,42],[-104,243,19,44],[-61,292,12,32]],
  [[-159,84,12,29],[-123,121,26,36],[-99,159,18,36],[-77,177,11,27]],
  [[-186,143,36,40],[-211,184,52,78],[-207,223,65,78],[-170,278,34,64],[-136,301,24,42]],
  [[251,61,13,29],[197,97,43,63],[174,142,56,73],[197,167,29,61],[183,221,67,74],[139,257,41,66],[120,322,23,49],[49,334,10,29]],
  [[120,86,9,27],[106,113,22,33],[92,148,17,33],[117,172,35,48],[93,215,16,33]],
  [[223,113,33,48],[261,135,52,61],[269,177,30,49],[290,225,19,44]]
];

const sea=-6.5, step=1.5, size=64, width=8*size, depth=9*size;
const x0=-384, z0=-480, stride=width+1;
const {min,max,abs,floor,imul,sqrt}=Math;
const sat=x=>min(1,max(0,x));
function hash(x,y) {
  let n=imul(x,19990303)^imul(y,1576871);
  n=imul(n^n>>>16,0x45d9f3b);
  return ((n^n>>>16)>>>0)/2147483648-1;
}
function noise(x,y) {
  const i=floor(x),j=floor(y);
  let s=x-i,t=y-j;s*=s*(3-2*s);t*=t*(3-2*t);
  return (hash(i,j)*(1-s)+hash(i+1,j)*s)*(1-t)
    +(hash(i,j+1)*(1-s)+hash(i+1,j+1)*s)*t;
}
function relief(){
  // Distort once in world space so adjoining mountain chains share faults.
  const length=stride*(depth+1), envelope=new Float32Array(length);
  const wx=new Float32Array(length),wz=new Float32Array(length);
  for(let j=0,k=0;j<=depth;j++) for(let i=0;i<=width;i++,k++){
    const x=x0+step*i,z=z0+step*j;
    wx[k]=x+16*noise(.029*x,.026*z)+4.3*noise(.111*x,.102*z)+1.7*noise(.29*x,.24*z);
    wz[k]=z+15*noise(.024*z+65,.031*x)+5*noise(.082*z,.11*x+8)+1.4*noise(.31*z,.22*x);
  }
  for(const chain of ridges)for(let m=1;m<chain.length;m++){
    const [x,z,h,w]=chain[m-1], [X,Z,H,W]=chain[m];
    const dx=X-x,dz=Z-z,d=1/(dx*dx+dz*dz),pad=max(w,W)+24;
    const i0=max(0,floor((min(x,X)-pad-x0)/step)),i1=min(width,(max(x,X)+pad-x0)/step);
    const j0=max(0,floor((min(z,Z)-pad-z0)/step)),j1=min(depth,(max(z,Z)+pad-z0)/step);
    for(let j=j0;j<=j1;j++)for(let i=i0,k=j*stride+i;i<=i1;i++,k++){
      const a=wx[k]-x,b=wz[k]-z,t=sat((dx*a+dz*b)*d);
      const u=a-t*dx,v=b-t*dz;
      const r=max(0,1-sqrt(u*u+v*v)/(w+t*(W-w)));
      const y=(h+t*(H-h))*r*(.57+.43*r);
      envelope[k]=max(envelope[k],y);
    }
  }
  for(let j=0,k=0;j<=depth;j++) for(let i=0;i<=width;i++,k++){
    let h=envelope[k];
    if(h<.1){envelope[k]=sea-4.5;continue}
    const x=i*step,z=j*step;
    const a=.81*x+.56*z,b=.81*z-.56*x;
    const vein=.54-abs(noise(a*.073,b*.049));
    const edge=.43-abs(noise(.16*a+2*vein,.11*b));
    const tooth=.44-abs(noise(.4*a,.32*b));
    const rock=vein*8.7+edge*5.6+tooth*2.8+1.3*noise(a*.76,b*.65);
    h+=sat(h/7)*(.45+.023*h)*rock;
    envelope[k]=sea-4.5+h;
  }
  return envelope;
}

// Shared by the terrain and the ocean. The low cloud layer thins along
// steep sightlines, so the coastline stays continuous from a flying camera.
export const coastalAir=`
  uniform float terrainMix;
  uniform mat3 chapterGrade;
  vec3 grade(vec3 v){return chapterGrade*v;}
  vec3 airLight(float dusk){
    return mix(vec3(.995,.747,.516),vec3(.265,.354,.434),pow(dusk,.48));
  }
  vec2 coastCoord(vec2 p){
    return ((p-vec2(${x0}.,${z0}.))/${step}+.5)/vec2(${stride}.,${depth+1}.);
  }
  // Sample suspended ribbons ahead of the surface, so haze can cross
  // ravines without painting a fixed contour line around each summit.
  float valleyCloud(vec3 q,vec2 drift){
    // The shore mask is exactly zero over open water. Avoid both dependent
    // noise fetches and the density calculation there.
    float shore=texture2D(coast,coastCoord(q.xz),2.).g;
    if(shore>=.94)return 0.;
    vec2 uv=q.xz*vec2(.023,.037)+drift;
    vec2 shape=texture2D(noiseMap,(uv+.5)/256.).rg-.5;
    float tendril=texture2D(noiseMap,(uv*3.7+shape+drift)/256.).g-.5;
    float level=q.y-9.-shape.x*11.-tendril*3.;
    float thickness=5.+shape.y*5.;
    float coverage=smoothstep(-.35,.34,shape.y+tendril*.50+.1);
    return exp(-abs(level)/thickness)*coverage*(1.-smoothstep(.0,.94,shore));
  }
  vec4 coastalVeil(vec3 p,vec3 eye,float time){
    vec3 delta=p-eye;
    float dist=max(.01,length(delta));
    vec3 dir=delta/dist;
    float dusk=smoothstep(.04,2.85,abs(atan(dir.x,-dir.z)));
    float glint=pow(max(0.,-dir.z),5.);
    float height=max(0.,p.y+6.5);
    vec2 drift=vec2(time*.006,time*-.0017);
    vec2 uv=p.xz*vec2(.024,.043)+drift;
    vec2 bank=texture2D(noiseMap,(uv+.5)/256.).rg-.5;
    float wisps=texture2D(noiseMap,(uv*3.8+bank*2.+drift)/256.).r-.5;
    float h=height-4.8*bank.x-1.6*wisps;
    float channel=exp(-abs(h-6.-bank.y*8.)*.13);
    float grazing=1./(1.+abs(dir.y)*5.5);
    float low=exp(-max(0.,h)*.069);
    float fog=(.47*low+channel*(.28+.35*bank.x+.16*wisps))*grazing;
    float scatter=(.00126+.00082*glint)*exp(-height*.0105);
    float vapor=valleyCloud(p-dir*min(12.,dist*.20),drift*1.8)
               +valleyCloud(p-dir*min(37.,dist*.41),drift*1.8);
    float depth=dist*scatter*(.33+.76*grazing)+fog*smoothstep(14.,220.,dist)
               +vapor*.55*smoothstep(26.,155.,dist)*(.42+.58*grazing);
    vec3 tint=mix(vec3(.235,.34,.435),airLight(dusk),.43+.54*glint);
    tint+=vec3(.14,.075,.036)*channel*glint;
    tint+=vec3(.22,.18,.16)*min(1.,vapor)*(.68+.32*glint);
    return vec4(tint,1.-exp(-depth));
  }
`;

// A shore distance field from the actual collision surface. Compute it once,
// with diagonal passes for the inlets, and let mipmapping filter distant surf.
function coastMap(samples){
  const d=new Float32Array(samples.length);
  for(let k=0;k<d.length;k++)d[k]=samples[k]>=sea?0:40;
  for(const s of [1,-1]){
    for(let j=1;j<depth;j++)for(let i=1;i<width;i++){
      const k=s>0?j*stride+i:d.length-1-(j*stride+i),q=k-s*stride;
      d[k]=min(d[k],d[k-s]+step,d[q]+step,min(d[q-1],d[q+1])+step*Math.SQRT2);
    }
  }
  const data=new Uint8Array(d.length*2);
  for(let k=0;k<d.length;k++){
    data[k*2]=255*sat((samples[k]-sea+4.5)/9);
    data[k*2+1]=255*d[k]/40;
  }
  const map=new THREE.DataTexture(data,stride,depth+1,THREE.RGFormat);
  map.magFilter=THREE.LinearFilter;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.generateMipmaps=map.needsUpdate=true;
  return map;
}

// The 432px mirror cannot resolve every distant hillside sample. Use a
// second index stream over the original vertices. Keep the full shoreline,
// steep folds and tile perimeter so neighbouring LODs join without cracks.
function mirrorTerrain(geo,bands,remap){
  const row=size+1,half=size/2,coarse=new Uint8Array(half*half);
  const pos=geo.attributes.position.array,ids=[];
  const h=i=>pos[3*(remap[i]-1)+1];
  const error=(i,d)=>abs(h(i)-.5*(h(i-d)+h(i+d)));
  for(let z=0;z<size;z+=2)for(let x=0;x<size;x+=2){
    const c=(z+1)*row+x+1;
    let dry=true;
    for(let j=-1;j<=1;j++)for(let i=-1;i<=1;i++){
      if(!(h(c+j*row+i)>sea+.5))dry=false;
    }
    if(dry&&error(c,row-1)<1.25&&error(c,row+1)<1.25)
      coarse[(z/2)*half+x/2]=1;
  }
  function tri(a,b,c){
    if(max(h(a),h(b),h(c))>sea)ids.push(remap[a]-1,remap[b]-1,remap[c]-1);
  }
  function side(a,b,keep,c){
    if(keep){tri(a,(a+b)/2,c);tri((a+b)/2,b,c)}
    else tri(a,b,c);
  }
  for(let z=0;z<size;z+=2){
    const band=bands[z>>3];
    if(z%8===0)band.mirrorStart=ids.length;
    for(let x=0;x<size;x+=2){
      const k=(z/2)*half+x/2,a=z*row+x,b=a+row*2,c=b+2,d=a+2,m=a+row+1;
      if(!coarse[k]){
        for(let j=0;j<2;j++)for(let i=0;i<2;i++){
          const v=a+j*row+i;
          tri(v,v+row,v+1);tri(v+1,v+row,v+row+1);
        }
        continue;
      }
      const left=x===0||!coarse[k-1],right=x===size-2||!coarse[k+1];
      const top=!coarse[k-half],bottom=!coarse[k+half];
      if(left||right||top||bottom){
        side(a,b,left,m);side(b,c,bottom,m);side(c,d,right,m);side(d,a,top,m);
      }else{tri(a,b,d);tri(d,b,c)}
    }
    band.mirrorEnd=ids.length;
  }
  const mirror=new THREE.BufferGeometry();
  for(const [name,attr] of Object.entries(geo.attributes))mirror.setAttribute(name,attr);
  mirror.boundingBox=geo.boundingBox;
  return mirror.setIndex(ids);
}

export function makeMountains(scene,u){
  const samples=relief(),meshes=[];
  if(u.coast)u.coast.value=coastMap(samples);
  // Interpolate the exact same triangles drawn below, including crags.
  function height(x,z,normal){
    const a=(x-x0)/step,b=(z-z0)/step,i=floor(a),j=floor(b);
    if(i<0||i>=width||j<0||j>=depth){
      if(normal)normal.set(0,1,0);
      return sea;
    }
    const s=a-i,t=b-j,k=j*stride+i;
    const p=samples[k],q=samples[k+1],r=samples[k+stride],v=samples[k+stride+1];
    const lower=s+t<1;
    const h=lower?p+(q-p)*s+(r-p)*t:v+(q-v)*(1-t)+(r-v)*(1-s);
    if(normal){
      if(h<=sea)normal.set(0,1,0);
      else if(lower)normal.set(p-q,step,p-r).normalize();
      else normal.set(r-v,step,q-v).normalize();
    }
    return max(sea,h);
  }
  // The center can be over water or well above a ravine while an arm
  // reaches the bank. Include the corners of every cell in reach.
  function nearSurface(x,y,z,r=2.45){
    const i0=max(0,floor((x-x0-r)/step)),i1=min(width,floor((x-x0+r)/step)+1);
    const j0=max(0,floor((z-z0-r)/step)),j1=min(depth,floor((z-z0+r)/step)+1);
    const bottom=max(sea,y-.55);
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      if(samples[j*stride+i]>bottom)return true;
    }
    return false;
  }
  // Visit the exact support triangles touched by the body and scarf.
  const a=new THREE.Vector3(),b=new THREE.Vector3(),c=new THREE.Vector3(),d=new THREE.Vector3();
  function nearby(x,z,r,visit){
    const i0=max(0,floor((x-x0-r)/step)),i1=min(width-1,floor((x-x0+r)/step));
    const j0=max(0,floor((z-z0-r)/step)),j1=min(depth-1,floor((z-z0+r)/step));
    for(let j=j0;j<=j1;j++)for(let i=i0;i<=i1;i++){
      const k=j*stride+i,X=x0+i*step,Z=z0+j*step;
      a.set(X,samples[k],Z);b.set(X,samples[k+stride],Z+step);
      c.set(X+step,samples[k+1],Z);d.set(X+step,samples[k+stride+1],Z+step);
      if(max(a.y,b.y,c.y)>sea)visit(a,b,c);
      if(max(c.y,b.y,d.y)>sea)visit(c,b,d);
    }
  }
  const mat=new THREE.ShaderMaterial({
    transparent:true,depthWrite:true,
    uniforms:{terrainMix:u.terrainMix,feet:u.feet,eyePosition:u.eyePosition,chapterGrade:u.chapterGrade,t:u.t,noiseMap:u.noiseMap,coast:u.coast},
    vertexShader:`
      attribute vec3 weather;
      varying vec3 p, n;
      varying vec3 light;
      void main(){
        p=position;n=normal;light=weather;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
      }`,
    fragmentShader:`
      varying vec3 p,n;
      varying vec3 light;
      uniform sampler2D noiseMap,coast;
      ${coastalAir}
      uniform float t;
      uniform vec3 eyePosition,feet;
      vec2 noise(vec2 uv){return texture2D(noiseMap,(uv+.5)/256.).rg-.5;}
      vec2 stone(vec3 q,vec3 w){
        return w.x*noise(q.zy)+w.y*noise(q.xz)+w.z*noise(q.xy);
      }
      void main(){
        float reveal=terrainMix;
        if(p.y < -6.5)discard;
        vec3 eye=cameraPosition-p;
        float dist=length(eye);
        vec3 V=eye/max(dist,.001);
        vec3 N=normalize(n);
        float distant=smoothstep(24.,188.,dist);
        vec3 face=normalize(cross(dFdx(p),dFdy(p)));
        N=normalize(mix(N,face,mix(.30,.075,distant)));
        // Three rock projections meet at the folds. Use the smooth normal
        // for the weights, so individual triangles don't change the pattern.
        vec3 weights=n*n;weights*=weights;
        weights/=max(.0001,weights.x+weights.y+weights.z);
        vec3 bed=vec3(p.x+p.y*.21,p.y+.19*p.x-.14*p.z,p.z-.16*p.y);
        vec2 mass=stone(bed*vec3(.124,.062,.124),weights);
        vec2 large=stone(bed*vec3(.42,.17,.42)+mass.x*2.5,weights);
        vec2 mid=stone(bed*vec3(1.45,.68,1.45)+vec3(large,large.y)*1.7,weights);
        vec2 flake=stone(bed*4.3+vec3(mid,mid.x),weights);
        vec2 fleck=stone(bed*20.3+flake.y,weights);
        float layer=bed.y+2.3*mass.x+.62*large.y+.17*mid.x;
        float seam=abs(fract(layer*.48+large.y*.32)-.5);
        float grain=.37*mass.y+.36*large.x+.32*mid.y+.25*flake.y+.23*fleck.x;
        float footprint=fwidth(layer);
        float crack=(1.-smoothstep(.012,.05+min(.10,footprint*.34),seam))
                   *smoothstep(-.32,.27,mid.x+.5*large.y)*(1.-smoothstep(.18,.94,footprint));
        vec3 relief=vec3(mid.x+flake.x,large.y+flake.y,mid.y+flake.x)+vec3(fleck, fleck.x)*.62;
        N=normalize(N+relief*.39);
        vec3 L=normalize(vec3(-p.x*.0026,.38,-1.));
        float sun=max(0.,dot(N,L))*light.x;
        float sky=.36+.64*max(0.,N.y);
        float ridge=light.z;
        float snow=smoothstep(.47,.79,N.y+.48*grain-.17*crack+.26*(ridge-.5))
                   *smoothstep(22.,60.,p.y+mass.x*19.+large.y*10.+mid.x*4.);
        float talus=smoothstep(.28,.86,N.y+grain*.53);
        vec3 rock=mix(vec3(.064,.081,.108),vec3(.133,.17,.201),talus);
        rock*=max(.16,1.+1.54*grain-.49*crack);
        rock=mix(rock,vec3(.52,.59,.65)*(.89+grain),snow);
        rock*=mix(.47,1.,smoothstep(-6.5,-4.7+mid.x,p.y));
        vec3 col=rock*sky*light.y*(.61+.69*ridge);
        col+=vec3(1.,.615,.338)*sun*max(.08,.38+grain*.55+.24*snow)*(.18+.82*light.y)*(.74+.26*ridge);
        col+=vec3(1.,.72,.47)*pow(max(dot(N,normalize(V+L)),0.),22.)*light.x*.13;
        // Light on exposed edges, with cooler occluded ravines underneath.
        float rim=pow(1.-clamp(dot(N,V),0.,1.),3.);
        col+=vec3(1.,.65,.38)*rim*ridge*ridge*light.x*(.09+.26*max(0.,V.z));
        float runup=p.y+6.5-.095*sin(t*1.7+p.x*.76+p.z)-mid.x*.31;
        float spread=.16+min(1.,fwidth(p.y))*.42;
        col+=vec3(.36,.43,.47)*exp(-abs(runup)/spread)*(.48+flake.x)*light.y*.16/spread;
        vec4 veil=coastalVeil(p,eyePosition,t);
        col=mix(col,veil.rgb,veil.a);
        #ifndef SOLID_RIDGE
        // Feather only the part of a steep outcrop between eye and cloak.
        // This makes a crossing legible even on an oblique downhill traverse.
        // Project the traveler's height onto the plane perpendicular to
        // the actual sightline. A top-down camera has almost no XZ baseline.
        vec3 center=feet+vec3(0.,.94,0.),axis=eyePosition-center;
        float axis2=max(.001,dot(axis,axis));
        float f=clamp(dot(p-center,axis)/axis2,0.,1.);
        vec3 rel=p-center-axis*f;
        vec3 vertical=vec3(0.,1.,0.)-axis*(axis.y/axis2);
        float halfBody=.91*(1.-f);
        rel-=vertical*clamp(dot(rel,vertical)/max(.001,dot(vertical,vertical)),-halfBody,halfBody);
        float open=smoothstep(.31,.93,length(rel));
        // Only cut away foreground obstructions. Keep the wall behind
        // the traveler and the patch supporting the boots fully solid.
        float front=dot(p-center,axis)*inversesqrt(axis2);
        float occluder=smoothstep(.38,1.06,front)*smoothstep(.07,.34,p.y-feet.y);
        reveal*=mix(1.,open,occluder);
        if(reveal<.002)discard;
        #endif
        gl_FragColor=vec4(grade(col),reveal);
      }`
  });
  // Fully solid ridges can write depth before the costly ocean and sky
  // fragments. Preserve the original blended pass along the camera boom
  // and throughout the opening dissolve.
  const solid=new THREE.ShaderMaterial({
    defines:{SOLID_RIDGE:1},
    uniforms:mat.uniforms,vertexShader:mat.vertexShader,fragmentShader:mat.fragmentShader
  });
  const horizon=new Float32Array(samples.length);
  for(let k=0;k<samples.length;k++){
    const col=k%stride,dx=-(x0+col*step)*.0026;
    const a=k-stride,b=a+Math.sign(dx);
    const blocker=k<stride?samples[k]:horizon[a]+(horizon[b]-horizon[a])*abs(dx);
    horizon[k]=max(samples[k],blocker-.38*step);
  }
  // Reuse a scratch index grid, then pack only vertices referenced by
  // dry or intertidal triangles. Physics still uses the full height field.
  const row=size+1,indices=new Uint16Array(size*size*6);
  const remap=new Uint16Array(row*row),grid=new Uint16Array(row*row);
  let used=0,n=0;
  function vertex(a){
    if(remap[a]===0){grid[used]=a;remap[a]=++used}
    indices[n++]=remap[a]-1;
  }
  for(let rz=0;rz<depth;rz+=size)for(let rx=0;rx<width;rx+=size){
    remap.fill(0);used=n=0;
    const bands=[];
    for(let j=0;j<size;j++){
      if(j%8===0)bands.push({start:n,box:new THREE.Box3()});
      for(let i=0;i<size;i++){
        const k=(rz+j)*stride+rx+i,a=j*row+i;
        if(max(samples[k],samples[k+1],samples[k+stride])>sea){vertex(a);vertex(a+row);vertex(a+1)}
        if(max(samples[k+stride+1],samples[k+1],samples[k+stride])>sea){vertex(a+1);vertex(a+row);vertex(a+row+1)}
      }
    }
    if(!used)continue;
    const pos=new Float32Array(used*3),norm=new Float32Array(used*3),weather=new Float32Array(used*3);
    for(let v=0;v<used;v++){
      const i=grid[v]%row,j=floor(grid[v]/row),o=3*v;
      const k=(rz+j)*stride+rx+i,h=samples[k];
      const l=samples[k-1]??h,r=samples[k+1]??h,b=samples[k-stride]??h,f=samples[k+stride]??h;
      const dx=l-r,dz=b-f,len=1/sqrt(dx*dx+dz*dz+4*step*step);
      pos[o]=x0+(rx+i)*step;pos[o+1]=h;pos[o+2]=z0+(rz+j)*step;
      norm[o]=dx*len;norm[o+1]=2*step*len;norm[o+2]=dz*len;
      const near=4*h-l-r-b-f;
      const ring=4*h-(samples[k+6]??h)-(samples[k-6]??h)-(samples[k+6*stride]??h)-(samples[k-6*stride]??h);
      weather[o]=.035+.965*Math.exp(-.78*(horizon[k]-h));
      weather[o+1]=.38+.62*sat(.81+.11*near+.012*ring);
      weather[o+2]=sat(.46+.026*ring+.045*near);
    }
    const geo=new THREE.BufferGeometry();
    geo.setAttribute('position',new THREE.BufferAttribute(pos,3));
    geo.setAttribute('normal',new THREE.BufferAttribute(norm,3));
    geo.setAttribute('weather',new THREE.BufferAttribute(weather,3));
    geo.setIndex(new THREE.BufferAttribute(indices.slice(0,n),1));
    // Tiles are already in world space. Include a small margin for the
    // difference between the CPU frustum and the GPU's float projection.
    geo.computeBoundingBox();
    geo.boundingBox.expandByScalar(.01);
    const point=new THREE.Vector3();
    for(let i=0;i<bands.length;i++){
      const band=bands[i];
      band.end=bands[i+1]?.start??n;
      for(let j=band.start;j<band.end;j++){
        band.box.expandByPoint(point.fromArray(pos,indices[j]*3));
      }
      band.box.expandByScalar(.01);
    }
    const mesh=new THREE.Mesh(geo,mat);mesh.name='海蚀山脊';mesh.renderOrder=-10;
    mesh.userData.mirror=mirrorTerrain(geo,bands,remap);
    mesh.userData.bands=bands.filter(b=>b.end>b.start);
    mesh.frustumCulled=false; // The tighter box tests below handle both cameras.
    // Restore full picking geometry immediately after each view.
    mesh.onAfterRender=()=>{mesh.geometry=geo;geo.setDrawRange(0,Infinity)};
    mesh.matrixAutoUpdate=false;
    scene.add(mesh);meshes.push(mesh);
  }
  // The default sphere extends well past the short axis of a coastal strip.
  // Test the actual box separately for the mirror and main view. Keep the
  // full geometry in the raycaster and terrain queries.
  const view=new THREE.Frustum(),vp=new THREE.Matrix4(),before=scene.onBeforeRender;
  const boom=new THREE.Box3(),axis=new THREE.Vector3(),corner=new THREE.Vector3();
  scene.onBeforeRender=function(renderer,world,camera){
    before.apply(this,arguments);
    view.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    const opaque=mat.visible&&u.terrainMix.value===1;
    let horizonDepth=Infinity;
    if(opaque){
      // The shader projects a .91 m half-body and a .93 m feather
      // around the segment from the actual eye to the traveler's chest.
      boom.min.copy(u.feet.value);boom.min.y+=.94;
      boom.max.copy(boom.min);
      boom.expandByPoint(u.eyePosition.value).expandByScalar(1.86);
      // The depth-only eclipse is drawn after the sky. Leave any tile
      // potentially behind its near tangent plane in the original pass.
      if(camera.layers.isEnabled(0)){
        const a=u.altitude.value;
        axis.set(0,3.8+460*Math.sin(a),22-460*Math.cos(a)).sub(camera.position);
        horizonDepth=axis.length()-454*u.scale.value-.1;
        axis.normalize();
        horizonDepth+=axis.dot(camera.position);
      }
    }
    for(const mesh of meshes){
      const geo=mesh.geometry,box=geo.boundingBox;
      mesh.visible=mat.visible&&view.intersectsBox(box);
      if(!mesh.visible)continue;
      let early=opaque&&!boom.intersectsBox(box);
      if(early&&horizonDepth!==Infinity){
        const {min,max}=box;
        corner.set(axis.x<0?min.x:max.x,axis.y<0?min.y:max.y,axis.z<0?min.z:max.z);
        early=corner.dot(axis)<horizonDepth;
      }
      mesh.material=early?solid:mat;
      mesh.renderOrder=early?.25:-10;
      // Clip the ordered index stream without rebuilding or uploading
      // indices. The main camera and water reflection use separate ranges.
      const bands=mesh.userData.bands;
      let lo=0,hi=bands.length-1;
      while(lo<=hi&&!view.intersectsBox(bands[lo].box))lo++;
      if(lo>hi){mesh.visible=false;continue}
      while(hi>lo&&!view.intersectsBox(bands[hi].box))hi--;
      const data=mesh.userData;
      // Use the stitched index stream for distant terrain on the lite
      // path. Never simplify an occupied tile or change its collision mesh.
      const reflection=!camera.layers.isEnabled(0);
      if(reflection||u.lite.value){
        const key=reflection?'distant':'distantMain';
        const limit=reflection?(u.lite.value?70:125):210;
        data[key]=box.distanceToPoint(camera.position)>limit-(data[key]?20:0);
        if(data[key]){
          mesh.geometry=data.mirror;
          mesh.geometry.setDrawRange(bands[lo].mirrorStart,bands[hi].mirrorEnd-bands[lo].mirrorStart);
          continue;
        }
      }
      geo.setDrawRange(bands[lo].start,bands[hi].end-bands[lo].start);
    }
  };
  return {height,nearby,nearSurface,meshes,material:mat};
}
