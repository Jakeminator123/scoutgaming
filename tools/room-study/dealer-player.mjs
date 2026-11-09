// Local clip tour and practice cues. The product timing controller is separate.
export function createDealerPlayer(photos,{onStatus,onError}){
  let clips=[],order=[],position=0,token=0,active=false,single=false,current=null;
  let sequence=null,sequenceIndex=0,step=null,catalogRevision=0;
  const status=loading=>onStatus({clips,order,position,current,single,loading,active,sequenced:Boolean(sequence)});
  function cancelSequence(){const previous=sequence;sequence=null;step=null;previous?.onCancel?.();}
  function prepareNext(){const next=sequence?sequence.steps[sequenceIndex+1]?.clip:active&&!single?order[(position+1)%order.length]:null;if(next)photos.preloadClip(next.url);else photos.clearPreload();}
  async function showSequence(index){
    const run=sequence;if(!run)return;
    const revision=++token;sequenceIndex=index;step=null;active=true;status(true);
    const entry=run.steps[index],clip=entry.clip;
    try{
      const loaded=await photos.loadClip(clip.url,{loop:false,split:clip.split??.418,maskProp:false,onEnded(){
        if(revision!==token||sequence!==run)return;
        run.onStepEnd?.(entry);
        if(revision!==token||sequence!==run)return;
        if(index+1<run.steps.length)void showSequence(index+1);
        else{sequence=null;step=null;active=false;status(false);run.onComplete?.();}
      }});
      if(!loaded||revision!==token||sequence!==run)return;
      current=clip;step=entry;status(false);prepareNext();
    }catch(error){if(revision===token&&sequence===run){active=false;cancelSequence();status(false);onError(clip,error);}}
  }
  async function show(index,selected=null){
    if(!order.length)return;
    const revision=++token;position=(index+order.length)%order.length;const clip=selected??order[position];active=true;status(true);
    try{
      const loaded=await photos.loadClip(clip.url,{loop:single,split:clip.split??.418,maskProp:['d767eea983f72686cc6465eea897ee5fa99f1123643097d7fd08ed218acbec6f','f5aa88aae58367702d644c401148e6ffdb9dad481f548d00c1321a45f2795581'].includes(clip.sha256),onEnded(){if(revision===token&&active&&!single)void show(position+1);}});
      if(!loaded||revision!==token)return;
      photos.setLoop(single);current=clip;status(false);prepareNext();
    }catch(error){if(revision===token){active=false;status(false);onError(clip,error);}}
  }
  return {
    async init(url='./local-media/clip-library.json'){
      const request=++catalogRevision;token++;cancelSequence();active=false;
      const response=await fetch(url);if(!response.ok)throw Error('catalog');
      const catalog=await response.json();if(request!==catalogRevision)return false;
      if(!Array.isArray(catalog.clips)||!catalog.clips.length)throw Error('empty catalog');
      const byId=new Map(catalog.clips.map(clip=>[clip.id,clip]));const nextOrder=catalog.playlist.map(id=>byId.get(id));
      if(!nextOrder.length||nextOrder.some(clip=>!clip))throw Error('playlist');
      clips=catalog.clips;order=nextOrder;
      single=true;await show(Math.max(0,order.findIndex(clip=>clip.id.startsWith('vila_andning'))));
    },
    start(){cancelSequence();single=false;return show(0);},
    select(id){const clip=clips.find(clip=>clip.id===id);if(!clip)return;cancelSequence();single=true;const index=order.findIndex(clip=>clip.id===id);return show(Math.max(0,index),clip);},
    next(delta=1){cancelSequence();return show(position+delta);},
    loop(value){if(sequence)return;single=value;photos.setLoop(value);status(false);prepareNext();},
    sequence(steps,callbacks={}){
      const mapped=steps.map(entry=>({...entry,clip:clips.find(clip=>clip.id===entry.id)}));
      if(!mapped.length||mapped.some(entry=>!entry.clip))throw Error('Missing local action clip');
      cancelSequence();single=false;sequence={steps:mapped,...callbacks};return showSequence(0);
    },
    stop(){catalogRevision++;token++;cancelSequence();active=false;photos.clearPreload();},
    get frame(){return step?{step,time:photos.mediaTime}:null;},
    get available(){return clips;},
    get current(){return current;},
  };
}
