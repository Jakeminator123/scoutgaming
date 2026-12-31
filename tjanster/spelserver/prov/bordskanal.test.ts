// Bordskanalen mot låtsade portar och låtsad tid: läsningen, versionsparen, tillträdet, närvaron, stängningarna och loggen.
// Siffran före ett fall är raden i det gamla provet, test/rooms/shared-room-channel.mjs.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { Koordinator } from '@scout/grund-spelbord/portar';
import { ID } from '@scout/prov-fixtur';
import { skapaMinneslager } from '@scout/prov-fixtur/bordslager';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import type { Presentation } from '@scout/spel-blackjack/kontrakt/handelser';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { skapaKoordinator } from '@scout/spel-blackjack/spelbord';
import { nej, stangMed } from '../kanal/anslutning.ts';
import { type Kanaltider, skapaBordskanal } from '../kanal/bordskanal.ts';
import { TilltradeFel } from '../kanal/tilltrade.ts';
import { skapaLogg } from '../logg.ts';
import type { Bindning } from '../typer.ts';
import { bindningen, BORD, LatsadAnslutning, latsadTid, spelaren, START, tills, varv } from './hjalp.ts';

const ANNAT_BORD = 'b8a79685-7463-4251-90af-9e8d7c6b5a49';
const FONSTER = '1f2e3d4c-5b6a-4978-8695-a4b3c2d1e0f9';
const SPELARE = spelaren().kontoId;
const ANNAN = '6e2f1c8d-0b3a-4d54-9e4b-1b2c3d4e5f60';
const ANSLUTNING = 'v1.11111111-1111-4111-8111-111111111111.22222222-2222-4222-9222-222222222222';
/** Ett svar som aldrig kommer. */
const ALDRIG = new Promise<never>(() => {});

type Portar = Parameters<typeof skapaBordskanal>[0];
type Par = Awaited<ReturnType<Portar['las']>>;
type Ram = { type: string; roomId: string; snapshot: Bordslage; presentation: Presentation | null };

const presentationen = (ver: number, bordId = BORD): Presentation => ({
  roomId: bordId, ver, kind: 'window', windowId: FONSTER, configVersion: 1, startAt: START, endAt: START + 1_000, events: [],
});
type Parval = { version?: number; presentationVer?: number; ver?: number; saldo?: number; med?: boolean };
/** Läget och presentationen som en spelare ser. ver är presentationens egen version, och 0 är ingen presentation. */
function paret({ bordId, aktor }: Bindning, { version = 1, presentationVer = 1, ver = presentationVer, saldo = 10_000, med = true }: Parval = {}): Par {
  const id = aktor.kontoId;
  return {
    lage: {
      contract: 'blackjack-table/1', roomId: bordId, version, configVersion: 1, windowId: FONSTER, phase: 'bets', roundId: null, turnSeq: 0,
      unopened: false, owners: [med ? id : null, null, null, null, null, null, null], seatGen: [1, 0, 0, 0, 0, 0, 0],
      bets: Array.from({ length: 7 }, () => ({ main: 0, pp: 0, tp: 0 })), deadline: START + 20_000, actionDeadline: null, plan: null, round: null,
      shoe: null, presentationVer, serverNow: START, players: med ? [{ id, seats: [0], ready: false, leaving: false, online: true }] : [],
      settings: {
        configVersion: 1, language: 'sv', betMs: 20_000, actionMs: 15_000, limits: { min: 500, max: 200_000, sideMax: 0 }, chips: [500], refill: 0,
      },
      me: { id, seats: med ? [0] : [], memberGen: 1, active: med, available: saldo, currency: 'SEK', pausedUntil: null, insuranceDue: false, lastSettlement: null },
    },
    presentation: ver === 0 ? null : presentationen(ver, bordId),
  };
}

/** Kanalen med låtsade portar. Raderna i loggen är de som skapaLogg släpper igenom, så ett fält som den inte känner syns inte. */
function rigg(t: TestContext, tid: ReturnType<typeof latsadTid>, portar: Partial<Portar> = {}, tider: Partial<Kanaltider> = {}) {
  const antal = { prova: 0, las: 0, narvarande: 0, saldo: 0 };
  const rader: Record<string, unknown>[] = [];
  const val: Portar = {
    klocka: tid,
    logga: skapaLogg({ skriv: (rad) => rader.push(JSON.parse(rad) as Record<string, unknown>), nu: tid.nu }),
    galler: async () => {},
    las: async (bindning) => paret(bindning),
    narvarande: async () => {},
    saldo: async () => 10_000,
    ...portar,
  };
  const kanal = skapaBordskanal({
    ...val,
    galler: (...a) => (antal.prova++, val.galler(...a)),
    las: (...a) => (antal.las++, val.las(...a)),
    narvarande: (...a) => (antal.narvarande++, val.narvarande(...a)),
    saldo: (...a) => (antal.saldo++, val.saldo(...a)),
  }, tider);
  t.after(() => kanal.stang());
  return {
    kanal, antal, rader,
    /** Raderna av ett slag, utan slag och anslutning, som är lika i alla. */
    loggat: (slag: string) => rader.filter((rad) => rad['slag'] === slag).map(({ slag: _slag, anslutning, ...rad }) => {
      assert.equal(anslutning, ANSLUTNING);
      return rad;
    }),
    anslut(bindning: Partial<Bindning> = {}, ws = new LatsadAnslutning()) {
      kanal.anslut(ws.ws, bindningen(bindning), ANSLUTNING);
      return ws;
    },
    /** Ansluter och väntar på den första ramen. */
    async medRam(bindning: Partial<Bindning> = {}) {
      const ws = this.anslut(bindning);
      await tills(() => ws.ramar.length === 1, 'första ramen');
      return ws;
    },
  };
}

const ramarna = (ws: LatsadAnslutning): Ram[] => ws.ramar as Ram[];
const sista = (ws: LatsadAnslutning): Ram => ramarna(ws).at(-1)!;
const versioner = (ws: LatsadAnslutning) => ramarna(ws).map(({ snapshot, presentation }) => [snapshot.version, snapshot.presentationVer, presentation?.ver ?? null]);
const stangd = (kod: number, skal: string) => [{ kod, skal }];
/** Ingen lyssnare är kvar, och en notis läser ingenting. */
async function slappt(h: ReturnType<typeof rigg>, ws: LatsadAnslutning, bordId = BORD): Promise<void> {
  assert.deepEqual([ws.listenerCount('close'), h.kanal.harLyssnare(bordId)], [0, false]);
  const fore = { ...h.antal };
  const ramar = ws.ramar.length;
  h.kanal.sparat(bordId);
  h.kanal.observerat({ bordId, version: 99, presentationVer: 99 });
  h.kanal.annatBordAndrat(ANNAT_BORD === bordId ? BORD : ANNAT_BORD);
  await varv();
  assert.deepEqual([h.antal, ws.ramar.length], [fore, ramar]);
}

// Läsningen ----------------------------------------------------------------------------------------------------------

test('125: läget läses när anslutningen är inne, och en notis når bara sitt eget bord', async (t) => {
  const h = rigg(t, latsadTid(t));
  assert.deepEqual([h.kanal.antal, h.kanal.harLyssnare(BORD)], [0, false]);
  const [a, b] = [await h.medRam(), await h.medRam({ bordId: ANNAT_BORD })];
  await varv();
  // En prövning före läsningen, en efter och en för närvaron.
  assert.deepEqual([h.antal, h.kanal.antal], [{ prova: 6, las: 2, narvarande: 2, saldo: 0 }, 2]);
  const { type, roomId, snapshot, presentation, ...resten } = sista(a);
  assert.deepEqual([type, roomId, snapshot, presentation, resten], ['shared-room-state', BORD, paret(bindningen()).lage, presentationen(1), {}]);
  assert.equal(sista(b).roomId, ANNAT_BORD);

  h.kanal.sparat(BORD);
  await tills(() => a.ramar.length === 2);
  await varv();
  assert.deepEqual([a.ramar.length, b.ramar.length, h.antal.las], [2, 1, 3]);
  a.stangs(1000);
  await slappt(h, a);
  assert.deepEqual([h.kanal.antal, h.kanal.harLyssnare(ANNAT_BORD)], [1, true]);
});

// Det gamla provet kastade paret som lästes under notiserna. Här skickas det, och den nya läsningen kommer efter det.
test('158: notiser under en läsning ger en ny läsning efter den, det lästa skickas ändå och läsningarna går en i taget', async (t) => {
  const vakt = Promise.withResolvers<void>();
  let [last, samtidigt, hogst] = [0, 0, 0];
  const h = rigg(t, latsadTid(t), {
    las: async (bindning) => {
      const version = ++last;
      hogst = Math.max(hogst, ++samtidigt);
      if (version === 1) await vakt.promise;
      samtidigt--;
      return paret(bindning, { version, presentationVer: version });
    },
  });
  const ws = h.anslut();
  await tills(() => last === 1);
  for (let nr = 0; nr < 3; nr++) h.kanal.sparat(BORD);
  vakt.resolve();
  await tills(() => ws.ramar.length === 2);
  await varv();
  assert.deepEqual([versioner(ws), last, hogst], [[[1, 1, 1], [2, 2, 2]], 2, 1]);
  // Flera notiser i samma varv är en läsning.
  for (let nr = 0; nr < 3; nr++) h.kanal.sparat(BORD);
  await varv();
  assert.deepEqual([last, ws.ramar.length], [3, 3]);
});

// Förut kastades det lästa när en notis kom under läsningen. 25 läsningar på 500 ms gav då ingen ram på 12,5 sekunder.
test('täta notiser fryser inte bilden: med en notis under varje läsning ger varje läsning ändå sin ram, i ordning', async (t) => {
  const tid = latsadTid(t);
  let version = 0;
  const h = rigg(t, tid, {
    las: async (bindning) => {
      const par = paret(bindning, { version: ++version });
      await new Promise((klar) => setTimeout(klar, 500));
      return par;
    },
  });
  const ws = h.anslut();
  for (let nr = 1; nr <= 25; nr++) {
    await tills(() => h.antal.las === nr, `läsning ${nr}`);
    tid.stega(250);
    h.kanal.sparat(BORD);
    tid.stega(250);
    await tills(() => ws.ramar.length === nr, `ramen efter läsning ${nr}`);
  }
  assert.deepEqual(versioner(ws), Array.from({ length: 25 }, (_, nr) => [nr + 1, 1, 1]));
  assert.deepEqual([ws.stangningar, h.loggat('bord_lasning')], [[], []]);
});

test('täta notiser håller inte väntan på paret vid liv: en presentation som aldrig kommer ikapp stänger efter tio sekunder', async (t) => {
  const tid = latsadTid(t);
  const h = rigg(t, tid, {
    las: async (bindning) => {
      await new Promise((klar) => setTimeout(klar, 500));
      return paret(bindning, { version: 2, presentationVer: 2, ver: 1 });
    },
  });
  const ws = h.anslut();
  await tills(() => h.antal.las === 1);
  // Den första läsningen är klar efter 500 ms, och därifrån räknas de tio sekunderna.
  for (let nr = 1; nr <= 20; nr++) {
    tid.stega(250);
    h.kanal.sparat(BORD);
    tid.stega(250);
    await tills(() => h.antal.las === nr + 1, `läsning ${nr + 1}`);
  }
  assert.deepEqual([ws.ramar, ws.stangningar], [[], []]);
  tid.stega(499);
  await varv();
  assert.deepEqual(ws.stangningar, []);
  tid.stega(1);
  assert.deepEqual([ws.ramar, ws.stangningar, h.loggat('bord_stangd').map(({ orsak }) => orsak)], [[], stangd(1011, 'otillganglig'), ['olika_versioner']]);
});

test('en notis som kommer precis när en läsning slutar går inte förlorad', async (t) => {
  const tid = latsadTid(t);
  for (let steg = 0; steg < 8; steg++) {
    const h = rigg(t, tid);
    const ws = new LatsadAnslutning();
    const skicka = ws.send.bind(ws);
    ws.send = (...val) => {
      skicka(...val);
      if (ws.ramar.length > 1) return;
      const efter = (kvar: number): void => (kvar === 0 ? h.kanal.sparat(BORD) : queueMicrotask(() => efter(kvar - 1)));
      efter(steg);
    };
    h.anslut({}, ws);
    await varv();
    assert.deepEqual([ws.ramar.length, h.antal.las], [2, 2], `${steg} steg efter ramen`);
  }
});

test('184: den som kommer tillbaka får läget som det är nu, också utan presentation', async (t) => {
  let val: Parval = {};
  const h = rigg(t, latsadTid(t), { las: async (bindning) => paret(bindning, val) });
  const forsta = await h.medRam();
  forsta.stangs(1001);
  await slappt(h, forsta);
  val = { version: 5, presentationVer: 5 };
  assert.deepEqual(versioner(await h.medRam()), [[5, 5, 5]]);
  val = { version: 1, presentationVer: 0 };
  assert.deepEqual(versioner(await h.medRam()), [[1, 0, null]]);
});

test('74: en ändring hos spelaren når spelarens andra bord, men ingen annan spelare och ingen stängd anslutning', async (t) => {
  let saldo = 10_000;
  const lasta: string[] = [];
  const h = rigg(t, latsadTid(t), {
    las: async (bindning) => {
      const { bordId, aktor } = bindning;
      lasta.push(aktor.kontoId);
      // Spelaren är inte med vid det andra bordet, men ser sitt saldo där.
      return paret(bindning, { saldo: aktor.kontoId === SPELARE ? saldo : 10_000, med: bordId === BORD });
    },
  });
  const a = await h.medRam();
  const b = await h.medRam({ bordId: ANNAT_BORD });
  const annan = await h.medRam({ bordId: ANNAT_BORD, aktor: spelaren({ kontoId: ANNAN }) });
  saldo = 0;
  h.kanal.sparat(BORD);
  h.kanal.spelareAndrad([SPELARE, SPELARE], { utom: BORD });
  await tills(() => a.ramar.length === 2 && b.ramar.length === 2);
  await varv();
  assert.deepEqual([a, b, annan].map((ws) => [ws.ramar.length, sista(ws).snapshot.me.available]), [[2, 0], [2, 0], [1, 10_000]]);
  assert.deepEqual([lasta.length, sista(b).snapshot.me.active, sista(b).roomId], [5, false, ANNAT_BORD]);
  // Bordet som redan har fått veta det läser inte en gång till.
  h.kanal.spelareAndrad([SPELARE], { utom: ANNAT_BORD });
  await varv();
  assert.deepEqual([a, b, annan].map((ws) => ws.ramar.length), [3, 2, 1]);

  b.stangs(1000);
  saldo = 2_500;
  h.kanal.spelareAndrad([SPELARE]);
  await tills(() => a.ramar.length === 4);
  await varv();
  assert.deepEqual([lasta.length, lasta.at(-1), b.ramar.length, annan.ramar.length], [7, SPELARE, 2, 1]);
});

// Två servrar under en utrullning: den som sparar en insats vid ett annat bord säger bara till sina egna lyssnare.
test('ett annat bord har ändrats: lyssnaren frågar efter sitt saldo, högst en gång på två sekunder, och läser om bara när det är ett annat', async (t) => {
  const tid = latsadTid(t);
  let saldo = 10_000;
  let faller = false;
  const fragade: string[] = [];
  const h = rigg(t, tid, {
    las: async (bindning) => paret(bindning, { saldo }),
    saldo: async ({ bordId, aktor }) => {
      fragade.push(`${bordId} ${aktor.kontoId}`);
      if (faller) throw new Error('databasens lösenord');
      return saldo;
    },
  });
  const a = await h.medRam();
  const annan = await h.medRam({ bordId: ANNAT_BORD, aktor: spelaren({ kontoId: ANNAN }) });
  await varv();
  const lasta = (): number[] => [h.antal.saldo, h.antal.las, a.ramar.length];

  // Bordets egna lyssnare får observationen. Bara de vid andra bord frågar, var och en för sin egen spelare.
  h.kanal.annatBordAndrat(BORD);
  await varv();
  assert.deepEqual([fragade, lasta()], [[`${ANNAT_BORD} ${ANNAN}`], [1, 2, 1]]);
  h.kanal.annatBordAndrat(ANNAT_BORD);
  await varv();
  assert.deepEqual([fragade.at(-1), lasta()], [`${BORD} ${SPELARE}`, [2, 2, 1]], 'saldot står kvar, och då läses inget om');

  // Insatsen vid det andra bordet sparas direkt efter frågan. Nästa fråga kommer när två sekunder har gått, och bara en.
  saldo = 7_500;
  for (let nr = 0; nr < 5; nr++) h.kanal.annatBordAndrat(ANNAT_BORD);
  tid.stega(1_999);
  await varv();
  assert.deepEqual(lasta(), [2, 2, 1]);
  tid.stega(1);
  await tills(() => a.ramar.length === 2, 'ramen med det nya saldot');
  assert.deepEqual([sista(a).snapshot.me.available, lasta(), annan.ramar.length], [7_500, [3, 3, 2], 1]);
  // Utan en ny ändring frågar ingen.
  tid.stega(10_000);
  await varv();
  assert.deepEqual(lasta(), [3, 3, 2]);

  // Ett fel stänger ingenting, och frågan ställs igen efter pausen.
  faller = true;
  saldo = 5_000;
  h.kanal.annatBordAndrat(ANNAT_BORD);
  await varv();
  assert.deepEqual([lasta(), a.stangningar], [[4, 3, 2], []]);
  faller = false;
  tid.stega(2_000);
  await tills(() => a.ramar.length === 3, 'ramen efter felet');
  assert.deepEqual([sista(a).snapshot.me.available, lasta(), h.rader], [5_000, [5, 4, 3], []]);

  // En läsning som pågår kan ha börjat före ändringen. Frågan väntar då på den, och ställs efter pausen.
  tid.stega(2_000);
  h.kanal.sparat(BORD);
  saldo = 2_500;
  h.kanal.annatBordAndrat(ANNAT_BORD);
  await tills(() => a.ramar.length === 4, 'ramen efter notisen');
  await varv();
  assert.deepEqual(lasta(), [5, 5, 4]);
  tid.stega(2_000);
  await varv();
  assert.deepEqual(lasta(), [6, 5, 4], 'läsningen hann få det nya saldot');

  a.stangs(1000);
  await slappt(h, a);
  tid.stega(10_000);
  await varv();
  assert.equal(h.antal.saldo, 6);
});

test('före den första ramen finns inget saldo att jämföra med: frågan ställs efter pausen, och då mot det som har skickats', async (t) => {
  const tid = latsadTid(t);
  const vakt = Promise.withResolvers<void>();
  let saldo = 10_000;
  const h = rigg(t, tid, {
    las: async (bindning) => {
      const par = paret(bindning, { saldo });
      await vakt.promise;
      return par;
    },
    saldo: async () => saldo,
  });
  const ws = h.anslut();
  await tills(() => h.antal.las === 1);
  // Läsningen har redan det gamla saldot när den andra servern sparar.
  saldo = 7_500;
  h.kanal.annatBordAndrat(ANNAT_BORD);
  vakt.resolve();
  await tills(() => ws.ramar.length === 1);
  await varv();
  assert.deepEqual([sista(ws).snapshot.me.available, h.antal.saldo, h.antal.las], [10_000, 0, 1]);
  tid.stega(2_000);
  await tills(() => ws.ramar.length === 2);
  assert.deepEqual([sista(ws).snapshot.me.available, h.antal.saldo, h.antal.las], [7_500, 1, 2]);
});

// Versionerna --------------------------------------------------------------------------------------------------------

test('336: läget väntar in presentationen utan att blanda versioner och utan att stänga', async (t) => {
  const tid = latsadTid(t);
  let ver = 1;
  const h = rigg(t, tid, { las: async (bindning) => paret(bindning, { version: 2, presentationVer: 2, ver }) });
  const ws = h.anslut();
  await tills(() => h.antal.las === 1);
  await varv();
  assert.deepEqual([ws.ramar, ws.stangningar], [[], []]);
  tid.stega(9_000);
  ver = 2;
  h.kanal.observerat({ bordId: BORD, version: 2, presentationVer: 2 });
  await tills(() => ws.ramar.length === 1);
  assert.deepEqual([versioner(ws), h.antal.las], [[[2, 2, 2]], 2]);
  // Ramen stoppade klockan för väntan.
  tid.stega(9_999);
  await varv();
  assert.deepEqual(ws.stangningar, []);
});

test('351: en presentation som aldrig kommer ikapp stänger en gång efter tio sekunder', async (t) => {
  const tid = latsadTid(t);
  const h = rigg(t, tid, { las: async (bindning) => paret(bindning, { version: 2, presentationVer: 2, ver: 1 }) });
  const ws = h.anslut();
  await varv();
  tid.stega(5_000);
  // En läsning som fortfarande inte passar flyttar inte gränsen.
  h.kanal.sparat(BORD);
  await tills(() => h.antal.las === 2);
  await varv();
  tid.stega(4_999);
  await varv();
  assert.deepEqual(ws.stangningar, []);
  tid.stega(1);
  assert.deepEqual([ws.stangningar, ws.ramar, h.loggat('bord_stangd').map(({ orsak }) => orsak)], [stangd(1011, 'otillganglig'), [], ['olika_versioner']]);
  await slappt(h, ws);
});

test('169: en äldre version, en presentation som ligger före och ett ogiltigt läge skickas aldrig', async (t) => {
  const tid = latsadTid(t);
  let val: Parval = { version: 2, presentationVer: 2 };
  const h = rigg(t, tid, { las: async (bindning) => paret(bindning, val) });
  const ws = await h.medRam();
  for (const fel of [{ version: 1, presentationVer: 2 }, { version: 3, presentationVer: 1 }, { version: 3, presentationVer: 2, ver: 3 }]) {
    val = fel;
    const { las } = h.antal;
    h.kanal.sparat(BORD);
    await tills(() => h.antal.las === las + 1);
    await varv();
    assert.deepEqual([versioner(ws), ws.stangningar], [[[2, 2, 2]], []], JSON.stringify(fel));
  }
  val = { version: 3, presentationVer: 3 };
  h.kanal.sparat(BORD);
  await tills(() => ws.ramar.length === 2);
  assert.deepEqual(versioner(ws), [[2, 2, 2], [3, 3, 3]]);
  val = { version: 1, presentationVer: 1 };
  h.kanal.sparat(BORD);
  await varv();
  tid.stega(10_000);
  assert.deepEqual([ws.ramar.length, ws.stangningar], [2, stangd(1011, 'otillganglig')]);

  // synligtLage kastar för ett läge som inte har rätt form.
  const trasig = rigg(t, tid, { las: async () => Promise.reject(new Error('lage_ogiltigt')) });
  const ett = trasig.anslut();
  await varv();
  tid.stega(250);
  await varv();
  assert.deepEqual([ett.ramar, ett.stangningar, trasig.antal.las], [[], stangd(1011, 'otillganglig'), 2]);
});

test('samma version men ett annat fönster eller en annan spelversion är ett läsfel, och en äldre presentation väntas in som vanligt', async (t) => {
  const tid = latsadTid(t);
  for (const annat of [{ windowId: '2e3d4c5b-6a79-4887-9695-a4b3c2d1e0f8' }, { configVersion: 2 }]) {
    let ver = 2;
    let fel = true;
    const h = rigg(t, tid, {
      las: async (bindning) => {
        const { lage, presentation } = paret(bindning, { version: 2, presentationVer: 2, ver });
        return { lage, presentation: fel ? { ...presentation!, ...annat } : presentation };
      },
    });
    const ws = h.anslut();
    await varv();
    assert.deepEqual([ws.ramar, ws.stangningar, h.antal.las], [[], [], 1]);
    // Ett nytt försök som passar skickas.
    fel = false;
    tid.stega(250);
    await tills(() => ws.ramar.length === 1);
    assert.deepEqual([versioner(ws), h.antal.las], [[[2, 2, 2]], 2]);

    fel = true;
    h.kanal.sparat(BORD);
    await varv();
    tid.stega(250);
    await tills(() => ws.stangningar.length > 0);
    assert.deepEqual([ws.stangningar, ws.ramar.length, h.antal.las], [stangd(1011, 'otillganglig'), 1, 4]);
    assert.deepEqual(h.loggat('bord_lasning').map(({ utfall, orsak }) => [utfall, orsak]), [
      ['omforsok', 'olika_fonster'], ['omforsok', 'olika_fonster'], ['stangd', 'olika_fonster'],
    ]);
    await slappt(h, ws);

    // Ett nytt fönster vars presentation inte är levererad än: den förra gäller ett annat fönster, och det är inget fel.
    ver = 1;
    const vantar = h.anslut();
    await varv();
    tid.stega(9_999);
    await varv();
    assert.deepEqual([vantar.ramar, vantar.stangningar, h.loggat('bord_lasning').length], [[], [], 3]);
    vantar.stangs(1000);
  }
});

test('en sparad presentation som ingen har fått läses först när den är levererad', async (t) => {
  const tid = latsadTid(t);
  let val: Parval = {};
  const h = rigg(t, tid, { las: async (bindning) => paret(bindning, val) });
  const ws = await h.medRam();
  await varv();
  val = { version: 2, presentationVer: 2 };
  h.kanal.sparat(BORD, { presentationVer: 2 });
  await varv();
  assert.equal(h.antal.las, 1);
  // Observationen bär versionerna från varvets början, men kommer efter leveransen.
  h.kanal.observerat({ bordId: BORD, version: 1, presentationVer: 1 });
  await tills(() => ws.ramar.length === 2);
  assert.equal(h.antal.las, 2);
  // Samma presentation igen, eller ingen alls: då finns inget att vänta på.
  for (const presentationVer of [2, undefined]) {
    const { length } = ws.ramar;
    h.kanal.sparat(BORD, presentationVer === undefined ? {} : { presentationVer });
    await tills(() => ws.ramar.length === length + 1);
  }
  // Kommer leveransen aldrig väntar ingen för evigt, inte heller när en ram med den förra versionen går ut under tiden.
  h.kanal.sparat(BORD, { presentationVer: 3 });
  tid.stega(5_000);
  h.kanal.sparat(BORD);
  await tills(() => ws.ramar.length === 5);
  tid.stega(4_999);
  await varv();
  assert.deepEqual(ws.stangningar, []);
  tid.stega(1);
  assert.deepEqual([ws.stangningar, ws.ramar.length], [stangd(1011, 'otillganglig'), 5]);
});

test('425: en observation läser bara om den som ligger efter, aldrig under en läsning, och en oförändrad högst en gång i sekunden', async (t) => {
  const tid = latsadTid(t);
  let val: Parval = {};
  let vakt: Promise<void> | undefined;
  const h = rigg(t, tid, {
    las: async (bindning) => {
      await vakt;
      return paret(bindning, bindning.bordId === BORD ? val : {});
    },
  });
  const [a, annat] = [await h.medRam(), await h.medRam({ bordId: ANNAT_BORD })];
  const observera = async (version: number, presentationVer: number, bordId = BORD) => {
    h.kanal.observerat({ bordId, version, presentationVer });
    await varv();
  };
  await observera(1, 1);
  await observera(5, 5, '4a5b6c7d-8e9f-4012-8345-6789abcdef01');
  assert.equal(h.antal.las, 2, 'inget nytt, eller ett bord utan lyssnare');

  // En annan server sparade, så bara observationen säger det.
  val = { version: 2 };
  await observera(2, 1);
  assert.deepEqual([versioner(a).at(-1), a.ramar.length, annat.ramar.length, h.antal.las], [[2, 1, 1], 2, 1, 3]);

  // Den egna notisen läser redan samma ändring.
  const slapp = Promise.withResolvers<void>();
  vakt = slapp.promise;
  val = { version: 3 };
  h.kanal.sparat(BORD);
  await tills(() => h.antal.las === 4);
  await observera(3, 1);
  slapp.resolve();
  await tills(() => a.ramar.length === 3);
  await varv();
  assert.equal(h.antal.las, 4);

  // Bordet är före presentationen: raden sparas en stund senare av den andra servern.
  val = { version: 4, presentationVer: 2, ver: 1 };
  await observera(4, 2);
  await observera(4, 2);
  assert.deepEqual([h.antal.las, a.ramar.length], [5, 3], 'samma observation inom en sekund');
  tid.stega(999);
  await observera(4, 2);
  assert.equal(h.antal.las, 5);
  tid.stega(1);
  await observera(4, 2);
  assert.deepEqual([h.antal.las, a.ramar.length], [6, 3]);
  val = { version: 4, presentationVer: 2 };
  tid.stega(1_000);
  await observera(4, 2);
  assert.deepEqual([versioner(a).at(-1), h.antal.las], [[4, 2, 2], 7]);
  tid.stega(10_000);
  await varv();
  assert.deepEqual(a.stangningar, [], 'ramen stoppade klockan för väntan');
});

test('en observation som kom under en läsning går inte förlorad', async (t) => {
  let val: Parval = {};
  const vakt = Promise.withResolvers<void>();
  const h = rigg(t, latsadTid(t), {
    las: async (bindning) => {
      const par = paret(bindning, val);
      if (h.antal.las === 1) await vakt.promise;
      return par;
    },
  });
  const ws = h.anslut();
  await tills(() => h.antal.las === 1);
  // Läsningen har redan det gamla läget när den andra servern sparar.
  val = { version: 2 };
  h.kanal.observerat({ bordId: BORD, version: 2, presentationVer: 1 });
  vakt.resolve();
  await tills(() => ws.ramar.length === 2);
  assert.deepEqual([versioner(ws), h.antal.las], [[[1, 1, 1], [2, 1, 1]], 2]);
});

// Tillträdet ---------------------------------------------------------------------------------------------------------

test('110: ett nej vid första prövningen stänger innan läget är läst', async (t) => {
  const h = rigg(t, latsadTid(t), { galler: async () => Promise.reject(new TilltradeFel('nekad')) });
  const ws = h.anslut();
  await tills(() => ws.stangningar.length > 0);
  await varv();
  assert.deepEqual([ws.stangningar, ws.ramar, h.antal.las, h.antal.narvarande], [stangd(1008, 'nekad'), [], 0, 0]);
  await slappt(h, ws);
});

test('145: varje port får handslagets egen bindning, och tillträdet prövas efter läsningen, före ramen', async (t) => {
  const tid = latsadTid(t);
  for (const skal of ['utloggad', 'spelet_stangt', 'spelaren_stangd', 'nekad'] as const) {
    let [last, sagtNej] = [false, false];
    const sedda = new Set<Bindning>();
    const h = rigg(t, tid, {
      galler: async (bindning) => {
        sedda.add(bindning);
        if (last || sagtNej) throw new TilltradeFel(skal);
      },
      las: async (bindning) => {
        sedda.add(bindning);
        last = true;
        return paret(bindning);
      },
      narvarande: async (bindning) => void sedda.add(bindning),
    });
    const ws = h.anslut();
    await tills(() => ws.stangningar.length > 0);
    assert.deepEqual([ws.ramar, ws.stangningar, h.antal.las, sedda.size], [[], stangd(1008, skal), 1, 1], skal);
    await slappt(h, ws);
  }
});

test('97: en notis om spelaren prövar tillträdet före läsningen och igen före ramen', async (t) => {
  const tid = latsadTid(t);
  for (const nar of ['före', 'efter']) {
    let [stangt, medan] = [false, false];
    const h = rigg(t, tid, {
      galler: async () => {
        if (stangt) throw new TilltradeFel('spelaren_stangd');
      },
      las: async (bindning) => {
        if (medan) stangt = true;
        return paret(bindning);
      },
    });
    const ws = await h.medRam({ bordId: ANNAT_BORD });
    await varv();
    if (nar === 'före') stangt = true;
    else medan = true;
    h.kanal.spelareAndrad([SPELARE], { utom: BORD });
    await tills(() => ws.stangningar.length > 0);
    assert.deepEqual([ws.stangningar, ws.ramar.length, h.antal.las], [stangd(1008, 'spelaren_stangd'), 1, nar === 'före' ? 1 : 2], nar);
    await slappt(h, ws, ANNAT_BORD);
  }
});

test('bolaget stängs medan spelaren sitter vid bordet: nästa omläsning stänger med spelet_stangt', async (t) => {
  const tid = latsadTid(t);
  for (const nar of ['före läsningen', 'under läsningen']) {
    let [stangt, medan] = [false, false];
    let version = 1;
    const h = rigg(t, tid, {
      galler: async () => {
        if (stangt) throw new TilltradeFel('spelet_stangt');
      },
      las: async (bindning) => {
        if (medan) stangt = true;
        return paret(bindning, { version });
      },
    });
    // Två spelare vid samma bord. Ingen av dem får läget som sparades efter stängningen.
    const alla = [await h.medRam(), await h.medRam({ aktor: spelaren({ kontoId: ANNAN }) })];
    await varv();
    version = 2;
    if (nar === 'före läsningen') stangt = true;
    else medan = true;
    h.kanal.observerat({ bordId: BORD, version, presentationVer: 1 });
    await tills(() => alla.every((ws) => ws.stangningar.length > 0));
    await varv();
    for (const ws of alla) assert.deepEqual([ws.stangningar, versioner(ws)], [stangd(1008, 'spelet_stangt'), [[1, 1, 1]]], nar);
    assert.deepEqual(h.loggat('bord_stangd').map(({ av, kod, skal, orsak }) => [av, kod, skal, orsak]), Array(2).fill(['server', 1008, 'spelet_stangt', 'nekad']));
  }
});

// Gränserna ----------------------------------------------------------------------------------------------------------

test('219: sessionens utgång, en full kö ut och ett sändfel stänger och släpper anslutningen', async (t) => {
  const tid = latsadTid(t);
  const h = rigg(t, tid);
  const kort = await h.medRam({ aktor: spelaren({ gallerTill: new Date(tid.nu() + 1_000) }) });
  tid.stega(999);
  assert.deepEqual(kort.stangningar, []);
  tid.stega(1);
  assert.deepEqual(kort.stangningar, stangd(1008, 'utloggad'));
  await slappt(h, kort);

  const utgangen = h.anslut({ aktor: spelaren({ gallerTill: new Date(tid.nu()) }) });
  const { las } = h.antal;
  await varv();
  assert.deepEqual([utgangen.stangningar, h.antal.las], [stangd(1008, 'utloggad'), las]);

  // Ramen går inte ut efter sessionen, inte heller när datorns klocka har hoppat och timern är sen.
  let hopp = 0;
  const hoppar = rigg(t, tid, { klocka: { nu: () => tid.nu() + hopp } });
  const sen = await hoppar.medRam({ aktor: spelaren({ gallerTill: new Date(tid.nu() + 60_000) }) });
  hopp = 60_000;
  hoppar.kanal.sparat(BORD);
  await tills(() => sen.stangningar.length > 0);
  assert.deepEqual([sen.stangningar, sen.ramar.length], [stangd(1008, 'utloggad'), 1]);

  const langd = Buffer.byteLength(JSON.stringify(sista(kort)));
  for (const [vantar, ramar, stangningar] of [[262_144 - langd, 1, []], [262_144 - langd + 1, 0, stangd(1013, 'fullt')]] as const) {
    const ws = new LatsadAnslutning();
    ws.bufferedAmount = vantar;
    h.anslut({}, ws);
    await varv();
    assert.deepEqual([ws.ramar.length, ws.stangningar], [ramar, stangningar]);
    ws.stangs();
    await slappt(h, ws);
  }

  const trasig = new LatsadAnslutning();
  trasig.send = (_data, _val, klar) => klar?.(new Error('hemlig feltext'));
  h.anslut({}, trasig);
  await tills(() => trasig.stangningar.length > 0);
  assert.deepEqual(trasig.stangningar, stangd(1011, 'otillganglig'));
  await slappt(h, trasig);
  assert.deepEqual(h.loggat('bord_stangd').map(({ orsak }) => orsak).filter(Boolean), ['sessionen_gick_ut', 'sessionen_gick_ut', 'for_mycket_vantar', 'skickfel']);
});

test('en session som gäller längre än Nodes längsta timer stänger inte anslutningen, och prövas inte om i onödan', async (t) => {
  const timrar = t.mock.method(globalThis, 'setTimeout');
  // Riktiga timrar: den låtsade tiden har ingen längsta väntan.
  const h = rigg(t, { nu: () => START, stega: () => {} });
  const ws = await h.medRam({ aktor: spelaren({ gallerTill: new Date(START + 30 * 86_400_000) }) });
  await new Promise((klar) => setTimeout(klar, 50));
  assert.deepEqual([ws.stangningar, h.kanal.antal], [[], 1]);
  assert.deepEqual(timrar.mock.calls.map((anrop) => Number(anrop.arguments[1])).filter((ms) => ms >= 2 ** 31), []);
});

test('233: en läsning som aldrig svarar avbryts, och ett sent svar varken skickar eller läser något', async (t) => {
  const tid = latsadTid(t);
  const sent = Promise.withResolvers<Par>();
  const signaler: AbortSignal[] = [];
  const h = rigg(t, tid, {
    las: async (_bindning, avbryt) => {
      signaler.push(avbryt);
      return sent.promise;
    },
  });
  const ws = h.anslut();
  await varv();
  tid.stega(3_999);
  await varv();
  assert.deepEqual(signaler.map(({ aborted }) => aborted), [false]);
  tid.stega(1);
  await varv();
  tid.stega(249);
  await varv();
  assert.deepEqual([signaler.length, ws.stangningar], [1, []]);
  tid.stega(1);
  await varv();
  tid.stega(3_999);
  await varv();
  assert.deepEqual([signaler.length, ws.stangningar], [2, []]);
  tid.stega(1);
  await varv();
  assert.deepEqual([signaler.map(({ aborted }) => aborted), ws.stangningar], [[true, true], stangd(1011, 'otillganglig')], 'ett nytt försök, aldrig en slinga');
  const { prova } = h.antal;
  sent.resolve(paret(bindningen()));
  await varv();
  assert.deepEqual([ws.ramar, h.antal.prova], [[], prova]);
  await slappt(h, ws);

  // Stoppet kommer medan den första prövningen väntar.
  const halls = Promise.withResolvers<void>();
  const stoppad = rigg(t, tid, { galler: () => halls.promise });
  const ett = stoppad.anslut();
  await tills(() => stoppad.antal.prova === 2);
  stoppad.kanal.stang();
  halls.resolve();
  await varv();
  assert.deepEqual([stoppad.antal.las, stoppad.antal.narvarande, ett.ramar, ett.stangningar], [0, 0, [], stangd(1012, 'omstart')]);
  await slappt(stoppad, ett);
});

test('251: en läsning som är långsam eller faller görs om en gång, och ett nej görs aldrig om', async (t) => {
  const tid = latsadTid(t);
  let kvar = 0;
  let hanger = true;
  const h = rigg(t, tid, {
    las: async (bindning) => {
      if (hanger) return ALDRIG;
      if (kvar > 0) {
        kvar--;
        throw new Error('databasens lösenord');
      }
      return paret(bindning);
    },
  });
  const ws = h.anslut();
  await varv();
  tid.stega(4_000);
  hanger = false;
  await varv();
  tid.stega(250);
  await tills(() => ws.ramar.length === 1);
  assert.deepEqual(h.loggat('bord_lasning'), [{ utfall: 'omforsok', orsak: 'tiden_ute', omforsok: 0, totalMs: 4_000, provaMs: 0 }]);

  // Efter en ram finns ett nytt försök igen. Två fel i rad stänger.
  kvar = 1;
  h.kanal.sparat(BORD);
  await varv();
  tid.stega(250);
  await tills(() => ws.ramar.length === 2);
  assert.deepEqual(ws.stangningar, []);
  kvar = 2;
  h.kanal.sparat(BORD);
  await varv();
  tid.stega(250);
  await tills(() => ws.stangningar.length > 0);
  assert.deepEqual([ws.stangningar, ws.ramar.length, h.antal.las], [stangd(1011, 'otillganglig'), 2, 6]);
  assert.deepEqual(h.loggat('bord_lasning').slice(1).map(({ utfall, orsak, omforsok }) => [utfall, orsak, omforsok]), [
    ['omforsok', 'lasfel', 0], ['omforsok', 'lasfel', 0], ['stangd', 'lasfel', 1],
  ]);

  let last = false;
  const nekad = rigg(t, tid, {
    galler: async () => {
      if (last) throw new TilltradeFel('utloggad');
    },
    las: async (bindning) => {
      last = true;
      return paret(bindning);
    },
  });
  const ett = nekad.anslut();
  await tills(() => ett.stangningar.length > 0);
  tid.stega(250);
  await varv();
  assert.deepEqual([ett.stangningar, nekad.antal.las], [stangd(1008, 'utloggad'), 1]);
});

test('ett fel som inte är ett nej blir aldrig ett nej: databasen stänger med 1011, inte 1008', async (t) => {
  const tid = latsadTid(t);
  const h = rigg(t, tid, { galler: async () => Promise.reject(Object.assign(new Error('pool'), { kod: 'nekad', status: 403 })) });
  const ws = h.anslut();
  await varv();
  tid.stega(250);
  await tills(() => ws.stangningar.length > 0);
  assert.deepEqual([ws.stangningar, h.antal.las], [stangd(1011, 'otillganglig'), 0]);
});

// Loggen -------------------------------------------------------------------------------------------------------------

test('275: loggen säger vem som stängde och varför, bara en långsam läsning får en rad, och ingen rad har spelare, session eller bord', async (t) => {
  const tid = latsadTid(t);
  let drojer = 0;
  const h = rigg(t, tid, {
    las: async (bindning) => {
      if (drojer > 0) await new Promise((klar) => setTimeout(klar, drojer));
      return paret(bindning);
    },
  });
  const forsta = await h.medRam();
  const lasOm = async (ms: number) => {
    drojer = ms;
    const { length } = forsta.ramar;
    h.kanal.sparat(BORD);
    await tills(() => h.antal.las === length + 1);
    tid.stega(ms);
    await tills(() => forsta.ramar.length === length + 1);
  };
  await lasOm(999);
  assert.deepEqual(h.rader, []);
  await lasOm(1_000);
  assert.deepEqual(h.rader, [{ slag: 'bord_lasning', anslutning: ANSLUTNING, utfall: 'skickad', omforsok: 0, totalMs: 1_000, provaMs: 0, lageMs: 1_000 }]);
  drojer = 0;

  // Webbläsaren väljer skälet själv, så det skrivs aldrig.
  forsta.stangs(1001, 'eget_skal_fran_webblasaren');
  // Anslutningen stänger genom stangMed, och kanalen skriver raden.
  stangMed((await h.medRam()).ws, nej('nekad', 'meddelande_in'));
  await h.medRam();
  h.kanal.stang();
  const alltid = { alderMs: 0, ramar: 1, senasteLasningMs: 0 };
  assert.deepEqual(h.loggat('bord_stangd'), [
    { av: 'motpart', kod: 1001, alderMs: 1_999, ramar: 3, senasteLasningMs: 1_000 },
    { av: 'server', kod: 1008, skal: 'nekad', orsak: 'meddelande_in', ...alltid },
    { av: 'server', kod: 1012, skal: 'omstart', orsak: 'omstart', ...alltid },
  ]);
  const text = JSON.stringify(h.rader);
  const { aktor, bolagId, bordId, spelId } = bindningen();
  for (const hemligt of [aktor.kontoId, aktor.namn, aktor.session, bolagId, bordId, spelId, 'webblasaren']) assert.ok(!text.includes(hemligt), hemligt);
});

test('314: en stängning under en läsning eller före det andra försöket säger vilket steg den var i och hur länge', async (t) => {
  const tid = latsadTid(t);
  let lage: 'svarar' | 'hänger' | 'faller' = 'svarar';
  const h = rigg(t, tid, {
    las: async (bindning) => {
      if (lage === 'faller') throw new Error('pool');
      return lage === 'hänger' ? ALDRIG : paret(bindning);
    },
  });
  const ledig = await h.medRam();
  ledig.stangs(1001);
  assert.ok(!('lasningMs' in h.loggat('bord_stangd')[0]!) && !('lassteg' in h.loggat('bord_stangd')[0]!));

  const hangande = await h.medRam();
  lage = 'hänger';
  h.kanal.sparat(BORD);
  await tills(() => h.antal.las === 3);
  tid.stega(15);
  hangande.stangs(1000);
  await varv();
  assert.deepEqual(h.loggat('bord_stangd')[1], { av: 'motpart', kod: 1000, alderMs: 15, ramar: 1, senasteLasningMs: 0, lasningMs: 15, lassteg: 'las' });
  assert.deepEqual(h.loggat('bord_lasning'), [], 'den avbrutna läsningen har ingen egen rad');

  lage = 'svarar';
  const vantande = await h.medRam();
  lage = 'faller';
  h.kanal.sparat(BORD);
  await tills(() => h.loggat('bord_lasning').length === 1);
  tid.stega(100);
  h.kanal.stang();
  const { orsak, lassteg, lasningMs } = h.loggat('bord_stangd')[2]!;
  assert.deepEqual([orsak, lassteg, lasningMs, vantande.stangningar], ['omstart', 'vantar', 100, stangd(1012, 'omstart')]);
  tid.stega(1_000);
  await varv();
  assert.equal(h.antal.las, 5, 'inget andra försök efter stoppet');
});

test('ingen ram går ut när anslutningen redan stängs, och loggen har den första orsaken', async (t) => {
  const vakt = Promise.withResolvers<void>();
  const h = rigg(t, latsadTid(t), {
    las: async (bindning) => {
      await vakt.promise;
      return paret(bindning);
    },
  });
  const ws = h.anslut();
  await tills(() => h.antal.las === 1);
  // Webbläsaren har inte svarat på stängningen än.
  ws.tyst = true;
  stangMed(ws.ws, nej('nekad', 'for_manga_ping'));
  vakt.resolve();
  await varv();
  assert.deepEqual([ws.ramar, h.rader], [[], []]);
  ws.stangs(1008);
  assert.deepEqual([ws.stangningar, h.loggat('bord_stangd').map(({ av, orsak, ramar }) => [av, orsak, ramar])], [stangd(1008, 'nekad'), [['server', 'for_manga_ping', 0]]]);
  await slappt(h, ws);
});

// Närvaron -----------------------------------------------------------------------------------------------------------

test('375: en öppen anslutning markerar närvaro direkt och var tionde sekund, tills den stängs eller nekas', async (t) => {
  const tid = latsadTid(t);
  const markerade: string[] = [];
  let sagtNej = false;
  let markera: () => Promise<void> = async () => {};
  const h = rigg(t, tid, {
    galler: async () => {
      if (sagtNej) throw new TilltradeFel('utloggad');
    },
    narvarande: async ({ bordId, aktor }) => {
      markerade.push(`${bordId} ${aktor.kontoId}`);
      await markera();
    },
  });
  const ws = await h.medRam();
  await varv();
  assert.deepEqual(markerade, [`${BORD} ${SPELARE}`]);
  const prova = async (ms: number, antal: number) => {
    tid.stega(ms);
    await varv();
    assert.equal(markerade.length, antal);
  };
  await prova(9_999, 1);
  await prova(1, 2);
  // Ett märke som faller eller hänger stoppar inte närvaron, och stänger ingenting.
  markera = async () => Promise.reject(new Error('databasen'));
  await prova(10_000, 3);
  markera = () => ALDRIG;
  await prova(10_000, 4);
  markera = async () => {};
  await prova(4_000, 4);
  await prova(9_999, 4);
  await prova(1, 5);
  assert.deepEqual([ws.stangningar, h.antal.las], [[], 1]);
  ws.stangs(1000);
  const { prova: provade } = h.antal;
  for (let nr = 0; nr < 3; nr++) await prova(10_000, 5);
  assert.equal(h.antal.prova, provade);
  await slappt(h, ws);

  const nekad = await h.medRam({ bordId: ANNAT_BORD });
  await varv();
  sagtNej = true;
  await prova(10_000, 6);
  assert.deepEqual([nekad.stangningar, nekad.ramar.length], [stangd(1008, 'utloggad'), 1]);
});

test('395: den som är ansluten utan att göra något behåller platsen efter 121 sekunder, och efter stängningen släpps den', async (t) => {
  const tid = latsadTid(t);
  const { bord: { oppet: bordId }, spelare: { a1: kontoId } } = ID;
  const koordinator: Koordinator = skapaKoordinator({ store: skapaMinneslager(), clock: tid.nu, random: deterministicRandom('närvaro') });
  const lage = async (): Promise<Bordslage> => await koordinator.snapshot(bordId, kontoId) as Bordslage;
  let nummer = 0;
  const gor = async (op: string, falt: Record<string, unknown>) => {
    const commandId = `00000000-0000-4000-9000-${String(++nummer).padStart(12, '0')}`;
    await koordinator.command({ actorId: kontoId }, { roomId: bordId, commandId, op, ...falt });
  };
  await gor('join', { seats: [0], seatGens: { 0: 0 }, memberGen: 0 });
  const { windowId, settings } = await lage();
  await gor('bet', { seat: 0, field: 'main', chip: settings.chips.find((chip) => chip >= settings.limits.min), windowId });
  await gor('ready', { windowId });

  const h = rigg(t, tid, {
    las: async () => {
      const nu = await lage();
      const { presentationVer, windowId, configVersion } = nu;
      return { lage: nu, presentation: presentationVer === 0 ? null : { ...presentationen(presentationVer, bordId), windowId, configVersion } };
    },
    narvarande: ({ aktor }) => koordinator.seen(bordId, aktor.kontoId),
  });
  const korda: string[] = [];
  const klockan = async () => {
    const iTur = await koordinator.dueTicks(tid.nu(), {
      onRoomError: (_, fel) => {
        throw fel;
      },
    });
    for (const handelse of iTur) {
      const svar = await koordinator.tick(handelse);
      if (svar.outcome === 'applied') korda.push(handelse.kind);
    }
  };
  const ws = await h.medRam({ bordId, aktor: spelaren({ kontoId }) });
  // Efter 122 sekunder är rundan slut, och fönstret efter den har inte stått så länge att platsen släpps för att ingen satsar.
  for (const ms of [...Array<number>(12).fill(10_000), 2_000]) {
    tid.stega(ms);
    await varv();
    await klockan();
  }
  assert.deepEqual([ws.stangningar, h.antal.narvarande, korda.filter((slag) => slag.startsWith('seat.'))], [[], 13, []]);
  const kvar = await lage();
  assert.deepEqual([kvar.phase, kvar.me.seats, kvar.me.active], ['bets', [0], true]);

  ws.stangs(1000);
  tid.stega(121_000);
  await varv();
  await klockan();
  assert.deepEqual([h.antal.narvarande, korda.includes('seat.release'), (await lage()).me.seats], [13, true, []]);
});

// Stoppet ------------------------------------------------------------------------------------------------------------

test('ett stopp ger 1012 till alla, och den som kommer efter stoppet får samma svar utan att något läses', async (t) => {
  const h = rigg(t, latsadTid(t));
  const alla = [await h.medRam(), await h.medRam({ bordId: ANNAT_BORD })];
  await varv();
  const { las } = h.antal;
  h.kanal.stang();
  h.kanal.stang();
  const sen = h.anslut();
  await varv();
  for (const ws of [...alla, sen]) assert.deepEqual(ws.stangningar, stangd(1012, 'omstart'));
  assert.deepEqual([h.kanal.antal, h.antal.las, sen.ramar], [0, las, []]);
});
