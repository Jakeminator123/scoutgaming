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
// A browser whose 2D context has no blur filter (Safari, every iPhone) gets no copy: the picture itself is drawn, enlarged
// on the same rect, sharp and not darkened (Jakob 11 Nov 2026: "Svaga telefoner kan få en vanlig bakgrund").
export const BACKDROP=SCENE_STANDARD.backdrop;
/** scene.backdrop for the compositor's geometry: the standard's enlargement alone. */
export const backdropGeometry=(backdrop=BACKDROP)=>({zoom:backdrop.zoom,anchorX:backdrop.anchorX,anchorY:backdrop.anchorY,sweep:backdrop.sweep});
// The copy is scaled down until its blur is this many of its own px.
const FILTER_SIGMA=3;
// The near-black laid over the picture by the standard's dim.
const DIM_TONE='6,8,12';

/** The backdrop's Gaussian sigma in the picture's own px: the standard's blur is in px of the enlarged picture as the
 * computer scene draws it (a 1920 × 1440 or 1920 × 1080 picture: blur / zoom; one twice as large: twice that). */
export function backdropSigma(asset,backdrop=BACKDROP) {
  if(!(asset?.width>0&&asset?.height>0)||!(backdrop?.blur>0))return 0;
  const [bw,bh]=sceneBand('desktop'),scale=framedBackground(asset)?bw/asset.width:Math.max(bw/asset.width,bh/asset.height);
  return backdrop.blur/(Math.max(1,backdrop.zoom)*scale);
}

// A loaded picture's identity (its address and size); null for a film or a picture not loaded, or no longer.
const pictureKey=el=>el?.tagName==='IMG'&&el.complete!==false&&el.naturalWidth>0&&el.naturalHeight>0?`${el.currentSrc||el.src||''}|${el.naturalWidth}x${el.naturalHeight}`:null;
// Whether the document's 2D context has the canvas filter (Safari's has none).
function canvasFilter(document){
  const probe=document.createElement('canvas'),context=probe.getContext?.('2d');probe.width=probe.height=0;
  return Boolean(context)&&'filter' in context;
}

/** One softened, darkened copy of the shown background at a time. picture(asset) takes a loaded <img> asset
 * ({el, width, height}) and returns what the backdrop draws: with the canvas filter the copy, as an asset of the same size
 * (the scene's geometry reads the picture's own size), made once per picture; without it the asset itself, which the
 * scene draws enlarged on the same rect, sharp and not darkened. null for a film, a picture that is not loaded yet or a
 * copy that cannot be made: the background is then drawn as before.
 * onRelease(canvas): a copy that is replaced or closed, for the compositor's texture. */
export function createBackdropStill(document,{backdrop=BACKDROP,onRelease=()=>{}}={}) {
  let held=null,failed=null,revision=0,closed=false,filter=null;
  function drop(){if(!held)return;const {canvas}=held;held=null;onRelease(canvas);canvas.width=canvas.height=0;}
  // The copy of a new picture, in one go (7–13 ms for the usual sizes: the canvas decodes the picture there and then).
  // As the compositor reads a picture: its size, and an address that changes with its pixels (the texture's version).
  function make(el){
    const canvas=document.createElement('canvas'),context=canvas.getContext?.('2d');if(!context)return null;
    const natural={width:el.naturalWidth,height:el.naturalHeight},sigma=backdropSigma(natural,backdrop);
    const k=sigma>FILTER_SIGMA?FILTER_SIGMA/sigma:1,width=Math.max(1,Math.round(natural.width*k)),height=Math.max(1,Math.round(natural.height*k)),soft=sigma*k;
    canvas.width=width;canvas.height=height;
    if(soft>.05){
      // The picture once more under its own border, a little larger, so the blur meets no empty edge there.
      const pad=Math.ceil(soft*3),wide=document.createElement('canvas'),paint=wide.getContext('2d');
      wide.width=width+2*pad;wide.height=height+2*pad;
      paint.drawImage(el,0,0,wide.width,wide.height);paint.drawImage(el,pad,pad,width,height);
      context.filter=`blur(${soft.toFixed(2)}px)`;context.drawImage(wide,-pad,-pad);context.filter='none';
      wide.width=wide.height=0;
    }else context.drawImage(el,0,0,width,height);
    if(backdrop.dim>0){context.fillStyle=`rgba(${DIM_TONE},${backdrop.dim})`;context.fillRect(0,0,width,height);}
    canvas.naturalWidth=width;canvas.naturalHeight=height;canvas.src=`background-backdrop-${++revision}`;
    return canvas;
  }
  return {
    picture(asset){
      const el=asset?.el,key=closed?null:pictureKey(el);if(!key)return null;
      filter??=canvasFilter(document);
      if(!filter)return asset;
      if(held?.key===key)return held.asset;
      if(failed===key)return null;
      drop();
      let made=null;
      // A copy that cannot be made (no 2D context for it, a picture that cannot be drawn) leaves the picture as it is, not
      // enlarged, and is not tried again.
      try{made=make(el);}catch{made=null;}
      if(!made){failed=key;return null;}
      held={key,canvas:made,asset:{el:made,width:asset.width,height:asset.height}};return held.asset;
    },
    close(){if(closed)return;closed=true;drop();},
  };
}
