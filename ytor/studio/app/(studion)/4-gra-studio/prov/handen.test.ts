// En hel hand mot serverns egna provhänder, med påhittad klocka, docka och hämtning. Ingen riktig tid går, och inget prov nämner
// ett antal eller en fil ur rörelsepaketet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Bakning } from '@scout/innehall-rigg/bakfil';
import { provhand, PROVHANDER } from '@scout/spel-blackjack/spelbord/provhand';
import type { Bordskort, Docka, Dockled } from '@scout/visning-scen3d';
import type { Provrundssvar } from '../../../../provrundsrutter.ts';
import { kartunderlag } from '../../3-rorelser/underlag.ts';
import { iHalvFart, skapaHanden } from '../handen.ts';
import type { Klipprad } from '../../../../klippvalsrutter.ts';
import { dealernsHandrader, handrader } from '../handrader.ts';
import type { Handlage, Handrad, Handval } from '../handtyper.ts';
import { bortvalda } from '../ledklipp.ts';

const RADER = handrader(kartunderlag().rutor);
const START = 1_000_000;
const handen = (id: string) => PROVHANDER.find((en) => en.id === id)!;
const VINST = handen('vinst');

/** Hur det går på varje plats, räknat för hand ur korten i provhand.ts. */
const UTFALLEN: Readonly<Record<string, string>> = {
  vinst: '4 vinst', extrakort: '3 forlust', blackjack: '2 vinst, 5 vinst', dubbling: '6 vinst', delning: '3 vinst', grannar: '3 vinst, 4 vinst',
  'forsakring-ja': '5 forlust', 'forsakring-nej': '1 vinst', 'dealerns-blackjack': '2 forlust', 'sju-kort': '6 lika',
  'fullt-bord': '1 vinst, 2 forlust, 3 forlust, 4 forlust, 5 forlust, 6 vinst, 7 vinst', 'annat-dolt-kort': '4 forlust',
};

/** En klocka som bara går när någon väntar på den. */
function skapaKlocka() {
  let nu = 0;
  let nr = 0;
  const ko = new Map<number, { vid: number; gor: () => void }>();
  return {
    nu: () => nu,
    efter(ms: number, gor: () => void) {
      const mitt = nr++;
      ko.set(mitt, { vid: nu + ms, gor });
      return () => void ko.delete(mitt);
    },
    /** Låter allt som inte väntar på tiden bli klart, och går sedan till nästa väntan, tills `framme`. */
    async ga(framme: () => boolean) {
      for (let varv = 0; varv < 200_000; varv++) {
        await new Promise(setImmediate);
        if (framme()) return;
        const nasta = [...ko].reduce<[number, { vid: number; gor: () => void }] | null>((a, b) => (!a || b[1].vid < a[1].vid ? b : a), null);
        assert.ok(nasta, 'handen står still, och inget väntar på klockan');
        ko.delete(nasta[0]);
        nu = Math.max(nu, nasta[1].vid);
        nasta[1].gor();
      }
      assert.fail('handen blev aldrig klar');
    },
  };
}

const text = ({ id, motiv }: Bordskort): string => `${id} ${motiv ? motiv.r + motiv.s : 'baksidan'}`;
const sorterat = (kort: readonly Bordskort[]): string[] => kort.map(text).sort();

/** Korten som ska ligga efter steget, ur serverns läge och händelser och inte ur valet av rörelser. */
function facit({ lage: { round }, presentation: { events } }: Provrundssvar, fore: readonly string[]): readonly string[] {
  if (!round) return events.some(({ type }) => type === 'idle') ? [] : fore;
  const dealerns = new Map<number, string>(round.dealer.map(({ r, s, shoeDraw }) => [shoeDraw!, r + s]));
  if (round.holeDraw !== undefined && !dealerns.has(round.holeDraw)) dealerns.set(round.holeDraw, 'baksidan');
  for (const h of events) if (h.type === 'reveal' || (h.type === 'deal' && h.to === 'dealer')) dealerns.set(h.shoeDraw, h.card ? h.card.r + h.card.s : 'baksidan');
  return [
    ...round.hands.flatMap(({ box, handNr, cards }) => cards.map(({ r, s }, i) => `P${7 - box}H${handNr}C${i + 1} ${r}${s}`)),
    ...[...dealerns].sort(([a], [b]) => a - b).map(([, syns], i) => `DC${i + 1} ${syns}`),
  ].sort();
}

type Ror = 'finns' | 'saknas' | 'hanger' | 'trasig';
type Rigg = {
  /** Hur det går att hämta en rörelse, per fil. */
  ror?: (fil: string) => Ror;
  docka?: 'finns' | 'saknas' | 'hanger' | 'star-still';
  /** Serverns svar, när det inte är provhandens. */
  steg?: (hand: string, steg: number) => Promise<Provrundssvar | null> | undefined;
  val?: Partial<Handval>;
  /** Raderna som handen väljer ur, när de inte är listans. */
  rader?: readonly Handrad[];
};

function rigga({ ror = () => 'finns', docka: dockans = 'finns', steg: svaret, val: valet, rader = RADER }: Rigg = {}) {
  const klocka = skapaKlocka();
  const val = { stega: false, halvFart: false, ljud: false, bort: new Set<string>(), ...valet };
  const lagen: Handlage[] = [];
  const hamtat: string[] = [];
  const avbrutna: string[] = [];
  const steg: { hand: string; steg: number; vid: number }[] = [];
  const planer: { led: readonly Dockled[]; vid: number }[] = [];
  const stallt: number[] = [];
  const laten: string[] = [];
  const bord: { kort: readonly Bordskort[] } = { kort: [] };
  /** Bordet varje gång ett steg är färdigt: det som syns i samma stund som läget skrivs. */
  const fardiga = new Map<string, string[]>();

  const lagg = (kort: readonly Bordskort[]): void => {
    assert.equal(new Set(kort.map(({ id }) => id)).size, kort.length, 'samma kort ligger två gånger');
    bord.kort = kort;
  };
  /** Som dockspelaren: leden efter varandra, och korten är på plats när tiden har gått eller när hon ställs i slutet. */
  let plan = { start: 0, rutor: 1, slut: [] as readonly Bordskort[], igang: false, av: () => {} };
  const ruta = (): number => (dockans === 'star-still' && plan.igang ? 0 : plan.igang ? Math.min(plan.rutor - 1, ((klocka.nu() - plan.start) * 30) / 1000) : plan.rutor - 1);
  const docka = {
    spela(led, { bord: fore, klar } = {}) {
      for (const [i, { bakning }] of led.entries()) {
        const nasta = led[i + 1]?.bakning;
        if ((bakning as { trasig?: boolean } | null)?.trasig) throw new Error('Rörelsen är gjord för en annan docka.');
        if (bakning && nasta) assert.deepEqual(nasta.huvud.fran, bakning.huvud.till, 'två rörelser i följd möts inte');
      }
      plan.av();
      let [kort, rutor] = [fore?.kort ?? bord.kort, 0];
      for (const { bakning, lagger, tar = [], kast, tidigast = 0, fart = 1 } of led) {
        for (const id of tar) assert.ok(kort.some((ett) => ett.id === id), `${id} togs men låg inte där`);
        kort = [...kort.filter(({ id }) => !tar.includes(id)), ...(lagger ? [lagger] : [])];
        rutor = Math.max(rutor, (tidigast * 30) / 1000) + (bakning ? bakning.huvud.tider.at(-1)! : kast ? 18 : 0) / fart;
      }
      planer.push({ led, vid: klocka.nu() });
      lagg(fore?.kort ?? bord.kort);
      plan = { start: klocka.nu(), rutor: Math.ceil(rutor) + 1, slut: kort, igang: true, av: () => {} };
      if (dockans === 'star-still') return;
      plan.av = klocka.efter((Math.ceil(rutor) * 1000) / 30, () => {
        plan.igang = false;
        lagg(plan.slut);
        klar?.();
      });
    },
    stall(ny) {
      stallt.push(ny);
      assert.equal(ny, plan.rutor - 1, 'dockan ställs bara i slutet');
      if (!plan.igang) return;
      plan.av();
      plan.igang = false;
      lagg(plan.slut);
    },
    ruta,
    rutor: () => plan.rutor,
  } as Partial<Docka> as Docka;

  const scen = skapaHanden({
    docka: async () => (dockans === 'saknas' ? null : dockans === 'hanger' ? new Promise(() => {}) : docka),
    lagg: ({ kort }) => lagg(kort),
    async steg({ hand, steg: nr }) {
      steg.push({ hand, steg: nr, vid: klocka.nu() });
      const eget = svaret?.(hand, nr);
      return eget ? eget : provhand({ id: hand, steg: nr, startAt: START });
    },
    async rorelse(fil, avbrott) {
      hamtat.push(fil);
      const hur = ror(fil);
      if (hur === 'hanger') {
        avbrott.addEventListener('abort', () => avbrutna.push(fil));
        return new Promise(() => {});
      }
      if (hur === 'saknas') return null;
      const { fran, till, rutor } = RADER.find((rad) => rad.fil === fil)!;
      return { trasig: hur === 'trasig', huvud: { fran, till, tider: [0, rutor], bilderPerSekund: 30, landning: null } } as unknown as Bakning;
    },
    rader,
    efter: klocka.efter,
    ljud: { kort: () => void laten.push('kort'), vand: () => void laten.push('vand'), stang() {} },
    vidLage(lage) {
      const forra = lagen.at(-1);
      lagen.push(lage);
      if (lage.steg > 0 && lage.steg !== forra?.steg) {
        fardiga.set(`${lage.hand} ${lage.steg}`, sorterat(bord.kort));
        assert.equal(lage.kort, bord.kort.length, 'läget säger ett annat antal kort än bordet');
      }
    },
  });
  const nu = (): Handlage => lagen.at(-1)!;
  return {
    scen, klocka, val, lagen, hamtat, avbrutna, steg, planer, stallt, laten, bord, fardiga, nu, docka,
    spela: (id: string) => scen.spela(handen(id), val),
    till: (slag: Handlage['slag']) => klocka.ga(() => nu().slag === slag),
  };
}

const utfallen = ({ utfall }: Handlage): string => utfall.map(({ plats, utfall: hur }) => `${plats} ${hur}`).join(', ');

/** Hela handen till slutet. Korten prövas efter varje steg och utfallet sist, mot servern. */
async function helHand(r: ReturnType<typeof rigga>, id: string): Promise<Handlage> {
  const { antalSteg } = handen(id);
  r.spela(id);
  await r.till('klar');
  let fore: readonly string[] = [];
  for (let steg = 1; steg <= antalSteg; steg++) {
    fore = facit(provhand({ id, steg, startAt: START }), fore);
    assert.deepEqual(r.fardiga.get(`${id} ${steg}`), fore, `${id}, steg ${steg}`);
  }
  const slut = r.nu();
  assert.deepEqual([slut.steg, slut.kort, r.bord.kort.length, utfallen(slut)], [antalSteg, 0, 0, UTFALLEN[id]], id);
  return slut;
}

test('alla klipp borta, trasiga eller utan docka: alla tolv händer går klart med samma kort på samma plats och samma utfall som med klipp', async () => {
  const med = rigga();
  for (const { id } of PROVHANDER) {
    const { led, utanDocka } = await helHand(med, id);
    assert.equal(utanDocka, false);
    assert.ok(led.some(({ satt, fil }) => satt === 'klipp' && fil !== null), `${id}: ingen rörelse spelades`);
  }
  for (const sort of [{ ror: () => 'saknas' }, { ror: () => 'trasig' }, { docka: 'saknas' }] satisfies Rigg[]) {
    const utan = rigga(sort);
    for (const { id } of PROVHANDER) {
      const { led } = await helHand(utan, id);
      assert.deepEqual(led.filter(({ satt, fil }) => fil !== null || satt === 'klipp' || satt === 'variant'), [], id);
    }
  }
});

test('en hämtning som hänger håller handen högst sex sekunder per steg, väljs inte igen i handen och hämtas om i nästa', async () => {
  const ror: Record<string, Ror> = {};
  const alla = rigga({ ror: () => 'hanger' });
  await helHand(alla, 'vinst');
  const vantan = alla.planer.map(({ vid }) => vid - alla.steg.findLast((ett) => ett.vid <= vid)!.vid);
  assert.ok(Math.max(...vantan) <= 6000, `ett steg väntade ${Math.max(...vantan)} ms`);
  assert.ok(vantan[0]! >= 4000, 'provet har ingen hämtning som hänger');
  assert.equal(new Set(alla.hamtat).size, alla.hamtat.length, 'en fil som hängde hämtades igen i samma hand');
  assert.deepEqual(alla.avbrutna.toSorted(), alla.hamtat.toSorted());

  // En enda som hänger: de andra spelas, och valet görs om utan den.
  const facitet = rigga();
  const { led: hela } = await helHand(facitet, 'vinst');
  const hangande = hela.find(({ handling }) => handling === 'ge-kort')!.fil!;
  ror[hangande] = 'hanger';
  const en = rigga({ ror: (fil) => ror[fil] ?? 'finns' });
  const { led } = await helHand(en, 'vinst');
  assert.ok(led.every(({ fil }) => fil !== hangande) && en.planer[0]!.led.some(({ bakning }) => bakning));

  const forra = en.hamtat.length;
  delete ror[hangande];
  assert.ok((await helHand(en, 'vinst')).led.some(({ fil }) => fil === hangande));
  // Det som redan har kommit hämtas inte en gång till.
  assert.deepEqual(en.hamtat.slice(forra).filter((fil) => en.hamtat.indexOf(fil) < forra), [hangande]);
});

test('en docka vars ruta aldrig rör sig ställs i slutet av varje steg, och handen går klart', async () => {
  const r = rigga({ docka: 'star-still' });
  await helHand(r, 'extrakort');
  // En gång när hon ställs fram, och en gång per steg som har något att visa.
  assert.equal(r.stallt.length, 1 + r.planer.length);
  for (const { vid } of r.planer) assert.ok((r.steg.find((ett) => ett.vid > vid)?.vid ?? vid) - vid <= 4000);
});

test('utan docka läggs korten i stegets tid, och en docka som aldrig svarar håller inte handen', async () => {
  const utan = rigga({ docka: 'saknas' });
  await helHand(utan, 'vinst');
  assert.deepEqual([utan.hamtat, utan.nu().utanDocka], [[], true]);
  const { startAt, endAt } = provhand({ id: 'vinst', steg: 1, startAt: START }).presentation;
  assert.equal(utan.steg[1]!.vid - utan.steg[0]!.vid, endAt - startAt);

  const hanger = rigga({ docka: 'hanger' });
  await helHand(hanger, 'vinst');
  assert.deepEqual([hanger.steg[0]!.vid, hanger.nu().utanDocka], [10_000, true]);
});

test('ett steg som inte kommer stannar handen med korten kvar, och det går att börja om', async () => {
  const nekat: Rigg['steg'][] = [async () => null, async () => Promise.reject(new Error('nätet')), () => new Promise(() => {})];
  for (const fel of nekat) {
    let trasigt = true;
    const r = rigga({ steg: (hand, nr) => (trasigt && nr === 2 ? fel!(hand, nr) : undefined) });
    r.spela('vinst');
    await r.till('stannade');
    const { steg, kort, utfall } = r.nu();
    assert.deepEqual([steg, kort, utfall], [1, 4, []]);
    assert.deepEqual(sorterat(r.bord.kort), facit(provhand({ id: 'vinst', steg: 1, startAt: START }), []));
    trasigt = false;
    await helHand(r, 'vinst');
  }
});

test('stega väntar efter varje steg, och Nästa steg hoppar också till slutet av det som spelas', async () => {
  const r = rigga({ val: { stega: true } });
  r.spela('vinst');
  for (let steg = 1; steg < VINST.antalSteg; steg++) {
    await r.klocka.ga(() => r.nu().slag === 'vantar' && r.nu().steg === steg);
    // Nästa steg, och kortet som ska vändas, hämtas inte förrän någon trycker.
    for (let i = 0; i < 20; i++) await new Promise(setImmediate);
    assert.equal(r.steg.length, steg);
    r.scen.nasta();
  }
  await r.till('klar');

  r.spela('vinst');
  await r.till('spelar');
  const vid = r.klocka.nu();
  r.scen.nasta();
  await r.till('vantar');
  assert.equal(r.klocka.nu(), vid);
  assert.deepEqual(sorterat(r.bord.kort), facit(provhand({ id: 'vinst', steg: 1, startAt: START }), []));

  // Utan stega ligger korten kvar en stund efter avräkningen, så att utfallet hinner läsas.
  const utan = rigga();
  await helHand(utan, 'vinst');
  assert.equal(utan.steg.at(-1)!.vid - utan.steg.at(-2)!.vid, 3000);
});

test('halv fart ändrar bara tiden, och gäller från nästa steg', async () => {
  const [hel, halv] = [rigga(), rigga({ val: { halvFart: true } })];
  await helHand(hel, 'extrakort');
  await helHand(halv, 'extrakort');
  const utan = ({ led }: { led: readonly Dockled[] }) => led.map(({ bakning, lagger, tar }) => [bakning?.huvud, lagger, tar]);
  assert.deepEqual(halv.planer.map(utan), hel.planer.map(utan));
  const takten = ({ led }: { led: readonly Dockled[] }) => led.map(({ tidigast, fart }) => ({ tidigast: tidigast!, fart: fart! }));
  assert.deepEqual(halv.planer.map(takten), hel.planer.map((plan) => takten(plan).map(iHalvFart)));
  assert.ok(takten(hel.planer[0]!).some(({ tidigast }) => tidigast > 0));

  const byter = rigga({ val: { stega: true } });
  byter.spela('extrakort');
  await byter.till('spelar');
  byter.val.halvFart = true;
  await byter.till('vantar');
  byter.scen.nasta();
  await byter.klocka.ga(() => byter.planer.length === 2);
  assert.deepEqual(byter.planer.map(takten), [takten(hel.planer[0]!), takten(halv.planer[1]!)]);
});

test('det senaste trycket gäller: svar och rörelser till en avbruten hand ändrar ingenting', async () => {
  const sent = Promise.withResolvers<Provrundssvar | null>();
  const r = rigga({ steg: (hand) => (hand === 'fullt-bord' ? sent.promise : undefined) });
  r.spela('fullt-bord');
  await new Promise(setImmediate);
  r.spela('vinst');
  await r.till('spelar');
  sent.resolve(provhand({ id: 'fullt-bord', steg: 1, startAt: START }));
  await r.till('klar');
  assert.ok(r.lagen.slice(1).every(({ hand }) => hand === 'vinst'));
  assert.deepEqual([...r.fardiga.keys()], Array.from({ length: VINST.antalSteg }, (_, i) => `vinst ${i + 1}`));

  // Mitt i ett steg, och medan rörelserna hämtas: bordet töms, och inget mer händer.
  for (const ror of ['finns', 'hanger'] as const) {
    const stoppad = rigga({ ror: () => ror });
    stoppad.spela('vinst');
    await stoppad.klocka.ga(() => (ror === 'finns' ? stoppad.nu().slag === 'spelar' : stoppad.hamtat.length > 0));
    stoppad.scen.stoppa();
    const [lagen, planer] = [stoppad.lagen.length, stoppad.planer.length];
    for (let i = 0; i < 20; i++) await new Promise(setImmediate);
    assert.deepEqual([stoppad.nu().slag, stoppad.nu().hand, stoppad.bord.kort], ['tom', null, []]);
    assert.deepEqual([stoppad.lagen.length, stoppad.planer.length, stoppad.steg.length], [lagen, planer, 1]);
    // Ett andra stopp rör inte korten som någon annan har lagt sedan dess.
    stoppad.bord.kort = [{ id: 'DC1', motiv: null }];
    stoppad.scen.stoppa();
    assert.equal(stoppad.bord.kort.length, 1);
  }
});

test('en bortvald rörelse varken hämtas eller används, och valet under handen gäller nästa', async () => {
  const r = rigga();
  const { fil } = (await helHand(r, 'vinst')).led.find(({ handling }) => handling === 'ge-kort')!;
  const utan = rigga({ val: { bort: new Set([fil!]) } });
  const { led } = await helHand(utan, 'vinst');
  assert.ok(!utan.hamtat.includes(fil!) && led.every((ett) => ett.fil !== fil));

  const mitt = rigga({ val: { stega: true } });
  mitt.spela('vinst');
  await mitt.till('vantar');
  const nasta = r.nu().led.find((ett) => ett.fil !== null && !mitt.hamtat.includes(ett.fil))!.fil!;
  mitt.val.bort = new Set([nasta]);
  mitt.val.stega = false;
  mitt.scen.nasta();
  await mitt.till('klar');
  assert.ok(mitt.nu().led.some((ett) => ett.fil === nasta));
});

test('ljudet kommer en gång per kort som läggs, och vändningen har sitt eget. Avslaget, eller förbi med Nästa steg, är det tyst', async () => {
  for (const docka of ['finns', 'saknas'] as const) {
    const pa = rigga({ docka, val: { ljud: true } });
    await helHand(pa, 'extrakort');
    // Given är fyra kort, och sedan vänder dealern och tar tre till.
    assert.deepEqual(pa.laten, ['kort', 'kort', 'kort', 'kort', 'vand', 'kort', 'kort', 'kort'], docka);
  }
  const av = rigga();
  await helHand(av, 'extrakort');
  const forbi = rigga({ val: { ljud: true, stega: true } });
  forbi.spela('extrakort');
  await forbi.till('spelar');
  forbi.scen.nasta();
  await forbi.till('vantar');
  assert.deepEqual([av.laten, forbi.laten], [[], []]);
});

test('handen följer ett flyttat klipp: det spelas på kortet där det ligger nu, och korten och utfallet är serverns, som förut', async () => {
  const HAND = 'dealerns-blackjack';
  /** Listan som den är inlagd hos dealern. */
  const inlagda = RADER.map(({ handling, mal, fran, till, fil }, nr): Klipprad => ({
    klipp: { slag: 'rorelse', id: `klipp-${nr}`, version: 1 }, kort: { handling, mal, fran: fran.namn, till: till.namn }, namn: 'Klipp 1', granskning: 'godkand',
    val: 'forval', listans: 'forval', valt: true, revision: null, fil,
  }));
  const ledenI = (handen: Handlage) => handen.led.map(({ handling, fil }) => `${handling} ${fil}`);
  const fore = await helHand(rigga(), HAND);
  assert.ok(fore.led.some(({ handling, fil }) => handling === 'titta' && fil !== null), 'handen har ingen titt att byta rörelse i');

  // Vägen från skon har inget mål, så regeln tar emot den på Titta på sitt kort, med sina egna ankare. Den som handen kan spela där
  // söks bland listans egna rader, så att provet inte bär ett filnamn.
  let foljde = 0;
  for (const flyttad of inlagda.filter(({ kort }) => kort.handling === 'fran-skon')) {
    const dealerns = inlagda.map((rad) => (rad === flyttad ? { ...rad, kort: { ...rad.kort, handling: 'titta' } } : rad));
    const rader = dealernsHandrader(RADER, dealerns);
    assert.equal(rader.find(({ fil }) => fil === flyttad.fil)!.handling, 'titta');
    const efter = await helHand(rigga({ rader, val: { bort: bortvalda(dealerns, rader) } }), HAND);
    // helHand har redan prövat korten efter varje steg och utfallet mot servern.
    assert.equal(utfallen(efter), utfallen(fore));
    assert.ok(!efter.led.some(({ handling, fil }) => handling === 'fran-skon' && fil === flyttad.fil), 'klippet spelades på kortet som det flyttades från');
    if (!efter.led.some(({ handling, fil }) => handling === 'titta' && fil === flyttad.fil)) continue;
    foljde++;
    assert.ok(!fore.led.some(({ handling, fil }) => handling === 'titta' && fil === flyttad.fil));
    assert.notDeepEqual(ledenI(efter), ledenI(fore));

    // Bortvalt på sitt nya kort spelas det inte alls, och korten och utfallet är ändå desamma.
    const bortvalt = dealerns.map((rad) => (rad.fil === flyttad.fil ? { ...rad, val: 'bortvald' as const } : rad));
    const utan = await helHand(rigga({ rader, val: { bort: bortvalda(bortvalt, rader) } }), HAND);
    assert.ok(!utan.led.some(({ fil }) => fil === flyttad.fil));
    assert.equal(utfallen(utan), utfallen(fore));
  }
  assert.ok(foljde > 0, 'ingen flytt följdes av handen');
});
