// Local, read-only preview. Only explicit study files are served, never the checkout or .env.
import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';
const root=fileURLToPath(new URL('.',import.meta.url));
const files=new Map([
  ['/', ['index.html','text/html; charset=utf-8']],
  ...['index.html','style.css','scene3d.mjs','furniture.mjs','atmosphere.mjs','README.md','material-sources.json'].map(file=>['/'+file,[file,file.endsWith('.mjs')?'text/javascript; charset=utf-8':file.endsWith('.css')?'text/css; charset=utf-8':file.endsWith('.html')?'text/html; charset=utf-8':'text/plain; charset=utf-8']]),
  ...['panorama-1024.avif','panorama-2048.avif','panorama-4096.avif','wood_table-diffuse.webp','wood_table-nor_gl.webp','wood_table-rough.webp','brown_leather-nor_gl.webp','brown_leather-rough.webp','denim_fabric-nor_gl.webp','denim_fabric-rough.webp'].map(file=>['/assets/'+file,['assets/'+file,file.endsWith('.avif')?'image/avif':'image/webp']]),
  ['/vendor/GroundedSkybox.js',['vendor/GroundedSkybox.js','text/javascript; charset=utf-8']],
  ...['diffuse','nor_gl','rough'].map(name=>['/assets/forest_floor-'+name+'.webp',['assets/forest_floor-'+name+'.webp','image/webp']]),
  ['/vendor/three.module.js',['../../services/game/public/vendor/three/three.module.js','text/javascript; charset=utf-8']],
  ['/vendor/three.core.min.js',['../../services/game/public/vendor/three/three.core.min.js','text/javascript; charset=utf-8']],
]);
const server=createServer(async(req,res)=>{
  if(req.headers.host!=='127.0.0.1:4317'&&req.headers.host!=='localhost:4317'){res.writeHead(403);res.end();return;}
  if(req.method!=='GET'&&req.method!=='HEAD'){res.writeHead(405,{'Allow':'GET, HEAD'});res.end();return;}
  const entry=files.get(new URL(req.url,'http://127.0.0.1:4317').pathname);
  if(!entry){res.writeHead(404);res.end('Not found');return;}
  try{const body=await readFile(resolve(root,entry[0]));res.writeHead(200,{'Content-Type':entry[1],'Content-Length':body.length,'Cache-Control':'no-cache','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; img-src 'self' blob:; style-src 'self'; script-src 'self'; connect-src 'self'; object-src 'none'; frame-ancestors 'none'"});res.end(req.method==='HEAD'?undefined:body);}catch{res.writeHead(404);res.end('Not found');}
});
server.listen(4317,'127.0.0.1',()=>console.log(JSON.stringify({url:'http://127.0.0.1:4317',pid:process.pid,cwd:process.cwd(),root,node:process.version,started:new Date().toISOString()})));
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>server.close(()=>process.exit(0)));
