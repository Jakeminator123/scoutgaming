// Databasen tystnar under ett varv: svaren försvinner på vägen, och anslutningen bryts inte. Riktig PostgreSQL bakom en
// mellanhand, som i dealerworkerns prov. Körs av node prov/databas/kor.ts.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { type AddressInfo, connect, createServer, type Socket } from 'node:net';
import { test, type TestContext } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, type Klient, skapaPool } from '@scout/grund-databas';
import { type Felkod, FELKODER, type Kommandosvar } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Bordslage, Valor } from '@scout/spel-blackjack/kontrakt/lage';
import { ID } from '@scout/prov-fixtur';
import { provaktor } from '@scout/prov-fixtur/aktor';
import { kommandoId } from './hjalp.ts';
import { gaendeKlocka, nyBas, type Provsvar, startaSpelserver } from './starta.ts';

const { oppet: BORDET } = ID.bord;
const { a1: A1 } = ID.spelare;
/** Startkrediten i fixturen, och påfyllningen vid bordet. */
const SALDO = 100_000;
const PAFYLLNING = 100_000;
const INSATS = 10_000;
const PLATS = 3;
/** Provets egen svarMs. Processens är längre än serverns gränser, och står i start.ts. */
const SVAR_MS = 500;

type Falt = Record<string, unknown>;

/** Skickar allt vidare till databasen. tysta gör att de anslutningar som finns just då aldrig mer får ett svar. Nya går bra. */
async function mellanhand(t: TestContext, adress: string): Promise<{ adress: string; tysta(): number; bryt(): void }> {
  const mal = new URL(adress);
  const oppna = new Map<Socket, Socket>();
  const server = createServer((klient) => {
    const databas = connect(Number(mal.port), mal.hostname);
    oppna.set(klient, databas);
    klient.on('error', () => {});
    databas.on('error', () => {});
    klient.on('close', () => {
      oppna.delete(klient);
      databas.destroy();
    });
    klient.pipe(databas).pipe(klient);
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const bryt = (): void => {
    for (const klient of oppna.keys()) klient.destroy();
  };
  t.after(() => {
    bryt();
    server.close();
  });
  const ny = new URL(adress);
  ny.port = String((server.address() as AddressInfo).port);
  return {
    adress: ny.href,
    bryt,
    tysta() {
      for (const [klient, databas] of oppna) {
        databas.unpipe(klient);
        databas.resume();
      }
      return oppna.size;
    },
  };
}

/** Samma pool. fore får varje sats i en transaktion innan den skickas, och säger själv till när den hör till avräkningen. */
function medVakt(pool: Databaspool, fore: (sql: string, avraknar: boolean) => void): Databaspool {
  return {
    query: (sql, varden) => pool.query(sql, varden),
    end: () => pool.end(),
    async connect() {
      const klient = await pool.connect();
      let avraknar = false;
      const vaktad: Klient['query'] = (sql, varden) => {
        avraknar ||= sql.includes('INSERT INTO play.settlements');
        fore(sql, avraknar);
        return klient.query(sql, varden);
      };
      return new Proxy(klient, {
        get(mal, namn) {
          if (namn === 'query') return vaktad;
          const varde: unknown = Reflect.get(mal, namn, mal);
          return typeof varde === 'function' ? (varde as (...arg: unknown[]) => unknown).bind(mal) : varde;
        },
      });
    },
  };
}

/** Lägger korten överst i skon, i den ordning de dras: spelarens, dealerns öppna, spelarens och dealerns dolda. */
async function laggSko(admin: Databaspool, valorer: readonly Valor[]): Promise<void> {
  const { rows: [bord] } = await admin.query<{ state: { game: { shoe: { cards: unknown[] } } } }>(
    'SELECT state FROM play.tables WHERE id = $1', [BORDET],
  );
  const kort = valorer.map((r, nr) => ({ r, s: '♠♦♥♣'[nr % 4], serial: 900 + nr }));
  bord!.state.game.shoe.cards.splice(-kort.length, kort.length, ...kort.toReversed());
  await admin.query('UPDATE play.tables SET state = $2::json WHERE id = $1', [BORDET, JSON.stringify(bord!.state)]);
}

/** Väntar in ett villkor i högst valMs. Felet säger vad som aldrig hände. */
async function tills(villkor: () => boolean | Promise<boolean>, vad: string, valMs = 30_000): Promise<void> {
  const sist = performance.now() + valMs;
  while (!(await villkor())) {
    if (performance.now() > sist) throw new Error(`${vad} hände inte på ${valMs} ms.`);
    await vanta(10);
  }
}

const NAR = {
  // Satsen når databasen, men svaret kommer aldrig. Anslutningen bryts efter två väntningar, och inget är sparat.
  'avräkningens sats': { tystaVid: (sql: string, avraknar: boolean): boolean => avraknar && sql.includes('INSERT INTO play.settlements'), sparad: false },
  // Databasen sparar, men svaret på COMMIT kommer aldrig. Servern vet inte om rundan är avräknad.
  'avräkningens COMMIT': { tystaVid: (sql: string, avraknar: boolean): boolean => avraknar && sql === 'COMMIT', sparad: true },
} as const;

for (const [nar, { tystaVid, sparad }] of Object.entries(NAR)) {
  test(`databasen tystnar vid ${nar}: hälsan säger ifrån, klockan kommer igen, och rundan avräknas en gång`, { timeout: 120_000 }, async (t) => {
    const bas = await nyBas(t);
    const { admin } = bas;
    const emellan = await mellanhand(t, bas.adress('spelserver'));
    const pool = skapaPool({ adress: emellan.adress, ca: bas.ca, namn: 'spelserver', svarMs: SVAR_MS });
    let stangd: Promise<void> | undefined;
    const stangPoolen = (): Promise<void> => (stangd ??= pool.end());
    t.after(stangPoolen);
    const { huvuden } = await provaktor(bas, 'a1');
    const kaka = { cookie: huvuden.get('cookie')! };
    const gar = gaendeKlocka();
    let fram = 0;
    const klocka = { nu: () => gar.nu() + fram };

    let vantar = false;
    let tystade = 0;
    const loggat: Falt[] = [];
    /** Det som syntes utifrån i samma stund som klockan föll: hälsan över HTTP och ett nytt kommando. */
    const underAvbrottet = Promise.withResolvers<{ klar: boolean; halsa: Promise<Provsvar>; kommando: Promise<Provsvar> }>();
    const server = await startaSpelserver(t, bas, {
      klocka,
      pool: medVakt(pool, (sql, avraknar) => {
        if (!vantar || !tystaVid(sql, avraknar)) return;
        vantar = false;
        tystade = emellan.tysta();
      }),
      logga(rad) {
        loggat.push(rad);
        if (tystade === 0 || rad.slag !== 'korning_fel' || rad['kod'] !== 'shared_table_system_failed') return;
        underAvbrottet.resolve({ klar: server.spelserver.halsa().klar, halsa: server.fraga('/halsa'), kommando: fraga(9, 'refill') });
      },
    });
    // Efter servern och före databasen, som annars väntar på poolens anslutningar.
    bas.servrar.add(stangPoolen);
    const fraga = (nr: number, op: string, falt: Falt = {}): Promise<Provsvar> =>
      server.fraga(`/api/shared-room/${BORDET}/command`, { huvuden: kaka, kropp: { op, commandId: kommandoId(nr), ...falt } });
    const skicka = async (nr: number, op: string, falt?: Falt): Promise<Kommandosvar> => {
      const svar = await fraga(nr, op, falt);
      assert.equal(svar.status, 200, `${op}: ${svar.text}`);
      return svar.json() as Kommandosvar;
    };
    const till = (vid: number): void => void (fram += Math.max(0, vid - klocka.nu()));
    const avrakningar = async (): Promise<unknown[]> => (await admin.query('SELECT round_id FROM play.settlements')).rows;

    // En runda fram till avräkningen: 19 mot dealerns 17.
    const { snapshot: satt } = await skicka(1, 'join', { memberGen: 0, seats: [PLATS], seatGens: { [PLATS]: 0 } });
    const { windowId } = satt;
    await skicka(2, 'bet', { windowId, seat: PLATS, field: 'main', chip: INSATS });
    await laggSko(admin, ['10', '7', '9', '10']);
    const { snapshot: given } = await skicka(3, 'ready', { windowId });
    const { roundId, turnSeq, round, plan } = given;
    assert.ok(roundId && round && plan, 'rundan är dragen');
    till(plan.turnAt);
    const { snapshot: stannad } = await skicka(4, 'act', { roundId, turnSeq, box: PLATS, handIndex: round.active, action: 'stand' });
    assert.deepEqual([stannad.me.available, await avrakningar()], [SALDO - INSATS, []]);

    // Klockan ska avräkna. Mitt i det varvet tystnar varje anslutning som finns.
    vantar = true;
    till(stannad.plan!.endAt);
    const avbrott = await Promise.race([
      underAvbrottet.promise,
      vanta(20_000).then(() => {
        // Stoppet väntar annars på varvet för alltid.
        emellan.bryt();
        assert.fail(tystade === 0 ? 'Avräkningen började aldrig.' : 'Varvet väntar fortfarande på databasen: klockan står.');
      }),
    ]);
    assert.ok(tystade > 0);
    assert.equal(avbrott.klar, false, 'klockan har fallit, och tjänsten säger sig inte vara klar');
    const halsa = await avbrott.halsa;
    assert.deepEqual([halsa.status, (halsa.json() as { lever: boolean; klar: boolean }).klar], [200, false]);
    // Ett nytt kommando under avbrottet nekas, antingen för att klockan står eller för att sessionen inte gick att läsa.
    const nekat = await avbrott.kommando;
    const { kod } = nekat.json() as { kod: Felkod };
    assert.deepEqual([nekat.status, ['inte_igang', 'bordet_otillgangligt'].includes(kod), FELKODER[kod]], [503, true, 503], nekat.text);
    assert.equal((await avrakningar()).length, sparad ? 1 : 0, 'det avbrutna varvet');
    // Felet är databasens. Inget bord får skulden, och inget bord spärras.
    assert.deepEqual(loggat.filter(({ slag, kod: larm }) => slag === 'korning_fel' && larm !== 'shared_table_system_failed'), []);

    // Nätet är tillbaka: nya anslutningar får svar. Klockan kommer igen av sig själv, utan omstart.
    await tills(() => server.spelserver.halsa().klar, 'Ett lyckat varv efter avbrottet');
    await tills(async () => (await avrakningar()).length === 1, 'Avräkningen');
    const anslutning = server.anslut(BORDET, kaka);
    const { snapshot: slut } = (await anslutning.ram((ram) => (ram as { snapshot: Bordslage }).snapshot.phase === 'settled')) as { snapshot: Bordslage };
    anslutning.ws.close();
    const { hands, dealer, ...kvitto } = slut.me.lastSettlement!;
    assert.deepEqual(kvitto, { roundId, insats: INSATS, ater: 2 * INSATS });
    // Rundan är borta ur läget. Handen och dealerns kort står i kvittot, en gång, också när avräkningen fick göras om.
    assert.deepEqual([slut.round, hands!.map(({ stake, result }) => [stake, result]), dealer!.map(({ r }) => r)], [null, [[INSATS, 2 * INSATS]], ['7', '10']]);
    assert.equal(slut.me.available, SALDO + INSATS);

    // Kommandot som nekades är inte gjort. Samma id går igenom nu, en gång.
    const pafylld = await skicka(9, 'refill');
    assert.deepEqual([pafylld.replay, pafylld.snapshot.me.available], [false, SALDO + INSATS + PAFYLLNING]);

    // Flera varv senare: en insats, en utbetalning och en avräkning. Böckerna prövas dessutom när provet är slut.
    await vanta(1_000);
    const { rows: rorelser } = await admin.query('SELECT kind, amount_minor AS belopp FROM play.ledger WHERE player_id = $1 ORDER BY id', [A1]);
    assert.deepEqual(rorelser.map(({ kind, belopp }) => [kind, Number(belopp)]), [
      ['start_credit', SALDO], ['stake', -INSATS], ['payout', 2 * INSATS], ['refill', PAFYLLNING],
    ]);
    assert.deepEqual(await avrakningar(), [{ round_id: roundId }]);
    assert.equal(server.spelserver.halsa().klar, true);
  });
}
