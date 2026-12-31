import * as THREE from './vendor/three.module.js';

// Cache the projected bounds of the actual upward-facing triangles, including
// the rotated slabs. The narrow phase uses the same vertices as the GPU.
function cliffHeight(geometry) {
  const sea=-6.5, count=96, half=count/2;
  const bins=new Array(count*count);
  const p=geometry.attributes.position.array, faces=geometry.index.array;
  const cell=v=>Math.floor(v*4+half);
  for(let k=0;k<faces.length;k+=3){
    const a=faces[k]*3,b=faces[k+1]*3,c=faces[k+2]*3;
    if(Math.max(p[a+1],p[b+1],p[c+1])<sea)continue;
    const x=p[a], z=p[a+2], bx=p[b], bz=p[b+2], cx=p[c], cz=p[c+2];
    if((bx-x)*(cz-z)-(cx-x)*(bz-z)>=-1e-10)continue;
    const x0=cell(Math.min(x,bx,cx)),x1=cell(Math.max(x,bx,cx));
    const z0=cell(Math.min(z,bz,cz)),z1=cell(Math.max(z,bz,cz));
    for(let j=z0;j<=z1;j++)for(let i=x0;i<=x1;i++){
      (bins[j*count+i]??=[]).push(k);
    }
  }
  return (x,z)=>{
    if(Math.abs(x)>=12||Math.abs(z)>=12)return sea;
    const bucket=bins[cell(x)+cell(z)*count];
    if(!bucket)return sea;
    let top=sea;
    for(const k of bucket){
      const a=faces[k]*3,b=faces[k+1]*3,c=faces[k+2]*3;
      const dx=x-p[a],dz=z-p[a+2];
      const bx=p[b]-p[a],bz=p[b+2]-p[a+2],cx=p[c]-p[a],cz=p[c+2]-p[a+2];
      const area=bx*cz-bz*cx;
      const u=(dx*cz-dz*cx)/area,v=(dz*bx-dx*bz)/area;
      if(u>=-1e-7&&v>=-1e-7&&u+v<=1.0000001){
        top=Math.max(top,(1-u-v)*p[a+1]+u*p[b+1]+v*p[c+1]);
      }
    }
    return top;
  };
}

// Fractured volcanic strata, in metres. All the talus shares a draw call
// with the bedrock. A local seed keeps the footing intact across reloads.
export function makeCliff() {
  const group = new THREE.Group();
  group.name = '断崖';
  let seed = 55771;
  const random = () => ((seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296);
  const { abs, floor, min, max, hypot, sin, cos, PI, imul } = Math;
  const smooth = THREE.MathUtils.smoothstep;
  function hash(x, z) {
    let n = imul(x, 19990303) ^ imul(z, 1576871);
    n = imul(n ^ n >>> 16, 0x45d9f3b);
    return ((n ^ n >>> 16) >>> 0) / 2147483648 - 1;
  }
  function noise(x, z) {
    const i = floor(x), j = floor(z);
    const u = smooth(x - i, 0, 1), v = smooth(z - j, 0, 1);
    return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v)
      + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
  }
  function surface(x, z) {
    const d = hypot(x, z);
    const u = x - z * .34, v = z + x * .34;
    const shelf = noise(u * .84, v * 1.25);
    const rib = noise(u * 2.4, v * 4.8);
    const r = hypot(x + .21 * z, (z + .24) * (z < 0 ? 1.37 : 1.04))
      + .44 * noise(x * .7, z * .45) + .44 * noise(x * .4 + 6, z * .37) + .15 * rib;
    const slope = max(r - .85, 0);
    const height = -.12 * slope - .091 * slope * slope - .085 * max(r - 2, 0);
    const joint = shelf + .3 * noise(u * 1.7, v * 2.3);
    const fracture = .19 * smooth(joint, -.1, .03) + .11 * smooth(joint, .26, .31)
      + .21 * shelf - .132 + .065 * rib + .041 * noise(u * 7, v * 9);
    return (height + fracture * min(1.55, .38 * d)) * smooth(d, .43, 1.05);
  }

  const positions = [], indices = [], rock = [];
  const nx = 172, nz = 128, step = .124, row = nx + 1;
  // Jitter a sampling grid to break up diagonal edges without flipping faces.
  for (let j = 0; j <= nz; ++j) {
    let highest = -Infinity;
    for (let i = 0; i <= nx; ++i) {
      const x = (i - nx / 2 + .6 * (random() - .5)) * step;
      const z = (j - nz / 2 + .6 * (random() - .5)) * step;
      const y = j === nz ? min(-6.55, surface(x,z)) : surface(x,z);
      const k = j * row + i;
      positions.push(x, y, z);
      // Horizon visibility in the direction of the backlight.
      const horizon = (j ? rock[(k - row) * 3 + 2] : -100) - .34 * step;
      highest = max(highest - .64 * step, y);
      rock.push(1 - .78 * smooth(horizon - y, .012, .29),
        1 - .46 * smooth(highest - y, 0, .36), max(horizon, y));
      if (i && j) {
        const a = k - row - 1;
        if (random() < .5) indices.push(a, k - 1, k, a, k, a + 1);
        else indices.push(a, k - 1, a + 1, a + 1, k - 1, k);
      }
    }
  }
  for (let i = 2; i < rock.length; i += 3) rock[i] = 0;

  // Angular slabs broken from a shared layer, then chips and scree. Bias
  // their tilt by the bedding plane; sink each lower half into the surface.
  const stones = [0, 1].map(detail => new THREE.IcosahedronGeometry(1, detail));
  const local = new THREE.Vector3(), euler = new THREE.Euler();
  const chips=new Set();
  function slab(x, z, radius, thickness, depth) {
    const start = positions.length / 3;
    const source = stones[+(radius > .27)].attributes.position;
    // Anchor even the smallest chip to an actual displaced bedrock vertex.
    const anchor = 3 * (Math.round(z / step + nz / 2) * row + Math.round(x / step + nx / 2));
    x = positions[anchor];
    z = positions[anchor + 2];
    const base = positions[anchor + 1] - thickness * .22;
    const tone = .64 + random() * .51, offset = random() * 59;
    euler.set(.43 * (random() - .35), .81 * (random() - .1), .47 * (random() - .5));
    const cut = a => Math.sign(a) * Math.pow(abs(a), .68);
    for (let i = 0; i < source.count; ++i) {
      local.fromBufferAttribute(source, i);
      const { x: u, y: v, z: w } = local;
      const scale = 1 + .22 * noise(u * 2 + offset + .4 * v, w * 2 + v);
      local.set(cut(u) + .19 * v, cut(v), cut(w) + .1 * u)
        .multiplyScalar(scale).multiply({ x: radius, y: thickness, z: depth }).applyEuler(euler);
      positions.push(x + local.x, base + local.y, z + local.z);
      rock.push(.21 + .79 * smooth(v, -.25, .64), tone * (.67 + .33 * v), 1);
      if(radius<.08)chips.add(start+i);
      indices.push(start + i);
    }
  }
  for (let i = 0; i < 1200; ++i) {
    const a = random() * 2 * PI;
    const s = i < 130 ? .23 + .61 * random() : .025 + .20 * random() ** 3;
    const r = .49 + s * 1.9 + random() * (i < 130 ? 4.2 : 3.8);
    const x = cos(a) * r * 1.2, z = sin(a) * r * .84 + .08;
    slab(x, z, s, s * (.24 + random() * .48), s * (.43 + random() * .69));
  }
  stones.forEach(g => g.dispose());
  for (let i = 0; i < positions.length; i += 3) {
    positions[i] *= 1 - .17 * smooth(positions[i + 1], -4, -1.1);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('rock', new THREE.Float32BufferAttribute(rock, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  // Calculate shoreline normals with the full neighbourhood first. The
  // shader and height lookup both reject faces wholly below low tide.
  const p=geometry.attributes.position.array;
  let dry=0;
  const gravel=[];
  for(let i=0;i<indices.length;i+=3){
    const a=indices[i],b=indices[i+1],c=indices[i+2];
    if(max(p[3*a+1],p[3*b+1],p[3*c+1])< -6.51)continue;
    if(chips.has(a)){gravel.push(a,b,c);continue}
    indices[dry++]=a;indices[dry++]=b;indices[dry++]=c;
  }
  indices.length=dry;
  for(const i of gravel)indices.push(i);
  geometry.setIndex(indices);
  group.userData.height=cliffHeight(geometry);

  const bytes = new Uint8Array(256 * 256);
  for (let i = 0; i < bytes.length; ++i) bytes[i] = random() * 256;
  const grain = new THREE.DataTexture(bytes, 256, 256, THREE.RedFormat);
  grain.wrapS = grain.wrapT = THREE.RepeatWrapping;
  grain.magFilter = THREE.LinearFilter;
  grain.minFilter = THREE.LinearMipmapLinearFilter;
  grain.generateMipmaps = grain.needsUpdate = true;
  const material = new THREE.ShaderMaterial({
    uniforms: { grain: { value: grain } },
    vertexShader: `
      attribute vec3 rock;
      varying vec3 p, n, visibility;
      void main() {
        p = position;
        n = normal;
        visibility = rock;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
      }`,
    fragmentShader: `
      uniform sampler2D grain;
      varying vec3 p, n, visibility;
      float grit(vec2 q) { return texture2D(grain, q / 256.).r - .5; }
      void main() {
        vec2 q = vec2(p.x - .31*p.z + .51*p.y, p.y*1.8 + p.z*.71 + .24*p.x);
        float layers = grit(q*4.3) + .46*grit(q*13.1) + .31*grit(q*27.);
        float tooth = grit(q*61.) + .68*grit(q*95. + p.xz*31.);
        float surface = layers + tooth * .26;
        vec3 dx = dFdx(p), dy = dFdy(p);
        vec3 face = normalize(cross(dx,dy));
        vec3 N = normalize(mix(n, face, .62 + .38*visibility.z));
        vec3 d = cross(dy,N) * dFdx(surface) + cross(N,dx) * dFdy(surface);
        N = normalize(N - d * (.012 / max(.000001, abs(dot(dx, cross(dy,N))))));
        vec3 L = normalize(vec3(-.08,.35,-1.));
        vec3 V = normalize(cameraPosition-p);
        float facing = max(0., dot(N,L));
        float top = smoothstep(.10,.95,N.y);
        float sky = (.38 + .62*top) * (.79 + .48*layers + .33*tooth);
        if (p.y < -6.5) discard;
        float lit = visibility.x * smoothstep(-3.1,-.02,p.y);
        float specular = pow(max(0.,dot(N,normalize(V+L))), 31.);
        vec3 c = vec3(.014,.021,.031) + vec3(.105,.138,.17) * sky;
        c += vec3(.72,.45,.24) * lit * (.49*pow(facing,1.55)
          + .64*specular * (.62 + tooth*.72));
        c *= visibility.y * (.46 + .54*smoothstep(-4.,0.,p.y));
        gl_FragColor = vec4(sRGBTransferEOTF(vec4(c,1.)).rgb, 1.);
        gl_FragColor = sRGBTransferOETF(gl_FragColor);
      }`
  });
  const mesh = new THREE.Mesh(geometry, material);
  // Keep the full surface for picking and physics. Only omit subpixel
  // scree when the whole shelf is distant, per camera.
  mesh.onBeforeRender=(renderer,scene,camera)=>{
    const height=renderer.getRenderTarget()?.height??renderer.domElement.height;
    const focal=.5*height*camera.projectionMatrix.elements[5];
    const far=camera.position.length()>10+.12*focal;
    geometry.setDrawRange(0,far?dry:Infinity);
  };
  mesh.onAfterRender=()=>geometry.setDrawRange(0,Infinity);
  mesh.name = '玄武岩';
  group.add(mesh);
  return group;
}
