// Raderna över arbetarnas mappar, som rollen dealerworker. Sist står provet med två anslutningar, i riktig PostgreSQL.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { NU } from '@scout/prov-fixtur';
import { hamta, klart, vanta } from '../ko.ts';
import { lasOppnaMappar, oppnaMapp, svaraTom } from '../mappar.ts';
import type { Hamtat } from '../typer.ts';
import { ARBETARE, efter, laggInJobb, laggInUnderlag, medHallen, medKod, nyttId, vantarPaRad } from './hjalp.ts';

const ANNAN = 'arbetare-2';

type Varld = { admin: Databaspool; worker: Databaspool };
async function varld(t: TestContext): Promise<Varld> {
  const { pool, som } = await nyPglite(t);
  await laggInUnderlag(pool);
  return { admin: pool, worker: som('dealerworker') };
}
async function ta({ worker }: Varld, nu: Date = NU, arbetare = ARBETARE): Promise<Hamtat> {
  const hamtat = await hamta(worker, { typer: ['baka-rorelser'], arbetare, nu });
  assert.ok(hamtat, 'inget jobb gick att hämta');
  return hamtat;
}
/** Raderna: jobb, arbetare, och sekunderna från NU till öppnad och tömd. */
async function raderna({ admin }: Varld): Promise<unknown[][]> {
  const { rows } = await admin.query<{ job_id: string; worker_id: string; opened_at: Date; cleared_at: Date | null }>(
    'SELECT * FROM studio.job_workdirs ORDER BY job_id, worker_id');
  const fran = (tid: Date | null): number | null => tid && (tid.getTime() - NU.getTime()) / 1000;
  return rows.map((rad) => [rad.job_id, rad.worker_id, fran(rad.opened_at), fran(rad.cleared_at)]);
}

test('raden öppnas, svaras och öppnas igen när samma arbetare tar om jobbet', async (t) => {
  const v = await varld(t);
  const id = await laggInJobb(v.admin, 831);
  const forsta = await ta(v);
  await oppnaMapp(v.worker, forsta, NU);
  assert.deepEqual(await raderna(v), [[id, ARBETARE, 0, null]]);
  assert.deepEqual(await lasOppnaMappar(v.worker, ARBETARE), [id]);

  await vanta(v.worker, forsta, efter(NU, 5));
  await svaraTom(v.worker, { jobbId: id, arbetare: ARBETARE, nu: efter(NU, 5) });
  assert.deepEqual(await raderna(v), [[id, ARBETARE, 0, 5]]);
  assert.deepEqual(await lasOppnaMappar(v.worker, ARBETARE), []);
  // Ett svar till flyttar inte tiden.
  await svaraTom(v.worker, { jobbId: id, arbetare: ARBETARE, nu: efter(NU, 9) });
  assert.deepEqual(await raderna(v), [[id, ARBETARE, 0, 5]]);

  await oppnaMapp(v.worker, await ta(v, efter(NU, 10)), efter(NU, 10));
  assert.deepEqual(await raderna(v), [[id, ARBETARE, 0, null]], 'opened_at är första gången');
  assert.deepEqual(await lasOppnaMappar(v.worker, ARBETARE), [id]);
});

test('ett jobb som inte är arbetarens ger forlorat och ingen rad', async (t) => {
  const v = await varld(t);
  await laggInJobb(v.admin, 831);
  const hamtat = await ta(v);
  const fel: readonly Partial<Hamtat>[] = [
    { arbetare: ANNAN }, { forsok: 2 }, { startad: efter(NU, 1) }, { id: nyttId(899) },
  ];
  for (const andrat of fel) {
    await assert.rejects(oppnaMapp(v.worker, { ...hamtat, ...andrat }, NU), medKod('forlorat'), Object.keys(andrat).join());
  }
  await transaktion(v.worker, (tx) => klart(tx, hamtat, { lage: 'klart' }, NU));
  await assert.rejects(oppnaMapp(v.worker, hamtat, NU), medKod('forlorat'), 'ett jobb som är klart');
  assert.deepEqual(await raderna(v), []);
});

test('ett förlorat jobb öppnar inte en rad som redan är svarad, men en öppen går att svara för', async (t) => {
  const v = await varld(t);
  const id = await laggInJobb(v.admin, 831);
  const forlorat = await ta(v);
  await oppnaMapp(v.worker, forlorat, NU);
  // Leasen går ut och en annan arbetare tar jobbet.
  const sent = efter(NU, 3600);
  await hamta(v.worker, { typer: ['baka-rorelser'], arbetare: ANNAN, nu: sent });
  await oppnaMapp(v.worker, await ta(v, efter(sent, 3600), ANNAN), efter(sent, 3600));
  assert.deepEqual(await lasOppnaMappar(v.worker, ARBETARE), [id]);

  await svaraTom(v.worker, { jobbId: id, arbetare: ARBETARE, nu: efter(sent, 1) });
  await assert.rejects(oppnaMapp(v.worker, forlorat, efter(sent, 2)), medKod('forlorat'));
  assert.deepEqual(await raderna(v), [[id, ARBETARE, 0, 3601], [id, ANNAN, 7200, null]], 'den andres rad är orörd');
});

test('en klocka som går efter ger tiden då raden öppnades, aldrig en tidigare', async (t) => {
  const v = await varld(t);
  const id = await laggInJobb(v.admin, 831);
  await oppnaMapp(v.worker, await ta(v), efter(NU, 30));
  await svaraTom(v.worker, { jobbId: id, arbetare: ARBETARE, nu: NU });
  assert.deepEqual(await raderna(v), [[id, ARBETARE, 30, 30]]);
});

test('två jobb ger två rader, och ett svar gäller bara sitt jobb', async (t) => {
  const v = await varld(t);
  const [a, b] = [await laggInJobb(v.admin, 831), await laggInJobb(v.admin, 832)];
  await oppnaMapp(v.worker, await ta(v), efter(NU, 2));
  await oppnaMapp(v.worker, await ta(v), efter(NU, 1));
  assert.deepEqual(await lasOppnaMappar(v.worker, ARBETARE), [b, a], 'den äldsta först');
  assert.deepEqual(await lasOppnaMappar(v.worker, ANNAN), []);
  await svaraTom(v.worker, { jobbId: a, arbetare: ARBETARE, nu: efter(NU, 3) });
  assert.deepEqual(await raderna(v), [[a, ARBETARE, 2, 3], [b, ARBETARE, 1, null]]);
});

test('ett svar för något som aldrig har öppnats gör ingen rad, och ett id med fel form nekas', async (t) => {
  const v = await varld(t);
  const id = await laggInJobb(v.admin, 831);
  await svaraTom(v.worker, { jobbId: id, arbetare: ARBETARE, nu: NU });
  assert.deepEqual(await raderna(v), []);
  await assert.rejects(svaraTom(v.worker, { jobbId: '../annat', arbetare: ARBETARE, nu: NU }), medKod('felformad'));
});

test('tas jobbet ifrån arbetaren samtidigt väntar öppningen och ger forlorat', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInUnderlag(db.admin);
  const id = await laggInJobb(db.admin, 831);
  const v: Varld = { admin: db.admin, worker: db.som('dealerworker') };
  const hamtat = await ta(v);
  // vanta tar poolen och går in i transaktionen som redan är öppen på den.
  const andra = db.som('dealerworker');
  await medHallen(
    andra,
    () => vanta(andra, hamtat, NU),
    async (_, slut) => {
      const oppning = assert.rejects(oppnaMapp(v.worker, hamtat, NU), medKod('forlorat'));
      await vantarPaRad(v.admin);
      await slut('spara');
      await oppning;
    },
  );
  assert.deepEqual(await raderna(v), []);
  assert.equal((await ta(v)).id, id, 'jobbet står i kön');
});
