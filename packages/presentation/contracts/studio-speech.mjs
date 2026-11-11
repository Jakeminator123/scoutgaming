import { normalizeRecordedSpeech, RECORDED_SPEECH_AUTO_REVIEWER, recordedSpeechForVideo, recordedSpeechIdentity, recordedSpeechSourceVerified } from '../../../packages/presentation/contracts/recorded-speech.mjs';
import { SPEECH_LINES } from '../../../packages/presentation/contracts/speech-lines.mjs';
import { normalizeDealerSpeechProfile, validateDealerSpeechReference } from '../../../packages/presentation/contracts/dealer-speech-profile.mjs';
import { BUDGET_LINE_ID } from '../../../packages/presentation/contracts/budget-line.mjs';

const labels = {greeting:'Välkommen',placebets:'Lägg insatser',goodluck:'Lycka till',insurance:'Försäkring',peek:'Kontrollera handen',blackjack:'Blackjack',bust:'Över 21',dealerbust:'Dealern över 21',win:'Vinst',lose:'Förlust',push:'Lika',dealerblackjack:'Dealerns blackjack',sidebet:'Sidospel',chatter1:'Småprat 1',chatter2:'Småprat 2',farewell:'Tack för spelet',double:'Dubbling',[BUDGET_LINE_ID]:'Smet slut'};
const speechLines=Object.freeze([...Object.keys(SPEECH_LINES),BUDGET_LINE_ID].map(id=>Object.freeze({id,label:labels[id]})));
const neutralLineIds=Object.freeze(['placebets','goodluck','chatter2','farewell']);
export function applyStudioSpeechProfile(project,inventory,dealerId,input) {
  if(!project.dealers.some(row=>row.id===dealerId))throw Error('studio_speech_dealer_missing');
  const speechProfile=normalizeDealerSpeechProfile(input);
  if(speechProfile.reference)validateDealerSpeechReference(speechProfile,inventory.videos.find(row=>row.id===speechProfile.reference.videoId),dealerId);
  return {...project,dealers:project.dealers.map(row=>row.id===dealerId?{...row,speechProfile}:row)};
}
export function studioSpeechMediaUrl(value) {
  // Protected application routes only; never provider URLs or credentials.
  if(typeof value!=='string'||!/^\/(?:admin-app\/)?api\/(?:videos\/[A-Za-z0-9._:-]+|replies\/[a-f0-9-]+\/(?:audio|video)(?:\?dealer=[a-z][a-z0-9-]*)?)$/.test(value))return null;
  return value;
}

// Registry rows are recordings, not generation templates or voice presets.
// Keep broken/unreviewed files visible; never infer acceptance from a label.
export function studioRecordedSpeech(project,inventory,dealerId,game='blackjack') {
  if(!['blackjack','roulette'].includes(game))throw Error('studio_speech_game_invalid');
  return inventory.videos.filter(video=>{
    const metadata=video.classification;
    return metadata?.dealerId===dealerId&&!metadata.archived&&!video.archived&&(!video.dealer||video.dealer===dealerId)&&metadata.mediaType!=='image'
      &&(metadata.kind==='speech'||metadata.recordedSpeech)
      &&(game==='roulette'?metadata.game==='roulette':metadata.game!=='roulette');
  }).map(video=>{
    const metadata=video.classification,declared=metadata.recordedSpeech;
    // A silent gesture (v45) has no speech to review; it is not a take missing its receipt. A missing or
    // broken gesture file still reads as unavailable, never as a harmless gesture.
    const gestureUnavailable=video.available===false||video.integrity==='unavailable';
    let speech=null,review=metadata.silentGesture===true&&!declared?gestureUnavailable?'unavailable':'silent-gesture':'missing-proof';
    if(declared)try{
      speech=normalizeRecordedSpeech(declared,{dealerId,lineId:metadata.situation,videoSha256:video.sha256});
      review=speech.review.status==='rejected'?'rejected':recordedSpeechSourceVerified(speech)&&speech.review.status==='approved'
        ?recordedSpeechForVideo(video,{dealerId,lineId:speech.lineId,language:speech.language})?'approved':video.available===false?'unavailable':'invalid-proof':'pending';
    }catch{review='invalid-proof';}
    const url=studioSpeechMediaUrl(video.previewUrl),audio=metadata.mediaType==='audio'||video.contentType?.startsWith('audio/');
    // Imported takes without a receipt carry language and take only in the
    // import note; that is display grouping, never a review identity.
    const notes=typeof metadata.notes==='string'?metadata.notes:'',declaredLanguage=typeof declared?.language==='string'?declared.language:'';
    const notedLanguage=declaredLanguage?'':notes.match(notedLanguagePattern)?.[1]??'',notedTake=notes.match(notedTakePattern)?.[1];
    return {id:video.id,label:project.clipLabels?.[video.id]??video.label,situation:metadata.situation,
      lineLabel:speechLines.find(row=>row.id===metadata.situation)?.label??metadata.situation,
      exactText:typeof declared?.exactText==='string'?declared.exactText:'',language:declaredLanguage||notedLanguage,languageNoted:Boolean(notedLanguage),
      take:takeNumber(declared?.takeId)??(notedTake?Number(notedTake):null)??takeNumber(metadata.label)??takeNumber(video.label),
      available:video.available===true&&video.integrity!=='unavailable'&&Boolean(url),url,audio:Boolean(audio),
      contentType:video.contentType??'',sha256:video.sha256??'',speech,review};
  }).sort((a,b)=>a.lineLabel.localeCompare(b.lineLabel,'sv')||a.label.localeCompare(b.label,'sv')||a.id.localeCompare(b.id));
}
const notedLanguagePattern=/(?:^|\s)Språk i (?:källan|filnamnet): ([a-z]{2,3})\./,notedTakePattern=/(?:^|\s)Tagning (\d{1,3}) enligt (?:källan|filnamnet)\./;
function takeNumber(value){const match=typeof value==='string'?value.match(/(?:^|[_\-\s])(\d{1,3})(?:\.[a-z0-9]{2,4})?$/i):null;return match?Number(match[1]):null;}
// The round's own lines in play order; equals NATIVE_ROOM_SPEECH_SLOTS as a set.
const blackjackGameLineIds=Object.freeze(['placebets','goodluck','blackjack','dealerblackjack','dealerbust','double','insurance','lose','push','win']);
export function studioRecordedSpeechGameLineIds(game='blackjack'){
  if(!['blackjack','roulette'].includes(game))throw Error('studio_speech_game_invalid');
  return game==='roulette'?[...neutralLineIds]:[...blackjackGameLineIds];
}
// One row per replikplats: the game's lines always (gaps stay visible), other
// catalogue lines only when files exist. Svenska and English are always offered;
// the highest take number is first. Unmappable files stay under `other`.
export function studioRecordedSpeechGroups(rows,game='blackjack'){
  const base=studioRecordedSpeechGameLineIds(game),order=[...base,...speechLines.map(row=>row.id).filter(id=>!base.includes(id))];
  const lines=order.map(id=>({id,label:labels[id],game:base.includes(id),languages:[{language:'sv',takes:[]},{language:'en',takes:[]}]})),other=[];
  for(const row of rows){
    const line=lines.find(item=>item.id===row.situation),language=row.language.split('-')[0];
    if(!line||!language){other.push(row);continue;}
    let group=line.languages.find(item=>item.language===language);
    if(!group)line.languages.push(group={language,takes:[]});
    group.takes.push(row);
  }
  const byLabel=(a,b)=>a.label.localeCompare(b.label,'sv')||a.id.localeCompare(b.id);
  for(const line of lines)for(const group of line.languages)group.takes.sort((a,b)=>(b.take??-1)-(a.take??-1)||byLabel(a,b));
  return {lines:lines.filter(line=>line.game||line.languages.some(group=>group.takes.length)),other:other.sort(byLabel)};
}
// Open a line on the take worth acting on, not merely the newest file: the
// talfack standard, else approved, else a receipt awaiting review, else the
// highest number. Takes arrive highest-first, so find() keeps that tie-break.
export function studioRecordedSpeechPreferredTake(takes,standardId=null){
  return takes.find(row=>standardId&&row.id===standardId)??takes.find(row=>row.available&&row.review==='approved')
    ??takes.find(row=>row.speech&&row.review==='pending')??takes[0];
}
const speechTime=at=>{const date=new Date(at);return Number.isFinite(date.getTime())?date.toLocaleString('sv-SE'):at;};
export function studioRecordedSpeechStatus(row,formatTime=speechTime){
  const review=row.speech?.review;
  if(row.review==='approved')return review.by===RECORDED_SPEECH_AUTO_REVIEWER?`Klar · godkänd automatiskt ${formatTime(review.at)}`:`Godkänd av ${review.by} · ${formatTime(review.at)}`;
  if(row.review==='rejected')return review?.by?`Underkänd av ${review.by} · ${formatTime(review.at)}`:'Underkänd';
  if(row.review==='pending')return 'Väntar på granskning';
  if(row.review==='missing-proof')return 'Saknar talkvitto';
  if(row.review==='silent-gesture')return 'Tyst gest · inget tal att granska';
  if(row.review==='unavailable')return 'Filen är otillgänglig';
  return 'Talkvittot matchar inte filen';
}
// A saved enabled profile is a configuration choice, not runtime acceptance.
export function studioGeneratedSpeechAvailable(project,dealerId){
  return project.dealers.find(row=>row.id===dealerId)?.speechProfile?.state==='enabled';
}
// Body for POST /admin-app/api/videos/speech-review. The client names only the
// exact take identity it played; the server rechecks it and stamps who and when.
export function studioRecordedSpeechReviewRequest(row,dealerId,verdict) {
  if(!row?.speech||!['approved','rejected',null].includes(verdict)||typeof row.sha256!=='string'||!/^[a-f0-9]{64}$/.test(row.sha256))throw Error('studio_speech_review_invalid');
  return {id:row.id,sha256:row.sha256,dealerId,lineId:row.speech.lineId,language:row.speech.language,expectedIdentity:recordedSpeechIdentity(row.speech),verdict};
}
