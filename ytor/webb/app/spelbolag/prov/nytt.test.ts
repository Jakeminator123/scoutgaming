import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Dealerscen, Dealerval } from '@scout/innehall-scener/format';
import { provaDealrarna, scenbilden, type Valen } from '../[bolag]/nytt/nytt.ts';
import { forvalt, kropp } from '../spelval.ts';

const scenen = (nr: number): Dealerscen => (
  { sceneId: `scen-${nr}`, version: nr, form: 'halvcirkel', forval: { bakgrund: `bakgrund-${nr}`, bord: `bord-${nr}` } });
/** Som dörren lämnar ut den: den första scenen är dealerns egen. */
const dealer = (id: string, ...nummer: [number, ...number[]]): Dealerval => {
  const perScen = nummer.map(scenen);
  return { ...perScen[0]!, id, namn: `Dealer ${id}`, slag: 'docka', bild: null, rattighet: 'cleared', scener: perScen.map(({ sceneId }) => sceneId), perScen };
};
const SPELNAMN = new Map([1, 2, 3, 4, 5, 6].map((nr) => [`scen-${nr}`, `Rum ${nr}`]));

/** Prövar dealrarna mot en lista över scener som går att lägga ut, och minns vad som prövades. */
async function prova(alla: readonly Dealerval[], gar: readonly number[]) {
  const provade: string[] = [];
  const utfall = await provaDealrarna(alla, SPELNAMN, async ({ sceneId, version }) => {
    provade.push(sceneId);
    return gar.includes(version);
  });
  return { ...utfall, provade };
}

test('en dealer vars första scen inte går att lägga ut står med den första som går, och den skickas', async () => {
  const { rader, klara, ejKlara, provade } = await prova([dealer('a', 1), dealer('b', 2, 3, 4)], [1, 3, 4]);
  assert.deepEqual(rader.map(({ scen, version, namn, spelnamn, bakgrund, bord }) => [scen, version, namn, spelnamn, bakgrund, bord]), [
    ['scen-1', 1, 'Dealer a', 'Rum 1', 'bakgrund-1', 'bord-1'], ['scen-3', 3, 'Dealer b', 'Rum 3', 'bakgrund-3', 'bord-3'],
  ]);
  assert.deepEqual([ejKlara, provade], [[], ['scen-1', 'scen-2', 'scen-3']]);
  // Förvalet och Ändra spel hittar raden genom vilken som helst av dealerns scener.
  assert.deepEqual(klara.map(({ sceneId, scener }) => [sceneId, scener]), [['scen-1', ['scen-1']], ['scen-3', ['scen-2', 'scen-3', 'scen-4']]]);

  const valen: Valen = { dealers: rader, ejKlara, bakgrunder: [], bord: [] };
  const { scen, version, bakgrund, bord } = kropp(forvalt(valen, { scen: 'scen-3', sprak: 'sv', grans: 'prive' }), valen, 'nyckel');
  assert.deepEqual({ scen, version, bakgrund, bord }, { scen: 'scen-3', version: 3, bakgrund: null, bord: null });
});

test('bara en dealer utan någon scen som går att lägga ut är inte klar, och den står en gång', async () => {
  const { rader, klara, ejKlara } = await prova([dealer('a', 1, 2), dealer('b', 3), dealer('c', 4, 5)], [4, 5]);
  assert.deepEqual([rader.map(({ scen }) => scen), klara.length, ejKlara], [['scen-4'], 1, ['Dealer a', 'Dealer b']]);
});

test('dealern får bilden av just den scenen och versionen som raden har, aldrig av en annan', (t) => {
  const fore = process.env.FILVARD;
  t.after(() => void (fore === undefined ? delete process.env.FILVARD : (process.env.FILVARD = fore)));
  process.env.FILVARD = 'lager.example.test';
  const bild = `/scener/00000000-0000-4000-8000-000000000301/${'a'.repeat(64)}.jpg`;
  const scener = [{ sceneId: 'scen-1', version: 1, stillbild: null }, { sceneId: 'scen-3', version: 3, stillbild: bild }];
  assert.equal(scenbilden(scener, { scen: 'scen-3', version: 3 }), `https://lager.example.test${bild}`);
  for (const rad of [{ scen: 'scen-1', version: 1 }, { scen: 'scen-3', version: 2 }, { scen: 'scen-4', version: 3 }]) assert.equal(scenbilden(scener, rad), null);
  delete process.env.FILVARD;
  assert.equal(scenbilden(scener, { scen: 'scen-3', version: 3 }), null);
});
