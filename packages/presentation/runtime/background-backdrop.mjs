import {framedBackground,sceneBand} from '../../../packages/presentation/compositor/geometry.js';
import {SCENE_STANDARD} from '../../../packages/presentation/contracts/scene-standard.mjs';
// Bakgrundens djup (Jakob 11 Nov 2026, about Takvåningen: "förstora bilden mycket samtidigt som man blurrar bakgrunden",
// "vinkla upp bakgrunden så att varken taket eller ljusen syns", "en smart blur för att skapa djup"). The values are the
// scene standard's (scene-standard.mjs SCENE_STANDARD.backdrop). The enlargement is geometry (compositor/geometry.js
// backdropRect, through scene.backdrop); this file makes the picture: a copy of a still background, softened and darkened
// once per picture and then drawn like any other picture. Nothing is blurred per frame (no backdrop-filter, no filter
// in the draw loop), as with the console's glass (services/game/public/table-console-glass.mjs). The copy is no larger
// than its softness needs, so it takes less memory than the picture it stands in for. A film is never copied: a
// background film is drawn as before.
// A browser whose 2D context has no blur filter (Safari) gets the copy later: it is computed here on a much smaller copy,
// a few ms at a time between frames, and until it is ready the picture itself is drawn in its place (picture()).
export const BACKDROP=SCENE_STANDARD.backdrop;
/** scene.backdrop for the compositor's geometry: the standard's enlargement alone. */
export const backdropGeometry=(backdrop=BACKDROP)=>({zoom:backdrop.zoom,anchorX:backdrop.anchorX,anchorY:backdrop.anchorY,sweep:backdrop.sweep});
// The copy is scaled down until its blur is this many of its own px: the canvas filter's, and the much smaller one the
// fallback without it works on (a quarter of a 1920 px picture's side: a blur has no detail to lose, and the compositor
// enlarges the copy as it draws it).
const FILTER_SIGMA=3,FALLBACK_SIGMA=1.25;
/** The fallback's work at a time, in ms (one task between frames): a frame keeps most of its 16 ms for the film. */
export const FALLBACK_SLICE_MS=6;
// Lines of a box pass per step of the fallback (the clock is read between steps).
const FALLBACK_LINES=16;
// The near-black laid over the picture by the standard's dim.
const DIM_RGB=[6,8,12],DIM_TONE=DIM_RGB.join(',');

/** The backdrop's Gaussian sigma in the picture's own px: the standard's blur is in px of the enlarged picture as the
 * computer scene draws it (a 1920 × 1440 or 1920 × 1080 picture: blur / zoom; one twice as large: twice that). */
export function backdropSigma(asset,backdrop=BACKDROP) {
  if(!(asset?.width>0&&asset?.height>0)||!(backdrop?.blur>0))return 0;
  const [bw,bh]=sceneBand('desktop'),scale=framedBackground(asset)?bw/asset.width:Math.max(bw/asset.width,bh/asset.height);
  return backdrop.blur/(Math.max(1,backdrop.zoom)*scale);
}
/** Three box widths (odd px) whose repeated blur is a Gaussian of `sigma`. */
export function boxWidths(sigma) {
  const ideal=Math.sqrt(4*sigma*sigma+1);let low=Math.floor(ideal);if(low%2===0)low--;low=Math.max(1,low);
  const narrow=Math.max(0,Math.min(3,Math.round((12*sigma*sigma-3*low*low-12*low-9)/(-4*low-4))));
  return [0,1,2].map(index=>index<narrow?low:low+2);
}
/** The Gaussian the fallback computes on its small copy for a softness of `sigma` of the copy's px in the drawn picture:
 * the halving that makes the copy averages about one of its px (a variance of 1/12) and the compositor's bilinear
 * enlargement spreads each over one more (1/6), so a quarter comes off the variance. */
export const fallbackBlur=sigma=>Math.sqrt(Math.max(0,sigma*sigma-.25));
// One box pass over lines [first, end) of `length` px, `step` apart and `stride` between lines: from → to, every channel,
// the picture's edge held outwards.
function boxLines(from,to,radius,first,end,length,step,stride){
  const scale=1/(2*radius+1),last=length-1;
  for(let line=first;line<end;line++)for(let channel=0;channel<4;channel++){
    const start=line*stride+channel;let sum=0;
    for(let i=-radius;i<=radius;i++)sum+=from[start+(i<0?0:i>last?last:i)*step];
    for(let i=0;i<length;i++){
      to[start+i*step]=sum*scale;
      const add=i+radius+1,drop=i-radius;
      sum+=from[start+(add>last?last:add)*step]-from[start+(drop<0?0:drop)*step];
    }
  }
}
// The box passes of a Gaussian of `sigma` on RGBA `width` × `height`: each box across, then down.
function blurPasses(width,height,sigma){
  const passes=[];
  for(const box of boxWidths(sigma)){const radius=(box-1)/2;if(!radius)continue;
    passes.push({radius,lines:height,length:width,step:4,stride:4*width},{radius,lines:width,length:height,step:4*width,stride:4});}
  return passes;
}
/** Blurs RGBA bytes `width` × `height` in place by a Gaussian of `sigma` px (three box passes each way); the picture's
 * edge is held outwards, so its border stays whole. The fallback's blur, here at once (its copy does it in steps). */
export function blurPixels(data,width,height,sigma) {
  if(!(sigma>0)||!(width>0&&height>0))return data;
  let from=new Float32Array(data),to=new Float32Array(from.length);
  for(const pass of blurPasses(width,height,sigma)){boxLines(from,to,pass.radius,0,pass.lines,pass.length,pass.step,pass.stride);[from,to]=[to,from];}
  data.set(from);return data;
}
// Lays the standard's dim over RGBA values (0–255) in rows [first, end), as the filter path's fillRect does (source-over),
// but exactly: a canvas in memory rounds the dim's alpha to 26/255 and its blend down, a level darker in all.
function dimRows(data,width,first,end,dim){
  for(let i=4*width*first,stop=4*width*end;i<stop;i+=4){
    const alpha=data[i+3]/255,out=dim+alpha*(1-dim),own=alpha*(1-dim)/out;
    for(let k=0;k<3;k++)data[i+k]=DIM_RGB[k]*dim/out+data[i+k]*own;
    data[i+3]=out*255;
  }
}
// The fallback's copy in short steps: the picture halved until one more halving would be smaller than the copy (a
// halving averages 2 × 2 px, so no detail aliases), drawn at the copy's size, read, blurred FALLBACK_LINES lines at a
// time, darkened and written back. step() does one: 'done' when `canvas` holds the copy, 'pause' when the slice should end
// there. Its canvases are kept in memory (willReadFrequently), so a draw and the read never wait on the GPU (Chrome: under
// 1 ms each, against 3–8 ms for the read of a GPU canvas and 20–40 ms when GPU draws follow each other in one task); a
// browser that keeps them on the GPU anyway gets each draw in a task of its own. Their draws are smoothed 'medium', which
// keeps the picture's light within half a level (the default loses up to one). cancel() gives back its canvases and buffers.
const MEMORY={willReadFrequently:true};
function fallbackSteps(document,el,canvas,context,width,height,sigma,dim){
  const steps=[],spare=[],draw=(paint,w,h)=>{paint.imageSmoothingQuality='medium';paint.drawImage(source,0,0,w,h);};
  let source=el,image=null,from=null,to=null;
  for(let w=el.naturalWidth,h=el.naturalHeight;Math.round(w/2)>=width&&Math.round(h/2)>=height;){
    w=Math.round(w/2);h=Math.round(h/2);const size=[w,h];
    steps.push(()=>{const half=document.createElement('canvas');half.width=size[0];half.height=size[1];spare.push(half);
      draw(half.getContext('2d',MEMORY),...size);source=half;return 'pause';});
  }
  steps.push(()=>{draw(context,width,height);source=null;return 'pause';});
  steps.push(()=>{image=context.getImageData(0,0,width,height);for(const half of spare)half.width=half.height=0;spare.length=0;
    from=new Float32Array(image.data);to=new Float32Array(from.length);});
  for(const pass of blurPasses(width,height,sigma))for(let line=0;line<pass.lines;line+=FALLBACK_LINES){
    const end=Math.min(pass.lines,line+FALLBACK_LINES),first=line;
    steps.push(()=>{boxLines(from,to,pass.radius,first,end,pass.length,pass.step,pass.stride);if(end===pass.lines)[from,to]=[to,from];});
  }
  if(dim>0)for(let row=0;row<height;row+=4*FALLBACK_LINES){const first=row,end=Math.min(height,row+4*FALLBACK_LINES);steps.push(()=>dimRows(from,width,first,end,dim));}
  steps.push(()=>{image.data.set(from);context.putImageData(image,0,0);image=from=to=null;});
  let next=0;
  return {
    step(){const state=steps[next++]();return next===steps.length?'done':state;},
    cancel(){next=steps.length;for(const half of spare)half.width=half.height=0;spare.length=0;source=image=from=to=null;},
  };
}

// A loaded picture's identity (its address and size); null for a film or a picture not loaded, or no longer.
const pictureKey=el=>el?.tagName==='IMG'&&el.complete!==false&&el.naturalWidth>0&&el.naturalHeight>0?`${el.currentSrc||el.src||''}|${el.naturalWidth}x${el.naturalHeight}`:null;

/** One softened, darkened copy of the shown background at a time. picture(asset) takes a loaded <img> asset
 * ({el, width, height}) and returns the copy as an asset of the same size (the scene's geometry reads the picture's own
 * size), made once per picture; null for a film, a picture that is not loaded yet or a copy that cannot be made.
 * Without the canvas filter the copy is made in steps (FALLBACK_SLICE_MS at a time, `schedule` between them) and the
 * scene never waits for it: until it is ready picture() returns the asset itself, so the picture is drawn enlarged
 * where its copy will stand, and onReady() says when the copy (or its failure) is there to be drawn.
 * onRelease(canvas): a copy that is replaced or closed, for the compositor's texture. */
export function createBackdropStill(document,{backdrop=BACKDROP,onRelease=()=>{},onReady=()=>{},schedule=task=>setTimeout(task,0),
  now=()=>globalThis.performance?.now?.()??Date.now(),sliceMs=FALLBACK_SLICE_MS}={}) {
  let held=null,failed=null,revision=0,closed=false,job=null;
  function drop(){if(!held)return;const {canvas}=held;held=null;onRelease(canvas);canvas.width=canvas.height=0;}
  function stop(){if(!job)return;const {steps,canvas}=job;job=null;steps.cancel();canvas.width=canvas.height=0;}
  // As the compositor reads a picture: its size, and an address that changes with its pixels (the texture's version).
  // dimmed: the fallback has laid the dim in already.
  function finish(canvas,context,width,height,dimmed=false){
    if(backdrop.dim>0&&!dimmed){context.fillStyle=`rgba(${DIM_TONE},${backdrop.dim})`;context.fillRect(0,0,width,height);}
    canvas.naturalWidth=width;canvas.naturalHeight=height;canvas.src=`background-backdrop-${++revision}`;
    return canvas;
  }
  function hold(key,canvas,asset){held={key,canvas,asset:{el:canvas,width:asset.width,height:asset.height}};return held.asset;}
  // The fallback's copy: one slice of steps per task until it is done; a newer picture or close() ends it.
  function start(key,el,canvas,context,asset,width,height,soft){
    const ticket=job={key,canvas,steps:fallbackSteps(document,el,canvas,context,width,height,fallbackBlur(soft),backdrop.dim)};
    const slice=()=>{
      if(job!==ticket)return;
      // A picture taken down meanwhile (another background chosen, its <img> released) ends the copy without a failure,
      // so the copy is made again if that background comes back.
      if(pictureKey(el)!==key){stop();return;}
      const started=now();
      try{
        for(let state=ticket.steps.step();state!=='done';state=ticket.steps.step())if(state==='pause'||now()-started>=sliceMs){schedule(slice);return;}
      }catch{stop();if(pictureKey(el)===key){failed=key;onReady();}return;}
      job=null;hold(key,finish(canvas,context,width,height,true),asset);onReady();
    };
    // Decoded off the main thread first, so the first halving does not decode it there.
    Promise.resolve().then(()=>el.decode?.()).catch(()=>{}).then(()=>{if(job===ticket)schedule(slice);});
  }
  // The copy of a new picture: at once with the canvas filter (a fraction of a ms), else started in steps (true).
  function make(key,el,asset){
    const canvas=document.createElement('canvas'),context=canvas.getContext?.('2d');if(!context)return null;
    const natural={width:el.naturalWidth,height:el.naturalHeight},sigma=backdropSigma(natural,backdrop),filtered='filter' in context,target=filtered?FILTER_SIGMA:FALLBACK_SIGMA;
    const k=sigma>target?target/sigma:1,width=Math.max(1,Math.round(natural.width*k)),height=Math.max(1,Math.round(natural.height*k)),soft=sigma*k;
    if(soft>.05&&!filtered){
      // The fallback's copy is a canvas in memory of its own (fallbackSteps); this one only asked for the filter.
      canvas.width=canvas.height=0;
      const copy=document.createElement('canvas'),paint=copy.getContext?.('2d',MEMORY);if(!paint)return null;
      copy.width=width;copy.height=height;start(key,el,copy,paint,asset,width,height,soft);return true;
    }
    canvas.width=width;canvas.height=height;
    if(soft>.05){
      // The picture once more under its own border, a little larger, so the blur meets no empty edge there.
      const pad=Math.ceil(soft*3),wide=document.createElement('canvas'),paint=wide.getContext('2d');
      wide.width=width+2*pad;wide.height=height+2*pad;
      paint.drawImage(el,0,0,wide.width,wide.height);paint.drawImage(el,pad,pad,width,height);
      context.filter=`blur(${soft.toFixed(2)}px)`;context.drawImage(wide,-pad,-pad);context.filter='none';
      wide.width=wide.height=0;
    }else context.drawImage(el,0,0,width,height);
    return finish(canvas,context,width,height);
  }
  return {
    picture(asset){
      const el=asset?.el,key=closed?null:pictureKey(el);if(!key)return null;
      if(held?.key===key)return held.asset;
      if(failed===key)return null;
      // The copy is on its way: the picture itself in its place, enlarged as the copy will be, so nothing moves when it comes.
      if(job?.key===key)return asset;
      stop();drop();
      let made=null;
      // A picture that cannot be drawn or read back (no 2D context, another origin) is left as it is, and not tried again.
      try{made=make(key,el,asset);}catch{stop();made=null;}
      if(!made){failed=key;return null;}
      return made===true?asset:hold(key,made,asset);
    },
    close(){if(closed)return;closed=true;stop();drop();},
  };
}
