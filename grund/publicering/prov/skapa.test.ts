// Skapa ett spel: nyckeln, adressen ur namnet, taket, valutan och raden i journalen.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import type { Aktor } from '@scout/grund-bolag';
import { ID } from '@scout/prov-fixtur';
import { arSpeladress } from '../adress.ts';
import { publiceraVersion } from '../lagring/publicera.ts';
import { skapaSpel } from '../lagring/skapa.ts';
import type { Spel } from '../typer.ts';
import { avtryck, journalen, skriver, utfall, type Varld, varld } from './hjalp.ts';
import { publicering, type Skapande, skapande } from './rader/skapa-och-publicera.ts';

const { a: A, b: B } = ID.bolag;
const { oppet, borttaget, bOppet } = ID.spel;
const requestId = '00000000-0000-4000-8000-0000000000be';

const skapa = (v: Varld, aktor: Aktor, andrat: Partial<Skapande> = {}): Promise<{ spel: Spel; upprepad: boolean }> =>
  skriver(v, (tx) => skapaSpel(tx, aktor, skapande(andrat)));

// De nekade fallen skriver inget och delar därför värld.
const delad = await varld({ after } as unknown as TestContext);
const aAdmin = await delad.aktor('aAdmin');

/** Rätt kod, och inget är skrivet. */
async function nekas(kod: string, andrat: Partial<Skapande>, vad = kod): Promise<void> {
  const fore = await avtryck(delad);
  assert.equal(await utfall(() => skapa(delad, aAdmin, andrat)), kod, vad);
  assert.deepEqual(await avtryck(delad), fore, `${vad}: något är skrivet`);
}

test('ett nytt spel är ett utkast i bolagets valuta, med en adress och en rad i journalen', async (t) => {
  const v = await varld(t);
  const antal = (await journalen(v)).length;
  const { spel, upprepad } = await skapa(v, await v.aktor('bAdmin'), { operatorId: B.toUpperCase(), namn: '  Kvällsbordet ', requestId });
  const { id, ...resten } = spel;
  assert.deepEqual([resten, upprepad], [{
    operatorId: B, spel: 'blackjack', namn: 'Kvällsbordet', adress: 'kvallsbordet', valuta: 'EUR', lage: 'draft', pausadAv: null,
    version: null, revision: 1,
  }, false]);
  const { rows } = await v.admin.query('SELECT address, state FROM publish.game_addresses WHERE game_id = $1', [id]);
  assert.deepEqual(rows, [{ address: 'kvallsbordet', state: 'current' }]);

  const nya = (await journalen(v)).slice(antal);
  assert.equal(nya.length, 1);
  const { id: _id, at: _at, ...rad } = nya[0]!;
  assert.deepEqual(rad, {
    operator_id: B, actor_id: ID.konton.bAdmin, action: 'game.created', subject_kind: 'game', subject_id: id, revision_before: null,
    revision_after: 1, request_id: requestId,
    detail: { spel: 'blackjack', namn: 'Kvällsbordet', adress: 'kvallsbordet', valuta: 'EUR', av: { slag: 'operator' } },
  });
});

// presentation-room-api.mjs:55-75 och 392-420
test('samma nyckel ger samma spel, och annat innehåll eller ett annat bolag nekas', async (t) => {
  const v = await varld(t);
  const [a, b] = [await v.aktor('aAdmin'), await v.aktor('bAdmin')];
  const forsta = await skapa(v, a, { namn: 'Kvällsbordet', adress: 'kvallen', requestId });
  const fore = await avtryck(v);

  const samma: readonly Partial<Skapande>[] = [
    { adress: 'kvallen' }, { adress: null }, { namn: ' Kvällsbordet ' }, { requestId: requestId.toUpperCase() },
  ];
  for (const andrat of samma) {
    const svar = await skapa(v, a, { namn: 'Kvällsbordet', adress: 'kvallen', requestId, ...andrat });
    assert.deepEqual(svar, { spel: forsta.spel, upprepad: true }, JSON.stringify(andrat));
  }
  const annat: readonly (readonly [Aktor, Partial<Skapande>])[] = [
    [a, { namn: 'Ett annat namn' }],
    [a, { adress: 'morgonen' }],
    // Ett annat spels adress är inte heller spelets.
    [a, { adress: 'spel-a1' }],
    [b, { operatorId: B }],
    [b, { operatorId: B, adress: null }],
  ];
  for (const [aktor, andrat] of annat) {
    await assert.rejects(skapa(v, aktor, { namn: 'Kvällsbordet', adress: 'kvallen', requestId, ...andrat }),
      { name: 'PubliceringsFel', kod: 'nyckel_anvand', status: 409, message: 'nyckel_anvand' }, JSON.stringify(andrat));
  }
  assert.deepEqual(await avtryck(v), fore, 'inget är skrivet');

  // Har spelet bytt adress känns den gamla igen, för den är fortfarande spelets.
  await v.admin.query("UPDATE publish.game_addresses SET state = 'previous' WHERE game_id = $1", [forsta.spel.id]);
  await v.admin.query("INSERT INTO publish.game_addresses (operator_id, address, game_id, state) VALUES ($1, 'natten', $2, 'current')", [A, forsta.spel.id]);
  for (const adress of ['kvallen', 'natten']) {
    const { spel, upprepad } = await skapa(v, a, { namn: 'Kvällsbordet', adress, requestId });
    assert.deepEqual([spel.id, spel.adress, upprepad], [forsta.spel.id, 'natten', true], adress);
  }
});

test('ett borttaget spels nyckel ger inget nytt spel', async () => {
  const { rows } = await delad.admin.query<{ nyckel: string }>('SELECT create_request_id AS nyckel FROM publish.games WHERE id = $1', [borttaget]);
  const nyckel = rows[0]!.nyckel;
  await nekas('borttaget', { namn: 'Spel A3', requestId: nyckel });
  await nekas('borttaget', { namn: 'Spel A3', adress: 'spel-a3', requestId: nyckel });
  await nekas('nyckel_anvand', { namn: 'Ett annat namn', requestId: nyckel });
});

test('utan adress bildas den ur namnet, och den första lediga tas', async (t) => {
  const v = await varld(t);
  const [a, b] = [await v.aktor('aAdmin'), await v.aktor('bAdmin')];
  const bokstaver = 'abcdefghij';
  const fall: readonly (readonly [namn: string, adress: string, vad: string])[] = [
    ['Åre & Östers Kväll 21', 'are-osters-kvall-21', 'å och ä blir a, ö blir o'],
    ['Café ﬁnal Ⅷ', 'cafe-final-viii', 'sammansatta tecken delas upp'],
    ['🂡 Bordet 🂡', 'bordet', 'emoji runt ett namn'],
    ['🂡🂡🂡', 'spel', 'bara emoji'],
    ['ØÆ', 'spel-2', 'bokstäver som inte går att dela upp'],
    ['B', 'spel-3', 'för kort'],
    ['Original', 'spel-4', 'reserverat'],
    ['constructor', 'spel-5', 'reserverat'],
    ['Original 2', 'original-2', 'bara hela namnet är reserverat'],
    ['Spel A1', 'spel-a1-2', 'upptaget av ett öppet spel'],
    ['Spel A3', 'spel-a3-2', 'upptaget av ett borttaget spel'],
    ['x'.repeat(100), 'x'.repeat(48), 'långt'],
    ['x'.repeat(99), `${'x'.repeat(46)}-2`, 'långt och upptaget'],
    // Bindestrecket hamnar på plats 48, och för siffran på plats 46.
    [`${bokstaver.repeat(4)}abcdefg hij`, `${bokstaver.repeat(4)}abcdefg`, 'kapat vid ett bindestreck'],
    [`${bokstaver.repeat(4)}abcde fghij`, `${bokstaver.repeat(4)}abcde-fg`, 'kapat efter ett bindestreck'],
    [`${bokstaver.repeat(4)}abcde fgxyz`, `${bokstaver.repeat(4)}abcde-2`, 'kapat vid ett bindestreck för siffran'],
  ];
  for (const [namn, adress, vad] of fall) {
    const { spel } = await skapa(v, a, { namn });
    assert.deepEqual([spel.namn, spel.adress], [namn, adress], vad);
    assert.ok(arSpeladress(spel.adress), vad);
  }
  // Tvåsiffriga tal kortar basen ett steg till.
  for (let nr = 3; nr <= 10; nr += 1) await skapa(v, a, { namn: 'x'.repeat(48) });
  assert.equal((await skapa(v, a, { namn: 'x'.repeat(48) })).spel.adress, `${'x'.repeat(45)}-11`);
  // Ett annat bolag har sina egna adresser.
  assert.equal((await skapa(v, b, { operatorId: B, namn: 'Spel A1' })).spel.adress, 'spel-a1');
});

test('en begärd adress ska vara ledig, också från gamla namn och borttagna spel', async (t) => {
  const v = await varld(t);
  assert.equal((await skapa(v, await v.aktor('aAdmin'), { namn: 'Kvällsbordet', adress: 'natten' })).spel.adress, 'natten');

  await delad.admin.query("INSERT INTO publish.game_addresses (operator_id, address, game_id, state) VALUES ($1, 'gammalt', $2, 'previous')", [A, oppet]);
  for (const adress of ['spel-a1', 'gammalt', 'spel-a3']) await nekas('adress_upptagen', { adress }, adress);
});

test('fel form på speltyp, namn, adress och nyckel nekas', async () => {
  const fel: readonly Partial<Record<keyof Skapande, unknown>>[] = [
    { spel: 'roulette' }, { spel: undefined }, { namn: ' ' }, { namn: 'x'.repeat(101) }, { namn: 'Bo\u200brd' }, { adress: 'Spel' }, { adress: 'x' },
    { adress: '' }, { adress: undefined }, { adress: 'constructor' }, { adress: 'x'.repeat(49) }, { requestId: 'x' }, { requestId: undefined },
  ];
  for (const andrat of fel) await nekas('ogiltigt', andrat as Partial<Skapande>, JSON.stringify(andrat));
  await nekas('saknas', { operatorId: 'x' });
});

test('ett bolag har högst 128 spel, och de borttagna räknas inte', async (t) => {
  const v = await varld(t);
  const a = await v.aktor('aAdmin');
  // Bolag A har två spel och ett borttaget. Här blir de 127.
  await v.admin.query(
    `INSERT INTO publish.games (operator_id, kind, name, currency, create_request_id)
     SELECT $1, 'blackjack', 'Spel ' || nr, 'SEK', gen_random_uuid() FROM generate_series(1, 125) nr`, [A]);
  await skapa(v, a, { namn: 'Det sista', requestId });
  const fore = await avtryck(v);
  assert.equal(await utfall(() => skapa(v, a)), 'ogiltigt');
  assert.deepEqual(await avtryck(v), fore);
  // En upprepning är inget nytt spel.
  assert.equal((await skapa(v, a, { namn: 'Det sista', requestId })).upprepad, true);
  // Bara bolagets egna spel räknas.
  await skapa(v, await v.aktor('bAdmin'), { operatorId: B });

  await v.admin.query("UPDATE publish.games SET status = 'removed', removed_at = now() WHERE id = $1", [oppet]);
  await skapa(v, a);
  assert.equal(await utfall(() => skapa(v, a)), 'ogiltigt');
});

test('spelet skapas och publiceras i samma transaktion, med samma nyckel', async (t) => {
  const v = await varld(t);
  const a = await v.aktor('aAdmin');
  const nyttSpel = () => skriver(v, async (tx) => {
    const { spel, upprepad } = await skapaSpel(tx, a, skapande({ requestId }));
    const svar = await publiceraVersion(tx, a, publicering({ gameId: spel.id, expectedRevision: spel.revision, requestId }));
    return [svar.spel.id, svar.version, svar.spel.revision, upprepad, svar.upprepad];
  });
  const [id, ...forsta] = await nyttSpel();
  assert.deepEqual(forsta, [1, 2, false, false]);
  const fore = await avtryck(v);
  assert.deepEqual(await nyttSpel(), [id, 1, 2, true, true], 'två klick ger ett spel och en version');
  assert.deepEqual(await avtryck(v), fore);
  assert.notEqual(id, bOppet);
});
