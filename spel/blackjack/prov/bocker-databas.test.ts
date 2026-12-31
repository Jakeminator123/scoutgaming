// Böckerna efter spelade rundor mot databasen: N21 (varje dragen insats har en avräkning), N22 (Scouts spelare hos ett annat
// bolag), spelarens historik, och att kedjans och klockans rader aldrig är pengar. Belopp är hela ören.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { type Lasbevis, type Lasomfang, transaktion, type Tx } from '@scout/grund-databas';
import { utfardaLasbevis } from '@scout/grund-databas/utfarda';
import { kontrolleraBocker } from '@scout/grund-planbok/bocker';
import { bolagsrapport, pengajournal, spelarhistorik, spelarrundor } from '@scout/grund-planbok/rapport';
import { ledgerKey } from '@scout/grund-planbok/regler';
import type { Bordslager, Klockenhet, Lasplan } from '@scout/grund-spelbord';
import { ID } from '@scout/prov-fixtur';
import type { Valor } from '../kontrakt/lage.ts';
import { type Bordet, bordMot, kvittotal, nekas, SPELARE } from './bordshjalp.ts';
import { allt, type Databasbas, lagret, laggSko, laggUtSpel, pglite, START } from './databashjalp.ts';

/** ett och tva hör till bolag A, scouts till Scout. Alla tre har SEK och 100 000 ören. */
const { ett, tva, tre: scouts } = SPELARE;

/** Det som webben läser, i en skrivskyddad transaktion och med ett bevis för just den rätten. */
const iWebben = <T>(bas: Databasbas, omfang: Lasomfang, ratt: string, las: (tx: Tx, bevis: Lasbevis) => Promise<T>): Promise<T> =>
  transaktion(bas.som('webb'), (tx) => las(tx, utfardaLasbevis(tx, omfang, ratt)), { lage: 'las' });
const egna = <T>(bas: Databasbas, spelarId: string, las: (tx: Tx, bevis: Lasbevis) => Promise<T>): Promise<T> =>
  iWebben(bas, { slag: 'spelare', spelarId }, 'egna_pengar.lasa', las);

// N21 -------------------------------------------------------------------------------------------------------------

/**
 * Dragna insatser utan avräkning i rundor som är avgjorda. kontrolleraBocker läser inte rundans läge, och kan därför inte säga
 * det om bordets senaste runda. Svaret är spelaren och beloppet.
 */
async function utanAvrakning(bas: Databasbas): Promise<readonly unknown[]> {
  const { rows } = await bas.admin.query(
    `SELECT l.player_id AS spelare, -sum(l.amount_minor)::bigint AS dragen
     FROM play.rounds r JOIN play.ledger l ON l.round_id = r.id AND l.amount_minor < 0
     WHERE r.settled_at IS NOT NULL
       AND NOT EXISTS (SELECT FROM play.settlements a WHERE a.round_id = r.id AND a.player_id = l.player_id)
     GROUP BY r.id, l.player_id ORDER BY r.id, l.player_id`,
  );
  return rows;
}
/** Rundans avräkningar, och samma tal räknade ur ledgern. */
async function rundansPengar(bas: Databasbas, rundaId: string): Promise<{ avraknat: unknown[]; bokfort: unknown[] }> {
  const { rows: avraknat } = await bas.admin.query(
    'SELECT player_id AS spelare, staked_minor AS insats, returned_minor AS ater FROM play.settlements WHERE round_id = $1 ORDER BY player_id', [rundaId],
  );
  const { rows: bokfort } = await bas.admin.query(
    `SELECT player_id AS spelare, coalesce(-sum(amount_minor) FILTER (WHERE amount_minor < 0), 0)::bigint AS insats,
       coalesce(sum(amount_minor) FILTER (WHERE amount_minor > 0), 0)::bigint AS ater
     FROM play.ledger WHERE round_id = $1 GROUP BY player_id ORDER BY player_id`, [rundaId],
  );
  return { avraknat, bokfort };
}

/** Båda satsar 1 000 ören, på plats 0 och 1, och får korten i den ordning de dras: tva, ett, dealern, tva, ett, dealerns dolda. */
async function delaUt(bas: Databasbas, bord: Bordet, bordId: string, kort: readonly Valor[]): Promise<string> {
  await bord.satsa(ett, 0, 1000);
  await bord.satsa(tva, 1, 1000);
  await laggSko(bas, bordId, kort);
  await bord.klar(ett);
  await bord.klar(tva);
  const { phase, roundId } = await bord.lage();
  assert.equal(phase, 'round');
  return roundId!;
}

type Runda = { namn: string; kort: readonly Valor[]; spela?: (bord: Bordet) => Promise<unknown>; ett: readonly [number, number]; tva: readonly [number, number] };
/** Insats och åter för var och en. En förlust ger ingen rad i ledgern, så där är avräkningen det enda som säger att den är klar. */
const RUNDOR: readonly Runda[] = [
  { namn: 'en vinner och en förlorar', kort: ['10', '10', '9', '10', '6', '9'], ett: [1000, 0], tva: [1000, 2000] },
  { namn: 'båda förlorar', kort: ['10', '10', '10', '7', '8', '9'], ett: [1000, 0], tva: [1000, 0] },
  {
    namn: 'dubbling och delning, och dealern blir tjock', kort: ['5', '8', '6', '6', '8', '10', '2', '10', '9', '10'],
    spela: async (bord) => { await bord.gor(tva, 'double'); await bord.gor(ett, 'split'); }, ett: [2000, 4000], tva: [2000, 4000],
  },
  {
    namn: 'försäkring mot dealerns blackjack', kort: ['10', '10', 'A', 'K', '9', 'K'],
    spela: async (bord) => { await bord.forsakra(ett, true); await bord.forsakra(tva, false); }, ett: [1500, 1500], tva: [1000, 0],
  },
  {
    // Sist, för tva lämnar bordet när rundan är slut.
    namn: 'en lämnar mitt i rundan', kort: ['10', '10', '9', '10', '9', '10'],
    spela: async (bord) => {
      await bord.skicka(tva, 'leave', { memberGen: (await bord.lage(tva)).me.memberGen });
      // Klockan stannar åt den som lämnar, så fort turen är hans.
      bord.tidigast((await bord.lage()).plan!.turnAt);
      await bord.tomKlockan();
    },
    ett: [1000, 1000], tva: [1000, 2000],
  },
];

test('ingen avgjord runda har en dragen insats utan avräkning, hur rundan än slutar för två spelare', async (t) => {
  const bas = await pglite(t);
  const { bordId } = await laggUtSpel(bas);
  const bord = bordMot(lagret(bas), { start: START, bordId });
  await bord.anslut(ett, [0]);
  await bord.anslut(tva, [1]);
  const saldon = { [ett]: 100_000, [tva]: 100_000 };
  for (const { namn, kort, spela, ...facit } of RUNDOR) {
    const rundaId = await delaUt(bas, bord, bordId, kort);
    assert.deepEqual((await rundansPengar(bas, rundaId)).avraknat, [], `${namn}: inget är avräknat medan rundan pågår`);
    await spela?.(bord);
    await bord.spelaKlart();

    const rader = [[ett, facit.ett], [tva, facit.tva]] as const;
    const vantat = rader.map(([spelare, [insats, ater]]) => ({ spelare, insats, ater }));
    assert.deepEqual(await rundansPengar(bas, rundaId), { avraknat: vantat, bokfort: vantat }, namn);
    assert.deepEqual([await utanAvrakning(bas), await kontrolleraBocker(bas.admin)], [[], []], namn);
    for (const [spelare, [insats, ater]] of rader) {
      saldon[spelare]! += ater - insats;
      assert.equal((await bord.lage(spelare)).me.available, saldon[spelare], namn);
    }
    await bord.nasta(ett);
  }
  const { rounds: rundor, settlements: avrakningar, wallet_reservations: reservationer, wallet_hands: hander } = await allt(bas);
  assert.deepEqual([rundor?.length, avrakningar?.length, reservationer?.length, hander?.length], [RUNDOR.length, 2 * RUNDOR.length, 0, 0]);
});

/** Lagret, med en avräkning som inte gör något så länge glommer svarar sant. */
function glomskt(lager: Bordslager, glommer: () => boolean): Bordslager {
  type Kor = (plan: Lasplan, slag: string, gor: (tx: Klockenhet) => Promise<unknown>) => Promise<unknown>;
  const runLocked: Kor = (plan, slag, gor) => (lager.runLocked as Kor)(plan, slag, (tx) =>
    gor(glommer() ? { ...tx, wallet: { ...tx.wallet, avrakna: async () => ({ ledgerId: null, valuta: 'SEK' }) } } : tx));
  return { ...lager, runLocked: runLocked as Bordslager['runLocked'] };
}

// Böckerna är trasiga med flit när provet är slut.
test('en runda som avgörs utan avräkning syns genast i den egna frågan, och i böckerna först när nästa runda drar', async (t) => {
  const bas = await pglite(t, { bocker: false });
  const { bordId } = await laggUtSpel(bas);
  let glommer = true;
  const bord = bordMot(glomskt(lagret(bas), () => glommer), { start: START, bordId });
  await bord.anslut(ett, [0]);
  await bord.anslut(tva, [1]);
  const { kort } = RUNDOR[1]!;
  const rundaId = await delaUt(bas, bord, bordId, kort);
  assert.deepEqual(await utanAvrakning(bas), [], 'insatserna är dragna, men rundan pågår');
  await bord.spelaKlart();
  const saknas = [{ spelare: ett, dragen: 1000 }, { spelare: tva, dragen: 1000 }];
  assert.deepEqual(await utanAvrakning(bas), saknas);
  assert.deepEqual(await kontrolleraBocker(bas.admin), []);

  glommer = false;
  await bord.nasta(ett);
  await delaUt(bas, bord, bordId, kort);
  const fel = { slag: 'insats_utan_avrakning', rundaId, vantat: 0, fanns: 1000 };
  assert.deepEqual(await kontrolleraBocker(bas.admin), [{ ...fel, spelarId: ett }, { ...fel, spelarId: tva }]);
  await bord.spelaKlart();
  assert.deepEqual(await utanAvrakning(bas), saknas, 'den nya rundan är avräknad');
});

// N22 -------------------------------------------------------------------------------------------------------------

test('Scouts spelare i SEK spelar vid bolag A:s bord: platsen och avräkningen bär båda bolagen, och valutan är spelets', async (t) => {
  const bas = await pglite(t);
  const { spelId, bordId } = await laggUtSpel(bas);
  const bord = bordMot(lagret(bas), { start: START, bordId });
  const { a, scout } = ID.bolag;
  await bord.anslut(ett, [0]);
  await bord.anslut(scouts, [1]);
  // Den andra spelaren hos Scout har EUR. Han nekas en plats, innan han kan satsa.
  const fore = await allt(bas);
  await nekas(bord.anslut(SPELARE.fyra, [2]), 'WRONG_CURRENCY');
  assert.deepEqual(await allt(bas), fore);

  await bord.satsa(ett, 0, 1000);
  await bord.satsa(scouts, 1, 2500);
  // 20 och 16 mot dealerns 19, från höger: Scouts spelare vinner.
  await laggSko(bas, bordId, ['10', '10', '9', 'K', '6', '10']);
  await bord.klar(ett);
  await bord.klar(scouts);
  const { roundId } = await bord.spelaKlart();

  const { rows: platser } = await bas.admin.query(
    `SELECT player_id, table_operator_id AS bordets, player_operator_id AS spelarens, active FROM play.table_members
     WHERE table_id = $1 ORDER BY player_id`, [bordId],
  );
  const bolagen = [{ player_id: scouts, bordets: a, spelarens: scout }, { player_id: ett, bordets: a, spelarens: a }];
  assert.deepEqual(platser, bolagen.map((rad) => ({ ...rad, active: true })));
  const { rows: rundor } = await bas.admin.query('SELECT id, table_id, game_id, settled_at IS NOT NULL AS avgjord FROM play.rounds');
  assert.deepEqual(rundor, [{ id: roundId, table_id: bordId, game_id: spelId, avgjord: true }]);
  const { rows: avrakningar } = await bas.admin.query(
    `SELECT player_id, game_operator_id AS bordets, player_operator_id AS spelarens, game_id, table_id, currency, staked_minor, returned_minor
     FROM play.settlements WHERE round_id = $1 ORDER BY player_id`, [roundId],
  );
  const belopp = [{ staked_minor: 2500, returned_minor: 5000 }, { staked_minor: 1000, returned_minor: 0 }];
  assert.deepEqual(avrakningar, bolagen.map((rad, nr) => ({ ...rad, game_id: spelId, table_id: bordId, currency: 'SEK', ...belopp[nr] })));
  const { rows: ledger } = await bas.admin.query('SELECT kind, amount_minor, currency FROM play.ledger WHERE player_id = $1 AND round_id = $2 ORDER BY id', [scouts, roundId]);
  assert.deepEqual(ledger, [{ kind: 'stake', amount_minor: -2500, currency: 'SEK' }, { kind: 'payout', amount_minor: 5000, currency: 'SEK' }]);
  assert.deepEqual([(await bord.lage(scouts)).me.available, (await bord.lage()).me.available], [102_500, 99_000]);
});

// Det som webben läser efteråt ------------------------------------------------------------------------------------

test('spelarens historik är samma tal som ledgern och bordets kvitto, och en runda som pågår är inget resultat', async (t) => {
  const bas = await pglite(t);
  const { spelId, bordId } = await laggUtSpel(bas);
  const bord = bordMot(lagret(bas), { start: START, bordId });
  const nollor = { valuta: 'SEK', rundor: 0, vunna: 0, forlorade: 0, insats: 0, ater: 0, netto: 0, senaste: null };
  for (const vem of [ett, scouts]) assert.deepEqual(await egna(bas, vem, spelarhistorik), nollor);
  await bord.anslut(ett, [0]);
  await bord.anslut(tva, [1]);
  await bord.satsa(ett, 0, 2500);
  await bord.satsa(tva, 1, 1000);
  // 16 och 20 mot dealerns 19, från höger.
  await laggSko(bas, bordId, ['10', '10', '9', '6', 'K', '10']);
  await bord.klar(ett);
  await bord.klar(tva);
  const { roundId } = await bord.spelaKlart();
  const rundaId = roundId!;
  const vid = new Date(bord.tid);

  const facit = [
    { vem: ett, insats: 2500, ater: 5000, netto: 2500, vunna: 1, forlorade: 0, utfall: 'win' },
    { vem: tva, insats: 1000, ater: 0, netto: -1000, vunna: 0, forlorade: 1, utfall: 'loss' },
  ];
  const { bokfort } = await rundansPengar(bas, rundaId);
  assert.deepEqual(bokfort, facit.map(({ vem, insats, ater }) => ({ spelare: vem, insats, ater })));
  for (const { vem, vunna, forlorade, utfall, ...tal } of facit) {
    const { insats, ater } = tal;
    assert.deepEqual(kvittotal((await bord.lage(vem)).me.lastSettlement), { roundId: rundaId, insats, ater });
    const historik = await egna(bas, vem, spelarhistorik);
    assert.deepEqual(historik, { valuta: 'SEK', rundor: 1, vunna, forlorade, ...tal, senaste: { ...tal, utfall, vid } });
    assert.doesNotMatch(JSON.stringify(historik), /[0-9a-f]{8}-/, 'summorna bär inga id:n');
    assert.deepEqual(await egna(bas, vem, spelarrundor), [{ rundaId, spelId, ...tal, valuta: 'SEK', vid }]);
  }
  assert.deepEqual(await egna(bas, scouts, spelarhistorik), nollor, 'den som inte spelade har inget resultat');

  // Nästa runda är inget resultat förrän den är avgjord.
  const fore = await egna(bas, ett, spelarhistorik);
  await bord.nasta(ett);
  await bord.satsa(ett, 0, 1000);
  // 18 mot 18.
  await laggSko(bas, bordId, ['10', '10', '8', '8']);
  await bord.klar(ett);
  assert.equal((await bord.lage()).phase, 'round');
  assert.deepEqual(await egna(bas, ett, spelarhistorik), fore);
  await bord.spelaKlart();
  const efter = await egna(bas, ett, spelarhistorik);
  assert.deepEqual([efter?.rundor, efter?.vunna, efter?.insats, efter?.ater, efter?.senaste?.utfall], [2, 1, 3500, 6000, 'push']);
});

test('kedjans och klockans rader räknas aldrig som pengar, och tränger inte undan en rad i ledgern', async (t) => {
  const bas = await pglite(t);
  const { spelId, bordId } = await laggUtSpel(bas);
  const lager = lagret(bas);
  const bord = bordMot(lager, { start: START, bordId });
  await bord.anslut(ett, [0]);
  // Fler rörelser än en sida i journalen visar.
  const PAFYLLNINGAR = 110;
  await lager.runLocked({ rooms: [bordId], players: [ett] }, 'klocka', async ({ wallet }) => {
    for (let nr = 1; nr <= PAFYLLNINGAR; nr++) {
      const key = ledgerKey({ namespace: 'tick', roomId: bordId, actorId: 'system', identity: `prov-${nr}`, playerId: ett, effect: 'refill' });
      await wallet.credit(ett, { amount: 100, kind: 'refill', key });
    }
  });
  // En riktig runda, som först stänger den gamla skon: dess ord är det längsta som bordet sparar.
  await bord.satsa(ett, 0, 1000);
  await bas.admin.query(`UPDATE play.tables SET state = replace(state::text, '"cutReached":false', '"cutReached":true')::json WHERE id = $1`, [bordId]);
  await bord.klar(ett);
  await bord.spelaKlart();
  const { insats, ater } = (await bord.lage()).me.lastSettlement!;
  assert.equal(insats, 1000);
  // Och sedan mycket som inte är pengar, nyare än varje rörelse.
  await lager.runLocked({ rooms: [bordId], players: [] }, 'klocka', async ({ audit, ticks }) => {
    for (let nr = 1; nr <= 150; nr++) {
      const tickId = `prov-${nr}`;
      await audit.append({ room: bordId, roundId: null, shoeId: null, at: bord.tid, parent: null, type: 'table.tick', payload: { tickId, belopp: 1000 } });
      await ticks.put({ tickId, room: bordId, kind: 'seat.idle', outcome: 'superseded', result: null, blockedOn: null, committedAt: bord.tid });
    }
  });

  const rorelser = [...(ater > 0 ? [['payout', ater]] : []), ['stake', -1000], ...Array<[string, number]>(PAFYLLNINGAR).fill(['refill', 100])];
  const { ledger, table_audit: kedja, table_ticks: klockrader, shoes } = await allt(bas);
  assert.ok(kedja!.length > 150 && klockrader!.length > 150);
  const egnaRader = ledger!.map((rad) => JSON.parse(rad) as { player_id: string; kind: string }).filter(({ player_id }) => player_id === ett);
  assert.equal(egnaRader.length, rorelser.length + 1, 'ledgern har rörelserna och startkrediten, och inget annat');
  const stangd = shoes!.map((rad) => JSON.parse(rad) as { proof: { samples: number[] } | null }).filter(({ proof }) => proof !== null);
  assert.equal(stangd.length, 1);
  assert.ok(stangd[0]!.proof!.samples.length >= 415, 'den stängda skon har kvar varje draget ord');

  // Journalen: de 100 senaste är alla rörelser, nyast först.
  const journal = await iWebben(bas, { slag: 'bolag', bolagId: ID.bolag.a }, 'spelare.lasa', (tx, bevis) => pengajournal(tx, bevis, { spelarId: ett }));
  assert.deepEqual(journal.rader.map(({ slag, belopp }) => [slag, belopp]), rorelser.slice(0, 100));
  assert.equal(journal.fler, true);
  // Summorna: en enda runda, för bolaget och för spelaren.
  const DYGN = 86_400_000;
  const period = { fran: new Date(START - DYGN), till: new Date(START + DYGN) };
  const rapport = await iWebben(bas, { slag: 'bolag', bolagId: ID.bolag.a }, 'rapport.lasa', (tx, bevis) => bolagsrapport(tx, bevis, { period }));
  assert.deepEqual(rapport, [{
    spelId, dag: new Date(bord.tid).toISOString().slice(0, 10), valuta: 'SEK', rundor: 1, insats, ater, netto: insats - ater,
    varavScout: { rundor: 0, insats: 0, ater: 0 },
  }]);
  const historik = await egna(bas, ett, spelarhistorik);
  assert.deepEqual([historik?.rundor, historik?.insats, historik?.ater], [1, insats, ater]);
});
