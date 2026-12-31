// Spelen som en radering byter namn och adress på: rutans lista, det databasen sedan gör och det som samtyckets text lovar.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Databaspool, Rad } from '@scout/grund-databas';
import { klart } from '@scout/grund-jobb';
import { ID } from '@scout/prov-fixtur';
import type { Raderingsspel } from '../format.ts';
import { korRadering, lasRaderingsspel } from '../lagring.ts';
import { SAMTYCKESTEXT } from '../samtyckestext.ts';
import { A, B, gor, KONTO, kopiera, kor, laggIn, medDealrar, NU, nyFil, nyttId, type Person, personFel, radera, ta, taFilerna, type Varld } from './hjalp.ts';

const { a: bolagA, b: bolagB, scout } = ID.bolag;
const { scen1 } = ID.scener;
const SCEN = { a: nyttId(371), b: nyttId(372) };

/** En låst scen med personens docka. */
async function nyScen(admin: Databaspool, id: string, p: Person, bakad: string): Promise<void> {
  await nyFil(admin, bakad, 'rorelser', null, 'public');
  await kopiera(admin, 'studio.motion_bakes', `r.dealer_id = (SELECT id FROM studio.dealers WHERE slug = 'dealer-1') AND r.dealer_version = 1
    AND r.motion_id = (SELECT id FROM studio.motions WHERE slug = 'vila')`, { dealer_id: p.dealer, asset_id: bakad });
  await laggIn(admin, 'studio.scenes', { id, label: 'Provscen', created_by: KONTO });
  await kopiera(admin, 'studio.scene_versions', `r.scene_id = '${scen1}' AND r.version = 1`, { scene_id: id, dealer_id: p.dealer, still_asset_id: null });
}

/** Ett utlagt spel med en version per scen, som gäller den sista. Adressen som gäller och en gammal görs av numret. */
async function nyttSpel(admin: Databaspool, nr: number, bolag: string, namn: string, scener: readonly string[], lage: Rad = {}): Promise<string> {
  const id = nyttId(nr);
  await kopiera(admin, 'publish.games', `r.id = '${ID.spel.oppet}'`, {
    id, operator_id: bolag, name: namn, status: 'draft', current_version: null, create_request_id: id,
  });
  for (const [plats, scene_id] of scener.entries()) {
    await admin.query('INSERT INTO publish.operator_scenes (operator_id, scene_id, granted_by) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING', [bolag, scene_id, KONTO]);
    await kopiera(admin, 'publish.game_versions', `r.game_id = '${ID.spel.oppet}' AND r.version = 1`, {
      game_id: id, version: plats + 1, operator_id: bolag, scene_id, scene_version: 1, request_id: id.replace('4000', `400${plats + 1}`),
    });
  }
  const { status, paused_by } = { status: 'live', paused_by: null, ...lage };
  await admin.query('UPDATE publish.games SET status = $2, paused_by = $3, current_version = $4 WHERE id = $1', [id, status, paused_by, scener.length]);
  for (const state of ['current', 'previous']) await laggIn(admin, 'publish.game_addresses', { operator_id: bolag, address: `prov-${nr}-${state}`, game_id: id, state });
  return id;
}

type Spelrad = { id: string; namn: string; lage: string; pausat: string | null; adresser: string[] };
const lasSpelen = async ({ admin }: Varld): Promise<Map<string, Spelrad>> => {
  const { rows } = await admin.query<Spelrad>(
    `SELECT g.id, g.name AS namn, g.status AS lage, g.paused_by AS pausat,
       ARRAY(SELECT a.state || ' ' || a.address FROM publish.game_addresses a WHERE a.game_id = g.id ORDER BY 1) AS adresser
     FROM publish.games g`);
  return new Map(rows.map((rad) => [rad.id, rad]));
};
/** Insatser, gränser, språk och scen: allt som bolagen har lagt ut. */
const lasVersioner = async ({ admin }: Varld): Promise<string[]> =>
  (await admin.query<{ rad: string }>('SELECT to_jsonb(v)::text AS rad FROM publish.game_versions v ORDER BY 1')).rows.map(({ rad }) => rad);
const spelIdn = ({ bolag }: Raderingsspel): string[] => bolag.flatMap(({ spel }) => spel.map(({ id }) => id)).sort();

test('rutan nämner precis de spel som sedan byts, hos alla bolag, och texten lovar inte mer än så', async (t) => {
  const v = await medDealrar(t);
  const { admin, studio, arbetare } = v;
  await nyScen(admin, SCEN.a, A, nyttId(373));
  await nyScen(admin, SCEN.b, B, nyttId(374));
  await admin.query("UPDATE identity.operators SET name = 'Provbolag ' || CASE id WHEN $1 THEN 'Ö' ELSE 'Ä' END WHERE id IN ($1, $2)", [bolagA, bolagB]);
  const hosScout = await nyttSpel(admin, 501, scout, A.namn, [SCEN.a]);
  // Å står före Ä på svenska. Id-ordningen och bokstavens tal ger den omvända, och så gör en annan sorts namnordning.
  const pausat = await nyttSpel(admin, 502, bolagA, `Ängen med ${A.namn}`, [SCEN.a], { status: 'paused', paused_by: 'operator' });
  const harBytt = await nyttSpel(admin, 503, bolagA, `Åsen med ${A.namn}`, [SCEN.a, scen1]);
  const hosB = await nyttSpel(admin, 504, bolagB, `Bord med ${A.namn}`, [SCEN.a]);
  const grannens = await nyttSpel(admin, 505, bolagB, `Bord med ${B.namn}`, [SCEN.b]);

  const listan: Raderingsspel = {
    pausas: 3,
    bolag: [
      { id: scout, namn: 'Scout', eget: true, spel: [{ id: hosScout, namn: A.namn, visas: true }] },
      { id: bolagB, namn: 'Provbolag Ä', eget: false, spel: [{ id: hosB, namn: `Bord med ${A.namn}`, visas: true }] },
      {
        id: bolagA, namn: 'Provbolag Ö', eget: false,
        spel: [{ id: harBytt, namn: `Åsen med ${A.namn}`, visas: false }, { id: pausat, namn: `Ängen med ${A.namn}`, visas: true }],
      },
    ],
  };
  assert.deepEqual(await lasRaderingsspel(studio, A.id.toUpperCase()), listan);
  assert.deepEqual(spelIdn(await lasRaderingsspel(studio, B.id)), [grannens]);
  await assert.rejects(lasRaderingsspel(studio, 'x'), personFel('felformad', 'personId'));
  await assert.rejects(lasRaderingsspel(studio, nyttId(309)), personFel('saknas'));

  // Bolag B lägger ut ett spel till efter trycket. Jobbet vet inget om det.
  const { jobbId } = await radera(studio, A);
  const sent = await nyttSpel(admin, 506, bolagB, `Sent med ${A.namn}`, [SCEN.a]);
  const byts = spelIdn(await lasRaderingsspel(studio, A.id));
  assert.deepEqual(byts, [hosScout, pausat, harBytt, hosB, sent].sort());
  const [fore, versioner] = [await lasSpelen(v), await lasVersioner(v)];

  const raderingen = await ta(arbetare, 'radera-person');
  await kor(arbetare, A, jobbId);
  await taFilerna(arbetare, A);
  await gor(arbetare, async (tx) => {
    assert.equal((await korRadering(tx, { personId: A.id, jobbId })).klar, true);
    await klart(tx, raderingen, { lage: 'klart' }, NU);
  });

  const efterat = await lasSpelen(v);
  assert.equal(efterat.size, fore.size);
  for (const [id, spel] of efterat) {
    const forr = fore.get(id)!;
    if (!byts.includes(id)) {
      assert.deepEqual(spel, forr, 'ett spel som aldrig har visat personen är orört');
      continue;
    }
    assert.notEqual(spel.namn, forr.namn);
    assert.equal(spel.adresser.length, 1);
    assert.match(spel.adresser[0]!, /^current spel-/);
    assert.deepEqual([spel.lage, spel.pausat], id === harBytt ? [forr.lage, forr.pausat] : ['paused', 'erasure'], forr.namn);
  }
  assert.deepEqual(await lasVersioner(v), versioner);
  const { rows: gamla } = await admin.query("SELECT address FROM publish.game_addresses WHERE address LIKE 'prov-%' AND game_id = ANY ($1::uuid[])", [byts]);
  assert.deepEqual(gamla, []);

  // Det som texten lovar är det som just hände: varje spel, också hos andra bolag, utan undantag. Ändras det ena ska det andra
  // ändras, med en ny version av texten.
  const texten = SAMTYCKESTEXT.stycken.join('\n');
  assert.match(texten, /Varje spel där du syns eller har synts får ett nytt namn och en ny adress på nätet, också hos andra bolag\./);
  assert.doesNotMatch(texten, /undantag|kan stå kvar|om vi väljer/i);
  for (const { namn, adresser } of efterat.values()) assert.ok(![namn, ...adresser].some((ord) => ord.includes(A.namn)), 'ett spel bär personens namn');
});
