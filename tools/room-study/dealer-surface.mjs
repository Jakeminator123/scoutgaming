import * as T from './vendor/three.module.js';

// A two-surface approximation, not recovered body depth. The reference camera
// sees original proportions; other seats expose the fold.
export function dealerSurface(aspect,png,fitted,split=.418){
  const scale=2.1,eye=new T.Vector3(0,1.48,2.98),baseZ=-.46;
  const normal=new T.Vector3(0,Math.sin(.28),Math.cos(.28)),tableCenter=new T.Vector3(0,.64,.14);
  const rear=tableCenter.clone().add(new T.Vector3(0,Math.cos(.28),-Math.sin(.28)).multiplyScalar((.5-.164)*1.575));
  const anchorY=png?eye.y+(rear.y-eye.y)*(baseZ-eye.z)/(rear.z-eye.z):.851;
  const origin=new T.Vector3(0,fitted?anchorY:((png?2.11:1.84)-split*scale),baseZ);
  const rows=[...new Set([0,split,...Array.from({length:49},(_,i)=>i/48)])].sort((a,b)=>a-b);
  const vertices=[],uv=[],indices=[],cols=8;
  for(const row of rows)for(let col=0;col<=cols;col++){
    const p=new T.Vector3((col/cols-.5)*scale*aspect,origin.y+(split-row)*scale,baseZ);
    if(fitted&&(png||row>split)){
      const ray=p.clone().sub(eye);
      const t=png?normal.dot(tableCenter.clone().sub(eye))/normal.dot(ray):(anchorY-eye.y)/ray.y;
      p.copy(eye).addScaledVector(ray,t);if(png)p.addScaledVector(normal,.004);
    }
    p.sub(origin);vertices.push(p.x,p.y,p.z);uv.push(col/cols,1-row);
  }
  for(let row=0;row<rows.length-1;row++)for(let col=0;col<cols;col++){
    const a=row*(cols+1)+col,b=a+1,c=a+cols+1,d=c+1;indices.push(a,c,b,b,c,d);
  }
  const geometry=new T.BufferGeometry();geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));geometry.setIndex(indices);geometry.computeVertexNormals();
  return {geometry,origin};
}
