// Ett fullt bord och en tredje som väntar, genom webben, kanalen och klientens egen kod. Fallet stod i det gamla provet för
// fulla bord, test/blackjack/shared-table-full.mjs:333.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { transaktion } from '@scout/grund-databas';
import { ID } from '@scout/prov-fixtur';
import { BORDET, type Kedja, laggSko, nyKedja, tills, type Webblasare } from './kedja.ts';

const TREDJE = '00000000-0000-4000-8000-000000000299';
/** Fixturen har bara två spelare hos Bolag A. Den tredje får den enas uppgifter, inget saldo och inloggningen scout1. */
async function tredjeSpelaren(k: Kedja): Promise<Webblasare> {
  await transaktion(k.bas.admin, async (tx) => {
    await tx.query(
      `INSERT INTO identity.accounts (id, role, display_name, locale, status, password_salt, password_hash)
       SELECT $1, role, 'Spelare A3', locale, status, password_salt, password_hash FROM identity.accounts WHERE id = $2`,
      [TREDJE, ID.spelare.a1],
    );
    await tx.query('INSERT INTO play.players (id, operator_id, currency) SELECT $1, operator_id, currency FROM play.players WHERE id = $2', [TREDJE, ID.spelare.a1]);
    await tx.query('UPDATE identity.account_logins SET account_id = $1 WHERE account_id = $2', [TREDJE, ID.spelare.scout1]);
  });
  const tre = await k.webblasare('scout1');
  assert.equal(tre.kontoId, TREDJE);
  return tre;
}

/** Klienten förnyar sin väntan så ofta, och bordet glömmer den efter tre gånger så lång tid. */
const FORNYA_MS = 10_000;

test('två spelare fyller de sju rutorna, en tredje väntar med den riktiga klienten och får en ruta efter rundan', async (t) => {
  const k = await nyKedja(t);
  const [ett, tva, tre] = [await k.webblasare('a1'), await k.webblasare('a2'), await tredjeSpelaren(k)];
  const lyssnare = [await ett.lyssna(), await tva.lyssna()] as const;
  const nu = () => lyssnare[0].ramar.at(-1)!.snapshot;
  const [ettans, tvaans] = [[0, 1, 2, 3], [4, 5, 6]];
  const fulla = [...ettans.map(() => ett.kontoId), ...tvaans.map(() => tva.kontoId)];
  const noll = Object.fromEntries([...ettans, ...tvaans].map((ruta) => [ruta, 0]));
  await ett.skicka('join', { memberGen: 0, seats: ettans, seatGens: noll });
  const { snapshot: { windowId } } = await tva.skicka('join', { memberGen: 0, seats: tvaans, seatGens: noll });
  for (const [vem, rutor] of [[ett, ettans], [tva, tvaans]] as const) {
    for (const seat of rutor) await vem.skicka('bet', { windowId, seat, field: 'main', chip: 500 });
  }
  // Alla får 18 och dealern 17, så att varje hand väntar på ett svar.
  await laggSko(k, [...fulla.map(() => '10♠'), '7♣', ...fulla.map(() => '8♦'), '10♥']);
  await ett.skicka('ready', { windowId });
  const { snapshot: given } = await tva.skicka('ready', { windowId });
  assert.equal(given.phase, 'round');
  for (const en of lyssnare) await en.ram(({ snapshot }) => snapshot.version === given.version);
  const fore = lyssnare.map((en) => en.ramar.length);

  // Den tredje öppnar bordet och köar av sig själv. Väntan låser aldrig en knapp.
  const bord = tre.oppnaBordet();
  const lasta: string[] = [];
  const slapp = bord.lyssna(() => {
    const { kommando } = bord.las();
    if (kommando.lage !== 'ledig' || kommando.nej) lasta.push(JSON.stringify(kommando));
  });
  /**
   * Den tredjes kommandon, med alla försök för vart och ett. Klockan här hoppar 10 sekunder, och så länge får ett varv vid bordet
   * ta. Hoppar den mitt i ett svarar spelservern 503 tills varvet är klart, och då skickar klienten samma byte igen.
   */
  const kommandona = () => Map.groupBy(tre.anrop, ({ kropp }) => kropp);
  const antal = (): number => kommandona().size;
  const besvarade = (): boolean => [...kommandona().values()].every((forsok) => forsok.every(({ svar }, nr) => svar === (nr === forsok.length - 1 ? 200 : 503)));
  const slagen = (): string[] => [...kommandona().keys()].map((kropp) => (JSON.parse(kropp) as { op: string }).op);
  const vantarSedan = async (): Promise<number | null> => (await k.bas.admin.query<{ vid: number | null }>(
    `SELECT (state->'waiting'->>$2)::float8 AS vid FROM play.tables WHERE id = $1`, [BORDET, TREDJE],
  )).rows[0]!.vid;
  await tills(() => antal() === 1 && besvarade(), 'Den tredje ställde sig i kön');
  assert.equal(bord.las().bild!.ko, 'vantar');
  assert.ok(await vantarSedan(), 'bordet vet att någon väntar');

  // Korten delas ut i 26 sekunder, och den första spelaren har 15 till. Under tiden förnyas väntan två gånger, och de som sitter
  // får inte en enda ram av det.
  for (const nr of [2, 3]) {
    k.klocka.till(k.klocka.nu() + FORNYA_MS);
    await tills(() => antal() === nr && besvarade(), `Väntan förnyades, nummer ${nr}`);
    assert.ok(k.klocka.nu() - (await vantarSedan())! < FORNYA_MS, 'bordet har den senaste tiden');
  }
  assert.deepEqual(lyssnare.map((en) => en.ramar.length), fore);
  assert.deepEqual(slagen(), ['wait', 'wait', 'wait']);

  // Alla händer stannar. Ingen lämnar en ruta medan rundan pågår.
  while (nu().round?.phase === 'decisions') {
    const { version, roundId, turnSeq, round, plan, owners } = nu();
    assert.deepEqual(owners, fulla);
    const { box } = round!.hands[round!.active]!;
    k.klocka.till(plan!.turnAt);
    await (owners[box] === ett.kontoId ? ett : tva).skicka('act', { roundId, turnSeq, box, handIndex: round!.active, action: 'stand' });
    await lyssnare[0].ram(({ snapshot }) => snapshot.version > version);
  }
  k.klocka.till(nu().plan!.endAt);
  const { snapshot: avgjord } = await lyssnare[0].ram(({ snapshot: { phase } }) => phase === 'settled');
  assert.deepEqual(avgjord.owners, fulla);
  await tills(besvarade, 'Den senaste väntan fick svar');
  assert.ok(k.klocka.nu() - (await vantarSedan())! < 2 * FORNYA_MS, 'väntan gäller fortfarande');

  // I nästa fönster behåller den som hade fyra rutor tre. Den tredje får veta det och tar den fjärde.
  await ett.skicka('next', { roundId: avgjord.roundId });
  await tills(() => bord.las().bild!.ko === 'ledig', 'Den tredje fick veta att en ruta är ledig');
  const [oppnat] = await Promise.all(lyssnare.map((en) => en.ram(({ snapshot }) => snapshot.phase === 'bets' && snapshot.version > avgjord.version)));
  assert.deepEqual(oppnat!.snapshot.owners, [null, ...fulla.slice(1)]);
  assert.deepEqual(lasta, [], 'kön låste en knapp');
  slapp();
  await tills(besvarade, 'Den sista väntan fick svar');
  const vantningar = antal();
  bord.tryck({ slag: 'ruta', ruta: 0 });
  await tills(() => bord.las().bild!.rutor[0]!.agare === 'jag' && bord.las().kommando.lage === 'ledig', 'Den tredje fick rutan');

  // Platsen är det enda som skickas. Klockan går förbi tre förnyelser till, som hade skickats direkt.
  for (let nr = 0; nr < 3; nr++) k.klocka.till(k.klocka.nu() + FORNYA_MS);
  assert.deepEqual(slagen().slice(vantningar), ['join']);
  assert.equal(bord.las().bild!.ko, null);
  // Varje ram som de som satt fick är bordets nästa steg, aldrig samma läge en gång till för väntans skull.
  lyssnare.forEach((en, nr) => {
    const versioner = en.ramar.slice(fore[nr]! - 1).map(({ snapshot: { version, presentationVer } }) => `${version}:${presentationVer}`);
    assert.equal(new Set(versioner).size, versioner.length, `spelare ${nr + 1} fick samma läge två gånger`);
  });
  const { rows: kvitton } = await k.bas.admin.query('SELECT 1 FROM play.table_receipts WHERE table_id = $1 AND player_id = $2', [BORDET, TREDJE]);
  assert.equal(kvitton.length, vantningar + 1, 'ett kvitto för varje väntan och ett för platsen');
});
