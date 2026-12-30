// Öppna och pausa: varje ruta i tabellen "Läget", pauserna som bara Scout häver, behörigheten under låset och
// kapplöpningen från samma revision. Behörighetsraderna för hela delen körs här.
import assert from 'node:assert/strict';
import { after, test, type TestContext } from 'node:test';
import type { Aktor } from '@scout/grund-bolag';
import type { Rad, Tx } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import { sattLage } from '../lagring/lage.ts';
import { SPELBART } from '../lagring/spelbart.ts';
import type { Spel } from '../typer.ts';
import { avtryck, iFoljd, journalen, provaJournalfel, provaRader, skriver, utfall, type Varld, vantarPaLas, varld } from './hjalp.ts';
import { RADER } from './rader/lage-och-tilldelning.ts';

const { a: A, b: B } = ID.bolag;
const { oppet, pausat, borttaget, bOppet } = ID.spel;
const OKANT = '00000000-0000-4000-8000-0000000000ff';
const requestId = '00000000-0000-4000-8000-0000000000be';
type Lage = 'live' | 'paused';

// Proven som ändrar bolaget eller medlemmarna får en egen värld. De andra delar den här och rör bara sina egna spel.
const v = await varld({ after } as unknown as TestContext);
const [aAdmin, chef] = [await v.aktor('aAdmin'), await v.aktor('scout')];

const satt = (gameId: string, lage: Lage, expectedRevision: number, operatorId = A) =>
  ({ operatorId, gameId, lage, expectedRevision, requestId });
const spara = (varlden: Varld, aktor: Aktor, begaran: Parameters<typeof sattLage>[2]): Promise<Spel> =>
  skriver(varlden, (tx) => sattLage(tx, aktor, begaran));

/** Ett eget spel i bolag A, inlagt med ren SQL. Utan version är det ett utkast som aldrig har publicerats. */
async function eget(varlden: Varld, u: { version: boolean; lage?: string; pausadAv?: string | null }): Promise<string> {
  const { rows } = await varlden.admin.query<{ id: string }>(
    `INSERT INTO publish.games (operator_id, kind, name, currency, create_request_id)
     VALUES ($1, 'blackjack', 'Eget spel', 'SEK', gen_random_uuid()) RETURNING id`, [A]);
  const { id } = rows[0]!;
  if (u.version) await publicera(varlden, id);
  await varlden.admin.query('UPDATE publish.games SET status = $2, paused_by = $3 WHERE id = $1', [id, u.lage ?? 'draft', u.pausadAv ?? null]);
  return id;
}

/** Lägger in version 1 som en kopia av fixturens och pekar ut den. publiceraVersion hör till en annan del. */
async function publicera(varlden: Varld, gameId: string): Promise<void> {
  await varlden.admin.query(
    `INSERT INTO publish.game_versions (game_id, version, operator_id, scene_id, scene_version, language, limit_preset, min_minor,
       max_minor, side_max_minor, refill_minor, chips_minor, bet_ms, action_ms, lead_ms, card_ms, request_id, published_by)
     SELECT $1::uuid, 1, operator_id, scene_id, scene_version, language, limit_preset, min_minor, max_minor, side_max_minor,
       refill_minor, chips_minor, bet_ms, action_ms, lead_ms, card_ms, gen_random_uuid(), published_by
     FROM publish.game_versions WHERE game_id = $2 AND version = 1`, [gameId, oppet]);
  await varlden.admin.query('UPDATE publish.games SET current_version = 1 WHERE id = $1', [gameId]);
}

/** Spelen som lobbyn visar, med samma villkor som lobbyn. */
const spelbara = async (varlden: Varld): Promise<string[]> => (await varlden.admin.query<{ id: string }>(
  `SELECT g.id FROM publish.games g JOIN identity.operators o ON o.id = g.operator_id WHERE ${SPELBART} ORDER BY g.id`,
)).rows.map(({ id }) => id);

const spelrad = async (varlden: Varld, id: string): Promise<Rad | undefined> =>
  (await varlden.admin.query('SELECT * FROM publish.games WHERE id = $1', [id])).rows[0];

/** Ett nekat anrop ger exakt den koden och lämnar allt orört. */
async function nekas(varlden: Varld, kod: string, aktor: Aktor, begaran: Parameters<typeof sattLage>[2], vad: string): Promise<void> {
  const fore = await avtryck(varlden);
  assert.equal(await utfall(() => spara(varlden, aktor, begaran)), kod, vad);
  assert.deepEqual(await avtryck(varlden), fore, `${vad}: inget ändrat`);
}

// Tabellen -------------------------------------------------------------------------------------------------------

/** samma: ingen ändring. Annars en felkod, eller läget och pausen som det blir. */
const TABELL: readonly (readonly [fran: string, begart: Lage, bolaget: string, scout: string])[] = [
  ['draft utan version', 'live', 'opublicerat', 'opublicerat'],
  ['draft utan version', 'paused', 'opublicerat', 'opublicerat'],
  ['draft', 'live', 'live', 'live'],
  ['draft', 'paused', 'paused operator', 'paused scout'],
  ['live', 'live', 'samma', 'samma'],
  ['live', 'paused', 'paused operator', 'paused scout'],
  ['paused operator', 'live', 'live', 'live'],
  ['paused operator', 'paused', 'samma', 'paused scout'],
  ['paused scout', 'live', 'scout_paus', 'live'],
  ['paused scout', 'paused', 'samma', 'samma'],
  ['paused erasure', 'live', 'radering_paus', 'radering_paus'],
  ['paused erasure', 'paused', 'radering_paus', 'radering_paus'],
  ['removed', 'live', 'borttaget', 'borttaget'],
  ['removed', 'paused', 'borttaget', 'borttaget'],
];

const somText = (spel: Spel): string => [spel.lage, spel.pausadAv].filter(Boolean).join(' ');

for (const [fran, begart, bolaget, scout] of TABELL) {
  for (const [vem, aktor, svar] of [['bolaget', aAdmin, bolaget], ['Scout', chef, scout]] as const) {
    test(`läget: ${fran}, ${vem} begär ${begart}: ${svar}`, async () => {
      const [lage, pausadAv = null] = fran.replace(' utan version', '').split(' ');
      const gameId = lage === 'removed' ? borttaget : await eget(v, { version: !fran.endsWith('utan version'), lage: lage!, pausadAv });

      // Revisionen prövas före läget, så en gammal sida får alltid inaktuell. Ett borttaget spel har inget läge att byta.
      const gammal = lage === 'removed' ? 'borttaget' : 'inaktuell';
      for (const revision of [0, 2]) await nekas(v, gammal, aktor, satt(gameId, begart, revision), `revision ${revision}`);

      const blir = ['samma', 'live', 'paused operator', 'paused scout'];
      if (!blir.includes(svar)) return nekas(v, svar, aktor, satt(gameId, begart, 1), svar);

      const fore = await avtryck(v);
      const antal = (await journalen(v)).length;
      const spel = await spara(v, aktor, satt(gameId, begart, 1));
      if (svar === 'samma') {
        assert.deepEqual([somText(spel), spel.revision], [fran, 1]);
        return assert.deepEqual(await avtryck(v), fore, 'varken ny revision eller journalrad');
      }
      assert.deepEqual([somText(spel), spel.revision], [svar, 2]);
      const rad = await spelrad(v, gameId);
      assert.deepEqual([rad?.status, rad?.paused_by, rad?.revision], [spel.lage, spel.pausadAv, 2]);
      const nya = (await journalen(v)).slice(antal);
      assert.deepEqual(nya.map((en) => [en.action, en.subject_id]), [[begart === 'live' ? 'game.opened' : 'game.paused', gameId]]);
    });
  }
}

test('ett annat ord än live och paused, och en nyckel med fel form, nekas före all SQL', async () => {
  const fore = await avtryck(v);
  for (const lage of ['draft', 'removed', 'pending', 'LIVE', 'toString', '', null, undefined]) {
    assert.equal(await utfall(() => spara(v, aAdmin, satt(oppet, lage as Lage, 1))), 'ogiltigt', String(lage));
  }
  assert.equal(await utfall(() => spara(v, aAdmin, { ...satt(oppet, 'paused', 1), requestId: 'x' })), 'ogiltigt');
  // Transaktionen går att använda efteråt, så inget nådde databasen.
  await skriver(v, async (tx) => {
    assert.equal(await utfall(() => sattLage(tx, aAdmin, satt(oppet, 'removed' as Lage, 1))), 'ogiltigt');
    await tx.query('SELECT 1');
  });
  assert.deepEqual(await avtryck(v), fore);
});

// De gamla proven ------------------------------------------------------------------------------------------------

// partner-table-actions.test.mjs:128. Utkastet finns inte längre: kravet är att ett spel öppnas först med en version.
test('ett spel utan version går inte att öppna, och går att öppna efter publiceringen', async () => {
  const gameId = await eget(v, { version: false });
  await nekas(v, 'opublicerat', aAdmin, satt(gameId, 'live', 1), 'utan version');
  assert.ok(!(await spelbara(v)).includes(gameId));
  await publicera(v, gameId);
  const spel = await spara(v, aAdmin, satt(gameId, 'live', 1));
  assert.deepEqual([spel.lage, spel.version, spel.revision], ['live', 1, 2]);
  assert.ok((await spelbara(v)).includes(gameId));
});

// partner-table-actions.test.mjs:153
test('ett pausat spel lämnar lobbyn och kommer tillbaka när det öppnas', async (t) => {
  const egen = await varld(t);
  const [admin, lasare, annan] = [await egen.aktor('aAdmin'), await egen.aktor('aLasare'), await egen.aktor('bAdmin')];
  const pausa = satt(oppet, 'paused', 1);
  assert.deepEqual(await spelbara(egen), [oppet, bOppet]);
  await nekas(egen, 'nekad', lasare, pausa, 'en läsare');
  await nekas(egen, 'saknas', annan, pausa, 'ett annat bolag');
  await nekas(egen, 'saknas', admin, { ...pausa, gameId: bOppet }, 'ett annat bolags spel');
  await nekas(egen, 'inaktuell', admin, { ...pausa, expectedRevision: 0 }, 'en gammal revision');

  const spel = await spara(egen, admin, pausa);
  assert.deepEqual([spel.lage, spel.pausadAv, spel.version, spel.revision], ['paused', 'operator', 2, 2]);
  assert.deepEqual(await spelbara(egen), [bOppet]);
  await nekas(egen, 'inaktuell', admin, { ...pausa, lage: 'live' }, 'öppna från en gammal sida');

  assert.equal((await spara(egen, admin, satt(oppet, 'live', 2))).revision, 3);
  assert.deepEqual(await spelbara(egen), [oppet, bOppet]);
});

// partner-table-actions.test.mjs:208
test('bolaget häver aldrig Scouts paus, bara sin egen', async () => {
  const gameId = await eget(v, { version: true, lage: 'live' });
  let revision = 1;
  const byt = async (aktor: Aktor, lage: Lage): Promise<Spel['pausadAv']> => {
    const spel = await spara(v, aktor, satt(gameId, lage, revision));
    ({ revision } = spel);
    return spel.pausadAv;
  };
  const stopp = () => nekas(v, 'scout_paus', aAdmin, satt(gameId, 'live', revision), 'Scouts paus');

  assert.equal(await byt(chef, 'paused'), 'scout');
  await stopp();
  // Att pausa det pausade gör inte pausen till bolagets.
  assert.equal(await byt(aAdmin, 'paused'), 'scout');
  await stopp();

  // Bolaget pausar, Scout öppnar och pausar igen: pausen är Scouts.
  await byt(chef, 'live');
  assert.equal(await byt(aAdmin, 'paused'), 'operator');
  await byt(chef, 'live');
  await byt(chef, 'paused');
  await stopp();

  // Scout tar över bolagets paus utan att öppna emellan.
  await byt(chef, 'live');
  await byt(aAdmin, 'paused');
  assert.equal(await byt(chef, 'paused'), 'scout');
  await stopp();

  // Bolagets egen paus öppnar bolaget.
  await byt(chef, 'live');
  await byt(aAdmin, 'paused');
  assert.equal(await byt(aAdmin, 'live'), null);
});

// partner-table-actions.test.mjs:239
test('rollen, medlemskapet och bolaget läses om under låset', async (t) => {
  const egen = await varld(t, { riktig: true });
  const admin = await egen.aktor('aAdmin');
  const medlem = 'UPDATE identity.operator_memberships SET';
  const fall: readonly (readonly [vad: string, kod: string, andra: string, tillbaka: string])[] = [
    ['rollen', 'nekad', `${medlem} role = 'member' WHERE account_id = $1`, `${medlem} role = 'admin' WHERE account_id = $1`],
    ['medlemskapet', 'saknas', `${medlem} status = 'suspended' WHERE account_id = $1`, `${medlem} status = 'active' WHERE account_id = $1`],
    ['bolaget', 'saknas', "UPDATE identity.operators SET status = 'suspended' WHERE id = $1", "UPDATE identity.operators SET status = 'active' WHERE id = $1"],
  ];
  for (const [vad, kod, andra, tillbaka] of fall) {
    const id = vad === 'bolaget' ? A : ID.konton.aAdmin;
    // Ändringen sparas medan pausen väntar på bolagets lås, alltså efter inloggningen och före omläsningen.
    const klient = await egen.admin.connect();
    try {
      await klient.query('BEGIN');
      await klient.query('SELECT pg_advisory_xact_lock(1, hashtext($1))', [A]);
      await klient.query(andra, [id]);
      const svar = utfall(() => spara(egen, admin, satt(oppet, 'paused', 1)));
      await vantarPaLas(egen, 1);
      await klient.query('COMMIT');
      assert.equal(await svar, kod, vad);
    } finally {
      klient.release();
    }
    const rad = await spelrad(egen, oppet);
    assert.deepEqual([rad?.status, rad?.revision], ['live', 1], vad);
    await egen.admin.query(tillbaka, [id]);
  }
  assert.deepEqual(await journalen(egen), []);
  // Utan ändring däremellan går samma paus igenom.
  assert.equal((await spara(egen, admin, satt(oppet, 'paused', 1))).lage, 'paused');
});

// partner-table-actions.test.mjs:271. Flaggan allow.pause finns inte: rätten följer rollen.
test('en roll utan rätt pausar inte och öppnar inte', async () => {
  for (const [vem, aktor] of [['läsaren', await v.aktor('aLasare')], ['utvecklaren', await v.aktor('scout', 'utvecklare')], ['spelaren', await v.aktor('a1')]] as const) {
    await nekas(v, 'nekad', aktor, satt(oppet, 'paused', 1), `${vem} pausar`);
    await nekas(v, 'nekad', aktor, satt(pausat, 'live', 1), `${vem} öppnar`);
  }
});

// room-lifecycle.test.mjs:87
test('en paus och en öppning ändrar bara läget och revisionen, och inget annat spel', async (t) => {
  const egen = await varld(t);
  const scout = await egen.aktor('scout');
  type Avtryck = { spel: readonly Rad[]; journal: readonly Rad[] };
  const fore = (await avtryck(egen)) as Avtryck;
  const medLage = (status: string, paused_by: string | null, revision: number) =>
    fore.spel.map((spel) => (spel.id === oppet ? { ...spel, status, paused_by, revision } : spel));

  await spara(egen, scout, satt(oppet, 'paused', 1));
  const pausad = (await avtryck(egen)) as Avtryck;
  assert.deepEqual({ ...pausad, journal: [] }, { ...fore, spel: medLage('paused', 'scout', 2), journal: [] });
  await spara(egen, scout, satt(oppet, 'live', 2));
  const oppnad = (await avtryck(egen)) as Avtryck;
  assert.deepEqual({ ...oppnad, journal: [] }, { ...fore, spel: medLage('live', null, 3), journal: [] });
});

// room-lifecycle.test.mjs:106
test('journalen namnger spelet, läget och vem som handlade', async (t) => {
  const egen = await varld(t);
  const [admin, scout] = [await egen.aktor('aAdmin'), await egen.aktor('scout')];
  await spara(egen, admin, satt(oppet, 'paused', 1));
  await spara(egen, scout, satt(oppet, 'paused', 2));
  await spara(egen, scout, satt(oppet, 'live', 3));
  const gemensamt = { operator_id: A, subject_kind: 'game', subject_id: oppet, request_id: requestId };
  const [bolaget, chefen] = [{ slag: 'operator' }, { slag: 'scout', roll: scout.slag === 'scout' ? scout.roll : null, vy: 'chef' }];
  assert.deepEqual((await journalen(egen)).map(({ id: _id, at: _at, ...rad }) => rad), [
    {
      ...gemensamt, actor_id: ID.konton.aAdmin, action: 'game.paused', revision_before: 1, revision_after: 2,
      detail: { lage: { fran: 'live', till: 'paused' }, pausadAv: { fran: null, till: 'operator' }, av: bolaget },
    },
    {
      ...gemensamt, actor_id: ID.konton.scout, action: 'game.paused', revision_before: 2, revision_after: 3,
      detail: { lage: { fran: 'paused', till: 'paused' }, pausadAv: { fran: 'operator', till: 'scout' }, av: chefen },
    },
    {
      ...gemensamt, actor_id: ID.konton.scout, action: 'game.opened', revision_before: 3, revision_after: 4,
      detail: { lage: { fran: 'paused', till: 'live' }, pausadAv: { fran: 'scout', till: null }, av: chefen },
    },
  ]);
});

// room-lifecycle.test.mjs:121
test('ett annat bolag och en gammal revision nekas utan att något av bolagen ändras', async () => {
  await nekas(v, 'saknas', chef, satt(oppet, 'paused', 1, B), 'spelet i ett annat bolag');
  await nekas(v, 'saknas', chef, satt(bOppet, 'paused', 1), 'ett annat bolags spel');
  await nekas(v, 'saknas', chef, satt(OKANT, 'paused', 1), 'ett okänt spel');
  await nekas(v, 'saknas', chef, satt('x', 'paused', 1), 'ett spel med fel form på id:t');
  await nekas(v, 'saknas', chef, satt(oppet, 'paused', 1, OKANT), 'ett okänt bolag');
  await nekas(v, 'inaktuell', chef, satt(oppet, 'paused', 99), 'en revision som inte finns');
});

// room-lifecycle.test.mjs:127. Felet i journalen provas för hela delen med provaJournalfel längst ner.
test('ett fel när spelet sparas lämnar varken läge eller journalrad', async (t) => {
  const egen = await varld(t);
  const admin = await egen.aktor('aAdmin');
  const fore = await avtryck(egen);
  await egen.admin.query("ALTER TABLE publish.games ADD CONSTRAINT prov_sparr CHECK (status <> 'paused') NOT VALID");
  await assert.rejects(spara(egen, admin, satt(oppet, 'paused', 1)), /prov_sparr/);
  assert.deepEqual(await avtryck(egen), fore);
});

// room-lifecycle.test.mjs:142. Rutten och ursprunget hör till ytan i etapp 5.
test('en påhittad aktör nekas, också när den är en kopia av en riktig', async () => {
  const pahittad = { slag: 'scout', kontoId: ID.konton.scout, roll: 'admin', vy: 'chef' } as unknown as Aktor;
  for (const [vad, aktor] of [['påhittad', pahittad], ['kopia', { ...chef }], ['kopia med annan vy', { ...aAdmin, slag: 'scout' } as unknown as Aktor]] as const) {
    await nekas(v, 'lagring', aktor, satt(oppet, 'paused', 1), vad);
  }
});

// Samtidigt ------------------------------------------------------------------------------------------------------

test('två som ändrar läget från samma revision: en vinner, och den andra är inaktuell', async (t) => {
  const egen = await varld(t, { riktig: true });
  const [admin, scout] = [await egen.aktor('aAdmin'), await egen.aktor('scout')];
  // Båda i varje par ändrar något, så att den andra hade gått igenom om bara läget prövades.
  type Byte = readonly [aktor: Aktor, lage: Lage, blir: string];
  const par: readonly (readonly [fran: string, pausadAv: string | null, ena: Byte, andra: Byte])[] = [
    ['draft', null, [admin, 'live', 'live'], [admin, 'paused', 'paused operator']],
    ['live', null, [admin, 'paused', 'paused operator'], [scout, 'paused', 'paused scout']],
    ['paused', 'operator', [admin, 'live', 'live'], [scout, 'paused', 'paused scout']],
  ];
  for (const [fran, pausadAv, ena, andra] of par) {
    for (const [forst, sist] of [[ena, andra], [andra, ena]] as const) {
      const vad = `${fran}: ${forst[2]} före ${sist[2]}`;
      const gameId = await eget(egen, { version: true, lage: fran, pausadAv });
      const antal = (await journalen(egen)).length;
      const gor = ([aktor, lage]: Byte) => (tx: Tx) => sattLage(tx, aktor, satt(gameId, lage, 1));
      const svaren = await iFoljd(egen, gor(forst), gor(sist));
      assert.deepEqual(svaren.map(({ kod }) => kod), ['ja', 'inaktuell'], vad);
      const rad = await spelrad(egen, gameId);
      assert.deepEqual([[rad?.status, rad?.paused_by].filter(Boolean).join(' '), rad?.revision], [forst[2], 2], vad);
      assert.equal((await journalen(egen)).length, antal + 1, vad);
    }
  }
});

// Raderna --------------------------------------------------------------------------------------------------------

test('behörighetsraderna för läget och tilldelningen', () => provaRader(v, RADER));

test('utan raden i journalen är inget skrivet', () => provaJournalfel(v, RADER));
