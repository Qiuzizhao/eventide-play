import * as THREE from './vendor/three.module.js';
import {updateNormals} from './costume.js';

const {sin,cos,hypot,exp}=Math;
const {clamp,lerp,smoothstep}=THREE.MathUtils;
const links=40, width=6, row=width+1, length=1.56;
const chain=()=>Array.from({length:links+1},()=>new THREE.Vector3());

export function makeScarf(group,material){
  const cloth=new THREE.BufferGeometry(),vertices=(links+1)*row;
  const pos=new THREE.BufferAttribute(new Float32Array(vertices*3),3);
  pos.setUsage(THREE.DynamicDrawUsage);
  const dye=new THREE.BufferAttribute(new Float32Array(vertices*3),3),index=[];
  for(let i=0;i<=links;i++)for(let j=0;j<=width;j++){
    const v=i*row+j;
    const shade=(j===width?1.1:j===0?.76:.98+.06*sin(j*1.6))*(1-.09*i/links);
    dye.setXYZ(v,.84*shade,.112*shade,.043*shade);
    if(i&&j)index.push(v-row-1,v-row,v-1,v-1,v-row,v);
  }
  cloth.setIndex(index);cloth.setAttribute('position',pos);cloth.setAttribute('dye',dye);
  cloth.setAttribute('normal',new THREE.BufferAttribute(new Float32Array(vertices*3),3).setUsage(THREE.DynamicDrawUsage));
  cloth.boundingSphere=new THREE.Sphere(new THREE.Vector3(0,1.36,0),2.38);
  const mesh=new THREE.Mesh(cloth,material);
  mesh.name='绛绡';group.add(mesh);

  // Integrate the direction of each inextensible link, then reconstruct
  // from the moving knot. Teleports and fast turns cannot stretch the silk.
  const dirs=chain(),vel=chain(),points=chain();
  const last=new THREE.Vector3(),previous=new THREE.Quaternion();
  const inverse=new THREE.Quaternion(),rotation=new THREE.Quaternion();
  const airflow=new THREE.Vector3(),goal=new THREE.Vector3();
  const tangent=new THREE.Vector3(),span=new THREE.Vector3(),normal=new THREE.Vector3();
  let warm=false;
  function reset(){warm=false}
  function update(t,dt,anchor,action={},energy=0,rock=null,wind){
    const {time:clock,weight,gust}=wind;
    const {vx=0,vy=0,vz=0,turn=0,landing=0}=action;
    if(dt>.2||last.distanceToSquared(group.position)>144)reset();
    if(warm&&dt<=0)return;
    inverse.copy(group.quaternion).invert();
    if(warm){
      rotation.multiplyQuaternions(inverse,previous);
      for(let i=1;i<=links;i++){
        dirs[i].applyQuaternion(rotation);
        vel[i].applyQuaternion(rotation);
      }
    }
    last.copy(group.position);previous.copy(group.quaternion);
    const speed=hypot(vx,vz),motion=1-exp(-speed*.135);
    const flow=smoothstep(speed,6,44),vertical=clamp(vy/16,-1,1);
    airflow.set(-vx,-vy,-vz).applyQuaternion(inverse).normalize();
    const sweep=clamp(turn*.09,-1,1);
    const steps=Math.max(1,Math.ceil(dt*120)),h=dt/steps;
    for(let step=0;step<steps;step++){
      const time=t-dt+h*(step+1);
      for(let i=1;i<=links;i++){
        const s=(i-.5)/links,free=smoothstep(s,0,.33);
        const wave=8.2*s-time*2.97;
        const flutter=sin(wave)+.42*sin(14.7*s-time*4.42+.7);
        // Crosswind remains visible from the chase camera. Lift clear of
        // the shoulder before responding to vertical velocity and gravity.
        const bend=.4*(1-free)+.13*sin(wave*.69);
        const lateral=-1+motion*(.38+.36*s)+.43*sweep*s+.14*flutter*s;
        const drop=-.33*cos(3.62*s)-.04+.25*flutter*(.15+s);
        const lift=lerp(-.53*vertical,1.34*airflow.y-.12,flow)+.29*landing;
        goal.set(lateral+.24*airflow.x*motion,
          lerp(.075,drop*(1-.44*motion)+lift+.13*energy,free),
          bend+motion*(.62+.38*s)+.16*airflow.z*motion+.085+.08*s*flutter).normalize();
        if(weight>.001){
          // A broad travelling crest, followed by a faster ripple at the cut end.
          const phase=7.8*s-4.65*(clock-dt+h*(step+1));
          const crest=sin(phase)+.41*s*sin(1.91*phase+.9);
          goal.x=lerp(goal.x,-.88+.16*s*sin(phase-.5)+.27*sweep*s,weight);
          goal.y=lerp(goal.y,.11+.17*gust-.26*vertical+(.22+.72*s)*crest-.41*s,weight);
          goal.z=lerp(goal.z,.47-.28*s+.25*sin(.82*phase+.83)*free,weight);
          goal.normalize();
        }
        const d=dirs[i],v=vel[i];
        if(!warm){d.copy(goal);v.set(0,0,0);continue}
        // The tip follows later than the knot. The upstream link also
        // resists sharp folds, with a small amount of elastic overshoot.
        const omega=lerp(36,10,s)+flow*5;
        if(i>1)goal.lerp(dirs[i-1],.33).normalize();
        v.addScaledVector(goal,h*omega*omega).addScaledVector(d,-h*omega*omega);
        v.multiplyScalar(exp(-1.39*omega*h));
        d.addScaledVector(v,h);
        d.z=Math.max(d.z,lerp(.31,-.18,free));
        if(s<.16)d.x=Math.min(d.x,-.16);
        d.normalize();
        v.addScaledVector(d,-v.dot(d));
      }
      warm=true;
    }
    points[0].copy(anchor);
    for(let i=1;i<=links;i++){
      if(rock)rock.slide(points[i-1],dirs[i],length/links);
      points[i].copy(points[i-1]).addScaledVector(dirs[i],length/links);
    }
    // Transport the width axis down the curve so the ribbon does not flip
    // as the tail points vertically during a leap or a diving turn.
    span.set(0,1,0);
    for(let i=0;i<=links;i++){
      const s=i/links,p=points[i];
      tangent.copy(dirs[Math.max(i,1)]).add(dirs[Math.min(i+1,links)]).normalize();
      span.addScaledVector(tangent,-span.dot(tangent)).normalize();
      normal.crossVectors(tangent,span);
      const roll=.21+s*(.38+1.02*sin(6.83*s-t*2.34)+.54*sweep)+.19*sin(5*s-t*1.8);
      const twist=lerp(roll,.17+(.24+1.05*s)*sin(8.6*s-4.32*clock+.7)+.42*s*sin(14*s-6.8*clock),weight);
      const c=cos(twist),sn=sin(twist),w=.118-.038*s+.009*sin(7.1*s-t);
      for(let j=0;j<=width;j++){
        const f=j/width-.5,bow=.012*cos(f*5.2)*(.45+.55*s)*smoothstep(s,0,.11);
        const edge=w*f*c-bow*sn,depth=w*f*sn+bow*c;
        const cut=smoothstep(s,.89,1)*(.075*f+.021*sin(7.6*f));
        pos.setXYZ(i*row+j,p.x+edge*span.x+depth*normal.x+cut*tangent.x,
          p.y+edge*span.y+depth*normal.y+cut*tangent.y,
          p.z+edge*span.z+depth*normal.z+cut*tangent.z);
      }
    }
    if(rock)rock.fit(pos);
    pos.needsUpdate=true;updateNormals(cloth);
  }
  return {update,reset};
}
