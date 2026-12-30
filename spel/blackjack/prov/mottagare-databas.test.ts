// Utkorgens mottagare mot databasen: bordets senaste presentation, med två mottagare, en omstart och ett låst bord.
// Mottagaren nås bara genom bordskörningen: ett varv levererar och presentation() läser. Bort i steg 8, med utkorgen.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import type { Databaspool } from '@scout/grund-databas';
import { type Bordskorning, type Korningskod, skapaBordskorning } from '@scout/grund-spelbord';
import type { Utkorgsrad } from '@scout/grund-spelbord/portar';
import { ID } from '@scout/prov-fixtur';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import { reconnectPresentation } from '../kontrakt/ateranslutning.ts';
import type { Presentation } from '../kontrakt/handelser.ts';
import { oversattPresentation, skapaKoordinator } from '../spelbord/index.ts';
import type { Utkorgsinnehall } from '../spelbord/typer.ts';
import { type Bordet, bordMot, SPELARE } from './bordshjalp.ts';
import { type Databasbas, lagret, laggSko, laggUtSpel, riktig, START } from './databashjalp.ts';
import { egenServer } from './klusterhjalp.ts';

const { ett } = SPELARE;
/** Ett bord som ingen spelar vid. Provet skriver raderna till det själv. */
const TYST = ID.bord.bOppet;

/** Vad mottagaren svarade per version: delivered när raden är mottagen, superseded när en nyare redan var det. */
type Kvittens = [ver: number, status: 'delivered' | 'superseded'];
type Mottagaren = {
  korning: Bordskorning;
  larm: { kod: Korningskod; fel: unknown }[];
  las(bordId: string): Promise<Presentation | null>;
  /** Ett varv som levererar just de här raderna, också gamla, och svarar med kvittenserna. Bordets utkorg rörs inte. */
  lagg(rader: readonly Utkorgsrad[]): Promise<Kvittens[]>;
};
let antal = 0;
/** En spelserver till: en egen körning, i en egen pool om ingen anges. Dess klocka går bara när provet säger det. */
async function mottagaren(t: TestContext, bas: Databasbas, val: { nu?: () => number; pool?: Databaspool } = {}): Promise<Mottagaren> {
  const { nu = () => START, pool = bas.som('spelserver') } = val;
  const lager = lagret(bas, { pool });
  const larm: Mottagaren['larm'] = [];
  let valda: { rader: readonly Utkorgsrad[]; kvittenser: Kvittens[] } | null = null;
  const korning = skapaBordskorning(
    {
      pool, klocka: { nu }, slump: deterministicRandom(`mottagaren ${++antal}`), behorig: async () => true, skapaKoordinator,
      oversatt: oversattPresentation, harLyssnare: () => false, vidFel: ({ kod, fel }) => larm.push({ kod, fel }),
    },
    {
      store: {
        ...lager,
        outbox: {
          pending: async () => valda?.rader ?? lager.outbox.pending(),
          // Noll: raden når mottagaren också när en nyare redan är levererad. Annars hade koordinatorn hoppat över den.
          deliveredVer: async (bordId) => (valda ? 0 : lager.outbox.deliveredVer(bordId)),
          ack: async (rad, status) => {
            if (valda) valda.kvittenser.push([rad.ver, status]);
            else await lager.outbox.ack(rad, status);
          },
        },
      },
      setTimer: () => 0, clearTimer: () => {},
    },
  );
  t.after(() => korning.stoppa());
  await korning.starta();
  return {
    korning, larm,
    las: async (bordId) => (await korning.presentation(bordId)) as Presentation | null,
    async lagg(rader) {
      const kvittenser: Kvittens[] = [];
      valda = { rader, kvittenser };
      try {
        await korning.pumpa();
      } finally {
        valda = null;
      }
      return kvittenser;
    },
  };
}

/** Mottagarens rader, med xmin: den byts varje gång en rad skrivs, också med samma innehåll. */
const sparat = async (bas: Databasbas): Promise<unknown[]> =>
  (await bas.admin.query('SELECT xmin::text, * FROM play.presentation_receiver ORDER BY table_id')).rows;
const slag = (rader: readonly Utkorgsrad[]): string[] => rader.map(({ payload }) => (payload as Utkorgsinnehall).presentation.kind);

/** Ett spel där en hand är spelad, 19 mot dealerns 21. Bordets två presentationer ligger i utkorgen. */
async function speladHand(bas: Databasbas): Promise<{ bordId: string; bord: Bordet; rader: [Utkorgsrad, Utkorgsrad] }> {
  const { bordId } = await laggUtSpel(bas);
  const bord = bordMot(lagret(bas), { start: START, bordId });
  await bord.anslut(ett, [3]);
  await bord.satsa(ett, 3, 1000);
  await laggSko(bas, bordId, ['10', '6', '9', '10', '5']);
  await bord.klar(ett);
  await bord.gor(ett, 'stand');
  const rader = await bord.lager.outbox.pending();
  assert.deepEqual(slag(rader), ['plan', 'plan']);
  return { bordId, bord, rader: rader as [Utkorgsrad, Utkorgsrad] };
}

/** En rad som koordinatorn hade kunnat skriva när ett fönster öppnas. */
function fonsterrad(ver: number): Utkorgsrad {
  const windowId = `fonster-${ver}`;
  const payload: Utkorgsinnehall = {
    roundId: null, planId: null, startAt: START + ver, endAt: START + ver, events: [], language: 'sv',
    presentation: {
      contract: 'blackjack-presentation/1', kind: 'window', op: null, action: null, windowId, configVersion: 1, before: null, after: null,
    },
  };
  return { roomId: TYST, auditSeq: ver, talkId: `${windowId}:window`, ver, payload };
}

test('två mottagare på var sin pool levererar bordets utkorg i ordning, och båda läser den sista versionen', async (t) => {
  const bas = await riktig(t);
  const { bordId, bord, rader: [, sista] } = await speladHand(bas);
  const [en, andra] = [await mottagaren(t, bas, { nu: () => bord.tid }), await mottagaren(t, bas, { nu: () => bord.tid })];
  assert.equal(await en.las(bordId), null);

  await Promise.all([en.korning.pumpa(), andra.korning.pumpa()]);
  assert.deepEqual([en.larm, andra.larm], [[], []]);
  assert.deepEqual(await bord.lager.outbox.pending(), []);
  const { rows } = await bas.admin.query('SELECT status FROM play.presentation_outbox WHERE table_id = $1', [bordId]);
  assert.deepEqual(rows, [{ status: 'delivered' }, { status: 'delivered' }]);

  const nu = await andra.las(bordId);
  assert.ok(nu);
  assert.deepEqual(await en.las(bordId), nu);
  assert.deepEqual([nu.roomId, nu.ver, nu.kind], [bordId, sista.ver, 'plan']);
  // Dealerns dolda kort vänds före det som dras sedan. Det brända kortet är skons första.
  const kort = nu.events.flatMap((h) => (h.type === 'deal' || h.type === 'reveal' ? [[h.type, h.shoeDraw]] : []));
  assert.deepEqual(kort, [['reveal', 5], ['deal', 6]]);
});

test('en gammal version skrivs aldrig, samma version skrivs inte om, och samma version med annat innehåll är ett fel', async (t) => {
  const bas = await riktig(t);
  const { bord, rader: [forsta, sista] } = await speladHand(bas);
  const [en, andra] = [await mottagaren(t, bas, { nu: () => bord.tid }), await mottagaren(t, bas, { nu: () => bord.tid })];
  await en.korning.pumpa();
  const fore = await sparat(bas);
  assert.equal(fore.length, 1);

  assert.deepEqual(await andra.lagg([forsta]), [[forsta.ver, 'superseded']]);
  assert.deepEqual(await en.lagg([sista]), [[sista.ver, 'delivered']]);
  assert.deepEqual(await sparat(bas), fore);

  const payload = sista.payload as Utkorgsinnehall;
  assert.deepEqual(await en.lagg([{ ...sista, payload: { ...payload, startAt: payload.startAt + 1 } }]), []);
  assert.deepEqual(en.larm.map(({ kod }) => kod), ['shared_table_outbox_failed']);
  assert.match(String(en.larm[0]?.fel), /presentation_version_conflict/);
  assert.deepEqual(await sparat(bas), fore);
  assert.deepEqual(andra.larm, []);
});

test('24 leveranser samtidigt och i oordning slutar på den högsta versionen', async (t) => {
  const bas = await riktig(t);
  const pooler = [bas.som('spelserver'), bas.som('spelserver')];
  const rader = Array.from({ length: 24 }, (_, i) => fonsterrad(((i * 7) % 24) + 1));
  assert.equal(new Set(rader.map(({ ver }) => ver)).size, 24);
  const alla = await Promise.all(rader.map((_, i) => mottagaren(t, bas, { pool: pooler[i % 2] })));

  const kvittenser = await Promise.all(rader.map((rad, i) => alla[i]!.lagg([rad])));
  assert.deepEqual(alla.flatMap(({ larm }) => larm), []);
  assert.deepEqual(kvittenser.map((svar) => svar.map(([ver]) => ver)), rader.map(({ ver }) => [ver]), 'varje rad fick ett svar');
  assert.deepEqual(kvittenser.flat().find(([ver]) => ver === 24), [24, 'delivered']);
  const [en, andra] = alla as [Mottagaren, Mottagaren];
  const nu = await en.las(TYST);
  assert.deepEqual([nu?.ver, nu?.windowId], [24, 'fonster-24']);
  assert.deepEqual(await andra.las(TYST), nu);

  const gamla = rader.filter(({ ver }) => ver < 24);
  assert.deepEqual(await andra.lagg(gamla), gamla.map(({ ver }) => [ver, 'superseded']));
  assert.deepEqual(await en.las(TYST), nu);
});

test('mottagaren står kvar efter en omstart av databasen, och nästa fönster går igenom', async (t) => {
  const bas = await egenServer(t);
  const { bordId, bord, rader: [forsta, sista] } = await speladHand(bas);
  const [en, andra] = [await mottagaren(t, bas, { nu: () => bord.tid }), await mottagaren(t, bas, { nu: () => bord.tid })];
  await en.korning.pumpa();
  const [fore, visad] = [await sparat(bas), await en.las(bordId)];
  assert.equal(visad?.ver, sista.ver);

  await bas.startaOm();
  assert.deepEqual(await andra.las(bordId), visad);
  assert.deepEqual(await en.lagg([forsta]), [[forsta.ver, 'superseded']]);
  assert.deepEqual(await andra.lagg([sista]), [[sista.ver, 'delivered']]);
  assert.deepEqual(await sparat(bas), fore);

  // Rundan avräknas och nästa fönster öppnas, men raderna är inte levererade än.
  bord.tidigast((await bord.lage()).plan?.endAt);
  await bord.tomKlockan();
  await bord.nasta(ett);
  const nya = await bord.lager.outbox.pending();
  assert.deepEqual(slag(nya), ['collect', 'window']);
  assert.ok(nya.every(({ ver }) => ver > sista.ver));
  // Den som ansluter nu får läget, och den gamla presentationen visas aldrig ovanpå det nya fönstret.
  assert.deepEqual(reconnectPresentation(await bord.lage(), await en.las(bordId)), { apply: false, reason: 'stale_presentation' });

  await andra.korning.pumpa();
  assert.deepEqual([en.larm, andra.larm, await bord.lager.outbox.pending()], [[], [], []]);
  const fonstret = await en.las(bordId);
  assert.deepEqual([fonstret?.kind, fonstret?.ver, fonstret?.events], ['window', nya.at(-1)?.ver, [{ type: 'idle' }]]);
  assert.deepEqual(reconnectPresentation(await bord.lage(), fonstret), { apply: true, presentation: fonstret });
});

test('en läsning och en leverans som väntar på ett lås avbryts av databasens gräns, och går att göra igen', async (t) => {
  const bas = await riktig(t);
  const en = await mottagaren(t, bas);
  assert.deepEqual(await en.lagg([fonsterrad(1)]), [[1, 'delivered']]);
  const forsta = await en.las(TYST);

  const vakt = await bas.admin.connect();
  try {
    await vakt.query('BEGIN');
    await vakt.query('LOCK TABLE play.presentation_receiver IN ACCESS EXCLUSIVE MODE');
    // En spelserver till går att starta under tiden: den prövar schemat och inte mottagarens rader.
    const andra = await mottagaren(t, bas);
    // Fem sekunder, som är transaktionens egen gräns för ett lås.
    const [last, levererad] = await Promise.all([assert.rejects(andra.las(TYST), { code: '55P03' }), en.lagg([fonsterrad(2)])]);
    assert.deepEqual([last, levererad], [undefined, []]);
  } finally {
    await vakt.query('ROLLBACK');
    vakt.release();
  }
  // Trängsel: raden ligger kvar, och bordet vilar inte.
  assert.deepEqual(en.larm.map(({ kod, fel }) => [kod, (fel as { code?: string }).code]), [['shared_table_room_contention', '55P03']]);
  const { failed, utkorg, trangsel } = en.korning.halsa();
  assert.deepEqual([failed, utkorg, trangsel], [false, [], 1]);

  assert.deepEqual(await en.las(TYST), forsta);
  assert.deepEqual(await en.lagg([fonsterrad(2)]), [[2, 'delivered']]);
  assert.equal((await en.las(TYST))?.ver, 2);
});
