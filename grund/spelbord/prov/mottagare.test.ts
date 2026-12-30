// Utkorgens mottagare mot databasen, som spelserver och med en påhittad översättare. Bort i steg 8.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import type { Databaspool, Rad } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import { type Mottagare, skapaMottagare } from '../mottagare.ts';
import type { Utkorgsrad } from '../typer.ts';
import { rigga, riggaRiktig } from './hjalp.ts';

const BORD = ID.bord.oppet;
const rad = (ver: number, val: Partial<Utkorgsrad> = {}): Utkorgsrad => ({
  roomId: BORD, auditSeq: ver, talkId: `tal-${ver}`, ver, payload: { startAt: ver * 10 }, ...val,
});
const oversatt = ({ ver, payload }: Utkorgsrad): unknown => ({ ver, start: (payload as { startAt: number }).startAt });
const sparat = async (admin: Databaspool): Promise<Rad[]> =>
  (await admin.query('SELECT xmin::text, * FROM play.presentation_receiver ORDER BY table_id')).rows;

async function stall(t: TestContext): Promise<{ admin: Databaspool; mottagare: Mottagare }> {
  const { admin, som } = await rigga(t);
  return { admin, mottagare: skapaMottagare({ pool: som('spelserver'), oversatt }) };
}

test('en högre version skrivs, och bordet svarar med den senaste översättningen', async (t) => {
  const { admin, mottagare } = await stall(t);
  assert.equal(await mottagare.senaste(BORD), 0);
  assert.equal(await mottagare.aktuell(BORD), null);
  assert.equal(await mottagare.mottag(rad(1)), 'applied');
  assert.deepEqual(await mottagare.aktuell(BORD), { ver: 1, start: 10 });
  // En lucka är ofarlig: raderna däremellan är bara äldre.
  assert.equal(await mottagare.mottag(rad(4)), 'applied');
  assert.equal(await mottagare.senaste(BORD), 4);
  assert.deepEqual(await mottagare.aktuell(BORD), { ver: 4, start: 40 });
  // Ett annat bord har sin egen räkning.
  assert.equal(await mottagare.mottag(rad(1, { roomId: ID.bord.bOppet })), 'applied');
  assert.equal(await mottagare.senaste(BORD), 4);
  assert.equal((await sparat(admin)).length, 2);
});

test('samma version med samma innehåll är mottagen och skrivs inte igen', async (t) => {
  const { admin, mottagare } = await stall(t);
  await mottagare.mottag(rad(2));
  const fore = await sparat(admin);
  assert.equal(await mottagare.mottag(structuredClone(rad(2))), 'applied');
  assert.deepEqual(await sparat(admin), fore);
});

test('samma version med annat innehåll är ett fel, och det första innehållet står kvar', async (t) => {
  const { admin, mottagare } = await stall(t);
  await mottagare.mottag(rad(2));
  const fore = await sparat(admin);
  await assert.rejects(mottagare.mottag(rad(2, { payload: { startAt: 21 } })), /presentation_version_conflict/);
  assert.deepEqual(await sparat(admin), fore);
});

test('en lägre version är gammal och ändrar inget', async (t) => {
  const { admin, mottagare } = await stall(t);
  await mottagare.mottag(rad(3));
  const fore = await sparat(admin);
  assert.equal(await mottagare.mottag(rad(2)), 'stale');
  assert.deepEqual(await sparat(admin), fore);
});

test('två samtidiga mottagare: en vinner, och en äldre version skriver aldrig över en nyare', async (t) => {
  const { admin, som } = await riggaRiktig(t);
  const ett = skapaMottagare({ pool: som('spelserver'), oversatt });
  const tva = skapaMottagare({ pool: som('spelserver'), oversatt });

  // Tabellens lås släpper igenom läsningar men ingen skrivning. Utan låset per bord hade båda läst "ingen rad" och skrivit.
  const vakt = await admin.connect();
  let svar: PromiseSettledResult<string>[];
  try {
    await vakt.query('BEGIN');
    await vakt.query('LOCK TABLE play.presentation_receiver IN EXCLUSIVE MODE');
    const bada = Promise.allSettled([ett.mottag(rad(1)), tva.mottag(rad(1, { payload: { startAt: 11 } }))]);
    for (let varv = 0; ; varv++) {
      const { rows } = await admin.query<{ antal: number }>(
        `SELECT count(*)::int AS antal FROM pg_stat_activity
         WHERE datname = current_database() AND usename = 'spelserver' AND wait_event_type = 'Lock'`,
      );
      if (rows[0]?.antal === 2) break;
      assert.ok(varv < 400, 'båda mottagarna skulle vänta på ett lås');
      await vanta(10);
    }
    await vakt.query('COMMIT');
    svar = await bada;
  } finally {
    vakt.release();
  }
  assert.deepEqual(svar.map(({ status }) => status).sort(), ['fulfilled', 'rejected']);
  const nej = svar.find((ett) => ett.status === 'rejected');
  assert.match(String(nej?.reason), /presentation_version_conflict/);

  const rader = Array.from({ length: 24 }, (_, nr) => rad(((nr * 7) % 24) + 2));
  const utfall = await Promise.all(rader.map((en, nr) => (nr % 2 ? ett : tva).mottag(en)));
  assert.equal(utfall[rader.findIndex(({ ver }) => ver === 25)], 'applied');
  assert.equal(await ett.senaste(BORD), 25);
  assert.deepEqual(await tva.aktuell(BORD), { ver: 25, start: 250 });
});

test('faller översättaren sparas inget, och en rad utan bord eller version når aldrig databasen', async (t) => {
  const { admin, som } = await rigga(t);
  const pool = som('spelserver');
  const trasig = skapaMottagare({
    pool,
    oversatt: () => {
      throw new Error('översättaren föll');
    },
  });
  await assert.rejects(trasig.mottag(rad(1)), /översättaren föll/);
  for (const fel of [rad(0), rad(1.5), rad(1, { roomId: '' })]) await assert.rejects(trasig.mottag(fel), TypeError);
  assert.deepEqual(await sparat(admin), []);
  // En rad som inte ger någon presentation är mottagen ändå.
  const tom = skapaMottagare({ pool, oversatt: () => null });
  assert.equal(await tom.mottag(rad(1)), 'applied');
  assert.equal(await tom.aktuell(BORD), null);
});
