import test from 'node:test';
import assert from 'node:assert/strict';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { build } from 'esbuild';

// Portalens dialoger (components/portal/form.tsx) i en riktig webbläsare, med Next-sidornas stilmallar och form.css:
// modal, första fokus, Esc, fokus tillbaka, det säkra valet först och en lång lista som rullar inne i dialogen.
// Ta bort och Ersätt ligger inne i gamla Admins verktygsyta, så dialogerna provas både där och utanför. Isolerat.
const browserModule = process.env.CROUPIER_BROWSER_FIXTURE_MODULE;
const skip = browserModule ? false : 'set CROUPIER_BROWSER_FIXTURE_MODULE to the Playwright module';
const origin = 'https://portal-form.fixture.invalid';
const studio = fileURLToPath(new URL('../../', import.meta.url));
const require = createRequire(new URL('../../package.json', import.meta.url));
const postcss = require('postcss'), adminToolCss = require('./tools/admin-tool-css.cjs');

let bundle;
const fixture = () => bundle ??= build({ stdin: { contents: `import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import './app/globals.css';import './app/scout-theme.css';import './components/portal/portal.css';
import {Button,Dialog,ConfirmDialog} from './components/portal/form';
window.__closed=0;
function App(){
  const [open,setOpen]=useState(false),[confirm,setConfirm]=useState(false),[long,setLong]=useState(false);
  const body=<>
    <Button id="open-dialog" onClick={()=>setOpen(true)}>Ny dealer</Button><Button id="open-confirm" onClick={()=>setConfirm(true)}>Ta bort</Button><Button id="open-long" onClick={()=>setLong(true)}>Ta bort bord</Button>
    <Dialog open={open} title="Ny dealer" onClose={()=>{window.__closed++;setOpen(false);}} footer={<Button onClick={()=>setOpen(false)}>Avbryt</Button>}><label>Namn<input id="name"/></label></Dialog>
    <ConfirmDialog open={confirm} title="Ta bort Nora?" confirmLabel="Bekräfta" onConfirm={()=>{}} onCancel={()=>setConfirm(false)}/>
    <ConfirmDialog open={long} title="Ta bort Bord A?" description="Materialet tas bort när du bekräftar." error="Borttagningen kunde inte göras." confirmLabel="Bekräfta" onConfirm={()=>{}} onCancel={()=>setLong(false)}>
      <ul>{Array.from({length:60},(_,index)=><li key={index}>Spelbord {index+1}</li>)}</ul>
    </ConfirmDialog>
  </>;
  return <div className="partner-portal">{location.search.includes('tool')?<div className="admin-tool preview-admin">{body}</div>:body}</div>;
}
createRoot(document.getElementById('root')).render(<App/>);`, resolveDir: studio, loader: 'tsx' }, bundle: true, write: false, outdir: 'out', platform: 'browser', format: 'iife', jsx: 'automatic', logLevel: 'silent',
  define: { 'process.env.NODE_ENV': '"production"' },
  alias: { react: fileURLToPath(new URL('../../node_modules/react', import.meta.url)), 'react-dom': fileURLToPath(new URL('../../node_modules/react-dom', import.meta.url)) } })
  .then(async result => {
    const from = fileURLToPath(new URL('../../components/admin/tool-css/globals.css', import.meta.url));
    const tool = (await postcss([adminToolCss()]).process(await readFile(from, 'utf8'), { from })).css;
    return { js: result.outputFiles.find(file => file.path.endsWith('.js')).text, css: result.outputFiles.find(file => file.path.endsWith('.css')).text + '\n' + tool };
  });

async function withPage(run, { tool = false, viewport } = {}) {
  const { js, css } = await fixture();
  const { chromium } = await import(pathToFileURL(browserModule).href);
  const browser = await chromium.launch({ headless: true, ...(process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL ? { channel: process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL } : {}) });
  try {
    const context = await browser.newContext(viewport ? { viewport } : {}), failures = [];
    await context.route('**/*', route => {
      const url = new URL(route.request().url());
      if (url.origin !== origin) { failures.push(Error('left the fixture: ' + url.href)); return route.abort(); }
      if (url.pathname === '/fixture.js') return route.fulfill({ contentType: 'text/javascript', body: js });
      if (url.pathname === '/fixture.css') return route.fulfill({ contentType: 'text/css', body: css });
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="sv" class="dark"><head><meta charset="utf-8"><link rel="stylesheet" href="/fixture.css"></head><body><div id="root"></div><script src="/fixture.js"></script></body></html>' });
    });
    const page = await context.newPage(); page.setDefaultTimeout(7000); page.on('pageerror', error => failures.push(error));
    await page.goto(origin + '/admin/material' + (tool ? '?tool' : '')); await page.locator('#open-dialog').waitFor();
    try { await run(page); } finally { await context.close(); assert.deepEqual(failures, []); }
  } finally { await browser.close(); }
}
const focused = page => page.evaluate(() => ({ id: document.activeElement?.id, text: document.activeElement?.textContent?.trim() }));

for (const tool of [false, true]) {
  const where = tool ? 'i verktygsytan' : 'i portalen';
  test(`dialogen är modal ${where}: första fältet får fokus, fokus stannar inne, Esc stänger och fokus går tillbaka`, { skip }, () => withPage(async page => {
    await page.locator('#open-dialog').click();
    const dialog = page.getByRole('dialog', { name: 'Ny dealer' }); await dialog.waitFor();
    assert.equal((await focused(page)).id, 'name', 'dialogen öppnar på sitt första fält, inte på stängknappen');
    for (let index = 0; index < 6; index++) {
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => { const node = document.activeElement; return Boolean(node && node !== document.body && !node.closest('dialog')); }), false, 'Tab når aldrig sidan bakom');
    }
    await page.locator('#name').focus(); await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' });
    assert.equal(await page.evaluate(() => window.__closed), 1); await page.waitForFunction(() => document.activeElement?.id === 'open-dialog');
    // Med tangentbordet, så att webbläsaren visar fokus (:focus-visible) när dialogen flyttar det.
    await page.locator('#open-confirm').focus(); await page.keyboard.press('Enter'); const confirm = page.getByRole('dialog', { name: 'Ta bort Nora?' }); await confirm.waitFor();
    assert.equal((await focused(page)).text, 'Avbryt', 'en destruktiv bekräftelse börjar på det säkra valet');
    const outline = await page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
    assert.notEqual(outline, 'none', 'det säkra valet har en synlig fokusring');
    await page.keyboard.press('Escape'); await confirm.waitFor({ state: 'hidden' });
  }, { tool }));

  for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 640 }]) test(`en lång bekräftelse rullar inne i dialogen och knapparna stannar i fönstret ${where} (${viewport.width} × ${viewport.height})`, { skip }, () => withPage(async page => {
    await page.locator('#open-long').click();
    const dialog = page.getByRole('dialog', { name: 'Ta bort Bord A?' }); await dialog.waitFor();
    const inside = async (locator, what) => {
      const rect = await locator.evaluate(node => { const box = node.getBoundingClientRect(); return { top: box.top, bottom: box.bottom, left: box.left, right: box.right }; });
      assert.ok(rect.top >= 0 && rect.bottom <= viewport.height && rect.left >= 0 && rect.right <= viewport.width, `${what} ligger i fönstret: ${JSON.stringify(rect)}`);
    };
    await inside(dialog.getByRole('heading', { name: 'Ta bort Bord A?' }), 'titeln');
    await inside(dialog.getByRole('alert'), 'felet');
    for (const name of ['Avbryt', 'Bekräfta']) await inside(dialog.getByRole('button', { name }), name);
    const body = await dialog.locator('[id$="-body"]').evaluate(node => ({ content: node.scrollHeight, box: node.clientHeight, overflow: getComputedStyle(node).overflowY }));
    assert.equal(body.overflow, 'auto'); assert.ok(body.content > body.box, 'listan är längre än sin ruta och rullar där');
    const last = dialog.getByText('Spelbord 60', { exact: true }); await last.scrollIntoViewIfNeeded(); await inside(last, 'sista raden efter rullning');
    for (const name of ['Avbryt', 'Bekräfta']) await inside(dialog.getByRole('button', { name }), name + ' efter rullning');
    await page.keyboard.press('Escape'); await dialog.waitFor({ state: 'hidden' });
  }, { tool, viewport }));
}
