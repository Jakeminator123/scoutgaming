// The lobby card's small picture: a ≈640 px WebP (quality 75) drawn by the engine's ffmpeg (ops/cloud/Dockerfile.game)
// from a published layer's verified bytes. Nothing is stored in Blob or the registry, so there is no derived object to
// reference, protect or delete: the drawing lives only in this bounded memory cache (keyed by the original's sha256)
// and in the browser, and the route serves it only after the same publication checks as the original.
import {spawn} from 'node:child_process';

export const CARD_IMAGE = Object.freeze({width:640,quality:75,maxSourceBytes:32*1024*1024,maxBytes:2*1024*1024,timeoutMs:20000,cacheEntries:64,concurrency:2});

/** Draw one picture with ffmpeg through pipes: no temporary files. Rejects on any failure; the caller serves the original. */
export function ffmpegCardImage({ffmpeg='ffmpeg',limits=CARD_IMAGE}={}) {
  return source=>new Promise((resolve,reject)=>{
    const child=spawn(ffmpeg,['-hide_banner','-loglevel','error','-i','pipe:0','-frames:v','1',
      '-vf',`scale=w='min(${limits.width},iw)':h=-2:flags=lanczos`,'-c:v','libwebp','-quality',String(limits.quality),
      '-f','webp','pipe:1'],{stdio:['pipe','pipe','ignore'],windowsHide:true});
    const chunks=[];let size=0,settled=false;
    const finish=(error,value)=>{if(settled)return;settled=true;clearTimeout(timer);if(error){child.kill('SIGKILL');reject(error);}else resolve(value);};
    const timer=setTimeout(()=>finish(Error('card_image_timeout')),limits.timeoutMs);
    child.once('error',error=>finish(error));
    child.stdout.on('data',chunk=>{size+=chunk.length;if(size>limits.maxBytes)finish(Error('card_image_too_large'));else chunks.push(chunk);});
    child.once('close',code=>{
      const bytes=Buffer.concat(chunks);
      // A plain RIFF/WEBP file, never an empty or foreign answer.
      if(code!==0||bytes.length<16||bytes.toString('latin1',0,4)!=='RIFF'||bytes.toString('latin1',8,12)!=='WEBP')finish(Error('card_image_failed'));
      else finish(null,bytes);
    });
    child.stdin.once('error',()=>{});
    child.stdin.end(source);
  });
}

/** One drawing per original (sha256) per process: concurrent requests share it, at most `concurrency` draw at once,
 * and the oldest drawing leaves when the cache is full. A failed drawing is forgotten so the next request tries again. */
export function createCardImageCache({draw=ffmpegCardImage(),limits=CARD_IMAGE}={}) {
  if(typeof draw!=='function')throw TypeError('Card image drawer required');
  const cache=new Map(),queue=[];let running=0;
  const slot=()=>running<limits.concurrency?(running++,Promise.resolve()):new Promise(resolve=>queue.push(resolve));
  const release=()=>{const next=queue.shift();if(next)next();else running--;};
  return function cardImage(sha256,readSource) {
    let drawing=cache.get(sha256);
    if(drawing){cache.delete(sha256);cache.set(sha256,drawing);return drawing;}
    drawing=slot().then(async()=>{try{return await draw(await readSource());}finally{release();}});
    cache.set(sha256,drawing);
    if(cache.size>limits.cacheEntries)cache.delete(cache.keys().next().value);
    drawing.catch(()=>{if(cache.get(sha256)===drawing)cache.delete(sha256);});
    return drawing;
  };
}
