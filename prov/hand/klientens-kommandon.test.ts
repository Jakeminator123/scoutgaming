// Klientens egen kod för kommandon mot den riktiga spelservern, genom webbens signering. Åtta av de sjutton fallen i det gamla
// provet för klienten (test/rooms/shared-room-command-client.mjs) ligger här: de som handlar om vad servern gör med samma
// tryck en gång till. De nio andra behöver ingen server och står i spel/blackjack/klient/prov/kommandon.test.ts.
// Varje fall räknar i databasen: ett kvitto för varje nummer, och en reservation med rätt belopp för insatsen.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { transaktion } from '@scout/grund-databas';
import { FELKODER } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { type Avsikt, type Kommandoklient, skapaKommandoklient } from '@scout/spel-blackjack-klient/kommandon';
import type { Provperson } from '@scout/prov-fixtur/aktor';
import { type Anslutning, BORDET, type Kedja, nyKedja, type Ram, SALDO, tills } from './kedja.ts';

const PLATS = 2;
/** Klientens egen tidsgräns för ett försök. Här går den ut när provet säger det, så att inget prov väntar i tio sekunder. */
const TIDSGRANS_MS = 10_000;

/** Ett anrop som klienten har gjort. svar är statusen, eller null när inget svar kom fram. */
type Anrop = { adress: string; val: RequestInit; kropp: string; svar: number | null };
type Spelare = {
  kontoId: string;
  klient: Kommandoklient;
  anrop: readonly Anrop[];
  /** Varje nummer som klienten har bett om. */
  nummer: readonly string[];
  /** Webben tappar svaren på så här många av klientens nästa anrop. */
  tappa(antal: number): void;
  /** Tidsgränsen går ut för det försök som pågår. */
  tidenUte(): void;
  lyssna(): Promise<Anslutning>;
};

/** Klienten som sidan skapar den, med en kortare paus före omförsöket. */
async function spelare(k: Kedja, vem: Provperson): Promise<Spelare> {
  const webblasare = await k.webblasare(vem);
  const anrop: Anrop[] = [];
  const nummer: string[] = [];
  const granser = new Map<object, () => void>();
  let tappas = 0;
  const klient = skapaKommandoklient({
    bordId: BORDET, felkoder: FELKODER, tidsgransMs: TIDSGRANS_MS, omforsokEfterMs: 20,
    nyttId() {
      nummer.push(randomUUID());
      return nummer.at(-1)!;
    },
    async hamta(adress, val) {
      const ett: Anrop = { adress, val, kropp: String(val.body), svar: null };
      anrop.push(ett);
      if (tappas > 0) {
        tappas--;
        void k.tappaNastaSvar();
      }
      const svar = await webblasare.fetch(adress, val);
      ett.svar = svar.status;
      return svar;
    },
    tid: {
      satt(gor, ms) {
        if (ms !== TIDSGRANS_MS) return setTimeout(gor, ms);
        const id = {};
        granser.set(id, gor);
        return id;
      },
      rensa(id) {
        if (!granser.delete(id as object)) clearTimeout(id as NodeJS.Timeout);
      },
    },
  });
  return {
    kontoId: webblasare.kontoId, klient, anrop, nummer, lyssna: () => webblasare.lyssna(),
    tappa: (antal) => void (tappas = antal),
    tidenUte() {
      assert.equal(granser.size, 1, 'ett försök i taget');
      for (const gor of granser.values()) gor();
    },
  };
}

type Bokfort = { kvitton: string[]; reservationer: [slag: string, belopp: number][]; rorelser: number; saldo: number };
/** Det databasen har sparat om spelaren vid bordet: numren med ett kvitto, i den ordning de kom, och pengarna. */
async function bokfort({ bas }: Kedja, { kontoId }: Spelare): Promise<Bokfort> {
  const rader = async <T>(sql: string): Promise<T[]> => (await bas.admin.query<{ rad: T }>(sql, [BORDET, kontoId])).rows.map(({ rad }) => rad);
  const [saldo] = (await bas.admin.query<{ saldo: number }>('SELECT balance_minor::int AS saldo FROM play.players WHERE id = $1', [kontoId])).rows;
  return {
    kvitton: await rader('SELECT command_id AS rad FROM play.table_receipts WHERE table_id = $1 AND player_id = $2 ORDER BY at, command_id'),
    reservationer: await rader('SELECT json_build_array(kind, amount_minor) AS rad FROM play.wallet_reservations WHERE table_id = $1 AND player_id = $2'),
    rorelser: (await rader('SELECT id::int AS rad FROM play.ledger WHERE table_id = $1 AND player_id = $2')).length,
    saldo: saldo!.saldo,
  };
}
/** Bara platsen och insatsen är sparade: ett kvitto var, och en enda reservation. Saldot dras först när rundan börjar. */
async function provaEnInsats(k: Kedja, en: Spelare, belopp: number, vad: string): Promise<void> {
  assert.equal(en.nummer.length, 2, `${vad}: ett nummer för platsen och ett för insatsen`);
  const { kvitton, ...pengar } = await bokfort(k, en);
  assert.deepEqual(kvitton.sort(), en.nummer.toSorted(), `${vad}: ett kvitto för varje nummer`);
  assert.deepEqual(pengar, { reservationer: [['stake', belopp]], rorelser: 0, saldo: SALDO }, `${vad}: en reservation`);
}
/** Alla anrop från plats nr och framåt är samma tryck: samma nummer och samma byte. */
function provaSammaByte({ anrop, nummer }: Spelare, nr: number, avsikt: Avsikt, svaren: (number | null)[]): void {
  const forsok = anrop.slice(nr);
  assert.deepEqual(forsok.map(({ svar }) => svar), svaren);
  assert.deepEqual(new Set(forsok.map(({ kropp }) => kropp)).size, 1, 'samma byte i varje försök');
  assert.deepEqual(JSON.parse(forsok[0]!.kropp), { ...avsikt, commandId: nummer.at(-1) });
}

const join = (plats = PLATS): Avsikt => ({ op: 'join', memberGen: 0, seats: [plats], seatGens: { [plats]: 0 } });
const insats = ({ windowId }: Bordslage, chip = 1_000): Extract<Avsikt, { op: 'bet' }> => ({ op: 'bet', windowId, seat: PLATS, field: 'main', chip });

/** Kedjan, och en spelare som har satt sig med klienten. */
async function sattSpelare(t: TestContext): Promise<{ k: Kedja; en: Spelare; lyssnar: Anslutning; lage: Bordslage }> {
  const k = await nyKedja(t);
  const en = await spelare(k, 'a1');
  const lyssnar = await en.lyssna();
  const satt = await en.klient.skicka(join());
  assert.equal(satt.status, 'ok');
  const { snapshot: lage } = await lyssnar.ram(({ snapshot }) => snapshot.owners[PLATS] === en.kontoId);
  return { k, en, lyssnar, lage };
}

/**
 * Håller spelarens konto låst medan arbetet pågår. Spelservern tar emot kommandot och väntar, så klienten får inget svar.
 * iKo är klar när ett kommando står och väntar på just det låset.
 */
async function medLastKonto({ bas }: Kedja, { kontoId }: Spelare, arbete: (iKo: () => Promise<void>) => Promise<void>): Promise<void> {
  await transaktion(bas.admin, async (tx) => {
    const { rows: [las] } = await tx.query<{ pid: number }>('SELECT pg_backend_pid() AS pid FROM play.players WHERE id = $1 FOR UPDATE', [kontoId]);
    // På en egen anslutning: i en transaktion fryser PostgreSQL listan över anslutningar vid den första frågan, och en
    // anslutning som spelservern öppnar efter det skulle aldrig synas.
    const vantar = async (): Promise<boolean> =>
      (await bas.admin.query('SELECT 1 FROM pg_stat_activity WHERE $1 = ANY (pg_blocking_pids(pid))', [las!.pid])).rows.length > 0;
    await arbete(() => tills(vantar, 'Kommandot nådde spelservern'));
  });
}

test('trycket går till bordets egen adress, svaret ger bara resultatet, och läget når samma version', async (t) => {
  const k = await nyKedja(t);
  const en = await spelare(k, 'a1');
  const lyssnar = await en.lyssna();
  const seats = [PLATS];
  const svar = en.klient.skicka({ op: 'join', memberGen: 0, seats, seatGens: { [PLATS]: 0 } });
  // Klienten har redan skrivit kommandot. Det som sidan gör med sin egen lista sedan når aldrig servern.
  seats[0] = 6;
  assert.equal(en.klient.lage, 'skickar');
  const utfall = await svar;
  const { snapshot } = await lyssnar.ram(({ snapshot: { owners } }) => owners.some((vem) => vem !== null));
  assert.equal(snapshot.owners[PLATS], en.kontoId);
  assert.deepEqual(utfall, { status: 'ok', commandId: en.nummer[0], replay: false, resultat: { op: 'join', version: snapshot.version } });

  const [{ adress, val }] = en.anrop as [Anrop];
  assert.equal(adress, `/api/shared-room/${BORDET}/command`);
  assert.deepEqual([val.method, val.credentials, val.mode, val.redirect, val.cache], ['POST', 'same-origin', 'same-origin', 'error', 'no-store']);
  assert.deepEqual([en.anrop.length, en.klient.lage], [1, 'ledig']);
  assert.deepEqual(await bokfort(k, en), { kvitton: [...en.nummer], reservationer: [], rorelser: 0, saldo: SALDO });
});

/** Skons nästa kort, i den ordning de dras. */
async function laggSko({ bas }: Kedja, kort: readonly string[]): Promise<void> {
  await transaktion(bas.admin, async (tx) => {
    const { rows: [bord] } = await tx.query<{ state: { game: { shoe: { cards: object[] } } } }>('SELECT state FROM play.tables WHERE id = $1 FOR UPDATE', [BORDET]);
    const overst = kort.map((ett, nr) => ({ r: ett.slice(0, -1), s: ett.slice(-1), serial: 900 + nr }));
    bord!.state.game.shoe.cards.splice(-overst.length, overst.length, ...overst.toReversed());
    await tx.query('UPDATE play.tables SET state = $2::json WHERE id = $1', [BORDET, JSON.stringify(bord!.state)]);
  });
}

test('alla 15 kommandon går genom serverns tolk och får ja, i en riktig runda, med ett kvitto var', async (t) => {
  const { k, en, lyssnar, lage } = await sattSpelare(t);
  const gjorda = ['join'];
  /** Skickar, och väntar på läget med svarets version. Pausen har ingen version. */
  const gor = async (avsikt: Avsikt): Promise<Bordslage> => {
    const svar = await en.klient.skicka(avsikt);
    assert.ok(svar.status === 'ok' && !svar.replay && svar.resultat.op === avsikt.op, `${avsikt.op}: ${JSON.stringify(svar)}`);
    gjorda.push(avsikt.op);
    const { resultat } = svar;
    return (await lyssnar.ram(({ snapshot }) => (resultat.op === 'pause' ? snapshot.me.pausedUntil === resultat.pausedUntil : snapshot.version >= resultat.version))).snapshot;
  };
  const reserverat = async (): Promise<number> => (await bokfort(k, en)).reservationer.reduce((summa, [, belopp]) => summa + belopp, 0);
  const { windowId } = lage;
  for (const [avsikt, vantat] of [
    [insats(lage), 1_000], [{ op: 'doubleBets', windowId }, 2_000], [{ op: 'undo', windowId }, 1_000], [{ op: 'clear', windowId }, 0],
    [{ op: 'allSeats', windowId, chip: 500 }, 500],
  ] as const) {
    const { me } = await gor(avsikt);
    assert.deepEqual([await reserverat(), me.available], [vantat, SALDO - vantat], avsikt.op);
  }

  // Spelaren får 17. Dealern visar ett ess och har 9 under: 20.
  await laggSko(k, ['10♠', 'A♣', '7♦', '9♥']);
  const given = await gor({ op: 'ready', windowId });
  const roundId = given.roundId!;
  assert.deepEqual([given.phase, given.round?.phase], ['round', 'insurance']);
  k.klocka.till(given.plan!.turnAt);
  const minTur = await gor({ op: 'insurance', roundId, phase: 'insurance', take: false });
  assert.equal(minTur.round?.phase, 'decisions');
  k.klocka.till(minTur.plan!.turnAt);
  const dealerns = await gor({ op: 'act', roundId, turnSeq: minTur.turnSeq, box: PLATS, handIndex: minTur.round!.active, action: 'stand' });
  k.klocka.till(dealerns.plan!.endAt);
  const { snapshot: avraknad }: Ram = await lyssnar.ram(({ snapshot: { phase } }) => phase === 'settled');
  assert.deepEqual([avraknad.me.lastSettlement?.insats, avraknad.me.lastSettlement?.ater, avraknad.me.available], [500, 0, SALDO - 500]);

  const nasta = await gor({ op: 'next', roundId });
  assert.notEqual(nasta.windowId, windowId);
  await gor({ op: 'repeat', windowId: nasta.windowId });
  assert.equal(await reserverat(), 500);
  const { me: { available: pafyllt } } = await gor({ op: 'refill' });
  assert.equal(pafyllt, SALDO - 1_000 + nasta.settings.refill);
  await gor({ op: 'wait' });
  await gor({ op: 'pause' });
  const { owners } = await gor({ op: 'leave', memberGen: nasta.me.memberGen });
  assert.ok(owners.every((vem) => vem === null));

  assert.deepEqual([gjorda.length, new Set(gjorda).size], [15, 15]);
  assert.deepEqual(en.anrop.map(({ svar }) => svar), Array.from({ length: 15 }, () => 200));
  assert.equal(new Set(en.nummer).size, 15);
  const { kvitton, reservationer, saldo } = await bokfort(k, en);
  assert.deepEqual([kvitton.sort(), reservationer, saldo], [en.nummer.toSorted(), [], SALDO - 500 + nasta.settings.refill]);
});

test('ett dubbeltryck blir ett enda kommando, och ett tryck medan svaret är på väg får inget eget nummer', async (t) => {
  const { k, en, lage } = await sattSpelare(t);
  const tryck = [insats(lage), insats(lage), insats(lage, 2_500)].map((ett) => en.klient.skicka(ett));
  assert.deepEqual(await en.klient.forsokIgen(), { status: 'upptagen' });
  const svaren = await Promise.all(tryck);
  assert.deepEqual(svaren.map(({ status }) => status), ['ok', 'upptagen', 'upptagen']);
  assert.equal(en.klient.lage, 'ledig');
  provaSammaByte(en, 1, insats(lage), [200]);
  await provaEnInsats(k, en, 1_000, 'dubbeltrycket');
});

test('tappas svaret när servern har sparat ger omförsöket samma nummer, samma byte och det sparade svaret', async (t) => {
  const { k, en, lyssnar, lage } = await sattSpelare(t);
  en.tappa(1);
  const svar = await en.klient.skicka(insats(lage));
  assert.ok(svar.status === 'ok' && svar.replay, JSON.stringify(svar));
  provaSammaByte(en, 1, insats(lage), [null, 200]);
  await provaEnInsats(k, en, 1_000, 'ett tappat svar');
  const { snapshot } = await lyssnar.ram(({ snapshot: { bets } }) => bets[PLATS]!.main > 0);
  assert.deepEqual([snapshot.version, snapshot.bets[PLATS]!.main, snapshot.me.available], [svar.resultat.op === 'bet' && svar.resultat.version, 1_000, SALDO - 1_000]);

  // Nästa tryck: tre svar i rad tappas. Då är det osäkert, och ingen ny insats går att lägga innan svaret är känt.
  en.tappa(3);
  const angra: Avsikt = { op: 'undo', windowId: lage.windowId };
  assert.deepEqual(await en.klient.skicka(angra), { status: 'osakert', commandId: en.nummer[2] });
  assert.equal(en.klient.lage, 'osaker');
  assert.deepEqual(await en.klient.skicka(insats(lage)), { status: 'upptagen' });
  assert.equal((await en.klient.forsokIgen()).status, 'osakert');
  const till = await en.klient.forsokIgen();
  assert.ok(till.status === 'ok' && till.replay, JSON.stringify(till));
  provaSammaByte(en, 3, angra, [null, null, null, 200]);
  const { kvitton, reservationer } = await bokfort(k, en);
  assert.deepEqual([kvitton.sort(), reservationer], [en.nummer.toSorted(), []], 'insatsen är ångrad en gång');
  assert.equal(en.nummer.length, 3);
});

test('ett 503 före sparandet och ett 503 efter det ger båda ett enda kommando', async (t) => {
  const { k, en, lage } = await sattSpelare(t);
  // Före: spelservern är på väg ner och tar inte emot något.
  await k.stoppaTjansten();
  const osakert = await en.klient.skicka(insats(lage));
  assert.deepEqual(osakert, { status: 'osakert', commandId: en.nummer[1] });
  assert.deepEqual(await en.klient.skicka(insats(lage, 2_500)), { status: 'upptagen' });
  const innan = await bokfort(k, en);
  assert.deepEqual([innan.kvitton, innan.reservationer], [[en.nummer[0]], []], 'inget är sparat än');
  await k.startaSpelservern();
  const till = await en.klient.forsokIgen();
  assert.ok(till.status === 'ok' && !till.replay, JSON.stringify(till));
  provaSammaByte(en, 1, insats(lage), [503, 503, 200]);
  await provaEnInsats(k, en, 1_000, '503 före');

  // Efter: insatsen är sparad, men närvaron som skrivs sedan går inte att skriva.
  await k.bas.admin.query('REVOKE INSERT, UPDATE ON play.table_presence FROM spelserver');
  const andra = await en.klient.skicka(insats(lage));
  assert.ok(andra.status === 'ok' && andra.replay, JSON.stringify(andra));
  provaSammaByte(en, 4, insats(lage), [503, 200]);
  const { kvitton, reservationer } = await bokfort(k, en);
  assert.deepEqual([kvitton.sort(), reservationer], [en.nummer.toSorted(), [['stake', 2_000]]], 'den andra insatsen ligger en gång');
  assert.equal(en.nummer.length, 3);
});

test('ett tydligt nej från servern sparar inget, släpper numret och låser inga knappar', async (t) => {
  const { k, en, lage } = await sattSpelare(t);
  const { windowId } = lage;
  const nej: [Avsikt, keyof typeof FELKODER][] = [
    [insats(lage, 700), 'INVALID_CHIP'], [{ ...insats(lage), windowId: 'ett-annat-fonster' }, 'STALE_COMMAND'],
    [{ ...insats(lage), seat: PLATS + 1, field: 'pp' }, 'NOT_YOUR_BOX'], [{ op: 'ready', windowId }, 'NO_BETS'], [{ op: 'repeat', windowId }, 'NO_REPEAT'],
  ];
  for (const [avsikt, kod] of nej) {
    assert.deepEqual(await en.klient.skicka(avsikt), { status: 'nekat', commandId: en.nummer.at(-1), http: FELKODER[kod], kod });
    assert.equal(en.klient.lage, 'ledig', kod);
    assert.deepEqual(await en.klient.forsokIgen(), { status: 'upptagen' }, `${kod}: inget att försöka om`);
  }
  assert.deepEqual(en.anrop.slice(1).map(({ svar }) => svar), nej.map(([, kod]) => FELKODER[kod]), 'inget nej skickas om');
  assert.equal(new Set(en.nummer).size, 1 + nej.length, 'varje tryck har sitt eget nummer');
  const { kvitton, reservationer } = await bokfort(k, en);
  assert.deepEqual([kvitton, reservationer], [[en.nummer[0]], []]);

  // Den som inte får spela får också ett nej som går att lita på: utan spelarens session, och från ett annat bolag.
  for (const [vem, http, kod] of [['scout', 401, 'ej_inloggad'], ['b1', 403, 'nekad']] as const) {
    const annan = await spelare(k, vem);
    assert.deepEqual(await annan.klient.skicka(join(4)), { status: 'nekat', commandId: annan.nummer[0], http, kod }, vem);
    assert.equal(annan.klient.lage, 'ledig');
  }

  assert.equal((await en.klient.skicka(insats(lage))).status, 'ok');
  assert.deepEqual((await bokfort(k, en)).reservationer, [['stake', 1_000]]);
});

test('går tiden ut medan servern arbetar är det osäkert, och omförsöket hittar det som ändå blev gjort', async (t) => {
  const { k, en, lage } = await sattSpelare(t);
  await medLastKonto(k, en, async (iKo) => {
    const svar = en.klient.skicka(insats(lage));
    await iKo();
    en.tidenUte();
    await tills(() => en.anrop.length === 3, 'Omförsöket skickades');
    en.tidenUte();
    assert.deepEqual(await svar, { status: 'osakert', commandId: en.nummer[1] });
    assert.equal(en.klient.lage, 'osaker');
    assert.deepEqual(await en.klient.skicka(insats(lage)), { status: 'upptagen' });
    assert.ok(en.anrop.slice(1).every(({ val }) => val.signal!.aborted), 'båda anropen är avbrutna');
  });
  await tills(async () => (await bokfort(k, en)).kvitton.length === 2, 'Kommandot blev klart på servern');
  const till = await en.klient.forsokIgen();
  assert.ok(till.status === 'ok' && till.replay, JSON.stringify(till));
  provaSammaByte(en, 1, insats(lage), [null, null, 200]);
  await provaEnInsats(k, en, 1_000, 'tidsgränsen');
});

test('ett avbrott från sidan före och under anropet ger osäkert utan omförsök, och sedan ett enda kommando', async (t) => {
  const { k, en, lage } = await sattSpelare(t);
  // Före: numret finns, men inget har skickats.
  const fore = await en.klient.skicka(insats(lage), { signal: AbortSignal.abort() });
  assert.deepEqual([fore, en.anrop.length, en.klient.lage], [{ status: 'osakert', commandId: en.nummer[1] }, 1, 'osaker']);
  assert.deepEqual((await bokfort(k, en)).kvitton, [en.nummer[0]]);
  const skickad = await en.klient.forsokIgen();
  assert.ok(skickad.status === 'ok' && !skickad.replay, JSON.stringify(skickad));
  await provaEnInsats(k, en, 1_000, 'avbrottet före');

  // Under: servern har kommandot och gör klart det.
  const styr = new AbortController();
  await medLastKonto(k, en, async (iKo) => {
    const svar = en.klient.skicka(insats(lage), { signal: styr.signal });
    await iKo();
    styr.abort();
    assert.deepEqual(await svar, { status: 'osakert', commandId: en.nummer[2] });
    assert.deepEqual([en.anrop.length, en.klient.lage], [3, 'osaker'], 'inget omförsök av sig självt');
  });
  await tills(async () => (await bokfort(k, en)).kvitton.length === 3, 'Kommandot blev klart på servern');
  const till = await en.klient.forsokIgen();
  assert.ok(till.status === 'ok' && till.replay, JSON.stringify(till));
  provaSammaByte(en, 2, insats(lage), [null, 200]);
  const { kvitton, reservationer } = await bokfort(k, en);
  assert.deepEqual([kvitton.sort(), reservationer], [en.nummer.toSorted(), [['stake', 2_000]]], 'två tryck, två insatser');
  assert.equal(en.nummer.length, 3);
});
