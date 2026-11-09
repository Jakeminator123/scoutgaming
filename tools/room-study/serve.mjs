// Local, read-only preview. Only explicit study files are served, never the checkout or .env.
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import {createReadStream} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
const root=fileURLToPath(new URL('.',import.meta.url));
const files=new Map([
  ['/', ['index.html','text/html; charset=utf-8']],
  ...['index.html','style.css','scene3d.mjs','furniture.mjs','atmosphere.mjs','photo-layers.mjs','dealer-player.mjs','dealer-surface.mjs','README.md','material-sources.json'].map(file=>['/'+file,[file,file.endsWith('.mjs')?'text/javascript; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':file.endsWith('.html')?'text/html; charset=utf-8':'text/plain; charset=utf-8']]),
  ...['table-photo.png'].map(file=>['/assets/'+file,['assets/'+file,'image/png']]),
  ...['la-panorama.jpg','la-panorama-1k.jpg','vegas-panorama.jpg','vegas-panorama-1k.jpg'].map(file=>['/assets/'+file,['assets/'+file,'image/jpeg']]),
  ...['los-angeles.mjs','las-vegas.mjs'].map(file=>['/environments/'+file,['environments/'+file,'text/javascript; charset=utf-8']]),
  ['/green-screen.mjs',['green-screen.mjs','text/javascript; charset=utf-8']],
  ['/panorama-room.mjs',['panorama-room.mjs','text/javascript; charset=utf-8']],
  ['/local-cards.mjs',['local-cards.mjs','text/javascript; charset=utf-8']],
  ['/dealer-dealing.mjs',['dealer-dealing.mjs','text/javascript; charset=utf-8']],
  ['/local-media/dealer-idle.mp4',['../../.cache/room-study/real-dealer/idle.mp4','video/mp4']],
  ['/local-media/relight-comparison.mp4',['../../.cache/room-study/relight-study/compare-original-left-preprocessed-right.mp4','video/mp4']],
  ...['panorama-1024.avif','panorama-2048.avif','panorama-4096.avif','wood_table-diffuse.webp','wood_table-nor_gl.webp','wood_table-rough.webp','brown_leather-nor_gl.webp','brown_leather-rough.webp','denim_fabric-nor_gl.webp','denim_fabric-rough.webp'].map(file=>['/assets/'+file,['assets/'+file,file.endsWith('.avif')?'image/avif':'image/webp']]),
  ['/vendor/GroundedSkybox.js',['vendor/GroundedSkybox.js','text/javascript; charset=utf-8']],
  ...['diffuse','nor_gl','rough'].map(name=>['/assets/forest_floor-'+name+'.webp',['assets/forest_floor-'+name+'.webp','image/webp']]),
  ['/vendor/three.module.js',['../../services/game/public/vendor/three/three.module.js','text/javascript; charset=utf-8']],
  ['/vendor/three.core.min.js',['../../services/game/public/vendor/three/three.core.min.js','text/javascript; charset=utf-8']],
]);
let catalog;
try{
  const local=JSON.parse(await readFile(resolve(root,'../../.cache/room-study/clip-library/manifest.json'),'utf8'));
  const clips=local.clips.filter(clip=>!/^pos[56]-/.test(clip.id)).map(clip=>{
    if(!/^[a-z0-9_-]+$/.test(clip.id)||clip.file!==clip.id+'.mp4')throw Error('Invalid local clip filename');
    const url='/local-media/clips/'+clip.file;files.set(url,['../../.cache/room-study/clip-library/'+clip.file,'video/mp4']);
    const {id,label,event,role,sha256,width,height,fps,durationSeconds,split}=clip;
    return {id,label,event,role,sha256,width,height,fps,durationSeconds,split,url};
  });
  const ids=new Set(clips.map(clip=>clip.id));
  const byId=new Map(local.clips.map(clip=>[clip.id,clip])),playlist=[];let pose='VILA';
  // Removing a bad action must not leave the old tour's pose bridges mismatched.
  for(const id of local.playlist.filter(id=>ids.has(id))){
    const clip=byId.get(id);
    if(clip.startPose!==pose){const bridge=local.clips.find(c=>ids.has(c.id)&&c.event==='transition.shoe'&&c.startPose===pose&&c.endPose===clip.startPose);if(!bridge)throw Error('Missing reviewed pose bridge');playlist.push(bridge.id);}
    playlist.push(id);pose=clip.endPose;
  }
  if(pose!=='VILA'){const bridge=local.clips.find(c=>ids.has(c.id)&&c.event==='transition.shoe'&&c.startPose===pose&&c.endPose==='VILA');if(!bridge)throw Error('Missing idle bridge');playlist.push(bridge.id);}
  catalog={clips,playlist};
}catch(error){
  if(error.code!=='ENOENT')throw error;
  catalog={clips:[{id:'idle',label:'Andningsvila',url:'/local-media/dealer-idle.mp4',sha256:'d767eea983f72686cc6465eea897ee5fa99f1123643097d7fd08ed218acbec6f',width:1080,height:1920,fps:24}],playlist:['idle']};
}
let paowCatalog=null;
try{
  const local=JSON.parse(await readFile(resolve(root,'../../.cache/room-study/paow-library/manifest.json'),'utf8'));
  const clips=local.clips.map(clip=>{
    if(!/^[a-z0-9_-]+$/.test(clip.id)||clip.file!==clip.id+'.mp4')throw Error('Invalid PAOW filename');
    const url='/local-media/paow/'+clip.file;files.set(url,['../../.cache/room-study/paow-library/'+clip.file,'video/mp4']);
    const {id,label,event,role,sha256,width,height,fps,durationSeconds,split}=clip;
    return {id,label,event,role,sha256,width,height,fps,durationSeconds,split,url};
  });
  const ids=new Set(clips.map(clip=>clip.id));if(local.playlist.some(id=>!ids.has(id)))throw Error('Invalid PAOW playlist');
  paowCatalog={clips,playlist:local.playlist};
}catch(error){if(error.code!=='ENOENT')throw error;}
const headers={'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; img-src 'self' blob:; media-src 'self' blob:; style-src 'self'; script-src 'self'; connect-src 'self' blob:; object-src 'none'; frame-ancestors 'none'"};
const server=createServer(async(req,res)=>{
  if(req.headers.host!=='127.0.0.1:4317'&&req.headers.host!=='localhost:4317'){res.writeHead(403);res.end();return;}
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405,{'Allow':'GET, HEAD'});res.end();return;}
  const pathname=new URL(req.url,'http://127.0.0.1:4317').pathname;
  if(pathname==='/local-media/clip-library.json'){const body=JSON.stringify(catalog);res.writeHead(200,{...headers,'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)});res.end(req.method==='HEAD'?undefined:body);return;}
  if(pathname==='/local-media/paow-library.json'&&paowCatalog){const body=JSON.stringify(paowCatalog);res.writeHead(200,{...headers,'Content-Type':'application/json','Content-Length':Buffer.byteLength(body)});res.end(req.method==='HEAD'?undefined:body);return;}
  const entry=files.get(pathname);
  if(!entry){res.writeHead(404);res.end('Not found');return;}
  try{
    const path=resolve(root,entry[0]);
    if(entry[1]==='video/mp4'){
      const {size}=await stat(path);let start=0,end=size-1,partial=false;
      if(req.headers.range){
        const match=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range);
        if(match&&(match[1]||match[2])){start=match[1]?Number(match[1]):Math.max(0,size-Number(match[2]));end=match[1]&&match[2]?Math.min(Number(match[2]),size-1):size-1;partial=true;}
        if(!partial||!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start>end||start>=size){res.writeHead(416,{'Content-Range':`bytes */${size}`});res.end();return;}
      }
      res.writeHead(partial?206:200,{...headers,'Content-Type':entry[1],'Content-Length':end-start+1,'Accept-Ranges':'bytes',...(partial?{'Content-Range':`bytes ${start}-${end}/${size}`}:{})});
      if(req.method==='HEAD')res.end();else{const stream=createReadStream(path,{start,end});stream.on('error',()=>res.destroy());res.on('close',()=>stream.destroy());stream.pipe(res);}return;
    }
    const body=await readFile(path);res.writeHead(200,{...headers,'Content-Type':entry[1],'Content-Length':body.length});res.end(req.method==='HEAD'?undefined:body);
  }catch{res.writeHead(404);res.end('Not found');}
});
server.listen(4317,'127.0.0.1',()=>console.log(JSON.stringify({url:'http://127.0.0.1:4317',pid:process.pid,cwd:process.cwd(),root,node:process.version,started:new Date().toISOString()})));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(()=>process.exit(0)));
