// Skobeviset ur databasen. Bordet spelar ut en sko mot PostgreSQL, och en annan anslutning läser underlaget och prövar det.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lasSkounderlag } from '@scout/grund-spelbord';
import { ID } from '@scout/prov-fixtur';
import type { Skoredovisning } from '../kontrakt/skoredovisning.ts';
import { provaSkobevis } from '../spelbord/index.ts';
import { bordMot, SPELARE } from './bordshjalp.ts';
import { lagret, laggUtSpel, nyVersion, START } from './databashjalp.ts';
import { egenServer } from './klusterhjalp.ts';

const { ett } = SPELARE;
const ALLA = [0, 1, 2, 3, 4, 5, 6];

// Ett enda spel för alla delprov: det tar omkring tio rundor att spela ut en sko.
test('en sko genom databasen, från åtagandet till beviset', async (t) => {
  const bas = await egenServer(t);
  const spel = await laggUtSpel(bas);
  const { bordId } = spel;
  const bord = bordMot(lagret(bas), { start: START, bordId });
  const db = bas.som('spelserver');
  await bord.anslut(ett, ALLA);
  const skoId = (await lasSkounderlag(db, bordId))?.skor[0]?.shoeId;
  assert.ok(skoId);
  const underlaget = async () => {
    const underlag = await lasSkounderlag(db, bordId, skoId);
    assert.ok(underlag);
    return underlag;
  };
  const prova = async (): Promise<Skoredovisning> => provaSkobevis(await underlaget(), bordId);
  const oppen = await prova();

  await t.test('en öppen sko visar bara sitt åtagande, också när en runda är spelad ur den', async () => {
    const vantat = {
      status: 'open', skoId, commitment: oppen.commitment, oppnad: START, stangd: null, sparning: { status: 'unavailable', reason: 'shoe_open' },
    };
    assert.match(oppen.commitment, /^[a-f0-9]{64}$/);
    assert.deepEqual(oppen, vantat);
    await bord.skicka(ett, 'allSeats', { windowId: (await bord.lage()).windowId, chip: 100 });
    await bord.klar(ett);
    await bord.spelaKlart();
    assert.deepEqual(await prova(), vantat);
    assert.equal((await underlaget()).vald?.proof, null, 'ordningen lämnar aldrig bordets tillstånd medan skon är öppen');
  });

  // Rundan ovan hör till version 1 och resten till version 2. Sju platser kräver 219 kort, så skon byts med många kort kvar.
  assert.equal(await nyVersion(bas, spel), 2);
  while ((await underlaget()).vald?.closedAt === null) {
    await bord.nasta(ett);
    await bord.skicka(ett, 'allSeats', { windowId: (await bord.lage()).windowId, chip: 100 });
    await bord.klar(ett);
    // En dubbling ger precis ett kort till varje hand, och skon tar slut på färre rundor.
    while ((await bord.lage()).round?.phase === 'decisions') await bord.gor(ett, 'double');
    await bord.spelaKlart();
  }
  const stangd = await prova();

  await t.test('en stängd sko är verified, med samma åtagande och varje rundas egen version', async () => {
    const { status, commitment, oppnad, proof, sparning } = stangd;
    assert.deepEqual([status, commitment, oppnad], ['verified', oppen.commitment, oppen.oppnad]);
    const { rows: [rad] } = await bas.admin.query('SELECT proof::text AS bevis FROM play.shoes WHERE id = $1', [skoId]);
    assert.equal(JSON.stringify(proof), rad?.bevis);
    const { rows } = await bas.admin.query('SELECT id, game_version FROM play.rounds WHERE shoe_id = $1 ORDER BY started_at', [skoId]);
    assert.ok(rows.length > 2);
    assert.deepEqual(sparning, {
      status: 'verified',
      references: rows.map(({ id, game_version: configVersion }) => ({ roomId: bordId, shoeId: skoId, roundId: id, configVersion })),
    });
    assert.deepEqual([...new Set(rows.map((r) => r.game_version))], [1, 2]);
    assert.equal((await bord.lager.audit.verifyChain()).ok, true);
  });

  await t.test('ett ändrat bevis är failed och lämnas inte ut, och ett annat bords sko finns inte', async () => {
    assert.equal(await lasSkounderlag(db, ID.bord.bOppet, skoId), null);
    const byt = (bevis: unknown) => bas.admin.query('UPDATE play.shoes SET proof = $2::json WHERE id = $1', [skoId, JSON.stringify(bevis)]);
    await assert.rejects(byt({}), { constraint: 'shoe_closed_once' });
    await bas.admin.query('ALTER TABLE play.shoes DISABLE TRIGGER shoe_closed_once');
    await byt({ ...(stangd.proof as object), commandDraws: [] });
    const { proof: _bevis, ...ovrigt } = stangd;
    assert.deepEqual(await prova(), { ...ovrigt, status: 'failed', sparning: { status: 'failed', reason: 'proof_unverified' } });
    await byt(stangd.proof);
    await bas.admin.query('ALTER TABLE play.shoes ENABLE TRIGGER shoe_closed_once');
    assert.deepEqual(await prova(), stangd);
  });

  await t.test('underlaget och svaret är desamma, tecken för tecken, efter en omstart av databasen', async () => {
    const underlag = JSON.stringify(await underlaget());
    await bas.startaOm();
    assert.equal(JSON.stringify(await underlaget()), underlag);
    assert.equal(JSON.stringify(await prova()), JSON.stringify(stangd));
  });
});
