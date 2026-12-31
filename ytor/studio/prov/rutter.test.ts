// Varje rutt mot sin rad, kroppen till tillståndet och vilken fil som får lämnas ut. Rutterna mot en riktig databas provas i
// prov/klick/startat/sidan/uppladdningen.test.ts.
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import type { Las } from '@scout/grund-databas';
import { FILTYPER, filsokvag, type Slag, STORSTA_FIL } from '@scout/grund-filer/format';
import { lasTillstandsfraga } from '../app/api/filer/tillstand/indata.ts';
import { lasUtlamnad } from '../app/api/filregler.ts';
import type { Ruttrad } from '../app/api/ruttrad.ts';
import { TILLATNA } from '../filrutter.ts';

const APP = join(import.meta.dirname, '../app');
const filer = readdirSync(APP, { recursive: true, encoding: 'utf8' });
const mappar = (namn: RegExp) => filer.filter((fil) => namn.test(fil)).map(dirname).sort();
const RUTTER = mappar(/(?:^|[\\/])route\.[jt]sx?$/);

test('varje rutt har sin egen rad med samma väg, metod och skydd som koden', async () => {
  assert.ok(RUTTER.length >= 3);
  assert.deepEqual(mappar(/(?:^|[\\/])rutt\.ts$/), RUTTER);
  for (const mapp of RUTTER) {
    const { RUTT } = (await import(pathToFileURL(join(APP, mapp, 'rutt.ts')).href)) as { RUTT: Ruttrad };
    const led = mapp.split(/[\\/]/).filter((del) => !/^\(.*\)$/.test(del));
    assert.equal(RUTT.vag, `/${led.join('/')}`);
    assert.ok(existsSync(join(APP, mapp, 'route.ts')), `${mapp}: rutten heter route.ts`);
    const kod = readFileSync(join(APP, mapp, 'route.ts'), 'utf8');
    const metoder = [...kod.matchAll(/^export const ([A-Z]+) = skyddad\(\s*ruttapp\(\),\s*\{\s*slag: '(las|skriv)', yta: '([^']*)', vy: '([^']*)', ratt: '([^']*)'/gm)];
    assert.equal(metoder.length, [...kod.matchAll(/^export /gm)].length, `${RUTT.vag}: varje export är en skyddad metod`);
    assert.deepEqual(metoder.map(([, metod]) => metod), RUTT.metod === 'GET' ? ['GET', 'HEAD'] : [RUTT.metod], RUTT.vag);
    for (const [, metod, slag, yta, vy, ratt] of metoder) {
      assert.deepEqual({ yta, vy, ratt }, RUTT.skydd, `${metod} ${RUTT.vag}`);
      assert.equal(slag, RUTT.metod === 'GET' ? 'las' : 'skriv', `${metod} ${RUTT.vag}`);
    }
  }
});

test('personens underlag skrivs inte förrän rutten för filer läser läget ur databasens lista', () => {
  // Underlaget får sakna personens märke, och rutten ser bara märket. Bara innehall/personer får skriva tabellen. När dörren
  // finns: läs den i filregler.ts, och lägg fallet med en omärkt fil i uppladdningen.test.ts.
  const personer = join(import.meta.dirname, '../../../innehall/personer');
  const kod = readdirSync(personer).filter((fil) => fil.endsWith('.ts')).map((fil) => readFileSync(join(personer, fil), 'utf8')).join('\n');
  assert.match(kod, /INSERT INTO studio\.persons\b/, 'provet läser rätt filer');
  if (/INSERT\s+INTO\s+studio\.person_inputs\b/i.test(kod)) {
    assert.match(readFileSync(join(APP, 'api/filregler.ts'), 'utf8'), /await lasFilensPersonlage\(/);
  }
});

const PERSON = '00000000-0000-4000-8000-000000000001';
const RATT = { slag: 'dockor', person: null, sha256: 'a'.repeat(64), bytes: 5, typ: 'model/gltf-binary' };

test('kroppen till tillståndet har exakt fem fält, och bara det som står i tabellen går igenom', () => {
  assert.deepEqual(lasTillstandsfraga(RATT), RATT);
  assert.deepEqual(lasTillstandsfraga({ ...RATT, person: PERSON }), { ...RATT, person: PERSON });
  const { person: _, ...utanPerson } = RATT;
  const trasiga: unknown[] = [
    null, [], {}, utanPerson, { ...RATT, namn: 'x' }, { ...RATT, slag: 'bakgrunder' }, { ...RATT, slag: 'toString' }, { ...RATT, slag: ['dockor'] },
    { ...RATT, person: '' }, { ...RATT, person: undefined }, { ...RATT, person: PERSON.replace('8000', 'A000') }, { ...RATT, person: [PERSON] },
    { ...RATT, sha256: 'A'.repeat(64) }, { ...RATT, sha256: 'a'.repeat(63) }, { ...RATT, bytes: 0 }, { ...RATT, bytes: 1.5 }, { ...RATT, bytes: '5' }, { ...RATT, typ: null },
  ];
  for (const ra of trasiga) assert.equal(lasTillstandsfraga(ra), null, JSON.stringify(ra));
  // Annars gick grinden att gå runt.
  assert.throws(() => lasTillstandsfraga({ ...RATT, slag: 'personer', typ: 'image/png' }), { kod: 'felformad' });
  for (const typ of ['image/svg+xml', 'text/html', 'image/png', 'toString', '']) assert.throws(() => lasTillstandsfraga({ ...RATT, typ }), { kod: 'fel_typ' }, typ);
  assert.throws(() => lasTillstandsfraga({ ...RATT, bytes: TILLATNA.dockor.hogst + 1 }), { kod: 'for_stor' });
  assert.ok(lasTillstandsfraga({ ...RATT, bytes: TILLATNA.dockor.hogst }));
});

test('tabellen har bara typer som lagret tar emot', () => {
  for (const [slag, { typer, hogst }] of Object.entries(TILLATNA)) {
    assert.ok(typer.length > 0 && hogst <= STORSTA_FIL, slag);
    for (const typ of typer) assert.ok(Object.hasOwn(FILTYPER, typ), `${slag} ${typ}`);
  }
});

test('bara fyra slag i det privata lagret lämnas ut, och allt annat ger samma saknas', async () => {
  const ID = '00000000-0000-4000-8000-000000000002';
  const TYP: Partial<Record<Slag, string>> = { dockor: 'model/gltf-binary', rorelser: 'model/gltf-binary', filmklipp: 'video/mp4' };
  const med = (slag: Slag, { store = 'blob', person = null as string | null, lage = 'active' } = {}): Las => {
    const content_type = TYP[slag] ?? 'image/png';
    const rad = { id: ID, kind: slag, store, path: filsokvag(slag, ID, RATT.sha256, content_type), sha256: RATT.sha256, bytes: 5, content_type, person_id: person };
    const query = async (sql: string) => ({
      rows: sql.includes('FROM studio.assets WHERE id') ? [rad] : sql.includes('FROM studio.persons') ? [{ label: 'Prov', status: lage }] : [],
    });
    return { query } as unknown as Las;
  };
  for (const slag of ['dockor', 'rorelser', 'filmklipp'] as const) assert.equal((await lasUtlamnad(med(slag), ID)).sha256, RATT.sha256, slag);
  assert.equal((await lasUtlamnad(med('personer', { person: PERSON }), ID)).store, 'blob');

  const saknas = { kod: 'saknas', status: 404 };
  for (const slag of ['bord', 'bakgrunder', 'scener'] as const) await assert.rejects(lasUtlamnad(med(slag), ID), saknas, slag);
  await assert.rejects(lasUtlamnad(med('dockor', { store: 'public' }), ID), saknas);
  for (const lage of ['erasing', 'erased']) {
    for (const slag of ['personer', 'dockor'] as const) await assert.rejects(lasUtlamnad(med(slag, { person: PERSON, lage }), ID), saknas, `${slag} ${lage}`);
  }
  // Fel form och okänt id.
  for (const id of ['', 'x', ID.toUpperCase().replace('8', 'A')]) await assert.rejects(lasUtlamnad(med('dockor'), id), saknas, id);
  await assert.rejects(lasUtlamnad({ query: async () => ({ rows: [] }) } as unknown as Las, ID), saknas);
});
