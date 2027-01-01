// Skobeviset ur databasen. Bordet spelar ut en sko mot PostgreSQL, och en annan anslutning läser underlaget och prövar det.
// Skon ligger mitt i en kedja på över 12 000 rader, där nästan alla hör till ett annat bord.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { lasSkounderlag } from '@scout/grund-spelbord';
import { chainRow, GENESIS } from '@scout/grund-spelbord/portar';
import { ID } from '@scout/prov-fixtur';
import { type Skobevissvar, type Skoredovisning, tolkaSkobevissvar } from '../kontrakt/skoredovisning.ts';
import { provaSkobevis } from '../spelbord/index.ts';
import { bordMot, SPELARE } from './bordshjalp.ts';
import { type Databasbas, lagret, laggUtSpel, nyVersion, START } from './databashjalp.ts';
import { egenServer } from './klusterhjalp.ts';

const { ett } = SPELARE;
const ALLA = [0, 1, 2, 3, 4, 5, 6];
const FRAMMANDE = { bord: ID.bord.bOppet, text: 'bara det andra bordet' };

/** Ett annat bord skriver så många rader sist i den gemensamma kedjan, hashade som lagret gör. Svaret är den första radens nummer. */
async function laggFrammande(bas: Databasbas, antal: number): Promise<number> {
  const { rows: [sista] } = await bas.admin.query<{ seq: number; hash: string }>('SELECT seq, hash FROM play.table_audit ORDER BY seq DESC LIMIT 1');
  const forsta = (sista?.seq ?? 0) + 1;
  let fore = sista?.hash ?? GENESIS;
  const rader = Array.from({ length: antal }, (_, index) => {
    const rad = { room: FRAMMANDE.bord, roundId: null, at: START, parent: null, type: 'player.ready' };
    const klar = chainRow(fore, { ...rad, payload: { text: FRAMMANDE.text, nr: index } });
    fore = klar.hash;
    return { seq: forsta + index, ...rad, ...klar };
  });
  await bas.admin.query(
    `INSERT INTO play.table_audit (table_id, seq, at_ms, type, payload, previous_hash, hash)
     SELECT room, seq, at, type, payload, "previousHash", hash
     FROM json_to_recordset($1::json) AS r(room uuid, seq bigint, at bigint, type text, payload text, "previousHash" text, hash text)`,
    [JSON.stringify(rader)],
  );
  return forsta;
}

/** Raden ändras eller stryks förbi utlösaren medan gor körs, och läggs sedan tillbaka som den var. */
async function medRaden<T>(bas: Databasbas, seq: number, hur: 'andrad' | 'struken', gor: () => Promise<T>): Promise<T> {
  const { admin } = bas;
  const { rows: [rad] } = await admin.query<{ text: string }>('SELECT row_to_json(a)::text AS text FROM play.table_audit a WHERE a.seq = $1', [seq]);
  assert.ok(rad, `rad ${seq} finns`);
  await admin.query('ALTER TABLE play.table_audit DISABLE TRIGGER append_only');
  try {
    if (hur === 'andrad') await admin.query(`UPDATE play.table_audit SET payload = '{"andrad":true}' WHERE seq = $1`, [seq]);
    else await admin.query('DELETE FROM play.table_audit WHERE seq = $1', [seq]);
    return await gor();
  } finally {
    await admin.query('DELETE FROM play.table_audit WHERE seq = $1', [seq]);
    await admin.query('INSERT INTO play.table_audit SELECT * FROM json_populate_record(NULL::play.table_audit, $1::json)', [rad.text]);
    await admin.query('ALTER TABLE play.table_audit ENABLE TRIGGER append_only');
  }
}

// Ett enda spel för alla delprov: det tar omkring tio rundor att spela ut en sko.
test('en sko genom databasen, från åtagandet till beviset', async (t) => {
  const bas = await egenServer(t);
  const spel = await laggUtSpel(bas);
  const { bordId } = spel;
  const bord = bordMot(lagret(bas), { start: START, bordId });
  const db = bas.som('spelserver');
  await laggFrammande(bas, 6_000);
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
  const mittI = await laggFrammande(bas, 3);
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

  await t.test('svaret är detsamma när kedjan har växt förbi 10 000 rader, och inget ur det andra bordets rader kommer ut', async () => {
    const { kedja } = await underlaget();
    await laggFrammande(bas, 6_000);
    const { rows: [antal] } = await bas.admin.query<{ rader: number }>('SELECT count(*)::int AS rader FROM play.table_audit');
    assert.ok(antal && antal.rader > 12_000);
    assert.equal(JSON.stringify(await prova()), JSON.stringify(stangd));

    const frammande = kedja.filter((rad) => rad.room === FRAMMANDE.bord);
    assert.deepEqual(frammande.map((rad) => rad.seq), [mittI, mittI + 1, mittI + 2]);
    const text = JSON.stringify(stangd);
    for (const hemligt of [FRAMMANDE.bord, FRAMMANDE.text, ...frammande.map((rad) => rad.hash)]) assert.equal(text.includes(hemligt), false);
  });

  await t.test('en ändrad eller struken rad i skons stycke fäller den, och en utanför ändrar inte svaret', async () => {
    const { kedja } = await underlaget();
    const [fran, till] = [kedja[0]!.seq, kedja.at(-1)!.seq];
    const { proof: _bevis, ...ovrigt } = stangd;
    const falld = { ...ovrigt, status: 'failed', sparning: { status: 'failed', reason: 'audit_invalid' } };
    for (const hur of ['andrad', 'struken'] as const) {
      for (const seq of [mittI, fran + 5, till - 1]) assert.deepEqual(await medRaden(bas, seq, hur, prova), falld, `rad ${seq} ${hur}`);
      // Raderna närmast utanför, och de ytterst i kedjan.
      for (const seq of [1, fran - 1, till + 1, till + 3_000]) assert.deepEqual(await medRaden(bas, seq, hur, prova), stangd, `rad ${seq} ${hur}`);
    }
    // Stryks en yttersta rad flyttar gränsen eller blir stycket kortare än det ska vara. Det är ett hål, aldrig ett bevis.
    for (const seq of [fran, till]) {
      const svar = await medRaden(bas, seq, 'struken', prova);
      assert.ok(svar.status === 'incomplete' || svar.status === 'failed', `rad ${seq}`);
      assert.equal('proof' in svar, false);
    }
    assert.deepEqual(await prova(), stangd, 'raderna är tillbaka');
    assert.equal((await bord.lager.audit.verifyChain()).ok, true);
  });

  // Webben och spelservern rullas ut var för sig, så samma tolk möter svaret från båda.
  await t.test('svaret går oförändrat genom tolken, liksom svaret från en äldre spelserver som inte räckte till', async () => {
    const skor = [{ skoId, commitment: stangd.commitment, oppnad: stangd.oppnad, stangd: stangd.stangd }];
    const { proof: _bevis, ...utan } = stangd;
    const aldre: Skoredovisning = { ...utan, status: 'incomplete', sparning: { status: 'unavailable', reason: 'audit_incomplete' } };
    for (const vald of [stangd, aldre]) {
      const svar: Skobevissvar = { skor, vald };
      assert.deepEqual(tolkaSkobevissvar(JSON.parse(JSON.stringify(svar))), svar);
    }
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
