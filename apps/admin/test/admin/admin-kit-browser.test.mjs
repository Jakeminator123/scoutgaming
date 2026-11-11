import test from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {studioHistoryBootstrap} from '../../lib/studio-history.mjs';

// The Admin kit in a real browser: the ⋯ menu (Radix) and the dialog (native <dialog>) keep their roles,
// focus, Esc and arrow keys. Isolated fixture; no product service is contacted.
const browserModule=process.env.CROUPIER_BROWSER_FIXTURE_MODULE;
const origin='https://admin-kit.fixture.invalid',admin=fileURLToPath(new URL('../../components/admin/',import.meta.url));
// Admin's real Tailwind stylesheet, built the way Next builds it (tools/admin-tool-css.cjs): only the test that
// measures the dialog asks for it (?styles), the others keep the bare page.
const toolStylesheet=fileURLToPath(new URL('../../components/admin/tool-css/globals.css',import.meta.url));
let stylesheet;
const fixtureStyles=()=>stylesheet??=(async()=>{
  const require=createRequire(new URL('../../package.json',import.meta.url)),postcss=require('postcss'),adminToolCss=require('./tools/admin-tool-css.cjs');
  return (await postcss([adminToolCss()]).process(await readFile(toolStylesheet,'utf8'),{from:toolStylesheet})).css;
})();
const catalog={schemaVersion:1,source:'registered',administration:{dealers:[{id:'nora',name:'Nora',archived:false}],operators:[{id:'johns-bet',name:'Johns Bet',archivedAt:null}],rooms:[{id:'room-1',name:'Privé',operatorId:'johns-bet',state:'live'}]}};
let source;
const fixtureSource=()=>source??=build({stdin:{contents:`
import {useState} from 'react';import {createRoot} from 'react-dom/client';
import {ActionMenu} from './kit/menu';import {Dialog,ConfirmDialog} from './kit/dialog';
import {Button} from './kit/kit';
window.__selected=[];window.__closed=0;
function App(){
  const [open,setOpen]=useState(false),[confirm,setConfirm]=useState(false),[long,setLong]=useState(false);
  return <div className="preview-admin admin-tool">
    <ActionMenu name="Nora" actions={[{id:'open',label:'Öppna dealern',onSelect:()=>window.__selected.push('open')},{id:'locked',label:'Godkänn',disabled:'Sparas inte ännu',onSelect:()=>window.__selected.push('locked')},{id:'archive',label:'Arkivera',tone:'danger',onSelect:()=>window.__selected.push('archive')}]}/>
    <Button id="open-dialog" onClick={()=>setOpen(true)}>Ny dealer</Button><Button id="open-confirm" onClick={()=>setConfirm(true)}>Arkivera</Button><Button id="open-long" onClick={()=>setLong(true)}>Ta bort bord</Button>
    <Dialog open={open} title="Ny dealer" onClose={()=>{window.__closed++;setOpen(false);}} footer={<Button onClick={()=>setOpen(false)}>Avbryt</Button>}><label>Namn<input id="name"/></label></Dialog>
    <ConfirmDialog open={confirm} title="Ta bort Nora?" confirmLabel="Bekräfta" onConfirm={()=>{}} onCancel={()=>setConfirm(false)}/>
    <ConfirmDialog open={long} title="Ta bort Bord A?" description="Materialet tas bort när du bekräftar." error="Borttagningen kunde inte göras." confirmLabel="Bekräfta" onConfirm={()=>{}} onCancel={()=>setLong(false)}>
      <ul>{Array.from({length:60},(_,index)=><li key={index}>Spelbord {index+1}</li>)}</ul>
    </ConfirmDialog>
    <input aria-label="Utkast" defaultValue="Sparat"/>
  </div>;
}
createRoot(document.getElementById('root')).render(<App/>);`,resolveDir:admin,loader:'tsx'},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
  define:{'process.env.NODE_ENV':'"production"','process.env.NEXT_PUBLIC_LAB_BASE_PATH':'""','process.env.NEXT_PUBLIC_ADMIN_WORKSPACE':'"1"'},
  alias:{react:fileURLToPath(new URL('../../node_modules/react',import.meta.url)),'react-dom':fileURLToPath(new URL('../../node_modules/react-dom',import.meta.url))}}).then(result=>result.outputFiles[0].text);
async function withPage(run,{styles=false,viewport}={}){
  // Build the stylesheet before the page loads: compiled inside page.goto it counted against the page's 7 s and timed out
  // on a busy machine.
  await fixtureSource();if(styles)await fixtureStyles();
  const {chromium}=await import(pathToFileURL(browserModule).href);
  const browser=await chromium.launch({headless:true,...(process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL?{channel:process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL}:{})});
  try{
    const context=await browser.newContext(viewport?{viewport}:{}),failures=[],writes=[],state={catalog:structuredClone(catalog),reads:0,status:200,beforeRead:null};
    await context.addInitScript(studioHistoryBootstrap);
    await context.route('**/*',async route=>{const url=new URL(route.request().url());
      if(url.origin!==origin){failures.push(Error('left the fixture: '+url.href));return route.abort();}
      if(route.request().method()!=='GET')writes.push(url.pathname);
      if(url.pathname==='/fixture.js')return route.fulfill({contentType:'text/javascript',body:await fixtureSource()});
      if(url.pathname==='/admin/_data/catalog'){state.reads++;const json=structuredClone(state.catalog),status=state.status;await state.beforeRead?.();return route.fulfill({status,json});}
      if(url.pathname==='/fixture.css')return route.fulfill({contentType:'text/css',body:await fixtureStyles()});
      if(url.searchParams.has('styles'))return route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="sv"><head><meta charset="utf-8"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>'});
      return route.fulfill({contentType:'text/html',body:'<div id="root"></div><script src="/fixture.js"></script>'});});
    const page=await context.newPage();page.setDefaultTimeout(7000);page.on('pageerror',error=>failures.push(error));
    await page.goto(origin+'/admin/dealers'+(styles?'?styles':''));await page.getByRole('button',{name:'Åtgärder för Nora'}).waitFor();
    try{await run(page,state);}finally{await context.close();assert.deepEqual(failures,[]);assert.deepEqual(writes,[],'the kit itself never writes');}
  }finally{await browser.close();}
}
const focused=page=>page.evaluate(()=>({tag:document.activeElement?.tagName,id:document.activeElement?.id,role:document.activeElement?.getAttribute('role'),text:document.activeElement?.textContent?.trim()}));
// Radix moves menu focus in its own handlers; wait for the expected item instead of reading focus at once.
const focusedText=async(page,text)=>{try{await page.waitForFunction(value=>document.activeElement?.textContent?.trim()===value,text,{timeout:3000});}catch{}return (await focused(page)).text;};

test('the ⋯ menu opens from the keyboard, moves with the arrow keys, skips a disabled entry and closes on Esc',{skip:!browserModule},()=>withPage(async page=>{
  const trigger=page.getByRole('button',{name:'Åtgärder för Nora'});
  assert.equal(await trigger.getAttribute('aria-haspopup'),'menu');
  await trigger.focus();await page.keyboard.press('Enter');
  const menu=page.getByRole('menu');await menu.waitFor();
  assert.equal(await page.getByRole('menuitem').count(),3);
  assert.equal(await page.getByRole('menuitem',{name:/Godkänn/}).getAttribute('aria-disabled'),'true');
  assert.equal(await focusedText(page,'Öppna dealern'),'Öppna dealern');
  await page.keyboard.press('ArrowDown');assert.equal(await focusedText(page,'Arkivera'),'Arkivera','the disabled entry is skipped');
  await page.keyboard.press('ArrowUp');assert.equal(await focusedText(page,'Öppna dealern'),'Öppna dealern');
  await page.keyboard.press('Escape');await menu.waitFor({state:'detached'});
  await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Åtgärder för Nora');
  await trigger.click();await page.getByRole('menuitem',{name:'Arkivera'}).click();
  assert.deepEqual(await page.evaluate(()=>window.__selected),['archive']);
}));

test('a dialog is modal: it opens on its first field, keeps focus inside, closes on Esc and returns focus',{skip:!browserModule},()=>withPage(async page=>{
  const opener=page.locator('#open-dialog');await opener.click();
  const dialog=page.getByRole('dialog',{name:'Ny dealer'});await dialog.waitFor();
  assert.equal((await focused(page)).id,'name','the dialog opens on its first field, not on the close button');
  // The page behind a modal dialog is inert: Tab moves between the dialog's own controls and never reaches the page.
  for(let index=0;index<6;index++){await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>{const node=document.activeElement;return Boolean(node&&node!==document.body&&!node.closest('dialog'));}),false,'focus never reaches the page behind');}
  await page.locator('#name').focus();
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
  assert.equal(await page.evaluate(()=>window.__closed),1);await page.waitForFunction(()=>document.activeElement?.id==='open-dialog');
  await page.locator('#open-confirm').click();const confirm=page.getByRole('dialog',{name:'Ta bort Nora?'});await confirm.waitFor();
  assert.equal((await focused(page)).text,'Avbryt','a destructive confirmation starts on the safe choice');
  await page.keyboard.press('Escape');await confirm.waitFor({state:'hidden'});
}));

// Ta bort on a material that many tables have lists every table. The list used to push Bekräfta below the window,
// where a modal dialog cannot be scrolled to (seen in production 11 November 2026 with eighteen tables at 1440 × 1000).
for(const viewport of [{width:1440,height:900},{width:390,height:640}])test(`a long confirmation scrolls inside the dialog and keeps its buttons in the window (${viewport.width} × ${viewport.height})`,{skip:!browserModule},()=>withPage(async page=>{
  await page.locator('#open-long').click();
  const dialog=page.getByRole('dialog',{name:'Ta bort Bord A?'});await dialog.waitFor();
  const inside=async(locator,what)=>{const rect=await locator.evaluate(node=>{const box=node.getBoundingClientRect();return {top:box.top,bottom:box.bottom,left:box.left,right:box.right};});
    assert.ok(rect.top>=0&&rect.bottom<=viewport.height&&rect.left>=0&&rect.right<=viewport.width,`${what} is inside the window: ${JSON.stringify(rect)}`);};
  await inside(dialog.getByRole('heading',{name:'Ta bort Bord A?'}),'the title');
  await inside(dialog.getByRole('alert'),'the error');
  for(const name of ['Avbryt','Bekräfta'])await inside(dialog.getByRole('button',{name}),name);
  const body=await dialog.locator('[id$="-body"]').evaluate(node=>({content:node.scrollHeight,box:node.clientHeight,overflow:getComputedStyle(node).overflowY}));
  assert.equal(body.overflow,'auto');assert.ok(body.content>body.box,'the list is longer than its box and scrolls there');
  const last=dialog.getByText('Spelbord 60',{exact:true});await last.scrollIntoViewIfNeeded();await inside(last,'the last row, after scrolling the list');
  for(const name of ['Avbryt','Bekräfta'])await inside(dialog.getByRole('button',{name}),name+' after scrolling');
  await page.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
},{styles:true,viewport}));
