import * as T from './vendor/three.module.js';
import {addGreenScreen} from './green-screen.mjs';
import {dealerSurface} from './dealer-surface.mjs';

export async function createPhotoLayers(loader,shade){
  const tableMap=await loader.loadAsync('./assets/table-photo.png');
  tableMap.colorSpace=T.SRGBColorSpace;
  function plane(map,width,height){const material=new T.MeshBasicMaterial({map,transparent:true,alphaTest:.03,side:T.DoubleSide});shade.apply(material);return new T.Mesh(new T.PlaneGeometry(width,height),material);}
  const table=plane(tableMap,3.15,1.575);table.position.set(0,.64,.14);table.rotation.x=-.28;table.visible=false;
  const dealer=plane(null,1.9*1080/1920,1.9);dealer.position.set(0,.94,-.72);dealer.visible=false;
  const green=addGreenScreen(dealer.material);
  const outline=new T.LineSegments(new T.EdgesGeometry(dealer.geometry),new T.LineBasicMaterial({color:0xe6ce89}));outline.visible=false;dealer.add(outline);
  const c=document.createElement('canvas');c.width=c.height=128;
  const ctx=c.getContext('2d'),gradient=ctx.createRadialGradient(64,64,8,64,64,63);
  gradient.addColorStop(0,'rgba(0,0,0,.5)');gradient.addColorStop(1,'rgba(0,0,0,0)');ctx.fillStyle=gradient;ctx.fillRect(0,0,128,128);
  const contact=new T.Mesh(new T.PlaneGeometry(3.15,1.6),new T.MeshBasicMaterial({map:new T.CanvasTexture(c),transparent:true,depthWrite:false}));
  contact.rotation.x=-Math.PI/2;contact.position.set(0,.004,.32);contact.renderOrder=3;contact.visible=false;
  let video=null,objectUrl=null,localMap=null,revision=0,playing=false,ready=false,realClip=false,pending=null,prepared=null,surfaceKey='',geometryKind='',aspect=1,split=.418;
  let presentedTime=0,frameCallback=null;
  function stopVideo(v){if(v){v.onended=null;v.pause();v.removeAttribute('src');v.load();}}
  function releaseLocal(){if(frameCallback!==null)video?.cancelVideoFrameCallback?.(frameCallback);frameCallback=null;stopVideo(video);video=null;if(objectUrl)URL.revokeObjectURL(objectUrl);objectUrl=null;localMap?.dispose();localMap=null;playing=false;ready=false;realClip=false;presentedTime=0;green.set(false);green.cardMask(null);}
  function watchFrames(element){if(!element.requestVideoFrameCallback)return;frameCallback=element.requestVideoFrameCallback((_,meta)=>{if(video!==element)return;presentedTime=meta.mediaTime;watchFrames(element);});}
  function cancelPending(){pending?.();pending=null;}
  function videoSource(src){
    const element=document.createElement('video');element.muted=true;element.playsInline=true;element.preload='auto';
    let cancel;
    const decoded=new Promise((resolve,reject)=>{
      const timer=setTimeout(()=>finish(new Error('timeout')),15000);
      function finish(error){clearTimeout(timer);element.onloadeddata=element.onerror=null;error?reject(error):resolve();}
      cancel=()=>finish(new Error('cancelled'));element.onloadeddata=()=>finish();element.onerror=()=>finish(new Error('video'));element.src=src;
    });
    decoded.catch(()=>{});
    return {src,element,decoded,cancel};
  }
  function clearPreload(){if(prepared){prepared.cancel();stopVideo(prepared.element);prepared=null;}}
  function preloadClip(src){
    if(prepared?.src===src)return;
    clearPreload();const source=videoSource(src);prepared=source;
    source.decoded.catch(()=>{if(prepared===source){stopVideo(source.element);prepared=null;}});
  }
  function geometry(next){dealer.geometry.dispose();dealer.geometry=next;outline.geometry.dispose();outline.geometry=new T.EdgesGeometry(next);}
  function setMap(map,width,height){dealer.material.map=map;dealer.material.needsUpdate=true;const nextAspect=width/height,nextKind=realClip?'framed':'plain';if(aspect!==nextAspect||geometryKind!==nextKind){aspect=nextAspect;geometryKind=nextKind;surfaceKey='';if(!realClip)geometry(new T.PlaneGeometry(1.9*aspect,1.9));}}
  async function load(src,type,ownedUrl,options={}){
    const current=++revision;cancelPending();let next=null,map=null;
    try{
      if(type==='image/png'){map=await loader.loadAsync(src);}
      else if(type.startsWith('video/')){
        let source;
        if(prepared?.src===src){source=prepared;prepared=null;}else{clearPreload();source=videoSource(src);}
        next=source.element;next.loop=options.loop??true;pending=source.cancel;
        await source.decoded;if(current===revision)pending=null;
        map=new T.VideoTexture(next);
      }else throw new Error('format');
      if(current!==revision){map?.dispose();stopVideo(next);if(ownedUrl)URL.revokeObjectURL(src);return false;}
      // Keep the previous frame visible until the replacement has decoded.
      releaseLocal();map.colorSpace=T.SRGBColorSpace;localMap=map;video=next;objectUrl=ownedUrl?src:null;realClip=Boolean(options.framed);split=options.split??.418;
      if(video){video.onended=options.onEnded??null;watchFrames(video);if(realClip)green.set(true,video.videoWidth,video.videoHeight,Boolean(options.maskProp));}
      setMap(map,video?.videoWidth??map.image.width,video?.videoHeight??map.image.height);ready=true;return true;
    }catch(error){map?.dispose();stopVideo(next);if(ownedUrl)URL.revokeObjectURL(src);if(current!==revision)return false;throw error;}
  }
  return {
    table,dealer,contact,
    get isVideo(){return Boolean(video)&&ready;},get hasLocal(){return ready;},get isRealClip(){return realClip&&ready;},
    get mediaTime(){return video?.requestVideoFrameCallback?presentedTime:(video?.currentTime??0);},
    cardMask(rect){green.cardMask(rect);},
    loadLocal(file,options={}){if(options===true)options={framed:true,maskProp:true};return load(URL.createObjectURL(file),file.type,true,options);},
    loadClip(url,options){return load(url,'video/mp4',false,{...options,framed:true});},
    preloadClip,clearPreload,
    setLoop(value){if(video)video.loop=value;},
    resetLocal(){revision++;cancelPending();clearPreload();releaseLocal();dealer.material.map=null;dealer.material.needsUpdate=true;dealer.visible=false;},
    update(camera,dealerMode,frameVisible,dusk,cloud,paused,onPlaybackError,matchLight=true,fitted=true){
      dealer.visible=ready&&dealerMode!=='off';outline.visible=frameVisible;
      if(realClip){const key=`${table.visible}:${fitted}:${aspect}:${split}`;if(key!==surfaceKey){const shape=dealerSurface(aspect,table.visible,fitted,split);geometry(shape.geometry);dealer.position.copy(shape.origin);surfaceKey=key;}}
      else dealer.position.set(0,.94,-.72);
      dealer.rotation.y=dealerMode==='follow'?Math.atan2(camera.position.x-dealer.position.x,camera.position.z-dealer.position.z):0;
      for(const mesh of [table,dealer])mesh.material.color.setRGB((1-cloud*.24)*(1-dusk*.30),(1-cloud*.21)*(1-dusk*.48),(1-cloud*.15)*(1-dusk*.58));
      if(!matchLight)dealer.material.color.setRGB(1,1,1);dealer.material.userData.studyShadeWeight.value=matchLight?1:0;
      const shouldPlay=Boolean(video)&&ready&&!paused&&dealer.visible&&!document.hidden;
      if(shouldPlay&&!playing){playing=true;const currentVideo=video;video.play().catch(()=>{if(currentVideo===video){playing=false;onPlaybackError();}});}
      else if(!shouldPlay&&playing){video?.pause();playing=false;}
    },
    suspend(){video?.pause();playing=false;},
    dispose(){revision++;cancelPending();clearPreload();releaseLocal();},
  };
}
