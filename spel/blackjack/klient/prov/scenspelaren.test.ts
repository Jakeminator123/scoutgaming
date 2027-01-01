// Samma inspelade hand mot nio scener: det som visas, sparas och skickas är detsamma vad scenen än gör. Tiden och uppspelaren är provets.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { packaBakning } from '@scout/innehall-rigg/bakfil';
import type { Spelscen } from '@scout/innehall-scener/format';
import { type Scenlage, type Scenspelarval, type Scenyta, skapaScenspelare } from '../scenspelaren.ts';
import { korttider } from '../klocka.ts';
import { lugn, oppnat } from './oppnat.ts';
import { bildensKort, DELNINGEN, ordnade, type Ram, RUNDAN, spela, type Uppspelat } from './rundan.ts';
import { bakningen, filen, las, provyta, RORELSERNA, SCENEN } from './scen.ts';

type Over = Partial<Scenspelarval> & { ritar?: boolean; slapar?: number; klar?: Promise<void> };
/** En scen vid det öppnade bordet. */
function scenen(h: Uppspelat, { ritar = true, slapar = 0, klar = Promise.resolve(), ...over }: Over = {}) {
  const nu = (): number => h.bord.scenen.nu();
  const ytan = provyta(nu, { ritar, slapar, klar });
  const lagen: Scenlage[] = [], hamtat: string[] = [];
  let falla: (orsak: string) => void = () => assert.fail('scenen är inte öppnad');
  const val: Scenspelarval = {
    kalla: h.bord.scenen, scen: SCENEN, telefon: false, lugn: false, tid: h.tid, synlig: () => true,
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
async function samma(bygg: (h: Uppspelat) => Over, slut: Scenlage, vid?: (nu: number, scen: Scen) => void, trangt: typeof FORE_MS = {}): Promise<Scen> {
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
    kalla: h.bord.scenen, scen: SCENEN, telefon: true, lugn: false, tid: h.tid, synlig: () => true,
    oppna: async () => ({ ...yta, docka: (val) => { dockor.push(val.fil, val.vila!.huvud.handling); return yta.docka(val); } }),
    hamta: async (adress) => packade.get(adress)!, vidLage: () => framme(),
  });
  h.lage(RUNDAN[0]![1]);
  await klar;
  assert.deepEqual([spelare.lage(), dockor], ['dealer', ['lilla-dockan', 'vila']]);
  spelare.stang();
  h.bord.stang();
});
