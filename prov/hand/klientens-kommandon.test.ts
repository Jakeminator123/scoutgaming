// Klientens egen kod för kommandon mot den riktiga spelservern, genom webbens signering. Åtta av de sjutton fallen i det gamla
// provet för klienten (test/rooms/shared-room-command-client.mjs) ligger här: de som handlar om vad servern gör med samma
// tryck en gång till. De nio andra behöver ingen server och står i spel/blackjack/klient/prov/kommandon.test.ts.
// Varje fall räknar i databasen: ett kvitto för varje nummer, och en reservation med rätt belopp för insatsen.
// De fyra sista fallen är nya. De trycker på hela bordet, som sidan öppnar det: dubbla, dela, försäkra, sidoinsats och Ångra.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test, type TestContext } from 'node:test';
import { transaktion } from '@scout/grund-databas';
import { FELKODER } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import type { Bordet, Bordsbild, Tryck } from '@scout/spel-blackjack-klient';
import { type Avsikt, type Kommandoklient, skapaKommandoklient } from '@scout/spel-blackjack-klient/kommandon';
import type { Provperson } from '@scout/prov-fixtur/aktor';
import { type Anrop, type Anslutning, BORDET, type Kedja, laggSko, nyKedja, platsen, type Ram, SALDO, tills, type Webblasare } from './kedja.ts';

const PLATS = 2;
/** Klientens egen tidsgräns för ett försök. Här går den ut när provet säger det, så att inget prov väntar i tio sekunder. */
const TIDSGRANS_MS = 10_000;

type Spelare = Pick<Webblasare, 'kontoId' | 'anrop' | 'tappa' | 'lyssna'> & {
  klient: Kommandoklient;
  /** Varje nummer som klienten har bett om. */
  nummer: readonly string[];
  /** Tidsgränsen går ut för det försök som pågår. */
  tidenUte(): void;
};

/** Klienten som sidan skapar den, med en kortare paus före omförsöket. */
async function spelare(k: Kedja, vem: Provperson): Promise<Spelare> {
  const webblasare = await k.webblasare(vem);
  const nummer: string[] = [];
  const granser = new Map<object, () => void>();
  const klient = skapaKommandoklient({
    bordId: BORDET, felkoder: FELKODER, tidsgransMs: TIDSGRANS_MS, omforsokEfterMs: 20,
    nyttId() {
      nummer.push(randomUUID());
      return nummer.at(-1)!;
    },
    hamta: webblasare.fetch,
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
    ...webblasare, klient, nummer,
    tidenUte() {
      assert.equal(granser.size, 1, 'ett försök i taget');
      for (const gor of granser.values()) gor();
    },
  };
}

type Belopp = [slag: string, belopp: number];
type Bokfort = { kvitton: string[]; reservationer: Belopp[]; rorelser: Belopp[]; saldo: number };
/** Det databasen har sparat om spelaren vid bordet: numren med ett kvitto, i den ordning de kom, och pengarna. */
async function bokfort({ bas }: Kedja, { kontoId }: Pick<Webblasare, 'kontoId'>): Promise<Bokfort> {
  const rader = async <T>(sql: string): Promise<T[]> => (await bas.admin.query<{ rad: T }>(sql, [BORDET, kontoId])).rows.map(({ rad }) => rad);
  const [saldo] = (await bas.admin.query<{ saldo: number }>('SELECT balance_minor::int AS saldo FROM play.players WHERE id = $1', [kontoId])).rows;
  return {
    kvitton: await rader('SELECT command_id AS rad FROM play.table_receipts WHERE table_id = $1 AND player_id = $2 ORDER BY at, command_id'),
    reservationer: await rader('SELECT json_build_array(kind, amount_minor) AS rad FROM play.wallet_reservations WHERE table_id = $1 AND player_id = $2'),
    rorelser: await rader('SELECT json_build_array(kind, amount_minor) AS rad FROM play.ledger WHERE table_id = $1 AND player_id = $2 ORDER BY id'),
    saldo: saldo!.saldo,
  };
}
/** Bara platsen och insatsen är sparade: ett kvitto var, och en enda reservation. Saldot dras först när rundan börjar. */
async function provaEnInsats(k: Kedja, en: Spelare, belopp: number, vad: string): Promise<void> {
  assert.equal(en.nummer.length, 2, `${vad}: ett nummer för platsen och ett för insatsen`);
  const { kvitton, ...pengar } = await bokfort(k, en);
  assert.deepEqual(kvitton.sort(), en.nummer.toSorted(), `${vad}: ett kvitto för varje nummer`);
  assert.deepEqual(pengar, { reservationer: [['stake', belopp]], rorelser: [], saldo: SALDO }, `${vad}: en reservation`);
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
  assert.deepEqual(await bokfort(k, en), { kvitton: [...en.nummer], reservationer: [], rorelser: [], saldo: SALDO });
});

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

// Hela bordet i klientens egen kod: ett tryck, kommandot, ramen och nästa bild -----------------------------------------------

/** Bordet som sidan har det, och en anslutning till, där provet läser serverns tider. */
type Oppet = { k: Kedja; webblasare: Webblasare; bord: Bordet; lyssnar: Anslutning };
const bilden = ({ bord }: Oppet): Bordsbild => bord.las().bild!;

const oppet = async (k: Kedja, vem: Provperson): Promise<Oppet> => oppna(k, await k.webblasare(vem));
async function oppna(k: Kedja, webblasare: Webblasare): Promise<Oppet> {
  const bord = webblasare.oppnaBordet();
  await tills(() => bord.las().anslutning.lage === 'ansluten', 'Klienten anslöt');
  return { k, webblasare, bord, lyssnar: await webblasare.lyssna() };
}
/** Servern har sagt ja, och läget har hunnit ikapp svaret. */
async function gickIgenom({ bord }: Oppet, { slag }: Tryck): Promise<void> {
  await tills(() => bord.las().kommando.lage === 'ledig', `${slag} blev klart`);
  assert.deepEqual(bord.las().kommando, { lage: 'ledig', nej: null }, slag);
}
/** Ett tryck som blir ett enda kommando. */
async function tryck(s: Oppet, t: Tryck): Promise<void> {
  const fore = s.webblasare.anrop.length;
  s.bord.tryck(t);
  assert.equal(s.webblasare.anrop.length, fore + 1, `${t.slag} skickades`);
  await gickIgenom(s, t);
}
/** Flyttar klockan till planens slut, då turen, frågan och utfallet får synas, tills bilden är den väntade. */
async function framTill(s: Oppet, vad: string, villkor: (bild: Bordsbild) => boolean): Promise<Bordsbild> {
  await tills(() => {
    s.k.klocka.till(s.lyssnar.ramar.at(-1)!.snapshot.plan?.endAt ?? 0);
    return villkor(bilden(s));
  }, vad);
  return bilden(s);
}
/** Rundans resultat på skärmen. */
async function nettot(s: Oppet) {
  const { avgjord } = await framTill(s, 'Rundan är avgjord', (bild) => bild.avgjord?.netto != null);
  const { roundId: _, ...netto } = avgjord!.netto!;
  return netto;
}
const minTur = (drag: 'double' | 'split' | 'stand') => ({ konsol }: Bordsbild): boolean => konsol.drag.includes(drag);

/**
 * Servern sparar trycket men två svar i rad tappas, och sedan startas spelservern om. Klienten ansluter igen av sig själv, och
 * när nästa hand kan spela görs trycket om. Samma knapp trycks igen hela vägen: inget av det får bli ett kommando till, och
 * inget får hamna på nästa hand. foreOmstarten körs medan ingen vet om trycket hände. Ger numret som trycket fick.
 */
async function tappatOchAvbrutet(s: Oppet, t: Tryck, foreOmstarten: () => Promise<void> = async () => {}): Promise<string> {
  const { k, webblasare, bord } = s;
  const fore = webblasare.anrop.length;
  const skickade = (): number => webblasare.anrop.length - fore;
  let avbrott = 0;
  const slapp = bord.lyssna(() => {
    if (bord.las().anslutning.lage === 'ansluter_igen') avbrott++;
    bord.tryck(t);
  });
  webblasare.tappa(2);
  bord.tryck(t);
  bord.tryck(t);
  assert.equal(skickade(), 1, `${t.slag}: ett dubbeltryck är ett tryck`);
  await tills(() => bord.las().kommando.lage === 'osakert', `${t.slag} blev osäkert`);
  assert.equal(skickade(), 2, `${t.slag}: ett omförsök av sig självt`);
  await foreOmstarten();

  await k.startaSpelservern();
  await tills(() => avbrott > 0 && bord.las().anslutning.lage === 'ansluten', 'Klienten anslöt igen');
  s.lyssnar = await webblasare.lyssna();
  await framTill(s, 'Nästa val är öppet', ({ fas }) => fas !== 'given');
  bord.tryck(t);
  assert.deepEqual([bord.las().kommando.lage, skickade()], ['osakert', 2], `${t.slag}: ingen ny hand förrän svaret är känt`);
  slapp();
  bord.forsokIgen();
  await gickIgenom(s, t);
  const forsok: readonly Anrop[] = webblasare.anrop.slice(fore);
  assert.deepEqual(forsok.map(({ svar }) => svar), [null, null, 200], `${t.slag}: två tappade svar och ett som kom fram`);
  assert.equal(new Set(forsok.map(({ kropp }) => kropp)).size, 1, `${t.slag}: samma byte i varje försök`);
  return (JSON.parse(forsok[0]!.kropp) as { commandId: string }).commandId;
}
/** Allt klienten har skickat har ett kvitto var, och saldot på skärmen är databasens. */
async function provaBoken(s: Oppet, vantat: Omit<Bokfort, 'kvitton'>): Promise<void> {
  const { kvitton, ...pengar } = await bokfort(s.k, s.webblasare);
  const nummer = new Set(s.webblasare.anrop.map(({ kropp }) => (JSON.parse(kropp) as { commandId: string }).commandId));
  assert.deepEqual([kvitton.sort(), pengar], [[...nummer].sort(), vantat]);
  assert.equal(bilden(s).saldo, vantat.saldo - vantat.reservationer.reduce((summa, [, belopp]) => summa + belopp, 0));
}
/** Tar rutan och lägger marken på den. Den första rutan är ett kommando, de andra bara ett val. */
async function satsa(s: Oppet, ruta: number, mark: number): Promise<void> {
  if (bilden(s).rutor.some(({ agare }) => agare === 'jag')) s.bord.tryck({ slag: 'ruta', ruta });
  else await tryck(s, { slag: 'ruta', ruta });
  await tryck(s, { slag: 'mark', mark });
}

test('dubbla och dela: två tappade svar och en omstart mitt i handen ger en dragning var, och ingen på nästa hand', async (t) => {
  const s = await oppet(await nyKedja(t), 'a1');
  await satsa(s, 4, 1_000);
  await satsa(s, 2, 1_000);
  // Ruta 4 spelar först: 11 som dubblas och får 10. Ruta 2 har två åttor, som också går att dubbla. De delas och blir
  // 10 och 19. Dealern har 7 och 9 och drar 2: 18.
  await laggSko(s.k, ['6♠', '8♠', '7♣', '5♦', '8♦', '9♥', '10♦', '2♥', 'A♣', '2♣']);
  await tryck(s, { slag: 'redo' });
  await framTill(s, 'Dubbla går', minTur('double'));
  const dubblad = await tappatOchAvbrutet(s, { slag: 'drag', drag: 'double' });
  await provaBoken(s, { reservationer: [], rorelser: [['stake', -2_000], ['double', -1_000]], saldo: SALDO - 3_000 });
  await framTill(s, 'Dela går', minTur('split'));
  assert.deepEqual(bilden(s).rutor[2]!.hander.map(({ iTur, insats, dubblad: gjord }) => [iTur, insats, gjord]), [[true, 1_000, false]]);
  const delad = await tappatOchAvbrutet(s, { slag: 'drag', drag: 'split' });
  assert.notEqual(delad, dubblad);
  await provaBoken(s, { reservationer: [], rorelser: [['stake', -2_000], ['double', -1_000], ['split', -1_000]], saldo: SALDO - 4_000 });

  const spelade: number[] = [];
  for (let nr = 0; nr < 2; nr++) {
    const { rutor } = await framTill(s, 'Stanna går', minTur('stand'));
    spelade.push(rutor[2]!.hander.find(({ iTur }) => iTur)!.handNr);
    await tryck(s, { slag: 'drag', drag: 'stand' });
  }
  assert.deepEqual(spelade, [2, 1], 'hand 1 spelar sist');
  const netto = await nettot(s);
  // 4 000 för den dubblade handen och 2 000 för den ena delade.
  assert.deepEqual(netto, { insats: 4_000, ater: 6_000, netto: 2_000, utfall: 'vinst' });
  await provaBoken(s, {
    reservationer: [], rorelser: [['stake', -2_000], ['double', -1_000], ['split', -1_000], ['payout', 6_000]], saldo: SALDO + 2_000,
  });
});

test('försäkra: beloppet i frågan är exakt det som servern reserverar, en gång, och dras när alla har svarat', async (t) => {
  const k = await nyKedja(t);
  const [s, andra] = [await oppet(k, 'a1'), await k.webblasare('a2')];
  const andras = [await andra.lyssna()];
  await satsa(s, 4, 1_000);
  await satsa(s, 2, 2_500);
  const { snapshot: { windowId } } = await andra.skicka('join', platsen(6));
  await andra.skicka('bet', { windowId, seat: 6, field: 'main', chip: 500 });
  // Dealern visar ett ess och har en kung under. Ingen annan har blackjack.
  await laggSko(k, ['10♠', '10♥', '9♠', 'A♣', '7♦', '8♦', '9♦', 'K♥']);
  await andra.skicka('ready', { windowId });
  await tryck(s, { slag: 'redo' });
  const { konsol } = await framTill(s, 'Frågan om försäkring kom', ({ konsol: { forsakra } }) => forsakra !== null);
  // Halva 1 000 och halva 2 500.
  assert.deepEqual(konsol.forsakra, { belopp: 1_750, ja: true });
  /** Beloppet vid varje hand på skärmen, medan den andra inte har svarat. Tillsammans är de precis det som är reserverat. */
  const vidHanden = async (): Promise<void> => {
    const synligt = () => bilden(s).rutor.flatMap(({ ruta, hander }) => hander.map(({ forsakring }) => [ruta, forsakring] as const));
    await tills(() => synligt().some(([, belopp]) => belopp > 0), 'Försäkringen syns vid handen');
    assert.deepEqual([bilden(s).fas, synligt()], ['forsakring_andra', [[2, 1_250], [4, 500], [6, 0]]]);
    assert.deepEqual((await bokfort(k, s.webblasare)).reservationer, [['insurance', synligt().reduce((summa, [, belopp]) => summa + belopp, 0)]]);
    // Den andra har samma version, och inget i ramen säger vad som svarades.
    const { snapshot: { version } } = await s.lyssnar.ram(({ snapshot: { me } }) => me.insurance !== undefined);
    const { snapshot } = await andras.at(-1)!.ram((ram) => ram.snapshot.version >= version);
    assert.deepEqual([snapshot.round!.phase, snapshot.me.insuranceDue], ['insurance', true]);
  };
  await tappatOchAvbrutet(s, { slag: 'forsakra', ja: true }, vidHanden);
  andras.push(await andra.lyssna());
  await vidHanden();
  await provaBoken(s, { reservationer: [['insurance', konsol.forsakra!.belopp!]], rorelser: [['stake', -3_500]], saldo: SALDO - 3_500 });
  for (const { ramar } of andras) for (const ram of ramar) assert.doesNotMatch(JSON.stringify(ram), /"insurance":|"insured":[^0]/, 'den andra ser ett svar som inte är hans');

  // Den andra tackar nej, och då dras försäkringen. Den ger tre gånger beloppet, så rundan går jämnt ut.
  await andra.skicka('insurance', { roundId: s.lyssnar.ramar.at(-1)!.snapshot.roundId, phase: 'insurance', take: false });
  for (const { ram } of [s.lyssnar, andras.at(-1)!]) {
    const { snapshot: { round, me } } = await ram(({ snapshot }) => snapshot.round != null && snapshot.round.phase !== 'insurance');
    assert.deepEqual([round!.hands.map(({ box, insured }) => [box, insured]).sort(), me.insurance], [[[2, 1_250], [4, 500], [6, 0]], undefined], 'nu ser alla den på handen');
  }
  assert.deepEqual(await nettot(s), { insats: 5_250, ater: 5_250, netto: 0, utfall: 'lika' });
  await provaBoken(s, { reservationer: [], rorelser: [['stake', -3_500], ['insurance', -1_750], ['payout', 5_250]], saldo: SALDO });
});

test('sidoinsats: två tappade svar och en omstart ger en enda insats, och en vunnen hand som kostade mer är ingen vinst', async (t) => {
  const s = await oppet(await nyKedja(t), 'a1');
  await satsa(s, 2, 1_000);
  await tappatOchAvbrutet(s, { slag: 'sido', falt: 'pp', mark: 500 });
  await provaBoken(s, { reservationer: [['stake', 1_500]], rorelser: [], saldo: SALDO });
  assert.deepEqual(bilden(s).rutor[2]!.insats, { main: 1_000, pp: 500, tp: 0 });
  await tryck(s, { slag: 'sido', falt: 'tp', mark: 1_000 });
  // 19 mot 18, utan par och utan 21+3.
  await laggSko(s.k, ['10♠', '7♣', '9♦', '9♥', '2♣']);
  await tryck(s, { slag: 'redo' });
  await framTill(s, 'Stanna går', minTur('stand'));
  await tryck(s, { slag: 'drag', drag: 'stand' });
  assert.deepEqual(await nettot(s), { insats: 2_500, ater: 2_000, netto: -500, utfall: 'forlust' });
  assert.deepEqual(bilden(s).avgjord!.platser, [{ box: 2, insats: 1_000, ater: 2_000, utfall: 'vinst' }]);
  await provaBoken(s, { reservationer: [], rorelser: [['stake', -2_500], ['payout', 2_000]], saldo: SALDO - 500 });
});

test('Ångra efter Rensa och en omladdning: två tappade svar och en omstart ger insatserna tillbaka, en gång', async (t) => {
  const fore = await oppet(await nyKedja(t), 'a1');
  await satsa(fore, 2, 1_000);
  await tryck(fore, { slag: 'sido', falt: 'pp', mark: 500 });
  const lagd = { reservationer: [['stake', 1_500]] as Belopp[], rorelser: [], saldo: SALDO };
  await provaBoken(fore, lagd);
  await tryck(fore, { slag: 'rensa' });
  assert.deepEqual(bilden(fore).rutor[2]!.insats, { main: 0, pp: 0, tp: 0 });
  await provaBoken(fore, { ...lagd, reservationer: [] });

  // Omladdningen: samma inloggning, men klienten är ny och minns inget av det som trycktes.
  fore.bord.stang();
  fore.lyssnar.ws.close();
  const s = await oppna(fore.k, fore.webblasare);
  assert.deepEqual([bilden(s).konsol.angra, bilden(s).konsol.rensa], [true, false]);
  await tappatOchAvbrutet(s, { slag: 'angra' });
  assert.deepEqual(bilden(s).rutor[2]!.insats, { main: 1_000, pp: 500, tp: 0 });
  await provaBoken(s, lagd);
  assert.equal(new Set(s.webblasare.anrop.map(({ kropp }) => kropp)).size, 5, 'rutan, två insatser, Rensa och ett Ångra');
});
