// Hela rundor på paketets lista. Inget prov nämner ett antal ur paketet: talen skrivs ut och jämförs av den som läser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Lista, Rad } from '@scout/innehall-rorelser/paket/format';
import { SKON, VILAN, grafUr } from '@scout/innehall-rorelser/paket/graf';
import type { Led } from '@scout/innehall-rorelser/paket/graf';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { HANDLINGAR } from '../kontrakt/handlingar.ts';
import { GRUNDRUNDOR, OVRIGA, steg } from './provrundor.ts';
import { behovs, brister, medOrd, minsta, pekaUt, tackning, tarReserven } from './tackning.ts';
import type { Tackning } from './tackning.ts';

const GRAF = grafUr(LISTA);
const ALLA = [...GRUNDRUNDOR, ...OVRIGA].map((runda) => tackning(GRAF, runda));
const FILM: ReadonlyMap<string, Rad> = new Map(LISTA.rader.map((rad) => [rad.avtryck, rad]));

const utan = (lista: Lista, bort: (rad: Rad) => boolean): Lista => ({ ...lista, rader: lista.rader.filter((rad) => !bort(rad)) });
const grundbrister = (lista: Lista): string[] => {
  const graf = grafUr(lista);
  return GRUNDRUNDOR.flatMap((runda) => brister(tackning(graf, runda)));
};
/** Handlingarna som rundorna behöver men som kontraktet inte säger krävs. */
const utanKrav = (behovda: readonly string[], krav: Readonly<Record<string, { readonly kravs: boolean }>>): string[] =>
  behovda.filter((namn) => !krav[namn]?.kravs);
/** Korten som rundan begär och som har film, i ordning. */
const begarda = ({ steg: alla, spelning }: Tackning): unknown[] =>
  alla.flatMap((s, i) => (s.handling === 'ge-kort' && !spelning.luckor.includes(i) ? [s.lagger] : []));

/** Var i filmen biten börjar och slutar, läst ur listan och inte ur grafen. */
function bit({ kant, film }: Led): { rad: Rad; forsta: number; sista: number } {
  const rad = FILM.get(film.avtryck);
  assert.ok(rad, `${film.avtryck.slice(0, 12)} står inte i listan`);
  return { rad, forsta: film.start, sista: film.start + kant.rutor - 1 };
}
function stallning(rad: Rad, ruta: number): string | undefined {
  if (ruta === 0) return rad.fran;
  return ruta === rad.rutor - 1 ? rad.till : rad.skarvar?.find(([a, b]) => a <= ruta && ruta <= b)?.[2];
}

test('en händelse blir rätt steg, och handen väljer väg efter om nästa kort är säkert', () => {
  const vantan = { handling: 'vila', fran: VILAN, till: VILAN, vantar: true };
  const ge = (lagger: string, mal: object, sedan?: string): object => ({ handling: 'ge-kort', mal, lagger, ...(sedan ? { sedan } : {}) });
  assert.deepEqual(steg([{ typ: 'given', platser: [2, 5] }]), [
    ge('P2H1C1', { plats: 2, hand: 1, kort: 1 }), ge('P5H1C1', { plats: 5, hand: 1, kort: 1 }), ge('DC1', { kort: 1 }),
    ge('P2H1C2', { plats: 2, hand: 1, kort: 2 }), ge('P5H1C2', { plats: 5, hand: 1, kort: 2 }), ge('DC2', { kort: 2 }, SKON), vantan,
  ]);
  assert.deepEqual(steg([{ typ: 'delning', plats: 4, ur: 1, till: 2 }, { typ: 'kort', plats: 4, hand: 2, kort: 3 }]), [
    { handling: 'dela', mal: { plats: 4, hand: 2 } }, ge('P4H1C2', { plats: 4, hand: 1, kort: 2 }),
    ge('P4H2C2', { plats: 4, hand: 2, kort: 2 }, SKON), vantan, ge('P4H2C3', { plats: 4, hand: 2, kort: 3 }, SKON), vantan,
  ]);
  assert.deepEqual(steg([{ typ: 'dealerkort', kort: 3 }, { typ: 'utbetalning', plats: 2, riktning: 'ut' }, { typ: 'insamling', platser: [2] }]), [
    ge('DC3', { kort: 3 }, SKON), { handling: 'marker', mal: { plats: 2, riktning: 'ut' } },
    { handling: 'samla-in', fran: VILAN }, { handling: 'samla-in', mal: { plats: 2 } }, { handling: 'samla-in', till: VILAN },
  ]);
});

test('grundrundorna går att spela utan lucka', () => {
  assert.deepEqual(grundbrister(LISTA), []);
});

test('övriga rundor stannar aldrig, och har bara luckor som reservtrappan tar', () => {
  assert.deepEqual(OVRIGA.flatMap((runda) => brister(tackning(GRAF, runda), tarReserven)), []);
  // Reserven är aldrig täckning: varje steg är antingen en film i kedjan eller en lucka.
  for (const t of ALLA) {
    const spelade = new Set(t.spelning.led.flatMap(({ steg: i }) => (i === null ? [] : [i])));
    assert.deepEqual(t.steg.flatMap((_, i) => (spelade.has(i) ? [] : [i])), t.spelning.luckor, t.namn);
    assert.equal(t.medFilm, t.antal - t.luckor.length, t.namn);
  }
});

test('varje film i en kedja börjar i ställningen och versionen där den förra slutade', () => {
  for (const { namn, spelning: { led } } of ALLA) {
    assert.ok(led.length > 0, namn);
    let forra: string | undefined = VILAN;
    for (const ett of led) {
      const { rad, forsta, sista } = bit(ett), borjar = stallning(rad, forsta), vid = `${namn}: ${pekaUt(rad)}`;
      assert.ok(rad.niva !== undefined && rad.ur === undefined, `${vid} är parkerad eller en del`);
      assert.ok(borjar !== undefined && forra !== undefined, `${vid} är kapad utanför en skarv`);
      assert.ok(LISTA.poser[borjar]?.version, `${vid} börjar i en ställning som listan inte har`);
      assert.deepEqual(LISTA.poser[borjar], LISTA.poser[forra], vid);
      forra = stallning(rad, sista);
    }
    assert.equal(forra, VILAN, `${namn} slutar inte i vilan`);
  }
});

test('varje lagt kort är det som begärdes, i ordning', () => {
  for (const t of ALLA) {
    // Ett kort som filmen tar från bordet är en vändning, en titt eller en delning, inte ett kort ur skon.
    const lagda = t.spelning.led.flatMap((ett) => {
      const { rad, forsta, sista } = bit(ett);
      return (rad.kort ?? []).filter(({ rutor: [a, b], tar }) => a <= sista && b >= forsta && tar === undefined)
        .flatMap(({ rutor: [, b], lagger }) => (lagger !== undefined && b <= sista ? [lagger] : []));
    });
    assert.deepEqual(lagda, begarda(t), t.namn);
  }
});

test('handen går till handbytet bara före ett säkert kort', () => {
  const handbyten = new Set([...GRAF.ut.values()].flat().flatMap(({ handling, till }) => (handling === 'dra-kort' ? [till] : [])));
  let byten = 0;
  for (const { namn, steg: alla, spelning: { led } } of ALLA) {
    let senaste: number | null = null;
    for (const { kant, steg: i } of led) {
      if (i !== null) senaste = i;
      // Draget går också till handbytet, men från skon.
      if (!handbyten.has(kant.till) || kant.handling === 'dra-kort') continue;
      byten += 1;
      assert.ok(senaste !== null && alla[senaste]!.sedan === undefined, `${namn}: ett osäkert kort före handbytet`);
      assert.equal(alla[senaste + 1]?.handling, 'ge-kort', `${namn}: inget kort efter steg ${senaste + 1}`);
    }
  }
  assert.ok(byten > 0, 'ingen runda drar nästa kort på hemvägen');
});

test('efter ett osäkert kort går handen till skon, och vid en lucka till vilan', () => {
  for (const { namn, steg: alla, spelning: { led, luckor } } of ALLA) {
    // Ställningarna som handen når från ett spelat steg fram till nästa.
    const efter = new Map<number, string[]>();
    let senaste = -1;
    for (const { kant, steg: i } of led) {
      senaste = i ?? senaste;
      efter.set(senaste, [...(efter.get(senaste) ?? []), kant.till]);
    }
    for (const [i, { sedan }] of alla.entries()) {
      const lucka = luckor.includes(i), skaNa = lucka ? VILAN : sedan;
      let spelat = i;
      while (lucka && spelat >= 0 && !efter.has(spelat)) spelat -= 1;
      if (skaNa !== undefined) assert.ok(efter.get(spelat)?.includes(skaNa), `${namn}: handen når inte ${skaNa} efter steg ${i + 1}`);
    }
  }
});

test('varje handling som provrundorna behöver har kravs sant', (t) => {
  const grund = behovs(LISTA, GRUNDRUNDOR), ovriga = behovs(LISTA, OVRIGA);
  t.diagnostic(`Grundrundorna behöver: ${grund.join(', ')}`);
  t.diagnostic(`Övriga rundor behöver också: ${ovriga.filter((namn) => !grund.includes(namn)).join(', ')}`);
  // Det som en runda ber om behövs alltid. Vägarna däremellan, som draget, beror på paketet.
  const begars = GRUNDRUNDOR.flatMap((runda) => steg(runda.handelser)).map(({ handling }) => handling);
  assert.deepEqual([...new Set(begars)].filter((namn) => !grund.includes(namn)), []);
  assert.deepEqual(utanKrav(grund, HANDLINGAR), []);
});

test('en handling behövs precis när grundrundorna inte går utan dess filmer', () => {
  const namnen = [...new Set(LISTA.rader.flatMap(({ handling }) => handling ?? []))];
  const facit = namnen.filter((namn) => grundbrister(utan(LISTA, ({ handling }) => handling === namn)).length > 0);
  assert.deepEqual(behovs(LISTA, GRUNDRUNDOR), facit);
});

test('minsta mängden spelar grundrundorna, och ingen film går att ta bort', (t) => {
  const start = performance.now(), mangd = minsta(LISTA, GRUNDRUNDOR), tid = performance.now() - start;
  const per = Map.groupBy(mangd.rader, ({ handling }) => handling);
  t.diagnostic(`Minsta spelbara mängd: ${mangd.rader.length} hela filmer (${(tid / 1000).toFixed(1)} s att räkna)`);
  for (const [handling, rader] of per) t.diagnostic(`  ${handling}: ${rader.length}`);
  assert.deepEqual(grundbrister(mangd), []);
  for (const film of mangd.rader) assert.notDeepEqual(grundbrister(utan(mangd, (rad) => rad === film)), [], `${pekaUt(film)} behövs inte`);
});

test('utskriften: täckning, längd och luckor per runda', (t) => {
  for (const { namn, antal, medFilm, luckor, spelning: { rutor } } of ALLA) {
    const saknas = luckor.length > 0 ? `. Saknar film: ${luckor.map(medOrd).join('; ')}` : '';
    t.diagnostic(`${namn}: ${antal} steg, ${Math.round((100 * medFilm) / antal)} % med film, ${rutor} rutor, ${(rutor / LISTA.bilderPerSekund).toFixed(2)} s${saknas}`);
  }
  t.diagnostic('Markerna begärs bara i en runda, fast varje riktig runda har dem. Dealerns väntan räknas inte.');
  assert.ok(ALLA.every(({ antal, spelning }) => antal > 0 && spelning.rutor > 0));
});

test('fälls: utan draget stannar varje grundrunda vid första kortet', () => {
  const fel = grundbrister(utan(LISTA, ({ handling }) => handling === 'dra-kort'));
  assert.equal(fel.length, GRUNDRUNDOR.length);
  assert.ok(fel.includes('En spelare som står direkt, steg 1 (ge-kort, plats 2, hand 1, kort 1): filmen finns men går inte att nå'), fel.join('\n'));
});

test('fälls: utan ett enda kort får just de rundorna en lucka', () => {
  const fel = grundbrister(utan(LISTA, ({ kort }) => kort?.some(({ lagger }) => lagger === 'P3H1C5') ?? false));
  assert.equal(fel.length, 1);
  assert.match(fel[0]!, /^Kort 1 till 7 till plats 3 och till dealern, steg \d+ \(ge-kort, plats 3, hand 1, kort 5\): ingen film$/);
});

test('fälls: utan vändningen får varje grundrunda en lucka', () => {
  const fel = grundbrister(utan(LISTA, ({ handling }) => handling === 'vand-kort'));
  assert.equal(fel.length, GRUNDRUNDOR.length);
  for (const rad of fel) assert.match(rad, /, steg \d+ \(vand-kort\): ingen film$/);
});

test('fälls: kravs falskt för en handling som behövs', () => {
  const behovda = behovs(LISTA, GRUNDRUNDOR);
  for (const namn of behovda) assert.deepEqual(utanKrav(behovda, { ...HANDLINGAR, [namn]: { kravs: false } }), [namn]);
  assert.deepEqual(utanKrav(['okand'], HANDLINGAR), ['okand']);
});
