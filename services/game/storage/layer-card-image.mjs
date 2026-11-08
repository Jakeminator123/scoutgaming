// The lobby card's small picture: a ≈640 px WebP (quality 75) drawn by the engine's ffmpeg (ops/cloud/Dockerfile.game)
// from a published layer's verified bytes. Nothing is stored in Blob or the registry, so there is no derived object to
// reference, protect or delete: the drawing lives only in this bounded memory cache (keyed by the original's sha256)
// and in the browser, and the route serves it only after the same publication checks as the original.
import {spawn as spawnProcess} from 'node:child_process';
import {CARD_IMAGE as CARD_IMAGE_DRAWING,CARD_IMAGE_SOURCES} from '../../../packages/presentation/contracts/room-environment.mjs';

// width, quality, maxSourceBytes and settingsVersion come from the contract, which the catalogue counts with too.
// cacheBytes and queueLength bound memory and waiting requests; a full queue answers card_image_busy (the route: 503
// with Retry-After, and the lobby card then shows the full original). threads keeps a drawing off the rounds' cores.
export const CARD_IMAGE = Object.freeze({...CARD_IMAGE_DRAWING,maxBytes:2*1024*1024,timeoutMs:20000,
  readTimeoutMs:20000,cacheEntries:64,cacheBytes:24*1024*1024,queueLength:16,concurrency:2,threads:1});

// The only inputs ffmpeg is given: one forced image demuxer per published type, and the bytes must carry that type's
// signature. Without -f ffmpeg probes the bytes itself, and a "picture" that is really an HLS playlist or a concat
// list would make it open file:// or http:// addresses from the engine.
const SOURCE_FORMATS = Object.freeze({
  'image/png':{format:'png_pipe',signature:bytes=>bytes.length>8&&bytes.readUInt32BE(0)===0x89504e47&&bytes.readUInt32BE(4)===0x0d0a1a0a},
  'image/jpeg':{format:'jpeg_pipe',signature:bytes=>bytes.length>3&&bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff},
  'image/webp':{format:'webp_pipe',signature:bytes=>bytes.length>12&&bytes.toString('latin1',0,4)==='RIFF'&&bytes.toString('latin1',8,12)==='WEBP'},
});
if(Object.keys(SOURCE_FORMATS).some(type=>!CARD_IMAGE_SOURCES.has(type))||CARD_IMAGE_SOURCES.size!==Object.keys(SOURCE_FORMATS).length)
  throw Error('Card image sources and formats disagree');

/** The demuxer for these bytes, or throws card_image_source_mismatch: a published type and a matching signature. */
export function cardImageSourceFormat(contentType,bytes) {
  const source=Object.hasOwn(SOURCE_FORMATS,contentType??'')?SOURCE_FORMATS[contentType]:null;
  if(!source||!Buffer.isBuffer(bytes)||!source.signature(bytes))throw Error('card_image_source_mismatch');
  return source.format;
}

/** ffmpeg's arguments: the forced demuxer, only the pipe protocol, and a thread limit like the sibling calls. */
export function cardImageArgs(format,limits=CARD_IMAGE) {
  return ['-hide_banner','-loglevel','error','-protocol_whitelist','pipe','-format_whitelist',format,'-f',format,
    '-threads',String(limits.threads),'-i','pipe:0','-frames:v','1',
    '-vf',`scale=w='min(${limits.width},iw)':h=-2:flags=lanczos`,'-c:v','libwebp','-quality',String(limits.quality),
    '-threads',String(limits.threads),'-f','webp','pipe:1'];
}

/** Read a private reader's 200 answer to bytes, stopping (and cancelling the body) past maxBytes. */
export async function readCardImageSource(response,maxBytes=CARD_IMAGE.maxSourceBytes) {
  const reader=response.body?.getReader();
  if(!reader)return Buffer.alloc(0);
  const chunks=[];let total=0;
  try {
    for(;;){
      const {done,value}=await reader.read();
      if(done)break;
      total+=value.length;
      if(total>maxBytes)throw Error('card_image_source_too_large');
      chunks.push(value);
    }
  }catch(error){try{await reader.cancel();}catch{}throw error;}
  return Buffer.concat(chunks);
}

/** Draw one picture with ffmpeg through pipes: no temporary files. Rejects on any failure; the caller serves the original. */
export function ffmpegCardImage({ffmpeg='ffmpeg',limits=CARD_IMAGE,spawn=spawnProcess}={}) {
  return (source,{contentType}={})=>new Promise((resolve,reject)=>{
    let format;
    try{
      if(!Buffer.isBuffer(source)||source.length>limits.maxSourceBytes)throw Error('card_image_source_too_large');
      format=cardImageSourceFormat(contentType,source);
    }catch(error){reject(error);return;}
    const child=spawn(ffmpeg,cardImageArgs(format,limits),{stdio:['pipe','pipe','ignore'],windowsHide:true});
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

/** One drawing per original (sha256) per process: concurrent requests share it, at most `concurrency` read and draw
 * at once, at most `queueLength` wait (more reject with card_image_busy), and the least recently used finished drawings
 * leave when more than `cacheEntries` or `cacheBytes` are finished. A drawing still running is never evicted (that
 * would start a second ffmpeg for the same original and fill the queue); concurrency and queueLength bound those. Reading the original has its own deadline, so a hanging read always
 * gives its place back. A failed drawing is forgotten so the next request tries again. `peek(sha256)` answers a
 * finished drawing without starting one (HEAD). */
export function createCardImageCache({draw=ffmpegCardImage(),limits=CARD_IMAGE}={}) {
  if(typeof draw!=='function')throw TypeError('Card image drawer required');
  const settings={...CARD_IMAGE,...limits};
  const cache=new Map(),queue=[];let running=0,bytes=0,finished=0;
  const busy=()=>Object.assign(Error('card_image_busy'),{code:'card_image_busy'});
  const slot=()=>{
    if(running<settings.concurrency){running++;return Promise.resolve();}
    if(queue.length>=settings.queueLength)return Promise.reject(busy());
    return new Promise(resolve=>queue.push(resolve));
  };
  const release=()=>{const next=queue.shift();if(next)next();else running--;};
  const remove=key=>{const entry=cache.get(key);if(!entry)return;cache.delete(key);if(entry.done){bytes-=entry.size;finished--;}};
  // Only finished drawings count and leave, the least recently used first.
  const trim=()=>{
    for(const [key,entry] of cache){
      if(finished<=settings.cacheEntries&&bytes<=settings.cacheBytes)break;
      if(entry.done)remove(key);
    }
  };
  // The read gets an AbortSignal and a deadline; past it the place is released even if the reader ignores the signal.
  async function read(readSource) {
    const controller=new AbortController();let timer;
    const deadline=new Promise((_,reject)=>{timer=setTimeout(()=>{controller.abort();reject(Error('card_image_read_timeout'));},settings.readTimeoutMs);});
    try{return await Promise.race([Promise.resolve().then(()=>readSource({signal:controller.signal})),deadline]);}
    finally{clearTimeout(timer);}
  }
  function cardImage(sha256,readSource,{contentType}={}) {
    const found=cache.get(sha256);
    if(found){cache.delete(sha256);cache.set(sha256,found);return found.drawing;}
    const entry={size:0,done:null};
    entry.drawing=slot().then(async()=>{try{return await draw(await read(readSource),{contentType});}finally{release();}});
    cache.set(sha256,entry);
    entry.drawing.then(value=>{
      if(cache.get(sha256)!==entry)return;
      if(!Buffer.isBuffer(value)){remove(sha256);return;}
      // The drawing just finished becomes the most recently used and is kept; one over cacheBytes is simply not kept.
      cache.delete(sha256);cache.set(sha256,entry);
      entry.done=value;entry.size=value.length;bytes+=entry.size;finished++;
      if(entry.size>settings.cacheBytes)remove(sha256);else trim();
    },()=>{if(cache.get(sha256)===entry)remove(sha256);});
    return entry.drawing;
  }
  cardImage.peek=sha256=>cache.get(sha256)?.done??undefined;
  return cardImage;
}
