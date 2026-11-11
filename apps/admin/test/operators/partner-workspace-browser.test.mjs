import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {dirname} from 'node:path';
import {readFile} from 'node:fs/promises';
import {build} from 'esbuild';
import {studioHistoryBootstrap} from '../../lib/studio-history.mjs';
import {PARTNER_PERMISSIONS} from '../../../../packages/studio-access/server/partner-access-policy.mjs';
import {defaultPresentationLane} from '../../../../packages/presentation/contracts/studio-model.mjs';
import {defaultCompositionSettings} from '../../../../packages/presentation/contracts/composition-settings.mjs';

// Partnerportalens riktiga skal och spelbordskortet i Chrome, och samma kort i Admin: listan och kortet, valen med
// tangentbordet, raden längst ned och Publicera, och ⌘K-paletten. Allt nätverk går till en isolerad fixtur; nivå och
// språk publiceras före bakgrund och bord, och materialvalet är spara → granska → publicera.
const browserModule=process.env.CROUPIER_BROWSER_FIXTURE_MODULE;

test('partner styles leave surrounding content unchanged and load no external resource',{skip:!browserModule},()=>withBrowser(async browser=>{
  const page=await browser.newPage(),requests=[];
  await page.route('**/*',route=>{requests.push(route.request().url());return route.abort();});
  try{
    await page.setContent('<!doctype html><main><h1>Other workspace</h1><nav><a href="#">Navigation</a></nav><section class="card"><h2>Content</h2><p class="sub">Description</p><button class="btn">Action</button><label>Input<input></label><table><tbody><tr><td>Value</td></tr></tbody></table></section></main>');
    await page.addStyleTag({content:':root{--sg-bg:#123456;--sg-text:#fedcba;--sg-surface:#345678;--sg-font-body:monospace}'});
    const styles=()=>page.locator('body,body *').evaluateAll(elements=>elements.map(element=>{
      const css=getComputedStyle(element);
      return Object.fromEntries(['display','position','color','backgroundColor','font','margin','padding','border','borderRadius','minHeight','width','height'].map(key=>[key,css[key]]));
    }));
    const before=await styles();
    await page.addStyleTag({content:await readFile(new URL('../../components/portal/portal.css',import.meta.url),'utf8')});
    assert.deepEqual(await styles(),before,'portal CSS cannot change another workspace');
    await page.waitForTimeout(50);
    assert.deepEqual(requests,[]);
  }finally{await page.close();}
}));
const origin='https://partner-workspace.fixture.invalid',studio=dirname(dirname(dirname(fileURLToPath(import.meta.url))));
let source;
async function fixtureSource(){return source??=build({stdin:{contents:`import React from 'react';import {createRoot} from 'react-dom/client';
import './app/globals.css';import './app/scout-theme.css';import './components/portal/portal.css';
import {PartnerOperatorWorkspace} from './components/partner/partner-operator-workspace.jsx';
import {AdminTableCard} from './components/table-card';
const props=window.__PROPS__;
createRoot(document.getElementById('root')).render(props.admin?React.createElement('div',{className:'partner-portal',style:{padding:16}},React.createElement(AdminTableCard,props.admin)):React.createElement(PartnerOperatorWorkspace,props));`,resolveDir:studio,loader:'jsx'},
  bundle:true,write:false,outfile:'fixture.js',platform:'browser',format:'iife',jsx:'automatic',logLevel:'silent',
  define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_LAB_BASE_PATH':'""','process.env.NEXT_PUBLIC_ADMIN_WORKSPACE':'"0"'},
  }).then(result=>({js:result.outputFiles.find(file=>file.path.endsWith('.js')).text,css:result.outputFiles.find(file=>file.path.endsWith('.css')).text}));}

const image=(id,role,label)=>({id,role,label,contentType:'image/png',width:2048,height:role==='table'?928:1080});
function fixtureState(){
  const lane={...defaultPresentationLane('astrid'),composition:defaultCompositionSettings(),operatorAdjustable:['background','table','branding']};
  lane.dealers=['astrid'];lane.layers={dealer:{enabled:true,default:'astrid',allowed:['astrid']},background:{enabled:true,mode:'image',default:'bg-green',allowed:['bg-green','bg-blue']},
    table:{enabled:true,default:'tbl-a',allowed:['tbl-a']}};
  const branding={lane:lane.id};
  const initial={operatorId:'north',packageRevision:7,lanes:[lane.id],branding,adjustable:lane.operatorAdjustable,canConfigure:true,
    dealerChoices:{[lane.id]:['astrid']},roomDealerChoices:{'room-main':['astrid'],'room-vip':['astrid']},
    presentation:{schemaVersion:3,projectRevision:'r7',assets:[image('bg-green','background','Grön'),image('bg-blue','background','Blå'),image('tbl-a','table','Bord A'),image('tbl-night','table','Natt')],
      lanes:[lane],playback:{},registeredDealers:[{id:'astrid',label:'Astrid',idle:null}]},
    draft:null,draftRevision:0,history:[{revision:7,publishedAt:Date.UTC(2026,9,20),branding}],
    rooms:[{id:'room-main',label:'Main',presentationLaneId:lane.id,game:'blackjack',materialPublishable:true},{id:'room-vip',label:'VIP',presentationLaneId:lane.id,game:'blackjack',materialPublishable:true}]};
  const settings={language:'sv',limitPreset:'casual'};
  const detail={operator:{id:'north',slug:'north',name:'North'},packageRevision:7,revisions:{package:7,brandingDraft:0},canConfigure:{presentations:true,tables:true},
    assignment:{dealers:[{id:'astrid',label:'Astrid'}],backgrounds:[{id:'bg-green',label:'Grön'},{id:'bg-blue',label:'Blå'}],tables:[{id:'tbl-a',label:'Bord A'},{id:'tbl-night',label:'Natt'}],
      limitPresets:['casual','prive'],languages:['sv','en'],allow:{dealer:false,background:true,tableAsset:true,limit:true,language:true,pause:true},
      source:{dealers:'explicit',backgrounds:'explicit',tables:'explicit',limitPresets:'explicit'}},
    rooms:['room-main','room-vip'].map((id,index)=>({id,name:index?'VIP':'Main',game:'blackjack',state:'live',dealer:{id:'astrid',label:'Astrid'},settings:{published:settings,draft:null}}))};
  const operator={id:'north',slug:'north',name:'North',packageRevision:'7'};
  const table=(id,name)=>({id,name,operatorId:'north',game:'blackjack',state:'live',status:'active',presentationId:lane.id,dealer:{id:'astrid',label:'Astrid'},configVersion:null,settings,playUrl:'/game?game=blackjack&operator=north&table='+id});
  const snapshot={schemaVersion:2,preview:false,accessClass:'partner',viewer:{user:'north-admin',accessClass:'partner'},operator,operators:[operator],
    role:{id:'partner-admin',label:'administratör'},permissions:[...PARTNER_PERMISSIONS],view:'rooms',packageRevision:'7',generatedAt:'2026-10-28T12:00:00Z',
    tables:[table('room-main','Main'),table('room-vip','VIP')],team:[],invitations:0,draft:null,publications:[]};
  return {initial,detail,snapshot};
}

async function fixture(browser,path,{admin=false}={}){
  const {initial,detail:firstDetail,snapshot}=fixtureState();
  let server=structuredClone(initial),detail=structuredClone(firstDetail),settingsDraft=null;
  const context=await browser.newContext(),failures=[],writes=[];
  await context.addInitScript(studioHistoryBootstrap);
  const settingsReceipt=()=>({ok:true,operatorId:'north',roomId:'room-vip',...(admin?{administrationRevision:settingsDraft?'admin-2':'admin-1'}:{}),packageRevision:server.packageRevision,draft:settingsDraft,
    published:{configVersion:'config-'+server.packageRevision,packageRevision:server.packageRevision,gameConfig:detail.rooms[1].settings.published,betMs:20000,actionMs:15000},publication:{ready:true}});
  await context.route('**/*',async route=>{try{
    const request=route.request(),url=new URL(request.url()),method=request.method();assert.equal(url.origin,origin,'the fixture never contacts real services');
    if(url.pathname==='/fixture.js')return route.fulfill({contentType:'text/javascript',body:(await fixtureSource()).js});
    if(url.pathname==='/fixture.css')return route.fulfill({contentType:'text/css',body:(await fixtureSource()).css});
    if(url.pathname==='/admin-app/api/partner/assignment')return route.fulfill({json:detail});
    if(url.pathname==='/admin-app/api/partner/branding'){
      if(method==='GET')return route.fulfill({json:server});
      const body=JSON.parse(request.postData());writes.push({route:'branding',...body});
      if(body.action==='save-draft'){server={...server,draftRevision:server.draftRevision+1,draft:{revision:server.draftRevision+1,basePackageRevision:server.packageRevision,branding:body.branding,updatedAt:Date.UTC(2026,9,28)}};return route.fulfill({json:server});}
      if(body.action==='review')return route.fulfill({json:{reviewToken:'fixture-review',draftRevision:server.draftRevision,packageRevision:server.packageRevision,branding:server.draft.branding,
        changes:[{roomId:'room-vip',key:'background',before:'bg-green',after:'bg-blue'}],affectedRooms:['room-vip']}});
      if(body.action===(admin?'publish-room-material':'publish')){
        server={...server,packageRevision:server.packageRevision+1,branding:server.draft.branding,draft:null,draftRevision:server.draftRevision+1};
        detail={...detail,revisions:{...detail.revisions,package:server.packageRevision}};return route.fulfill({json:server});}
      return route.fulfill({status:409,json:{}});
    }
    if(url.pathname==='/admin-app/api/partner/room-settings'||url.pathname==='/api/admin/room-game-config'){
      if(method==='GET')return route.fulfill({json:settingsReceipt()});
      const body=JSON.parse(request.postData());writes.push({route:'settings',...body});
      if(body.action==='save-draft'){settingsDraft={revision:'room-config-11111111-1111-1111-1111-111111111111',gameConfig:body.gameConfig};return route.fulfill({json:settingsReceipt()});}
      const config=settingsDraft.gameConfig;settingsDraft=null;server={...server,packageRevision:server.packageRevision+1};
      detail={...detail,revisions:{...detail.revisions,package:server.packageRevision},rooms:detail.rooms.map(row=>row.id==='room-vip'?{...row,settings:{published:config,draft:null}}:row)};
      return route.fulfill({json:{...settingsReceipt(),...(admin?{administrationRevision:'admin-3'}:{})}});
    }
    if(url.pathname.includes('/preview'))return route.fulfill({status:404,json:{}});
    if(url.pathname.startsWith('/admin-app/api/')||url.pathname.startsWith('/api/'))return route.fulfill({status:404,json:{}});
    assert.equal(method,'GET');
    const props=admin?{admin:{operatorId:'north',operatorSlug:'north',room:{id:'room-vip',name:'VIP',state:'live',laneId:initial.presentation.lanes[0].id}}}
      :{surface:'partner',user:'north-admin',apiBase:'/admin-app/api/partner/snapshot',initialSnapshot:snapshot,initialView:'rooms',initialRoomId:new URL(path,origin).searchParams.get('room')};
    return route.fulfill({contentType:'text/html; charset=utf-8',body:`<!doctype html><html lang="sv"><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script>window.__PROPS__=${JSON.stringify(props)}</script><script src="/fixture.js"></script></body></html>`});
  }catch(error){failures.push(error);await route.fulfill({status:500,body:'Isolated fixture failed'});}});
  // Bundle before navigating so a busy machine never turns the build into a navigation timeout.
  await fixtureSource();
  const page=await context.newPage();page.setDefaultTimeout(10000);page.setDefaultNavigationTimeout(30000);page.on('pageerror',error=>failures.push(error));await page.goto(origin+path);
  return {page,writes,async close(){await context.close();assert.deepEqual(failures,[]);}};
}
async function withBrowser(run){const {chromium}=await import(pathToFileURL(browserModule).href),browser=await chromium.launch({headless:true,...(process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL?{channel:process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL}:{})});try{await run(browser);}finally{await browser.close();}}

// The bundle is built before navigating, but the first render still runs the whole shell and the card's two reads;
// on a busy CI machine that has exceeded the 10 s default.
const FIRST_RENDER=30000;
const onScreen=async(page,locator,width,what)=>{const rect=await locator.boundingBox(),viewport=await page.evaluate(()=>document.documentElement.clientWidth);
  assert.ok(rect&&rect.x>=0&&rect.x+rect.width<=viewport+1,`${width}px: ${what} stays on screen`);};

test('Admin: the table card publishes level and language, then only this table background, in desktop and mobile Chrome',{skip:!browserModule},()=>withBrowser(async browser=>{
  for(const width of [390,1280]){
    const f=await fixture(browser,'/admin/companies/north',{admin:true}),{page}=f;
    try{
      await page.setViewportSize({width,height:900});
      await page.getByText('Ändra bakgrund, bord, nivå och språk').click({timeout:FIRST_RENDER});
      // A table not measured for the dealer is shown with the reason and cannot be chosen.
      await page.getByText('Inte uppmätt för Astrid.').waitFor();
      assert.equal(await page.getByRole('radio',{name:'Natt'}).isDisabled(),true);
      await page.locator('label.tcard-tile').filter({hasText:'Blå'}).click();
      await page.locator('label.tcard-chip').filter({hasText:'Engelska'}).click();
      await page.getByRole('status').filter({hasText:'Ändrat: bakgrunden från början (Grön → Blå) och språket (Svenska → Engelska).'}).waitFor();
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'the card stays inside the viewport');
      await onScreen(page,page.locator('[data-action="table-card-save"]'),width,'Spara och publicera');
      await page.locator('[data-action="table-card-save"]').click();
      await page.getByRole('status').filter({hasText:'Publicerat. Syns för spelarna efter pågående runda.'}).waitFor();
      assert.deepEqual(f.writes.map(row=>`${row.route}:${row.action}`),['settings:save-draft','settings:publish','branding:save-draft','branding:review','branding:publish-room-material']);
      assert.deepEqual(f.writes[2].branding,{lane:fixtureState().initial.presentation.lanes[0].id,roomOverrides:{'room-vip':{background:'bg-blue'}}});
      assert.deepEqual(f.writes.at(-1),{route:'branding',action:'publish-room-material',roomId:'room-vip',reviewToken:'fixture-review',expectedDraftRevision:1,expectedPackageRevision:8});
    }finally{await f.close();}
  }
}));

test('Partnerportalen: the list and the table card fit 320, 390 and 1440 px, and the card publishes on the company routes',{skip:!browserModule},()=>withBrowser(async browser=>{
  const f=await fixture(browser,'/partner/north/rooms?room=room-vip');const {page}=f;
  try{
    await page.getByRole('heading',{level:2,name:'VIP'}).waitFor({timeout:FIRST_RENDER});
    for(const width of [320,390,1440]){
      await page.setViewportSize({width,height:900});
      const bounds=await page.evaluate(()=>({viewport:document.documentElement.clientWidth,content:document.documentElement.scrollWidth}));
      assert.ok(bounds.content<=bounds.viewport+1,`${width}px: page must not scroll sideways (${JSON.stringify(bounds)})`);
      await onScreen(page,page.locator('[data-action="table-card-save"]'),width,'Publicera');
      await onScreen(page,page.locator('label.tcard-tile').filter({hasText:'Blå'}),width,'a background choice');
      // The list beside the card on a computer; on a phone the card alone, with the way back.
      assert.equal(await page.getByRole('button',{name:'Öppna Main'}).isVisible(),width>980);
    }
    await page.getByText('Det här styr ni').waitFor();
    await page.getByRole('link',{name:'Be om en dealer'}).waitFor();
    // Keyboard: the radios move with the arrows, the changed line follows.
    await page.getByRole('radio',{name:'Grön'}).focus();await page.keyboard.press('ArrowRight');
    await page.waitForFunction(()=>document.querySelector('input[type="radio"][value="bg-blue"]')?.checked===true);
    await page.locator('label.tcard-chip').filter({hasText:'Privé'}).click();
    await page.getByRole('status').filter({hasText:'Ändrat: bakgrunden från början (Grön → Blå) och nivån (Casual → Privé).'}).waitFor();
    await page.getByRole('button',{name:'Publicera',exact:true}).click();
    await page.getByRole('status').filter({hasText:'Publicerat.'}).waitFor();
    assert.deepEqual(f.writes.map(row=>`${row.route}:${row.action}`),['settings:save-draft','settings:publish','branding:save-draft','branding:review','branding:publish']);
    assert.deepEqual(f.writes[0],{route:'settings',action:'save-draft',roomId:'room-vip',expectedPackageRevision:7,expectedDraftRevision:null,gameConfig:{language:'sv',limitPreset:'prive'}});
    assert.equal(Object.hasOwn(f.writes.at(-1),'roomId'),false,'the company publishes its draft, never with a room id');
    // The list row follows the published level without reading the overview again.
    await page.getByRole('button',{name:'Öppna VIP'}).filter({hasText:'Privé'}).waitFor();
  }finally{await f.close();}
}));

test('the ⌘K palette finds a table by name and opens its card; the list opens from the breadcrumb on a phone',{skip:!browserModule},()=>withBrowser(async browser=>{
  const f=await fixture(browser,'/partner/north/rooms?room=room-vip');const {page}=f;
  try{
    await page.setViewportSize({width:390,height:844});
    await page.getByRole('heading',{level:2,name:'VIP'}).waitFor({timeout:FIRST_RENDER});
    await page.keyboard.press('Control+k');const input=page.getByRole('combobox');await input.waitFor();
    assert.equal(await input.evaluate(element=>element===document.activeElement),true);
    await page.keyboard.type('Main');await page.keyboard.press('Enter');
    await page.getByRole('heading',{level:2,name:'Main'}).waitFor();assert.match(page.url(),/\/partner\/north\/rooms\?room=room-main$/);
    await page.locator('.rooms-detail').getByRole('navigation',{name:'Brödsmulor'}).getByRole('link',{name:'Spelbord'}).click();
    await page.getByRole('button',{name:'Öppna VIP'}).waitFor();assert.match(page.url(),/\/partner\/north\/rooms$/);
    await page.getByRole('button',{name:'Öppna VIP'}).click();await page.getByRole('heading',{level:2,name:'VIP'}).waitFor();
    assert.deepEqual(f.writes,[]);
  }finally{await f.close();}
}));
