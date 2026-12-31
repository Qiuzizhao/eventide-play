import * as THREE from './vendor/three.module.js';

// Work in the same world-space triangles that support the movement anchor.
// Pushing along the face normal lets heels and loose cloth slide sideways
// along a cliff instead of lifting the character by several metres.
export function makeContact(group){
  const inverse=new THREE.Quaternion(),point=new THREE.Vector3(),normal=new THREE.Vector3();
  const downhill=new THREE.Vector3(),anchor=new THREE.Vector3(),test=new THREE.Vector3();
  const root=group.position;
  const tri=new THREE.Triangle(),face=new THREE.Vector3(),local=new THREE.Vector3();
  const planes=[],candidates=[];
  let count=0;
  // Each nearby solid triangle has a supporting plane separating it from
  // the feet. Their intersection is convex: even an edge between two free
  // vertices cannot cut through a narrow crest. Planes are in actor space.
  function support(a,b,c){
    if(Math.max(a.y,b.y,c.y)<root.y-.55)return;
    tri.set(a,b,c);
    tri.getNormal(face);
    tri.closestPointToPoint(anchor,test);
    normal.subVectors(anchor,test);
    if(normal.y<0){
      // The nearest point on a tall rock may be on its vertical side.
      tri.a.y=tri.b.y=tri.c.y=anchor.y;
      tri.closestPointToPoint(anchor,test);
      normal.subVectors(anchor,test);
    }
    const distance=normal.length();
    if(distance>2.45)return;
    if(distance<1e-7)normal.copy(face);
    else{
      const alignment=face.dot(point.subVectors(anchor,a))/distance;
      normal.multiplyScalar(1/distance).lerp(face,THREE.MathUtils.smoothstep(alignment,.69,.97)).normalize();
    }
    const offset=Math.max(normal.dot(a),normal.dot(b),normal.dot(c))-normal.dot(root);
    const margin=Math.min(.011,.45*(normal.y*.34-offset));
    normal.applyQuaternion(inverse);
    const plane=planes[count]??(planes[count]=new THREE.Vector4());
    plane.set(normal.x,normal.y,normal.z,offset+margin);
    count++;
  }
  let height;
  function begin(foot){
    height=foot.height;
    inverse.copy(group.quaternion).invert();
    downhill.set(-foot.gx,0,-foot.gz);
    const grade=downhill.length();
    downhill.multiplyScalar(.34/(1.45+grade)).applyQuaternion(inverse);
    anchor.copy(root);anchor.y+=.34;
    local.set(0,.34,0).applyQuaternion(inverse);
    count=0;
    foot.nearby(root.x,root.z,2.45,support);
  }
  function joint(v,radius,plant=0){
    point.copy(v).applyQuaternion(group.quaternion).add(root);
    for(let i=0;i<3;i++){
      const h=height(point.x,point.z,normal);
      const depth=radius+(h-point.y)*normal.y;
      if(depth<=.0001){
        if(!i&&plant)point.addScaledVector(normal,Math.max(-.22,depth)*plant);
        break;
      }
      point.addScaledVector(normal,depth);
    }
    v.copy(point).sub(root).applyQuaternion(inverse);
  }
  // Redirect a silk link tangent to the rock before fitting its width.
  // The downstream links then follow the wall instead of bunching up.
  function slide(start,dir,length){
    for(let i=0;i<count;i++){
      const p=planes[i],approach=dir.dot(p);
      if(approach>=0)continue;
      const gap=start.dot(p)-p.w-.055;
      if(gap+length*approach>=0)continue;
      const push=Math.min(-approach,(-gap/length-approach)*.88);
      dir.x+=p.x*push;dir.y+=p.y*push;dir.z+=p.z*push;
      if(dir.lengthSq()<.001)dir.set(0,1,0);
      dir.normalize();
    }
  }
  function fit(attr){
    if(!count)return;
    const data=attr.array;
    // Consecutive vertices belong to nearby rows of the same garment.
    // Reject planes that can't touch any point in a block, retaining
    // the original plane order and the full solver after displacement.
    const block=64*3;
    for(let k=0;k<data.length;k+=block){
      const end=Math.min(data.length,k+block);
      let x0=Infinity,y0=Infinity,z0=Infinity,x1=-Infinity,y1=-Infinity,z1=-Infinity;
      for(let j=k;j<end;j+=3){
        const x=data[j],y=data[j+1],z=data[j+2];
        x0=Math.min(x0,x);x1=Math.max(x1,x);
        y0=Math.min(y0,y);y1=Math.max(y1,y);
        z0=Math.min(z0,z);z1=Math.max(z1,z);
      }
      let n=0;
      for(let i=0;i<count;i++){
        const p=planes[i];
        const depth=p.w-p.x*(p.x<0?x1:x0)-p.y*(p.y<0?y1:y0)-p.z*(p.z<0?z1:z0);
        if(depth>.00001)candidates[n++]=p;
      }
      if(n)fitBlock(data,k,end,n);
    }
  }
  function fitBlock(data,start,end,n){
    for(let k=start;k<end;k+=3){
      let x=data[k],y=data[k+1],z=data[k+2];
      // Slide against the steepest contact first, then settle in creases.
      for(let pass=0;pass<3;pass++){
        let hit=null,depth=.00001;
        const list=pass?planes:candidates,size=pass?count:n;
        for(let i=0;i<size;i++){
          const p=list[i],d=p.w-p.x*x-p.y*y-p.z*z;
          if(d>depth){depth=d;hit=p}
        }
        if(!hit)break;
        x+=hit.x*depth;y+=hit.y*depth;z+=hit.z*depth;
        if(pass===2){
          // Opposing walls can trap a fold. Retract only the trapped
          // portion toward the safe point, without stretching it upwards.
          let f=0;
          for(let i=0;i<count;i++){
            const p=planes[i],d=p.w-p.x*x-p.y*y-p.z*z;
            if(d>.00001)f=Math.max(f,d/(d+local.dot(p)-p.w));
          }
          x+=(local.x-x)*f;y+=(local.y-y)*f;z+=(local.z-z)*f;
        }
      }
      data[k]=x;data[k+1]=y;data[k+2]=z;
    }
  }
  return {begin,downhill,joint,slide,fit};
}
