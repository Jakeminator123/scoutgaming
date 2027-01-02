// Hela rundor på paketets lista. Inget prov nämner ett antal ur paketet: talen skrivs ut och jämförs av den som läser.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Kortfoljd, Lista, Mal, Rad } from '@scout/innehall-rorelser/paket/format';
import { SKON, VILAN, grafUr } from '@scout/innehall-rorelser/paket/graf';
import type { Graf, Led, Steg } from '@scout/innehall-rorelser/paket/graf';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { HANDLINGAR } from '../kontrakt/handlingar.ts';
import { GRUNDRUNDOR, OVRIGA, steg } from './provrundor.ts';
import type { Runda } from './provrundor.ts';
import { behovs, brister, medOrd, minsta, pekaUt, tackning, tarReserven } from './tackning.ts';
import type { Tackning } from './tackning.ts';

type KortId = NonNullable<Kortfoljd['lagger']>;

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

/** En hel film på en liten påhittad lista, för reglerna som paketets egna filmer inte får avgöra. */
const film = (avtryck: string, handling: string, fran: string, rutor: number, till: string, mer: Partial<Rad> = {}): Rad =>
  ({ avtryck, kategori: 'prov', mapp: 'L1', niva: 1, fran, till, rutor, handling, segment: [avtryck], ...mer });
const BYTET = 'A2M';
/** Ett kort från handbytet till sin plats och vidare till `till`. */
const giv = (lagger: KortId, mal: Mal, till: string): Rad =>
  film(`${lagger}-${till}`, 'ge-kort', BYTET, 20, till, {
    mal, segment: [lagger, `${lagger}-${till}`], skarvar: [[8, 8, lagger]], kort: [{ rutor: [0, 6], lagger }],
  });
const VANDER = film('vander', 'vand-kort', VILAN, 30, VILAN, { kort: [{ rutor: [1, 20], tar: 'DC2', lagger: 'DC2' }] });
const FILMER: readonly Rad[] = [
  film('till-skon', 'till-skon', VILAN, 10, SKON), film('fran-skon', 'fran-skon', SKON, 10, VILAN), film('draget', 'dra-kort', SKON, 8, BYTET),
  ...[SKON, BYTET].flatMap((till) => [
    giv('P2H1C1', { plats: 2, hand: 1, kort: 1 }, till), giv('P2H1C2', { plats: 2, hand: 1, kort: 2 }, till),
    giv('DC1', { kort: 1 }, till), giv('DC2', { kort: 2 }, till),
  ]),
  film('andas', 'vila', VILAN, 20, VILAN), VANDER, film('samlar-forst', 'samla-in', VILAN, 5, 'S1'),
  film('samlar-tva', 'samla-in', 'S1', 5, 'S1', { mal: { plats: 2 } }), film('samlar-sist', 'samla-in', 'S1', 5, VILAN),
];
const liten = (rader: readonly Rad[] = FILMER): Lista => ({ ...LISTA, poser: {}, rader });
const LITEN_RUNDA: Runda = { namn: 'Liten', handelser: [{ typ: 'given', platser: [2] }, { typ: 'vandning' }, { typ: 'insamling', platser: [2] }] };
const litenTackning = (rader?: readonly Rad[], handelser = LITEN_RUNDA.handelser): Tackning => tackning(grafUr(liten(rader)), { namn: 'Liten', handelser });
const utanFilm = (...borta: string[]): Rad[] => FILMER.filter(({ avtryck }) => !borta.includes(avtryck));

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
  // Källhanden sägs bara när den inte är handen närmast före, som i listan.
  const delar = (ur: 1 | 2 | 3, till: 2 | 3 | 4): unknown => steg([{ typ: 'delning', plats: 4, ur, till }]).slice(0, 2);
  assert.deepEqual(delar(2, 3), [{ handling: 'dela', mal: { plats: 4, hand: 3 } }, ge('P4H2C2', { plats: 4, hand: 2, kort: 2 })]);
  assert.deepEqual(delar(1, 3), [{ handling: 'dela', mal: { plats: 4, hand: 3, franHand: 1 } }, ge('P4H1C2', { plats: 4, hand: 1, kort: 2 })]);
  assert.deepEqual(steg([{ typ: 'dealerkort', kort: 3 }, { typ: 'utbetalning', plats: 2, riktning: 'ut' }, { typ: 'insamling', platser: [2] }]), [
    ge('DC3', { kort: 3 }, SKON), { handling: 'marker', mal: { plats: 2, riktning: 'ut' } },
    { handling: 'samla-in', fran: VILAN }, { handling: 'samla-in', mal: { plats: 2 } }, { handling: 'samla-in', till: VILAN },
  ]);
  assert.deepEqual(steg([{ typ: 'insatserna-stangs' }, { typ: 'erbjuden-forsakring' }, { typ: 'kontroll' }, { typ: 'forsakring', plats: 2, riktning: 'in' }, { typ: 'vandning' }]), [
    { handling: 'svep' }, { handling: 'erbjud-forsakring' }, vantan, { handling: 'titta' },
    { handling: 'forsakring', mal: { plats: 2, riktning: 'in' } }, { handling: 'vand-kort' },
  ]);
});

test('rundorna ber om varje kort till varje plats, och om det som händer ibland', () => {
  const begars = (rundor: readonly Runda[]) => new Set(rundor.flatMap(({ handelser }) => steg(handelser)).map(medOrd));
  const nr = [1, 2, 3, 4, 5, 6, 7], [grund, ovriga] = [begars(GRUNDRUNDOR), begars(OVRIGA)];
  const krav = [...nr.flatMap((plats) => [...nr.map((k) => `ge-kort, plats ${plats}, hand 1, kort ${k}`), `samla-in, plats ${plats}`]), ...nr.map((k) => `ge-kort, kort ${k}`), 'vand-kort'];
  assert.deepEqual(krav.filter((ett) => !grund.has(ett)), []);
  assert.ok(GRUNDRUNDOR.some(({ handelser }) => handelser.some((h) => h.typ === 'given' && h.platser.length === nr.length)), 'inget fullt bord');
  const ibland = [
    'svep', 'erbjud-forsakring', 'titta', 'forsakring, plats 2, in', 'forsakring, plats 2, ut', 'marker, plats 2, ut',
    ...[2, 3, 4].flatMap((hand) => [`dela, plats 4, hand ${hand}`, `ge-kort, plats 4, hand ${hand}, kort 2`, `ge-kort, plats 4, hand ${hand}, kort 3`]),
    'ge-kort, plats 4, hand 1, kort 3', 'dela, plats 4, hand 3, ur hand 1',
  ];
  assert.deepEqual(ibland.filter((ett) => !ovriga.has(ett)), []);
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

test('reservtrappan tar marker, försäkringsmarker, och en delning från en annan hand än den närmast före, men inget annat', () => {
  const [plats, riktning] = [2, 'ut'] as const;
  const tas: Steg[] = [
    { handling: 'marker', mal: { plats, riktning } }, { handling: 'forsakring', mal: { plats, riktning } },
    { handling: 'dela', mal: { plats, hand: 3, franHand: 1 } }, { handling: 'dela', mal: { plats, hand: 4, franHand: 2 } },
  ];
  const kravs: Steg[] = [
    ...([2, 3, 4] as const).flatMap((hand): Steg[] => [{ handling: 'dela', mal: { plats, hand } }, { handling: 'ge-kort', mal: { plats, hand, kort: 3 } }]),
    { handling: 'dela', mal: { plats, hand: 3, franHand: 2 } }, { handling: 'ge-kort', mal: { kort: 3 } },
    ...Object.keys(HANDLINGAR).filter((handling) => handling !== 'marker' && handling !== 'forsakring').map((handling) => ({ handling })),
  ];
  assert.deepEqual([tas.filter((s) => !tarReserven(s)), kravs.filter(tarReserven)], [[], []]);
});

test('täckningen räknar varken väntan eller steg efter ett stopp', () => {
  const tal = ({ steg: alla, antal, medFilm, luckor }: Tackning) => [alla.length, antal, medFilm, luckor.length];
  assert.deepEqual(tal(litenTackning()), [9, 8, 8, 0]);
  assert.deepEqual(tal(litenTackning(utanFilm('vander'))), [9, 8, 7, 1]);
  // Vändningen är steg 6, efter fyra kort och en väntan. Insamlingen efter den har film men spelas aldrig.
  assert.deepEqual(tal(litenTackning([...utanFilm('vander'), { ...VANDER, fran: 'X' }])), [9, 8, 4, 0]);
});

test('felet säger varför rundan stannar', () => {
  const fel = (...x: Parameters<typeof litenTackning>) => brister(litenTackning(...x));
  assert.deepEqual(fel(utanFilm('draget')), ['Liten, steg 1 (ge-kort, plats 2, hand 1, kort 1): filmen finns men går inte att nå']);
  const utanVag = [...utanFilm('fran-skon', 'vander'), giv('DC3', { kort: 3 }, SKON)];
  assert.deepEqual(fel(utanVag, [{ typ: 'dealerkort', kort: 3 }, { typ: 'vandning' }]), ['Liten, steg 2 (vand-kort): ingen film, och handen når inte vilan']);
  const fast = [...FILMER, giv('DC3', { kort: 3 }, 'X')];
  assert.deepEqual(fel(fast, [{ typ: 'dealerkort', kort: 3 }]), [`Liten, steg 1 (ge-kort, kort 3): filmen finns men handen når inte ${SKON} efteråt`]);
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

test('vändningen, titten och delningen har sina kort i kedjan', () => {
  for (const { namn, steg: alla, spelning: { led, luckor } } of ALLA) {
    for (const [i, { handling, mal }] of alla.entries()) {
      if (!['vand-kort', 'titta', 'dela'].includes(handling) || luckor.includes(i)) continue;
      const flyttat = led.filter((ett) => ett.steg === i).map(bit).flatMap(({ rad, forsta, sista }) => (rad.kort ?? []).flatMap(({ rutor: [a, b], tar, lagger }) => [
        ...(tar && forsta <= a && a <= sista ? [`tar ${tar}`] : []), ...(lagger && forsta <= b && b <= sista ? [`lägger ${lagger}`] : []),
      ]));
      const ska = handling === 'dela' ? [`tar P${mal!.plats}H${mal!.franHand ?? mal!.hand! - 1}C2`, `lägger P${mal!.plats}H${mal!.hand}C1`] : ['tar DC2', 'lägger DC2'];
      assert.deepEqual(flyttat, ska, `${namn}, steg ${i + 1} (${medOrd(alla[i]!)})`);
    }
  }
});

/** Där handen går till handbytet fast nästa kort inte är säkert. Från skon går den dit med ett kort som någon har bett om. */
function osakraByten(graf: Graf, { namn, steg: alla, spelning: { led } }: Tackning): string[] {
  const givar = [...graf.ut.values()].flat().filter(({ handling, lagger, fran }) => handling === 'ge-kort' && lagger && fran !== SKON && fran !== VILAN);
  const handbyten = new Set(givar.map(({ fran }) => fran));
  let senaste = -1;
  return led.flatMap(({ kant, steg: i }) => {
    senaste = i ?? senaste;
    if (!handbyten.has(kant.till) || kant.fran === SKON) return [];
    const sakert = alla[senaste]?.sedan === undefined && alla[senaste + 1]?.handling === 'ge-kort';
    return sakert ? [] : [`${namn}: handbytet efter steg ${senaste + 1}`];
  });
}

test('handen går till handbytet bara före ett säkert kort', () => {
  assert.deepEqual(ALLA.flatMap((t) => osakraByten(GRAF, t)), []);
  // Ett paket får sakna klippen som drar nästa kort på hemvägen, så att regeln fäller prövas på den lilla listan.
  const graf = grafUr(liten()), t = tackning(graf, LITEN_RUNDA);
  assert.deepEqual(osakraByten(graf, t), []);
  assert.deepEqual(osakraByten(graf, { ...t, steg: t.steg.map((s) => ({ ...s, sedan: SKON })) }), [1, 2, 3].map((nr) => `Liten: handbytet efter steg ${nr}`));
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

test('minsta mängden behåller den lägsta nivån, och säger till när rundorna inte går', () => {
  const [lag, hog] = [VANDER, { ...VANDER, avtryck: 'kortare', segment: ['kortare'], rutor: 25, niva: 3 }];
  const vander: Runda[] = [{ namn: 'Vänder', handelser: [{ typ: 'vandning' }] }];
  for (const rader of [[lag, hog], [hog, lag]]) assert.deepEqual(minsta(liten(rader), vander).rader, [lag]);
  assert.throws(() => minsta(liten(utanFilm('vander')), vander), /går inte att spela ens med alla filmer/);
  assert.throws(() => minsta(liten(utanFilm('draget')), [LITEN_RUNDA]), /går inte att spela ens med alla filmer/);
  assert.equal(pekaUt({ ...VANDER, avtryck: '0123456789abcdef' }), `0123456789ab (prov, ${VILAN} till ${VILAN})`);
});

test('utskriften: täckning, längd och luckor per runda', (t) => {
  for (const { namn, antal, medFilm, luckor, spelning: { rutor } } of ALLA) {
    const saknas = luckor.length > 0 ? `. Saknar film: ${luckor.map(medOrd).join('; ')}` : '';
    t.diagnostic(`${namn}: ${antal} steg, ${Math.round((100 * medFilm) / antal)} % med film, ${rutor} rutor, ${(rutor / LISTA.bilderPerSekund).toFixed(2)} s${saknas}`);
  }
  t.diagnostic('Markerna begärs bara i en runda, fast varje riktig runda har dem. Dealerns väntan räknas inte.');
  assert.ok(ALLA.every(({ antal, spelning }) => antal > 0 && spelning.rutor > 0));
});

test('fälls: utan filmerna för delningen, titten och korten till hand 4 får övriga rundor brister, trots reserven', () => {
  const borta = ({ handling, mal }: Pick<Steg, 'handling' | 'mal'>): boolean => handling === 'dela' || handling === 'titta' || (handling === 'ge-kort' && mal?.hand === 4);
  const kravs = (s: Steg): boolean => borta(s) && s.mal?.franHand === undefined;
  const graf = grafUr(utan(LISTA, ({ handling = '', mal }) => borta({ handling, ...(mal && { mal }) })));
  const vantat = OVRIGA.flatMap(({ namn, handelser }) => steg(handelser).flatMap((s, i) => (kravs(s) ? [`${namn}, steg ${i + 1} (${medOrd(s)}): ingen film`] : [])));
  assert.ok(vantat.length > 0);
  assert.deepEqual(OVRIGA.flatMap((runda) => brister(tackning(graf, runda), tarReserven)), vantat);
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
