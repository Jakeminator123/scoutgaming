import { validateProject, allowedPathDescriptors, addVariant, catalogEvents } from '../../../../../packages/presentation/contracts/studio-model.mjs';
import { validateIdlePolicy } from '../../../../../packages/presentation/runtime/idle-policy.mjs';
import { createRegisteredIdlePolicy, registeredIdleInventory } from '../../../../../packages/presentation/runtime/registered-idle-policy.mjs';
import { IDLE_ROTATION_DEALERS, prepareIdleRotation, savedIdleRotationSelection } from '../../../lib/idle-rotation-sources.mjs';
import { mediaVariantPolicy, upsertMediaVariantPolicy } from '../../../../../packages/presentation/runtime/media-family-policy.mjs';
import { selectionFor } from '../../../../../packages/presentation/contracts/video-intake.mjs';
import { clipSlots, clipsForSlot, configuredClipIds, currentClipId } from './connected-studio.mjs';
import { CHAT_CLIP_PATHS, CHAT_CLIP_LIMITS, isChatClipPath, validChatClipPredicate } from '../../../../../packages/presentation/contracts/chat-clip-conditions.mjs';
import { isSceneTransitionEvent } from '../../../../../packages/presentation/contracts/scene-transitions.mjs';

const fail = message => { throw Error(message); };
const uses = new Set(['idle', 'transition', 'deal', 'reveal', 'speak', 'turn', 'settle']);

export const CHAT_CLIP_SOURCES = Object.freeze([
  {id:'player',label:'Spelaren säger',path:CHAT_CLIP_PATHS.player},
  {id:'playedDealer',label:'Dealern har faktiskt sagt',path:CHAT_CLIP_PATHS.playedDealer},
]);
export const CHAT_PHRASE_MAX = CHAT_CLIP_LIMITS.phraseChars;
// Archived dealers retain the same trigger definitions for restoration.
const triggerUsers = project => [project,...(project.dealerTrash??[])].flatMap(source=>[
  ...source.lines.flatMap(line=>line.variants),...(source.mediaPolicy??[]).flatMap(family=>family.variants)]);

// Resolve the same exact clip binding as Körregel. Never edit the shared
// trigger definition of another clip, dealer or media family as a side effect.
function chatRuleTarget(project,inventory,dealerId,slot,variantId,create=false) {
  const scope=studioPolicyContext(project,inventory,dealerId,slot);
  if(scope.kind==='idle') {
    if(!scope.policy?.variants.some(row=>row.videoId===variantId)||!scope.clips.some(row=>row.id===variantId)
      ||scope.policy.base.some(row=>row.videoId===variantId))fail('Välj ett kopplat beteendeklipp, inte basloopen.');
    const matches=scope.line.variants.filter(row=>row.videoGenerationId===variantId);
    if(matches.length>1||matches.some(row=>row.id===scope.line.baselineVariantId))fail('Klippet har flera bindningar. Frasvillkoret behöver en entydig variant.');
    if(matches.length)return matches[0];
    if(!create)return null;
    const next=addVariant(project,dealerId,slot.eventId,scope.clips.find(row=>row.id===variantId).label.slice(0,80));
    project.lines=next.lines;
    const variant=project.lines.find(row=>row.dealerId===dealerId&&row.eventId===slot.eventId).variants.at(-1);
    variant.videoGenerationId=variantId;
    return variant;
  }
  if(scope.family) {
    if(!scope.family.variantIds.includes(variantId)||!scope.clips.some(row=>row.id===variantId))fail('Välj ett tillgängligt alternativ i den exakta mediefamiljen.');
    return mediaVariantPolicy(project,scope.family,variantId);
  }
  const variant=scope.line.variants.find(row=>row.id===variantId);
  if(!variant||variant.id===scope.line.baselineVariantId||!scope.clips.some(row=>row.id===variant.videoGenerationId))fail('Välj en kopplad klippvariant i detta fack. Standardvarianten är fast.');
  return variant;
}

export function studioChatClipConditions(project,inventory,dealerId,slot,variantId) {
  const target=chatRuleTarget(project,inventory,dealerId,slot,variantId);
  return (target?.triggerIds??[]).flatMap(id=>{
    const trigger=project.triggers.find(row=>row.id===id),source=CHAT_CLIP_SOURCES.find(row=>row.path===trigger?.path);
    return source?[{id,source:source.id,value:trigger.value}]:[];
  });
}

export function applyStudioChatClipCondition(project,inventory,dealerId,slot,variantId,change) {
  if(studioPolicyContext(project,inventory,dealerId,slot).kind==='family')fail('Äldre mediefamilj: frasvillkoren visas, men kan inte redigeras förrän runtimekopplingen stöder dem.');
  const removing=change?.remove===true,keys=removing?['triggerId','remove']:['triggerId','source','value'];
  if(!change||Object.keys(change).some(key=>!keys.includes(key)))fail('Okända frasvillkorsfält.');
  const draft=structuredClone(project),target=chatRuleTarget(draft,inventory,dealerId,slot,variantId,!removing);
  const previous=change.triggerId&&draft.triggers.find(row=>row.id===change.triggerId);
  if(change.triggerId&&(!target?.triggerIds.includes(change.triggerId)||!isChatClipPath(previous?.path)))fail('Frasvillkoret hör inte till den valda varianten.');
  if(removing&&!previous)fail('Välj ett befintligt frasvillkor att ta bort.');
  if(!removing) {
    const source=CHAT_CLIP_SOURCES.find(row=>row.id===change.source);
    const value=typeof change.value==='string'?change.value.normalize('NFC').trim():change.value;
    if(!validChatClipPredicate({path:source?.path,op:'includes',value}))fail('Ange en fras med 1–100 tecken på en rad.');
    const shared=previous&&triggerUsers(draft).filter(row=>row.triggerIds.includes(previous.id)).length>1;
    let id=previous&&!shared?previous.id:null;
    if(!id){let serial=1;while(draft.triggers.some(row=>row.id===`studio.chat.${serial}`))serial++;id=`studio.chat.${serial}`;}
    const trigger={id,label:`${source.label}: ${value}`.slice(0,80),category:'social',path:source.path,op:'includes',value};
    if(id===previous?.id)Object.assign(previous,trigger);else draft.triggers.push(trigger);
    target.triggerIds=previous?target.triggerIds.map(item=>item===previous.id?id:item):[...target.triggerIds,id];
  }else target.triggerIds=target.triggerIds.filter(id=>id!==previous.id);
  if(previous?.id.startsWith('studio.chat.')&&!triggerUsers(draft).some(row=>row.triggerIds.includes(previous.id)))
    draft.triggers=draft.triggers.filter(row=>row.id!==previous.id);
  return validateProject(draft);
}

// These presets write the existing, published event predicates. Media identity,
// idle scheduling and the game's authoritative event catalogue stay separate.
export const IDLE_EVENT_RULES = Object.freeze([
  {id:'turn',label:'Spelarens tur',type:'turn',conditions:[]},
  {id:'settle',label:'Efter rundans resultat',type:'settle',conditions:[]},
  {id:'blackjack',label:'Spelarens blackjack',type:'settle',conditions:[['event.hands.outcome','includes','blackjack']]},
  {id:'dealer-bust',label:'Dealern över 21',type:'settle',conditions:[['event.dealerTotal','gt',21]]},
  {id:'win',label:'Minst en vinnande hand',type:'settle',conditions:[['event.hands.outcome','includes','win']]},
  {id:'push',label:'Alla händer oavgjorda',type:'settle',conditions:[['event.hands.outcome','all_eq','push']]},
  {id:'lose',label:'Alla händer förlorade',type:'settle',conditions:[['event.hands.outcome','all_eq','lose']]},
]);

export function studioIdleEventRule(project,dealerId,videoId) {
  const variants=project.lines.find(row=>row.dealerId===dealerId&&row.eventId==='idle.ready')?.variants??[];
  const variant=variants.find(row=>row.videoGenerationId===videoId&&row.selection?.rules&&row.triggerIds.length);
  return IDLE_EVENT_RULES.find(rule=>JSON.stringify(variant?.triggerIds.filter(id=>!isChatClipPath(project.triggers.find(row=>row.id===id)?.path)))===JSON.stringify(
    [0,...rule.conditions.map((_,i)=>i+1)].map(i=>`idle.behavior.${rule.id}.${i}`)))?.id??'';
}

// What a clip shows, for OpenClaw to choose by: at most 80 characters, no control
// characters. An empty text removes the description.
export const IDLE_DESCRIPTION_MAX = 80;
export function idleDescription(value) {
  return String(value ?? '').replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ').slice(0, IDLE_DESCRIPTION_MAX);
}
export function applyStudioIdleVariantPolicy(project,inventory,dealerId,slot,videoId,patch) {
  const scope=studioPolicyContext(project,inventory,dealerId,slot);
  if(scope.kind!=='idle'||!scope.policy?.variants.some(row=>row.videoId===videoId))fail('Välj ett kopplat beteendeklipp.');
  const definition=scope.line.variants.find(row=>row.id!==scope.line.baselineVariantId&&row.videoGenerationId===videoId&&row.triggerIds.length);
  if(patch.use==='rules'&&!definition)return applyStudioIdleEventRule(project,inventory,dealerId,slot,videoId,'turn');
  const change=row=>{
    const next={...row,...patch};
    if(Object.hasOwn(patch,'description')){next.description=idleDescription(patch.description);if(!next.description.trim())delete next.description;}
    return next;
  };
  return applyStudioIdlePolicy(project,inventory,dealerId,slot,{...scope.policy,
    variants:scope.policy.variants.map(row=>row.videoId===videoId?change(row):row)});
}

// A re-bound sequence keeps each clip's OpenClaw or rule choice and its description.
// A choice only stays on a clip that starts and ends at rest; others return to the sequence.
export function keepIdleRotationChoices(next,previous) {
  if(!next?.rotation||!previous)return next;
  const kept=structuredClone(next),rows=new Map(kept.rotation.clips.map(row=>[row.videoId,row]));
  for(const variant of kept.variants){
    const before=previous.variants?.find(row=>row.videoId===variant.videoId),row=rows.get(variant.videoId);
    if(!before)continue;
    if(Object.hasOwn(before,'description'))variant.description=before.description;else delete variant.description;
    if(['openclaw','rules'].includes(before.use)&&row?.from==='rest'&&row.to==='rest')variant.use=before.use;
  }
  return kept;
}

export function applyStudioIdleEventRule(project,inventory,dealerId,slot,videoId,ruleId) {
  const scope=studioPolicyContext(project,inventory,dealerId,slot), rule=IDLE_EVENT_RULES.find(row=>row.id===ruleId);
  if(scope.kind!=='idle'||!rule||!scope.policy?.variants.some(row=>row.videoId===videoId)
    ||!scope.clips.some(row=>row.id===videoId))fail('Välj ett kopplat beteendeklipp och en spelhändelse.');
  let draft=structuredClone(project);
  let line=draft.lines.find(row=>row.dealerId===dealerId&&row.eventId==='idle.ready');
  let variant=line.variants.find(row=>row.id!==line.baselineVariantId&&row.videoGenerationId===videoId);
  if(!variant){
    draft=addVariant(draft,dealerId,'idle.ready',scope.clips.find(row=>row.id===videoId).label.slice(0,80));
    line=draft.lines.find(row=>row.dealerId===dealerId&&row.eventId==='idle.ready');variant=line.variants.at(-1);
  }
  const predicates=[['event.type','eq',rule.type],...rule.conditions];
  const phrases=variant.triggerIds.filter(id=>isChatClipPath(draft.triggers.find(row=>row.id===id)?.path));
  variant.triggerIds=[...predicates.map(([path,op,value],i)=>{
    const trigger={id:`idle.behavior.${rule.id}.${i}`,label:rule.label,category:'deterministic',path,op,value};
    const existing=draft.triggers.find(row=>row.id===trigger.id);
    if(existing&&(existing.path!==path||existing.op!==op||JSON.stringify(existing.value)!==JSON.stringify(value)))fail('Ett befintligt villkor har samma ID men annan betydelse.');
    if(!existing)draft.triggers.push(trigger);
    return trigger.id;
  }),...phrases];
  Object.assign(variant,{videoGenerationId:videoId,selection:{rules:true,random:false,model:false},priority:50+rule.conditions.length});
  const policy=structuredClone(scope.policy);
  Object.assign(policy.variants.find(row=>row.videoId===videoId),{use:'rules',automatic:null});
  return applyStudioIdlePolicy(draft,inventory,dealerId,slot,policy);
}

// Leaving Vid spelhändelse: the clip's binding drops its event conditions and rule selection, so no
// rule selector plays it at a game event. Phrase conditions stay. Event triggers (idle.behavior.*) that
// no clip, media family or archived dealer uses any more are removed; other trigger definitions stay.
export function clearStudioIdleEventRule(project,inventory,dealerId,slot,videoId) {
  const scope=studioPolicyContext(project,inventory,dealerId,slot);
  if(scope.kind!=='idle'||!scope.policy?.variants.some(row=>row.videoId===videoId))fail('Välj ett kopplat beteendeklipp.');
  const draft=structuredClone(project);
  const line=draft.lines.find(row=>row.dealerId===dealerId&&row.eventId==='idle.ready');
  const bound=line.variants.filter(row=>row.id!==line.baselineVariantId&&row.videoGenerationId===videoId);
  const event=id=>!isChatClipPath(draft.triggers.find(row=>row.id===id)?.path);
  if(!bound.some(row=>row.selection?.rules||row.triggerIds.some(event)))return project;
  const dropped=new Set();
  for(const variant of bound){
    for(const id of variant.triggerIds)if(event(id))dropped.add(id);
    variant.triggerIds=variant.triggerIds.filter(id=>!event(id));
    variant.selection={rules:false,model:false,random:false,...variant.selection,rules:false};
  }
  const used=new Set(triggerUsers(draft).flatMap(row=>row.triggerIds));
  draft.triggers=draft.triggers.filter(row=>!(dropped.has(row.id)&&row.id.startsWith('idle.behavior.')&&!used.has(row.id)));
  return validateProject(draft);
}

export function studioPolicyContext(project, inventory, dealerId, slot) {
  const current = clipSlots(project, inventory, dealerId).find(row => row.id === slot.id);
  if (!project.dealers.some(row => row.id === dealerId) || !current || current.eventId !== slot.eventId
    || current.sourceType !== slot.sourceType || current.situation !== slot.situation
    || current.family?.id !== slot.family?.id || !uses.has(current.sourceType)) fail('Kortplatsen matchar inte den registrerade dealern.');
  const line = project.lines.find(row => row.dealerId === dealerId && row.eventId === slot.eventId);
  if (!line) fail('Den registrerade klipplinjen saknas.');
  const family = current.family;
  if (family && (!['once','idle-pool'].includes(family.playbackType) || family.dealerId !== dealerId
    || family.eventId !== slot.eventId || family.situation !== slot.situation)) fail('Mediefamiljen matchar inte kortplatsen.');
  const clips = clipsForSlot(inventory,dealerId,current).filter(video => !video.deletion);
  if (slot.eventId === 'idle.ready') {
    if (family && (family.playbackType !== 'idle-pool' || family.id !== `${dealerId}/idle.ready/ready`)) fail('Grundloopen behöver sin exakta idlefamilj.');
    const policy = project.dealerIdlePolicies?.find(row => row.dealerId === dealerId)?.policy ?? null;
    return { kind:'idle', family, line, clips, policy };
  }
  if (family?.playbackType === 'idle-pool') fail('Grundloopspolicy kan bara redigeras i Grundloop.');
  return { kind:family ? 'family' : 'line',family,line,clips,policy:null };
}

// The dealer's frozen idle source bound to its registered originals. Without a
// selection the whole source is proposed; a saved sequence keeps its own subset.
export function prepareStudioIdleRotation(project,inventory,dealerId,slot,selection=null) {
  if(!IDLE_ROTATION_DEALERS.includes(dealerId)||slot.eventId!=='idle.ready')return null;
  const scope=studioPolicyContext(project,inventory,dealerId,slot);
  return scope.kind==='idle'&&scope.policy?prepareIdleRotation(scope.policy,registeredIdleInventory(inventory,{dealerId,policy:scope.policy}),{selection}):null;
}
export { savedIdleRotationSelection };

export function applyStudioIdlePolicy(project, inventory, dealerId, slot, nextPolicy) {
  const scope = studioPolicyContext(project,inventory,dealerId,slot);
  if (scope.kind !== 'idle') fail('Välj Grundloop för att ändra detta schema.');
  const policy = validateIdlePolicy(structuredClone(nextPolicy));
  if (policy.familyId !== `${dealerId}/idle.ready/ready`) fail('Schemat tillhör en annan dealer.');
  const available = new Set(scope.clips.map(row => row.id));
  for (const item of [...policy.base,...policy.variants]) if (!available.has(item.videoId)) fail('Ett schemaklipp saknas eller tillhör ett annat fack.');
  const draft = structuredClone(project);
  const rows=draft.dealerIdlePolicies??[];
  draft.dealerIdlePolicies=rows.some(row=>row.dealerId===dealerId)
    ?rows.map(row=>row.dealerId===dealerId?{dealerId,policy}:row):[...rows,{dealerId,policy}];
  const line = draft.lines.find(row => row.dealerId === dealerId && row.eventId === slot.eventId);
  const baseline = line.variants.find(row => row.id === line.baselineVariantId);
  if (!baseline || baseline.triggerIds.length) fail('Grundloopens standardvariant måste vara ovillkorlig.');
  baseline.videoGenerationId = policy.base[0].videoId;
  return validateProject(draft);
}

export function addStudioIdleClip(project,inventory,dealerId,slot,videoId,durationMs,asBase=false) {
  const scope=studioPolicyContext(project,inventory,dealerId,slot);
  if(scope.kind!=='idle'||!scope.clips.some(row=>row.id===videoId))fail('Välj en tillgänglig video från detta grundloopsfack.');
  if(!Number.isInteger(durationMs)||durationMs<200||durationMs>60000)fail('Läs klippets verkliga längd: 0,2–60 sekunder.');
  let policy=scope.policy?structuredClone(scope.policy):createRegisteredIdlePolicy({dealerId,baselineVideoId:videoId,durationMs});
  if(!scope.policy)return applyStudioIdlePolicy(project,inventory,dealerId,slot,policy);
  if([...policy.base,...policy.variants].some(row=>row.videoId===videoId))fail('Klippet finns redan i schemat.');
  if(asBase){
    if(policy.base.length>=4)fail('Högst fyra basklipp.');
    const donor=policy.base.find(row=>row.weight>1);if(!donor)fail('Basklippen behöver minst en procent var.');
    donor.weight-=1;policy.base.push({videoId,durationMs,weight:1});
  }else policy.variants.push({videoId,durationMs,use:'manual',automatic:null});
  return applyStudioIdlePolicy(project,inventory,dealerId,slot,policy);
}

export function setStudioBaseWeight(policy,videoId,weight) {
  const next=structuredClone(policy), item=next.base.find(row=>row.videoId===videoId);
  if(!item||!Number.isInteger(weight)||weight<1||weight>100-next.base.length+1)fail('Ogiltig andel för basklippet.');
  if(next.base.length===1){item.weight=100;return validateIdlePolicy(next);}
  let difference=weight-item.weight;
  for(const other of next.base.filter(row=>row.videoId!==videoId)){
    const change=difference>0?Math.min(difference,other.weight-1):difference;
    other.weight-=change;difference-=change;if(difference===0)break;
  }
  if(difference!==0)fail('Basklippen behöver minst en procent var.');
  item.weight=weight;return validateIdlePolicy(next);
}

export function applyStudioVariantPolicy(project,inventory,dealerId,slot,variantId,patch) {
  const scope=studioPolicyContext(project,inventory,dealerId,slot);
  if(scope.kind==='idle')fail('Grundloopens variationer ändras i dess schema.');
  if(!patch||Object.keys(patch).some(key=>!['selection','priority','triggerIds'].includes(key)))fail('Okända policyfält.');
  const draft=structuredClone(project);
  if(scope.family){
    if(!scope.family.variantIds.includes(variantId)||!scope.clips.some(row=>row.id===variantId))fail('Välj ett tillgängligt alternativ i den exakta mediefamiljen.');
    const current=mediaVariantPolicy(project,scope.family,variantId);
    const policy={...structuredClone(current),...structuredClone(patch)};
    draft.mediaPolicy=upsertMediaVariantPolicy(draft.mediaPolicy,scope.family.id,policy);
  }else{
    const line=draft.lines.find(row=>row.dealerId===dealerId&&row.eventId===slot.eventId);
    const variant=line.variants.find(row=>row.id===variantId);
    if(!variant||variant.id===line.baselineVariantId||!scope.clips.some(row=>row.id===variant.videoGenerationId))fail('Välj en kopplad klippvariant i detta fack. Standardvarianten är fast.');
    Object.assign(variant,structuredClone(patch));
  }
  return validateProject(draft);
}


// Read-only authoring summary. It never treats the current project as a frozen room package.
export function studioClipUsage(project, inventory, dealerId, slot, videoId, variantId) {
  const event = catalogEvents(project).find(row => row.id === slot.eventId);
  const when = slot.game === 'roulette' ? slot.description : event?.description || slot.description || slot.title;
  const result = (configured, rules) => ({ configured, when, rules });
  if (!videoId) return result(false, [slot.planned ? 'Ingen tagning eller sparad klippregel i detta fack.' : 'Välj en tagning för att se dess körregel.']);
  if (!clipsForSlot(inventory,dealerId,slot).some(row => row.id === videoId)) return result(false, ['Tagningen är inte tillgänglig i denna situation.']);
  if (slot.game === 'roulette') {
    const configured = configuredClipIds(project,dealerId,slot,variantId,inventory).includes(videoId);
    if (!configured) return result(false, [slot.localOnly ? 'Lokal referens, ingen spelkoppling.' : 'Vald för prov; inte kopplad i projektutkastet.']);
    return result(true, [slot.eventId === 'roulette.wheel-start' ? 'Startfilm efter serverns sparade kvitto; filmens kalibrering styr kulsläppet.'
      : slot.situation === 'breathing' ? 'Grundloop medan roulette väntar.' : 'Glasögonvariant i grundloopen; inget tidsintervall är sparat i denna koppling.']);
  }
  // Dealer kommer in / går ut before the project adopted the slot: the clip is uploaded, the line does not
  // exist yet (ensureSeedEvent adds it with the first binding). Unbound, no error.
  if (isSceneTransitionEvent(slot.eventId) && !project.lines.some(row => row.dealerId === dealerId && row.eventId === slot.eventId))
    return result(false, ['Vald för prov; inte kopplad i projektutkastet. Ett tomt fack spärrar varken spel eller publicering.']);
  let scope;
  try { scope = studioPolicyContext(project,inventory,dealerId,slot); }
  catch { return result(false, ['Körregeln kunde inte läsas för denna exakta situation.']); }
  const conditions = ids => ids.map(id => {
    const trigger = project.triggers.find(row => row.id === id);
    if (!trigger) return `Saknat villkor: ${id}`;
    const chatSource=CHAT_CLIP_SOURCES.find(row=>row.path===trigger.path);
    if(chatSource)return `${chatSource.label} · innehåller frasen ”${trigger.value}”`;
    const label = allowedPathDescriptors.find(row => row.path === trigger.path)?.label || trigger.path;
    const op = {eq:'är',ne:'är inte',gt:'över',gte:'minst',lt:'under',lte:'högst',includes:'innehåller',all_eq:'alla är',in:'är något av',exists:'finns'}[trigger.op] || trigger.op;
    const value = item => typeof item === 'boolean' ? item ? 'ja' : 'nej' : item === null ? 'tomt' : String(item);
    return `${label} ${op} ${Array.isArray(trigger.value) ? trigger.value.map(value).join(', ') : value(trigger.value)}`;
  });
  if (scope.kind === 'idle' && scope.policy) {
    const base = scope.policy.base.find(row => row.videoId === videoId);
    if (base) return result(true, [`Grundloop · ${base.weight} % av basurvalet · ${(base.durationMs/1000).toLocaleString('sv-SE')} s.`]);
    const variation = scope.policy.variants.find(row => row.videoId === videoId);
    if (!variation) return result(false, ['Tagningen finns i biblioteket men ingår inte i grundloopens schema.']);
    if (variation.use === 'automatic' && variation.automatic) {
      const a = variation.automatic;
      return result(true, [`Automatisk variation: i snitt var ${a.averageEveryMs/1000} s, variation ±${a.jitterMs/1000} s.`, `Minsta paus ${a.cooldownMs/1000} s; högst ${a.maxPerMinute} starter/minut. Spelhändelser kan skjuta upp starten.`]);
    }
    if (variation.use === 'manual') return result(true, ['Endast manuellt prov; startar inte automatiskt.']);
    const description = variation.description?.trim() ? [`Beskrivning för OpenClaw: ${variation.description.trim()}`] : [];
    if (variation.use === 'rotation') return result(true, ['Ingår i vilosekvensen.', ...description]);
    if (variation.use === 'openclaw') {
      const bindings=scope.line.variants.filter(row=>row.videoGenerationId===videoId);
      const hasPhrase=bindings.some(row=>row.triggerIds.some(id=>isChatClipPath(project.triggers.find(trigger=>trigger.id===id)?.path)));
      const phraseRules=!hasPhrase?[]:bindings.length!==1?['Flera klippbindningar: frasstyrt OpenClaw-val är inte tillgängligt.']
        :[`Alla sparade villkor: ${conditions(bindings[0].triggerIds).join('; ')}. Prioritet ${bindings[0].priority}.`];
      return result(true, [`OpenClaw kan föreslå klippet vid chatt, tur eller resultat när scenens vila står på OpenClaw.${scope.policy.rotation ? ' Det ingår också i vilosekvensen.' : ''}`, ...description, ...phraseRules]);
    }
    const definitions = scope.line.variants.filter(row => row.videoGenerationId === videoId && selectionFor(row).rules && row.triggerIds.length);
    return result(true, definitions.length ? definitions.map(row => `Sparade villkor (alla): ${conditions(row.triggerIds).join('; ')}.${row.triggerIds.every(id=>project.triggers.find(trigger=>trigger.id===id)?.path.startsWith('event.'))?' Händelseregel vid utdelning, vändning, tur eller resultat; kräver publicerat regelläge.':' Grundloopens speltrigger stöder endast händelsevillkor; denna kombination är inte ansluten.'}`)
      : ['Regelurval valt, men inga kopplade händelsevillkor finns för tagningen.']);
  }
  const policies = scope.family ? project.mediaPolicy?.find(row => row.familyId === scope.family.id)?.variants ?? [] : [];
  const familyPolicy = policies.find(row => row.videoId === videoId);
  const configured = scope.family ? configuredClipIds(project,dealerId,slot,variantId,inventory).includes(videoId) || Boolean(familyPolicy)
    : scope.line.variants.some(row=>row.videoGenerationId===videoId);
  if (!configured) return result(false, ['Vald för prov; inte kopplad i projektutkastet.']);
  if (slot.eventId === 'transition.shoe') return result(true, ['Det publicerade standardklippet används i filmsekvenser med känd poskedja när rörelsen behövs. Sparade alternativ väljs inte automatiskt.']);
  if (isSceneTransitionEvent(slot.eventId)) return result(true, ['Spelas i helbild över hela scenen när dealern kommer in eller går ut: ingen dealerplan, autoScale eller klippassning.', 'Spelkopplingen som startar klippet är ännu inte ansluten. Ett tomt fack spärrar varken spel eller publicering.']);
  const exactVariant=scope.line.variants.find(row=>row.id===variantId&&row.videoGenerationId===videoId);
  const standard = scope.family ? scope.family.standardIds[0] === videoId
    : (!exactVariant||exactVariant.id===scope.line.baselineVariantId) && (slot.sourceType==='speak'?currentClipId(project,dealerId,slot,scope.line.baselineVariantId,inventory):scope.line.variants.find(row=>row.id===scope.line.baselineVariantId)?.videoGenerationId) === videoId;
  if (standard) return result(true, ['Standard/reserv när situationen inträffar.']);
  const variant = familyPolicy ?? exactVariant
    ?? scope.line.variants.find(row => row.videoGenerationId === videoId);
  if (!variant) return result(true, ['Ingen separat urvalsregel är sparad för tagningen.']);
  const selection = selectionFor(variant), rules = [];
  if (selection.rules) rules.push(variant.triggerIds.length ? `Regelurval, alla villkor: ${conditions(variant.triggerIds).join('; ')}.` : 'Regelurval utan extra villkor.');
  if (selection.random) rules.push('Tillåten i slumpurval.');
  if (selection.model) rules.push('OpenClaw-urval tillåtet i utkastet; faktisk triggeranslutning är inte verifierad i denna vy.');
  if(!selection.rules&&variant.triggerIds.some(id=>isChatClipPath(project.triggers.find(trigger=>trigger.id===id)?.path)))
    rules.push(`Sparade villkor (alla): ${conditions(variant.triggerIds).join('; ')}.`);
  if (!Object.values(selection).some(Boolean)) rules.push('Endast manuellt prov; inget automatiskt urval är aktiverat.');
  else rules.push(`Prioritet ${variant.priority}. Spelbordets publicerade automatikläge avgör vilket urval som används.`);
  return result(true, rules);
}
