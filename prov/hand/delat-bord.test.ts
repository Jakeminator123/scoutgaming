// Två spelare vid samma bord, från plats till saldo efter avräkningen. Kommandona går genom webben och ramarna genom kanalen.
// Proven prövar kedjan. Reglerna och pengarna prövas i spel/blackjack och grund/planbok: här räknas bara det väntade saldot.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { transaktion } from '@scout/grund-databas';
import type { Kommandosvar } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Bordslage, Farg, Valor } from '@scout/spel-blackjack/kontrakt/lage';
import type { Skobevissvar } from '@scout/spel-blackjack/kontrakt/skoredovisning';
import { type Anslutning, BORDET, type Kedja, nyKedja, platsen, provaRamarna, type Ram, SALDO, type Webblasare } from './kedja.ts';

const [PLATS_ETT, PLATS_TVA] = [2, 4];
const OMSTART = { kod: 1012, skal: 'omstart' };

type Rakort = { r: Valor; s: Farg; serial: number; shoeDraw?: number };
/** Bordets tillstånd som spelservern sparar det. Skons sista kort är det som dras härnäst. */
type Rabord = {
  game: {
    roundId: string;
    shoe: { id: string; cards: Rakort[]; dealt: number };
    round: { hands: { cards: Rakort[] }[]; dealer: Rakort[]; holeCard: Rakort };
  };
};
/** Det bara databasen vet om en runda: varje kort efter sin plats i skon, också de som inte är dragna, och det dolda kortets plats. */
type Facit = { roundId: string; kort: ReadonlyMap<number, string>; dolt: number };
type Kvitto = NonNullable<Bordslage['me']['lastSettlement']>;

const namn = ({ r, s }: { r: string; s: string }): string => r + s;
const senaste = ({ ramar }: Anslutning): Ram => ramar.at(-1)!;
const alla = (lyssnare: readonly Anslutning[], villkor: (lage: Bordslage) => boolean): Promise<Ram[]> =>
  Promise.all(lyssnare.map((en) => en.ram(({ snapshot }) => villkor(snapshot))));
/** Utan klockslaget och vilka som är anslutna just nu. */
const utanTid = ({ snapshot, presentation }: Ram): unknown => ({
  presentation, lage: { ...snapshot, serverNow: 0, players: snapshot.players.map((en) => ({ ...en, online: null })) },
});

/** Lägger korten överst i skon, i den ordning de dras. Raden låses, så att inget annat sparar bordet under tiden. */
async function laggSko({ bas }: Kedja, kort: readonly string[]): Promise<void> {
  await transaktion(bas.admin, async (tx) => {
    const { rows: [bord] } = await tx.query<{ state: Rabord }>('SELECT state FROM play.tables WHERE id = $1 FOR UPDATE', [BORDET]);
    const overst = kort.map((ett, nr) => ({ r: ett.slice(0, -1), s: ett.slice(-1), serial: 900 + nr }));
    bord!.state.game.shoe.cards.splice(-overst.length, overst.length, ...(overst.toReversed() as Rakort[]));
    await tx.query('UPDATE play.tables SET state = $2::json WHERE id = $1', [BORDET, JSON.stringify(bord!.state)]);
  });
}

/** Läses när korten är givna och innan någon har spelat. */
async function lasFacit({ bas }: Kedja): Promise<Facit> {
  const { rows: [bord] } = await bas.admin.query<{ state: Rabord }>('SELECT state FROM play.tables WHERE id = $1', [BORDET]);
  const { roundId, shoe, round } = bord!.state.game;
  const kort = new Map<number, string>();
  for (const ett of [...round.hands.flatMap((hand) => hand.cards), ...round.dealer, round.holeCard]) kort.set(ett.shoeDraw!, namn(ett));
  shoe.cards.toReversed().forEach((ett, nr) => kort.set(shoe.dealt + 1 + nr, namn(ett)));
  return { roundId, kort, dolt: round.holeCard.shoeDraw! };
}

type Synligt = { kort: string; plats: number | undefined; dealerns: boolean };
/**
 * Varje kort i värdet, var det än står, med sin plats i skon. Ett kort i en händelse har platsen i händelsen. Dealerns är
 * korten under fältet dealer och korten i en händelse som går till dealern.
 */
function kortenI(varde: unknown, arvd: Omit<Synligt, 'kort'> = { plats: undefined, dealerns: false }): Synligt[] {
  if (typeof varde !== 'object' || varde === null) return [];
  const { r, s, shoeDraw, to } = varde as Record<string, unknown>;
  const har = { plats: typeof shoeDraw === 'number' ? shoeDraw : arvd.plats, dealerns: arvd.dealerns || to === 'dealer' };
  if (typeof r === 'string' && typeof s === 'string') return [{ ...har, kort: r + s }];
  return Object.entries(varde).flatMap(([falt, del]) => kortenI(del, { ...har, dealerns: har.dealerns || falt === 'dealer' }));
}

/**
 * Kvittot i me.lastSettlement bär en bokförd rundas kort, också dealerns dolda, och står kvar i nästa insatsfönster och under
 * nästa runda. Det prövas därför mot facit för sin egen runda, och gäller aldrig en runda som pågår. Så länge lägets runda är
 * kvittots är skon den rundans, och då står inget kort på en plats som skon inte har dragit.
 */
function provaKvittot(snapshot: Bordslage, rundor: readonly Facit[], har: string): Kvitto | null {
  const kvitto = snapshot.me.lastSettlement;
  if (!kvitto) return null;
  const facit = rundor.find(({ roundId }) => roundId === kvitto.roundId);
  assert.ok(facit, `${har}: ett kvitto för en okänd runda`);
  const lagetsRunda = snapshot.roundId === kvitto.roundId;
  if (lagetsRunda) assert.deepEqual([snapshot.phase === 'round', snapshot.round], [false, null], `${har}: kvittot gäller en runda som pågår`);
  for (const { kort, plats } of kortenI(kvitto)) {
    assert.ok(
      plats !== undefined && (!lagetsRunda || plats <= snapshot.shoe!.dealt), `${har}: ${kort} i kvittot står på en plats som skon inte har dragit`,
    );
    assert.equal(kort, facit.kort.get(plats), `${har}: fel kort på plats ${plats} i kvittot`);
  }
  assert.equal(kvitto.dealer?.[1]?.shoeDraw, facit.dolt, `${har}: dealerns dolda kort är det andra i kvittot`);
  return kvitto;
}

/**
 * Söker igenom varje ram som anslutningen fick. Ett kort får bara stå på en plats som skon har dragit, och ska vara det som
 * facit har där: då står inget av skons kommande kort i ramen. Kortet på den dolda platsen, och dealerns kort efter det, står
 * aldrig i läget utanför kvittot, och i presentationen först när alla har spelat. Kvittot prövas för sig, och är detsamma i
 * varje ram. Ger antalet ramar före dealerns tur, antalet där det dolda kortet vändes och rundorna som fick ett kvitto.
 */
function sokDolda({ ramar }: Anslutning, rundor: readonly Facit[], vad: string): { fore: number; vanda: number; kvitton: string[] } {
  let [fore, vanda] = [0, 0];
  const kvitton = new Map<string, Kvitto>();
  for (const ram of ramar) {
    const { snapshot, presentation } = ram;
    const har = `${vad}, version ${snapshot.version}`;
    const text = JSON.stringify(ram);
    assert.ok(!text.includes('"serial"') && !text.includes('"holeCard"'), `${har}: kortets nummer före blandningen eller det dolda kortet`);
    const kvitto = provaKvittot(snapshot, rundor, har);
    if (kvitto) {
      assert.deepEqual(kvitto, kvitton.get(kvitto.roundId) ?? kvitto, `${har}: kvittot har ändrats`);
      kvitton.set(kvitto.roundId, kvitto);
    }
    const facit = rundor.find(({ roundId }) => roundId === snapshot.roundId);
    const [iLaget, visade] = [kortenI({ ...snapshot, me: { ...snapshot.me, lastSettlement: null } }), kortenI(presentation)];
    if (!facit) {
      assert.deepEqual([...iLaget, ...visade], [], `${har}: kort utan en runda`);
      continue;
    }
    for (const { kort, plats } of [...iLaget, ...visade]) {
      assert.ok(plats !== undefined && plats <= snapshot.shoe!.dealt, `${har}: ${kort} står på en plats som skon inte har dragit`);
      assert.equal(kort, facit.kort.get(plats), `${har}: fel kort på plats ${plats}`);
    }
    const { round } = snapshot;
    const dolda = (kort: readonly Synligt[]): string[] =>
      kort.filter(({ plats, dealerns }) => plats === facit.dolt || (dealerns && plats! > facit.dolt)).map(({ kort: ett }) => ett);
    assert.deepEqual(dolda(iLaget), [], `${har}: det dolda kortet står i läget`);
    if (round) assert.equal(round.holeDraw, facit.dolt, `${har}: det dolda kortets plats`);
    if (round && round.phase !== 'dealer') {
      assert.deepEqual(dolda(visade), [], `${har}: det dolda kortet visas före dealerns tur`);
      fore++;
    }
    if (presentation?.events.some((h) => h.type === 'reveal' && h.shoeDraw === facit.dolt)) vanda++;
  }
  return { fore, vanda, kvitton: [...kvitton.keys()] };
}

/** Det plånboken har sparat för bordet: saldon, rörelser i den ordning de bokfördes, reservationer och avräkningar. */
async function bockerna({ bas }: Kedja, spelare: readonly Webblasare[]) {
  const rader = async (sql: string, varden: unknown[] = [BORDET]): Promise<unknown[][]> =>
    (await bas.admin.query<Record<string, unknown>>(sql, varden)).rows.map((rad) => Object.values(rad));
  return {
    saldon: (await rader('SELECT balance_minor::int FROM play.players WHERE id = ANY($1) ORDER BY id', [spelare.map((en) => en.kontoId)])).flat(),
    rorelser: await rader('SELECT player_id, kind, amount_minor::int FROM play.ledger WHERE table_id = $1 ORDER BY player_id, id'),
    reservationer: await rader('SELECT player_id, kind, amount_minor::int FROM play.wallet_reservations WHERE table_id = $1 ORDER BY player_id'),
    avrakningar: await rader(
      'SELECT player_id, staked_minor::int, returned_minor::int FROM play.settlements WHERE table_id = $1 ORDER BY settled_at, player_id',
    ),
  };
}

test('en hel hand för två: insatsen, omförsöket, omstarten mitt i handen och saldot efter avräkningen', async (t) => {
  const k = await nyKedja(t);
  const [ett, tva] = [await k.webblasare('a1'), await k.webblasare('a2')];
  const oppnade: [Anslutning, Webblasare][] = [];
  const lyssna = async (vem: Webblasare): Promise<Anslutning> => {
    const anslutning = await vem.lyssna();
    oppnade.push([anslutning, vem]);
    return anslutning;
  };
  let lyssnare = [await lyssna(ett), await lyssna(tva)];
  const kvitton = async (commandId: string): Promise<number> =>
    (await k.bas.admin.query('SELECT 1 FROM play.table_receipts WHERE table_id = $1 AND command_id = $2', [BORDET, commandId])).rows.length;

  // Var sin plats, och var sin insats. Den förstas insats skickas två gånger med samma commandId.
  await ett.skicka('join', platsen(PLATS_ETT));
  const { snapshot: { windowId } } = await tva.skicka('join', platsen(PLATS_TVA));
  const [insats, insatsId] = [{ windowId, seat: PLATS_ETT, field: 'main', chip: 1_000 }, randomUUID()];
  const satsad = await ett.skicka('bet', insats, insatsId);
  const satsadIgen = await ett.skicka('bet', insats, insatsId);
  assert.deepEqual([satsad.replay, satsad.snapshot.me.available], [false, SALDO - 1_000]);
  assert.deepEqual(
    [satsadIgen.replay, satsadIgen.result, satsadIgen.snapshot.me.available], [true, satsad.result, SALDO - 1_000], 'samma insats, inte en till',
  );
  await tva.skicka('bet', { windowId, seat: PLATS_TVA, field: 'main', chip: 2_500 });
  assert.deepEqual((await bockerna(k, [ett, tva])).reservationer, [[ett.kontoId, 'stake', 1_000], [tva.kontoId, 'stake', 2_500]]);

  // Skon i den ordning den dras: tvåans kort, ettans, dealerns öppna, tvåans, ettans, dealerns dolda, och sedan de två som
  // dras under handen. Ettan får 17 och tvåan 11. Dealern har 7 och 9 och drar 2: 18.
  await laggSko(k, ['6♠', '10♠', '7♣', '5♦', '7♦', '9♥', '10♦', '2♣']);
  await ett.skicka('ready', { windowId });
  const startad = await tva.skicka('ready', { windowId });
  assert.ok(startad.result.op === 'ready' && startad.result.started);
  const [given] = await alla(lyssnare, ({ phase }) => phase === 'round');
  const facit = await lasFacit(k);
  const { roundId, turnSeq, round, plan } = given!.snapshot;
  assert.deepEqual(
    [round!.hands.map(({ box, cards }) => [box, cards.map(namn).join(' ')]).sort(), round!.dealer.map(namn), facit.kort.get(facit.dolt)],
    [[[PLATS_ETT, '10♠ 7♦'], [PLATS_TVA, '6♠ 5♦']], ['7♣'], '9♥'],
  );

  // Tvåan dubblar, och svaret kommer aldrig fram: spelservern har sparat dubblingen, men webbläsaren vet inte det.
  k.klocka.till(plan!.turnAt);
  const [dubbla, dubblaId] = [{ roundId, turnSeq, box: PLATS_TVA, handIndex: round!.active, action: 'double' }, randomUUID()];
  const tappat = k.tappaNastaSvar();
  await assert.rejects(tva.fraga('act', dubbla, { commandId: dubblaId }), 'webbläsaren fick ett svar');
  const svaret = await tappat;
  assert.equal(svaret.status, 200, svaret.text);
  const dubblad = svaret.json() as Kommandosvar;
  await alla(lyssnare, ({ version }) => version >= dubblad.snapshot.version);

  // Spelservern startas om mitt i handen. Båda får veta det, ansluter igen och ser samma hand.
  const fore = lyssnare.map(senaste);
  await k.startaSpelservern();
  assert.deepEqual(await Promise.all(lyssnare.map((en) => en.stangd)), [OMSTART, OMSTART]);
  lyssnare = [await lyssna(ett), await lyssna(tva)];
  assert.deepEqual(lyssnare.map((en) => utanTid(en.ramar[0]!)), fore.map(utanTid), 'samma runda, kort, insats, tur och presentation');

  // Tvåan försöker igen med samma commandId, mot den nya servern.
  const dubbladIgen = await tva.skicka('act', dubbla, dubblaId);
  assert.deepEqual(
    [dubbladIgen.replay, dubbladIgen.result, dubbladIgen.snapshot.me.available], [true, dubblad.result, SALDO - 5_000], 'samma dubbling, inte en till',
  );
  assert.deepEqual([await kvitton(insatsId), await kvitton(dubblaId)], [1, 1]);

  // Ettan stannar, dealern spelar och klockan avräknar.
  const nu = senaste(lyssnare[0]!).snapshot;
  k.klocka.till(nu.plan!.turnAt);
  const stannad = await ett.skicka('act', { roundId, turnSeq: nu.turnSeq, box: PLATS_ETT, handIndex: nu.round!.active, action: 'stand' });
  assert.equal(stannad.snapshot.round?.phase, 'dealer');
  await alla(lyssnare, (lage) => lage.round?.phase === 'dealer');
  k.klocka.till(stannad.snapshot.plan!.endAt);
  const slut = await alla(lyssnare, ({ phase }) => phase === 'settled');

  // Egen uträkning: ettan förlorar 1 000 med 17 mot 18. Tvåan har dubblat till 5 000 och får dubbelt tillbaka med 21 mot 18.
  const vantat = [SALDO - 1_000, SALDO - 5_000 + 10_000];
  assert.deepEqual(slut.map(({ snapshot: { me } }) => [me.available, me.lastSettlement!.roundId, me.lastSettlement!.insats, me.lastSettlement!.ater]), [
    [vantat[0], roundId, 1_000, 0], [vantat[1], roundId, 5_000, 10_000],
  ]);
  // Rundan är borta ur läget. Var och en får sin egen hand i kvittot, med utfallet, och båda dealerns alla kort.
  const dealerns = ['7♣', '9♥', '2♣'];
  assert.deepEqual(
    slut.map(({ snapshot: { round: kvar, me: { lastSettlement: kvitto } } }) => [
      kvar, kvitto!.hands!.map(({ box, cards, stake, result }) => [box, cards.map(namn).join(' '), stake, result]), kvitto!.dealer!.map(namn),
    ]),
    [[null, [[PLATS_ETT, '10♠ 7♦', 1_000, 0]], dealerns], [null, [[PLATS_TVA, '6♠ 5♦ 10♦', 5_000, 10_000]], dealerns]],
  );
  // Plånbokens böcker: en rörelse för varje ja, också för de två som skickades två gånger, och ingen reservation kvar.
  assert.deepEqual(await bockerna(k, [ett, tva]), {
    saldon: vantat,
    rorelser: [
      [ett.kontoId, 'stake', -1_000], [tva.kontoId, 'stake', -2_500], [tva.kontoId, 'double', -2_500], [tva.kontoId, 'payout', 10_000],
    ],
    reservationer: [],
    avrakningar: [[ett.kontoId, 1_000, 0], [tva.kontoId, 5_000, 10_000]],
  });

  // Varje ram i de fyra anslutningarna, före och efter omstarten.
  const sedda = oppnade.map(([anslutning, vem], nr) => {
    provaRamarna(anslutning, vem.kontoId, `anslutning ${nr}`);
    return sokDolda(anslutning, [facit], `anslutning ${nr}`);
  });
  assert.ok(sedda.every(({ fore: antal }) => antal > 0), 'varje anslutning har ramar från före dealerns tur');
  assert.deepEqual(sedda.map(({ vanda }) => vanda > 0), [false, false, true, true], 'det dolda kortet vänds för båda, och först efter omstarten');
  assert.deepEqual(sedda.map(({ kvitton: fick }) => fick), [[], [], [roundId], [roundId]], 'kvittot kommer först med avräkningen');
});

/** Ingen trycker: klockan försäkrar inte, stannar på varje hand och avräknar. Ger ramarna där rundan är avräknad. */
async function latKlockanSpela(k: Kedja, lyssnare: readonly Anslutning[], roundId: string): Promise<Ram[]> {
  for (;;) {
    const { phase, round, plan, actionDeadline, version } = senaste(lyssnare[0]!).snapshot;
    if (phase !== 'round') return alla(lyssnare, (lage) => lage.phase === 'settled' && lage.roundId === roundId);
    const nasta = round!.phase === 'dealer' ? plan!.endAt : actionDeadline;
    assert.ok(nasta, 'rundan väntar på något som har en tid');
    k.klocka.till(nasta);
    await alla(lyssnare, (lage) => lage.version > version);
  }
}

test('skobytet: nästa runda dras ur en ny sko, chefen ser den gamla stängd, och saldot följer plånboken', async (t) => {
  const k = await nyKedja(t);
  const [ett, tva, chef] = [await k.webblasare('a1'), await k.webblasare('a2'), await k.webblasare('scout')];
  const spelare = [ett, tva];
  const lyssnare = [await ett.lyssna(), await tva.lyssna()];
  await ett.skicka('join', platsen(PLATS_ETT));
  const satt = await tva.skicka('join', platsen(PLATS_TVA));

  /** Båda satsar 500 och säger klar, och klockan spelar rundan. fore körs när insatserna ligger. */
  async function runda({ windowId }: Bordslage, fore: () => Promise<unknown> = async () => {}) {
    await ett.skicka('bet', { windowId, seat: PLATS_ETT, field: 'main', chip: 500 });
    await tva.skicka('bet', { windowId, seat: PLATS_TVA, field: 'main', chip: 500 });
    await fore();
    await ett.skicka('ready', { windowId });
    const { result } = await tva.skicka('ready', { windowId });
    assert.ok(result.op === 'ready' && result.started);
    const [given] = await alla(lyssnare, (lage) => lage.phase === 'round' && lage.roundId === result.roundId);
    const facit = await lasFacit(k);
    const slut = await latKlockanSpela(k, lyssnare, facit.roundId);
    return { facit, sko: given!.snapshot.shoe!, kvitton: slut.map(({ snapshot: { me } }) => me.lastSettlement!) };
  }

  const forsta = await runda(satt.snapshot);
  const nasta = await ett.skicka('next', { roundId: forsta.facit.roundId });
  // Skärkortet är nått: nästa runda börjar med att skon byts.
  const andra = await runda(nasta.snapshot, () => k.bas.admin.query(
    `UPDATE play.tables SET state = replace(state::text, '"cutReached":false', '"cutReached":true')::json WHERE id = $1`, [BORDET],
  ));
  assert.notEqual(andra.sko.id, forsta.sko.id);
  assert.notEqual(andra.sko.commitment, forsta.sko.commitment);
  assert.equal(andra.sko.dealt, forsta.sko.dealt, 'den nya skon börjar från början, som den första gjorde');
  for (const en of lyssnare) {
    const { shoe } = en.ramar.find(({ snapshot }) => snapshot.roundId === andra.facit.roundId && snapshot.round)!.snapshot;
    assert.deepEqual([shoe!.id, shoe!.commitment], [andra.sko.id, andra.sko.commitment], 'båda ser den nya skon');
  }

  // Chefen läser skons bevis genom webben. En spelare når det inte.
  const vag = `/api/shared-room/${BORDET}/skobevis?sko=${forsta.sko.id}`;
  const svar = await chef.hamta(vag);
  assert.equal(svar.status, 200, svar.text);
  const { skor, vald } = svar.json() as Skobevissvar;
  assert.deepEqual(
    skor.map(({ skoId, commitment, stangd }) => [skoId, commitment, stangd !== null]).sort(),
    [[forsta.sko.id, forsta.sko.commitment, true], [andra.sko.id, andra.sko.commitment, false]].sort(),
  );
  // Provet satte skärkortet för hand. En sko som stängs före sitt skärkort får aldrig ett godkänt bevis, och inget bevis visas.
  assert.deepEqual(
    [vald?.skoId, vald?.status, vald && 'proof' in vald, vald?.sparning], [forsta.sko.id, 'failed', false, { status: 'failed', reason: 'proof_unverified' }],
  );
  const nekad = await ett.hamta(vag);
  assert.deepEqual([nekad.status, (nekad.json() as { kod: string }).kod], [401, 'ej_inloggad']);

  // Saldot i den sista ramen är startkrediten minus insatserna plus det som kom tillbaka, och det är också plånbokens.
  const rundor = [forsta, andra];
  const vantat = spelare.map((_, nr) => rundor.reduce((saldo, { kvitton }) => saldo - kvitton[nr]!.insats + kvitton[nr]!.ater, SALDO));
  assert.deepEqual(lyssnare.map((en) => senaste(en).snapshot.me.available), vantat);
  const bocker = await bockerna(k, spelare);
  assert.deepEqual([bocker.saldon, bocker.reservationer], [vantat, []]);
  assert.deepEqual(
    bocker.avrakningar, rundor.flatMap(({ kvitton }) => spelare.map(({ kontoId }, nr) => [kontoId, kvitton[nr]!.insats, kvitton[nr]!.ater])),
  );

  // Varje ram från båda rundorna, mot var sin skos facit. Korten är slumpade här, så antalet ramar före dealerns tur
  // prövas inte: det gör provet ovan, där skon är lagd.
  // Den första rundans kvitto står kvar under den andra, som dras ur en annan sko, och prövas mot sin egen skos facit.
  lyssnare.forEach((anslutning, nr) => {
    provaRamarna(anslutning, spelare[nr]!.kontoId, `spelare ${nr + 1}`);
    const { kvitton } = sokDolda(anslutning, rundor.map((en) => en.facit), `spelare ${nr + 1}`);
    assert.deepEqual(kvitton, rundor.map((en) => en.facit.roundId), `spelare ${nr + 1}: ett kvitto för varje runda`);
  });
});
