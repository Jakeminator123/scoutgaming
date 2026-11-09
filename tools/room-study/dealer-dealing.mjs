// Arga source frames checked locally, 1080x1920 / 24fps. These are conservative
// hand-clear frames, not the unverified timing tracks inherited from PAOW.
export const ARGA = {
  idle:'vila_andning_01-d767eea983f7', toReady:'vila_till_redo-814953005208', toIdle:'redo_till_vila-210cf8c72ab2',
  player:{id:'pos4-6ab625d0e1ee',frame:27,x:539,y:1114.5,rect:[499,1061,581,1170]},
  dealer:{id:'posdealer-d092486f54b9',frame:27,x:539.5,y:894.5,rect:[500,841,580,949]},
  hole:{id:'hole-369ba1e53788',frame:29,x:536,y:951,rect:[493,894,580,1009],dark:true},
  reveal:{id:'flip-c34b9fc56464',frame:37,x:539.5,y:944.5,rect:[499,887,581,1003]},
};
export const PLAYER_AREAS = {
  1:{id:'pos1-cbe0ed402ff5',frame:27,x:109.5,y:1024,rect:[69,971,150,1078]},
  2:{id:'pos2-82c181fe74d4',frame:27,x:253.5,y:1075,rect:[213,1021,294,1129]},
  3:{id:'pos3-926a170279b3',frame:28,x:395.5,y:1105,rect:[355,1051,436,1159]},
  4:ARGA.player,
  5:{id:'pos5-8ce03ed2a70c',frame:27,x:682,y:1106,rect:[641,1049,725,1161],allColors:true},
  6:{id:'pos6-08ac2b1a164a',frame:27,x:826,y:1077,rect:[783,1021,869,1131],allColors:true},
  7:{id:'pos7-447355338717',frame:27,x:968,y:1026,rect:[926,971,1009,1079]},
};
ARGA.areas=PLAYER_AREAS;
// All pos5/pos6 Arga variants contain embedded curtains/audience. They remain
// untouched in the private source cache but must never drive a practice round.
delete ARGA.areas[5];delete ARGA.areas[6];
export const PAOW = {
  idle:'andas',toReady:'vila_till_redo',toIdle:null,
  player:{id:'pos4',frame:27,x:539,y:1114.5,rect:[498,1060,581,1171]},
  dealer:{id:'posdealer',frame:27,x:539,y:894.5,rect:[498,840,581,950]},
  hole:{id:'hole',frame:31,x:539,y:895,rect:[497,842,582,949],dark:true},
  reveal:{id:'flip',frame:37,x:539,y:894.5,rect:[498,840,581,950]},
  returnPlayer:{id:'pos4-v',frame:27,x:539,y:1116.5,rect:[498,1062,581,1172],endPose:'VILA'},
  returnDealer:{id:'posdealer-v',frame:27,x:539,y:894.5,rect:[498,840,581,950],endPose:'VILA'},
};
PAOW.areas={4:PAOW.player};

// Same projection as dealer-surface.mjs. PNG cards pass through their own
// projection later, so their input anchor remains in the reference image plane.
export function cardOrigins(profile){
  const eyeY=1.48,eyeZ=2.98,baseZ=-.46,split=.418,scale=2.1,k=(.5-.164)*1.575;
  const rearY=.64+Math.cos(.28)*k,rearZ=.14-Math.sin(.28)*k;
  const pngY=eyeY+(rearY-eyeY)*(baseZ-eyeZ)/(rearZ-eyeZ);
  const x=(profile.x/1080-.5)*scale*1080/1920,dy=(split-profile.y/1920)*scale;
  const t=(.851-eyeY)/(.851+dy-eyeY);
  return {'3d':{x:x*t,y:.857,z:eyeZ+(baseZ-eyeZ)*t},png:{x,y:pngY+dy,z:baseZ}};
}

export function dealingSteps(cues,area=4,profile=ARGA){
  if(!profile.areas[area])throw Error('This area has no reviewed dealer sequence');
  let pose='VILA';const steps=[];
  for(let index=0;index<cues.length;index++){
    const cue=cues[index];
    let action=cue.type==='reveal'?profile.reveal:cue.owner==='player'?profile.areas?.[area]??profile.player:cue.index===1?profile.hole:profile.dealer;
    const required=cue.type==='reveal'?'VILA':'REDO';
    const lastOrBeforeReveal=index===cues.length-1||cues[index+1].type==='reveal';
    if(!profile.toIdle&&lastOrBeforeReveal&&action!==profile.hole&&action!==profile.reveal)action=cue.owner==='player'?profile.returnPlayer:profile.returnDealer;
    if(!action)throw Error('No calibrated action for this dealer');
    if(pose!==required){const bridge=required==='REDO'?profile.toReady:profile.toIdle;if(!bridge)throw Error('No compatible pose bridge');steps.push({id:bridge});}
    steps.push({id:action.id,cue,profile:action});pose=action.endPose??(action===profile.hole||action===profile.reveal?'VILA':'REDO');
  }
  if(pose==='REDO'){if(!profile.toIdle)throw Error('No return to idle');steps.push({id:profile.toIdle});}
  return steps;
}

export function sampleDeal(step,mediaTime,finished=false){
  if(!step?.cue)return null;
  const p=step.profile,seconds=p.frame/24;
  const progress=finished?1:mediaTime<seconds?-1:Math.min(1,(mediaTime-seconds)/.25);
  return {progress,origins:cardOrigins(p),mask:progress<0?null:{rect:p.rect.map((n,i)=>n/(i%2?1920:1080)),dark:p.dark,allColors:p.allColors}};
}
