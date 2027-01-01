// Låsen med två anslutningar i en riktig PostgreSQL. Att någon väntar syns på att en kort tidsgräns för låset går ut.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Databaspool, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { lasFilerForPekare } from '@scout/grund-filer/pekare';
import { nyProvdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { taDealerlas, taFillas, taPersonlas } from '../lagring.ts';
import { iKo, nyFil } from './hjalp.ts';

type Arbete = (tx: Tx) => Promise<unknown>;

const [ETT, ANNAT] = ['00000000-0000-4000-8000-00000000a201', '00000000-0000-4000-8000-00000000a202'] as const;
const LASEN = [['person', taPersonlas], ['dealer', taDealerlas]] as const;
/** Filens lås finns bara ensamt. */
const ALLA = [...LASEN, ['fil', (tx: Tx, id: string, _lage: 'ensamt' | 'delat') => taFillas(tx, id)]] as const;

/** Håller det som `tar` tog medan `gor` körs. Med `fall` rullas transaktionen tillbaka i stället för att sparas. */
async function medan(pool: Databaspool, tar: Arbete, gor: () => Promise<void>, fall = false): Promise<void> {
  const [taget, slut] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const haller = transaktion(pool, async (tx) => {
    await tar(tx);
    taget.resolve();
    await slut.promise;
    if (fall) throw new Error('med flit');
  });
  try {
    await Promise.race([taget.promise, haller]);
    await gor();
  } finally {
    slut.resolve();
    await (fall ? assert.rejects(haller, /med flit/) : haller);
  }
}
/** Har gott om tid, så att en lastad dator inte ger ett falskt fel. */
const gar = (pool: Databaspool, tar: Arbete): Promise<unknown> => transaktion(pool, tar, { granser: { satsMs: 60_000, lasMs: 60_000 } });
const vantar = (pool: Databaspool, tar: Arbete, vad: string): Promise<void> =>
  assert.rejects(transaktion(pool, tar, { granser: { satsMs: 60_000, lasMs: 200 } }), { code: '55P03' }, vad);

test('delat går ihop med delat, ensamt väntar på alla, och ett annat id är ett annat lås', async (t) => {
  const pool = (await nyProvdatabas(t)).som('studio');
  for (const [namn, ta] of LASEN) {
    await medan(pool, (tx) => ta(tx, ETT, 'delat'), async () => {
      await gar(pool, (tx) => ta(tx, ETT, 'delat'));
      await vantar(pool, (tx) => ta(tx, ETT, 'ensamt'), `${namn}: ensamt efter delat`);
    });
    await medan(pool, (tx) => ta(tx, ETT, 'ensamt'), async () => {
      await vantar(pool, (tx) => ta(tx, ETT, 'delat'), `${namn}: delat efter ensamt`);
      await vantar(pool, (tx) => ta(tx, ETT.toUpperCase(), 'ensamt'), `${namn}: samma id i versaler`);
      await gar(pool, (tx) => ta(tx, ANNAT, 'ensamt'));
    });
  }
  await medan(pool, (tx) => taPersonlas(tx, ETT, 'ensamt'), async () => {
    await gar(pool, (tx) => taDealerlas(tx, ETT, 'ensamt'));
  });
  await medan(pool, (tx) => taFillas(tx, ETT), async () => {
    for (const id of [ETT, ETT.toUpperCase()]) await vantar(pool, (tx) => taFillas(tx, id), 'samma fil');
    await gar(pool, (tx) => taFillas(tx, ANNAT));
    for (const [, ta] of LASEN) await gar(pool, (tx) => ta(tx, ETT, 'ensamt'));
  });
});

test('låset släpps när transaktionen sparas och när den rullas tillbaka', async (t) => {
  const { som } = await nyProvdatabas(t);
  // Två pooler, så att den som prövar aldrig får anslutningen som höll låset.
  const [haller, annan] = [som('studio'), som('studio')];
  for (const [namn, ta] of ALLA) {
    for (const fall of [false, true]) {
      const ensamt: Arbete = (tx) => ta(tx, ETT, 'ensamt');
      await medan(haller, ensamt, () => vantar(annan, ensamt, namn), fall);
      await gar(annan, ensamt);
    }
  }
});

test('det är samma lås som spärrarna i 062 tar, åt båda hållen', async (t) => {
  const { admin, som } = await nyProvdatabas(t);
  const pool = som('studio');
  await laggInFixtur(admin);
  await admin.query("INSERT INTO studio.persons (id, slug, label, created_by) VALUES ($1, 'person-a201', 'Person', $2)", [ETT, ID.konton.scout]);
  await admin.query("INSERT INTO studio.dealers (id, slug, label) VALUES ($1, 'dealer-a201', 'Dealer')", [ETT]);
  // En rörelse hos dealern tar dealerns lås delat, och en dealer med personen tar personens. Ingen av raderna sparas.
  const rorelse: Arbete = (tx) =>
    tx.query("INSERT INTO studio.motions (slug, label, action, dealer_id) VALUES ('egen-a201', 'Egen', 'ge-kort', $1)", [ETT]);
  const dealer: Arbete = (tx) => tx.query("INSERT INTO studio.dealers (slug, label, person_id) VALUES ('dealer-a203', 'Dealer', $1)", [ETT]);
  for (const [namn, ta, sparr] of [['dealer', taDealerlas, rorelse], ['person', taPersonlas, dealer]] as const) {
    await medan(admin, sparr, async () => {
      await vantar(pool, (tx) => ta(tx, ETT, 'ensamt'), `${namn}: ensamt väntar på spärren`);
      await gar(pool, (tx) => ta(tx, ETT, 'delat'));
    }, true);
    await medan(pool, (tx) => ta(tx, ETT, 'ensamt'), () => vantar(admin, sparr, `${namn}: spärren väntar på ensamt`));
  }
  // En fil som läggs i någons underlag tar filens lås, alltid ensamt.
  await nyFil(admin, ANNAT, 'dockor', null);
  const underlag: Arbete = (tx) => tx.query("INSERT INTO studio.person_inputs (person_id, kind, asset_id) VALUES ($1, 'scan', $2)", [ETT, ANNAT]);
  await medan(admin, underlag, () => vantar(pool, (tx) => taFillas(tx, ANNAT), 'fil: låset väntar på spärren'), true);
  await medan(pool, (tx) => taFillas(tx, ANNAT), () => vantar(admin, underlag, 'fil: spärren väntar på låset'));
});

test('den som har filens lås läser raden fast någon annan håller den delat och väntar på låset, och en tredje vill ha den ensamt', async (t) => {
  const { admin, som } = await nyProvdatabas(t);
  const pool = som('studio');
  await nyFil(admin, ETT, 'dockor', null);
  const raden: Arbete = (tx) => lasFilerForPekare(tx, [{ id: ETT, slag: 'dockor' }]);
  const [taget, nu] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const forst = gar(pool, async (tx) => {
    await taFillas(tx, ETT);
    taget.resolve();
    await nu.promise;
    await raden(tx);
  });
  await Promise.race([taget.promise, forst]);
  // Som en ny version av en docka: raden först, och sedan spärrens lås.
  const version = gar(pool, async (tx) => {
    await raden(tx);
    await taFillas(tx, ETT);
  });
  await iKo(admin);
  const bort = gar(pool, (tx) => tx.query('SELECT FROM studio.assets WHERE id = $1 FOR UPDATE', [ETT]));
  await iKo(admin, 2);
  nu.resolve();
  await Promise.all([forst, version, bort]);
});

test('webben, studion och dealerworkern får ta alla tre låsen', async (t) => {
  const { som } = await nyProvdatabas(t);
  for (const roll of ['webb', 'studio', 'dealerworker'] as const) {
    const pool = som(roll);
    for (const [, ta] of ALLA) for (const lage of ['delat', 'ensamt'] as const) await gar(pool, (tx) => ta(tx, ETT, lage));
  }
});

test('fel id och en läsande transaktion nekas före frågan, så transaktionen går att använda efteråt', async (t) => {
  const pool = (await nyProvdatabas(t)).som('studio');
  const fel = (kod: string, status: number) => (det: unknown): boolean => det instanceof SakertFel && det.kod === kod && det.status === status;
  for (const [, ta] of ALLA) {
    await transaktion(pool, async (tx) => {
      for (const id of ['', 'dealer-1', `${ETT} `, ETT.replaceAll('-', '')]) await assert.rejects(ta(tx, id, 'delat'), fel('ogiltigt', 422), id);
      await ta(tx, ETT, 'delat');
    });
    await transaktion(pool, async (tx) => {
      for (const lage of ['delat', 'ensamt'] as const) await assert.rejects(ta(tx, ETT, lage), fel('ogiltig_transaktion', 503), lage);
      assert.equal((await tx.query('SELECT 1 AS ett')).rows.length, 1);
    }, { lage: 'las' });
  }
});
