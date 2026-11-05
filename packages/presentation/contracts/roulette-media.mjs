import {catalogEvents} from './seed-events.mjs';
// Intake vocabulary only. These slots cannot become blackjack runtime events
// or activate a published room merely because a file was registered.
export const ROULETTE_MEDIA_EVENTS = Object.freeze([
  {id:'roulette.reference',label:'Roulette · VILA-bild',sourceType:'idle',situations:['VILA']},
  {id:'roulette.idle',label:'Roulette · vila',sourceType:'idle',situations:['breathing','glasses-clean']},
  {id:'roulette.wheel-start',label:'Roulette · hjulstart',sourceType:'transition',situations:['wheel-start']},
]);
export const rouletteMediaEvent = id => ROULETTE_MEDIA_EVENTS.find(event=>event.id===id);
// Poses only roulette uses (VILA is shared with blackjack's hand chain).
const ROULETTE_ONLY_POSES = Object.freeze(['WHEEL','unverified']);
// The project's events plus the deferred seed slots it does not carry yet (transition.scene), then roulette intake.
export function dealerMediaEvents(project) {
  const events=catalogEvents(project);
  return [...events,...ROULETTE_MEDIA_EVENTS.filter(event=>!events.some(row=>row.id===event.id))];
}
export function rouletteMediaDefaults(eventId,situation) {
  return {game:'roulette',action:eventId==='roulette.reference'?'reference':situation,
    startPose:eventId==='roulette.reference'?'VILA':'unverified',endPose:eventId==='roulette.reference'?'VILA':'unverified'};
}
export function validateRouletteMedia(input) {
  const event=rouletteMediaEvent(input.eventId);
  if(!event) {
    // Blackjack action clips may declare a VILA/REDO hand pose chain; that is
    // validated by video-intake (validateClipPoses), which also refuses any pose
    // on Dealer kommer in / går ut (v46). Only roulette's own vocabulary is
    // refused here as roulette's: game/action and the WHEEL/unverified poses.
    // Another unknown pose (an exporter's "TOM" on an entrance clip) is no
    // roulette pose and gets video-intake's own message.
    if(['game','action'].some(key=>input[key]!==undefined)||[input.startPose,input.endPose].some(pose=>ROULETTE_ONLY_POSES.includes(pose)))throw Error('Roulettens poser och handlingar får inte användas i blackjackfack.');
    return;
  }
  const expected=rouletteMediaDefaults(input.eventId,input.situation);
  if(input.game!==expected.game||input.action!==expected.action||!event.situations.includes(input.situation)
    ||!['VILA','WHEEL','unverified'].includes(input.startPose)||!['VILA','WHEEL','unverified'].includes(input.endPose)
    ||(input.mediaType==='image')!==(input.eventId==='roulette.reference')
    ||input.mediaType==='audio'||input.familyId)throw Error('Välj roulettens exakta handling och ange start-/slutpose. VILA-bilden har ett eget referensfack.');
  if(input.eventId==='roulette.reference'&&(input.startPose!=='VILA'||input.endPose!=='VILA'))throw Error('VILA-referensen ska ange VILA i båda posefälten.');
}
