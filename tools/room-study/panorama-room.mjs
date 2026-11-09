import * as T from './vendor/three.module.js';

// An approximate empty room for an AI panorama: vertical walls, flat floor and
// ceiling. Unlike a skybox ground fold, this retains walls below the horizon.
// Dimensions are visual calibration, not recovered building geometry.
export function panoramaRoom(map,rotation=Math.PI/2){
  const geometry=new T.SphereGeometry(1,192,96);geometry.scale(1,1,-1);
  const points=geometry.attributes.position,height=4,radius=12,ceiling=10;
  for(let i=0;i<points.count;i++){
    const x=points.getX(i),y=points.getY(i),z=points.getZ(i);
    const wall=radius/Math.max(1e-8,Math.hypot(x,z));
    const horizontal=y<0?-height/y:y>0?(ceiling-height)/y:Infinity;
    const distance=Math.min(wall,horizontal);
    points.setXYZ(i,x*distance,height+y*distance,z*distance);
  }
  points.needsUpdate=true;geometry.computeBoundingSphere();
  const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial({map,depthWrite:false}));
  mesh.rotation.y=rotation;
  return mesh;
}
