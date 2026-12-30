// Kortens banor: vändningen och insamlingen, räknade utan webbläsare.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Fyrhorning, KortId, Punkt } from '@scout/innehall-bord/format';
import { kortHorn, slaskmitt } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { DEALERN, HANDER, kortplats } from '@scout/innehall-bord/platser';
import { insamling, vandning } from '../kortbana.ts';
import type { Bordskort } from '../typer.ts';

const STEG = 240;
const avstand = (a: Punkt, b: Punkt): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const nara = (a: number, b: number, vad: string): void => assert.ok(Math.abs(a - b) < 1e-9, `${vad}: ${a} i stället för ${b}`);
const mitten = (horn: Fyrhorning): Punkt => [0, 1, 2].map((axel) => horn.reduce((summa, p) => summa + p[axel]!, 0) / 4) as unknown as Punkt;
/** Framsidans riktning uppåt: över noll när hörnen går motsols uppifrån. */
const uppat = ([a, b, c]: Fyrhorning): number => (b[2] - a[2]) * (c[0] - b[0]) - (b[0] - a[0]) * (c[2] - b[2]);

test('vändningen lyfter hela kortet över filten, och kortet är lika stort hela vägen', () => {
  for (const id of ['DC2', 'P1H1C1', 'P7H3C2'] as const) {
    const lage = kortplats(id);
    const [bredd, langd] = [MATT.kort.bredd * lage.skala, MATT.kort.hojd * lage.skala];
    let hogst = 0;
    for (let steg = 0; steg <= STEG; steg++) {
      const horn = vandning(lage, steg / STEG);
      const [nv, nh, bh, bv] = horn;
      const har = `${id} i steg ${steg}`;
      const hojder = horn.map(([, y]) => y);
      assert.ok(Math.min(...hojder) >= 0, `${har}: en kant är under filten`);
      assert.ok(Math.min(...hojder) < 1e-9, `${har}: kortet svävar`);
      hogst = Math.max(hogst, ...hojder);
      for (const [a, b] of [[nv, nh], [bv, bh]] as const) nara(avstand(a, b), bredd, `${har}: bredden`);
      for (const [a, b] of [[nv, bv], [nh, bh]] as const) nara(avstand(a, b), langd, `${har}: längden`);
      nara(avstand(nv, bh), Math.hypot(bredd, langd), `${har}: kortet är snett`);
      // Mitten står stilla över sin plats, så kortet når aldrig in över grannen.
      nara(Math.hypot(mitten(horn)[0] - lage.mitt[0], mitten(horn)[2] - lage.mitt[2]), 0, `${har}: mitten`);
      if (steg !== STEG / 2) assert.equal(uppat(horn) > 0, steg > STEG / 2, `${har}: fel sida är uppåt`);
    }
    nara(hogst, bredd, `${id}: kortet reser sig på långsidan`);
  }
});

test('vändningen börjar och slutar exakt där kortet ligger, också för en andel utanför 0 till 1', () => {
  for (const [namn, { mitt }] of [...Object.entries(HANDER), ['D', DEALERN] as const]) {
    for (const nr of mitt.keys()) {
      const lage = kortplats(`${namn}C${nr + 1}` as KortId);
      const [nv, nh, bh, bv] = kortHorn(lage);
      assert.deepEqual(vandning(lage, 1), [nv, nh, bh, bv]);
      assert.deepEqual(vandning(lage, 0), [nh, nv, bv, bh]);
      assert.deepEqual(vandning(lage, 1.2), vandning(lage, 1));
      assert.deepEqual(vandning(lage, -0.2), vandning(lage, 0));
    }
  }
});

/** Två kort i varje hand på varje plats och hos dealern. Dealerns andra kort har baksidan upp. */
const KORTEN: readonly Bordskort[] = [...Object.keys(HANDER), 'D'].flatMap((hand) =>
  [1, 2].map((nr) => ({ id: `${hand}C${nr}` as KortId, motiv: hand === 'D' && nr === 2 ? null : { r: 'A', s: '♠' } as const })),
);
const platsen = (id: string): string => (id.startsWith('D') ? 'D' : id.slice(0, 2));
const slask = slaskmitt(MATT).mitt;

test('insamlingen tar plats 7 till 1 och sist dealern, och inget kort försvinner före slasken', () => {
  const borta: string[] = [];
  let fore = KORTEN;
  for (let steg = 0; steg <= STEG; steg++) {
    const { kort, losa = [] } = insamling(KORTEN, steg / STEG);
    const saknas = fore.filter((ett) => !kort.includes(ett));
    for (const plats of new Set(saknas.map(({ id }) => platsen(id)))) borta.push(plats);
    if (saknas.length > 0) assert.equal(new Set(saknas.map(({ id }) => platsen(id))).size, 1, `steg ${steg}: två platser på en gång`);
    // Åtta platser, så var trettionde steg är en bunt framme. Annars är alltid en på väg.
    assert.equal(losa.length > 0, steg % (STEG / 8) !== 0, `steg ${steg}: bunten försvinner för tidigt eller för sent`);
    if (losa.length > 0) {
      const nu = KORTEN.filter(({ id }) => platsen(id) === borta.at(-1));
      assert.deepEqual(losa.map(({ motiv }) => motiv), nu.map(({ motiv }) => motiv), `steg ${steg}: ett kort i bunten saknas eller har bytt sida`);
      for (const { horn } of losa) {
        assert.ok(Math.min(...horn.map(([, y]) => y)) >= 0, `steg ${steg}: ett kort är under filten`);
        assert.ok(uppat(horn) > 0, `steg ${steg}: ett kort har vänt sig`);
      }
    }
    fore = kort;
  }
  assert.deepEqual(borta, ['P7', 'P6', 'P5', 'P4', 'P3', 'P2', 'P1', 'D']);

  // Strax innan en plats försvinner ligger hela bunten i slasken, med korten på varandra.
  for (let nr = 1; nr <= 8; nr++) {
    const { losa = [] } = insamling(KORTEN, nr / 8 - 1e-6);
    assert.equal(losa.length, nr === 8 ? 2 : 8);
    for (const [i, { horn }] of losa.entries()) {
      const [x, y, z] = mitten(horn);
      assert.ok(Math.hypot(x - slask[0], z - slask[2]) < 0.001, `bunt ${nr} försvinner ${Math.hypot(x - slask[0], z - slask[2])} m från slasken`);
      assert.ok(Math.abs(y - i * MATT.kort.tjocklek) < 0.0001, `bunt ${nr}, kort ${i + 1} ligger ${y} m upp`);
    }
  }
});

test('korten börjar där de ligger, och bunten rör sig utan hopp', () => {
  assert.deepEqual(insamling(KORTEN, 0), { kort: KORTEN });
  const forsta = insamling(KORTEN, 1e-7).losa!;
  for (const [i, { id }] of KORTEN.filter((ett) => platsen(ett.id) === 'P7').entries()) {
    const { mitt } = kortplats(id);
    const [x, , z] = mitten(forsta[i]!.horn);
    assert.ok(Math.hypot(x - mitt[0], z - mitt[2]) < 1e-4, `${id} hoppar när insamlingen börjar`);
  }
  let fore = insamling(KORTEN, 1e-7).losa!;
  for (let steg = 1; steg < 100; steg++) {
    const nu = insamling(KORTEN, steg / 800).losa!;
    for (const [i, { horn }] of nu.entries()) {
      const langst = Math.max(...horn.map((p, nr) => avstand(p, fore[i]!.horn[nr]!)));
      assert.ok(langst < 0.03, `kort ${i + 1} hoppar ${langst} m i steg ${steg}`);
    }
    fore = nu;
  }
});

test('ett tomt bord vid 1, och bara platser med kort tar tid', () => {
  for (const kort of [KORTEN, KORTEN.slice(0, 1), []]) {
    assert.deepEqual(insamling(kort, 1), { kort: [] });
    assert.deepEqual(insamling(kort, 1.5), { kort: [] });
  }
  const tva = KORTEN.filter(({ id }) => /^(P3|D)/.test(id));
  assert.deepEqual(insamling(tva, 0.5), { kort: tva.filter(({ id }) => id.startsWith('D')) });
});
