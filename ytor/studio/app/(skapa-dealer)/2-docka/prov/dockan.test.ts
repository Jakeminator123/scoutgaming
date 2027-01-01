// Steg 2 utan React: svaret från kontrollen, och var dockan står.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Punkt } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import type { Jobblage } from '@scout/grund-jobb/typer';
import { type Docksvar, HANDPROFILER } from '@scout/innehall-dockor/format';
import { dockan } from '../../../../texter/docka.ts';
import { dockbesked } from '../../../../texter/dockbesked.ts';
import { bildlaget, docksvaret } from '../docksvaret.ts';
import { stillaStallning } from '../stilla.ts';

test('varje svar från jobbet ger sin mening, ögon och mun står bredvid, och närmaste storlek följer bara med när den ska väljas', () => {
  const svar = (steg: string, tal: Record<string, number> = {}) => docksvaret({ steg, tal });
  const tomt = { nekad: false, meningar: [], namnBort: false, narmast: null };
  assert.deepEqual(svar('klar', { version: 1, narmast: 2 }), tomt);
  assert.deepEqual(svar('klar', { version: 1, ogonMun: 1, namnBort: 1 }), { ...tomt, meningar: [dockbesked['ogon-mun']], namnBort: true });
  for (const steg of ['olaslig', 'ror-sig-inte', 'for-tung'] satisfies Docksvar[]) {
    assert.deepEqual(svar(steg, { ogonMun: 1 }), { ...tomt, nekad: true, meningar: [dockbesked[steg]] });
  }
  for (const [narmast, profil] of HANDPROFILER.entries()) {
    assert.deepEqual(svar('handstorlek', { narmast, ogonMun: 1 }), { ...tomt, meningar: [dockbesked.handstorlek, dockbesked['ogon-mun']], narmast: profil });
  }
  // Ett tal som inte finns i listan får inte ge en storlek som servern nekar.
  assert.equal(svar('handstorlek', { narmast: 9 })?.narmast, HANDPROFILER[0]);
  assert.deepEqual([docksvaret(null), svar('constructor'), svar('raknar')], [null, null, null]);
});

test('en bild som inte gick att använda räknas, och den som pågår visas före den som inte gick', () => {
  const bild = (lage: Jobblage, steg: string | null = null) => ({ lage, framsteg: steg === null ? null : { steg, tal: {} } });
  const [klar, olaslig, misslyckad, pagar] = [bild('succeeded', 'klar'), bild('succeeded', 'olaslig'), bild('failed'), bild('running')];
  assert.deepEqual(bildlaget([]), { olasliga: 0, kvar: null });
  assert.deepEqual(bildlaget([klar, olaslig, olaslig]), { olasliga: 2, kvar: null });
  assert.equal(bildlaget([misslyckad, pagar]).kvar, pagar);
  assert.equal(bildlaget([klar, misslyckad]).kvar, misslyckad);
  assert.match(dockan.olasligaBilder(1), /^En bild av personen gick inte .+ Spara bilden .+ skicka med den .+\.$/);
  assert.match(dockan.olasligaBilder(2), /^2 bilder av personen gick inte .+ Spara bilderna .+ skicka med dem .+\.$/);
});

/** En docka i T-ställning, gjord för bordet. Hennes vänstra sida är +x. */
const LEDER: Readonly<Record<string, Punkt>> = {
  Hips: [0, -0.1, -1.75], Head: [0, 0.5, -1.75], LeftArm: [0.18, 0.36, -1.75], RightArm: [-0.18, 0.36, -1.75],
  LeftFoot: [0.09, -0.92, -1.75], RightFoot: [-0.09, -0.92, -1.75],
};

test('dockan står på golvet bakom bordet, vänd mot spelarna, var hon än står i sin fil', () => {
  const flyttad = (flytt: Punkt, at: 1 | -1) => (led: string): Punkt | null => {
    const plats = LEDER[led];
    return plats ? [at * plats[0] + flytt[0], plats[1] + flytt[1], at * plats[2] + flytt[2]] : null;
  };
  // Gjord för bordet, med fötterna i origo som en docka ur games, och vänd åt andra hållet.
  for (const [flytt, at] of [[[0, 0, 0], 1], [[3, 0.98, 1.75], 1], [[0.4, -2, 9], -1]] as const) {
    const punkt = flyttad(flytt, at);
    const { leder, kort, former } = stillaStallning(punkt)!;
    assert.deepEqual([Object.keys(leder), kort, former], [[''], null, {}], 'bara roten');
    const { lage, vridning } = leder['']!;
    assert.deepEqual(vridning, at === 1 ? [0, 0, 0, 1] : [0, 1, 0, 0]);
    const iScenen = (led: string): Punkt => punkt(led)!.map((tal, axel) => (axel === 1 ? tal : at * tal) + lage![axel]!) as unknown as Punkt;
    const nara = (ar: number, ska: number, vad: string) => assert.ok(Math.abs(ar - ska) < 1e-9, `${vad}: ${ar}`);
    nara(iScenen('LeftFoot')[1], 0.08 - MATT.golv.underFilten, 'fotleden över golvet');
    nara(iScenen('Hips')[0], MATT.filt.mitt[0], 'mitt för bordet');
    nara(iScenen('Hips')[2], MATT.filt.bakkant - 0.2, 'bakom kanten');
    assert.ok(iScenen('LeftArm')[0] > iScenen('RightArm')[0], 'vänd mot spelarna');
    assert.ok(iScenen('Head')[1] > 0, 'huvudet över bordet');
  }
  assert.equal(stillaStallning((led) => (led === 'LeftFoot' ? null : [0, 0, 0])), null);
});
