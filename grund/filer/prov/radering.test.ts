// Raderingen i registret. Varje väg som tar bort något prövas mot det som ska ligga kvar.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { type Databaspool, type Roll, transaktion } from '@scout/grund-databas';
import { nyPglite, nyProvdatabas } from '@scout/prov-databas';
import { ID, NU } from '@scout/prov-fixtur';
import { lasFilerForPekare, lasScenensFiler } from '../pekare.ts';
import { begarRadering, foraldralosa, kvarAttRadera, markeraRaderad, sistaTillstandForPerson, skrivGravsten } from '../radering.ts';
import { lasFil } from '../register.ts';
import type { Tillstandsrad } from '../typer.ts';
import { avtryck, bestall, efter, laggInUnderlag, medKod, MINUT, nyttId, pahittatLager, PERSON, SKAPARE, slutanrop } from './hjalp-register.ts';
import { andrade, lagen, laggInFil, lasScen, nyBakgrund } from './hjalp-radering.ts';

const NEKAD = { code: '42501' };
const ANNAN_PERSON = nyttId(942);
const KVART = 15 * MINUT;

const begar = (pool: Databaspool, ...ids: string[]): Promise<void> => transaktion(pool, (tx) => begarRadering(tx, { ids }));
const markera = (pool: Databaspool, id: string, nu: Date): Promise<boolean> => transaktion(pool, (tx) => markeraRaderad(tx, id, nu));
const gravsten = (pool: Databaspool, tillstandId: string, nu: Date): Promise<boolean> =>
  transaktion(pool, (tx) => skrivGravsten(tx, { tillstandId, nu }));

async function medUnderlag(t: TestContext): Promise<{ pool: Databaspool; studio: Databaspool }> {
  const { pool, som } = await nyPglite(t);
  await laggInUnderlag(pool);
  await pool.query("INSERT INTO studio.persons (id, slug, label, created_by) VALUES ($1, 'person-942', 'Person 942', $2)", [ANNAN_PERSON, SKAPARE]);
  return { pool, studio: som('studio') };
}

/** Begäran nekas, och ingen fil i registret får en tid. */
async function nekas(pool: Databaspool, studio: Databaspool, ids: string[], kod: Parameters<typeof medKod>[0], vad: string): Promise<void> {
  const fore = await lagen(pool);
  await assert.rejects(begar(studio, ...ids), medKod(kod), vad);
  assert.deepEqual(andrade(fore, await lagen(pool)), [], vad);
}

test('en fri fil begärs bort, och bara den: grannen och resten av registret är orörda', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const [fri, granne] = [await laggInFil(studio, 911), await laggInFil(studio, 912)];
  const fore = await lagen(pool);
  await begar(studio);
  assert.deepEqual(andrade(fore, await lagen(pool)), [], 'ett tomt anrop gör ingenting');

  await begar(studio, fri.id, fri.id);
  const sedan = await lagen(pool);
  assert.deepEqual(andrade(fore, sedan), [fri.id]);
  assert.equal(sedan.get(fri.id)?.borta, null, 'filen är begärd, inte borta');
  await assert.rejects(lasFil(studio, fri.id), medKod('saknas'));
  assert.deepEqual(await lasFil(studio, granne.id), granne);

  // En gång till, tillsammans med grannen: den första tiden står kvar.
  await pool.query("UPDATE studio.assets SET delete_requested_at = '2026-01-02' WHERE id = $1", [granne.id]);
  const tidigare = await lagen(pool);
  await begar(studio, fri.id, granne.id);
  assert.deepEqual(andrade(tidigare, await lagen(pool)), []);
});

test('ingen fil som en låst scen visar går att begära bort, vilken del den än är', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const { rows } = await pool.query<{ asset_id: string; delar: string[] }>(
    'SELECT asset_id, array_agg(DISTINCT part) AS delar FROM studio.scene_files GROUP BY asset_id ORDER BY asset_id',
  );
  const delar = new Set(rows.flatMap((rad) => rad.delar));
  assert.deepEqual([...delar].sort(), ['background', 'chair', 'dealer_desktop', 'dealer_mobile', 'motion', 'still']);
  for (const { asset_id, delar: [del] } of rows) await nekas(pool, studio, [asset_id], 'anvands', String(del));
});

test('en fil i ett annat bolags scen ligger kvar, också när scenen är återkallad och pensionerad', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const fil = await laggInFil(studio, 911);
  // Scen 2 är bara tilldelad bolag B.
  const { rows } = await pool.query('SELECT operator_id FROM publish.operator_scenes WHERE scene_id = $1', [ID.scener.scen2]);
  assert.deepEqual(rows, [{ operator_id: ID.bolag.b }]);
  await lasScen(studio, { sceneId: ID.scener.scen2, version: 3, bakgrund: await nyBakgrund(studio, fil.id) });
  await nekas(pool, studio, [fil.id], 'anvands', 'tilldelad');

  await pool.query('UPDATE publish.operator_scenes SET revoked_at = now() WHERE scene_id = $1', [ID.scener.scen2]);
  await pool.query("UPDATE studio.scenes SET status = 'retired' WHERE id = $1", [ID.scener.scen2]);
  await nekas(pool, studio, [fil.id], 'anvands', 'återkallad och pensionerad');
});

test('en fil som bara en gammal scenversion visar ligger kvar', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const [gammal, ny] = [await laggInFil(studio, 911), await laggInFil(studio, 912)];
  await lasScen(studio, { version: 3, bakgrund: await nyBakgrund(studio, gammal.id) });
  await lasScen(studio, { version: 4, bakgrund: await nyBakgrund(studio, ny.id) });
  await nekas(pool, studio, [gammal.id], 'anvands', 'gammal version');
});

test('är en fil i anropet använd, okänd eller i repot får ingen av dem en tid', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const [forst, anvand, sist] = [await laggInFil(studio, 911), await laggInFil(studio, 912), await laggInFil(studio, 913)];
  await lasScen(studio, { version: 3, bakgrund: await nyBakgrund(studio, anvand.id) });
  const { rows: [repo] } = await pool.query<{ id: string }>("SELECT id FROM studio.assets WHERE store = 'repo'");
  assert.ok(repo);

  await nekas(pool, studio, [forst.id, anvand.id, sist.id], 'anvands', 'använd');
  await nekas(pool, studio, [forst.id, nyttId(999), sist.id], 'saknas', 'okänd');
  await nekas(pool, studio, [forst.id, repo.id, sist.id], 'ogiltigt', 'i repot');
  await nekas(pool, studio, [repo.id], 'ogiltigt', 'bara repot');
  await nekas(pool, studio, [forst.id, 'fil-1'], 'felformad', 'fel form');
  // De fria går var för sig, så det var den använda som hindrade dem.
  await begar(studio, forst.id, sist.id);
});

test('en fil som ingen låst scen visar är fri: en bakgrund utan scen och dockans underlag', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const fil = await laggInFil(studio, 911);
  await nyBakgrund(studio, fil.id);
  const { rows: [underlag] } = await pool.query<{ id: string }>('SELECT source_asset_id AS id FROM studio.dealer_versions ORDER BY 1 LIMIT 1');
  assert.ok(underlag);
  const fore = await lagen(pool);
  await begar(studio, fil.id, underlag.id);
  assert.deepEqual(andrade(fore, await lagen(pool)).sort(), [fil.id, underlag.id].sort());
});

test('en fil som en låst scen pekar på ligger kvar när den också blir underlag: dockans fil och en bakad rörelse', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const scen = { sceneId: ID.scener.scen1, version: 1 };
  for (const [del, tabell, falt] of [
    ['dealer_desktop', 'dealer_versions', 'source_asset_id'],
    ['motion', 'motion_versions', 'asset_id'],
  ] as const) {
    const visas = async (): Promise<string[]> =>
      (await studio.query<{ id: string }>(
        'SELECT asset_id AS id FROM studio.scene_files WHERE scene_id = $1 AND scene_version = $2 AND part = $3 ORDER BY 1', [scen.sceneId, scen.version, del],
      )).rows.map(({ id }) => id);
    const [fil] = await visas();
    assert.ok(fil);
    await nekas(pool, studio, [fil], 'anvands', `${del}, bara i scenen`);

    // Samma fil blir underlag till en ny version. Då döljer scenernas vy den, fast den låsta scenen pekar på den som förut.
    await studio.query(
      `INSERT INTO studio.${tabell} SELECT (jsonb_populate_record(r, $1::jsonb)).* FROM studio.${tabell} r WHERE r.version = 1 LIMIT 1`,
      [JSON.stringify({ version: 2, [falt]: fil })],
    );
    assert.ok(!(await visas()).includes(fil));
    await nekas(pool, studio, [fil], 'anvands', `${del}, också underlag`);
    const lasta = await transaktion(studio, (tx) => lasScenensFiler(tx, scen));
    assert.ok(lasta.some(({ id }) => id === fil), `${del}: den som låser scenen låser också filen`);
  }
});

test('det som är kvar att radera är begärt men inte borta, äldst först, med tiden då tillståndet går ut', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const { lager, laggUpp } = pahittatLager();
  const uppladdad = await bestall(studio, 'bild', NU);
  laggUpp(uppladdad.path, 'bild');
  const fil = await slutanrop(studio, lager, uppladdad.id, NU);
  const [aldre, borta] = [await laggInFil(studio, 911), await laggInFil(studio, 912)];
  await laggInFil(studio, 913);
  assert.deepEqual(await kvarAttRadera(studio), []);

  const [forst, sedan] = [new Date('2026-01-02T00:00:00Z'), new Date('2026-01-03T00:00:00Z')];
  for (const [id, tid] of [[fil.id, sedan], [aldre.id, forst], [borta.id, forst]] as const) {
    await pool.query('UPDATE studio.assets SET delete_requested_at = $2 WHERE id = $1', [id, tid]);
  }
  assert.equal(await markera(studio, borta.id, NU), true);
  assert.deepEqual(await kvarAttRadera(studio), [
    { ...aldre, begard: forst, vantarTill: null },
    { ...fil, begard: sedan, vantarTill: efter(NU, KVART) },
  ]);
});

test('en persons lista och sista tillstånd tar aldrig med någon annans', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const personer = { slag: 'personer', store: 'blob' } as const;
  const egen = await laggInFil(studio, 911, { ...personer, personId: PERSON });
  const docka = await laggInFil(studio, 912, { personId: PERSON });
  const annans = await laggInFil(studio, 913, { ...personer, personId: ANNAN_PERSON });
  const ingens = await laggInFil(studio, 914);
  const idn = async (personId?: string): Promise<string[]> =>
    (await kvarAttRadera(studio, personId === undefined ? {} : { personId })).map(({ id }) => id).sort();
  // En tom lista är inget bevis: ingen har begärt filerna än, och en publik fil kan aldrig bära personens märke.
  assert.deepEqual(await idn(PERSON), []);
  assert.deepEqual(await lasFil(studio, egen.id), egen);
  await assert.rejects(laggInFil(studio, 915, { store: 'public', personId: PERSON }), medKod('nekad'));

  await begar(studio, egen.id, docka.id, annans.id, ingens.id);
  assert.deepEqual(await idn(PERSON), [egen.id, docka.id]);
  assert.deepEqual(await idn(ANNAN_PERSON), [annans.id]);
  assert.equal((await idn()).length, 4);
  assert.deepEqual(await idn(nyttId(999)), []);

  assert.equal(await sistaTillstandForPerson(studio, PERSON), null);
  const bestalld = (personId: string, nu: Date): Promise<Tillstandsrad> => bestall(studio, 'skanning', nu, { slag: 'personer', personId });
  await bestalld(PERSON, efter(NU, MINUT));
  await bestalld(PERSON, NU);
  await bestalld(ANNAN_PERSON, efter(NU, 60 * MINUT));
  await bestall(studio, 'bild', efter(NU, 90 * MINUT));
  assert.deepEqual(await sistaTillstandForPerson(studio, PERSON), efter(NU, MINUT + KVART));
  for (const gor of [() => idn('person-1'), () => sistaTillstandForPerson(studio, 'person-1')]) await assert.rejects(gor(), medKod('felformad'));
  assert.equal((await pool.query('SELECT 1 FROM studio.assets WHERE deleted_at IS NOT NULL')).rows.length, 0);
});

test('en obegärd fil markeras aldrig som borta, och en begärd bara en gång', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const [fil, granne] = [await laggInFil(studio, 911), await laggInFil(studio, 912)];
  const fore = await lagen(pool);
  await assert.rejects(markera(studio, fil.id, NU), medKod('ogiltigt'));
  await assert.rejects(markera(studio, nyttId(999), NU), medKod('saknas'));
  await assert.rejects(markera(studio, 'fil-1', NU), medKod('felformad'));
  assert.deepEqual(andrade(fore, await lagen(pool)), []);

  await begar(studio, fil.id, granne.id);
  const begarda = await lagen(pool);
  assert.equal(await markera(studio, fil.id, NU), true);
  const markerade = await lagen(pool);
  assert.deepEqual(andrade(begarda, markerade), [fil.id]);
  assert.deepEqual(markerade.get(fil.id)?.borta, NU);
  assert.equal(await markera(studio, fil.id, efter(NU, MINUT)), false);
  assert.deepEqual(andrade(markerade, await lagen(pool)), []);
});

test('en fil vars tillstånd gäller markeras först när det har gått ut, också när tillståndet är använt', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const { lager, laggUpp } = pahittatLager();
  const rad = await bestall(studio, 'bild', NU);
  laggUpp(rad.path, 'bild');
  await slutanrop(studio, lager, rad.id, NU);
  await begar(studio, rad.id);
  await assert.rejects(markera(studio, rad.id, efter(NU, KVART - 1)), medKod('anvands'));
  assert.equal((await lagen(pool)).get(rad.id)?.borta, null);
  assert.equal(await markera(studio, rad.id, efter(NU, KVART)), true);
});

test('en föräldralös fil saknar rad i registret och har ett tillstånd som har gått ut', async (t) => {
  const { studio } = await medUnderlag(t);
  const { lager, laggUpp } = pahittatLager();
  const registrerad = async (): Promise<string> => {
    const rad = await bestall(studio, 'bild', NU);
    laggUpp(rad.path, 'bild');
    return (await slutanrop(studio, lager, rad.id, NU)).id;
  };
  await registrerad();
  await begar(studio, await registrerad());
  const senare = await bestall(studio, 'skanning', efter(NU, MINUT), { slag: 'personer', personId: PERSON });
  const forst = await bestall(studio, 'bild', NU);

  const sent = efter(NU, 60 * MINUT);
  const vantad = [
    { tillstandId: forst.id, path: forst.path, slag: 'bakgrunder', personId: null, gickUt: efter(NU, KVART) },
    { tillstandId: senare.id, path: senare.path, slag: 'personer', personId: PERSON, gickUt: efter(NU, MINUT + KVART) },
  ];
  assert.deepEqual(await foraldralosa(studio, { fore: sent }), vantad);
  assert.deepEqual(await foraldralosa(studio, { fore: efter(NU, KVART + 1) }), vantad.slice(0, 1));
  assert.deepEqual(await foraldralosa(studio, { fore: efter(NU, KVART) }), [], 'går ut precis då');
});

test('gravstenen är tillståndets rad, begärd bort från början, och filen kommer aldrig tillbaka', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const { lager, laggUpp } = pahittatLager();
  const rad = await bestall(studio, 'skanning', NU, { slag: 'personer', personId: PERSON });
  const sent = efter(NU, KVART);
  const fore = await lagen(pool);
  await assert.rejects(gravsten(studio, rad.id, efter(sent, -1)), medKod('anvands'), 'tillståndet gäller');
  await assert.rejects(gravsten(studio, nyttId(999), sent), medKod('saknas'));
  await assert.rejects(gravsten(studio, 'tillstand-1', sent), medKod('felformad'));
  assert.deepEqual(andrade(fore, await lagen(pool)), []);

  assert.equal(await gravsten(studio, rad.id, sent), true);
  assert.deepEqual(andrade(fore, await lagen(pool)), [rad.id]);
  assert.deepEqual(await kvarAttRadera(studio), [
    {
      id: rad.id, slag: 'personer', store: 'blob', path: rad.path, sha256: avtryck('skanning'), bytes: 8, contentType: 'image/webp',
      personId: PERSON, begard: sent, vantarTill: sent,
    },
  ]);
  assert.deepEqual(await foraldralosa(studio, { fore: efter(sent, MINUT) }), [], 'listas inte igen');
  assert.equal(await gravsten(studio, rad.id, efter(sent, MINUT)), false);

  // Slutanropet kom in i tid men blev klart efter gravstenen.
  laggUpp(rad.path, 'skanning');
  await assert.rejects(slutanrop(studio, lager, rad.id, NU), medKod('saknas'));
});

test('en registrerad fil får aldrig en gravsten', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const { lager, laggUpp } = pahittatLager();
  const rad = await bestall(studio, 'bild', NU);
  laggUpp(rad.path, 'bild');
  const fil = await slutanrop(studio, lager, rad.id, NU);
  const fore = await lagen(pool);
  assert.equal(await gravsten(studio, rad.id, efter(NU, 60 * MINUT)), false);
  assert.deepEqual(andrade(fore, await lagen(pool)), []);
  assert.deepEqual(await lasFil(studio, rad.id), fil);
});

test('scenens filer är just den versionens, och en läsande transaktion nekas överallt', async (t) => {
  const { pool, studio } = await medUnderlag(t);
  const fil = await laggInFil(studio, 911);
  const bakgrund = await nyBakgrund(studio, fil.id);
  await lasScen(studio, { version: 3, bakgrund });
  const las = (sceneId: string, version: number): Promise<string[]> =>
    transaktion(studio, async (tx) => (await lasScenensFiler(tx, { sceneId, version })).map(({ id }) => id));
  const { rows } = await pool.query<{ id: string }>(
    'SELECT DISTINCT asset_id AS id FROM studio.scene_files WHERE scene_id = $1 AND scene_version = 3 ORDER BY 1',
    [ID.scener.scen1],
  );
  assert.deepEqual(await las(ID.scener.scen1, 3), rows.map(({ id }) => id));
  assert.ok((await las(ID.scener.scen1, 3)).includes(fil.id));
  assert.ok(!(await las(ID.scener.scen1, 2)).includes(fil.id));
  assert.deepEqual(await las(ID.scener.scen1, 99), []);
  await assert.rejects(las('scen-1', 1), medKod('felformad'));

  const rad = await bestall(studio, 'bild', NU);
  for (const [vad, gor] of Object.entries({
    begarRadering: () => transaktion(studio, (tx) => begarRadering(tx, { ids: [] }), { lage: 'las' }),
    markeraRaderad: () => transaktion(studio, (tx) => markeraRaderad(tx, fil.id, NU), { lage: 'las' }),
    skrivGravsten: () => transaktion(studio, (tx) => skrivGravsten(tx, { tillstandId: rad.id, nu: NU }), { lage: 'las' }),
    lasScenensFiler: () => transaktion(studio, (tx) => lasScenensFiler(tx, { sceneId: ID.scener.scen1, version: 99 }), { lage: 'las' }),
  })) {
    await assert.rejects(gor(), medKod('ogiltigt'), vad);
  }
});

test('bara studion begär bort. Dealerworkern tar resten, och webben, spelservern och läsrollen ingenting', async (t) => {
  const db = await nyProvdatabas(t);
  await laggInUnderlag(db.admin);
  const [studio, worker] = [db.som('studio'), db.som('dealerworker')];
  const fil = await laggInFil(studio, 911);
  const avbruten = await bestall(studio, 'skanning', NU, { slag: 'personer', personId: PERSON });
  const sent = efter(NU, 60 * MINUT);

  const fore = await lagen(db.admin);
  for (const roll of ['webb', 'spelserver', 'lasning', 'dealerworker'] satisfies Roll[]) {
    await assert.rejects(begar(db.som(roll), fil.id), NEKAD, roll);
  }
  for (const roll of ['webb', 'spelserver', 'lasning'] satisfies Roll[]) {
    const pool = db.som(roll);
    for (const [vad, gor] of Object.entries({
      kvarAttRadera: () => kvarAttRadera(pool),
      markeraRaderad: () => markera(pool, fil.id, sent),
      sistaTillstandForPerson: () => sistaTillstandForPerson(pool, PERSON),
      foraldralosa: () => foraldralosa(pool, { fore: sent }),
      skrivGravsten: () => gravsten(pool, avbruten.id, sent),
      lasFilerForPekare: () => transaktion(pool, (tx) => lasFilerForPekare(tx, [fil])),
    })) {
      await assert.rejects(gor(), NEKAD, `${roll}: ${vad}`);
    }
  }
  assert.deepEqual(andrade(fore, await lagen(db.admin)), []);

  await begar(studio, fil.id);
  assert.deepEqual((await foraldralosa(worker, { fore: sent })).map(({ tillstandId }) => tillstandId), [avbruten.id]);
  assert.deepEqual(await sistaTillstandForPerson(worker, PERSON), efter(NU, KVART));
  assert.equal(await gravsten(worker, avbruten.id, sent), true);
  assert.deepEqual((await kvarAttRadera(worker)).map(({ id }) => id).sort(), [fil.id, avbruten.id].sort());
  for (const id of [fil.id, avbruten.id]) assert.equal(await markera(worker, id, sent), true);
  assert.deepEqual(await kvarAttRadera(worker), []);
});
