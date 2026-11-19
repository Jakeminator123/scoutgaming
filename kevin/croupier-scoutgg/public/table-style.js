// Presentation only: never changes the shared table, bets, shoe or video sources.
import { t as txt } from './texter.js';
import {dealer} from './dealers.js';
export const TABLE_STYLES={prive:{name:'Privé',color:null,accent:'#dbc18a'},emerald:{name:'Emerald Club',color:'#125c43',accent:'#b7dec6'},midnight:{name:'Midnight',color:'#213e70',accent:'#b9cceb'},burgundy:{name:'Burgundy',color:'#70253c',accent:'#ecc5b2'}};
const stage=document.querySelector('#stage');
const button=document.createElement('button');button.type='button';button.className='table-style-open';button.textContent=txt('tableFelt');button.setAttribute('aria-haspopup','dialog');document.querySelector('.settings-popover').append(button);
const dialog=document.createElement('dialog');dialog.className='table-style-dialog';dialog.setAttribute('aria-labelledby','table-style-title');
// SV2-885: the texts come from texter.js (our own fixed strings, escaped: innerHTML takes no user input here)
const esc=s=>s.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;');
dialog.innerHTML=`<header><div><small>${esc(txt('yourTable'))}</small><h2 id="table-style-title">${esc(txt('tableFelt'))}</h2></div><button type="button" class="style-close" aria-label="${esc(txt('close'))}">×</button></header><div class="table-shape-options" role="group" aria-label="${esc(txt('tableShape'))}"><button type="button" data-shape="original">${esc(txt('shapeOriginal'))}</button><button type="button" data-shape="rounded">${esc(txt('shapeRounded'))}</button><button type="button" data-shape="extended">${esc(txt('shapeExtended'))}</button></div><div class="table-style-options"></div><label class="custom-felt">${esc(txt('customFelt'))}<input type="color" aria-label="${esc(txt('customFelt'))}" value="#125c43"></label><p class="style-status" role="status"></p><p class="style-note">${esc(txt('styleNote'))}</p>`;
// the felts' own names, Midnight and Burgundy in the page's language (Privé and Emerald Club are names)
const feltName=id=>id==='midnight'?txt('feltMidnight'):id==='burgundy'?txt('feltBurgundy'):TABLE_STYLES[id].name;
document.body.append(dialog);
const canvas=document.createElement('canvas');canvas.className='table-style-layer';canvas.setAttribute('aria-hidden','true');stage.insertBefore(canvas,document.querySelector('#tableBoxes'));
const gl=canvas.getContext('webgl',{alpha:true,antialias:false,depth:false,premultipliedAlpha:true,powerPreference:'low-power'});
// A Table Studio table (?table=<slug>) starts on the operator's felt; a player's own pick there is kept per table.
const tableSlug=/^[a-z0-9_-]{1,40}$/.test(new URLSearchParams(location.search).get('table')??'')?new URLSearchParams(location.search).get('table'):null;
const STORE=tableSlug?'astrid-table-style:'+tableSlug:'astrid-table-style';
let selected={preset:'prive',color:null,shape:'original'},roundedImagePromise,shapeRequest=0,roundedReady=false,program,texture,frame=0,lastSource,lastTime=-1,failed=false,frameVideo=null;
function shader(type,source){const s=gl.createShader(type);gl.shaderSource(s,source);gl.compileShader(s);if(!gl.getShaderParameter(s,gl.COMPILE_STATUS))throw Error(gl.getShaderInfoLog(s));return s;}
try{if(!gl)throw Error('WebGL unavailable');program=gl.createProgram();
 gl.attachShader(program,shader(gl.VERTEX_SHADER,'attribute vec2 p; varying vec2 uv; void main(){uv=vec2((p.x+1.)*.5,(1.-p.y)*.5);gl_Position=vec4(p,0.,1.);}'));
 gl.attachShader(program,shader(gl.FRAGMENT_SHADER,`precision mediump float;
 varying vec2 uv;uniform sampler2D source;uniform sampler2D roundedPlate;uniform float rounded;uniform float extended;uniform float coloured;uniform float still;uniform vec3 tint;
 // The Table Studio's felt (studio/index.html: a 'color' blend of the colour, then 'soft-light' at .55): the felt keeps its
 // own light, grain and shade and takes only the colour's hue. Emil 11 Oct: custom colours looked right in the builder but
 // not in the game, which painted a flat and much lighter tint. A shade keyed as felt stays a shade of the new colour.
 float lum(vec3 c){return dot(c,vec3(.3,.59,.11));}
 vec3 setLum(vec3 c,float l){c+=l-lum(c);float L=lum(c),n=min(c.r,min(c.g,c.b)),x=max(c.r,max(c.g,c.b));
  if(n<0.)c=L+(c-L)*L/max(L-n,.0001);if(x>1.)c=L+(c-L)*(1.-L)/max(x-L,.0001);return c;}
 vec3 softLight(vec3 b,vec3 s){vec3 d=mix(sqrt(max(b,0.)),((16.*b-12.)*b+4.)*b,step(b,vec3(.25)));   // ClipColor leaves ~-1e-4 in a zeroed channel: sqrt of it is NaN, and mix() keeps a NaN
  return mix(b+(2.*s-1.)*(d-b),b-(1.-2.*s)*b*(1.-b),step(s,vec3(.5)));}
 vec3 studio(float l){vec3 c=setLum(tint,l);return mix(c,softLight(c,tint),.55);}
 void main(){vec4 c=texture2D(source,uv);float y=uv.y*1920.;float x=uv.x*1080.;
 // Follow the inner rail. Nothing above the table is recoloured.
 float edge=1694.-mix(420.,250.,rounded)*pow(abs((x-540.)/540.),2.25);
 float mask=smoothstep(733.,744.,y)*(1.-smoothstep(edge-7.,edge,y));
 // Select the dark, warm felt; reject skin, white cards, acrylic and black clothing. The felt is ~.17 bright, a hand's
 // shade on it goes down to ~.06 and Astrid's black sleeve stays under .05: the shade is felt too (Emil 11 Oct: round her
 // hands it stayed black, blotchy edges that changed every frame).
 float hi=max(c.r,max(c.g,c.b));float lo=min(c.r,min(c.g,c.b));
 float sat=hi-lo;float warm=c.r-c.g;
 float key=smoothstep(.055,.10,hi)*(1.-smoothstep(.25,.34,hi));
 key*=1.-smoothstep(.042,.09,sat);key*=smoothstep(-.008,.012,warm);
 float a=mask*key;
 // A keyed dealer's own plate draws the shoe above this room still (Emil's composite does the same), so here the
 // still's shoe becomes plain felt: through the plate's keyed acrylic only felt shows. Masking the acrylic by colour
 // left a jagged, stepped outline on light felts (Kevin). Felt grain is kept where the still is felt; elsewhere in the
 // shoe a flat felt shade, blended over a 5x5 neighbourhood so no edge is hard.
 float shoe=still*smoothstep(632.,648.,x)*smoothstep(682.,698.,y)*(1.-smoothstep(900.,916.,y));
 float near=0.;
 for(int i=-2;i<=2;i++)for(int j=-2;j<=2;j++){vec3 n=texture2D(source,uv+vec2(float(i)*4./1080.,float(j)*4./1920.)).rgb;
   float nh=max(n.r,max(n.g,n.b)),ns=nh-min(n.r,min(n.g,n.b));
   near+=smoothstep(.095,.14,nh)*(1.-smoothstep(.25,.34,nh))*(1.-smoothstep(.042,.09,ns))*smoothstep(-.008,.012,n.r-n.g);}
 near/=25.;
 // The shoe's own cards (white) and red line stay from the still; only its grey acrylic and dark rim go.
 float keep=max(smoothstep(.30,.46,hi),smoothstep(.16,.26,sat));
 a=max(a,mask*shoe*(1.-keep));
 float fl=mix(lum(c.rgb),mix(.11,lum(c.rgb),near),shoe*(1.-keep));
 vec3 shaded=studio(fl);
 // The canvas is premultiplied, and a clear pixel carries no colour: with the felt's colour left in clear pixels (and
 // premultipliedAlpha false) Emil's browser added it over the whole room (11 Oct: "the background is coloured too, all blue").
 if(rounded>.5){
   // Extended mode samples only the clean centre felt of the same plate.
   // Its rail stays outside the frame without zooming the dealer or game UI.
   vec2 plateUv=mix(uv,vec2(.35+uv.x*.30,.48+clamp((uv.y-.39)/.61,0.,1.)*.20),extended);
   vec3 plate=texture2D(roundedPlate,plateUv).rgb;
   mask=mix(mask,smoothstep(.379,.395,uv.y),extended);
   float plateHi=max(plate.r,max(plate.g,plate.b));
   float plateKey=smoothstep(.08,.13,plateHi)*(1.-smoothstep(.30,.40,plateHi));
   plateKey*=1.-smoothstep(.07,.14,plateHi-min(plate.r,min(plate.g,plate.b)));
   plate=mix(plate,studio(lum(plate)),mask*plateKey*coloured);
   // Keep original filmed foreground above the rail: hands, sleeves, shoe and lettering.
   float foreground=(1.-key)*(1.-smoothstep(.60,.66,uv.y));
   float cover=smoothstep(.379,.395,uv.y)*(1.-foreground);
   gl_FragColor=vec4(plate*cover,cover);
 }else gl_FragColor=vec4(shaded*a*coloured,a*coloured);
 }`));gl.linkProgram(program);if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw Error('Shader link failed');
 gl.useProgram(program);const b=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]),gl.STATIC_DRAW);const p=gl.getAttribLocation(program,'p');gl.enableVertexAttribArray(p);gl.vertexAttribPointer(p,2,gl.FLOAT,false,0,0);
 texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
}catch{failed=true;}
async function loadRounded(){
 if(roundedReady)return true;
 if(!roundedImagePromise)roundedImagePromise=new Promise(resolve=>{
  const image=new Image();image.onload=()=>{try{
   gl.activeTexture(gl.TEXTURE1);const tex=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,tex);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
   gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);gl.uniform1i(gl.getUniformLocation(program,'roundedPlate'),1);
   roundedReady=true;resolve(true);
  }catch{resolve(false);}finally{gl.activeTexture(gl.TEXTURE0);}};
  image.onerror=()=>{roundedImagePromise=null;resolve(false);};image.src='/media/table-styles/variant-b.png';
 });return roundedImagePromise;
}
function stop(){if(frameVideo){frameVideo.cancelVideoFrameCallback(frame);frameVideo=null;}else cancelAnimationFrame(frame);}
function paint(){
 if((!selected.color&&selected.shape==='original')||document.hidden||failed)return;
 // A keyed dealer's clips are green screen; his table is the room still behind him.
 const video=dealer.keyed?null:stage.querySelector('video.v.on');
 // A clip that starts mid-way is seeking for a moment: keep the frame painted last ('seeked' paints it again). Painting
 // the still then laid her resting hands' felt over the moving clip, a flicker (Emil 11 Oct).
 if(video&&video.readyState<2)return;
 const source=video??stage.querySelector('.still');
 const time=source instanceof HTMLVideoElement?source.currentTime:0;
 gl.useProgram(program);gl.uniform1f(gl.getUniformLocation(program,'still'),source instanceof HTMLVideoElement?0:1);
 if(source!==lastSource||time!==lastTime){
  try{gl.bindTexture(gl.TEXTURE_2D,texture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);gl.drawArrays(gl.TRIANGLES,0,6);lastSource=source;lastTime=time;}
  catch{canvas.hidden=true;failed=true;dialog.querySelector('.style-status').textContent=txt('styleThemeFailed');return;}
 }
 if(video&&!video.paused&&video.requestVideoFrameCallback){frameVideo=video;frame=video.requestVideoFrameCallback(()=>{frameVideo=null;paint();});}
 else if(video&&!video.paused)frame=requestAnimationFrame(paint);
}
function resize(){const r=stage.getBoundingClientRect();canvas.width=Math.round(Math.min(r.width,720));canvas.height=Math.round(canvas.width*1920/1080);canvas.style.height=`${r.width*1920/1080}px`;if(gl)gl.viewport(0,0,canvas.width,canvas.height);lastSource=null;}
function apply(preset,color,save=true){
 if(!TABLE_STYLES[preset]||color!==null&&!/^#[0-9a-f]{6}$/i.test(color))return;
 if((color||selected.shape!=='original')&&failed){dialog.querySelector('.style-status').textContent=txt('feltUnavailable');return;}
 selected={...selected,preset,color};stop();canvas.hidden=!color&&selected.shape==='original';
 if(gl){gl.useProgram(program);gl.uniform1f(gl.getUniformLocation(program,'rounded'),selected.shape!=='original'?1:0);gl.uniform1f(gl.getUniformLocation(program,'extended'),selected.shape==='extended'?1:0);gl.uniform1f(gl.getUniformLocation(program,'coloured'),color?1:0);}
 dialog.querySelectorAll('[data-shape]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.shape===selected.shape)));
 stage.dataset.tableShape=selected.shape;stage.dataset.tableStyle=preset;stage.dataset.feltColor=color??'';   // desk-felt.js colours the desktop room's felt too
 document.documentElement.style.setProperty('--gold',TABLE_STYLES[preset].accent);
 dialog.querySelectorAll('[data-style]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.style===preset&&color===TABLE_STYLES[preset].color)));
 if(color){const rgb=color.match(/[0-9a-f]{2}/gi).map(v=>parseInt(v,16)/255);gl.useProgram(program);gl.uniform3fv(gl.getUniformLocation(program,'tint'),rgb);dialog.querySelector('input').value=color;lastSource=null;paint();}
 if(selected.shape!=='original'&&!color){lastSource=null;paint();}
 if(save){try{localStorage.setItem(STORE,JSON.stringify(selected));}catch{}}
 dialog.querySelector('.style-status').textContent=color===TABLE_STYLES[preset].color?feltName(preset):txt('customFelt');
}
for(const [id,preset] of Object.entries(TABLE_STYLES)){const b=document.createElement('button');b.type='button';b.dataset.style=id;b.innerHTML='<i aria-hidden="true"></i><span></span>';b.querySelector('i').style.background=preset.color||'#302929';b.querySelector('span').textContent=feltName(id);b.onclick=()=>apply(id,preset.color);dialog.querySelector('.table-style-options').append(b);}
for(const b of dialog.querySelectorAll('[data-shape]'))b.onclick=async()=>{
 const request=++shapeRequest;
 if(failed){dialog.querySelector('.style-status').textContent=txt('shapesUnavailable');return;}
 if(b.dataset.shape!=='original'){
  dialog.querySelector('.style-status').textContent=txt('loadingTable');
  if(!await loadRounded()){dialog.querySelector('.style-status').textContent=txt('tableLoadFailed');return;}
 }
 if(request!==shapeRequest)return;
 selected.shape=b.dataset.shape;apply(selected.preset,selected.color);
};
button.onclick=()=>dialog.showModal();dialog.querySelector('.style-close').onclick=()=>dialog.close();dialog.querySelector('input').oninput=e=>apply(selected.preset,e.target.value);
canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();stop();canvas.hidden=true;failed=true;});
new ResizeObserver(()=>{resize();stop();paint();}).observe(stage);resize();
// Emil 12 Nov ("a lot of stutter and lag"): a keyed dealer's felt is painted from the room still, never from his clips, so
// a clip switching, starting, seeking or loading changes nothing in it. Before, every one of those (also in the hidden
// elements being prepared) uploaded the still again: ~50 ms on the main thread each time (profiled: 5.6 s of a minute at
// the table, 114 stops of 3-5 frames of the whole page, one or two at every clip switch).
const videoChanged=()=>{if(dealer.keyed)return;stop();lastSource=null;paint();};
const videoChanges=new MutationObserver(videoChanged);
for(const video of stage.querySelectorAll('video.v'))videoChanges.observe(video,{attributes:true,attributeFilter:['class']});
for(const video of stage.querySelectorAll('video.v'))for(const event of ['playing','seeked','loadeddata'])video.addEventListener(event,videoChanged);
// a still that loads after the first upload (an empty image) is uploaded again: a keyed dealer has no other source
stage.querySelector('.still').addEventListener('load',()=>{stop();lastSource=null;paint();});
document.addEventListener('visibilitychange',()=>{stop();if(!document.hidden){lastSource=null;paint();}});
let stored;try{stored=JSON.parse(localStorage.getItem(STORE));}catch{}
if(!stored&&tableSlug){try{const r=await fetch('/api/studio/table?slug='+encodeURIComponent(tableSlug));if(r.ok){const t=await r.json();
  // re-read: a pick made while this loaded wins over the operator's default
  try{stored=JSON.parse(localStorage.getItem(STORE));}catch{}
  stored??={preset:TABLE_STYLES[t.felt]?t.felt:'prive',color:t.felt==='custom'?t.custom:TABLE_STYLES[t.felt]?.color??null,shape:'original'};}}catch{}}
if(['rounded','extended'].includes(stored?.shape)&&!failed&&await loadRounded())selected.shape=stored.shape;
if(stored&&TABLE_STYLES[stored.preset]&&(stored.color===null||/^#[0-9a-f]{6}$/i.test(stored.color)))apply(stored.preset,stored.color,false);else apply('prive',null,false);
