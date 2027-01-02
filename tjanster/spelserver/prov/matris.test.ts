// Rollen spelserver har precis de rätter som tjänsten använder. Provet spelar en hel hand med en öppen anslutning och bordsbilden
// påslagen, ber att bli glömd hos dealern, hämtar skons bevis som chefen och som bolaget, och minns varje SQL-sats. Sedan tas en rätt i taget bort, och databasen får själv säga om någon sats behövde den.
// Det gamla provet är tools/database-roles.mjs, rad 766. Körs av node prov/databas/kor.ts.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import type { Databaspool, Klient } from '@scout/grund-databas';
import { FUNKTIONER, MATRIS } from '@scout/grund-databas/roller';
import type { Kommandosvar } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { ID } from '@scout/prov-fixtur';
import { type Provperson, provaktor } from '@scout/prov-fixtur/aktor';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import { SPRITES } from './bildhjalp.ts';
import { gaendeKlocka, nyBas, startaSpelserver } from './starta.ts';

/**
 * Rätterna som handen aldrig behöver, med skälet. De är borttagna medan handen spelas, så en trigger som behöver någon av dem
 * fäller provet. De två sista använder ingen kod som spelservern kör: de står här tills rollfilen ändras i en egen ändring.
 */
const UTAN_ANVANDNING: Readonly<Record<string, string>> = {
  'UPDATE play.shoes.closed_at': 'Skrivs när en sko byts, och det sker först efter många händer. Provas i grund/spelbord.',
  'UPDATE play.shoes.proof': 'Skrivs i samma sats som closed_at.',
  'SELECT identity.accounts.locale': 'Bara webbens profil läser språket.',
  'SELECT publish.operator_scenes': 'Bara webben och studion läser vilka scener ett bolag har.',
};
/** Satsen står i triggern wallet_generation, som kör som rollen själv. Den syns därför inte bland tjänstens egna satser. */
const I_EN_TRIGGER = 'UPDATE play.players.wallet_gen';

type Ratt = Readonly<{ namn: string; sats: string }>;
/** En rad per rätt, och per kolumn där rätten är given så. */
function ratterna(): Ratt[] {
  return Object.entries(MATRIS).flatMap(([tabell, roller]) =>
    Object.entries(roller.spelserver ?? {}).flatMap(([ratt, kolumner]) =>
      (Array.isArray(kolumner) ? (kolumner as string[]) : [null]).map((kolumn) => ({
        namn: `${ratt} ${tabell}${kolumn === null ? '' : `.${kolumn}`}`,
        sats: `REVOKE ${ratt}${kolumn === null ? '' : ` (${kolumn})`} ON ${tabell} FROM spelserver`,
      }))));
}

/** Samma pool, som minns varje sats som kan kräva en rätt. */
function minnespool(pool: Databaspool): { pool: Databaspool; satser: Set<string> } {
  const satser = new Set<string>();
  const minns = <T extends Pick<Klient, 'query'>>(mal: T): Klient['query'] => ((sql: string, varden?: readonly unknown[]) => {
    if (/^\s*(?:SELECT|INSERT|UPDATE|DELETE|WITH)\b/i.test(sql)) satser.add(sql);
    return mal.query(sql, varden);
  }) as Klient['query'];
  return {
    satser,
    pool: {
      query: minns(pool),
      async connect() {
        const klient = await pool.connect();
        const status = (klient as { getTransactionStatus?: () => unknown }).getTransactionStatus;
        return { query: minns(klient), release: (kasta) => klient.release(kasta), getTransactionStatus: () => status?.call(klient) } as Klient;
      },
      end: () => pool.end(),
    },
  };
}

/** Satserna som rollen nekas efter ändringen. Inget sparas. EXPLAIN prövar rätterna utan att köra satsen. */
async function nekade(admin: Databaspool, andring: string | null, satser: Iterable<string>): Promise<string[]> {
  const klient = await admin.connect();
  const nej: string[] = [];
  try {
    await klient.query('BEGIN');
    if (andring !== null) await klient.query(andring);
    await klient.query('SET LOCAL ROLE spelserver');
    for (const sats of satser) {
      await klient.query('SAVEPOINT prov');
      try {
        await klient.query(`EXPLAIN (GENERIC_PLAN) ${sats}`);
      } catch (fel) {
        // Alla andra fel är provets: då har satsen inte prövats alls.
        if ((fel as { code?: string }).code !== '42501') throw fel;
        nej.push(sats);
      }
      await klient.query('ROLLBACK TO prov');
    }
    return nej;
  } finally {
    await klient.query('ROLLBACK');
    klient.release();
  }
}

test('varje rätt som rollen spelserver har används av en hel hand, eller står i listan med sitt skäl', { timeout: 240_000 }, async (t) => {
  const bas = await nyBas(t);
  const { pool, satser } = minnespool(bas.som('spelserver'));
  const alla = ratterna();
  const andra = async (namn: string, ratt: 'tar' | 'ger'): Promise<void> => {
    const { sats } = alla.find((en) => en.namn === namn) ?? assert.fail(`${namn} står inte i matrisen`);
    await bas.admin.query(ratt === 'tar' ? sats : sats.replace('REVOKE', 'GRANT').replace(' FROM ', ' TO '));
  };
  for (const namn of Object.keys(UTAN_ANVANDNING)) await andra(namn, 'tar');
  const gang = gaendeKlocka();
  let hopp = 0;
  const nu = (): number => gang.nu() + hopp;
  // Ingen tar emot bilderna på den porten. Det är läsningen av dealern som ska med bland satserna.
  const sprites = { ...SPRITES, adress: 'http://127.0.0.1:9' };
  const server = await startaSpelserver(t, bas, { pool, slump: deterministicRandom('matrisen'), klocka: { nu }, sprites });
  const kakan = async (vem: Provperson): Promise<{ cookie: string }> => ({ cookie: (await provaktor(bas, vem)).huvuden.get('cookie')! });
  const [spelaren, chefen, bolaget] = [await kakan('a1'), await kakan('scout'), await kakan('aAdmin')];
  const bord = ID.bord.oppet;

  const anslutning = server.anslut(bord, spelaren);
  await anslutning.ram(() => true);
  let senast: Bordslage | undefined;
  const kommando = async (op: string, falt: Record<string, unknown> = {}): Promise<Kommandosvar> => {
    const svar = await server.fraga(`/api/shared-room/${bord}/command`, { huvuden: spelaren, kropp: { op, commandId: randomUUID(), ...falt } });
    assert.equal(svar.status, 200, `${op}: ${svar.text}`);
    const kropp = svar.json() as Kommandosvar;
    senast = kropp.snapshot;
    return kropp;
  };
  /** Det nyaste av ramen och svaret: en ram kan komma efter svaret på kommandot som ändrade bordet. */
  const laget = (): Bordslage => {
    const { snapshot } = anslutning.ramar.at(-1) as { snapshot: Bordslage };
    return senast && senast.version > snapshot.version ? senast : snapshot;
  };

  // Handen: insatser som läggs, ändras och tas tillbaka, en hel runda och nästa fönster.
  const { snapshot: { windowId } } = await kommando('join', { memberGen: 0, seats: [3], seatGens: { 3: 0 } });
  await kommando('bet', { windowId, seat: 3, field: 'main', chip: 10_000 });
  await kommando('doubleBets', { windowId });
  await kommando('undo', { windowId });
  await kommando('clear', { windowId });
  await kommando('bet', { windowId, seat: 3, field: 'main', chip: 10_000 });
  const { snapshot: startat } = await kommando('ready', { windowId });
  const { roundId } = startat;
  assert.ok(roundId, 'handen startade inte');
  for (let varv = 0; laget().phase !== 'settled'; varv++) {
    assert.ok(varv < 400, `handen blev aldrig avgjord: ${laget().phase} ${laget().round?.phase}`);
    const { round, turnSeq, me, plan, phase } = laget();
    // Given visas innan någon får svara.
    if (phase === 'round' && plan && nu() < plan.turnAt) hopp += plan.turnAt - nu();
    if (phase === 'round' && round?.phase === 'insurance' && me.insuranceDue) {
      await kommando('insurance', { roundId, phase: 'insurance', take: false });
    } else if (phase === 'round' && round?.phase === 'decisions') {
      await kommando('act', { roundId, turnSeq, box: round.hands[round.active]!.box, handIndex: round.active, action: 'stand' });
    }
    await vanta(25);
  }
  const nasta = (await kommando('next', { roundId })).snapshot.windowId;
  const satsa = { huvuden: spelaren, kropp: { op: 'bet', commandId: randomUUID(), windowId: nasta, seat: 3, field: 'main', chip: 10_000 } };
  await andra(I_EN_TRIGGER, 'tar');
  assert.equal((await server.fraga(`/api/shared-room/${bord}/command`, satsa)).status, 503, 'triggern behövde inte rätten');
  await andra(I_EN_TRIGGER, 'ger');
  assert.equal((await server.fraga(`/api/shared-room/${bord}/command`, satsa)).status, 200);
  // Spelaren sitter kvar, och Sprites svarar inte: raden skrivs, tas och ligger kvar.
  const glomd = await server.fraga(`/api/shared-room/${bord}/command`, { huvuden: spelaren, kropp: { op: 'glom', vad: 'dealern' } });
  assert.deepEqual([glomd.status, glomd.json()], [200, { op: 'glom', utfall: 'tagen' }]);
  await kommando('pause');

  const { rows: [sko] } = await bas.admin.query<{ id: string }>('SELECT id FROM play.shoes WHERE table_id = $1', [bord]);
  const bevis = await server.fraga(`/api/shared-room/${bord}/skobevis?sko=${sko!.id}`, { huvuden: chefen });
  assert.equal(bevis.status, 200, bevis.text);
  // Bara bolagets väg läser medlemskapen.
  const bolagets = await server.fraga(`/api/shared-room/${bord}/bolagsbevis?sko=${sko!.id}`, { huvuden: bolaget });
  assert.deepEqual([bolagets.status, bolagets.text], [200, bevis.text]);
  await server.stang();

  assert.ok(satser.size > 40, `bara ${satser.size} satser sparades`);
  assert.deepEqual(await nekade(bas.admin, null, satser), [], 'metoden nekar något med alla rätter kvar');
  const oanvanda: string[] = [];
  for (const { namn, sats } of alla) if ((await nekade(bas.admin, sats, satser)).length === 0) oanvanda.push(namn);
  assert.deepEqual(oanvanda.sort(), [...Object.keys(UTAN_ANVANDNING), I_EN_TRIGGER].sort());

  // Rollen kör ingen av databasens egna funktioner.
  assert.deepEqual(Object.entries(FUNKTIONER).filter(([, roller]) => (roller as readonly string[]).includes('spelserver')), []);
});
