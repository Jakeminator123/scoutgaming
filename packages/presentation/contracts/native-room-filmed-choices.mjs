const id=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/.test(value);
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
const keys=['eventIndex','type','shoeDraw','box','variantId','profileId','takeKey','id','sha256'];
const failed=plan=>({...plan,complete:false,reason:'committed_variant_invalid',steps:[]});

// A reader applies an already committed choice. It never evaluates a trigger,
// picks an alternative, or substitutes another profile after reload/retry.
export function applyFilmedChoices({plan,profile,variants=[],events,inventory,dealerId,choices=[]}={}) {
  if(!plan?.complete)return plan??failed(plan);
  if(!Array.isArray(choices))return failed(plan);
  if(!choices.length)return plan;
  if(choices.length>1||!Array.isArray(events)||!Array.isArray(inventory?.videos))return failed(plan);
  const [choice]=choices;
  if(!choice||Object.keys(choice).length!==keys.length||keys.some(key=>!Object.hasOwn(choice,key))
    ||!Number.isSafeInteger(choice.eventIndex)||choice.eventIndex<0||choice.type!=='deal'
    ||!Number.isSafeInteger(choice.shoeDraw)||choice.shoeDraw<1||!Number.isInteger(choice.box)||choice.box<0||choice.box>6
    ||!['variantId','profileId','takeKey','id'].every(key=>id(choice[key]))||!hash(choice.sha256))return failed(plan);
  const event=events[choice.eventIndex];
  if(event?.type!=='deal'||event.to!=='box'||event.faceDown!==false||event.box!==choice.box||event.shoeDraw!==choice.shoeDraw)return failed(plan);
  const index=plan.steps.findIndex(step=>step.type==='deal'&&step.to==='box'&&step.box===choice.box&&step.shoeDraw===choice.shoeDraw);
  const base=plan.steps[index],baseTake=profile?.takes.find(take=>take.key===base?.takeKey);
  const variant=variants.find(row=>row.id===choice.variantId&&row.profile.id===choice.profileId);
  const take=variant?.profile.takes.find(row=>row.key===choice.takeKey&&row.sha256===choice.sha256);
  const video=inventory.videos.find(row=>row.id===choice.id&&row.sha256===choice.sha256&&row.available===true
    &&row.classification?.dealerId===dealerId&&row.classification.archived!==true
    &&row.classification.game!=='roulette'&&!['audio','image'].includes(row.classification.mediaType));
  if(!baseTake||!take||!video||take.target!==String(choice.box+1)||take.variant!==baseTake.variant
    ||take.startPose!==baseTake.startPose||take.endPose!==baseTake.endPose)return failed(plan);
  const steps=[...plan.steps];
  steps[index]={...base,profileId:choice.profileId,takeKey:choice.takeKey,videoId:choice.id,sha256:choice.sha256};
  return {...plan,steps};
}

// Existing channel metadata already carries profileId/takeKey/id/hash. The
// frozen variant list supplies its catalogue id; no client selection is added.
export function filmedChoicesFromEvents(events,profile,variants=[]) {
  const choices=[];
  for(const [eventIndex,event] of events.entries()) {
    const take=event?.filmedTake;
    if(!take||take.profileId===profile?.id)continue;
    const variant=variants.find(row=>row.profile.id===take.profileId);
    if(!variant)return null;
    choices.push({eventIndex,type:event.type,shoeDraw:event.shoeDraw,box:event.box,
      variantId:variant.id,profileId:take.profileId,takeKey:take.takeKey,id:take.id,sha256:take.sha256});
  }
  return choices;
}
