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
export const BACKDROP=SCENE_STANDARD.backdrop;
/** scene.backdrop for the compositor's geometry: the standard's enlargement alone. */
export const backdropGeometry=(backdrop=BACKDROP)=>({zoom:backdrop.zoom,anchorX:backdrop.anchorX,anchorY:backdrop.anchorY,sweep:backdrop.sweep});
// The copy is scaled down until its blur is this many of its own px: the canvas filter's, and the smaller one the
// fallback without it works at (a browser whose 2D context has no filter, where the blur is computed here).
const FILTER_SIGMA=3,FALLBACK_SIGMA=2;
// The near-black laid over the picture by the standard's dim.
const DIM_TONE='6,8,12';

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
/** Blurs RGBA bytes `width` × `height` in place by a Gaussian of `sigma` px (three box passes each way); the picture's
 * edge is held outwards, so its border stays whole. The fallback for a 2D context without the blur filter. */
export function blurPixels(data,width,height,sigma) {
  if(!(sigma>0)||!(width>0&&height>0))return data;
  let from=Float32Array.from(data),to=new Float32Array(from.length);
  const pass=(radius,lines,length,step,stride)=>{
    const size=2*radius+1,last=length-1;
    for(let line=0;line<lines;line++)for(let channel=0;channel<4;channel++){
      const start=line*stride+channel;let sum=0;
      for(let i=-radius;i<=radius;i++)sum+=from[start+Math.max(0,Math.min(last,i))*step];
      for(let i=0;i<length;i++){to[start+i*step]=sum/size;sum+=from[start+Math.min(last,i+radius+1)*step]-from[start+Math.max(0,i-radius)*step];}
    }
    [from,to]=[to,from];
  };
  for(const box of boxWidths(sigma)){const radius=(box-1)/2;if(!radius)continue;pass(radius,height,width,4,4*width);pass(radius,width,height,4*width,4);}
  data.set(from);return data;
}

/** One softened, darkened copy of the shown background at a time. picture(asset) takes a loaded <img> asset
 * ({el, width, height}) and returns the copy as an asset of the same size (the scene's geometry reads the picture's own
 * size), made once per picture; null for a film, a picture that is not loaded yet or a copy that cannot be made.
 * onRelease(canvas): a copy that is replaced or closed, for the compositor's texture. */
export function createBackdropStill(document,{backdrop=BACKDROP,onRelease=()=>{}}={}) {
  let held=null,failed=null,revision=0,closed=false;
  function drop(){if(!held)return;const {canvas}=held;held=null;onRelease(canvas);canvas.width=canvas.height=0;}
  function make(el,natural){
    const canvas=document.createElement('canvas'),context=canvas.getContext?.('2d');if(!context)return null;
    const sigma=backdropSigma(natural,backdrop),filtered='filter' in context,target=filtered?FILTER_SIGMA:FALLBACK_SIGMA;
    const k=sigma>target?target/sigma:1,width=Math.max(1,Math.round(natural.width*k)),height=Math.max(1,Math.round(natural.height*k)),soft=sigma*k;
    canvas.width=width;canvas.height=height;
    if(soft>.05&&filtered){
      // The picture once more under its own border, a little larger, so the blur meets no empty edge there.
      const pad=Math.ceil(soft*3),wide=document.createElement('canvas'),paint=wide.getContext('2d');
      wide.width=width+2*pad;wide.height=height+2*pad;
      paint.drawImage(el,0,0,wide.width,wide.height);paint.drawImage(el,pad,pad,width,height);
      context.filter=`blur(${soft.toFixed(2)}px)`;context.drawImage(wide,-pad,-pad);context.filter='none';
      wide.width=wide.height=0;
    }else{
      context.drawImage(el,0,0,width,height);
      if(soft>.05){const image=context.getImageData(0,0,width,height);blurPixels(image.data,width,height,soft);context.putImageData(image,0,0);}
    }
    if(backdrop.dim>0){context.fillStyle=`rgba(${DIM_TONE},${backdrop.dim})`;context.fillRect(0,0,width,height);}
    // As the compositor reads a picture: its size, and an address that changes with its pixels (the texture's version).
    canvas.naturalWidth=width;canvas.naturalHeight=height;canvas.src=`background-backdrop-${++revision}`;
    return canvas;
  }
  return {
    picture(asset){
      const el=asset?.el;
      if(closed||!el||el.tagName!=='IMG'||el.complete===false||!(el.naturalWidth>0&&el.naturalHeight>0))return null;
      const key=`${el.currentSrc||el.src||''}|${el.naturalWidth}x${el.naturalHeight}`;
      if(held?.key===key)return held.asset;
      if(failed===key)return null;
      let canvas=null;
      // A picture that cannot be drawn or read back (no 2D context, another origin) is left as it is, and not tried again.
      try{canvas=make(el,{width:el.naturalWidth,height:el.naturalHeight});}catch{canvas=null;}
      if(!canvas){failed=key;return null;}
      drop();held={key,canvas,asset:{el:canvas,width:asset.width,height:asset.height}};
      return held.asset;
    },
    close(){if(closed)return;closed=true;drop();},
  };
}
