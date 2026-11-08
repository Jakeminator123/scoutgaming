import test from 'node:test';
import assert from 'node:assert/strict';
import * as release from './room-release.mjs';
import * as blockers from './blocker-view.mjs';

const {readRoomRelease,publishRoomRelease,roomReleaseBody,roomReleaseButton,roomReleaseCanPublish,roomReleaseErrorMessage,roomReleaseBlocker,roomReleaseAreas,roomReleaseReceiptText}=release;
const token='a'.repeat(64);
const preview=(patch={})=>({ok:true,operatorId:'north',roomId:'north-a',
  revisions:{package:7,project:'p-1',administration:'a-1',configVersion:null,roomGameConfigDraft:'d-1',brandingDraft:null},
  gameConfig:{language:'sv',limitPreset:'prive'},live:null,candidate:{dealerId:'dragan'},
  changes:[{area:'settings',before:null,after:{language:'sv',limitPreset:'prive'}}],changed:true,
  affectedRooms:[{id:'north-b',name:'Norr B',bound:true,rebinds:false}],ready:true,blockers:[],previewToken:token,...patch});
const receipt=(patch={})=>({ok:true,operatorId:'north',roomId:'north-a',previousPackageRevision:7,packageRevision:8,package_revision:8,
  configVersion:'room-config-1',gameConfig:{language:'sv',limitPreset:'prive'},administrationRevision:'a-2',publishedAt:'2026-10-27T20:14:00.000Z',
  actor:'jakob',changes:[],...patch});
function recorder(responses) {
  const calls=[];
  const fetchImpl=async(url,init)=>{calls.push({url:String(url),init});const next=responses.shift();if(next instanceof Error)throw next;
    return {ok:next.status>=200&&next.status<300,status:next.status,json:async()=>next.body};};
  return {calls,fetchImpl};
}

test('the preview is a GET of room-release with exactly operatorId and roomId and must name the same room',async()=>{
  const {calls,fetchImpl}=recorder([{status:200,body:preview()},{status:200,body:preview({roomId:'north-b'})}]);
  const read=await readRoomRelease({operatorId:'north',roomId:'north-a',fetchImpl});
  assert.equal(read.ok,true);assert.equal(read.preview.previewToken,token);
  const url=new URL(calls[0].url,'https://x.test');
  assert.match(url.pathname,/\/api\/admin\/room-release$/);
  assert.deepEqual([...url.searchParams.keys()].sort(),['operatorId','roomId']);
  assert.equal(calls[0].init.method,'GET');assert.equal(calls[0].init.credentials,'same-origin');
  const other=await readRoomRelease({operatorId:'north',roomId:'north-a',fetchImpl});
  assert.equal(other.ok,false,'a preview for another room is never shown');
});

test('publish sends the preview token and every expected revision once, and verifies the receipt',async()=>{
  const view=preview();
  assert.deepEqual(roomReleaseBody(view),{action:'publish-room',operatorId:'north',roomId:'north-a',gameConfig:{language:'sv',limitPreset:'prive'},
    expectedPackageRevision:7,expectedProjectRevision:'p-1',expectedAdministrationRevision:'a-1',previewToken:token});
  const {calls,fetchImpl}=recorder([{status:200,body:receipt()}]);
  const result=await publishRoomRelease({preview:view,fetchImpl});
  assert.equal(result.ok,true);assert.equal(calls.length,1);
  assert.match(calls[0].url,/\/api\/admin\/operator-package$/);assert.equal(calls[0].init.method,'POST');
  assert.deepEqual(JSON.parse(calls[0].init.body),roomReleaseBody(view));
  assert.match(roomReleaseReceiptText(result.receipt),/^Publicerat · version 8 · 27 okt\S* 21:14 · av jakob$/);
  for(const wrong of [receipt({packageRevision:9,package_revision:9}),receipt({roomId:'north-b'}),receipt({previousPackageRevision:6}),receipt({configVersion:''})]){
    const mismatch=await publishRoomRelease({preview:view,fetchImpl:recorder([{status:200,body:wrong}]).fetchImpl});
    assert.equal(mismatch.ok,false);assert.match(mismatch.error,/kvittot kunde inte bekräftas/);
  }
});

test('the error contract becomes plain Swedish per code, and a failure is never retried automatically',async()=>{
  const cases=[
    [409,{error:'studio_release_preview_stale',code:'studio_release_preview_stale'},'Någon annan sparade just. Läs in igen.'],
    [409,{error:'studio_conflict',code:'studio_conflict',step:'package'},/Bolagets publicering har ändrats.*Inget publicerades.*Läs in igen/],
    [409,{error:'studio_conflict',code:'studio_conflict',step:'room_config_head'},/Spelinställningarna har publicerats från ett annat håll/],
    [409,{error:'studio_room_choices_draft_pending',code:'studio_room_choices_draft_pending'},/opublicerat utkast för materialval/],
    [422,{error:'studio_room_game_material_unavailable',code:'studio_room_game_material_unavailable',materialReason:'native_material_take_unrecognized'},/En replik saknar godkänt tal.*Inget publicerades/],
    [422,{error:'studio_release_invalid',code:'studio_release_invalid',reason:'studio_release_unchanged'},'Inget skiljer sig från den publicerade versionen.'],
    [404,{error:'studio_room_not_found',code:'studio_room_not_found'},/inte öppet hos bolaget/],
    [503,{error:'studio_room_config_storage_missing',code:'studio_room_config_storage_missing'},/saknar lagringen för spelinställningar/],
    [503,{error:'studio_presentation_runtime_update_required',code:'studio_presentation_runtime_update_required'},/Spelmotorn behöver uppdateras/],
    [503,{error:'studio_media_registry_unavailable',code:'studio_media_registry_unavailable'},/Medieregistret svarar inte/],
    [413,{error:'studio_presentation_package_too_large',code:'studio_presentation_package_too_large',details:{size:30812,limit:30720,measure:'compressed'}},
      'Den publicerade versionen blir för stor: 30\u00a0812 av högst 30\u00a0720 tecken. Minska miljöernas innehåll eller bolagets urval av miljöer. Inget publicerades.'],
    [403,{error:'studio_forbidden'},/saknar behörighet/],
  ];
  for(const [status,body,text] of cases){
    const {calls,fetchImpl}=recorder([{status,body},{status:200,body:receipt()}]);
    const result=await publishRoomRelease({preview:preview(),fetchImpl});
    assert.equal(result.ok,false);assert.equal(result.status,status);
    if(typeof text==='string')assert.equal(result.error,text);else assert.match(result.error,text);
    assert.equal(calls.length,1,'one request per click, no automatic retry');
    assert.doesNotMatch(result.error,/studio_/,'a known code is never shown raw');
  }
  const {calls,fetchImpl}=recorder([new TypeError('network'),{status:200,body:receipt()}]);
  const lost=await publishRoomRelease({preview:preview(),fetchImpl});
  assert.equal(lost.ok,false);assert.match(lost.error,/Läs in igen för att se om publiceringen gick igenom/);assert.equal(calls.length,1);
  assert.equal(roomReleaseErrorMessage({status:409,code:'studio_conflict',step:'media'}),'Ett klipp har ändrats medan publiceringen förbereddes. Inget publicerades. Läs in igen.');
  // Storleken följer med felet för skript och som hinder i förhandsvisningen.
  const {fetchImpl:tooLarge}=recorder([{status:413,body:{error:'studio_presentation_package_too_large',code:'studio_presentation_package_too_large',details:{size:9,limit:8,measure:'branding'}}}]);
  assert.deepEqual((await publishRoomRelease({preview:preview(),fetchImpl:tooLarge})).details,{size:9,limit:8,measure:'branding'});
  assert.match(roomReleaseBlocker({area:'package',code:'studio_presentation_package_too_large',details:{size:30812,limit:30720,measure:'compressed'}},{roomId:'north-a'}).text,/30\u00a0812 av högst 30\u00a0720 tecken/);
});

// A company version over the package limit (presentation-package.mjs) answers 413, also when only the comparison is
// read; a refused comparison never says "Publiceringen gick inte igenom".
test('413 names the company version as too large, and a refused comparison is no failed publication',()=>{
  for(const phase of ['read','publish'])assert.match(roomReleaseErrorMessage({status:413,phase}),/^Bolagets publicerade version blir för stor med ändringarna..*Inget publicerades.$/);
  assert.equal(roomReleaseErrorMessage({status:400,phase:'read'}),'Jämförelsen med den publicerade versionen kunde inte göras. Läs in igen.');
  assert.equal(roomReleaseErrorMessage({status:400}),'Publiceringen gick inte igenom. Inget publicerades.');
});

test('nothing to publish disables the button; ready:false keeps Publicera nu inactive and sends nothing',async()=>{
  assert.deepEqual(roomReleaseButton({status:'ready',preview:preview({changed:false,ready:false,changes:[]})}),
    {disabled:true,label:'Inget att publicera',hint:'Sparat läge är detsamma som den publicerade versionen'});
  assert.equal(roomReleaseButton({status:'loading'}).disabled,true);
  assert.equal(roomReleaseButton({status:'ready',preview:preview(),blockedBy:'Spara spelbordets ändringar först'}).disabled,true);
  const open=roomReleaseButton({status:'ready',preview:preview()});
  assert.equal(open.disabled,false);assert.equal(open.label,'Publicera');assert.equal(open.hint,'1 ändring ej publicerad');
  // Hinder: rutan går att öppna för att visa dem, men publiceringen är inaktiv.
  const blocked=preview({ready:false,blockers:[{area:'settings',code:'studio_room_game_config_missing'}]});
  assert.equal(roomReleaseButton({status:'ready',preview:blocked}).disabled,false);
  assert.equal(roomReleaseCanPublish(blocked),false);assert.equal(roomReleaseCanPublish(preview({ready:false})),false);
  assert.equal(roomReleaseCanPublish(preview({changed:false})),false);assert.equal(roomReleaseCanPublish(preview()),true);
  const {calls,fetchImpl}=recorder([{status:200,body:receipt()}]);
  const refused=await publishRoomRelease({preview:blocked,fetchImpl});
  assert.equal(refused.ok,false);assert.equal(calls.length,0,'a preview with blockers is never sent');
});

test('blockers link to the place where they are fixed, and every area is listed',()=>{
  const context={roomId:'north-a',dealerId:'dragan',rooms:[{id:'north-b',name:'Norr B'}]};
  assert.deepEqual(roomReleaseBlocker({area:'speech',code:'studio_room_game_material_unavailable',materialReason:'native_material_take_unrecognized'},{...context,language:'sv'}),
    {text:'En replik saknar godkänt tal på svenska.',href:'/admin/dealers/dragan',linkLabel:'Öppna klippen',run:null,detail:'studio_room_game_material_unavailable · native_material_take_unrecognized'});
  // Mätningen är en knapp som mäter direkt (run), med dealerns klipp som reserv.
  for(const materialReason of ['native_material_measurement_missing','native_material_measurement_mismatch'])
    assert.deepEqual(roomReleaseBlocker({area:'speech',code:'studio_room_game_material_unavailable',materialReason},{...context,dealerName:'Dragan'}),
      {text:'Klippen saknar aktuell tidsmätning.',href:'/admin/dealers/dragan',linkLabel:'Mät omätta klipp',run:'measure',detail:'studio_room_game_material_unavailable · '+materialReason});
  assert.match(roomReleaseErrorMessage({code:'studio_room_game_material_unavailable',materialReason:'native_material_measurement_missing'}),/^Klippen saknar aktuell tidsmätning\. Inget publicerades\.$/);
  // Okända koder visas aldrig råa.
  for(const blocker of [{area:'x',code:'studio_secret_detail'},{area:'speech',code:'studio_room_game_material_unavailable',materialReason:'native_secret_detail'}])
    assert.doesNotMatch(roomReleaseBlocker(blocker,context).text,/[a-z]+_[a-z_]+/);
  assert.doesNotMatch(roomReleaseErrorMessage({status:500,code:'studio_secret_detail'})+roomReleaseErrorMessage({status:422,code:'studio_secret_detail'}),/[a-z]+_[a-z_]+/);
  assert.equal(release.roomReleaseNotice({code:'studio_release_invalid',reason:'studio_release_unchanged'}),true);
  assert.equal(roomReleaseBlocker({area:'settings',code:'studio_room_game_config_missing'},context).href,'/admin/rooms/north-a?flik=spel');
  assert.equal(roomReleaseBlocker({area:'roomChoices',code:'studio_room_choices_draft_pending'},context).href,'/admin/rooms/north-a?flik=utseende');
  const neighbour=roomReleaseBlocker({area:'rooms',code:'studio_room_game_material_unavailable',roomId:'north-b'},context);
  assert.match(neighbour.text,/^Spelbordet Norr B kan inte bindas om/);assert.equal(neighbour.href,'/admin/rooms/north-b?flik=spel');
  assert.equal(roomReleaseBlocker({area:'settings',code:'studio_room_config_storage_missing'},context).href,null);
  const areas=roomReleaseAreas(preview({changes:[
    {area:'speech',lineId:'insurance',language:'sv',before:{takeId:'t1',approvedBy:'anna'},after:{takeId:'t2',approvedBy:'jakob'}},
    {area:'clips',added:3,removed:2},{area:'placement'},{area:'settings',before:{language:'en',limitPreset:'prive'},after:{language:'sv',limitPreset:'high'}},
    {area:'roomChoices',key:'table',before:'green',after:'blue'}],affectedRooms:[{id:'north-b',name:'Norr B',bound:true,rebinds:true}]}));
  assert.deepEqual(areas.map(row=>[row.area,row.changed]),[['speech',true],['clips',true],['idle',false],['placement',true],['settings',true],['roomChoices',true],['rooms',true]]);
  assert.deepEqual(areas[0].rows,['insurance · sv: tagning t1 → tagning t2, godkänd av jakob']);
  assert.deepEqual(areas[4].rows,['Språk engelska → svenska, Insatsprofil Privé → High']);
  assert.deepEqual(areas[5].rows,['Bordsgrafik: green → blue']);assert.deepEqual(areas[6].rows,['Norr B ändras från nästa runda och behåller sina spelinställningar']);
});

// What goes along in the company's version beyond the room's own areas: each scene and dealer by name, with
// the parts that change. A server without the detail keeps the old summary row.
test('the package row names every scene and dealer that goes along, and only rebinding rooms are listed',()=>{
  const dealerName=id=>({maud:'Maud',vera:'Vera'})[id]??'';
  // The server's frozen label is what the version carries; the registry name only stands in for a label that is just the id.
  const view=roomReleaseAreas(preview({changes:[{area:'package',lanes:[{id:'maud-prov',label:'Maud prov',parts:['background','table'],own:true},
    {id:'vera-nordisk',label:'Vera Nordisk',parts:['added']}],dealers:[{id:'maud',label:'maud',parts:['lobby'],own:true},{id:'vera',label:'Vera (publicerad)',parts:['clips','persona','unknown']}]}],
  affectedRooms:[{id:'r-1',name:'Mannen i blått',bound:true,rebinds:false},{id:'r-2',name:'Vera',bound:true,rebinds:true}]}),{dealerName});
  const rows=area=>view.find(row=>row.area===area)?.rows;
  assert.deepEqual(rows('package'),['Spelbordets miljö: bakgrunder, bord','Miljön Vera Nordisk: läggs till','Spelbordets dealer Maud: lobbybild','Dealern Vera (publicerad): klipp och tal, personlighet, inställningar']);
  assert.equal(view.find(row=>row.area==='package').label,'Följer med');
  assert.deepEqual(rows('rooms'),['Vera ändras från nästa runda och behåller sina spelinställningar'],'an unchanged neighbour is not listed');
  assert.deepEqual(roomReleaseAreas(preview({changes:[{area:'package'}]})).find(row=>row.area==='package').rows,['Annat i bolagets tilldelning ändras (andra miljöer eller dealers)']);
  assert.deepEqual(roomReleaseAreas(preview({changes:[{area:'package',lanes:[],dealers:[]}]})).find(row=>row.area==='package').rows,['Bolagets version skrivs om utan ändrat innehåll']);
  // other: a change outside every scene and dealer is never "without changed content".
  assert.deepEqual(roomReleaseAreas(preview({changes:[{area:'package',lanes:[],dealers:[],other:true}]})).find(row=>row.area==='package').rows,
    ['Annat i bolagets version ändras (utöver miljöer och dealers)']);
});

// A neighbour J08 refuses for another reason than its material: paused, or its published settings cannot be read.
test('a paused or unreadable neighbour is named with what to do',()=>{
  const context={roomId:'north-a',rooms:[{id:'north-b',name:'Norr B'}]};
  const paused=roomReleaseBlocker({area:'rooms',code:'studio_room_game_material_unavailable',roomId:'north-b',roomReason:'paused'},context);
  assert.match(paused.text,/^Spelbordet Norr B är pausat och skulle ändras av publiceringen. Öppna spelbordet igen/);assert.equal(paused.href,'/admin/rooms/north-b?flik=spel');
  const unreadable=roomReleaseBlocker({area:'rooms',code:'studio_room_game_material_unavailable',roomId:'north-b',roomReason:'unreadable'},context);
  assert.match(unreadable.text,/^Spelbordet Norr B har publicerade spelinställningar som inte kan läsas/);
  assert.match(roomReleaseBlocker({area:'rooms',code:'studio_room_game_material_unavailable',roomId:'north-b',roomReason:'other'},context).text,/^Spelbordet Norr B kan inte bindas om/);
});

// Steg D v2: bolagets utseendeutkast följer med publiceringen och ska synas i rutan.
const appearance=(patch={})=>({area:'appearance',draftRevision:4,changes:[
  {roomId:null,key:'dealer',before:'dragan',after:'paow'},
  {roomId:'north-a',key:'dealer',before:'dragan',after:'paow'},
  {roomId:'north-b',key:'dealer',before:'dragan',after:'paow'},
  {roomId:'north-c',key:'roomOverrides.table',before:null,after:'blue'}],affectedRooms:['north-a','north-b','north-c'],...patch});

test('an included appearance draft is its own area with company and room rows, and other affected rooms are named',()=>{
  const view=preview({changes:[{area:'settings',before:null,after:{language:'sv',limitPreset:'prive'}},appearance()],
    appearanceDraft:{revision:4,included:true}});
  const names={dragan:'Dragan',paow:'PAOW'};
  const areas=roomReleaseAreas(view,{dealerName:id=>names[id],rooms:[{id:'north-a',name:'Norr A'},{id:'north-c',name:'Norr C'}]});
  const area=areas.find(row=>row.area==='appearance');
  assert.ok(area,'the appearance area is shown');
  assert.equal(area.label,'Materialval (utkast 4)');assert.equal(area.changed,true);
  // Spelbordens ärvda dealerrader är bolagets val en gång; Norr B nämns under "Gäller även".
  assert.deepEqual(area.rows,['Bolaget · Dealer: Dragan → PAOW','Spelbordet Norr C · Bordsgrafik (eget val): – → blue','Gäller även: Norr B, Norr C']);
  assert.deepEqual(areas.map(row=>row.area),['speech','clips','idle','placement','settings','roomChoices','appearance','rooms']);
  // Två val i utkastet och en inställning; "Gäller även" är ingen ändring.
  assert.equal(release.roomReleaseChangeCount(view),3);
  assert.equal(roomReleaseButton({status:'ready',preview:view}).hint,'3 ändringar ej publicerade');
  // Bara det valda spelbordet påverkas: ingen rad "Gäller även".
  const own=roomReleaseAreas(preview({changes:[appearance({changes:[{roomId:'north-a',key:'color',before:'#111',after:'#222'}],affectedRooms:['north-a']})]}))
    .find(row=>row.area==='appearance');
  assert.deepEqual(own.rows,['Spelbordet north-a · Färg: #111 → #222']);
  assert.equal(release.roomReleaseChangeCount(preview({changes:[appearance({changes:[],affectedRooms:[]})]})),1,'an empty draft still counts once');
});

test('a draft choice that is also a roomChoices row is shown and counted once',()=>{
  const names={dragan:'Dragan',paow:'PAOW'};
  const dealer={area:'roomChoices',key:'dealer',before:'dragan',after:'paow'};
  // Ett bolag med ett spelbord: bolagets dealerval ger raden under roomChoices och två utseenderader.
  const single=preview({changes:[dealer,appearance({changes:[{roomId:null,key:'dealer',before:'dragan',after:'paow'},
    {roomId:'north-a',key:'dealer',before:'dragan',after:'paow'}],affectedRooms:['north-a']})],appearanceDraft:{revision:4,included:true}});
  const areas=roomReleaseAreas(single,{dealerName:id=>names[id]});
  assert.deepEqual(areas.find(row=>row.area==='roomChoices').rows,['Dealer: Dragan → PAOW (bolagets val i utkastet)']);
  assert.deepEqual(areas.find(row=>row.area==='appearance').rows,['Utkastet 4 publiceras samtidigt (valen står under Spelbordets val)']);
  assert.equal(release.roomReleaseChangeCount(single),1);
  assert.equal(roomReleaseButton({status:'ready',preview:single}).hint,'1 ändring ej publicerad');
  // Flera spelbord: samma val en gång, de andra spelborden under "Gäller även", eget val på ett annat bord räknas för sig.
  const many=preview({changes:[dealer,appearance()],appearanceDraft:{revision:4,included:true}});
  const manyAreas=roomReleaseAreas(many,{dealerName:id=>names[id],rooms:[{id:'north-c',name:'Norr C'}]});
  assert.deepEqual(manyAreas.find(row=>row.area==='roomChoices').rows,['Dealer: Dragan → PAOW (bolagets val i utkastet)']);
  assert.deepEqual(manyAreas.find(row=>row.area==='appearance').rows,['Spelbordet Norr C · Bordsgrafik (eget val): – → blue','Gäller även: Norr B, Norr C']);
  assert.equal(release.roomReleaseChangeCount(many),2);
  // Spelbordets eget val i utkastet: raden står under roomChoices med sitt ursprung.
  const own=preview({changes:[{area:'roomChoices',key:'table',before:'green',after:'blue'},appearance({changes:[{roomId:'north-a',key:'table',before:'green',after:'blue'}],affectedRooms:['north-a']})]});
  assert.deepEqual(roomReleaseAreas(own).find(row=>row.area==='roomChoices').rows,['Bordsgrafik: green → blue (eget val i utkastet)']);
  assert.equal(release.roomReleaseChangeCount(own),1);
  // Bolagets val når inte det valda spelbordet när det har ett eget val: båda räknas.
  const kept=preview({changes:[{area:'roomChoices',key:'dealer',before:'dragan',after:'mira'},appearance({changes:[{roomId:null,key:'dealer',before:'dragan',after:'paow'},
    {roomId:'north-a',key:'dealer',before:'dragan',after:'mira'},{roomId:'north-b',key:'dealer',before:'dragan',after:'paow'}],affectedRooms:['north-a','north-b']})]});
  assert.deepEqual(roomReleaseAreas(kept,{dealerName:id=>names[id]}).find(row=>row.area==='appearance').rows,['Bolaget · Dealer: Dragan → PAOW','Gäller även: Norr B']);
  assert.equal(release.roomReleaseChangeCount(kept),2);
});

test('an included draft without change rows still shows the area, and a draft that is not included shows none',()=>{
  const included=roomReleaseAreas(preview({changes:[],appearanceDraft:{revision:6,included:true}})).find(row=>row.area==='appearance');
  assert.deepEqual([included.label,included.changed,included.rows],['Materialval (utkast 6)',true,['Utkastet 6 publiceras samtidigt']]);
  assert.equal(roomReleaseAreas(preview({appearanceDraft:{revision:6,included:false}})).some(row=>row.area==='appearance'),false);
});

test('a server without step D v2 (no appearance area, no appearanceDraft) reads and renders as before',async()=>{
  const old=preview();
  assert.equal('appearanceDraft' in old,false);
  const read=await readRoomRelease({operatorId:'north',roomId:'north-a',fetchImpl:recorder([{status:200,body:old}]).fetchImpl});
  assert.equal(read.ok,true);
  assert.equal(roomReleaseAreas(read.preview).some(row=>row.area==='appearance'),false);
  assert.equal(release.roomReleaseChangeCount(read.preview),1);
  // Trasiga eller saknade fält i området fäller inte rutan.
  const broken=roomReleaseAreas(preview({changes:[{area:'appearance'},{area:'appearance',changes:[null,{key:7}],affectedRooms:'north-b'}],appearanceDraft:'x'}))
    .find(row=>row.area==='appearance');
  assert.deepEqual([broken.label,broken.rows],['Materialval (utkast)',['Utkastet publiceras samtidigt']]);
});

test('the room_choices step and the draft_invalid reason have their own text, linking to Materialval',()=>{
  assert.equal(roomReleaseErrorMessage({status:409,code:'studio_conflict',step:'room_choices'}),
    'Utkastet för materialval har ändrats sedan förhandsvisningen. Inget publicerades. Läs in igen.');
  assert.equal(roomReleaseErrorMessage({status:422,code:'studio_release_invalid',reason:'studio_room_choices_draft_invalid'}),
    'Utkastet för materialval passar inte med de sparade miljöerna. Inget publicerades.');
  assert.deepEqual(roomReleaseBlocker({area:'roomChoices',code:'studio_release_invalid',reason:'studio_room_choices_draft_invalid'},{roomId:'north-a'}),
    {text:'Utkastet för materialval passar inte med de sparade miljöerna.',href:'/admin/rooms/north-a?flik=utseende',linkLabel:'Öppna Materialval',run:null,detail:'studio_release_invalid · studio_room_choices_draft_invalid'});
});

test('a 5xx without a known code leaves the outcome open; only a known code refused before commit says Inget publicerades',async()=>{
  for(const [status,body] of [[503,null],[502,{error:'bad_gateway'}],[500,{error:'internal_error'}],[504,'<html>']]){
    const result=await publishRoomRelease({preview:preview(),fetchImpl:recorder([{status,body}]).fetchImpl});
    assert.equal(result.ok,false);assert.doesNotMatch(result.error,/Inget publicerades/,String(status));
    assert.match(result.error,/Läs in igen för att se om publiceringen gick igenom/,String(status));
  }
  const known=await publishRoomRelease({preview:preview(),fetchImpl:recorder([{status:503,body:{error:'studio_media_registry_unavailable',code:'studio_media_registry_unavailable'}}]).fetchImpl});
  assert.match(known.error,/Medieregistret svarar inte.*Inget publicerades/,'a known code refused before commit');
  // Förhandsvisningen publicerar inget: ett 5xx där säger bara att jämförelsen inte kunde läsas.
  const read=await readRoomRelease({operatorId:'north',roomId:'north-a',fetchImpl:recorder([{status:503,body:null}]).fetchImpl});
  assert.equal(read.ok,false);assert.equal(read.error,'Jämförelsen med den publicerade versionen kunde inte läsas. Läs in igen.');
});

test('an aborted read rejects instead of becoming an error message, and blockers stop ready:true',async()=>{
  const controller=new AbortController();
  const fetchImpl=async(url,init)=>{controller.abort();assert.equal(init.signal,controller.signal);throw new DOMException('aborted','AbortError');};
  await assert.rejects(readRoomRelease({operatorId:'north',roomId:'north-a',fetchImpl,signal:controller.signal}),{name:'AbortError'});
  const lost=await readRoomRelease({operatorId:'north',roomId:'north-a',fetchImpl:recorder([new TypeError('network')]).fetchImpl,signal:new AbortController().signal});
  assert.equal(lost.ok,false,'a network error without abort is still shown');
  const inconsistent=preview({ready:true,blockers:[{area:'settings',code:'studio_room_game_config_missing'}]});
  assert.equal(roomReleaseCanPublish(inconsistent),false,'ready:true with a blocker never publishes');
  const {calls,fetchImpl:never}=recorder([{status:200,body:receipt()}]);
  assert.equal((await publishRoomRelease({preview:inconsistent,fetchImpl:never})).ok,false);assert.equal(calls.length,0);
});

test('the room choices name the dealer from the registry; other ids stay as they are',()=>{
  const view=preview({changes:[{area:'roomChoices',key:'dealer',before:'dragan',after:'paow'},{area:'roomChoices',key:'table',before:null,after:'blue'}]});
  const names={dragan:'Dragan',paow:'PAOW'};
  assert.deepEqual(roomReleaseAreas(view,{dealerName:id=>names[id]}).find(row=>row.area==='roomChoices').rows,['Dealer: Dragan → PAOW','Bordsgrafik: – → blue']);
  assert.deepEqual(roomReleaseAreas(view).find(row=>row.area==='roomChoices').rows,['Dealer: dragan → paow','Bordsgrafik: – → blue']);
});
