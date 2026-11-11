import {lifecycleMessage} from './dealers/dealer-bank-lifecycle.mjs';
import {cleanupSettled} from './pending-deletions.mjs';

// Ta bort (Jakobs beslut Q7, 2026-11-04): ett steg för dealer, material, scen, bolag, spelbord och klipp.
// Servern äger båda stegen: `delete-check` svarar med vad som påverkas (`affects`), vad som stoppar (`requires`),
// vad som aldrig raderas (`keeps`), om filerna raderas senare (`cleanupPending`) och en token över allt den läste;
// `delete` kräver samma token. Här finns bara förfrågningarna och texterna; inget ägarskap eller beroende räknas
// ut i klienten, och en tom lista här är aldrig ett tillstånd att radera.

const API='/admin-app/api/';
const hash=value=>typeof value==='string'&&/^[a-f0-9]{64}$/.test(value);
// A project revision, as the server writes it (document-contract.mjs validateRevision).
const revision=value=>typeof value==='string'&&/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,99}$/.test(value);
const text=value=>typeof value==='string'&&value.trim().length>0;
const list=value=>Array.isArray(value)?value:[];
const plural=(count,one,many)=>`${count} ${count===1?one:many}`;
const fail=(code,message=deletionMessage(code))=>{throw Object.assign(new Error(message),{code});};

// Krav som en ersättare löser. Allt annat i `requires` stoppar tills det är åtgärdat där det står.
export const REPLACEABLE_REQUIREMENTS=Object.freeze({dealer:'studio_dealer_replacement_required',composition:'composition_used_by_rooms'});

/** The exact request each kind's server check takes. `choice` is the replacement the dialog chose. */
export function deletionCheckRequest(kind,target,choice={}){
  if(kind==='dealer')return {path:API+'dealers/delete-check',body:{dealerId:target.dealerId,expectedRevision:target.expectedRevision,
    ...(choice.replacementDealerId?{replacementDealerId:choice.replacementDealerId}:{})}};
  if(kind==='material')return {path:API+'layer-assets/delete-check',body:{id:target.id,pathname:target.pathname,sha256:target.sha256,size:target.size,expectedRevision:target.expectedRevision}};
  if(kind==='clip')return {path:API+'videos/delete-check',body:{id:target.id,sha256:target.sha256,expectedRevision:target.expectedRevision}};
  if(kind==='composition'||kind==='operator'||kind==='room')return {path:API+'admin/resource-delete-check',body:{kind,id:target.id,
    ...(kind==='room'?{operatorId:target.operatorId}:{}),...(kind==='composition'&&choice.useStandard?{useStandard:true}:{})}};
  // Material sparat hos en dealer, och en rad i forge_dealers vars dealer inte finns: dealerns egen kontroll
  // (lib/dealers/dealer-studio-service.mjs, lib/dealers/dealer-remains.mjs), så att Ta bort allt prövar dem som ett kort gör.
  if(kind==='dealer-material')return {path:`${API}forge/${encodeURIComponent(target.dealerId)}/studio/materials/${encodeURIComponent(target.materialId)}/delete-check`,body:{}};
  if(kind==='dealer-profile')return {path:`${API}forge/${encodeURIComponent(target.dealerId)}/studio/profile/delete-check`,body:{}};
  return fail('studio_invalid_request');
}
const DEALER_KINDS=new Set(['dealer-material','dealer-profile']);
const targetId=(kind,target)=>kind==='dealer'||kind==='dealer-profile'?target.dealerId:kind==='dealer-material'?target.materialId:target.id;

/** The token the check bound itself to. A clip is bound by its revision and hash; an old trash dealer has none. */
export function deletionToken(kind,check){
  if(kind==='material')return hash(check?.planHash)?check.planHash:null;
  if(kind==='clip')return null;
  return hash(check?.token)?check.token:null;
}
// An active dealer's delete needs the check's token; an old trash entry (`active: false`) is deleted without one.
const tokenRequired=(kind,target)=>kind==='material'||kind==='composition'||kind==='operator'||kind==='room'||DEALER_KINDS.has(kind)||kind==='dealer'&&target.active===true;

/** Bekräfta: the same request as the check plus its token. Never sent without the token the check gave. */
export function deletionApplyRequest(kind,target,check,choice={}){
  const request=deletionCheckRequest(kind,target,choice),token=deletionToken(kind,check);
  if(tokenRequired(kind,target)&&!token)fail('studio_deletion_check_required');
  const path=request.path.replace(/-check$/,'');
  if(kind==='dealer')return {path,body:{...request.body,...(target.active===true?{impactToken:token}:{})}};
  // The project revision the check read and its token binds, which can be newer than the page's (createDeletionClient).
  if(kind==='material')return {path,body:{...request.body,...(revision(check?.expectedRevision)?{expectedRevision:check.expectedRevision}:{}),planHash:token}};
  if(kind==='clip')return {path,body:request.body};
  return {path,body:{...request.body,token}};
}
/**
 * Dealerns egna svar ({requires: [{code, text}], archive, token}) i samma form som övriga kontroller, så att dialogen
 * och Ta bort allt läser dem som allt annat. Serverns text för varje krav följer med.
 */
function dealerCheck(kind,target,value){
  if(!value||typeof value!=='object'||!Array.isArray(value.requires)||!hash(value.token))fail('studio_deletion_response_invalid');
  const requires=value.requires.map(row=>({code:text(row?.code)?row.code:'studio_forge_reference_conflict',items:[],...(text(row?.text)?{text:row.text}:{})}));
  return {kind,id:targetId(kind,target),name:value.material?.label??target.dealerId,allowed:requires.length===0,requires,keeps:[],token:value.token,
    affects:{archive:list(value.archive).map(row=>({dealerId:target.dealerId,versionId:row?.versionId??null,name:row?.name??'',action:row?.action})),
      ...(kind==='dealer-profile'?{saved:{materials:Number(value.materials)||0,versions:Number(value.versions)||0}}:{})}};
}

const items=value=>list(value).every(row=>row&&text(row.code)&&list(row.items).every(item=>item&&typeof item.id==='string'));
// The standard replacement names the rooms that get the standard and the locked games that keep their picture.
const replacementShape=value=>Boolean(value&&Array.isArray(value.rooms)&&value.rooms.every(room=>room&&typeof room.id==='string'&&typeof room.name==='string'
  &&typeof room.operatorId==='string')&&Number.isSafeInteger(value.retainedWindows)&&value.retainedWindows>=0);
const standardOf=(kind,choice)=>kind==='composition'&&choice?.useStandard===true;
export function validDeletionCheck(kind,target,value,choice={}){
  if(!value||typeof value!=='object'||typeof value.allowed!=='boolean'||!Array.isArray(value.requires)||!items(value.requires)||!Array.isArray(value.keeps))return false;
  if(value.id!==targetId(kind,target)||value.kind!==undefined&&value.kind!==kind)return false;
  if(value.allowed!==(value.requires.length===0))return false;
  if(kind==='material')return hash(value.planHash);
  if(DEALER_KINDS.has(kind))return hash(value.token);
  if(standardOf(kind,choice)&&!replacementShape(value.replacement))return false;
  if(kind==='composition'||kind==='operator'||kind==='room')return hash(value.token);
  return kind!=='dealer'||(target.active===true?hash(value.token)||value.requires.length>0:value.token===undefined||value.token===null);
}

export function validDeletionReceipt(kind,target,value,choice={}){
  if(!value||typeof value!=='object')return false;
  if(standardOf(kind,choice)&&!replacementShape(value.replacement))return false;
  if(kind==='dealer')return value.deleted?.id===target.dealerId&&Array.isArray(value.project?.dealers)
    &&!value.project.dealers.some(row=>row.id===target.dealerId)&&!list(value.project.dealerTrash).some(row=>row.dealer?.id===target.dealerId);
  if(kind==='material')return value.deleted===true&&value.id===target.id;
  if(DEALER_KINDS.has(kind))return value.removed===targetId(kind,target);
  if(kind==='clip')return Array.isArray(value.inventory?.videos)&&!value.inventory.videos.some(row=>row.id===target.id&&!row.deletion);
  return value.ok===true&&value.deleted?.kind===kind&&value.deleted.id===target.id;
}

const ERRORS={
  studio_conflict:'Uppgifterna har ändrats sedan kontrollen. Kontrollera igen innan du bekräftar.',
  studio_resource_delete_blocked:'Något stoppar fortfarande borttagningen. Kontrollera igen.',
  studio_delete_name_mismatch:'Namnet stämmer inte med det som ska tas bort.',
  studio_room_not_found:'Spelbordet finns inte längre. Läs om listan.',
  studio_operator_not_found:'Bolaget finns inte längre. Läs om listan.',
  studio_composition_not_found:'Scenen finns inte längre. Läs om listan.',
  studio_material_missing:'Materialet finns inte längre. Läs om biblioteket.',
  studio_media_missing:'Klippet finns inte längre. Läs om registret.',
  studio_dealer_missing:'Dealern finns inte längre. Läs om listan.',
  studio_operator_package_missing:'Bolaget har ingen publicering, så spelbordet kan inte tas bort här.',
  studio_scene_replacement_scope_conflict:'Bytet till standarden kan inte avgränsas säkert. Kontrollera standarden och de berörda spelborden.',
  studio_scene_replacement_material_incompatible:'Ett berört spelbord använder ett äldre materialformat som inte kan bytas till standarden här.',
  studio_presentation_runtime_update_required:'Spelmotorn behöver uppdateras innan något kan tas bort.',
  studio_deletion_check_required:'Kontrollen saknas eller har gått ut. Kontrollera igen.',
  studio_deletion_response_invalid:'Svaret kunde inte bekräftas. Läs om listan innan du fortsätter.',
  studio_request_rejected:'Inloggningen saknas eller har gått ut. Logga in igen.',
  studio_invalid_request:'Förfrågan kunde inte förstås av servern. Läs om sidan och försök igen.',
  studio_storage_unavailable:'Registret svarar inte just nu. Försök igen om en stund.',
  studio_media_delete_coverage_incomplete:'Servern kan inte kontrollera allt som kan peka på filerna, så borttagningen är spärrad.',
};
/** Server errors in plain words (R3): the code's own sentence, else what the status means. Never provider text. */
export function deletionMessage(code,status){
  if(typeof code==='string'&&Object.hasOwn(ERRORS,code))return ERRORS[code];
  // Ett stopp som kontrollen visar som krav (studio_material_published …) får samma mening när raderingen nekar.
  if(typeof code==='string'&&Object.hasOwn(REQUIREMENTS,code))return REQUIREMENTS[code].replace(/:$/,'.');
  if(typeof code==='string'&&code.startsWith('studio_')){
    const message=lifecycleMessage(code);
    if(message!==lifecycleMessage('studio_unknown_code'))return message;
  }
  if(status===401||status===403)return 'Bara Admin får ta bort. Logga in igen om inloggningen har gått ut.';
  if(status===404)return 'Det som skulle tas bort finns inte längre. Läs om listan.';
  if(status===409)return ERRORS.studio_conflict;
  // 423: something else held the registry longer than the server waits (studio_busy). Nothing was changed.
  if(status===423)return 'Något annat sparades samtidigt, så inget ändrades. Kontrollera igen.';
  if(status===429)return 'För många försök. Vänta en stund och försök igen.';
  if(status>=500)return 'Servern kunde inte svara just nu. Läs om listan och försök igen om en stund.';
  return 'Borttagningen kunde inte göras. Läs om listan och försök igen.';
}

const REQUIREMENTS={
  studio_dealer_replacement_required:'Publicerade spelbord som visar dealern behöver en ersättare:',
  composition_used_by_rooms:'Spelbord visar scenen och behöver en ersättare:',
  composition_used_by_archived_rooms:'Arkiverade spelbord pekar på scenen. Ta bort dem först under Arkiverade spelbord på bolagets sida:',
  composition_assigned:'Bolag har scenen bland sina scener. Bocka ur scenens dealer under bolagets Får använda och tryck Spara och publicera först:',
  composition_project_reference:'Standarden för nya spel eller något annat i projektet pekar på scenen. Välj en annan standard först.',
  room_standard_appearance:'Spelbordet är källan till standarden för nya spel. Välj ett annat spelbord som standard under bolagets Inställningar först.',
  operator_standard_appearance:'Ett av bolagets spelbord är källan till standarden för nya spel. Välj ett annat spelbord som standard först.',
  studio_media_published:'En publicering spelar klippet. Publicera bolaget utan klippet först.',
  studio_media_in_use:'Ett sparat val använder klippet. Koppla loss det i klippkartan och spara först.',
  studio_media_owned_elsewhere:'Samma fil används av en annan arbetsyta och kan inte tas bort härifrån.',
  studio_dealer_in_use:'En kategori, scen eller ett spelbord i en annan del av registret behöver dealern. Koppla loss det först.',
  studio_dealer_delete_pending:'Borttagningen av dealern pågår redan. Läs om listan.',
  studio_material_published:'Ett publicerat spelbord använder materialet. Byt det med Ersätt först:',
  studio_material_in_archived_scene:'En sparad scen i Arkivet kan inte släppa materialet:',
  studio_material_in_dealer_lobby:'En dealer visar filen i lobbyn. Ta bort dealern eller ge den en ny lobbybild först:',
  studio_material_table_paused:'Ett pausat spelbord har publicerade spelinställningar som inte får ändras medan det är pausat. Öppna eller ta bort spelbordet först:',
  studio_material_table_settings:'Ett spelbords publicerade spelinställningar kan inte följa med när bolaget publiceras igen utan materialet. Publicera spelbordets inställningar på nytt först:',
  studio_forge_profile_in_use:'Projektet eller ett spelbord pekar på något som är sparat i raden.',
};
export const requirementText=code=>REQUIREMENTS[code]??lifecycleMessage(code);

const KEEPS={journal:'journalen',ledger:'ledgern (saldon och spelomgångar)',publicationHistory:'publiceringshistoriken'};
const joined=values=>values.length<2?values.join(''):values.slice(0,-1).join(', ')+' och '+values.at(-1);
const ROOM_STATE={live:'öppet',pending:'pausat',archived:'arkiverat'};
const SUBJECT={dealer:'Dealern',material:'Materialet',composition:'Scenen',operator:'Bolaget',room:'Spelbordet',clip:'Klippet',
  'dealer-material':'Materialet','dealer-profile':'Det som är sparat för dealern'};
// A removed room or company gets a new version; for everything else the listed versions are history.
const VERSION_NOTE={room:'Bolaget publiceras igen utan spelbordet.',operator:''};

function roomLine(room,operators){
  const company=room.operatorId?operators.find(row=>row.id===room.operatorId)?.name??'':'';
  const state=ROOM_STATE[room.state];
  return [room.name,company,state,room.published?'publicerat':null].filter(Boolean).join(' · ');
}
function versionLine(row,operators){
  const company=operators.find(item=>item.id===row.operatorId)?.name??'bolaget';
  return Number.isSafeInteger(row.packageRevision)?`${company}, publicering ${row.packageRevision}`:company;
}

/** What the dialog shows for one check: consequences, requirements, what stays and when the files go.
 * `ready` is true only when the server allowed it and the check carries the token the delete needs. */
export function deletionView(kind,check,{choice={},target={}}={}){
  const affects=check?.affects??{},operators=list(affects.operators).filter(row=>row&&typeof row.id==='string');
  const rooms=list(check?.replacement?.rooms).length?check.replacement.rooms:list(affects.rooms);
  const sections=[];
  const add=(label,rows,note='')=>{const values=rows.filter(text);if(values.length)sections.push({label,items:values,note});};
  const roomNote=kind==='room'?'Spelbordet tas bort ur bolagets nästa publicering.'
    :kind==='operator'?'Bolaget stängs och får en sista publicering utan spelbord.'
    :kind==='dealer'?(choice.replacementDealerId?'Spelborden byter till den valda ersättaren.':'Spelborden fortsätter utan dealern.')
    :kind==='composition'?(choice.useStandard?'Spelborden får standarden för nya spel.':'')
    :list(affects.republish).length?'Spelborden visar samma sak som förut; materialet försvinner bara ur deras val.'
    :'Spelborden visar ett tillåtet reservval eller ett tomt lager tills ett nytt val publiceras.';
  add('Spelbord',rooms.map(room=>roomLine(room,operators)),rooms.length?roomNote:'');
  if(kind!=='operator')add('Bolag',operators.map(row=>row.name+(row.deleted?' (borttaget)':'')));
  // Material som bara är ett tillåtet val: bolaget publiceras igen utan det, i samma steg (lib/layer-asset-deletion.mjs).
  add('Publiceras igen',list(affects.republish).map(row=>row.name??row.operatorId),'Bolaget publiceras igen utan materialet bland valen.');
  const versions=list(affects.versions).map(row=>versionLine(row,operators));
  add('Publiceringar',versions,VERSION_NOTE[kind]??'Publiceringarna är historik och ändras inte.');
  add('Scener',list(affects.compositions).map(row=>row.name),kind==='dealer'?'Scenerna tas bort tillsammans med dealern.':'');
  // Arkivet: de sparade scenerna som pekar på materialet tas bort med det, eller behålls utan det; ett bords
  // dealermaterial som bara bär dess uppmätta plats går med bordet (materialId).
  const archive=(action,materials=false)=>list(affects.archive).filter(row=>row&&row.action===action&&Boolean(row.materialId)===materials&&text(row.name))
    .map(row=>`${row.name} (${row.dealerName??row.dealerId})`);
  add('Sparade scener i Arkivet',archive('remove'),'Tas bort tillsammans med materialet.');
  add('Dealernas sparade material',archive('remove',true),'Bär bara bordets uppmätta plats och tas bort med bordet.');
  add('Sparade scener som blir kvar',archive('strip'),'Blir kvar utan materialet, eftersom de bär Standardbordets uppmätta plats.');
  if(kind==='clip'){add('Klippval',list(affects.lines).map(row=>row.name));add('Urvalsregler',list(affects.families).map(row=>row.name));}
  if(kind==='dealer'&&Number.isSafeInteger(affects.clips)&&affects.clips)add('Klipp',[plural(affects.clips,'klipp','klipp')+' tas bort med dealern']);
  // Det som är dealerns följer med (lib/dealers/dealer-remains.mjs): lobbymedia och det som är sparat hos dealern.
  if(kind==='dealer')add('Lobbymedia',list(affects.lobbyMedia).map(row=>row?.name),'Tas bort med dealern. Filerna raderas när inget annat pekar på dem.');
  if((kind==='dealer'||kind==='dealer-profile')&&affects.saved){
    const saved=affects.saved,rows=[saved.materials?plural(saved.materials,'dealermaterial','dealermaterial'):'',saved.versions?plural(saved.versions,'sparad scen','sparade scener'):''].filter(Boolean);
    add('Sparat hos dealern',rows.length?rows:['Dealerns inställningar'],kind==='dealer'?'Tas bort med dealern.':'Dealern finns inte längre; raden töms.');
  }
  if(kind==='operator'){
    const rows=[];
    if(Number.isSafeInteger(affects.publishedVersions))rows.push(plural(affects.publishedVersions,'publicering','publiceringar'));
    if(Number.isSafeInteger(affects.players))rows.push(plural(affects.players,'spelare','spelare')+' med saldo och historik');
    if(list(affects.apiKeys).length)rows.push(plural(affects.apiKeys.length,'API-nyckel','API-nycklar')+': '+affects.apiKeys.map(row=>row.name).join(', '));
    if(Number.isSafeInteger(affects.materials)&&affects.materials>0)rows.push(plural(affects.materials,'eget material','egna material'));
    add('Finns kvar som historik',rows,'Bolagsraden, publiceringarna, spelarna och nycklarna raderas inte; id och adress återanvänds aldrig.');
  }
  // Dealerns egna kontroller säger själva varför (dealerCheck nedan); övriga krav har sin mening här.
  const requires=list(check?.requires).map(row=>({code:row.code,text:DEALER_KINDS.has(kind)&&text(row.text)?row.text:requirementText(row.code),items:list(row.items).map(item=>item.name??item.id),
    replaceable:REPLACEABLE_REQUIREMENTS[kind]===row.code,unavailable:typeof row.replacementsUnavailable==='string'?lifecycleMessage(row.replacementsUnavailable):''}));
  const keeps=list(check?.keeps).map(code=>KEEPS[code]).filter(Boolean);
  const replaceable=requires.some(row=>row.replaceable)||Boolean(kind==='dealer'&&choice.replacementDealerId)||Boolean(kind==='composition'&&choice.useStandard);
  const replacement=kind==='dealer'&&replaceable?{kind:'dealer',chosen:choice.replacementDealerId??'',
    options:list(check?.replacements).map(row=>({id:row.id,label:row.label,compatible:row.compatible===true,reason:list(row.blockers).map(lifecycleMessage).join(' ')}))}
    :kind==='composition'&&replaceable?{kind:'standard',chosen:Boolean(choice.useStandard),available:check?.replacementAvailable!==false,
      retainedWindows:Number.isSafeInteger(check?.replacement?.retainedWindows)?check.replacement.retainedWindows:null}:null;
  const coverage=affects.coverage==='incomplete'?'Kontrollen kunde inte läsa allt som kan peka hit. Listan ovan kan vara ofullständig.':'';
  const cleanupPending=check?.cleanupPending===true;
  const token=deletionToken(kind,check);
  const ready=Boolean(check&&check.allowed===true&&requires.length===0&&(!tokenRequired(kind,target)||token));
  const subject=SUBJECT[kind]??'Objektet';
  const summary=!check?'':ready?`${subject} tas bort när du bekräftar. Det går inte att ångra.`
    :replaceable?'Välj en ersättare innan du bekräftar.':`${subject} kan inte tas bort ännu.`;
  return {name:check?.name??'',summary,sections,requires,keeps,keepsText:keeps.length?`Raderas aldrig: ${joined(keeps)}.`:'',cleanupPending,
    cleanupText:cleanupPending?'Filerna raderas senare, när inget annat längre pekar på dem.':'',coverage,replacement,ready};
}

/** The status line after a confirmed delete. The files' own cleanup is reported when the check or receipt says so. */
export function deletionNotice(name,receipt,check){
  const later=receipt?.cleanupPending===true||check?.cleanupPending===true;
  return `${name} har tagits bort.${later?' Filerna raderas senare, när inget annat pekar på dem.':''}`;
}

async function post(fetchImpl,path,body){
  const response=await fetchImpl(path,{method:'POST',credentials:'same-origin',cache:'no-store',redirect:'error',
    headers:{'Content-Type':'application/json',accept:'application/json'},body:JSON.stringify(body)});
  const value=await response.json().catch(()=>null);
  if(!response.ok){
    const code=typeof value?.code==='string'?value.code:typeof value?.error==='string'&&value.error.startsWith('studio_')?value.error:null;
    // Dealerns adress svarar med en läsbar mening (lib/dealers/dealer-forge-api.mjs); den säger mer än koden.
    const message=typeof code==='string'&&code.startsWith('studio_forge_')&&text(value?.message)?value.message:deletionMessage(code,response.status);
    throw Object.assign(new Error(message),{code:code??'studio_deletion_failed',statusCode:response.status});
  }
  if(!value||typeof value!=='object')fail('studio_deletion_response_invalid');
  return value;
}

/** The project's revision now: the same read as Ersätt and Ta bort valda (GET /api/project). */
async function projectRevision(fetchImpl){
  const response=await fetchImpl(API+'project',{method:'GET',credentials:'same-origin',cache:'no-store',redirect:'error',headers:{accept:'application/json'}});
  const value=await response.json().catch(()=>null);
  if(!response.ok||!revision(value?.project?.revision))fail('studio_conflict');
  return value.project.revision;
}

/** One check and one delete per dialog. The delete repeats the check's request with its token; a lost answer is
 * reconciled by reading the list again, never by repeating the delete. Both wait for a cleanup run this tab has going
 * (pending-deletions.mjs): Ta bort goes first, and a run that finishes a file in between would change the revision.
 * A material's check binds the project's revision. The page's can be older (a cleanup run or an earlier Ta bort raised
 * it): then the check reads the current revision and runs once more, so a new check and the next card are never
 * refused only because the page is old. The delete sends the revision that check read. */
export function createDeletionClient({fetchImpl=(input,init)=>fetch(input,init),currentRevision=()=>projectRevision(fetchImpl)}={}){
  return {
    async check(kind,target,choice={}){
      await cleanupSettled();
      const send=subject=>{const request=deletionCheckRequest(kind,subject,choice);return post(fetchImpl,request.path,request.body);};
      let value;
      try{value=await send(target);}
      catch(error){
        if(kind!=='material'||error?.code!=='studio_conflict')throw error;
        const latest=await currentRevision();
        if(latest===target.expectedRevision)throw error;
        value=await send({...target,expectedRevision:latest});
      }
      if(DEALER_KINDS.has(kind))value=dealerCheck(kind,target,value);
      if(!validDeletionCheck(kind,target,value,choice))fail('studio_deletion_response_invalid');
      return value;
    },
    async remove(kind,target,check,choice={}){
      if(!validDeletionCheck(kind,target,check,choice)||!check.allowed)fail('studio_deletion_check_required');
      await cleanupSettled();
      const request=deletionApplyRequest(kind,target,check,choice);
      const value=await post(fetchImpl,request.path,request.body);
      if(!validDeletionReceipt(kind,target,value,choice))fail('studio_deletion_response_invalid');
      return value;
    },
  };
}
