// Samma inspelade hand mot nio scener: det som visas, sparas och skickas är detsamma vad scenen än gör. Tiden och uppspelaren är provets.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packaBakning } from '@scout/innehall-rigg/bakfil';
import type { Spelscen } from '@scout/innehall-scener/format';
import { type Scenlage, type Scenspelarval, type Scenyta, skapaScenspelare } from '../scenspelaren.ts';
import { korttider } from '../klocka.ts';
import { lugn, oppnat } from './oppnat.ts';
import { bildensKort, DELNINGEN, GRANNARNA, ordnade, type Ram, RUNDAN, spela, type Uppspelat } from './rundan.ts';
import { bakningen, filen, type Filmsatt, FILMSCENEN, filmfilen, KLIPPEN, las, provyta, RORELSERNA, SCENEN } from './scen.ts';

type Over = Partial<Scenspelarval> & { ritar?: boolean; slapar?: number; klar?: Promise<void>; film?: Filmsatt };
/** En scen vid det öppnade bordet. */
function scenen(h: Uppspelat, { ritar = true, slapar = 0, klar = Promise.resolve(), film = 'hel', ...over }: Over = {}) {
  const nu = (): number => h.bord.scenen.nu();
  const ytan = provyta(nu, { ritar, slapar, klar, film, tid: h.tid });
  const lagen: Scenlage[] = [], hamtat: string[] = [];
  let falla: (orsak: string) => void = () => assert.fail('scenen är inte öppnad');
  const val: Scenspelarval = {
    kalla: h.bord.scenen, scen: SCENEN, klipp: [], telefon: false, lugn: false, tid: h.tid, synlig: () => true,
    async oppna(fel) { falla = fel; return ytan.yta; },
    hamta: async (adress) => filen(adress), ...over, vidLage: (lage) => { if (lagen.at(-1) !== lage) lagen.push(lage); },
  };
  const { hamta } = val;
  val.hamta = (adress, avbryt) => { hamtat.push(adress); return hamta(adress, avbryt); };
  const spelare = skapaScenspelare(val, las);
  return { ...ytan, spelare, lagen, hamtat, nu, falla: () => falla('grafiken försvann'), bild: () => bildensKort(h.bord.las().bild) };
}
type Scen = ReturnType<typeof scenen>;
const id = (kort: readonly { readonly id: string }[]): string[] => kort.map((ett) => ett.id).sort();

const UTAN = await spela(null);
/** Tiden dealern som mest får ligga efter ett kort. */
const SLAPP_MS = 350;
/** Insamlingen: bordet är tomt genast, och dealern tar korten ett efter ett. */
const SAMLAS_IN = 14_000;
/**
 * Så många ms får ett kort ligga i scenen före bordets summa. Det här delas i samma stund som dealerns kort vänds, och ligger
 * före så länge som handen är på väg tillbaka. Alla andra får 0.
 */
const FORE_MS: Readonly<Record<string, number>> = { 'P4H1C3 8♠': 310 };
const utskrivna = (kort: readonly Parameters<typeof ordnade>[0][number][]): string[] => ordnade(kort).map(({ id: namn, motiv }) => `${namn} ${motiv ? motiv.r + motiv.s : 'baksidan'}`);
/** Spelar rundan med scenen och prövar att bordet är orört, och att scenens kort är bordets så länge den syns. */
async function samma(bygg: (h: Uppspelat) => Over, slut: Scenlage, vid?: (nu: number, scen: Scen) => void, trangt: typeof FORE_MS | 'exakt' = {}): Promise<Scen> {
  let scen: Scen | null = null;
  const senast: string[][] = [], forst = new Map<string, number>();
  const med = await spela(async (h) => {
    scen = scenen(h, bygg(h));
    await lugn();
  }, (nu) => {
    const { spelare, bild, ligger, brott } = scen!;
    vid?.(nu, scen!);
    assert.deepEqual(brott, [], `${nu} ms`);
    if (spelare.lage() !== 'dealer') return assert.deepEqual(spelare.ligger(), [], `${nu} ms`);
    assert.deepEqual([...spelare.ligger()].sort(), id(bild()), `${nu} ms`);
    // Det som är ritat, också vilken sida som är upp, och inte bara planens lista.
    const pa = utskrivna(bild()), ritat = utskrivna(ligger());
    // På film lägger klockan korten, så där skiljer det inte en enda bild.
    if (trangt === 'exakt') return nu < SAMLAS_IN ? assert.deepEqual(ritat, pa, `${nu} ms`) : undefined;
    senast.push(pa);
    const kravs = senast.at(-1 - SLAPP_MS / 10) ?? [];
    assert.deepEqual(kravs.filter((ett) => pa.includes(ett) && !ritat.includes(ett)), [], `${nu} ms: kortet ligger på bordet men inte i scenen`);
    if (nu >= SAMLAS_IN) return;
    for (const ett of ritat.filter((en) => !pa.includes(en))) {
      if (!forst.has(ett)) forst.set(ett, nu);
      assert.ok(nu - forst.get(ett)! < ({ ...FORE_MS, ...trangt }[ett] ?? 0), `${nu} ms: ${ett} syns i scenen före bordets summa`);
    }
  });
  assert.deepEqual(med, UTAN);
  assert.equal(scen!.spelare.lage(), slut);
  return scen!;
}

test('ingen dealer i 3D: inget öppnas och inget hämtas', async () => {
  for (const scen of [{ ...SCENEN, dealer: { slag: 'stillbild' } }, { ...SCENEN, filer: { ...SCENEN.filer, bord: null } }] as Spelscen[]) {
    const { hamtat, lagen } = await samma(() => ({ scen, oppna: () => assert.fail('3D-koden ska inte läsas') }), 'platt');
    assert.deepEqual([hamtat, lagen], [[], ['platt']]);
  }
});

test('filerna saknas: utan en enda vila syns hon inte, och bordet är platt', async () => {
  const { lagen, stangd } = await samma(() => ({ hamta: async () => { throw new Error('404'); } }), 'platt');
  assert.deepEqual([lagen, stangd()], [['platt'], true]);
});

test('ingen första bild: efter 30 sekunder stängs scenen, och en sen bild öppnar den inte', async () => {
  let klar = (): void => {};
  const h = oppnat(() => assert.fail('inget kommando ska skickas'));
  const scen = scenen(h, { klar: new Promise((gor) => { klar = gor; }) });
  await h.gaLugnt(29_999);
  assert.deepEqual([scen.spelare.lage(), scen.stangd()], ['hamtar', false]);
  await h.gaLugnt(1);
  klar();
  await lugn();
  assert.deepEqual([scen.lagen, scen.stangd(), scen.brott], [['platt'], true, []]);
  h.bord.stang();
  assert.equal(h.timrar.size, 0);
  // Rundan slutar före de 30 sekunderna.
  await samma(() => ({ klar: new Promise(() => {}) }), 'hamtar');
  // 3D-koden som aldrig kommer.
  await samma(() => ({ oppna: () => new Promise(() => {}) }), 'hamtar');
});

test('en hämtning som hänger: kortet glider dit utan henne, och resten av handen har hon med sig', async () => {
  const { spelat, hamtat } = await samma(() => ({ hamta: (adress) => (adress === 'ge-kort-3' || adress === 'ge-kort-4-1-1' ? new Promise(() => {}) : Promise.resolve(filen(adress))) }), 'dealer');
  const korten = spelat.map(({ led }) => led.filter(({ lagger }) => lagger).map(({ lagger, kast, bakning }) => [lagger!.id, kast, bakning !== null]));
  assert.deepEqual(korten.find(({ length }) => length > 0), [['P4H1C1', true, false], ['P4H1C2', false, true], ['DC1', false, true], ['DC2', false, true]]);
  assert.ok(hamtat.filter((adress) => adress === 'ge-kort-4-1-1').length <= 3, 'ett försök till när en plan behöver den, och aldrig fler än tre');
});

test('en trasig fil är som en fil som saknas', async () => {
  const { spelat } = await samma(() => ({ hamta: async (adress) => filen(adress === 'till-skon' || adress === 'ge-kort-1' ? 'skräp' : adress) }), 'dealer', undefined,
    // Kortet efter glider i 600 ms, och given är tre gånger så snabb som en riktig.
    { 'P4H1C2 7♠': 60 });
  assert.ok(spelat.some(({ led }) => led.some(({ bakning }) => bakning === null)) && spelat.some(({ led }) => led.some(({ bakning }) => bakning !== null)));
});

test('en dold flik: korten läggs direkt på sin tid, och hon fortsätter på rutan för nu när fliken syns igen', async () => {
  let synlig = false;
  const { spelat, lagt, stallt } = await samma(() => ({ synlig: () => synlig }), 'dealer', (nu, { spelare, spelat: hittills }) => {
    if (nu < 7_000 || synlig) return;
    assert.deepEqual(hittills, []);
    synlig = true;
    spelare.synsIgen();
  });
  assert.ok(lagt.length >= 4 && lagt.every((nu) => nu <= 7_000), String(lagt));
  assert.ok(spelat.length > 0 && stallt.includes(7_000));
});

test('scenen blir klar exakt på en skarv: korten före ligger direkt, och resten delas ut', async () => {
  // Ett korts tid, turens, dealerns sista kort och insamlingen.
  const [ettKort] = korttider(RUNDAN[1]![2]!);
  for (const skarv of [ettKort!.syns, 5_000, 6_500, 9_000, 14_000]) {
    let forst: number | null = null;
    const { stangd } = await samma((h) => ({ klar: new Promise((klar) => { h.tid.satt(klar, skarv); }) }), 'dealer', (nu, { spelare }) => {
      if (spelare.lage() === 'dealer') forst ??= nu;
    });
    assert.deepEqual([forst! - skarv < 20, stangd()], [true, false], String(skarv));
  }
});

test('tappad grafik mitt i given: scenen stängs och är platt resten av besöket', async () => {
  const { lagen, stangd } = await samma(() => ({}), 'platt', (nu, { falla }) => { if (nu >= 3_000) falla(); });
  assert.deepEqual([lagen, stangd()], [['dealer', 'platt'], true]);
});

test('en uppspelare som alltid kastar, var den än gör det', async () => {
  const kastar = (): never => { throw new Error('trasig'); };
  const { yta } = provyta(() => 0);
  const trasiga: Partial<Scenyta>[] = [
    { klar: Promise.reject(new Error('trasig')) }, { docka: kastar }, { docka: () => Promise.reject(new Error('trasig')) }, { bytTillbehor: kastar },
    { docka: async () => ({ spela: kastar, stall: kastar, fortsatt: kastar, ruta: kastar, rutor: kastar }) as never }, { lagg: kastar },
  ];
  for (const [nr, del] of trasiga.entries()) {
    del.klar?.catch(() => {});
    const trasig = { ...yta, klar: Promise.resolve(), stang: kastar, ...del };
    await samma(() => ({ oppna: async () => trasig, ...(del.lagg && { lugn: true }) }), 'platt').catch((fel: unknown) => { throw new Error(`fall ${nr}`, { cause: fel }); });
  }
  await samma(() => ({ oppna: kastar }), 'platt');
  await samma(() => ({ hamta: kastar }), 'platt');
});

test('utan en enda ritad bild ligger varje kort på sin tid, och allt vid turnAt', async () => {
  for (const ramar of [RUNDAN, DELNINGEN]) {
    const h = oppnat(() => assert.fail('inget kommando ska skickas'));
    const scen = scenen(h, { ritar: false });
    await lugn();
    let nu = 0;
    for (const [vid, lage, presentation] of ramar) {
      await h.gaLugnt(vid - nu);
      nu = vid;
      h.lage(lage, presentation);
      if (presentation?.kind !== 'plan') continue;
      for (const tid of new Set([...korttider(presentation).map(({ syns }) => syns), lage.plan!.turnAt])) {
        await h.gaLugnt(tid - nu);
        nu = tid;
        assert.deepEqual(id(scen.ligger()), id(scen.bild()), `${tid} ms`);
      }
    }
    assert.deepEqual([scen.brott, scen.spelare.lage()], [[], 'dealer']);
    h.bord.stang();
    scen.spelare.stang();
  }
});

test('ligger hon bara några rutor efter får hon fortsätta, men vid turnAt ligger allt', async () => {
  const h = oppnat(() => assert.fail('inget kommando ska skickas'));
  // Utan egen film, och utan vägen från skon, vänds det dolda kortet på sin sista tid, samma som turnAt.
  const scen = scenen(h, { slapar: 200, scen: { ...SCENEN, rorelser: RORELSERNA.filter(({ handling }) => !['vand-kort', 'fran-skon'].includes(handling)) } });
  await lugn();
  const [, , [vid, lage, plan]] = RUNDAN as unknown as [Ram, Ram, Ram];
  await h.gaLugnt(vid);
  h.lage(lage, plan);
  await h.gaLugnt(2_499);
  const dolt = () => scen.ligger().find((kort) => kort.id === 'DC2')!.motiv;
  const fore = [dolt(), scen.stallt.length];
  await h.gaLugnt(1);
  assert.deepEqual([fore, dolt(), scen.stallt.length], [[null, 0], { r: '9', s: '♠' }, 1]);
  scen.spelare.stang();
  h.bord.stang();
});

test('hämtningar som aldrig svarar släpper sin plats efter 10 sekunder, så att de andra rörelserna kommer fram', async () => {
  const h = oppnat(() => assert.fail('inget kommando ska skickas')), fyra = RORELSERNA.slice(1, 5).map(({ fil }) => fil);
  const scen = scenen(h, { hamta: (adress) => (fyra.includes(adress) ? new Promise(() => {}) : Promise.resolve(filen(adress))) });
  h.lage(RUNDAN[0]![1]);
  await h.gaLugnt(9_000);
  assert.deepEqual(scen.hamtat, ['vila', ...fyra]);
  await h.gaLugnt(1_100);
  assert.deepEqual(scen.hamtat.toSorted(), RORELSERNA.map(({ fil }) => fil).sort());
  scen.spelare.stang();
  h.bord.stang();
});

test('en ny plan mitt i en gammal: den gamla slutar, och dess kort ligger innan den nya börjar', async () => {
  const h = oppnat(() => assert.fail('inget kommando ska skickas'));
  const scen = scenen(h);
  await lugn();
  const [[, given, giv], [, delad, delningen]] = DELNINGEN as [Ram, Ram];
  h.lage(given, giv);
  await h.gaLugnt(3_000);
  assert.ok(scen.ligger().length < 4, 'given pågår');
  // Servern skickar nästa plan tidigare än den första sa.
  h.lage({ ...delad, serverNow: 3_000, plan: { ...delad.plan!, startAt: 3_000, endAt: 8_000, turnAt: 8_000 } }, { ...delningen!, startAt: 3_000, endAt: 8_000 });
  await h.gaLugnt(10);
  assert.deepEqual([scen.spelat.length, scen.spelat.at(-1)!.bord!.length], [scen.spelat.length, 4]);
  assert.deepEqual(id(scen.spelat.at(-1)!.bord!), ['DC1', 'DC2', 'P4H1C1', 'P4H1C2']);
  await h.gaLugnt(5_000);
  assert.deepEqual([id(scen.ligger()), scen.brott], [['DC1', 'DC2', 'P4H1C1', 'P4H1C2', 'P4H2C1', 'P4H2C2'], []]);
  scen.spelare.stang();
  h.bord.stang();
});

test('en ram mitt i planen börjar inte om, en ny anslutning ställer henne på rutan för nu, och mindre rörelse ger bara kort', async () => {
  const [[, , ], [, given, plan]] = RUNDAN as unknown as [Ram, Ram];
  const start = async (over: Over = {}) => {
    const h = oppnat(() => assert.fail('inget kommando ska skickas'));
    const scen = scenen(h, over);
    await lugn();
    h.lage(given, plan);
    await h.gaLugnt(3_000);
    return { h, scen };
  };
  const { h, scen } = await start();
  const fore = scen.spelat.length;
  h.lage({ ...given, version: 3, serverNow: 3_000 }, plan);
  await h.gaLugnt(10);
  assert.equal(scen.spelat.length, fore);
  h.hand('close', { code: 1006, reason: '' });
  await h.gaLugnt(1_000);
  h.lage({ ...given, version: 3, serverNow: 4_010 }, plan);
  await h.gaLugnt(10);
  assert.deepEqual([scen.spelat.length, scen.stallt.at(-1)! >= 4_010], [fore + 1, true]);
  // Hon får lägga ett kort lite före dess tid, men aldrig efter.
  const pa = id(scen.ligger());
  assert.ok(pa.length >= 2 && id(scen.bild()).every((ett) => pa.includes(ett)), String(pa));
  const lugnt = (await start({ lugn: true })).scen;
  assert.deepEqual([lugnt.spelat, id(lugnt.ligger()), id(lugnt.bild()).length > 0], [[], id(lugnt.bild()), true]);
  // Bara vilan hämtas. Hon rör sig ändå inte.
  assert.deepEqual(lugnt.hamtat, ['vila']);
});

test('efter stang är allt stängt: ingen timer, ingen lyssnare och ingen hämtning, och ett sent svar gör inget', async () => {
  for (const nar of ['direkt', 'mitt i', 'medan 3D-koden läses'] as const) {
    const h = oppnat(() => assert.fail('inget kommando ska skickas'));
    const hanger: AbortSignal[] = [];
    let svara = (): void => {};
    const scen = scenen(h, {
      hamta(adress, avbryt) {
        if (!adress.startsWith('ge-kort')) return Promise.resolve(filen(adress));
        hanger.push(avbryt);
        return new Promise(() => {});
      },
      ...(nar === 'medan 3D-koden läses' && { klar: new Promise<void>((klar) => { svara = klar; }) }),
    });
    if (nar !== 'direkt') await lugn();
    const [, lage, plan] = RUNDAN[1]!;
    h.lage(lage, plan);
    if (nar !== 'direkt') await h.gaLugnt(1_600);
    const fore = [...scen.lagen];
    scen.spelare.stang();
    scen.spelare.stang();
    svara();
    h.bord.stang();
    await lugn();
    assert.deepEqual([h.timrar.size, scen.brott, scen.lagen, scen.spelare.ligger()], [0, [], fore, []], nar);
    assert.deepEqual([scen.stangd(), hanger.length > 0, hanger.every(({ aborted }) => aborted)], [true, true, true], nar);
    scen.spelare.synsIgen();
    assert.equal(h.timrar.size, 0, nar);
  }
});

test('de packade filerna läses med den riktiga läsaren, telefonen får sin lättare docka, och vilorna hämtas först', async () => {
  const h = oppnat(() => assert.fail('inget kommando ska skickas'));
  const packade = new Map(await Promise.all(RORELSERNA.map(async (rad) => [rad.fil, await packaBakning(bakningen(rad))] as const)));
  const dockor: string[] = [], { yta } = provyta(() => h.bord.scenen.nu());
  let framme = (): void => {};
  const klar = new Promise<void>((gor) => { framme = gor; });
  const spelare = skapaScenspelare({
    kalla: h.bord.scenen, scen: SCENEN, klipp: [], telefon: true, lugn: false, tid: h.tid, synlig: () => true,
    oppna: async () => ({ ...yta, docka: (val) => { dockor.push(val.fil, val.vila!.huvud.handling); return yta.docka(val); } }),
    hamta: async (adress) => packade.get(adress)!, vidLage: () => framme(),
  });
  h.lage(RUNDAN[0]![1]);
  await klar;
  assert.deepEqual([spelare.lage(), dockor], ['dealer', ['lilla-dockan', 'vila']]);
  spelare.stang();
  h.bord.stang();
});

/** Ett bord med en dealer på film. */
const PA_FILM: Over = { scen: FILMSCENEN, klipp: KLIPPEN, hamta: async (adress) => filmfilen(adress) };
/** När varje kort kom och försvann, i scenspelarens egen lista. */
function foljden(): { tider: string[]; vid: (nu: number, scen: Scen) => void } {
  const tider: string[] = [];
  let fore = '';
  return { tider, vid(nu, { spelare }) { const nytt = [...spelare.ligger()].sort().join(' '); if (nytt !== fore) tider.push(`${nu} ${fore = nytt}`); } };
}

test('samma händelser med platt bord, docka och film ger samma kort på samma tider, också när filmen är bildlös, hänger eller kastar', async () => {
  const docka = foljden();
  await samma(() => ({}), 'dealer', docka.vid);
  assert.ok(docka.tider.length === 6, docka.tider.join('\n'));
  for (const film of ['hel', 'bildlos', 'hanger', 'kastar'] as const) {
    const filmens = foljden();
    // Mot det platta bordet prövas varje kort i bilden var tionde ms, och allt som bordet visar och skickar.
    const { filmat, bilder } = await samma(() => ({ ...PA_FILM, film }), 'dealer', filmens.vid, 'exakt');
    assert.deepEqual(filmens.tider, docka.tider, film);
    if (film !== 'hel') continue;
    const spelade = filmat.slice(1).flatMap(({ led }) => led.map(({ film: fil }) => fil));
    assert.deepEqual(spelade.filter((fil) => fil.startsWith('film-ge-kort')), ['film-ge-kort-4-1-1', 'film-ge-kort-4-1-2', 'film-ge-kort-1', 'film-ge-kort-2', 'film-ge-kort-4-1-3']);
    assert.ok(bilder.some(({ film: fil, ihanden }) => fil === 'film-ge-kort-1' && ihanden));
  }
  // Trasiga spår och filer som inte finns tar bara bort handen.
  for (const hamta of [async (adress: string) => filen(adress.startsWith('spar-') ? '{"form":1}' : adress), async (adress: string) => { if (adress !== 'film-vila') throw new Error('404'); return filen(adress); }]) {
    const filmens = foljden();
    const { filmat } = await samma(() => ({ ...PA_FILM, hamta }), 'dealer', filmens.vid, 'exakt');
    assert.deepEqual([filmens.tider, filmat.flatMap(({ led }) => led).filter(({ film }) => film.startsWith('film-ge-kort'))], [docka.tider, []]);
  }
});

/** `GRANNARNA` med en scen. Svaret är bordets kort och knappar vid varje tid som planerna har. Scenens kort prövas vid samma tider. */
async function grannarna(over: Over): Promise<{ sett: { tid: number; kort: string[]; knappar: unknown }[]; scen: Scen }> {
  const h = oppnat(() => assert.fail('inget kommando ska skickas'));
  const scen = scenen(h, over);
  await lugn();
  const sett: { tid: number; kort: string[]; knappar: unknown }[] = [];
  let nu = 0;
  for (const [vid, lage, presentation] of GRANNARNA) {
    await h.gaLugnt(vid - nu);
    h.lage(lage, presentation);
    nu = vid;
    // Scenen tar ramen strax efter bordet.
    for (const tid of new Set([vid + 10, ...korttider(presentation!).map(({ syns }) => syns), lage.plan!.turnAt])) {
      await h.gaLugnt(tid - nu);
      nu = tid;
      sett.push({ tid, kort: utskrivna(scen.bild()), knappar: h.bord.las().bild!.knappar });
      if (scen.spelare.lage() !== 'dealer') continue;
      assert.deepEqual([...scen.spelare.ligger()].sort(), id(scen.bild()), `${tid} ms`);
      if (tid === lage.plan!.turnAt) assert.deepEqual(utskrivna(scen.ligger()), utskrivna(scen.bild()), `${tid} ms`);
    }
  }
  assert.deepEqual(scen.brott, []);
  scen.spelare.stang();
  h.bord.stang();
  return { sett, scen };
}

test('två grannar delar till fyra händer, också ur hand 1: samma kort, tider och knappar med docka, med film och utan en första bild', async () => {
  // Den första bilden kommer aldrig. Då är bordet platt hela handen.
  const { sett, scen } = await grannarna({ klar: new Promise(() => {}) });
  assert.ok(!scen.lagen.includes('dealer'));
  // Åtta händer med två kort var, och dealerns två. Den sista delningen på plats 4 tog kortet i hand 1, inte i hand 3.
  assert.equal(sett.at(-1)!.kort.length, 18);
  const kortet = (ram: number, plats: string) => sett.find(({ tid }) => tid === GRANNARNA[ram]![1].plan!.turnAt)!.kort.find((ett) => ett.startsWith(plats))!.split(' ')[1];
  assert.equal(kortet(3, 'P4H4C1'), kortet(2, 'P4H1C2'));
  for (const over of [{}, PA_FILM, { ...PA_FILM, film: 'bildlos' }, { ...PA_FILM, film: 'hanger' }] as const) {
    const med = await grannarna(over);
    assert.deepEqual(med.scen.lagen.at(-1), 'dealer');
    assert.deepEqual(med.sett, sett);
  }
});

test('en film som hänger: kortet läggs på sin tid utan hand, nästa klipp blir första bilden, och utan en enda film är bordet platt', async () => {
  const hanger = (fil: RegExp): Over => ({ ...PA_FILM, hamta: (adress) => (fil.test(adress) ? new Promise(() => {}) : Promise.resolve(filmfilen(adress))) });
  const { filmat, hamtat } = await samma(() => hanger(/^film-ge-kort-(3|4-1-1)$/), 'dealer', undefined, 'exakt');
  const spelade = filmat.flatMap(({ led }) => led.map(({ film }) => film));
  assert.ok(!spelade.includes('film-ge-kort-4-1-1') && spelade.includes('film-ge-kort-4-1-2'), spelade.join(' '));
  assert.ok(hamtat.filter((adress) => adress === 'film-ge-kort-4-1-1').length <= 3);

  const h = oppnat(() => assert.fail('inget kommando ska skickas'));
  const utanVila = scenen(h, hanger(/^film-vila$/));
  h.lage(RUNDAN[0]![1]);
  await h.gaLugnt(9_900);
  assert.deepEqual([utanVila.spelare.lage(), utanVila.hamtat], ['hamtar', ['film-vila']]);
  await h.gaLugnt(200);
  assert.deepEqual([utanVila.spelare.lage(), utanVila.filmat[0]!.led.map(({ film }) => film)], ['dealer', ['film-till-skon']]);
  utanVila.spelare.stang();

  const utan = scenen(h, hanger(/./));
  await h.gaLugnt(29_990);
  assert.equal(utan.spelare.lage(), 'hamtar');
  await h.gaLugnt(20);
  assert.deepEqual([utan.lagen, utan.stangd(), utan.brott], [['platt'], true, []]);
  h.bord.stang();
  assert.equal(h.timrar.size, 0);
  // En film utan ett enda klipp öppnas aldrig.
  await samma(() => ({ ...PA_FILM, klipp: [], oppna: () => assert.fail('3D-koden ska inte läsas') }), 'platt');
});

test('en flik i bakgrunden mitt i given: korten som har gått ligger när den visas igen, och nästa hela klipp spelas', async () => {
  const [kort1, kort2, kort3] = korttider(RUNDAN[1]![2]!).map(({ syns }) => syns) as [number, number, number];
  let synlig = true;
  const sedda: (string | undefined)[] = [];
  const { filmat, lagt } = await samma(() => ({ ...PA_FILM, synlig: () => synlig }), 'dealer', (nu, { spelare, bilder }) => {
    const syns = (): void => void sedda.push(`${bilder.at(-1)?.film} ${bilder.at(-1)?.ruta}`);
    if (nu === kort1 - 100 - (kort1 % 10)) {
      syns();
      synlig = false;
    }
    // Kort 2 har precis lagts, och klippet till kort 3 har inte börjat.
    if (nu !== kort2 + 10 - (kort2 % 10)) return;
    syns();
    synlig = true;
    spelare.synsIgen();
  }, 'exakt');
  // Fliken gömdes mitt i klippet till kort 1. När den visas igen står hon på klippets sista ruta, inte mitt i rörelsen.
  const [fore, efter] = sedda.map((en) => Number(en?.split(' ')[1]));
  assert.ok(sedda.every((en) => en?.startsWith('film-ge-kort-4-1-1 ')) && fore! > 0 && fore! < 11, sedda.join());
  assert.equal(efter, 19);
  const igen = filmat.find(({ vid }) => vid > kort2)!;
  // Klippet till kort 3 börjar så att släpprutan, 11 rutor in, infaller när kortet ska ligga.
  const tredje = igen.led.find(({ film }) => film === 'film-ge-kort-1')!;
  assert.ok(Math.abs(tredje.vid - (kort3 - (11 * 1000) / 30)) < 1, `${tredje.vid}`);
  assert.ok(igen.led.every(({ vid, film }) => vid >= igen.vid + 300 && !film.startsWith('film-ge-kort-4')), JSON.stringify(igen));
  assert.ok(lagt.length > 0);
});

test('mindre rörelse på film: bara första bilden hämtas, hon står still och korten läggs, och minnet rymmer 24 filmer', async () => {
  const { filmat, hamtat } = await samma(() => ({ ...PA_FILM, lugn: true }), 'dealer', undefined, 'exakt');
  assert.deepEqual([filmat.length, hamtat], [1, ['film-vila']]);

  // Trettio varianter av vilan. De som planen behöver ligger kvar fast alla inte får plats.
  const extra = Array.from({ length: 30 }, (_, i) => ({ ...KLIPPEN[0]!, val: 'variant' as const, hurOfta: 'ibland' as const, film: `film-extra-${i}` }));
  const h = oppnat(() => assert.fail('inget kommando ska skickas'));
  const scen = scenen(h, { ...PA_FILM, klipp: [...extra, ...KLIPPEN] });
  await h.gaLugnt(100);
  assert.deepEqual([scen.hamtat[0], scen.hamtat.filter((adress) => adress.startsWith('film-')).length], ['film-vila', 25]);
  const [, lage, plan] = RUNDAN[1]!;
  h.lage(lage, plan);
  await h.gaLugnt(6_000);
  assert.deepEqual([scen.brott, scen.filmat.length, id(scen.ligger())], [[], 2, id(scen.bild())]);
  const planens = scen.filmat[1]!.led.map(({ film }) => film);
  assert.deepEqual([planens.length > 4, await scen.iMinnet(planens), await scen.iMinnet([...extra, ...KLIPPEN].map(({ film }) => film))], [true, planens.length, 24]);
  scen.spelare.stang();
  h.bord.stang();
  assert.deepEqual([h.timrar.size, scen.brott, scen.stangd()], [0, [], true]);
});
