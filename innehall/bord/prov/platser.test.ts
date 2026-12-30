import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { LUFT, avstand, paFilten } from '../delade-hander.ts';
import type { HandNr, KortId, Plats } from '../format.ts';
import { hinder, kortHorn, overlappar } from '../geometri.ts';
import { MATT } from '../matt.ts';
import { DEALERN, HANDER, PLATSVERSION, kortplats } from '../platser.ts';
import { PLATSFIL, avtryck, medLagen } from '../ta-in.ts';

const PLATSER: readonly Plats[] = [1, 2, 3, 4, 5, 6, 7];
const HANDNR: readonly HandNr[] = [1, 2, 3, 4];
const upp = (antal: number) => Array.from({ length: antal }, (_, i) => i + 1);

type Kort = { id: KortId; rad: string; horn: ReturnType<typeof kortHorn> };
const kort = (rad: string, nr: number): Kort => {
  const id = `${rad}C${nr}` as KortId;
  return { id, rad, horn: kortHorn(kortplats(id)) };
};
const hand = (plats: Plats, nr: HandNr, antal: number) => upp(antal).map((i) => kort(`P${plats}H${nr}`, i));
const dealern = (antal: number) => upp(antal).map((i) => kort('D', i));

/** Allt som är fel med korten när de ligger ute samtidigt. */
function fel(alla: readonly Kort[]): string[] {
  const svar: string[] = [];
  for (const [i, a] of alla.entries()) {
    for (const b of alla.slice(i + 1)) if (a.rad !== b.rad && overlappar(a.horn, b.horn)) svar.push(`${a.id} ligger på ${b.id}`);
    for (const h of hinder(MATT)) if (overlappar(a.horn, h.horn)) svar.push(`${a.id} ligger på ${h.namn}`);
    for (const [r, ring] of MATT.ringar.mitt.entries()) {
      if (avstand(ring, a.horn) < MATT.ringar.friRadie) svar.push(`${a.id} ligger på ring ${r + 1}`);
    }
    if (!paFilten(a.horn, MATT)) svar.push(`${a.id} ligger utanför filten`);
  }
  return svar;
}

test('kända lägen ur games', () => {
  const facit: [KortId, number, number, number][] = [
    ['P1H1C1', 0.4165, -1.1706, 51.3],
    ['P2H1C3', 0.3245, -1.1077, 30],
    ['P3H2C1', 0.255, -0.941, 13.9],
    ['P4H2C7', 0.092, -0.972, -5.6],
    ['P6H2C5', -0.4033, -1.0227, -29.4],
    ['P7H1C7', -0.3954, -1.2244, -50.7],
    ['DC2', 0.0398, -1.3605, 0.5],
    ['DC7', -0.2672, -1.3588, 0.5],
  ];
  for (const [id, x, z, vridning] of facit) assert.deepEqual(kortplats(id), { mitt: [x, 0, z], vridning, skala: 1 }, id);
});

test('208 lägen är utskrivna: sju platser med fyra händer, och dealerns tolv kort', () => {
  assert.deepEqual(Object.keys(HANDER), PLATSER.flatMap((p) => HANDNR.map((h) => `P${p}H${h}`)));
  const antal = Object.values(HANDER).map((rad) => rad.mitt.length);
  assert.ok(antal.every((n) => n === 7));
  assert.equal(antal.reduce((a, b) => a + b, 0) + DEALERN.mitt.length, 208);
});

test('första handen på sju platser ligger på 49 egna lägen och går fri', () => {
  const alla = PLATSER.flatMap((p) => hand(p, 1, 7));
  assert.equal(new Set(alla.map((k) => JSON.stringify(kortplats(k.id).mitt))).size, 49);
  assert.deepEqual(fel(alla), []);
});

test('hand 1, hand 2 och dealerns rad går fria från varandra', () => {
  assert.deepEqual(fel([...PLATSER.flatMap((p) => [...hand(p, 1, 7), ...hand(p, 2, 7)]), ...dealern(12)]), []);
});

test('alla 28 händer med elva kort och dealern med tolv ryms samtidigt', () => {
  const alla = [...PLATSER.flatMap((p) => HANDNR.flatMap((h) => hand(p, h, 11))), ...dealern(12)];
  assert.equal(alla.length, 320);
  assert.deepEqual(fel(alla), []);
});

test('korten i hand 3 och 4 har 3 mm luft till andra rader, till det som står i vägen och till filtens kant', () => {
  assert.equal(LUFT, 0.003);
  const alla = [...PLATSER.flatMap((p) => HANDNR.flatMap((h) => hand(p, h, 11))), ...dealern(12)];
  for (const a of alla.filter((k) => /H[34]$/.test(k.rad))) {
    const luftigt = kortHorn(kortplats(a.id), LUFT);
    for (const b of alla) if (b.rad !== a.rad) assert.ok(!overlappar(luftigt, b.horn), `${a.id} ligger för nära ${b.id}`);
    for (const h of hinder(MATT)) assert.ok(!overlappar(luftigt, h.horn), `${a.id} ligger för nära ${h.namn}`);
    assert.ok(paFilten(luftigt, MATT), `${a.id} ligger för nära filtens kant`);
  }
});

test('hand 3 och 4 ligger närmast den egna ringen, vridna som platsens första hand', () => {
  for (const plats of PLATSER) {
    for (const nr of [3, 4] as const) {
      for (const { id } of hand(plats, nr, 11)) {
        const { mitt, vridning } = kortplats(id);
        const till = MATT.ringar.mitt.map((r) => Math.hypot(r[0] - mitt[0], r[2] - mitt[2]));
        assert.equal(till.indexOf(Math.min(...till)) + 1, plats, id);
        assert.equal(vridning, kortplats(`P${plats}H1C1`).vridning, id);
      }
    }
  }
});

test('hand 1, hand 2 och dealern har full storlek, och hand 3 och 4 är alla lika', () => {
  for (const [namn, rad] of Object.entries(HANDER)) if (/H[12]$/.test(namn)) assert.equal(rad.skala, 1, namn);
  assert.equal(DEALERN.skala, 1);
  const delade = new Set(Object.entries(HANDER).flatMap(([namn, rad]) => (/H[34]$/.test(namn) ? [rad.skala] : [])));
  assert.deepEqual([...delade], [0.6]);
});

test('stegen i en rad är aldrig kortare än de ska', () => {
  for (const [namn, { skala, mitt }] of Object.entries({ ...HANDER, D: DEALERN })) {
    // Games kortaste steg är 12,5 mm. Hand 3 och 4 söks med 15 mm gånger skalan.
    const minst = namn === 'D' ? 0.048 : /H[34]$/.test(namn) ? 0.015 * skala : 0.0125;
    const x = mitt.map((p) => p[0]).toSorted((a, b) => a - b);
    for (let i = 1; i < mitt.length; i++) {
      const langt = namn === 'D' ? x[i]! - x[i - 1]! : Math.hypot(mitt[i]![0] - mitt[i - 1]![0], mitt[i]![1] - mitt[i - 1]![1]);
      assert.ok(langt >= minst - 0.0001, `${namn}, steg ${i}: ${langt}`);
    }
  }
});

test('kort 8 till 11 förskjuts 2 mm gånger skalan, och från kort 12 ligger de på kort 11', () => {
  for (const [namn, { skala }] of Object.entries(HANDER)) {
    const mitt = upp(13).map((nr) => kortplats(`${namn}C${nr}` as KortId).mitt);
    const [x6, , z6] = mitt[5]!;
    const [x7, , z7] = mitt[6]!;
    for (const nr of [8, 9, 10, 11]) {
      const [x, , z] = mitt[nr - 1]!;
      const [x0, , z0] = mitt[nr - 2]!;
      assert.ok(Math.abs(Math.hypot(x - x0, z - z0) - 0.002 * skala) < 1e-9, `${namn}C${nr}`);
      const [at, langs] = [(x - x0) * (z7 - z6) - (z - z0) * (x7 - x6), (x - x0) * (x7 - x6) + (z - z0) * (z7 - z6)];
      assert.ok(Math.abs(at) < 1e-9 && langs > 0, `${namn}C${nr} byter riktning`);
    }
    assert.deepEqual(mitt[11], mitt[10]);
    assert.deepEqual(mitt[12], mitt[10]);
  }
});

test('dealerns kort 13 ligger på kort 12', () => {
  assert.notDeepEqual(kortplats('DC12'), kortplats('DC11'));
  assert.deepEqual(kortplats('DC13'), kortplats('DC12'));
});

test('ett okänt id kastar', () => {
  for (const id of ['P0H1C1', 'P8H1C1', 'P1H0C1', 'P1H5C1', 'P1C1', 'P1H1C0', 'P1H1C01', 'P1H1', 'DC0', 'DH1C1', 'D.C1', ' DC1', 'DC1.5', 'DC100', '']) {
    assert.throws(() => kortplats(id as KortId), /finns inte/, id);
  }
});

test('försäkringen går fri från de två första korten', () => {
  const alla = [...PLATSER.flatMap((p) => hand(p, 1, 2)), ...dealern(2)];
  assert.equal(MATT.forsakring.platser.length, 7);
  for (const [i, plats] of MATT.forsakring.platser.entries()) {
    for (const k of alla) assert.ok(avstand(plats, k.horn) >= MATT.marker.radie, `försäkring ${i + 1} mot ${k.id}`);
  }
});

test('platser.ts är exakt den fil som dess egna tal ger', () => {
  const text = readFileSync(PLATSFIL, 'utf8');
  assert.equal(medLagen(text, { version: PLATSVERSION, hander: HANDER, dealern: DEALERN }), text);
  assert.equal(PLATSVERSION.split('-').at(-1), avtryck(HANDER, DEALERN), 'ett läge är ändrat för hand');
});
