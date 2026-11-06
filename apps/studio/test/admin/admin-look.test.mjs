import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

const read = path => readFile(new URL(`../../components/${path}`, import.meta.url), 'utf8');

test('en rad utan märke får inget tomt indrag i Admin, och Partnerportalens rader är orörda', async () => {
  const css = await read('portal/portal.css');
  assert.ok(css.includes('.partner-portal .row>div:first-child{min-width:86px}'), 'portalens regel står kvar');
  assert.ok(css.includes('.partner-portal[data-surface="admin"] .row>div:first-child:empty{min-width:0;margin-right:-12px}'));
  assert.ok((await read('portal/ui.tsx')).includes('<div>{chip}</div>'), 'märkets ruta är tom utan märke, så :empty träffar');
});

test('det valda filtret syns i båda teman, och dealerns bild står inte som en hård vit ruta', async () => {
  const css = await read('admin/admin-pages.css');
  assert.ok(css.includes('.admin-filters .btn[aria-current="page"]{background:var(--sg-text);border-color:var(--sg-text);color:var(--sg-bg)}'));
  assert.ok(css.includes('.scene-thumb.admin-portrait img{mix-blend-mode:multiply}'));
  assert.ok(!css.includes('admin-portrait{background:#fff}'));
});
