import {fittedDealerRect,sourceFitMatches} from './dealer-source-fit.mjs';
// One height-based source transform for both viewports. Mobile crops the
// horizontal centre of this wide plane; it never rescales the actor.
export const DEFAULT_DEALER_FRAMING = Object.freeze({scale:1,x:0,y:0});
export const DEFAULT_GREEN_SCREEN = Object.freeze({mode:'green-screen',threshold:.23,softness:.15,despill:.5});
export function validateDealerFraming(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
    || Object.keys(value).sort().join(',') !== 'scale,x,y'
    || !Number.isFinite(value.scale) || value.scale < .25 || value.scale > 6
    || ['x','y'].some(key => !Number.isFinite(value[key]) || Math.abs(value[key]) > 2)) throw Error('Ogiltig dealerinramning.');
  return {...value};
}
export function dealerFrameRect(sourceWidth,sourceHeight,width,height,framing=DEFAULT_DEALER_FRAMING) {
  const {scale,x,y}=validateDealerFraming(framing);
  if (![sourceWidth,sourceHeight,width,height].every(value=>Number.isFinite(value)&&value>0)) throw Error('Videon saknar bildmått.');
  const h=height*scale,w=h*sourceWidth/sourceHeight;
  return [(width-w)/2+x*height,(height-h)/2+y*height,w,h];
}
// The dealer's own 9:16 plane on a 16:9 frame of width × height drawn with this framing, as [u0, u1] of the frame's width:
// where a 9:16 clip lands, and the middle of a 16:9 Dealer kommer in / går ut clip (its plane is 608 of 1920 columns at
// x 656). Her hands on the rail lie inside it (compositor.js contourInSpan).
export function dealerPlaneSpan(width=1920,height=1080,framing=DEFAULT_DEALER_FRAMING){
  const [x,,w]=dealerFrameRect(9,16,width,height,framing);
  return [x/width,(x+w)/width];
}
// sourceFit (validated) places this clip's pixels on its reference plane for
// the given source frame. The framing rectangle, and so every card, is unchanged.
// A rendition with another aspect is drawn unfitted rather than failing the clip.
// Publication never blocks on a fit; the player drops one off the clip's frame grid
// (usableSourceFit). The server measurement has no picture size, so this draw is
// the only aspect check.
export function drawDealerFrame(context,video,width,height,framing,green=false,sourceFit=null,frame=0) {
  context.clearRect(0,0,width,height);
  if(green){context.fillStyle='#00ff00';context.fillRect(0,0,width,height);}
  const sourceWidth=video.videoWidth??video.naturalWidth??video.width,sourceHeight=video.videoHeight??video.naturalHeight??video.height;
  const rect=dealerFrameRect(sourceWidth,sourceHeight,width,height,framing);
  context.drawImage(video,...(sourceFitMatches(sourceFit,sourceWidth,sourceHeight)?fittedDealerRect(rect,sourceFit,frame,sourceWidth,sourceHeight):rect));
}
// A rectangle in the film's own plane as drawDealerFrame lands it on the frame: the same framing and klippassning.
// value.quad (optional, four [x, y] corners in the same plane) lands point by point; a value with only a quad has no rect.
export function filmRectOnFrame(value,plane,sourceWidth,sourceHeight,width,height,framing,sourceFit=null,frame=0) {
  const rect=dealerFrameRect(sourceWidth,sourceHeight,width,height,framing);
  const [x,y,w,h]=sourceFitMatches(sourceFit,sourceWidth,sourceHeight)?fittedDealerRect(rect,sourceFit,frame,sourceWidth,sourceHeight):rect;
  const box=['x','y','width','height'].every(key=>Number.isFinite(value[key]))
    ?{x:x+value.x*w/plane.width,y:y+value.y*h/plane.height,width:value.width*w/plane.width,height:value.height*h/plane.height}:{};
  return Array.isArray(value.quad)?{...box,quad:value.quad.map(([px,py])=>[x+px*w/plane.width,y+py*h/plane.height])}:box;
}
// A whole-scene clip (Dealer kommer in / går ut) fills the actor frame edge to edge:
// cover-fit, centred, no framing, key, placement or hold. A 16:9 source fills it exactly.
export function drawFullSceneFrame(context,video,width,height) {
  context.clearRect(0,0,width,height);
  const sourceWidth=video.videoWidth??video.naturalWidth??video.width,sourceHeight=video.videoHeight??video.naturalHeight??video.height;
  if (![sourceWidth,sourceHeight,width,height].every(value=>Number.isFinite(value)&&value>0)) throw Error('Videon saknar bildmått.');
  const scale=Math.max(width/sourceWidth,height/sourceHeight),w=sourceWidth*scale,h=sourceHeight*scale;
  context.drawImage(video,(width-w)/2,(height-h)/2,w,h);
}
const smooth=(a,b,x)=>{const t=Math.max(0,Math.min(1,(x-a)/(b-a)));return t*t*(3-2*t);};
// Matches the shared compositor's key. Soft alpha and spill correction preserve
// the source alpha and touch only keyed pixels, as in the reviewed Gronstripp method.
export function keyGreenPixels(data,key) {
  if(key.mode==='alpha')return data;
  for(let i=0;i<data.length;i+=4){
    const r=data[i]/255,g=data[i+1]/255,b=data[i+2]/255;
    const green=smooth(key.threshold,key.threshold+key.softness,(g-Math.max(r,b))/Math.max(g,.001))*smooth(.18,.32,g);
    data[i+3]*=1-green;
    data[i+1]=255*(g+(Math.min(g,Math.max(r,b))-g)*key.despill*green);
  }
  return data;
}
