// Scenen bakom bordet: bolagets val följer med, och en scen som inte kommer ger ett platt bord, aldrig en trasig sida.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setImmediate } from 'node:timers/promises';
import { type TestContext, test } from 'node:test';
import type { Databaspool } from '@scout/grund-databas';
import { lasBordsscen } from '../app/[bolag]/[spel]/[spelbord]/bordsscen.ts';
import { lasKalla } from '../delar/las.ts';
import { lasLager } from '../delar/lager.ts';

const [SCENEN, RUMMET, FILTEN, DOCKAN] = [1, 2, 3, 4].map((nr) => `00000000-0000-4000-8000-00000000000${nr}`) as [string, string, string, string];
const lager = lasLager({ FILVARD: 'lager.example.test' });
const SCEN = { sceneId: SCENEN, version: 7, val: { bakgrund: RUMMET, bord: FILTEN } };

const fil = (path: string) => ({ store: 'public', path });
/** Databasens svar på frågan om scenen, i lasPublikScens form. */
const RADEN = {
  scene_id: SCENEN, version: 7, slag: 'docka', dealer_id: DOCKAN, dealer_version: 2,
  placement: { mattversion: 'matt-1', platsversion: 'platser-1', riggversion: 'rigg-1' },
  bord: { id: FILTEN, namn: 'Bord 1', form: 'halvcirkel', filt: '#0f5540', tryck: '#e9dcb4', tra: '#5a5f63' },
  bakgrund: { slag: 'studio' },
  sko: { id: 'sko-1', namn: 'Sko 1', slag: 'sko', form: 'halvcirkel' },
  slask: { id: 'slask-1', namn: 'Slask 1', slag: 'slask', form: 'halvcirkel' },
  stol: null,
  filer: { dealer_desktop: fil('docka.glb'), table: fil('bord.glb') },
  rorelser: [],
};

type Svara = (varden: readonly unknown[]) => Promise<{ rows: unknown[] }>;
/** Den riktiga läsningen mot en påhittad databas. fragor är värdena i varje fråga om scenen. */
function databasen(svara: Svara) {
  const fragor: unknown[][] = [];
  const query = async (sql: string, varden?: unknown[]) => {
    if (!varden) return { command: sql, rows: [], rowCount: 0 };
    fragor.push(varden);
    return svara(varden);
  };
  const pool = { query, connect: async () => ({ query, release: () => {} }) } as unknown as Databaspool;
  const las: typeof lasKalla = (namn, gor) => lasKalla(namn, gor, async () => pool);
  return { las, fragor };
}
const logg = (t: TestContext) => {
  const { mock } = t.mock.method(console, 'error', () => {});
  return () => mock.calls.map(({ arguments: rad }) => rad.join(' '));
};

test('scenen läses med bolagets val, och filerna får lagrets adress', async (t) => {
  const rader = logg(t);
  const { las, fragor } = databasen(async () => ({ rows: [RADEN] }));
  const scen = await lasBordsscen(SCEN, { lager, las });
  assert.deepEqual(fragor, [[SCENEN, 7, FILTEN, RUMMET]]);
  assert.deepEqual(scen?.dealer, { slag: 'docka', docka: DOCKAN, version: 2, riggversion: 'rigg-1', fil: 'https://lager.example.test/docka.glb' });
  assert.equal(scen.filer.bord, 'https://lager.example.test/bord.glb');

  assert.equal((await lasBordsscen({ ...SCEN, val: { bakgrund: null, bord: null } }, { lager, las }))?.sceneId, SCENEN);
  assert.deepEqual(fragor[1], [SCENEN, 7, null, null]);
  assert.deepEqual(rader(), []);
});

test('utan lager ställs ingen fråga, och en scen som saknas eller har en privat fil ger platt bord', async () => {
  const { las, fragor } = databasen(async () => ({ rows: [RADEN] }));
  assert.equal(await lasBordsscen(SCEN, { lager: null, las }), null);
  assert.deepEqual(fragor, []);
  for (const rows of [[], [{ ...RADEN, filer: { ...RADEN.filer, dealer_desktop: { store: 'blob', path: 'docka.glb' } } }]]) {
    assert.equal(await lasBordsscen(SCEN, { lager, las: databasen(async () => ({ rows })).las }), null);
  }
});

test('en läsning som faller ger null, och aldrig ett fel till sidan', async (t) => {
  const rader = logg(t);
  const nekad = Object.assign(new Error('uppgift om ett bolag'), { code: '42501' });
  assert.equal(await lasBordsscen(SCEN, { lager, las: databasen(() => Promise.reject(nekad)).las }), null);
  assert.deepEqual(rader(), ['Scenen kunde inte läsas: otillganglig 42501']);
  assert.equal(await lasBordsscen(SCEN, { lager, las: () => Promise.reject(nekad) }), null);
  assert.equal(await lasBordsscen(SCEN, { lager, las: () => { throw nekad; } }), null);
});

// timeout: utan gränsen hade provet annars hängt i stället för att falla.
test('en läsning som hänger ger null vid gränsen, och det som kommer efteråt märks inte', { timeout: 10_000 }, async (t) => {
  const rader = logg(t);
  const { promise, reject } = Promise.withResolvers<never>();
  assert.equal(await lasBordsscen(SCEN, { lager, las: () => promise, gransMs: 0 }), null);
  assert.deepEqual(rader(), ['Scenen hann inte läsas']);
  // Ett ofångat fel här fäller provet.
  reject(new Error('för sent'));
  await setImmediate();
});

test('sidan läser scenen och listan i rita, och skickar bara dem till webbläsaren', () => {
  const sidan = readFileSync(join(import.meta.dirname, '../app/[bolag]/[spel]/[spelbord]/page.tsx'), 'utf8');
  // data finns bara i rita, efter prövningen av spelaren. I sidans egen läsning hade ett fel fällt hela sidan.
  assert.deepEqual(sidan.match(/^.*(?:lasBordsscen\(|lasBordsval\(|data\.scen\b|bolagId).*$/gm), [
    '    const scen = await lasBordsscen(data.scen);',
    '    const utseende = await lasBordsval(data.scen.bolagId, scen);',
  ]);
  const [, varden = ''] = /<Bordet\s([^>]*)\/>/.exec(sidan) ?? [];
  assert.deepEqual(varden.match(/\w+(?==)/g), ['spel', 'bordId', 'spelareId', 'sprak', 'scen', 'utseende', 'vagar']);
  assert.match(varden, /\bscen=\{scen\}/);
  assert.match(varden, /\butseende=\{utseende\}/);
  assert.doesNotMatch(varden, /\.\.\.|=\{data\}/);
});
