// Dealern i 3D mot pengarna: samma sko spelas tre gånger genom klientens egen kod och den riktiga spelservern. En gång utan
// scen, en gång med en hel, och en gång med en som kastar överallt och vars hämtning hänger. Det som plånboken har skrivit ska
// vara samma rader varje gång. Sedan en gång med en hel film och en gång med en trasig.
//
// Scenspelaren är den riktiga. Ritytan, dockan, filmdealern och filerna är påhittade här, för 3D-koden går inte att köra utan
// webbläsare.
// Seddes falla när klientens tryck fick vänta på scenen: se LAS-MIG.md.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Scenrorelse, Spelscen } from '@scout/innehall-scener/format';
import type { Bordet, Bordsbild, Tryck } from '@scout/spel-blackjack-klient';
import { type Scenspelarval, type Scenyta, skapaScenspelare } from '@scout/spel-blackjack-klient/scenspelaren';
import { type Kedja, laggSko, nyKedja, SALDO, tills } from './kedja.ts';

// Den påhittade scenen --------------------------------------------------------------------------------------------------

const FORM = 'halvcirkel';
const RUTOR = 30;
type Vag = readonly [handling: string, fran: string, till: string];
const rorelse = ([handling, fran, till]: Vag, mal: Scenrorelse['mal'] = {}): Scenrorelse => ({
  handling, mal, kravs: true, fran: { namn: fran, version: '1' }, till: { namn: till, version: '1' }, rutor: RUTOR, val: 'forval',
  hurOfta: null, slutord: null, stamning: null, styrs: false, fil: `/rorelser/${[handling, fran, till, ...Object.values(mal)].join('-')}`,
});
const GIVEN: Vag = ['ge-kort', 'A2.3', 'A2.3'];
const [PLATSER, KORTEN] = [[1, 2, 3, 4, 5, 6, 7], [1, 2, 3, 4]] as const;
/** Som i de riktiga: ett kort till varje plats för hand 1. Den delade handens kort har ingen rörelse och glider dit själva. */
const RORELSER: readonly Scenrorelse[] = [
  ...PLATSER.flatMap((plats) => KORTEN.map((kort) => rorelse(GIVEN, { plats, hand: 1, kort }))),
  ...KORTEN.map((kort) => rorelse(GIVEN, { kort })),
  rorelse(['vila', 'A1', 'A1']), rorelse(['till-skon', 'A1', 'A2.3']), rorelse(['fran-skon', 'A2.3', 'A1']), rorelse(['vand-kort', 'A1', 'A1']),
];
const SCENEN: Spelscen = {
  sceneId: 'scen', version: 1, mattversion: 'bord-1', platsversion: 'giv-1', bakgrund: { slag: 'studio' }, stol: null, stillbild: null,
  dealer: { slag: 'docka', docka: 'docka', version: 1, riggversion: 'rigg-1', fil: '/docka' },
  bord: { id: 'bord', namn: 'Bord', form: FORM, filt: '#0f5540', tryck: '#e9dcb4', tra: '#5a5f63' },
  sko: { id: 'sko', slag: 'sko', namn: 'Sko', form: FORM }, slask: { id: 'slask', slag: 'slask', namn: 'Slask', form: FORM },
  filer: { bord: '/bord', dockaTelefon: null }, rorelser: RORELSER,
};

type Klipp = Scenspelarval['klipp'][number];
/** Samma rörelser på film. Korten har ett kortspår, utan ett enda kort i bild. */
const KLIPPEN: readonly Klipp[] = RORELSER.map(({ handling, mal, fran, till, rutor, fil }) => ({
  handling, plats: (mal.plats ?? null) as Klipp['plats'], hand: (mal.hand ?? null) as Klipp['hand'], kort: mal.kort ?? null, riktning: null, fran, till, rutor,
  bilderPerSekund: 30, bild: { bredd: 16, hojd: 9 }, utsnitt: { x: 0, y: 0, bredd: 16, hojd: 9 }, genomskinlighet: 'mask',
  slappruta: handling === 'ge-kort' ? 20 : null, val: 'forval', hurOfta: null, slutord: null, stamning: null, styrs: false,
  film: `${fil}.mp4`, spar: handling === 'ge-kort' ? `${fil}.json` : null,
}));
const FILMSCENEN: Spelscen = { ...SCENEN, dealer: { slag: 'film', filmdealer: 'filmdealer', version: 1 }, rorelser: [] };
const filmfil = async (adress: string): Promise<Uint8Array> => new TextEncoder().encode(adress.endsWith('.json') ? JSON.stringify({ form: 1, bilderPerSekund: 30, drag: [] }) : adress);

/** En hel bakad fil utan leder och kort. Formen står i innehall/rigg/bakfil.ts: huvudets längd, huvudet och 45 byte per ruta. */
async function bakad({ handling, fran, till, rutor }: Scenrorelse): Promise<Uint8Array> {
  const huvud = new TextEncoder().encode(JSON.stringify({
    form: 1, nyckel: handling, handling, plats: null, hand: null, kort: null, riktning: null, fran, till, bilderPerSekund: 30, landning: null,
    handbyte: null, docka: 'docka', lage: 'docka', kodversion: 'prov', tider: Array.from({ length: rutor }, (_, i) => i), kanaler: [], stilla: [], former: [],
  }));
  const langd = new Uint8Array(4);
  new DataView(langd.buffer).setUint32(0, huvud.length, true);
  const packad = new Blob([langd, huvud, new Uint8Array(rutor * 45)]).stream().pipeThrough(new CompressionStream('gzip'));
  return new Uint8Array(await new Response(packad).arrayBuffer());
}

type Docka = Awaited<ReturnType<Scenyta['docka']>>;
/** Går i samma takt som den riktiga, efter klockan. */
function helDocka(nu: () => number): Docka {
  let [langd, vid, gick] = [1, 0, nu()];
  let gar = false;
  const ruta = (): number => Math.min(langd - 1, vid + (gar ? ((nu() - gick) * 30) / 1000 : 0));
  const stall = (ny: number, vidare: boolean): void => void ([vid, gick, gar] = [ny, nu(), vidare]);
  return {
    spela(led) {
      langd = 1 + led.reduce((summa, { bakning }) => summa + (bakning?.huvud.tider.length ?? 0), 0);
      stall(0, true);
    },
    stall: (ny) => stall(ny, false), fortsatt: () => stall(ruta(), true), pausa: () => stall(ruta(), false),
    ruta, rutor: () => langd, forbered() {}, punkt: () => null, handhojd: () => 0, stang() {},
  };
}

/** Kastar i varje anrop. Räknar dem, så att provet vet att den har rörts. */
function trasigDel<T extends object>(vidAnrop: () => void, hela: Partial<T> = {}): T {
  const kastar = (): never => {
    vidAnrop();
    throw new Error('Scenen är trasig.');
  };
  return new Proxy(hela as T, { get: (delen, namn) => (Reflect.get(delen, namn) as unknown) ?? (namn === 'then' ? undefined : kastar) });
}

type Scen = { readonly lage: () => string; readonly ligger: () => readonly string[]; stang(): void };
/** `borjat` säger om ett kort har fått sin film. Provet väntar på det innan det flyttar klockan, annars hinner ingen film med. */
type Ge = (bord: Bordet, nu: () => number, tid: Scenspelarval['tid']) => { scen: Scen; prova(): void; borjat?(): boolean } | null;

const UTAN_DEALER: Scenyta = {
  klar: Promise.resolve(), lagg() {}, bytTillbehor() {}, vidPlatser: () => () => {}, stang() {},
  docka: () => assert.fail('scenen har ingen docka'), filmdealer: () => assert.fail('scenen har ingen filmdealer'),
};
const hel: Ge = (bord, nu, tid) => {
  const yta: Scenyta = {
    ...UTAN_DEALER, docka: async () => helDocka(nu),
  };
  let hamtade = 0;
  const scen = skapaScenspelare({
    kalla: bord.scenen, scen: SCENEN, klipp: [], telefon: true, lugn: false, tid, oppna: async () => yta, synlig: () => true, vidLage() {},
    hamta(adress) {
      hamtade++;
      return bakad(RORELSER.find(({ fil }) => fil === adress)!);
    },
  });
  return { scen, prova: () => assert.ok(scen.lage() === 'dealer' && hamtade > 4, `dealern var med hela handen: ${scen.lage()}, ${hamtade}`) };
};

/** Ytan öppnas, men allt på den kastar. Filerna kommer aldrig, och sidans egna svar kastar också. */
const trasig: Ge = (bord, _nu, tid) => {
  let [kast, hanger] = [0, 0];
  const vidKast = (): void => void kast++;
  const fel = (): never => {
    vidKast();
    throw new Error('Sidan är trasig.');
  };
  bord.scenen.lyssna(fel);
  const scen = skapaScenspelare({
    kalla: bord.scenen, scen: SCENEN, klipp: [], telefon: true, lugn: false, tid, synlig: fel, vidLage: fel,
    oppna: async () => trasigDel<Scenyta>(vidKast, { klar: Promise.resolve() }),
    hamta() {
      hanger++;
      return new Promise(() => {});
    },
  });
  return { scen, prova: () => assert.ok(scen.lage() !== 'dealer' && kast > 0 && hanger > 0, `scenen var trasig: ${scen.lage()}, ${kast}, ${hanger}`) };
};

/** Scenen med en dealer på film. Hon syns från början, och `vidFilm` körs varje gång en film ska spelas. */
function filmad(bord: Bordet, tid: Scenspelarval['tid'], hamta: Scenspelarval['hamta'], vidFilm: (filmer: readonly string[]) => void): Scen {
  const filmdealer: Scenyta['filmdealer'] = () => ({
    async visa() {}, stall() {}, ruta: () => 0, rutor: () => 1, stang() {},
    spela: (led) => vidFilm(led.flatMap(({ film }) => film?.klipp.adress ?? [])),
  });
  return skapaScenspelare({
    kalla: bord.scenen, scen: FILMSCENEN, klipp: KLIPPEN, telefon: true, lugn: false, tid, oppna: async () => ({ ...UTAN_DEALER, filmdealer }), synlig: () => true, vidLage() {}, hamta,
  });
}
const helFilm: Ge = (bord, _nu, tid) => {
  const spelade = new Set<string>();
  const scen = filmad(bord, tid, filmfil, (filmer) => { for (const fil of filmer) spelade.add(fil); });
  const borjat = (): boolean => [...spelade].some((fil) => fil.includes('ge-kort'));
  return { scen, borjat, prova: () => assert.ok(scen.lage() === 'dealer' && borjat(), `filmen var med hela handen: ${scen.lage()}, ${spelade.size}`) };
};
/** Hon syns, men varje film kastar när den ska spelas, två hänger i hämtningen, och vid delningen går scenen sönder helt. */
const trasigFilm: Ge = (bord, _nu, tid) => {
  let [kast, hanger] = [0, 0];
  const scen = filmad(bord, tid, (adress) => {
    // Bara två: fyra hämtas samtidigt, och de andra ska komma fram.
    if (!/-[24]-1-2\.mp4$/.test(adress)) return filmfil(adress);
    hanger++;
    return new Promise(() => {});
  }, (filmer) => {
    const delad = (bord.las().bild?.rutor ?? []).some(({ hander }) => hander.length > 1);
    if (filmer.length === 0 && !delad) return;
    kast++;
    throw new Error('Filmen är trasig.');
  });
  return { scen, borjat: () => kast > 0, prova: () => assert.ok(scen.lage() === 'platt' && kast > 1 && hanger > 0, `filmen var trasig: ${scen.lage()}, ${kast}, ${hanger}`) };
};

/** Scenens timrar på kedjans klocka. De som är sena när provet har flyttat den går i `ikapp`. */
function egnaTimrar(nu: () => number) {
  const timrar = new Map<unknown, { vid: number; gor: () => void }>();
  const rensa = (id: unknown): void => {
    clearTimeout(id as NodeJS.Timeout);
    timrar.delete(id);
  };
  const ga = (id: unknown): void => {
    const ett = timrar.get(id);
    rensa(id);
    ett?.gor();
  };
  return {
    tid: {
      satt(gor: () => void, ms: number): unknown {
        const id = setTimeout(() => ga(id), ms);
        timrar.set(id, { vid: nu() + ms, gor });
        return id;
      },
      rensa,
    },
    ikapp(): void {
      const sena = [...timrar].filter(([, { vid }]) => vid <= nu()).sort(([, a], [, b]) => a.vid - b.vid);
      for (const [id] of sena) ga(id);
    },
    sluta: () => { for (const id of timrar.keys()) rensa(id); },
  };
}

// Handen ----------------------------------------------------------------------------------------------------------------

/**
 * Raderna som databasen har om spelaren och bordet. Bara det som är nytt varje gång är borttaget: id:n, tider, och avtrycken som
 * räknas ur dem.
 */
async function pengarna({ bas }: Kedja, spelare: string) {
  type Rad = Record<string, unknown>;
  const rader = async (tabell: string, ordning: string, nytt: readonly string[], vem = 'player_id'): Promise<Rad[]> =>
    (await bas.admin.query<{ rad: Rad }>(
      `SELECT to_jsonb(r) - $2::text[] AS rad FROM play.${tabell} r WHERE r.${vem} = $1 ORDER BY ${ordning}`, [spelare, nytt])).rows.map(({ rad }) => rad);
  /** Svaret som servern gav på varje kommando, utan rundans och journalradens id. */
  const svaren = (kvitton: Rad[]): Rad[] => kvitton.map((rad) => {
    const { roundId: _runda, ledger: _rad, ...svar } = rad.response as Rad;
    return { ...rad, response: svar };
  });
  return {
    saldo: await rader('players', 'id', ['created_at'], 'id'),
    journal: await rader('ledger', 'id', ['id', 'round_id', 'source_key', 'source_fingerprint', 'at']),
    avrakning: await rader('settlements', 'settled_at', ['round_id', 'settled_at']),
    reservationer: await rader('wallet_reservations', 'reservation_id', ['reservation_id']),
    kvitton: svaren(await rader('table_receipts', 'at', ['command_id', 'input_fingerprint', 'at'])),
  };
}

const minTur = (drag: 'double' | 'split' | 'stand') => ({ konsol }: Bordsbild): boolean => konsol.drag.includes(drag);

async function spelaHanden(t: TestContext, ge: Ge) {
  const k = await nyKedja(t);
  const webblasare = await k.webblasare('a1');
  const bord = webblasare.oppnaBordet();
  const timrar = egnaTimrar(k.klocka.nu);
  t.after(timrar.sluta);
  const med = ge(bord, k.klocka.nu, timrar.tid);
  if (med) t.after(() => med.scen.stang());
  const bilden = (): Bordsbild => bord.las().bild!;
  await tills(() => bord.las().anslutning.lage === 'ansluten', 'Klienten anslöt');
  if (med && ge !== trasig) await tills(() => med!.scen.lage() === 'dealer', 'Dealern syns');

  async function tryck(vad: Tryck): Promise<void> {
    const fore = webblasare.anrop.length;
    bord.tryck(vad);
    // I samma stund som trycket, vad scenen än gör.
    assert.equal(webblasare.anrop.length, fore + 1, `${vad.slag} skickades`);
    await tills(() => bord.las().kommando.lage === 'ledig', `${vad.slag} blev klart`);
    assert.deepEqual(bord.las().kommando, { lage: 'ledig', nej: null }, vad.slag);
  }
  /** Flyttar klockan till planens slut tills bilden är den väntade. Knappen är då öppen, och med en dealer ligger korten i scenen. */
  async function framTill(vad: string, villkor: (bild: Bordsbild) => boolean): Promise<Bordsbild> {
    await tills(() => {
      k.klocka.till(bord.scenen.las()?.lage.plan?.endAt ?? 0);
      timrar.ikapp();
      return villkor(bilden());
    }, vad);
    if (med?.scen.lage() === 'dealer') {
      const antal = bilden().dealer.kort.length + bilden().rutor.flatMap(({ hander }) => hander).reduce((summa, { kort }) => summa + kort.length, 0);
      assert.equal(med.scen.ligger().length, antal, `${vad}: lika många kort i scenen som på bordet`);
    }
    return bilden();
  }

  await tryck({ slag: 'ruta', ruta: 4 });
  await tryck({ slag: 'mark', mark: 1_000 });
  bord.tryck({ slag: 'ruta', ruta: 2 });
  await tryck({ slag: 'mark', mark: 1_000 });
  // Ruta 4 spelar först: 11 som dubblas och får 10. Ruta 2 har två åttor som delas och blir 10 och 19. Dealern får 18.
  await laggSko(k, ['6♠', '8♠', '7♣', '5♦', '8♦', '9♥', '10♦', '2♥', 'A♣', '2♣']);
  await tryck({ slag: 'redo' });
  await framTill('Dubbla går', minTur('double'));
  await tryck({ slag: 'drag', drag: 'double' });
  if (med?.borjat) await tills(med.borjat, 'Det dubblade kortet fick sin film');
  await framTill('Dela går', minTur('split'));
  await tryck({ slag: 'drag', drag: 'split' });
  for (let nr = 0; nr < 2; nr++) {
    await framTill('Stanna går', minTur('stand'));
    await tryck({ slag: 'drag', drag: 'stand' });
  }
  const { avgjord, saldo } = await framTill('Rundan är avgjord', (bild) => bild.avgjord?.netto != null);
  med?.prova();
  const { roundId: _, ...netto } = avgjord!.netto!;
  return { ...(await pengarna(k, webblasare.kontoId)), skarmen: { saldo, netto } };
}

test('En rörelse ändrar aldrig pengar: samma sko utan scen, med en hel och med en som kastar och hänger ger samma rader', async (t) => {
  const hander: Record<string, Awaited<ReturnType<typeof spelaHanden>>> = {};
  for (const [vad, ge] of [['utan scen', () => null], ['med en hel scen', hel], ['med en trasig scen', trasig]] as const) {
    // Var sin databas, så att raderna går att jämföra utan att räkna om något.
    await t.test(vad, async (egen) => void (hander[vad] = await spelaHanden(egen, ge)));
  }
  const { 'utan scen': utan, 'med en hel scen': medHel, 'med en trasig scen': medTrasig } = hander;
  assert.ok(utan);
  assert.deepEqual(utan.journal.map((rad) => [rad.kind, rad.amount_minor]), [
    ['start_credit', SALDO], ['stake', -2_000], ['double', -1_000], ['split', -1_000], ['payout', 6_000],
  ]);
  assert.deepEqual([utan.avrakning.length, utan.reservationer, utan.kvitton.length], [1, [], 8]);
  assert.deepEqual(utan.skarmen, { saldo: SALDO + 2_000, netto: { insats: 4_000, ater: 6_000, netto: 2_000, utfall: 'vinst' } });
  assert.deepEqual(medHel, utan);
  assert.deepEqual(medTrasig, utan);
});

test('En film ändrar aldrig pengar: samma sko med en hel film och med en trasig ger samma rader', async (t) => {
  const hander: Awaited<ReturnType<typeof spelaHanden>>[] = [];
  for (const [vad, ge] of [['med en hel film', helFilm], ['med en trasig film', trasigFilm]] as const) {
    await t.test(vad, async (egen) => void hander.push(await spelaHanden(egen, ge)));
  }
  const [medHel, medTrasig] = hander;
  assert.ok(medHel);
  assert.deepEqual(medHel.journal.map((rad) => [rad.kind, rad.amount_minor]), [
    ['start_credit', SALDO], ['stake', -2_000], ['double', -1_000], ['split', -1_000], ['payout', 6_000],
  ]);
  assert.deepEqual([medHel.avrakning.length, medHel.reservationer, medHel.skarmen.saldo], [1, [], SALDO + 2_000]);
  assert.deepEqual(medTrasig, medHel);
});
