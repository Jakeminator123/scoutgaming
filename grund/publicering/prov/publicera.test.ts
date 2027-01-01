// Publicera en version: bevisen, tilldelningen, bolagets val, nyckeln, revisionen och att allt skrivs eller inget.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test, type TestContext } from 'node:test';
import { type Aktor, lasJournal } from '@scout/grund-bolag';
import { type Rad, saktDatabasfel, transaktion } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import { PubliceringsFel } from '../fel.ts';
import { sattLage } from '../lagring/lage.ts';
import { publiceraVersion } from '../lagring/publicera.ts';
import { skapaSpel } from '../lagring/skapa.ts';
import type { Granser, Regelprov, Scenprov, Tider } from '../typer.ts';
import {
  avlyssnad, avtryck, egenScen, journalen, laser, nyScenversion, provaJournalfel, provaRader, regelprov, scenprov, skriver, sparatBord, utfall,
  type Varld, varld,
} from './hjalp.ts';
import { type Publicering, publicering, RADER, skapande } from './rader/skapa-och-publicera.ts';

const { a: A, b: B, scout: SCOUT } = ID.bolag;
const { oppet, pausat, borttaget, bOppet } = ID.spel;
const { scen1, scen2 } = ID.scener;
const OKANT = '00000000-0000-4000-8000-0000000000ff';
const requestId = '00000000-0000-4000-8000-0000000000be';

type Svar = Awaited<ReturnType<typeof publiceraVersion>>;
type Andrat = Partial<Publicering>;
const publicera = (v: Varld, aktor: Aktor, andrat: Andrat = {}): Promise<Svar> =>
  skriver(v, (tx) => publiceraVersion(tx, aktor, publicering(andrat)));

// De nekade fallen skriver inget och delar därför värld. Scenerna läggs in före det första provet.
const delad = await varld({ after } as unknown as TestContext);
const aAdmin = await delad.aktor('aAdmin');

/** Rätt kod, och inget är skrivet. */
async function nekas(v: Varld, aktor: Aktor, kod: string, andrat: Andrat, vad = kod): Promise<void> {
  const fore = await avtryck(v);
  assert.equal(await utfall(() => publicera(v, aktor, andrat)), kod, vad);
  assert.deepEqual(await avtryck(v), fore, `${vad}: något är skrivet`);
}
const nej = (kod: string, andrat: Andrat, vad?: string): Promise<void> => nekas(delad, aAdmin, kod, andrat, vad);

async function versionen(v: Varld, gameId: string, version: number): Promise<Rad> {
  const { rows } = await v.admin.query('SELECT * FROM publish.game_versions WHERE game_id = $1 AND version = $2', [gameId, version]);
  assert.equal(rows.length, 1);
  return rows[0]!;
}
const aterkalla = (v: Varld, sceneId: string, operatorId = A): Promise<unknown> =>
  v.admin.query('UPDATE publish.operator_scenes SET revoked_at = now() WHERE operator_id = $1 AND scene_id = $2', [operatorId, sceneId]);
const lamnaTillbaka = (v: Varld, sceneId: string): Promise<unknown> =>
  v.admin.query('UPDATE publish.operator_scenes SET revoked_at = NULL WHERE operator_id = $1 AND scene_id = $2', [A, sceneId]);
const sattStatus = (v: Varld, sceneId: string, status: 'active' | 'retired'): Promise<unknown> =>
  v.admin.query('UPDATE studio.scenes SET status = $2 WHERE id = $1', [sceneId, status]);

// operator-audit.test.mjs:96, 99 och operator-store.mjs:659-754
test('en publicering ger en fast rad, flyttar pekaren, höjer revisionen och skriver en rad i journalen', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const scen = await egenScen(v, { bolag: [A], bordsform: 'form-2' });
  const antal = (await journalen(v)).length;
  const svar = await publicera(v, aktor, {
    requestId, regelprov: regelprov({ sprak: 'en', granser: { forval: 'prive' }, tider: { ledMs: 0 } }),
    scenprov: scenprov({ sceneId: scen1.toUpperCase(), sceneVersion: 2, valtBordsform: 'form-2' }),
    backgroundId: scen.backgroundId.toUpperCase(), tableDesignId: scen.tableDesignId,
  });
  assert.deepEqual(svar, {
    version: 3, upprepad: false,
    spel: {
      id: oppet, operatorId: A, spel: 'blackjack', namn: 'Spel A1', adress: 'spel-a1', valuta: 'SEK', lage: 'live', pausadAv: null, version: 3,
      revision: 2,
    },
  });
  const { published_at: _vid, ...rad } = await versionen(v, oppet, 3);
  assert.deepEqual(rad, {
    game_id: oppet, version: 3, operator_id: A, scene_id: scen1, scene_version: 2, background_id: scen.backgroundId,
    table_design_id: scen.tableDesignId, language: 'en', limit_preset: 'prive', min_minor: 100, max_minor: 50_000, side_max_minor: 5_000,
    refill_minor: 50_000, chips_minor: [100, 500, 1_000], bet_ms: 20_000, action_ms: 15_000, lead_ms: 0, card_ms: 1_500, request_id: requestId,
    published_by: ID.konton.aAdmin, own_table_design_id: null,
  });

  const nya = (await journalen(v)).slice(antal);
  assert.equal(nya.length, 1);
  const { id: _id, at: _at, ...journalrad } = nya[0]!;
  assert.deepEqual(journalrad, {
    operator_id: A, actor_id: ID.konton.aAdmin, action: 'game.published', subject_kind: 'game', subject_id: oppet, revision_before: 1,
    revision_after: 2, request_id: requestId,
    detail: {
      version: 3, sceneId: scen1, sceneVersion: 2, backgroundId: scen.backgroundId, tableDesignId: scen.tableDesignId, sprak: 'en', forval: 'prive',
      av: { slag: 'operator' },
    },
  });
});

test('utan oppna öppnas aldrig spelet: ett utkast förblir utkast och ett pausat förblir pausat', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const { spel } = await skriver(v, (tx) => skapaSpel(tx, aktor, skapande()));
  const forsta = await publicera(v, aktor, { gameId: spel.id });
  assert.deepEqual([forsta.version, forsta.spel.lage, forsta.spel.revision], [1, 'draft', 2]);
  const pausad = await publicera(v, aktor, { gameId: pausat });
  assert.deepEqual([pausad.version, pausad.spel.lage, pausad.spel.pausadAv], [2, 'paused', 'operator']);
  await nekas(v, aktor, 'borttaget', { gameId: borttaget });

  // Bara exakt true öppnar.
  for (const [nr, oppna] of [undefined, false, 'true' as unknown as boolean].entries()) {
    const { spel: efter } = await publicera(v, aktor, { gameId: spel.id, oppna, expectedRevision: nr + 2 });
    assert.deepEqual([efter.lage, efter.revision], ['draft', nr + 3], String(oppna));
  }
});

// Öppna ett nytt spel --------------------------------------------------------------------------------------------

const PAUSER = ['operator', 'scout', 'erasure'] as const;
/** De två som får öppna, var och en i sitt eget bolag. */
const EGNA = [['aAdmin', undefined, A], ['scout', 'utvecklare', SCOUT]] as const;
const nyttUtkast = async (v: Varld, aktor: Aktor, operatorId: string): Promise<string> =>
  (await skriver(v, (tx) => skapaSpel(tx, aktor, skapande({ operatorId })))).spel.id;
/** Sätter läget med ren SQL, som ägaren. */
const tvinga = (v: Varld, gameId: string, status: 'live' | 'paused', av: string | null = null): Promise<unknown> =>
  v.admin.query('UPDATE publish.games SET status = $2, paused_by = $3 WHERE id = $1', [gameId, status, av]);

test('med oppna öppnas ett utkast: i Scouts bolag av vyn Utvecklare och i det egna av administratören', async (t) => {
  const v = await varld(t);
  for (const [vem, vy, operatorId] of EGNA) {
    const aktor = await v.aktor(vem, vy);
    const gameId = await nyttUtkast(v, aktor, operatorId);
    const antal = (await journalen(v)).length;
    const nyckel = randomUUID();
    const begaran: Andrat = { operatorId, gameId, oppna: true, requestId: nyckel };
    const svar = await publicera(v, aktor, begaran);
    assert.deepEqual([svar.version, svar.upprepad, svar.spel.version, svar.spel.lage, svar.spel.pausadAv, svar.spel.revision], [1, false, 1, 'live', null, 3], vem);
    // Två rader och två revisioner. Raden om läget ser ut som sattLage skriver den.
    const av = vem === 'scout' ? { slag: 'scout', roll: 'admin', vy } : { slag: 'operator' };
    const nya = (await journalen(v)).slice(antal);
    assert.deepEqual(nya.map((rad) => [rad.action, rad.operator_id, rad.subject_id, rad.revision_before, rad.revision_after, rad.request_id]), [
      ['game.published', operatorId, gameId, 1, 2, nyckel], ['game.opened', operatorId, gameId, 2, 3, nyckel],
    ]);
    assert.deepEqual(nya[1]!.detail, { lage: { fran: 'draft', till: 'live' }, pausadAv: { fran: null, till: null }, av });

    // Samma nyckel igen, också när spelet har pausats däremellan.
    const fore = await avtryck(v);
    assert.deepEqual(await publicera(v, aktor, begaran), { ...svar, upprepad: true });
    assert.deepEqual(await avtryck(v), fore);
    await tvinga(v, gameId, 'paused', 'operator');
    assert.deepEqual((await publicera(v, aktor, begaran)).spel.lage, 'paused');
  }
});

test('ett utkast som redan har en version öppnas av nästa publicering, men aldrig av samma nyckel igen', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const gameId = await nyttUtkast(v, aktor, A);
  await publicera(v, aktor, { gameId, requestId });
  const fore = await avtryck(v);
  const igen = await publicera(v, aktor, { gameId, requestId, oppna: true });
  assert.deepEqual([igen.upprepad, igen.spel.lage], [true, 'draft']);
  assert.deepEqual(await avtryck(v), fore);
  const { spel, version } = await publicera(v, aktor, { gameId, oppna: true, expectedRevision: 2 });
  assert.deepEqual([version, spel.version, spel.lage, spel.revision], [2, 2, 'live', 4]);
});

test('ett pausat spel öppnas aldrig av en publicering, vem som än har pausat det', async (t) => {
  const v = await varld(t);
  for (const [vem, vy, operatorId] of EGNA) {
    const aktor = await v.aktor(vem, vy);
    for (const av of PAUSER) {
      const gameId = await nyttUtkast(v, aktor, operatorId);
      await publicera(v, aktor, { operatorId, gameId });
      await tvinga(v, gameId, 'paused', av);
      const antal = (await journalen(v)).length;
      const { spel } = await publicera(v, aktor, { operatorId, gameId, oppna: true, expectedRevision: 2 });
      assert.deepEqual([spel.lage, spel.pausadAv, spel.version, spel.revision], ['paused', av, 2, 3], `${vem}, ${av}`);
      assert.deepEqual((await journalen(v)).slice(antal).map(({ action }) => action), ['game.published'], `${vem}, ${av}`);
    }
  }
});

test('en ny dealer byter raderingens paus, samma dealer behåller den, och en annan paus är orörd', async (t) => {
  const v = await varld(t);
  // Den ena scenen har samma dealer som spelen, den andra en stillbild. Båda har egen bakgrund och eget bord.
  const [samma, annan] = [await egenScen(v, { bolag: [A, SCOUT] }), await egenScen(v, { bolag: [A, SCOUT], dealer: 'stillbild' })];
  const prov = { samma: scenprov({ sceneId: samma.sceneId }), annan: scenprov({ sceneId: annan.sceneId, dealer: 'stillbild' }) };
  for (const [vem, vy, operatorId] of EGNA) {
    const aktor = await v.aktor(vem, vy);
    // Hos Scout publicerar vyn Utvecklare, och vyn Chef öppnar.
    const oppnaren = vem === 'scout' ? await v.aktor(vem, 'chef') : aktor;
    for (const av of PAUSER) {
      const gameId = await nyttUtkast(v, aktor, operatorId);
      await publicera(v, aktor, { operatorId, gameId });
      await tvinga(v, gameId, 'paused', av);
      const byt = async (scen: keyof typeof prov, expectedRevision: number) => {
        const { spel } = await publicera(v, aktor, { operatorId, gameId, scenprov: prov[scen], oppna: true, expectedRevision });
        return [spel.lage, spel.pausadAv, ((await journalen(v)).at(-1)!.detail as { pausadAv?: object }).pausadAv];
      };
      const oppna = (expectedRevision: number) => utfall(() =>
        skriver(v, (tx) => sattLage(tx, oppnaren, { operatorId, gameId, lage: 'live', expectedRevision, requestId: randomUUID() })));
      // Det är dealern som avgör, inte scenen.
      assert.deepEqual(await byt('samma', 2), ['paused', av, undefined], `${vem}, ${av}: samma dealer`);
      if (av === 'erasure') assert.equal(await oppna(3), 'radering_paus', vem);
      // Ingen hade pausat spelet före raderingen. Scouts utvecklare får inte veta det, och då är pausen Scouts.
      const till = vem === 'scout' ? 'scout' : 'operator';
      const [efter, bytet] = av === 'erasure' ? [till, { fran: 'erasure', till }] : [av, undefined];
      assert.deepEqual(await byt('annan', 3), ['paused', efter, bytet], `${vem}, ${av}: ny dealer`);
      // Bolaget häver sin egen paus men aldrig Scouts.
      assert.equal(await oppna(4), efter === 'scout' && vem !== 'scout' ? 'scout_paus' : 'ja', `${vem}, ${av}: öppna`);
    }
  }
});

test('raderingen skriver över en paus, och med en ny dealer gäller den igen: Scouts häver bolaget aldrig', async (t) => {
  const v = await varld(t);
  const [admin, chef] = [await v.aktor('aAdmin'), await v.aktor('scout', 'chef')];
  const annan = await egenScen(v, { bolag: [A], dealer: 'stillbild' });
  const satt = async (gameId: string, aktor: Aktor, lage: 'live' | 'paused'): Promise<string> => {
    const { rows: [rad] } = await v.admin.query<{ revision: number }>('SELECT revision FROM publish.games WHERE id = $1', [gameId]);
    return utfall(() => skriver(v, (tx) => sattLage(tx, aktor, { operatorId: A, gameId, lage, expectedRevision: rad!.revision, requestId: randomUUID() })));
  };
  /** Pausen efter raderingen och en ny dealer. Pausen skrivs som i databasfil 068: utan någon rad i journalen. */
  const raderaOchByt = async (gameId: string, scen: Scenprov): Promise<unknown> => {
    const { rows: [rad] } = await v.admin.query<{ revision: number }>(
      "UPDATE publish.games SET status = 'paused', paused_by = 'erasure', revision = revision + 1 WHERE id = $1 RETURNING revision", [gameId]);
    const { spel } = await publicera(v, admin, { gameId, scenprov: scen, expectedRevision: rad!.revision });
    return [spel.lage, spel.pausadAv];
  };
  const stillbilden = scenprov({ sceneId: annan.sceneId, dealer: 'stillbild' });
  type Steg = [Aktor, 'live' | 'paused'];
  const fallen: [string, Steg[], 'scout' | 'operator'][] = [
    ['ingen paus', [], 'operator'],
    ['bolagets', [[admin, 'paused']], 'operator'],
    ['Scouts', [[chef, 'paused']], 'scout'],
    ['Scouts över bolagets', [[admin, 'paused'], [chef, 'paused']], 'scout'],
    ['Scouts, hävd', [[chef, 'paused'], [chef, 'live']], 'operator'],
  ];
  for (const [vad, stegen, efter] of fallen) {
    const gameId = await nyttUtkast(v, admin, A);
    await publicera(v, admin, { gameId, oppna: true });
    for (const [aktor, lage] of stegen) assert.equal(await satt(gameId, aktor, lage), 'ja', vad);
    // Mer än en sida i journalen sedan pausen.
    await v.admin.query(
      `INSERT INTO identity.journal (operator_id, actor_id, action, subject_kind, subject_id)
       SELECT $1, $2, 'player.blocked', 'player', 'prov-' || nr FROM generate_series(1, 120) AS nr`, [A, ID.konton.aAdmin]);
    assert.deepEqual(await raderaOchByt(gameId, stillbilden), ['paused', efter], vad);
    if (efter === 'scout') {
      assert.equal(await satt(gameId, admin, 'live'), 'scout_paus', vad);
      // En radering till ändrar inte vems pausen är.
      assert.deepEqual(await raderaOchByt(gameId, scenprov()), ['paused', 'scout'], vad);
      assert.equal(await satt(gameId, admin, 'live'), 'scout_paus', vad);
    }
    assert.equal(await satt(gameId, efter === 'scout' ? chef : admin, 'live'), 'ja', vad);
  }
});

test('en ny version av samma scen byter raderingens paus bara när den visar en annan', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const { sceneId } = await egenScen(v, { bolag: [A], dealer: 'stillbild' });
  await nyScenversion(v, sceneId, 2);
  await nyScenversion(v, sceneId, 3, { utanStillbild: true });
  const gameId = await nyttUtkast(v, aktor, A);
  const prov = (sceneVersion: number) => ({ gameId, expectedRevision: sceneVersion, scenprov: scenprov({ sceneId, sceneVersion, dealer: 'stillbild' }) });
  await publicera(v, aktor, prov(1));
  await tvinga(v, gameId, 'paused', 'erasure');
  for (const [sceneVersion, efter] of [[2, 'erasure'], [3, 'operator']] as const) {
    assert.equal((await publicera(v, aktor, prov(sceneVersion))).spel.pausadAv, efter, `version ${sceneVersion}`);
  }
});

test('ett spel som har varit öppet öppnas inte igen av en publicering, och ett borttaget nekas', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const gameId = await nyttUtkast(v, aktor, A);
  const { spel: oppnat } = await publicera(v, aktor, { gameId, oppna: true });
  const pausen = await skriver(v, (tx) => sattLage(tx, aktor, { operatorId: A, gameId, lage: 'paused', expectedRevision: oppnat.revision, requestId }));
  const { spel } = await publicera(v, aktor, { gameId, oppna: true, expectedRevision: pausen.revision });
  assert.deepEqual([spel.lage, spel.pausadAv, spel.version], ['paused', 'operator', 2]);

  // Ett spel som redan är öppet får bara versionen.
  const { spel: live } = await publicera(v, aktor, { oppna: true });
  assert.deepEqual([live.lage, live.revision], ['live', 2]);
  await nekas(v, aktor, 'borttaget', { gameId: borttaget, oppna: true });
});

test('utan rätten att publicera öppnas inget: läsaren och vyn Chef nekas', async (t) => {
  const v = await varld(t);
  const [iA, hosScout] = [await nyttUtkast(v, await v.aktor('aAdmin'), A), await nyttUtkast(v, await v.aktor('scout', 'utvecklare'), SCOUT)];
  await nekas(v, await v.aktor('aLasare'), 'nekad', { gameId: iA, oppna: true });
  const chef = await v.aktor('scout', 'chef');
  await nekas(v, chef, 'nekad', { gameId: iA, oppna: true }, 'chefen i bolag A');
  await nekas(v, chef, 'nekad', { operatorId: SCOUT, gameId: hosScout, oppna: true }, 'chefen i Scouts bolag');
  // En administratör når varken ett annat bolag eller Scouts.
  await nekas(v, await v.aktor('bAdmin'), 'saknas', { gameId: iA, oppna: true });
  await nekas(v, await v.aktor('bAdmin'), 'saknas', { operatorId: SCOUT, gameId: hosScout, oppna: true });
});

test('vyn Utvecklare öppnar aldrig ett annat bolags spel, och svaret säger inget om läget', async (t) => {
  const v = await varld(t);
  const utvecklare = await v.aktor('scout', 'utvecklare');
  for (const [vem, operatorId, sceneId] of [['aAdmin', A, scen1], ['bAdmin', B, scen2]] as const) {
    const admin = await v.aktor(vem);
    const [utkast, medVersion, pausen, live] = [
      await nyttUtkast(v, admin, operatorId), await nyttUtkast(v, admin, operatorId), await nyttUtkast(v, admin, operatorId), await nyttUtkast(v, admin, operatorId),
    ];
    const prov = scenprov({ sceneId });
    for (const gameId of [medVersion, pausen, live]) await publicera(v, admin, { operatorId, gameId, scenprov: prov });
    await tvinga(v, pausen, 'paused', 'operator');
    await tvinga(v, live, 'live');

    const svaren: unknown[] = [];
    const spelen: readonly (readonly [string, number])[] = [[utkast, 1], [medVersion, 2], [pausen, 2], [live, 2], [OKANT, 1], ['x', 1]];
    const fore = await avtryck(v);
    for (const [gameId, expectedRevision] of spelen) {
      const fel = await publicera(v, utvecklare, { operatorId, gameId, scenprov: prov, expectedRevision, oppna: true }).then(() => null, (ett: Error) => ett);
      assert.ok(fel instanceof PubliceringsFel, `${vem}: ${gameId}`);
      svaren.push([fel.name, fel.kod, fel.status, fel.message]);
      for (const lage of ['live', 'paused'] as const) {
        assert.equal(await utfall(() => skriver(v, (tx) => sattLage(tx, utvecklare, { operatorId, gameId, lage, expectedRevision, requestId }))), 'nekad');
      }
    }
    assert.deepEqual(svaren, spelen.map(() => ['PubliceringsFel', 'nekad', 403, 'nekad']), vem);
    assert.deepEqual(await avtryck(v), fore, vem);
    // Utan oppna är publiceringen Scouts som förut, och läget är orört.
    const { spel } = await publicera(v, utvecklare, { operatorId, gameId: utkast, scenprov: prov });
    assert.equal(spel.lage, 'draft');
  }
});

test('ett fel när spelet öppnas lämnar inte heller versionen', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const gameId = await nyttUtkast(v, aktor, A);
  const fore = await avtryck(v);
  await v.admin.query("ALTER TABLE identity.journal ADD CONSTRAINT prov_sparr CHECK (action <> 'game.opened') NOT VALID");
  await assert.rejects(publicera(v, aktor, { gameId, oppna: true }), (fel) => saktDatabasfel(fel).regel === 'prov_sparr');
  assert.deepEqual(await avtryck(v), fore);
});

// Det sparade bordet ---------------------------------------------------------------------------------------------

test('bolagets sparade bord följer med till en ny version av samma scen, tills bolaget väljer ett bord eller en annan scen', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const [egen, annan] = [await egenScen(v, { bolag: [A] }), await egenScen(v, { bolag: [A] })];
  const { rows: [scenens] } = await v.admin.query<{ bord: string }>(
    'SELECT table_design_id AS bord FROM studio.scene_versions WHERE scene_id = $1 AND version = 1', [scen1]);
  const borden = async (gameId: string, version: number): Promise<unknown> => {
    const rad = await versionen(v, gameId, version);
    return [rad.table_design_id, rad.own_table_design_id];
  };
  let revision = 1;
  const nasta = async (andrat: Andrat, vantat: readonly (string | null)[], vad: string): Promise<void> => {
    const { version } = await publicera(v, aktor, { ...andrat, expectedRevision: revision });
    revision += 1;
    assert.deepEqual(await borden(oppet, version), vantat, vad);
  };
  const valt = (tableDesignId: string): Andrat => ({ tableDesignId, scenprov: scenprov({ valtBordsform: 'form-1' }) });
  const spara = () => sparatBord(v, oppet, egen.tableDesignId);

  await spara();
  await nasta({ regelprov: regelprov({ granser: { maxMinor: 10_000 } }) }, [null, egen.tableDesignId], 'en ny gräns');
  await nasta({ regelprov: regelprov({ sprak: 'en' }), backgroundId: egen.backgroundId }, [null, egen.tableDesignId], 'språk och bakgrund');
  await nasta({ scenprov: scenprov({ sceneVersion: 2 }) }, [null, egen.tableDesignId], 'en annan version av scenen');
  await nasta(valt(annan.tableDesignId), [annan.tableDesignId, null], 'ett valt bord');
  await nasta({}, [null, null], 'valet är borta, inte sparat');
  await spara();
  await nasta(valt(scenens!.bord), [scenens!.bord, null], 'scenens eget bord med id');
  await spara();
  await nasta({ scenprov: scenprov({ sceneId: annan.sceneId }) }, [null, null], 'en annan scen');
  await nasta({}, [null, null], 'tillbaka till scenen');

  // Bara det egna spelets nuvarande version räknas.
  await spara();
  assert.deepEqual(await borden(pausat, (await publicera(v, aktor, { gameId: pausat })).version), [null, null], 'ett annat spel');
});

test('det sparade bordet stoppar aldrig samma nyckel, och det ändrar inte kravet på bolagets val', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const egen = await egenScen(v, { bolag: [A] });
  await sparatBord(v, oppet, egen.tableDesignId);
  // Scenens bord visas och är det som prövas. Bordet som är sparat får vara återkallat.
  await aterkalla(v, egen.sceneId);
  const forsta = await publicera(v, aktor, { requestId });
  assert.equal((await versionen(v, oppet, forsta.version)).own_table_design_id, egen.tableDesignId);
  assert.deepEqual(await publicera(v, aktor, { requestId }), { ...forsta, upprepad: true });
  // Ett sparat bord är inget bord som spelet använder, så ett återkallat går inte att välja på nytt.
  await nekas(v, aktor, 'scen_ej_tilldelad', {
    tableDesignId: egen.tableDesignId, scenprov: scenprov({ valtBordsform: 'form-1' }), expectedRevision: 2,
  });
});

// test/storage/database-roles.mjs:481
test('spel skapas och publiceras som tjänstens roll, och ingen av rollerna ändrar eller raderar en version', async (t) => {
  const v = await varld(t);
  const utvecklare = await v.aktor('scout', 'utvecklare');
  for (const roll of ['webb', 'studio'] as const) {
    const pool = v.som(roll);
    const { spel, version } = await transaktion(pool, async (tx) => {
      const nytt = await skapaSpel(tx, utvecklare, skapande({ namn: `Spel som ${roll}` }));
      return publiceraVersion(tx, utvecklare, publicering({ gameId: nytt.spel.id }));
    });
    assert.equal(version, 1);
    const fore = await versionen(v, spel.id, 1);
    for (const sats of [
      "UPDATE publish.game_versions SET language = 'en' WHERE game_id = $1", 'UPDATE publish.game_versions SET max_minor = max_minor WHERE game_id = $1',
      'DELETE FROM publish.game_versions WHERE game_id = $1',
    ]) await assert.rejects(pool.query(sats, [spel.id]), { code: '42501' }, `${roll}: ${sats}`);
    assert.deepEqual(await versionen(v, spel.id, 1), fore);
  }
});

// room-game-config-sql-checks.mjs:123, och 105 vars utkast inte finns längre
test('ett fel vid versionen, pekaren eller journalen lämnar inget av de tre', async () => {
  for (const tabell of ['publish.game_versions', 'publish.games', 'identity.journal']) {
    const fore = await avtryck(delad);
    await delad.admin.query(`ALTER TABLE ${tabell} ADD CONSTRAINT prov_sparr CHECK (false) NOT VALID`);
    try {
      await assert.rejects(publicera(delad, aAdmin), (fel) => {
        assert.equal(saktDatabasfel(fel).regel, 'prov_sparr', tabell);
        return true;
      });
    } finally {
      await delad.admin.query(`ALTER TABLE ${tabell} DROP CONSTRAINT prov_sparr`);
    }
    assert.deepEqual(await avtryck(delad), fore, tabell);
  }
});

// partner-session.test.mjs:665 och partner-admin-workspace.test.mjs:310
test('allt går på en anslutning i ordningen lås, behörighet, skrivning, journal, och Scout står med sin egen identitet', async (t) => {
  const v = await varld(t);
  const utvecklare = await v.aktor('scout', 'utvecklare');
  const { pool, satser, anslutningar } = avlyssnad(v.webb);
  await transaktion(pool, (tx) => publiceraVersion(tx, utvecklare, publicering()));

  assert.equal(anslutningar(), 1);
  assert.deepEqual(satser.flatMap((sql, nr) => (/^\s*(?:BEGIN|COMMIT|ROLLBACK|SAVEPOINT)\b/i.test(sql) ? [nr] : [])), [0, satser.length - 1]);
  const plats = (text: string): number => {
    const nr = satser.findIndex((sql) => sql.includes(text));
    assert.ok(nr >= 0, `${text} saknas`);
    return nr;
  };
  const ordning = [
    'pg_advisory_xact_lock(1, ', 'FROM identity.accounts', 'FROM identity.sessions', 'FROM publish.games', 'INSERT INTO publish.game_versions',
    'UPDATE publish.games', 'INSERT INTO identity.journal',
  ].map(plats);
  assert.deepEqual(ordning, ordning.toSorted((a, b) => a - b));
  // Publiceringen tar själv inget lås efter behörigheten.
  assert.deepEqual(satser.slice(plats('FROM publish.games')).filter((sql) => /pg_advisory|FOR (?:NO KEY )?(?:UPDATE|SHARE)/.test(sql)), []);
  // Formerna kommer i beviset, aldrig ur bordens egen tabell.
  assert.deepEqual(satser.filter((sql) => /studio\.(?:table_designs|backgrounds)/.test(sql)), []);

  assert.equal((await versionen(v, oppet, 3)).published_by, ID.konton.scout);
  const rad = (await journalen(v)).at(-1)!;
  assert.deepEqual([rad.actor_id, (rad.detail as { av: unknown }).av], [ID.konton.scout, { slag: 'scout', roll: 'admin', vy: 'utvecklare' }]);
});

// partner-session.test.mjs:639, 696, 702 och partner-admin-workspace.test.mjs:343. Samma sak under väntan på låset står
// i samtidigt.test.ts.
test('en behörighet som dras in efter att sidan öppnades ger nej och ingen skrivning', async (t) => {
  const v = await varld(t);
  const admin = await v.aktor('aAdmin');
  const utvecklare = await v.aktor('scout', 'utvecklare');
  const medlem = `UPDATE identity.operator_memberships SET %s WHERE operator_id = '${A}' AND account_id = '${ID.konton.aAdmin}'`;
  const fall: readonly (readonly [kod: string, Aktor, sats: string, tillbaka: string])[] = [
    ['nekad', admin, medlem.replace('%s', "role = 'member'"), medlem.replace('%s', "role = 'admin'")],
    ['saknas', admin, medlem.replace('%s', "status = 'suspended'"), medlem.replace('%s', "status = 'active'")],
    ['saknas', admin, `UPDATE identity.operators SET status = 'suspended' WHERE id = '${A}'`, `UPDATE identity.operators SET status = 'active' WHERE id = '${A}'`],
    ['ej_inloggad', utvecklare, `UPDATE identity.accounts SET role = 'chief' WHERE id = '${ID.konton.scout}'`, 'SELECT 1'],
    ['ej_inloggad', admin, `DELETE FROM identity.sessions WHERE account_id = '${ID.konton.aAdmin}'`, 'SELECT 1'],
  ];
  for (const [kod, aktor, sats, tillbaka] of fall) {
    await v.admin.query(sats);
    await nekas(v, aktor, kod, {}, sats);
    await v.admin.query(tillbaka);
  }
});

// partner-team-api.test.mjs:420
test('läsaren ser publiceringarna men varken vem som publicerade eller resten av journalen', async (t) => {
  const v = await varld(t);
  const [admin, lasare] = [await v.aktor('aAdmin'), await v.aktor('aLasare')];
  await skriver(v, (tx) => skapaSpel(tx, admin, skapande()));
  await publicera(v, admin);
  await publicera(v, admin, { gameId: pausat });
  await publicera(v, await v.aktor('bAdmin'), { operatorId: B, gameId: bOppet, scenprov: scenprov({ sceneId: scen2 }) });

  const { rader } = await laser(v, (tx) => lasJournal(tx, lasare, { operatorId: A, urval: 'publiceringar' }));
  assert.deepEqual(rader.map(({ nr: _nr, vid: _vid, ...resten }) => resten), [pausat, oppet].map((id) => ({
    operatorId: A, aktorId: null, handling: 'game.published', slag: 'game', id, fore: 1, efter: 2, detalj: {},
  })));
  assert.equal(await utfall(() => laser(v, (tx) => lasJournal(tx, lasare, { operatorId: A, urval: 'allt' }))), 'nekad');
});

// partner-table-actions.test.mjs:104
test('ett nytt spel går inte att publicera utanför tilldelningen', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const { spel } = await skriver(v, (tx) => skapaSpel(tx, aktor, skapande()));
  const nytt = { gameId: spel.id };
  // Bolag B har scenen, men inte bolag A.
  await nekas(v, aktor, 'scen_ej_tilldelad', { ...nytt, scenprov: scenprov({ sceneId: scen2 }) });
  await nekas(v, aktor, 'scen_ej_tilldelad', { ...nytt, scenprov: scenprov({ sceneId: OKANT }) }, 'en okänd scen');

  // Scenen fanns när sidan öppnades och togs tillbaka före trycket.
  await aterkalla(v, scen1);
  await nekas(v, aktor, 'scen_ej_tilldelad', nytt, 'återkallad efter att sidan öppnades');
  await v.admin.query('UPDATE publish.operator_scenes SET revoked_at = NULL WHERE operator_id = $1', [A]);
  assert.equal((await publicera(v, aktor, nytt)).version, 1);
});

// partner-table-actions.test.mjs:142
test('ett enda nekat fält lämnar allt orört, också det som gick att ändra', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const utanfor = await egenScen(v, { bolag: [B] });
  const nyGrans = { regelprov: regelprov({ sprak: 'en', granser: { maxMinor: 10_000 } }) };
  await nekas(v, aktor, 'scen_ej_tilldelad', { ...nyGrans, backgroundId: utanfor.backgroundId });
  await nekas(v, aktor, 'ogiltigt', { regelprov: regelprov({ sprak: 'de' as 'sv', granser: { maxMinor: 10_000 } }) });
  await publicera(v, aktor, nyGrans);
  const { language, max_minor } = await versionen(v, oppet, 3);
  assert.deepEqual([language, max_minor], ['en', 10_000]);
});

test('ett spel vars nuvarande version använder en återkallad scen får nya versioner, men bara det spelet', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const annan = await egenScen(v, { bolag: [A] });
  await aterkalla(v, scen1);
  // Spelet använder scenens andra version. Den första har en annan bakgrund.
  const nyGrans = { regelprov: regelprov({ sprak: 'en', granser: { maxMinor: 10_000 } }) };
  await nekas(v, aktor, 'scen_ej_tilldelad', nyGrans, 'scenens första version');
  assert.equal((await publicera(v, aktor, { ...nyGrans, scenprov: scenprov({ sceneVersion: 2 }) })).version, 3);
  const { scene_id, language, max_minor } = await versionen(v, oppet, 3);
  assert.deepEqual([scene_id, language, max_minor], [scen1, 'en', 10_000]);

  // Spelet byter scen. Den gamla finns kvar i en äldre version, och den räknas inte.
  await publicera(v, aktor, { expectedRevision: 2, scenprov: scenprov({ sceneId: annan.sceneId }) });
  await nekas(v, aktor, 'scen_ej_tilldelad', { expectedRevision: 3 }, 'bara en äldre version');
  // Ett utkast har ingen version alls.
  const { spel } = await skriver(v, (tx) => skapaSpel(tx, aktor, skapande()));
  await nekas(v, aktor, 'scen_ej_tilldelad', { gameId: spel.id }, 'ett nytt spel');
  // Dealern, bakgrunden och bordet finns alla i den andra scenen, men den återkallade går ändå inte att välja.
  await nekas(v, aktor, 'scen_ej_tilldelad', { ...valUr(annan), gameId: spel.id }, 'scenen själv');
});

test('bakgrund och bord väljs var för sig ur varje tilldelad scen, och null sparas som tomt', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const egen = await egenScen(v, { bolag: [A] });
  const [bakgrund, bord] = [{ backgroundId: egen.backgroundId }, { tableDesignId: egen.tableDesignId, scenprov: scenprov({ valtBordsform: 'form-1' }) }];
  const fall: readonly (readonly [Andrat, readonly [string | null, string | null]])[] = [
    [{}, [null, null]],
    [bakgrund, [egen.backgroundId, null]],
    [bord, [null, egen.tableDesignId]],
    [{ ...bakgrund, ...bord }, [egen.backgroundId, egen.tableDesignId]],
    // Tillbaka till scenens egna.
    [{}, [null, null]],
  ];
  for (const [nr, [andrat, sparat]] of fall.entries()) {
    const { version } = await publicera(v, aktor, { ...andrat, expectedRevision: nr + 1 });
    const { background_id, table_design_id } = await versionen(v, oppet, version);
    assert.deepEqual([background_id, table_design_id], sparat, `fall ${nr + 1}`);
  }
});

test('ett val utanför tilldelningen, eller bara i en återkallad scen, nekas var för sig', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const [tillaten, utanfor, tillbaka] = [await egenScen(v, { bolag: [A] }), await egenScen(v, { bolag: [B] }), await egenScen(v, { bolag: [A] })];
  await aterkalla(v, tillbaka.sceneId);
  const bakgrund = (id: unknown): Andrat => ({ backgroundId: id as string });
  const bord = (id: unknown): Andrat => ({ tableDesignId: id as string, scenprov: scenprov({ valtBordsform: 'form-1' }) });
  const fall: Readonly<Record<string, Andrat>> = {
    'en annans bakgrund': bakgrund(utanfor.backgroundId), 'en annans bord': bord(utanfor.tableDesignId),
    'en återkallad bakgrund': bakgrund(tillbaka.backgroundId), 'ett återkallat bord': bord(tillbaka.tableDesignId),
    'en okänd bakgrund': bakgrund(OKANT), 'ett okänt bord': bord(OKANT),
    'ett bord som bakgrund': bakgrund(tillaten.tableDesignId), 'en bakgrund som bord': bord(tillaten.backgroundId),
    // Bara null är scenens egen. Allt annat som inte är ett id svarar som ett okänt id.
    'en bakgrund med fel form': bakgrund('x'), 'ett bord med fel form': bord('x'),
    'en bakgrund som saknas': bakgrund(undefined), 'ett bord som saknas': bord(undefined),
    'rätt bakgrund och fel bord': { ...bakgrund(tillaten.backgroundId), ...bord(utanfor.tableDesignId) },
    'fel bakgrund och rätt bord': { ...bakgrund(utanfor.backgroundId), ...bord(tillaten.tableDesignId) },
  };
  for (const [vad, andrat] of Object.entries(fall)) await nekas(v, aktor, 'scen_ej_tilldelad', andrat, vad);
  await publicera(v, aktor, { ...bakgrund(tillaten.backgroundId), ...bord(tillaten.tableDesignId) });
});

/** Båda valen ur en scen. Bordets form är scenens. */
const valUr = (scen: { backgroundId: string; tableDesignId: string }, sceneId = scen1): Andrat => ({
  backgroundId: scen.backgroundId, tableDesignId: scen.tableDesignId, scenprov: scenprov({ sceneId, valtBordsform: 'form-1' }),
});

test('ett spel behåller en bakgrund och ett bord som det redan använder, också när scenen är återkallad', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const egen = await egenScen(v, { bolag: [A] });
  const engelska = { regelprov: regelprov({ sprak: 'en' }) };
  // I det ena spelet står valet i kolumnerna, i det andra är det scenens eget.
  await publicera(v, aktor, valUr(egen));
  await publicera(v, aktor, { gameId: pausat, scenprov: scenprov({ sceneId: egen.sceneId }) });
  await aterkalla(v, egen.sceneId);
  await publicera(v, aktor, { ...valUr(egen), ...engelska, expectedRevision: 2 });
  await publicera(v, aktor, { ...valUr(egen, egen.sceneId), ...engelska, gameId: pausat, expectedRevision: 2 });
  // Valet följer med till en annan scen.
  await publicera(v, aktor, { ...valUr(egen), gameId: pausat, expectedRevision: 3 });

  // Bara den nuvarande versionen räknas.
  await publicera(v, aktor, { expectedRevision: 3 });
  const { backgroundId, ...bord } = valUr(egen);
  await nekas(v, aktor, 'scen_ej_tilldelad', { backgroundId: backgroundId!, expectedRevision: 4 }, 'bakgrunden i en äldre version');
  await nekas(v, aktor, 'scen_ej_tilldelad', { ...bord, expectedRevision: 4 }, 'bordet i en äldre version');
});

test('scenens egen bakgrund och eget bord räknas inte som använda när spelet har valt andra', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const [egen, annan] = [await egenScen(v, { bolag: [A] }), await egenScen(v, { bolag: [A] })];
  const nu = valUr(annan, egen.sceneId);
  await publicera(v, aktor, nu);
  await aterkalla(v, egen.sceneId);
  await nekas(v, aktor, 'scen_ej_tilldelad', { ...nu, backgroundId: egen.backgroundId, expectedRevision: 2 }, 'bakgrunden');
  await nekas(v, aktor, 'scen_ej_tilldelad', { ...nu, tableDesignId: egen.tableDesignId, expectedRevision: 2 }, 'bordet');
  // null är samma bakgrund och samma bord, så svaret är detsamma.
  await nekas(v, aktor, 'scen_ej_tilldelad', { ...nu, backgroundId: null, expectedRevision: 2 }, 'scenens egen bakgrund som null');
  await nekas(v, aktor, 'scen_ej_tilldelad', {
    ...nu, tableDesignId: null, scenprov: scenprov({ sceneId: egen.sceneId }), expectedRevision: 2,
  }, 'scenens eget bord som null');
  await publicera(v, aktor, { ...nu, expectedRevision: 2 });
  // I en scen som bolaget har är null alltid fritt.
  await lamnaTillbaka(v, egen.sceneId);
  await publicera(v, aktor, { scenprov: scenprov({ sceneId: egen.sceneId }), expectedRevision: 3 });
});

test('en ny version av en återkallad scen ger inget nytt: dealern, bakgrunden och bordet prövas var för sig', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const [annan, utanfor] = [await egenScen(v, { bolag: [A] }), await egenScen(v)];
  await aterkalla(v, scen1);
  await nyScenversion(v, scen1, 3, { dealerUr: scen2 });
  await nyScenversion(v, scen1, 4, { backgroundId: utanfor.backgroundId });
  await nyScenversion(v, scen1, 5, { tableDesignId: utanfor.tableDesignId });
  await nyScenversion(v, scen1, 6);
  const scenversion = (sceneVersion: number, expectedRevision = 1): Andrat =>
    ({ gameId: pausat, scenprov: scenprov({ sceneVersion }), expectedRevision });
  await nekas(v, aktor, 'scen_ej_tilldelad', scenversion(3), 'en ny dealer');
  await nekas(v, aktor, 'scen_ej_tilldelad', scenversion(4), 'en ny bakgrund');
  await nekas(v, aktor, 'scen_ej_tilldelad', scenversion(5), 'ett nytt bord');
  // Samma innehåll i en senare version är inget nytt val.
  await publicera(v, aktor, scenversion(6));

  // Dealern räknas som bakgrunden och bordet: den går när den också finns i en scen som bolaget har.
  await nyScenversion(v, annan.sceneId, 2, { dealerUr: scen2 });
  await publicera(v, aktor, scenversion(3, 2));
  await aterkalla(v, annan.sceneId);
  await publicera(v, aktor, scenversion(3, 3));
  await nekas(v, aktor, 'scen_ej_tilldelad', scenversion(6, 4), 'dealern i en äldre version');

  // Med tilldelningen tillbaka är allt i scenen fritt igen.
  await lamnaTillbaka(v, scen1);
  for (const [nr, version] of [4, 5, 6].entries()) await publicera(v, aktor, scenversion(version, 4 + nr));
});

// presentation-room-api.mjs:75
test('en avvecklad scen stoppar nya val precis som en återkallad', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const [egen, annan] = [await egenScen(v, { bolag: [A] }), await egenScen(v, { bolag: [A] })];
  const { spel } = await skriver(v, (tx) => skapaSpel(tx, aktor, skapande()));
  await publicera(v, aktor, { scenprov: scenprov({ sceneId: egen.sceneId }) });
  await sattStatus(v, egen.sceneId, 'retired');

  const iScenen: Andrat = { scenprov: scenprov({ sceneId: egen.sceneId }) };
  const { backgroundId, ...bord } = valUr(egen);
  await nekas(v, aktor, 'scen_ej_tilldelad', { ...iScenen, gameId: spel.id }, 'ett nytt spel');
  await nekas(v, aktor, 'scen_ej_tilldelad', { ...iScenen, gameId: pausat }, 'ett spel med en annan scen');
  await nekas(v, aktor, 'scen_ej_tilldelad', { backgroundId: backgroundId!, gameId: pausat }, 'bakgrunden');
  await nekas(v, aktor, 'scen_ej_tilldelad', { ...bord, gameId: pausat }, 'bordet');

  // Spelet som redan använder scenen får ny gräns, men ingen ny bakgrund ur den.
  await publicera(v, aktor, { ...iScenen, regelprov: regelprov({ granser: { maxMinor: 10_000 } }), expectedRevision: 2 });
  await nyScenversion(v, egen.sceneId, 2, { backgroundId: (await egenScen(v)).backgroundId });
  await nekas(v, aktor, 'scen_ej_tilldelad', { scenprov: scenprov({ sceneId: egen.sceneId, sceneVersion: 2 }), expectedRevision: 3 }, 'en ny version');
  // De andra scenerna rörs inte, och en scen som blir aktiv igen går att välja.
  await publicera(v, aktor, { ...valUr(annan), gameId: pausat });
  await sattStatus(v, egen.sceneId, 'active');
  await publicera(v, aktor, { ...iScenen, gameId: spel.id });
});

test('en filmscen och en stillbildsscen går att publicera, men bara i bolaget som har dem', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  for (const [nr, dealer] of (['film', 'stillbild'] as const).entries()) {
    const [{ sceneId }, utanfor] = [await egenScen(v, { bolag: [A], dealer }), await egenScen(v, { bolag: [B], dealer })];
    const expectedRevision = nr + 1;
    await nekas(v, aktor, 'scen_ej_tilldelad', { scenprov: scenprov({ sceneId: utanfor.sceneId, dealer }), expectedRevision }, dealer);
    const { version } = await publicera(v, aktor, { scenprov: scenprov({ sceneId, dealer }), expectedRevision });
    assert.equal((await versionen(v, oppet, version)).scene_id, sceneId, dealer);
  }
});

test('en återkallad filmscen: spelet behåller filmdealern, men en ny version ger ingen ny', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const [egen, annan] = [await egenScen(v, { bolag: [A], dealer: 'film' }), await egenScen(v, { bolag: [A], dealer: 'film' })];
  const scenversion = (sceneVersion: number, expectedRevision: number): Andrat =>
    ({ scenprov: scenprov({ sceneId: egen.sceneId, sceneVersion, dealer: 'film' }), expectedRevision });
  await publicera(v, aktor, scenversion(1, 1));
  for (const { sceneId } of [egen, annan]) await aterkalla(v, sceneId);
  await nyScenversion(v, egen.sceneId, 2, { dealerUr: annan.sceneId });
  await nyScenversion(v, egen.sceneId, 3);
  await nekas(v, aktor, 'scen_ej_tilldelad', scenversion(2, 2), 'en annan filmdealer');
  await publicera(v, aktor, scenversion(3, 2));
  await nekas(v, aktor, 'scen_ej_tilldelad', { ...scenversion(3, 1), gameId: pausat }, 'ett spel med en annan scen');

  // Filmdealern går när den också finns i en scen som bolaget har.
  await lamnaTillbaka(v, annan.sceneId);
  await publicera(v, aktor, scenversion(2, 3));
});

test('en återkallad stillbildsscen: scenen står för dealern, så samma scen går men ingen annan och ingen docka', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const [egen, annan] = [await egenScen(v, { bolag: [A], dealer: 'stillbild' }), await egenScen(v, { bolag: [A], dealer: 'stillbild' })];
  const stillbild = (sceneId: string, sceneVersion: number, expectedRevision: number): Andrat =>
    ({ scenprov: scenprov({ sceneId, sceneVersion, dealer: 'stillbild' }), expectedRevision });
  await publicera(v, aktor, stillbild(egen.sceneId, 1, 1));
  for (const sceneId of [egen.sceneId, annan.sceneId, scen1]) await aterkalla(v, sceneId);
  await nyScenversion(v, egen.sceneId, 2);
  await nyScenversion(v, egen.sceneId, 3, { dealerUr: scen2 });
  await nyScenversion(v, scen1, 3, { dealerUr: egen.sceneId });
  await nekas(v, aktor, 'scen_ej_tilldelad', stillbild(annan.sceneId, 1, 2), 'en annan stillbildsscen');
  await publicera(v, aktor, stillbild(egen.sceneId, 2, 2));
  await nekas(v, aktor, 'scen_ej_tilldelad', {
    scenprov: scenprov({ sceneId: egen.sceneId, sceneVersion: 3 }), expectedRevision: 3,
  }, 'en docka i stället för stillbilden');

  await lamnaTillbaka(v, annan.sceneId);
  // Stillbilden i en annan scen gör inte den här fri.
  await nekas(v, aktor, 'scen_ej_tilldelad', { ...stillbild(scen1, 3, 1), gameId: pausat }, 'en stillbild i stället för dockan');
  await publicera(v, aktor, stillbild(annan.sceneId, 1, 3));
});

test('bara en dealer som är ready är ett nytt val, men spelet som redan visar den får nya versioner', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const { spel } = await skriver(v, (tx) => skapaSpel(tx, aktor, skapande()));
  let expectedRevision = 1;
  let rummet: Andrat = {};
  for (const dealer of ['docka', 'film'] as const) {
    const egen = await egenScen(v, { bolag: [A], dealer });
    const scen = { scenprov: scenprov({ sceneId: egen.sceneId, dealer }) };
    await publicera(v, aktor, { ...scen, expectedRevision: expectedRevision++ });
    for (const status of ['draft', 'retired']) {
      await v.admin.query(
        `UPDATE studio.dealers d SET status = $2 FROM studio.scene_versions s
         WHERE s.scene_id = $1 AND d.id = coalesce(s.dealer_id, s.film_dealer_id)`,
        [egen.sceneId, status],
      );
      await nekas(v, aktor, 'scen_ej_tilldelad', { ...scen, gameId: spel.id }, `${dealer} som är ${status}`);
      await publicera(v, aktor, { ...scen, expectedRevision: expectedRevision++ });
    }
    rummet = { backgroundId: egen.backgroundId, tableDesignId: egen.tableDesignId };
  }
  // En stillbild har ingen dealer och går alltid. Rummet ur en scen vars dealer inte är klar är fortfarande ett val.
  const { sceneId } = await egenScen(v, { bolag: [A], dealer: 'stillbild' });
  await publicera(v, aktor, { ...rummet, gameId: spel.id, scenprov: scenprov({ sceneId, dealer: 'stillbild', valtBordsform: 'form-1' }) });
});

test('beviset ska säga samma dealerslag som scenens rad, åt alla håll', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const { tableDesignId } = await egenScen(v, { bolag: [A], bordsform: 'form-2' });
  const slagen = ['docka', 'film', 'stillbild'] as const;
  for (const slag of slagen) {
    const { sceneId } = await egenScen(v, { bolag: [A], dealer: slag });
    for (const dealer of slagen.filter((ett) => ett !== slag)) {
      await nekas(v, aktor, 'ogiltigt', { scenprov: scenprov({ sceneId, dealer }) }, `${slag} som ${dealer}`);
      if (slag !== 'film') continue;
      // Annars går kravet på bordets form att komma förbi.
      await nekas(v, aktor, 'ogiltigt', { tableDesignId, scenprov: scenprov({ sceneId, dealer, valtBordsform: 'form-2' }) }, `film som ${dealer}, annan form`);
    }
  }
});

test('bordets form: formen och valet hör ihop, och en filmad dealer behöver samma form', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const { tableDesignId } = await egenScen(v, { bolag: [A], bordsform: 'form-2' });
  const { sceneId: film } = await egenScen(v, { bolag: [A], dealer: 'film' });
  const { sceneId: filmForm2 } = await egenScen(v, { bolag: [A], dealer: 'film', bordsform: 'form-2' });
  const { sceneId: stillbild } = await egenScen(v, { bolag: [A], dealer: 'stillbild' });
  await nekas(v, aktor, 'ogiltigt', { tableDesignId }, 'ett valt bord utan form');
  await nekas(v, aktor, 'ogiltigt', { scenprov: scenprov({ valtBordsform: 'form-1' }) }, 'en form utan valt bord');
  await nekas(v, aktor, 'ogiltigt', { tableDesignId, scenprov: scenprov({ sceneId: film, dealer: 'film', valtBordsform: 'form-2' }) }, 'film med en annan form');

  const gar: readonly Andrat[] = [
    { tableDesignId, scenprov: scenprov({ sceneId: filmForm2, dealer: 'film', bordsform: 'form-2', valtBordsform: 'form-2' }) },
    { tableDesignId, scenprov: scenprov({ dealer: 'docka', valtBordsform: 'form-2' }) },
    { tableDesignId, scenprov: scenprov({ sceneId: stillbild, dealer: 'stillbild', valtBordsform: 'form-2' }) },
    { scenprov: scenprov({ sceneId: film, dealer: 'film' }) },
  ];
  for (const [nr, andrat] of gar.entries()) assert.equal((await publicera(v, aktor, { ...andrat, expectedRevision: nr + 1 })).version, nr + 3);
});

// room-game-config-sql-checks.mjs:110
test('en scen som inte är godkänd, är spärrad eller saknar versionen publiceras aldrig', async (t) => {
  const inte: Readonly<Record<string, Partial<Record<keyof Scenprov, unknown>>>> = {
    'inte godkänd': { godkand: false }, 'nästan godkänd': { godkand: 'true' }, 'utan svar': { godkand: undefined }, 'spärrad': { rattighet: 'blocked' },
    'en okänd version': { sceneVersion: 9 },
  };
  for (const [vad, andrat] of Object.entries(inte)) await nej('scen_ej_godkand', { scenprov: scenprov(andrat as Partial<Scenprov>) }, vad);

  const felForm: readonly Partial<Record<keyof Scenprov, unknown>>[] = [
    { sceneId: 'x' }, { sceneId: undefined }, { sceneVersion: 0 }, { sceneVersion: 1.5 }, { sceneVersion: '1' }, { sceneVersion: 2 ** 31 },
    { rattighet: 'ok' }, { rattighet: undefined }, { dealer: 'robot' }, { dealer: undefined }, { bordsform: '' }, { bordsform: null },
    { valtBordsform: '' }, { valtBordsform: undefined },
  ];
  for (const andrat of felForm) await nej('ogiltigt', { scenprov: scenprov(andrat as Partial<Scenprov>) }, JSON.stringify(andrat));
  for (const inget of [undefined, null, {}, 'scen']) await nej('ogiltigt', { scenprov: inget as unknown as Scenprov }, String(inget));

  // Allt går på demokrediter, så en rättighet som inte är klarlagd stoppar inte.
  const v = await varld(t);
  assert.equal((await publicera(v, await v.aktor('aAdmin'), { scenprov: scenprov({ rattighet: 'unclear' }) })).version, 3);
});

test('utan ett helt Regelprov publiceras inget, och varje tal prövas för sig', async (t) => {
  for (const inget of [undefined, null, {}, 'regler', { ...regelprov(), granser: undefined }, { ...regelprov(), tider: null }]) {
    await nej('ogiltigt', { regelprov: inget as unknown as Regelprov }, JSON.stringify(inget));
  }
  // Ett påhittat bevis stoppas redan av typen.
  // @ts-expect-error märket saknas, och det sätts bara av provaRegler
  const pahittat: Regelprov = { spel: 'blackjack', sprak: 'sv', granser: regelprov().granser, tider: regelprov().tider };
  assert.equal(pahittat.spel, 'blackjack');
  await nej('ogiltigt', { regelprov: { ...regelprov(), spel: 'roulette' } as unknown as Regelprov }, 'en annan speltyp');
  for (const sprak of ['de', '', undefined]) await nej('ogiltigt', { regelprov: { ...regelprov(), sprak } as unknown as Regelprov }, `språket ${sprak}`);

  const fler = (antal: number): number[] => Array.from({ length: antal }, () => 100);
  const halt = [100, 0, 500];
  delete halt[1];
  const granser: Readonly<Record<string, Partial<Record<keyof Granser, unknown>>>> = {
    'tomt förval': { forval: '' }, 'stor bokstav': { forval: 'Casual' }, 'siffra först': { forval: '1a' }, 'för långt förval': { forval: 'a'.repeat(41) },
    'radslut i förvalet': { forval: 'casual\n' }, 'inget förval': { forval: undefined },
    'minst är noll': { minMinor: 0 }, 'minst är negativt': { minMinor: -100 }, 'minst är inte hela kronor': { minMinor: 150, markerMinor: [200] },
    'minst är text': { minMinor: '100' }, 'minst är inget tal': { minMinor: Number.NaN }, 'minst är ett bråk': { minMinor: 100.5 },
    'högst är under minst': { minMinor: 500, maxMinor: 400, markerMinor: [500] }, 'högst är inte hela kronor': { maxMinor: 50_050 },
    'högst är för stort': { maxMinor: 2 ** 53 + 200 }, 'högst är oändligt': { maxMinor: Number.POSITIVE_INFINITY },
    'sidoinsatsen är noll': { sidoMaxMinor: 0 }, 'sidoinsatsen är inte hela kronor': { sidoMaxMinor: 5_050 },
    'påfyllningen är negativ': { pafyllningMinor: -100 }, 'påfyllningen är inte hela kronor': { pafyllningMinor: 50_010 },
    'inga marker': { markerMinor: [] }, 'tretton marker': { markerMinor: fler(13) }, 'en marker är inte hela kronor': { markerMinor: [100, 150] },
    'en marker är mindre än minst': { minMinor: 500, markerMinor: [500, 100] }, 'en marker är noll': { markerMinor: [100, 0] },
    'ett hål i markerna': { markerMinor: halt }, 'marker som text': { markerMinor: '100' }, 'en marker som text': { markerMinor: ['100'] },
  };
  for (const [vad, andrat] of Object.entries(granser)) await nej('ogiltigt', { regelprov: regelprov({ granser: andrat as Partial<Granser> }) }, vad);

  const tider: readonly Partial<Record<keyof Tider, unknown>>[] = [
    { insatsMs: 0 }, { insatsMs: 600_001 }, { insatsMs: 1.5 }, { beslutMs: 0 }, { beslutMs: 600_001 }, { beslutMs: '1' }, { ledMs: -1 }, { ledMs: 60_001 },
    { kortMs: 0 }, { kortMs: 60_001 }, { kortMs: undefined },
  ];
  for (const andrat of tider) await nej('ogiltigt', { regelprov: regelprov({ tider: andrat as Partial<Tider> }) }, JSON.stringify(andrat));

  // Ytterligheterna går, både här och i databasen.
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  await publicera(v, aktor, { regelprov: regelprov({
    granser: { forval: `a${'-'.repeat(39)}`, minMinor: 100, maxMinor: 100, sidoMaxMinor: 100, pafyllningMinor: 0, markerMinor: fler(12) },
    tider: { insatsMs: 1, beslutMs: 1, ledMs: 0, kortMs: 1 },
  }) });
  const storst = Math.floor(Number.MAX_SAFE_INTEGER / 100) * 100;
  await publicera(v, aktor, { expectedRevision: 2, regelprov: regelprov({
    granser: { maxMinor: storst, sidoMaxMinor: storst, pafyllningMinor: storst, markerMinor: [storst] },
    tider: { insatsMs: 600_000, beslutMs: 600_000, ledMs: 60_000, kortMs: 60_000 },
  }) });
  assert.equal((await versionen(v, oppet, 4)).max_minor, storst);
});

test('ett spel av en annan typ får aldrig blackjackens regler', async (t) => {
  const v = await varld(t);
  const { rows } = await v.admin.query<{ id: string }>(
    `INSERT INTO publish.games (operator_id, kind, name, currency, create_request_id) VALUES ($1, 'roulette', 'Hjulet', 'SEK', $2) RETURNING id`, [A, requestId]);
  await nekas(v, await v.aktor('aAdmin'), 'ogiltigt', { gameId: rows[0]!.id });
});

test('databasen nekar samma belopp en gång till, med ren SQL', async () => {
  const fall: readonly (readonly [Partial<Granser>, regel: string])[] = [
    [{ minMinor: 150, markerMinor: [200] }, 'game_versions_whole'],
    [{ maxMinor: 50_050 }, 'game_versions_whole'],
    [{ sidoMaxMinor: 5_050 }, 'game_versions_whole'],
    [{ pafyllningMinor: 50_010 }, 'game_versions_whole'],
    [{ markerMinor: [100, 150] }, 'game_versions_whole'],
    [{ minMinor: 500, markerMinor: [500, 100] }, 'game_versions_smallest_chip'],
    [{ minMinor: 200 }, 'game_versions_smallest_chip'],
  ];
  for (const [andrat, regel] of fall) {
    const { granser: g } = regelprov({ granser: andrat });
    await nej('ogiltigt', { regelprov: regelprov({ granser: andrat }) }, JSON.stringify(andrat));
    await assert.rejects(delad.webb.query(
      `INSERT INTO publish.game_versions (game_id, version, operator_id, scene_id, scene_version, language, limit_preset, min_minor, max_minor,
         side_max_minor, refill_minor, chips_minor, bet_ms, action_ms, lead_ms, card_ms, request_id, published_by)
       VALUES ($1, 3, $2, $3, 1, 'sv', $4, $5, $6, $7, $8, $9, 1, 1, 1, 1, $10, $11)`,
      [oppet, A, scen1, g.forval, g.minMinor, g.maxMinor, g.sidoMaxMinor, g.pafyllningMinor, g.markerMinor, requestId, ID.konton.aAdmin],
    ), { code: '23514', constraint: regel }, JSON.stringify(andrat));
  }
});

test('samma nyckel med samma innehåll ger den första versionen, också när allt runt om har ändrats', async (t) => {
  const v = await varld(t);
  const aktor = await v.aktor('aAdmin');
  const egen = await egenScen(v, { bolag: [A] });
  const forsta: Andrat = {
    requestId, backgroundId: egen.backgroundId, tableDesignId: egen.tableDesignId, scenprov: scenprov({ valtBordsform: 'form-1' }),
  };
  assert.equal((await publicera(v, aktor, forsta)).version, 3);
  await publicera(v, aktor, { expectedRevision: 2 });
  await aterkalla(v, egen.sceneId);
  await aterkalla(v, scen1);
  const fore = await avtryck(v);

  // Bara innehållet räknas: revisionen har gått vidare, scenen är återkallad och godkännandet är borta.
  const igen = await publicera(v, aktor, {
    ...forsta, requestId: requestId.toUpperCase(), backgroundId: egen.backgroundId.toUpperCase(),
    scenprov: scenprov({ valtBordsform: 'form-1', godkand: false }),
  });
  assert.deepEqual([igen.version, igen.upprepad, igen.spel.version, igen.spel.revision], [3, true, 4, 3]);

  const annat: Readonly<Record<string, Andrat>> = {
    'en annan scen': { scenprov: scenprov({ sceneId: egen.sceneId, valtBordsform: 'form-1' }) },
    'en annan scenversion': { scenprov: scenprov({ sceneVersion: 2, valtBordsform: 'form-1' }) },
    'scenens egen bakgrund': { backgroundId: null },
    'scenens eget bord': { tableDesignId: null },
    'en bakgrund med fel form': { backgroundId: 'x' },
    'ett annat språk': { regelprov: regelprov({ sprak: 'en' }) },
    'ett annat förval': { regelprov: regelprov({ granser: { forval: 'prive' } }) },
    'en annan gräns': { regelprov: regelprov({ granser: { maxMinor: 40_000 } }) },
    'marker i en annan ordning': { regelprov: regelprov({ granser: { markerMinor: [500, 100, 1_000] } }) },
    'en annan tid': { regelprov: regelprov({ tider: { kortMs: 1_501 } }) },
    'inga regler': { regelprov: undefined as unknown as Regelprov },
    'ingen scen': { scenprov: undefined as unknown as Scenprov },
    'ett annat spel': { gameId: pausat },
  };
  for (const [vad, andrat] of Object.entries(annat)) {
    assert.equal(await utfall(() => publicera(v, aktor, { ...forsta, ...andrat })), 'nyckel_anvand', vad);
  }
  // Ett annat bolag får veta att nyckeln är använd och inget mer.
  await assert.rejects(publicera(v, await v.aktor('bAdmin'), { ...forsta, operatorId: B, gameId: bOppet }),
    { name: 'PubliceringsFel', kod: 'nyckel_anvand', status: 409, message: 'nyckel_anvand' });
  assert.deepEqual(await avtryck(v), fore, 'inget är skrivet');
});

test('revisionen prövas före innehållet, och en nyckel med fel form nekas', async () => {
  for (const expectedRevision of [0, 2, 99, undefined as unknown as number]) await nej('inaktuell', { expectedRevision }, String(expectedRevision));
  await nej('inaktuell', { expectedRevision: 2, regelprov: regelprov({ granser: { minMinor: 0 } }) });
  for (const nyckel of ['x', '', undefined as unknown as string]) await nej('ogiltigt', { requestId: nyckel }, `nyckeln ${nyckel}`);
  for (const gameId of [OKANT, 'x', bOppet]) await nej('saknas', { gameId }, gameId);
});

test('nästa nummer räknas från den högsta versionen, inte från pekaren', async (t) => {
  const v = await varld(t);
  await v.admin.query(
    `INSERT INTO publish.game_versions SELECT (jsonb_populate_record(n, jsonb_build_object('version', 7, 'request_id', $2::uuid))).*
     FROM publish.game_versions n WHERE n.game_id = $1 AND n.version = 2`, [oppet, requestId]);
  const { version, spel } = await publicera(v, await v.aktor('aAdmin'));
  assert.deepEqual([version, spel.version], [8, 8]);
});

// partner-permission-matrix.test.mjs:280
test('behörighetsraderna för att skapa och publicera', () => provaRader(delad, RADER));

test('utan raden i journalen är inget skrivet', async () => provaJournalfel(delad, RADER));
