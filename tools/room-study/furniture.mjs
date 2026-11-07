import * as T from './vendor/three.module.js';

// Dimensions in metres. Geometry supplies every view; no camera-facing table image.
function outline(scale=1){
  const s=new T.Shape();s.moveTo(-1.27*scale,-.48*scale);s.lineTo(1.27*scale,-.48*scale);
  s.bezierCurveTo(1.47*scale,-.48*scale,1.49*scale,-.24*scale,1.38*scale,.03*scale);
  s.bezierCurveTo(1.18*scale,.60*scale,.61*scale,.88*scale,0,.88*scale);
  s.bezierCurveTo(-.61*scale,.88*scale,-1.18*scale,.60*scale,-1.38*scale,.03*scale);
  s.bezierCurveTo(-1.49*scale,-.24*scale,-1.47*scale,-.48*scale,-1.27*scale,-.48*scale);
  return s;
}
function slab(shape,depth,bevel,material,y){
  const g=new T.ExtrudeGeometry(shape,{depth,bevelEnabled:bevel>0,bevelThickness:bevel,bevelSize:bevel,bevelSegments:5,steps:1,curveSegments:48});
  g.rotateX(Math.PI/2);const mesh=new T.Mesh(g,material);mesh.position.y=y;mesh.castShadow=true;mesh.receiveShadow=true;return mesh;
}
function bettingPrint(){
  const c=document.createElement('canvas');c.width=2048;c.height=1024;const ctx=c.getContext('2d');
  ctx.clearRect(0,0,c.width,c.height);ctx.fillStyle='rgba(215,207,165,.65)';ctx.textAlign='center';
  ctx.font='48px Georgia';ctx.fillText('BLACKJACK',1024,455);ctx.font='17px Arial';ctx.letterSpacing='4px';ctx.fillText('SCOUTGAMING',1024,495);
  ctx.strokeStyle='rgba(215,207,165,.5)';ctx.lineWidth=3;
  for(let i=0;i<7;i++){const a=(i-3)*.29;const x=1024+Math.sin(a)*780,y=540+Math.cos(a)*205;ctx.beginPath();ctx.ellipse(x,y,53,31,-a*.35,0,Math.PI*2);ctx.stroke();}
  const texture=new T.CanvasTexture(c);texture.colorSpace=T.SRGBColorSpace;return texture;
}
export async function createTable(loader,renderer){
  const group=new T.Group(),materials=[];
  async function tex(file,repeat,color=false){const map=await loader.loadAsync('./assets/'+file);map.wrapS=map.wrapT=T.RepeatWrapping;map.repeat.set(...repeat);map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());if(color)map.colorSpace=T.SRGBColorSpace;return map;}
  const [woodColor,woodNormal,woodRough,leatherNormal,leatherRough,feltNormal,feltRough]=await Promise.all([
    tex('wood_table-diffuse.webp',[1.4,1.4],true),tex('wood_table-nor_gl.webp',[1.4,1.4]),tex('wood_table-rough.webp',[1.4,1.4]),
    tex('brown_leather-nor_gl.webp',[7,7]),tex('brown_leather-rough.webp',[7,7]),tex('denim_fabric-nor_gl.webp',[12,12]),tex('denim_fabric-rough.webp',[12,12]),
  ]);
  const wood=new T.MeshStandardMaterial({color:0xd0b79b,map:woodColor,normalMap:woodNormal,normalScale:new T.Vector2(.28,.28),roughnessMap:woodRough,roughness:.78,metalness:0});
  const leather=new T.MeshStandardMaterial({color:0x69513c,normalMap:leatherNormal,normalScale:new T.Vector2(.22,.22),roughnessMap:leatherRough,roughness:.85});
  const felt=new T.MeshStandardMaterial({color:0x294b3a,normalMap:feltNormal,normalScale:new T.Vector2(.12,.12),roughnessMap:feltRough,roughness:1});
  const brass=new T.MeshStandardMaterial({color:0x9c8252,metalness:.75,roughness:.42});
  materials.push(wood,leather,felt,brass);
  group.add(slab(outline(1),.065,.018,wood,.79));
  // Leather rail is a real open ring, with felt inset below its rounded top.
  const ring=outline(1.012),hole=outline(.905);ring.holes.push(new T.Path(hole.getPoints(192)));
  group.add(slab(ring,.044,.021,leather,.824));
  group.add(slab(outline(.906),.014,.006,felt,.803));
  // Recessed curved timber apron, separated from the padded rail.
  const apron=outline(.94);apron.holes.push(new T.Path(outline(.89).getPoints(192)));
  group.add(slab(apron,.12,.009,wood,.728));
  for(const x of [-.85,.85]){
    const leg=new T.Mesh(new T.CylinderGeometry(.12,.17,.67,48),wood);leg.position.set(x,.375,.12);leg.scale.z=1.65;leg.castShadow=leg.receiveShadow=true;group.add(leg);
    const foot=new T.Mesh(new T.CylinderGeometry(.18,.20,.04,48),brass);foot.scale.z=1.45;foot.position.set(x,.02,.12);foot.castShadow=foot.receiveShadow=true;group.add(foot);
  }
  const brace=new T.Mesh(new T.BoxGeometry(1.75,.085,.11),wood);brace.position.set(0,.23,.12);brace.castShadow=brace.receiveShadow=true;group.add(brace);
  const decalMat=new T.MeshStandardMaterial({map:bettingPrint(),transparent:true,depthWrite:false,roughness:1,polygonOffset:true,polygonOffsetFactor:-2});
  const decal=new T.Mesh(new T.PlaneGeometry(2.52,1.26),decalMat);decal.rotation.x=-Math.PI/2;decal.position.set(0,.811,.18);decal.receiveShadow=true;group.add(decal);
  materials.push(decalMat);
  return {group,materials,setFinish(value){wood.color.set(value==='oak'?0xffefd5:0xd0b79b);felt.color.set(value==='oak'?0x77776b:0x294b3a);leather.color.set(value==='oak'?0x9f8c72:0x69513c);},setView(mode){
    group.traverse(obj=>{if(!obj.isMesh)return;obj.material.wireframe=mode==='wire';});
    wood.map=mode==='clay'?null:woodColor;wood.normalMap=mode==='clay'?null:woodNormal;leather.normalMap=mode==='clay'?null:leatherNormal;felt.normalMap=mode==='clay'?null:feltNormal;
    wood.roughnessMap=mode==='clay'?null:woodRough;leather.roughnessMap=mode==='clay'?null:leatherRough;felt.roughnessMap=mode==='clay'?null:feltRough;
    for(const m of materials)m.needsUpdate=true;
    decal.visible=mode!=='wire';
  }};
}

export async function createGround(loader,renderer){
  const maps=await Promise.all(['diffuse','nor_gl','rough'].map(async name=>{
    const map=await loader.loadAsync('./assets/forest_floor-'+name+'.webp');map.wrapS=map.wrapT=T.RepeatWrapping;map.repeat.set(5,5);map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());if(name==='diffuse')map.colorSpace=T.SRGBColorSpace;return map;
  }));
  const mask=document.createElement('canvas');mask.width=mask.height=256;const ctx=mask.getContext('2d'),gradient=ctx.createRadialGradient(128,128,65,128,128,125);gradient.addColorStop(0,'white');gradient.addColorStop(1,'black');ctx.fillStyle=gradient;ctx.fillRect(0,0,256,256);
  const material=new T.MeshStandardMaterial({map:maps[0],normalMap:maps[1],normalScale:new T.Vector2(.35,.35),roughnessMap:maps[2],roughness:1,color:0xc4c6a6,alphaMap:new T.CanvasTexture(mask),transparent:true,depthWrite:false});
  // This textured ground patch covers the photographed tripod/nadir seam.
  // The separate shadow catcher just above it receives the table's cast shadows.
  const ground=new T.Mesh(new T.PlaneGeometry(11,11),material);ground.rotation.x=-Math.PI/2;ground.position.y=.0005;ground.renderOrder=1;return ground;
}
