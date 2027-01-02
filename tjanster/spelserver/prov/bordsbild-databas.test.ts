// Bordsbilden från en riktig spelserver: bolaget och dealern ur databasen, bilden över nätet och pengarna orörda.
// Körs av node prov/databas/kor.ts.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import type { Kommandosvar } from '@scout/spel-blackjack/kontrakt/kommandon';
import type { Bordslage } from '@scout/spel-blackjack/kontrakt/lage';
import { ID } from '@scout/prov-fixtur';
import { provaktor } from '@scout/prov-fixtur/aktor';
import { type Bordsbild, provaBordsbild, STORSTA_BILD } from '@scout/tjanster-sprites/kontrakt';
import { SPRITES } from './bildhjalp.ts';
import { kommandoId } from './hjalp.ts';
import { gaendeKlocka, nyBas, startaSpelserver } from './starta.ts';

const { oppet: BORDET } = ID.bord;
const { a1: A1 } = ID.spelare;
const SALDO = 100_000;
const PLATS = 3;

test('en riktig runda: dealern är den utlagda versionens, inget konto går över dörren, och en död mottagare ändrar inget', async (t) => {
  const bas = await nyBas(t);
  // Rollen saknar rätten i drift, och det här provet döljer det. Stryk de två raderna när rätten finns i roller/03-rattigheter.sql:
  // då prövar provet den riktiga rollen.
  await bas.admin.query('GRANT USAGE ON SCHEMA studio TO spelserver');
  await bas.admin.query('GRANT SELECT (scene_id, version, dealer_id, film_dealer_id) ON studio.scene_versions TO spelserver');

  /** svarar är falskt när mottagaren tiger. */
  const sprites = { svarar: true, bilder: [] as Bordsbild[], huvuden: [] as (string | undefined)[] };
  const mottagaren = http.createServer((fraga, svar) => void (async () => {
    const kropp = Buffer.concat(await fraga.toArray());
    assert.ok(kropp.length <= STORSTA_BILD && !kropp.includes(A1));
    const bild = provaBordsbild(JSON.parse(kropp.toString()));
    assert.ok(bild.ok, bild.ok ? '' : bild.fel);
    sprites.bilder.push(bild.varde);
    sprites.huvuden.push(fraga.headers.authorization);
    if (sprites.svarar) svar.setHeader('content-type', 'application/json').end('{"klart":true}');
  })());
  mottagaren.listen(0, '127.0.0.1');
  await once(mottagaren, 'listening');
  // Bland servrarna, så att den stängs också när något annat faller. Annars lever processen vidare.
  bas.servrar.add(async () => {
    mottagaren.closeAllConnections();
    await new Promise((klar) => mottagaren.close(klar));
  });

  const gar = gaendeKlocka();
  let fram = 0;
  const klocka = { nu: () => gar.nu() + fram };
  const logg: Record<string, unknown>[] = [];
  const val = {
    klocka, logga: (rad: Record<string, unknown>) => void logg.push(rad),
    sprites: { ...SPRITES, adress: `http://127.0.0.1:${(mottagaren.address() as AddressInfo).port}` },
  };
  let server = await startaSpelserver(t, bas, val);
  const { huvuden } = await provaktor(bas, 'a1');
  const kaka = { cookie: huvuden.get('cookie')! };
  async function skicka(nr: number, op: string, falt: Record<string, unknown> = {}): Promise<Bordslage> {
    const svar = await server.fraga(`/api/shared-room/${BORDET}/command`, { huvuden: kaka, kropp: { op, commandId: kommandoId(nr), ...falt } });
    assert.equal(svar.status, 200, `${op}: ${svar.text}`);
    return (svar.json() as Kommandosvar).snapshot;
  }
  async function bilden(villkor: (bild: Bordsbild) => boolean): Promise<Bordsbild> {
    for (let nr = 0; nr < 2_400; nr++) {
      const bild = sprites.bilder.find(villkor);
      if (bild) return bild;
      await new Promise((klar) => setTimeout(klar, 25));
    }
    throw new Error(`Bilden kom aldrig. Loggen: ${JSON.stringify(logg.filter(({ slag }) => slag === 'bordsbild'))}`);
  }

  const { windowId } = await skicka(1, 'join', { memberGen: 0, seats: [PLATS], seatGens: { [PLATS]: 0 } });
  await skicka(2, 'bet', { windowId, seat: PLATS, field: 'main', chip: 10_000 });
  const satsad = await bilden(({ platser }) => platser[0]?.insats === 10_000);
  const { rows: [facit] } = await bas.admin.query<{ bolag: string; dealer: string }>(
    `SELECT t.operator_id AS bolag, coalesce(s.dealer_id, s.film_dealer_id) AS dealer FROM play.tables t
       JOIN publish.game_versions v ON v.game_id = t.game_id AND v.version = (SELECT max(version) FROM publish.game_versions WHERE game_id = t.game_id)
       JOIN studio.scene_versions s ON s.scene_id = v.scene_id AND s.version = v.scene_version WHERE t.id = $1`, [BORDET],
  );
  assert.ok(facit?.dealer);
  assert.deepEqual([satsad.bolag, satsad.bord, satsad.dealer, satsad.platser[0]!.saldo], [facit.bolag, BORDET, facit.dealer, SALDO - 10_000]);
  assert.ok(sprites.huvuden.every((en) => en === `Bearer ${SPRITES.nyckel}`));

  // Härifrån svarar Sprites aldrig. Korten är 20 mot dealerns 17.
  sprites.svarar = false;
  const { rows: [bord] } = await bas.admin.query<{ state: { game: { shoe: { cards: unknown[] } } } }>('SELECT state FROM play.tables WHERE id = $1', [BORDET]);
  const kort = ['10', '9', 'K', '8'].map((r, nr) => ({ r, s: '♠♦♥♣'[nr], serial: 900 + nr }));
  bord!.state.game.shoe.cards.splice(-4, 4, ...kort.toReversed());
  await bas.admin.query('UPDATE play.tables SET state = $2::json WHERE id = $1', [BORDET, JSON.stringify(bord!.state)]);
  const given = await skicka(3, 'ready', { windowId });
  fram += Math.max(0, given.plan!.turnAt - klocka.nu());
  const stannat = await skicka(4, 'act', { roundId: given.roundId, turnSeq: given.turnSeq, box: PLATS, handIndex: given.round!.active, action: 'stand' });
  // En omstart mitt i, medan ett anrop hänger. Den nya servern fortsätter versionen.
  await server.stang();
  const hogst = Math.max(...sprites.bilder.map(({ version }) => version));
  const antal = sprites.bilder.length;
  sprites.svarar = true;
  server = await startaSpelserver(t, bas, val);
  fram += Math.max(0, stannat.plan!.endAt - klocka.nu());
  const avgjord = await bilden(({ fas }) => fas === 'avgjord');
  assert.ok(sprites.bilder.slice(antal).every(({ version }) => version > hogst));
  assert.deepEqual([avgjord.runda, avgjord.dealerkort, avgjord.platser[0]!.saldo, avgjord.platser[0]!.hander], [
    given.roundId, ['9♦', '8♣'], SALDO + 10_000, [{ nr: 1, kort: ['10♠', 'K♥'], utfall: 'vann' }],
  ]);
  // Efter omstarten börjar historiken och namnet om, tills spelaren hörs av igen.
  assert.deepEqual([avgjord.platser[0]!.namn, avgjord.platser[0]!.historik.sittning.hander <= 1], [`Spelare ${PLATS + 1}`, true]);
  assert.ok(sprites.bilder.every((bild) => bild.fas === 'avgjord' || !JSON.stringify(bild).includes('8♣')));

  const { rows: rorelser } = await bas.admin.query('SELECT kind, amount_minor AS belopp FROM play.ledger WHERE player_id = $1 ORDER BY id', [A1]);
  assert.deepEqual(rorelser.map(({ kind, belopp }) => [kind, Number(belopp)]), [['start_credit', SALDO], ['stake', -10_000], ['payout', 20_000]]);
});
