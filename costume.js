import * as THREE from './vendor/three.module.js';

const {sin,cos,PI,max,min,abs,exp}=Math,TAU=PI*2;
const {lerp,clamp,smoothstep}=THREE.MathUtils;
const vec=()=>new THREE.Vector3();
const ink=[.027,.033,.045],wool=[.052,.061,.078],silk=[.07,.08,.103];
const red=[.82,.105,.038];

// Both cloth meshes have fixed, indexed Float32 layouts. Accumulate the
// same area-weighted face normals in triangle order, directly in the GPU
// upload buffers. This avoids the generic attribute conversions per face.
export function updateNormals(geo){
  const idx=geo.index.array,p=geo.attributes.position.array,n=geo.attributes.normal.array;
  n.fill(0);
  for(let i=0;i<idx.length;i+=3){
    const a=idx[i]*3,b=idx[i+1]*3,c=idx[i+2]*3;
    const x=p[c]-p[b],y=p[c+1]-p[b+1],z=p[c+2]-p[b+2];
    const u=p[a]-p[b],v=p[a+1]-p[b+1],w=p[a+2]-p[b+2];
    const nx=y*w-z*v,ny=z*u-x*w,nz=x*v-y*u;
    n[a]+=nx;n[a+1]+=ny;n[a+2]+=nz;
    n[b]+=nx;n[b+1]+=ny;n[b+2]+=nz;
    n[c]+=nx;n[c+1]+=ny;n[c+2]+=nz;
  }
  for(let i=0;i<n.length;i+=3){
    const x=n[i],y=n[i+1],z=n[i+2];
    const inv=1/(Math.sqrt(x*x+y*y+z*z)||1);
    n[i]=x*inv;n[i+1]=y*inv;n[i+2]=z*inv;
  }
  geo.attributes.normal.needsUpdate=true;
}

// One dynamic mesh for the tailored pieces. Bind shapes and topology are
// built once. The moving vertices share normals across each fabric fold.
export function makeCostume(group,material){
  const geo=new THREE.BufferGeometry(),index=[],dyes=[];
  let positions;
  function grid(rows,cols,tint,closed=true,shade=()=>1){
    const first=dyes.length/3;
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++){
      const f=shade(j,i);
      dyes.push(tint[0]*f,tint[1]*f,tint[2]*f);
      if(j&&(closed||i+1<cols)){
        const a=first+(j-1)*cols+i,b=i===cols-1?a-i:a+1;
        index.push(a,b,a+cols,b,b+cols,a+cols);
      }
    }
    return (j,i,p)=>positions.setXYZ(first+j*cols+i,p.x,p.y,p.z);
  }
  const pt=vec(),axis=vec(),right=vec(),back=vec(),center=vec(),aux=vec();
  const across=new THREE.Vector3(1,0,0);
  const basis=new THREE.Matrix4();
  function profile(rows,n,tint,form){
    const first=dyes.length,bind=new Float64Array(rows.length*n*3);
    grid(rows.length,n,tint,true,(j,i)=>{
      const [y,rx,rz,z=0,x=0]=rows[j],a=TAU*i/n;
      const p=vec().set(x+rx*sin(a),y,z+rz*cos(a));
      const shade=form?form(p,a,j):1;
      p.toArray(bind,3*(j*n+i));
      return shade;
    });
    return (origin,rotation)=>{
      // A rigid piece shares one rotation across all its rings.
      const m=basis.makeRotationFromQuaternion(rotation).elements,out=positions.array;
      for(let i=0,k=first;i<bind.length;i+=3,k+=3){
        const x=bind[i],y=bind[i+1],z=bind[i+2];
        out[k]=m[0]*x+m[4]*y+m[8]*z+origin.x;
        out[k+1]=m[1]*x+m[5]*y+m[9]*z+origin.y;
        out[k+2]=m[2]*x+m[6]*y+m[10]*z+origin.z;
      }
    };
  }

  const coat=profile([
    [-.161,.176,.12,.003],[-.105,.206,.145],[-.024,.195,.141],
    [.049,.167,.117],[.118,.151,.112],[.174,.161,.114],
    [.257,.181,.129],[.352,.213,.135,-.004],[.434,.231,.125],
    [.489,.192,.115],[.555,.101,.089],[.608,.084,.077]
  ],40,wool,(p,a,j)=>{
    const fold=sin(11*a+7*p.y)+.5*cos(7*a+p.y*3);
    p.z+=.007*fold*cos(a);p.x+=.006*fold*sin(a);
    return .89+.13*fold;
  });
  const sash=profile([
    [.041,.172,.128],[.05,.181,.132],[.063,.177,.129],[.083,.174,.124],
    [.103,.172,.126],[.119,.166,.123],[.135,.168,.124],[.14,.164,.123]
  ],40,ink,(p,a,j)=>{
    p.y+=.015*sin(a-.5)+.007*cos(3*a+j*.35);
    return j===1||j===6?3.15:j%2?1.35:.86;
  });

  const hood=profile([
    [-.045,.088,.086,.011],[.016,.115,.117,.009],[.077,.134,.15,.021],
    [.135,.132,.161,.009],[.204,.117,.151,-.005],[.263,.102,.133,-.018],
    [.305,.069,.099,-.019],[.324,.039,.056,-.014],[.331,.004,.005,-.013]
  ],40,wool,(p,a,j)=>{
    const front=smoothstep(-cos(a),.24,.82);
    const fold=(.006*sin(5*a+5*p.y)+.004*sin(9*a-2*p.y))*(1-j/9);
    p.z+=fold*cos(a)+max(0,1-j*.27)*.023*(1-front);
    p.x+=fold*sin(a);
    // A low brow and recessed, unlit opening keep the face in silhouette.
    if(j===4)p.z-=front*.013;
    if(j===2||j===3)p.z+=front*.017;
    p.y-=.036*front*front*(j===4?1:0);
    return (1+fold*16)*(1-.88*front*(j<4?1:0));
  });
  const collar=profile([
    [-.063,.129,.131],[-.043,.162,.149],[-.014,.166,.16,.008],
    [.002,.154,.151,.011],[.023,.165,.164,.008],[.041,.15,.153,.013],[.057,.132,.142,.014]
  ],40,red,(p,a,j)=>{
    p.y-=.021*sin(a+.28)+.009*sin(3*a+j*.47)+.024*max(0,-cos(a));
    return [.35,.51,.87,.42,1.04,.71,.43][j];
  });

  // Continuous tapered sweeps around a three-joint chain. A blended tangent
  // across each crease prevents gaps at the bent elbows and knees.
  function tube(rows,tint,n=14){
    const offset=dyes.length;
    grid(rows.length,n,tint,true,j=>rows[j][2]??1);
    const first=vec(),second=vec();
    const lateral=new Float64Array(rows.length*n),depth=new Float64Array(lateral.length);
    for(let j=0;j<rows.length;j++){
      const [s,r,,oval=1]=rows[j];
      for(let i=0;i<n;i++){
        const a=TAU*i/n,wrinkle=1+.042*cos(5*a+3*s);
        lateral[j*n+i]=sin(a)*r*wrinkle;
        depth[j*n+i]=cos(a)*r*oval*wrinkle;
      }
    }
    return (start,middle,end)=>{
      first.subVectors(middle,start).normalize();second.subVectors(end,middle).normalize();
      const out=positions.array;
      let k=offset,v=0;
      for(let j=0;j<rows.length;j++){
        const s=rows[j][0];
        if(s<=1)center.lerpVectors(start,middle,s);
        else center.lerpVectors(middle,end,s-1);
        axis.lerpVectors(first,second,smoothstep(s,.77,1.23)).normalize();
        back.crossVectors(axis,across).normalize();
        right.crossVectors(back,axis).normalize();
        for(let i=0;i<n;i++,v++){
          const x=lateral[v],z=depth[v];
          out[k++]=center.x+right.x*x+back.x*z;
          out[k++]=center.y+right.y*x+back.y*z;
          out[k++]=center.z+right.z*x+back.z*z;
        }
      }
    };
  }
  const bootRot=new THREE.Quaternion(),bootAngles=new THREE.Euler();
  const limbs=[-1,1].map(side=>{
    const leg=tube([[-.09,.072],[.09,.11],[.34,.104],[.67,.085],[.85,.08],[.96,.076],
      [1.06,.073],[1.13,.078],[1.17,.083,1.56],[1.22,.078],[1.45,.073],
      [1.68,.061],[1.78,.064,1.58],[1.83,.062],[1.94,.052],[2.07,.044]],ink);
    const boot=profile([
      [-.091,.054,.123,-.046],[-.078,.062,.142,-.054],[-.061,.065,.147,-.053],
      [-.023,.064,.124,-.033],[.018,.054,.072],[.077,.053,.061],[.111,.052,.065]
    ],16,ink,(p,a,j)=>{if(j<3)p.y+=.016*max(0,-cos(a))**5;return j===1?1.8:1});
    const sleeve=tube([[-.17,.038],[0,.097],[.24,.095],[.56,.086],[.78,.084],[.97,.087],
      [1.13,.093],[1.23,.089],[1.45,.084],[1.58,.079],[1.62,.081,1.67],[1.64,.057,.68],
      [1.72,.052,.81],[1.85,.048,.79],[1.93,.049,1.4],[2.04,.042,.63]],wool,18);
    const glove=tube([[0,.042],[.42,.045,.98,1.11],[.89,.041],[1.29,.038],[1.78,.031],[2,.012],[2.06,.002]],ink,12);
    const thumb=tube([[0,.021],[1,.019],[2,.009]],ink,8);
    const finger=vec(),root=vec(),joint=vec();
    return b=>{
      leg(b.hip,b.knee,b.ankle);
      bootRot.setFromEuler(bootAngles.set(b.tip,0,b.roll));
      boot(b.ankle,bootRot);
      sleeve(b.shoulder,b.elbow,b.wrist);
      finger.lerpVectors(b.wrist,b.palm,.52);finger.z-=.01;
      glove(b.wrist,finger,b.palm);
      root.lerpVectors(b.wrist,b.palm,.19);root.x-=side*.023;root.z-=.013;
      joint.copy(finger);joint.x-=side*.032;joint.z-=.018;
      aux.copy(joint);aux.y-=.032;aux.x+=side*.012;
      thumb(root,joint,aux);
    };
  });

  // The shoulder yoke opens over the upper arms and trails to a point at the back.
  const yoke=grid(10,56,silk,true,(j,i)=>j===0?1.55:.88+.16*cos(i*.89-j*.35));
  const yokeBind=new Float64Array(56*10*6);
  for(let i=0;i<56;i++){
    const a=TAU*i/56,sa=sin(a),ca=cos(a),rear=max(0,ca),wing=abs(sa)**4;
    const drop=.28+.14*rear*rear-.098*wing+.034*sin(3*a+.5)+.038*sa;
    for(let j=0;j<10;j++){
      const f=1-j/9,ridge=(.004+.016*f)*sin(9*a+.7*f);
      const k=(i*10+j)*6;
      yokeBind[k]=sa*(.102+.208*sin(f*1.58)+ridge);
      yokeBind[k+1]=.574-drop*f;
      yokeBind[k+2]=ca*(.092+.079*sin(f*1.62)+ridge);
      yokeBind[k+3]=f*f*rear;
      yokeBind[k+4]=f*f*rear+.25*wing*f*f;
      yokeBind[k+5]=wing*f;
    }
  }
  function mantle(t,p){
    const {time,weight,gust}=p.wind;
    for(let i=0;i<56;i++){
      const a=TAU*i/56,b=p.limbs[sin(a)<0?0:1];
      const lift=.039+.09*p.pressure+.018*sin(4*t+4*a);
      const ripple=weight*(.097+.086*gust+.044*sin(4*a-4.7*time)+.018*sin(8*a-7.1*time));
      aux.subVectors(b.elbow,b.shoulder);
      for(let j=0;j<10;j++){
        const k=(i*10+j)*6,wing=yokeBind[k+5];
        const billow=ripple*yokeBind[k+4];
        pt.set(yokeBind[k]-.52*billow,yokeBind[k+1]+.64*billow,yokeBind[k+2]+yokeBind[k+3]*lift+billow);
        pt.applyQuaternion(p.torso).add(p.pelvis);
        pt.x+=aux.x*wing*.47;
        pt.y+=(aux.y+.29)*wing*.47;
        pt.z+=aux.z*wing*.48;
        yoke(j,i,pt);
      }
    }
  }

  // Four separately cut gores. Each row follows the one above it against
  // gravity and drag. Angles, not vertex offsets, are integrated, so the
  // hanging length is conserved even during a dive or sudden stop.
  const rows=17;
  const cut=Array.from({length:rows},(_,j)=>{
    const u=j/(rows-1);
    return {u,free:u*u,spread:smoothstep(u,.12,.95),waist:1-smoothstep(u,0,.39),
      hip:.154+.047*smoothstep(u,.02,.25),depth:.113+.068*smoothstep(u,0,.3)+u*.024,
      influence:smoothstep(u,.075,.29),tension:lerp(40,13,u)};
  });
  // The four gores use the same time step and row stiffness. Only the
  // accumulated angles change between solver iterations within one frame.
  const pitchGoal=new Float64Array(rows),crossGoal=new Float64Array(rows),decay=new Float64Array(rows);
  function panel(side,rear){
    const cols=rear?22:16;
    const put=grid(rows,cols,rear?wool:ink,false,(j,i)=>{
      if(j===rows-1||i===0||i===cols-1)return rear?1.54:2;
      return (rear?.84:1.43)+.18*sin(i*1.22+.15*j);
    });
    const tilt=new Float32Array(rows),velocity=new Float32Array(rows);
    const drag=new Float32Array(rows),lateral=new Float32Array(rows);
    const down=new Float32Array(rows),trail=new Float32Array(rows),sway=new Float32Array(rows);
    function reset(){for(const a of [tilt,velocity,drag,lateral])a.fill(0)}
    function draw(t,dt,p,steps,h){
      const b=p.limbs[side<0?0:1];
      const wind=p.pressure,air=p.airborne;
      const {time,weight,gust}=p.wind;
      const phase=side*.69+(rear?0:1.42);
      const lift=clamp(-p.vy*.026,-.29,.38)*air;
      const stream=lerp(wind*(rear?1.035:.82),.39,p.dive)+lift+.21*p.rush;
      for(let j=1;j<rows;j++){
        const u=j/(rows-1),free=smoothstep(u,.055,.66);
        const wave=sin(6.7*u-4.4*t+side*1.1)+.38*sin(11*u-6*t+side);
        const lean=(rear?.117:.014)+stream*(.4+.94*u)+(.066+.138*wind)*wave;
        let pitch=clamp(lean,-.15,1.53)*free;
        let cross=free*(-.127*(1-.73*wind)+.12*p.step*p.move-.43*p.turn+.088*sin(5*u-2.7*t));
        if(weight>.001){
          // A heavier back panel catches the gust first. Keep the front
          // split falling over the thighs, with its free corners peeling away.
          const swell=sin(6.3*u-4.2*time+phase)+.32*sin(11*u-6.7*time+phase);
          const billow=rear?.24+.49*gust+u*(1.12+.51*swell)+lift:
            .04+.21*gust+u*(.34+.23*swell)+lift*.52;
          pitch=lerp(pitch,billow*smoothstep(u,.035,rear?.61:.78),weight);
          const sweep=(rear?-.51:-.16)+.18*side+(rear?1:.48)*(-.25*gust+.31*sin(5.6*u-3.43*time+phase));
          cross=lerp(cross,free*(sweep-.23*p.turn),weight);
        }
        pitchGoal[j]=pitch;
        crossGoal[j]=cross;
      }
      for(let k=0;k<steps;k++){
        for(let j=1;j<rows;j++){
          const target=lerp(pitchGoal[j],tilt[j-1],.24);
          const tension=cut[j].tension,damping=decay[j],cross=crossGoal[j];
          velocity[j]=(velocity[j]+(target-tilt[j])*tension*tension*h)*damping;
          tilt[j]+=velocity[j]*h;
          lateral[j]=(lateral[j]+(cross-drag[j])*tension*tension*h)*damping;
          drag[j]+=lateral[j]*h;
        }
      }
      for(let j=1;j<rows;j++){
        const span=cos(drag[j])/(rows-1);
        down[j]=down[j-1]+cos(tilt[j])*span;
        trail[j]=trail[j-1]+sin(tilt[j])*span;
        sway[j]=sway[j-1]+sin(drag[j])/(rows-1);
      }
      const flare=.14+.71*wind+.25*air+.18*weight;
      for(let i=0;i<cols;i++){
        const v=i/(cols-1);
        const length=rear?.844-.113*v+.048*cos(7*v+side):.654-.135*v+.025*sin(5*v);
        const fold=sin(3*t+side+4*v),flutter=sin(2.9*t+v*6),billow=sin(t*3.6+v*7+side);
        const curl=weight*sin(6.8*v-5.4*time+phase);
        for(let j=0;j<rows;j++){
          const row=cut[j],u=row.u,free=row.free;
          const opening=row.spread*flare;
          const a=side*(rear?lerp(-.127+.18*free,1.82-opening*.62,v):lerp(1.52-opening*.74,3.29-opening*1.28,v));
          const sa=sin(a),ca=cos(a);
          const flute=(.006+.014*u+.012*free*weight)*sin(a*10+u*1.48+free*(fold+.76*curl));
          const liftEdge=.023*free*sin(7*a-3.5*t)+.026*free*cos(4*a+2*t);
          const radius=row.hip+u*(.062+.062*wind)+flute;
          pt.set(sa*radius,.109-down[j]*length+liftEdge,
            ca*(row.depth+flute)+trail[j]*length);
          pt.x+=sway[j]*length+free*side*.031*flutter;
          pt.y+=free*(.09*p.landing+.041*curl);
          pt.z+=free*.044*billow;
          // Only the waistband inherits the torso twist. Open the front
          // over the lifted thigh and keep the back panel behind the calf.
          if(u<.39){
            aux.copy(pt).applyQuaternion(p.torso);
            pt.lerp(aux,row.waist);
          }
          pt.add(p.pelvis);
          const thigh=pt.y>=b.knee.y,lo=thigh?b.knee:b.ankle,hi=thigh?b.hip:b.knee;
          const f=clamp((pt.y-lo.y)/max(.04,hi.y-lo.y),0,1);
          const x=lerp(lo.x,hi.x,f),z=lerp(lo.z,hi.z,f);
          const d=abs(pt.x-x),clear=(thigh?.127:.107)*(1-smoothstep(d,.023,.133));
          const influence=row.influence;
          if(rear&&ca>-.04)pt.z+=influence*max(0,z+clear-pt.z)*smoothstep(clear,0,.067);
          if(!rear&&ca<0)pt.z-=influence*max(0,pt.z-z+clear)*smoothstep(clear,0,.067);
          if(!air)pt.y=max(.105,pt.y);
          put(j,i,pt);
        }
      }
    }
    return {draw,reset};
  }
  // The two ends of the woven waist sash are cut to different lengths.
  // Propagate the turn down the strip, then reconstruct at fixed arc length.
  function tie(side){
    const n=24,w=5,L=side<0?.924:.71;
    const put=grid(n+1,w,silk,false,(j,i)=>j===n-1?1.84:i===0||i===w-1?1.5:.73);
    const path=vec(),dir=vec(),span=vec();
    const bend=new Float32Array(n+1),sweep=new Float32Array(n+1);
    function draw(t,dt,p){
      const {time,weight,gust:strength}=p.wind;
      path.set(side*.13,.105,.087).applyQuaternion(p.torso).add(p.pelvis);
      for(let j=0;j<=n;j++){
        const u=j/n,k=1-exp(-dt*(21-11*u));
        const sail=lerp(.153+1.16*p.pressure,.58,p.dive);
        const gust=sin(u*7-t*4+side*2)*(.14+.24*p.pressure);
        const lift=clamp(sail+gust+clamp(-.028*p.vy,-.25,.44)+.3*p.landing,.03,1.8);
        const offset=side*(.26+.19*p.pressure+.12*sin(8*u-3.8*t))-.47*p.turn-.12;
        const wave=7.3*u-5.05*time+side*1.26;
        const sailUp=1.02+.34*strength+.51*u+(.33+.55*u)*sin(wave)+.22*u*sin(1.84*wave);
        const cross=-.81+side*.27+.36*sin(5.8*u-3.9*time+side)-.14*strength;
        bend[j]+=k*(lerp(lift,sailUp,weight)-bend[j]);
        sweep[j]+=k*(lerp(offset,cross,weight*smoothstep(u,0,side<0?.28:.51))-sweep[j]);
        const a=bend[j],b=sweep[j];
        dir.set(sin(b),-cos(b)*cos(a),cos(b)*sin(a));
        if(j)path.addScaledVector(dir,L/n);
        const twist=lerp(.72+.65*sin(u*6-t*3.2+side),1.13+.64*sin(wave-.87),weight);
        span.set(cos(b),sin(b)*cos(a),-sin(b)*sin(a)).applyAxisAngle(dir,twist);
        for(let i=0;i<w;i++){
          const f=i/(w-1)-.5;
          pt.copy(path).addScaledVector(span,f*(.064+.028*u));
          pt.addScaledVector(dir,.058*f*smoothstep(u,.84,1));
          if(p.airborne<.1)pt.y=max(.063,pt.y);
          put(j,i,pt);
        }
      }
    }
    return {draw,reset(){bend.fill(.22);sweep.fill(side*.25-.12)}};
  }
  const gores=[panel(-1,true),panel(1,true),panel(-1,false),panel(1,false),tie(-1),tie(1)];
  positions=new THREE.BufferAttribute(new Float32Array(dyes.length),3).setUsage(THREE.DynamicDrawUsage);
  geo.setAttribute('position',positions);
  geo.setAttribute('normal',new THREE.BufferAttribute(new Float32Array(dyes.length),3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('dye',new THREE.Float32BufferAttribute(dyes,3));
  geo.setIndex(index);
  geo.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,.85,0),2.45);
  const mesh=new THREE.Mesh(geo,material);mesh.name='玄衣行者';group.add(mesh);
  function update(t,dt,p,rock){
    coat(p.pelvis,p.torso);sash(p.pelvis,p.torso);
    hood(p.neck,p.head);collar(p.neck,p.torso);
    limbs[0](p.limbs[0]);limbs[1](p.limbs[1]);
    mantle(t,p);
    const steps=max(1,Math.ceil(dt*120)),h=dt/steps;
    for(let j=1;j<rows;j++)decay[j]=exp(-1.51*cut[j].tension*h);
    for(const gore of gores)gore.draw(t,dt,p,steps,h);
    if(rock)rock.fit(positions);
    positions.needsUpdate=true;
    updateNormals(geo);
  }
  return {update,reset(){for(const gore of gores)gore.reset()}};
}
