// Tillträdet till ett bord: samma svar i varje läge, och ett databasfel blir aldrig ett nej.
// Ett tal inom parentes är raden i det gamla provet, test/rooms/shared-room-access.mjs.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Databaspool, type Las, SakertFel, saktDatabasfel, type Svar, transaktion, type Tx } from '@scout/grund-databas';
import { type Aktor, skyddad, type SpelarAktor } from '@scout/grund-konton/kanal';
import { type Behorighetsfraga, skapaBordslager } from '@scout/grund-spelbord';
import type { Stangningsskal } from '@scout/spel-blackjack/kontrakt/kommandon';
import { skapaKoordinator } from '@scout/spel-blackjack/spelbord';
import { ID } from '@scout/prov-fixtur';
import { provaktor, type Provperson } from '@scout/prov-fixtur/aktor';
import { deterministicRandom } from '@scout/prov-fixtur/slump';
import { behorig, gallerFortfarande, type Kommandobevis, provaBindning, TilltradeFel } from '../kanal/tilltrade.ts';
import type { Bindning } from '../typer.ts';
import { bindningen, BORD, chefen, latsadKanal, PUBLIK, sparradPool, spelaren, START } from './hjalp.ts';
import { nyBas, type Provbas, startaSpelserver } from './starta.ts';

const SLAG = 'blackjack';
type Utfall = Stangningsskal | 'ja';

/** 'ja', eller skälet till ett nej. Allt annat än ett nej kastas vidare. */
async function utfall(arbete: Promise<unknown>): Promise<Utfall> {
  try {
    await arbete;
    return 'ja';
  } catch (fel) {
    if (!(fel instanceof TilltradeFel)) throw fel;
    assert.deepEqual([fel.status, fel.kod], [403, fel.skal]);
    return fel.skal;
  }
}

// Borden, spelarna och lägena ----------------------------------------------------------------------------------------

type Plats = Pick<Bindning, 'bordId' | 'bolagId' | 'spelId'>;
const plats = (namn: 'oppet' | 'pausat' | 'borttaget' | 'bOppet'): Plats =>
  ({ bordId: ID.bord[namn], spelId: ID.spel[namn], bolagId: namn === 'bOppet' ? ID.bolag.b : ID.bolag.a });
const OPPET = plats('oppet');
/** Rätt form, men inget bord. */
const SAKNAS: Plats = { ...OPPET, bordId: '00000000-0000-4000-8000-0000000005ff' };

async function logga(bas: Provbas, vem: Provperson): Promise<{ aktor: SpelarAktor; kaka: string }> {
  const { aktor, huvuden } = await provaktor(bas, vem);
  assert.ok(aktor.slag === 'player');
  return { aktor, kaka: huvuden.get('cookie')! };
}

const beviset = (bindning: Bindning, val: Partial<Kommandobevis> = {}): Kommandobevis =>
  ({ bindning, slag: SLAG, avbryt: new AbortController().signal, lasta: [], nekad: null, ...val });
/** Frågan som lagret ställer om aktörens eget kommando vid bindningens bord. */
function fragan(authority: Kommandobevis, val: Partial<Behorighetsfraga> = {}): Behorighetsfraga {
  const { aktor: { kontoId }, bordId } = authority.bindning;
  return { spelareId: kontoId, bordId, commandId: randomUUID(), authority, lockedPlayers: [kontoId], ...val };
}

/**
 * Prövningens lägen. Kommandot och anslutningen frågar likadant med poolen. Omläsningen frågar med sin bindning, och det
 * sista står under bordets och spelarens lås. Att servern frågar i alla fyra prövas sist i filen.
 */
function lagen(bas: Provbas) {
  const pool = bas.som('spelserver');
  const lager = skapaBordslager({ pool, behorig });
  const lage = {
    fraga: ({ aktor, bordId }: Bindning, slag = SLAG) => utfall(provaBindning(pool, aktor, bordId, slag)),
    omlasning: (bindning: Bindning, slag = SLAG) => utfall(gallerFortfarande(pool, bindning, slag)),
    async underLas(bindning: Bindning, slag = SLAG): Promise<Utfall> {
      const bevis = beviset(bindning, { slag });
      const fraga = fragan(bevis);
      const plan = { rooms: [fraga.bordId], players: [fraga.spelareId] };
      const svar = await lager.runLocked(plan, 'kommando', (enhet) => enhet.behorighet(fraga));
      assert.equal(svar, bevis.nekad === null);
      return bevis.nekad ? utfall(Promise.reject(bevis.nekad)) : 'ja';
    },
  };
  const svaren = async (bindning: Bindning, slag?: string): Promise<Record<keyof typeof lage, Utfall>> => ({
    fraga: await lage.fraga(bindning, slag), omlasning: await lage.omlasning(bindning, slag), underLas: await lage.underLas(bindning, slag),
  });
  /** Varje läge ger samma svar. */
  async function alla(bindning: Bindning, vantat: Utfall, vad: string, slag?: string): Promise<void> {
    assert.deepEqual(await svaren(bindning, slag), { fraga: vantat, omlasning: vantat, underLas: vantat }, vad);
  }
  return { pool, ...lage, svaren, alla };
}

type Inlagg = { fore?: (sql: string) => unknown; efter?: (sql: string) => unknown; rader?: (sql: string) => [] | undefined };
/** Samma transaktion eller pool, med något före eller efter varje fråga. rader ersätter svaret. */
function medInlagg(db: Las, { fore, efter, rader }: Inlagg): Tx {
  const query = async (sql: string, varden?: readonly unknown[]): Promise<Svar> => {
    await fore?.(sql);
    const svar = await db.query(sql, varden);
    await efter?.(sql);
    return { ...svar, rows: rader?.(sql) ?? svar.rows };
  };
  return { lage: 'skriv', query: query as Tx['query'] };
}

const stangBolaget = (bas: Provbas, bolag: string, lage = 'suspended'): Promise<unknown> =>
  bas.admin.query('UPDATE identity.operators SET status = $2 WHERE id = $1', [bolag, lage]);
const pausaSpelet = (bas: Provbas, av: string | null): Promise<unknown> =>
  bas.admin.query('UPDATE publish.games SET status = $2, paused_by = $3 WHERE id = $1', [OPPET.spelId, av ? 'paused' : 'live', av]);
const tabortSessionen = (bas: Provbas, { session }: Aktor): Promise<unknown> =>
  bas.admin.query('DELETE FROM identity.sessions WHERE digest = $1', [session]);

/** En ny version av spelet, som en kopia av den aktuella i ett spel hos samma bolag. */
async function laggVersion(bas: Provbas, spelId: string, version: number, forlaga: string): Promise<void> {
  await bas.admin.query(
    `INSERT INTO publish.game_versions (game_id, version, operator_id, scene_id, scene_version, language, limit_preset, min_minor, max_minor,
       side_max_minor, refill_minor, chips_minor, bet_ms, action_ms, lead_ms, card_ms, request_id, published_by)
     SELECT $1, $2, operator_id, scene_id, scene_version, language, limit_preset, min_minor, max_minor, side_max_minor, refill_minor,
       chips_minor, bet_ms, action_ms, lead_ms, card_ms, gen_random_uuid(), published_by
     FROM publish.game_versions WHERE game_id = $3 ORDER BY version DESC LIMIT 1`,
    [spelId, version, forlaga],
  );
  await bas.admin.query('UPDATE publish.games SET current_version = $2 WHERE id = $1', [spelId, version]);
}
const oppnaSpelet = (bas: Provbas, { spelId }: Plats): Promise<unknown> =>
  bas.admin.query("UPDATE publish.games SET status = 'live' WHERE id = $1", [spelId]);

/** Ett utkast i kronor hos förlagans bolag, med version 1. Databasen skapar bordet när spelet får sin första version. */
async function nyttUtkast(bas: Provbas, { bolagId, spelId: forlaga }: Plats): Promise<Plats> {
  const spelId = randomUUID();
  await bas.admin.query(
    `INSERT INTO publish.games (id, operator_id, kind, name, currency, status, create_request_id)
     VALUES ($1, $2, 'blackjack', 'Utkastet', 'SEK', 'draft', gen_random_uuid())`,
    [spelId, bolagId],
  );
  await laggVersion(bas, spelId, 1, forlaga);
  const { rows: [bord] } = await bas.admin.query<{ id: string }>('SELECT id FROM play.tables WHERE game_id = $1', [spelId]);
  return { bolagId, spelId, bordId: bord!.id };
}

/** Allt som spelet har sparat. */
async function sparat({ admin }: Provbas): Promise<Record<string, unknown>> {
  const { rows } = await admin.query<{ namn: string }>(
    "SELECT table_name AS namn FROM information_schema.tables WHERE table_schema = 'play' AND table_type = 'BASE TABLE' ORDER BY 1");
  assert.ok(rows.length > 10);
  const allt: Record<string, unknown> = {};
  for (const { namn } of rows) allt[namn] = (await admin.query(`SELECT to_jsonb(t)::text AS rad FROM play.${namn} t ORDER BY 1`)).rows;
  return allt;
}

// Utan databas -------------------------------------------------------------------------------------------------------

test('ett id med fel form och fel sorts aktör nekas utan en fråga (441, 468)', async () => {
  const pool = sparradPool();
  for (const id of [`../${BORD}`, `${BORD}?aktor=annan`, `${BORD}/`, `%33${BORD.slice(1)}`, BORD.toUpperCase(), ` ${BORD}`, '', 'constructor']) {
    assert.equal(await utfall(provaBindning(pool, spelaren(), id, SLAG)), 'nekad', id);
  }
  for (const aktor of [chefen(), { ...chefen(), slag: 'operator' } as unknown as Aktor]) {
    assert.equal(await utfall(provaBindning(pool, aktor, BORD, SLAG)), 'nekad', aktor.slag);
  }
  assert.deepEqual(pool.fragor, []);
  // Rätt form och rätt aktör når databasen.
  await assert.rejects(provaBindning(pool, spelaren(), BORD, SLAG), /får inte nå databasen/);
  assert.equal(pool.fragor.length, 1);
});

test('fel sorts aktör, någon annans konto, ett annat bord och en spelare utan lås nekas under lås utan en fråga', async () => {
  const tx: Tx & { fragor: readonly string[] } = Object.assign(sparradPool(), { lage: 'skriv' as const });
  const annan = randomUUID();
  const ratt = beviset(bindningen());
  const { kontoId } = ratt.bindning.aktor;
  const scout = beviset(bindningen({ aktor: chefen() as unknown as SpelarAktor }));
  const fall: [string, Behorighetsfraga][] = [
    ['fel sorts aktör', fragan(scout)],
    ['någon annans konto', fragan(ratt, { spelareId: annan, lockedPlayers: [kontoId, annan] })],
    ['ett annat bord', fragan(ratt, { bordId: annan })],
    ['utan lås', fragan(ratt, { lockedPlayers: [annan] })],
    ['inga lås alls', fragan(ratt, { lockedPlayers: [] })],
  ];
  for (const [vad, fraga] of fall) {
    const bevis = fraga.authority as Kommandobevis;
    bevis.nekad = null;
    assert.equal(await behorig(tx, fraga), false, vad);
    assert.equal((bevis.nekad as TilltradeFel | null)?.skal, 'nekad', vad);
    assert.equal(bevis.lasta, fraga.lockedPlayers, vad);
  }
  assert.deepEqual(tx.fragor, []);

  // Ett anrop till med en större låsplan: det förra svaret är borta. Här faller databasen, och det är inget nej.
  const storre = fragan(ratt, { lockedPlayers: [kontoId, annan] });
  await assert.rejects(behorig(tx, storre), /får inte nå databasen/);
  assert.equal(ratt.nekad, null);
  assert.equal(ratt.lasta, storre.lockedPlayers);
});

// Mot databasen ------------------------------------------------------------------------------------------------------

test('bindningen är spelets bolag, bordet och spelet, och prövningen skriver inget (451, 493, 574)', async (t) => {
  const bas = await nyBas(t);
  const { pool, alla } = lagen(bas);
  const { aktor: a1 } = await logga(bas, 'a1');
  const { aktor: scout1 } = await logga(bas, 'scout1');
  for (const aktor of [a1, scout1]) {
    // Databasen nekar varje skrivning i en läsande transaktion.
    const bindning = await transaktion(pool, async (tx) => {
      const ny = await provaBindning(tx, aktor, OPPET.bordId, SLAG);
      await gallerFortfarande(tx, ny, SLAG);
      return ny;
    }, { lage: 'las' });
    assert.deepEqual(bindning, { aktor, ...OPPET });
    assert.equal(bindning.aktor, aktor);
    assert.ok(Object.isFrozen(bindning));
  }

  // En ny version av spelet ändrar varken bolaget, bordet eller spelet, så den som sitter får sitta kvar.
  const fore = await provaBindning(pool, a1, OPPET.bordId, SLAG);
  await laggVersion(bas, OPPET.spelId, 3, OPPET.spelId);
  await alla(fore, 'ja', 'efter en ny version');
  assert.deepEqual(await provaBindning(pool, a1, OPPET.bordId, SLAG), fore);
});

test('rätt spelare släpps in och fel nekas, med samma svar i varje läge (468, 574, 586, 612)', async (t) => {
  const bas = await nyBas(t);
  const { alla } = lagen(bas);
  const [pausat, borttaget, bOppet] = [plats('pausat'), plats('borttaget'), plats('bOppet')];
  // Fixturens två bolag har olika valuta. Här är bolaget det enda som skiljer A:s spelare från spelet.
  const bKronor = await nyttUtkast(bas, bOppet);
  await oppnaSpelet(bas, bKronor);
  const fall: [Provperson, [vad: string, vid: Plats, vantat: Utfall][]][] = [
    ['a1', [
      ['eget bolag', OPPET, 'ja'], ['annat bolag, samma valuta', bKronor, 'nekad'], ['annat bolag', bOppet, 'nekad'], ['inget bord', SAKNAS, 'nekad'],
      ['pausat', pausat, 'spelet_stangt'], ['borttaget', borttaget, 'spelet_stangt'],
    ]],
    // Bolaget och valutan nekar före spelets läge, så att svaret inte berättar om ett annat bolags spel.
    ['b1', [['eget bolag', bOppet, 'ja'], ['annat bolag', OPPET, 'nekad'], ['annat bolags pausade spel', pausat, 'nekad']]],
    ['scout1', [['Scout hos A', OPPET, 'ja'], ['Scout hos B', bKronor, 'ja'], ['fel valuta', bOppet, 'nekad'], ['pausat', pausat, 'spelet_stangt']]],
    ['scout2', [['Scout hos B', bOppet, 'ja'], ['fel valuta', OPPET, 'nekad'], ['fel valuta, pausat', pausat, 'nekad']]],
  ];
  for (const [vem, borden] of fall) {
    const { aktor } = await logga(bas, vem);
    for (const [vad, vid, vantat] of borden) await alla({ aktor, ...vid }, vantat, `${vem}: ${vad}`);
    if (vem === 'a1') await alla({ aktor, ...OPPET }, 'nekad', 'fel speltyp', 'roulette');
  }
});

test('spelet pausas, bolaget stängs eller spelaren spärras medan spelaren sitter vid bordet (219, 468)', async (t) => {
  const bas = await nyBas(t);
  const { pool, svaren, alla } = lagen(bas);
  const { aktor } = await logga(bas, 'a1');
  const { aktor: scout1 } = await logga(bas, 'scout1');
  const bindning = await provaBindning(pool, aktor, OPPET.bordId, SLAG);
  const gast = await provaBindning(pool, scout1, OPPET.bordId, SLAG);
  const bada = async (vantat: Utfall, vad: string): Promise<void> => {
    await alla(bindning, vantat, vad);
    await alla(gast, vantat, `${vad}, Scouts spelare`);
  };
  await bada('ja', 'öppet');
  await pausaSpelet(bas, 'scout');
  await bada('spelet_stangt', 'pausat');
  await pausaSpelet(bas, null);
  await bada('ja', 'öppet igen');
  await stangBolaget(bas, ID.bolag.a);
  await bada('spelet_stangt', 'bolaget stängt');
  await stangBolaget(bas, ID.bolag.a, 'active');
  await bada('ja', 'bolaget öppet igen');

  // En spärr avslutar också sessionen, och den prövas först vid en omläsning.
  await bas.admin.query("UPDATE play.players SET status = 'blocked' WHERE id = $1", [aktor.kontoId]);
  assert.deepEqual(await svaren(bindning), { fraga: 'spelaren_stangd', omlasning: 'utloggad', underLas: 'spelaren_stangd' });
  await alla(gast, 'ja', 'bara den ena är spärrad');
});

test('ett utkast finns inte för någon spelare förrän det öppnas, och bordet bredvid påverkas inte (478)', async (t) => {
  const bas = await nyBas(t);
  const { svaren, alla } = lagen(bas);
  const { aktor } = await logga(bas, 'a1');
  const { aktor: scout1 } = await logga(bas, 'scout1');
  const utkast = await nyttUtkast(bas, OPPET);
  for (const vem of [aktor, scout1]) await alla({ aktor: vem, ...utkast }, 'nekad', 'utkast');
  await alla({ aktor, ...OPPET }, 'ja', 'bordet bredvid');
  await oppnaSpelet(bas, utkast);
  await alla({ aktor, ...utkast }, 'ja', 'öppnat');

  // Två öppna bord hos samma bolag: en bindning gäller bara sitt eget.
  const annatSpel = { aktor, ...OPPET, bordId: utkast.bordId };
  assert.deepEqual(await svaren(annatSpel), { fraga: 'ja', omlasning: 'nekad', underLas: 'nekad' });
});

test('en bindning med ett annat bolag eller spel än bordets nekas (499)', async (t) => {
  const bas = await nyBas(t);
  const { pool, omlasning, underLas } = lagen(bas);
  const { aktor } = await logga(bas, 'a1');
  const ratt = await provaBindning(pool, aktor, OPPET.bordId, SLAG);
  for (const andrat of [{ bolagId: ID.bolag.b }, { bolagId: ID.bolag.scout }, { spelId: ID.spel.pausat }, { spelId: ID.spel.bOppet }]) {
    const fel = { ...ratt, ...andrat };
    assert.deepEqual([await omlasning(fel), await underLas(fel)], ['nekad', 'nekad'], JSON.stringify(andrat));
  }
  assert.deepEqual([await omlasning(ratt), await underLas(ratt)], ['ja', 'ja']);
});

test('ett bord hos ett annat bolag och ett bord som inte finns ger exakt samma svar', async (t) => {
  const bas = await nyBas(t);
  const { pool } = lagen(bas);
  const { aktor, kaka } = await logga(bas, 'a1');
  const kronor = await nyttUtkast(bas, plats('bOppet'));
  await oppnaSpelet(bas, kronor);
  const svaret = async (bordId: string): Promise<unknown> => {
    const fel = await provaBindning(pool, aktor, bordId, SLAG).then(() => assert.fail('släpptes in'), (nej: unknown) => nej);
    assert.ok(fel instanceof TilltradeFel);
    const verk = skyddad(latsadKanal({ pool }), { yta: 'player' }, () => Promise.reject(fel));
    const svar = await verk(new Request(`${PUBLIK}/shared-room/${bordId}`, { headers: { origin: PUBLIK, cookie: kaka } }));
    const { begaran: _nr, ...kropp } = (await svar.json()) as Record<string, unknown>;
    return { namn: fel.name, text: fel.message, orsak: fel.cause, falt: { ...fel }, status: svar.status, huvuden: [...svar.headers], kropp };
  };
  const inget = await svaret(SAKNAS.bordId);
  for (const bordId of [kronor.bordId, ID.bord.bOppet]) assert.deepEqual(await svaret(bordId), inget);
  await stangBolaget(bas, ID.bolag.b);
  assert.deepEqual(await svaret(kronor.bordId), inget, 'också när det andra bolaget är stängt');
});

test('en session som är återkallad eller ändrad nekas innan bordet läses (461)', async (t) => {
  const bas = await nyBas(t);
  const { pool, underLas } = lagen(bas);
  const andringar: [string, (aktor: SpelarAktor) => Promise<unknown>][] = [
    ['återkallad', (aktor) => tabortSessionen(bas, aktor)],
    ['utgången', ({ session }) => bas.admin.query("UPDATE identity.sessions SET expires_at = '2020-01-01Z' WHERE digest = $1", [session])],
    ['kortad', ({ session }) =>
      bas.admin.query("UPDATE identity.sessions SET expires_at = expires_at - interval '1 second' WHERE digest = $1", [session])],
    ['någon annans', ({ session }) =>
      bas.admin.query('UPDATE identity.sessions SET account_id = $2 WHERE digest = $1', [session, ID.spelare.a2])],
    // Databasen höjer kontots epok när lösenordet byts.
    ['nytt lösenord', ({ kontoId }) =>
      bas.admin.query('UPDATE identity.accounts SET password_hash = reverse(password_hash) WHERE id = $1', [kontoId])],
  ];
  for (const [vad, andra] of andringar) {
    const { aktor } = await logga(bas, 'a1');
    const bindning = await provaBindning(pool, aktor, OPPET.bordId, SLAG);
    assert.equal(await utfall(gallerFortfarande(pool, bindning, SLAG)), 'ja', vad);
    await andra(aktor);
    const fragor: string[] = [];
    const db = medInlagg(pool, { fore: (sql) => fragor.push(sql) });
    assert.equal(await utfall(gallerFortfarande(db, bindning, SLAG)), 'utloggad', vad);
    assert.ok(fragor.length > 0 && fragor.every((sql) => !/\b(?:play|publish)\./.test(sql)), vad);
    assert.equal(await underLas(bindning), 'utloggad', vad);
  }
});

test('en session som återkallas medan kommandot prövas nekas, för den prövas sist (516)', async (t) => {
  const bas = await nyBas(t);
  const { pool } = lagen(bas);
  for (const andra of [
    (aktor: Aktor) => tabortSessionen(bas, aktor),
    ({ session }: Aktor) => bas.admin.query("UPDATE identity.sessions SET expires_at = '2020-01-01Z' WHERE digest = $1", [session]),
    ({ session }: Aktor) => bas.admin.query('UPDATE identity.sessions SET account_id = $2 WHERE digest = $1', [session, ID.spelare.a2]),
  ]) {
    const { aktor } = await logga(bas, 'a1');
    const bevis = beviset(await provaBindning(pool, aktor, OPPET.bordId, SLAG));
    const fragor: string[] = [];
    const svar = await transaktion(pool, (tx) => behorig(medInlagg(tx, {
      fore: (sql) => fragor.push(sql),
      // Bolagen är det sista som tillträdet läser.
      efter: (sql) => (sql.includes('FROM identity.operators') ? andra(aktor) : undefined),
    }), fragan(bevis)));
    assert.deepEqual([svar, bevis.nekad?.skal], [false, 'utloggad']);
    const [sistaLasningen, forstaLaset] =
      [fragor.findLastIndex((sql) => /\b(?:play|publish)\.|identity\.operators/.test(sql)), fragor.findIndex((sql) => /FOR SHARE|_lock/.test(sql))];
    assert.ok(sistaLasningen >= 0 && forstaLaset > sistaLasningen, 'kontots och sessionens lås tas sist');
  }
});

test('ett avbrutet kommando är varken ett ja eller ett nej, och tar inga lås (522)', async (t) => {
  const bas = await nyBas(t);
  const { pool } = lagen(bas);
  const { aktor } = await logga(bas, 'a1');
  const bindning = await provaBindning(pool, aktor, OPPET.bordId, SLAG);

  const tidigt = beviset(bindning, { avbryt: AbortSignal.abort() });
  const tx = Object.assign(sparradPool(), { lage: 'skriv' as const });
  await assert.rejects(behorig(tx, fragan(tidigt)), { name: 'AbortError' });
  assert.deepEqual([tx.fragor, tidigt.nekad], [[], null]);

  const styr = new AbortController();
  const under = beviset(bindning, { avbryt: styr.signal });
  const fragor: string[] = [];
  await assert.rejects(transaktion(pool, (oppen) => behorig(medInlagg(oppen, {
    fore: (sql) => fragor.push(sql), efter: () => styr.abort(),
  }), fragan(under))), { name: 'AbortError' });
  assert.equal(under.nekad, null);
  assert.ok(fragor.length > 0 && fragor.every((sql) => !/identity\.(?:accounts|sessions)|_lock/.test(sql)));
});

test('ett databasfel i vilken fråga som helst är 503 och aldrig ett nej (507)', async (t) => {
  const bas = await nyBas(t);
  const { pool } = lagen(bas);
  const { aktor } = await logga(bas, 'a1');
  const bindning = await provaBindning(pool, aktor, OPPET.bordId, SLAG);
  const bevis = beviset(bindning);
  const lage: [string, (db: Tx) => Promise<unknown>][] = [
    ['fråga', (db) => provaBindning(db, aktor, OPPET.bordId, SLAG)],
    ['omläsning', (db) => gallerFortfarande(db, bindning, SLAG)],
    ['under lås', async (db) => assert.equal(await behorig(db, fragan(bevis)), true)],
  ];
  for (const [vad, prova] of lage) {
    /** Den fråga som har numret faller, som när databasen startar om. Svarar med antalet frågor. */
    const kor = async (faller: number): Promise<number> => {
      let nr = 0;
      const fore = (): void => {
        if (++nr === faller) throw Object.assign(new Error('Databasen startar om.'), { code: '57P01' });
      };
      await transaktion(pool, (tx) => prova(medInlagg(tx, { fore })));
      return nr;
    };
    const antal = await kor(0);
    assert.ok(antal >= 4, vad);
    for (let nr = 1; nr <= antal; nr++) {
      await assert.rejects(kor(nr), (fel) => {
        assert.ok(!(fel instanceof TilltradeFel), `${vad}, fråga ${nr}: felet blev ett nej`);
        assert.equal((fel instanceof SakertFel ? fel : saktDatabasfel(fel)).status, 503, `${vad}, fråga ${nr}`);
        return true;
      });
      assert.equal(bevis.nekad, null, `${vad}, fråga ${nr}`);
    }
  }

  // Databasens främmande nycklar gör att raderna alltid finns. Saknas de ändå släpps ingen in.
  const saknas = [
    ['play.players', 'spelaren_stangd'], ['play.tables', 'nekad'], ['publish.games', 'nekad'], ['identity.operators', 'nekad'],
  ] as const;
  for (const [tabell, skal] of saknas) {
    const db = medInlagg(pool, { rader: (sql) => (sql.includes(`FROM ${tabell} `) ? [] : undefined) });
    assert.equal(await utfall(provaBindning(db, aktor, OPPET.bordId, SLAG)), skal, tabell);
  }
});

test('innanför skyddad() prövas kakan först och bolaget sedan, och skälet följer med ut (528, 535, 624)', async (t) => {
  const bas = await nyBas(t);
  const { pool: riktig } = lagen(bas);
  const fragor: string[] = [];
  const pool: Databaspool = { ...sparradPool(), query: medInlagg(riktig, { fore: (sql) => fragor.push(sql) }).query };
  const kanal = latsadKanal({ pool, klocka: () => new Date(START) });
  const a1 = await logga(bas, 'a1');
  const b1 = await logga(bas, 'b1');
  async function svaret(cookie: string | null): Promise<[number, unknown]> {
    const verk = skyddad(kanal, { yta: 'player' }, async (aktor) => {
      const { bolagId, bordId } = await provaBindning(pool, aktor, OPPET.bordId, SLAG);
      return Response.json({ kod: null, bolagId, bordId });
    });
    fragor.length = 0;
    const huvuden = { origin: PUBLIK, ...(cookie === null ? {} : { cookie }) };
    const svar = await verk(new Request(`${PUBLIK}/shared-room/${OPPET.bordId}`, { headers: huvuden }));
    return [svar.status, ((await svar.json()) as { kod: unknown }).kod];
  }
  const lasteSpel = (): boolean => fragor.some((sql) => /\b(?:play|publish)\./.test(sql));

  assert.deepEqual(await svaret(a1.kaka), [200, null]);
  assert.ok(lasteSpel());
  const kakor = {
    ingen: null, dubbel: `${a1.kaka}; ${a1.kaka}`, 'för lång': `${a1.kaka}0`, 'okänd nyckel': a1.kaka.replace(/=.*/, `=${'0'.repeat(64)}`),
  };
  for (const [vad, cookie] of Object.entries(kakor)) {
    assert.deepEqual(await svaret(cookie), [401, 'ej_inloggad'], vad);
    assert.ok(!lasteSpel(), vad);
  }
  // Ett annat bolag får kontraktets skäl, och bordets läge läses aldrig.
  assert.deepEqual(await svaret(b1.kaka), [403, 'nekad']);
  assert.ok(fragor.every((sql) => !/\bstate\b|play\.(?!players|tables)/.test(sql)));
  await stangBolaget(bas, ID.bolag.a);
  assert.deepEqual(await svaret(a1.kaka), [403, 'spelet_stangt']);
  await tabortSessionen(bas, a1.aktor);
  assert.deepEqual(await svaret(a1.kaka), [401, 'ej_inloggad']);
});

// Med koordinatorn ---------------------------------------------------------------------------------------------------

/** Sätter spelaren på en ledig plats vid ett bord som spelaren aldrig har suttit vid. */
const sattDig = (plats: number) => ({ commandId: randomUUID(), op: 'join', memberGen: 0, seats: [plats], seatGens: { [plats]: 0 } });

/** Koordinatorn med samma behorig som servern. */
function bordet(bas: Provbas, pool: Databaspool) {
  const store = skapaBordslager({ pool, behorig });
  const koordinator = skapaKoordinator({ store, clock: () => START, random: deterministicRandom('tillträdet') });
  return { koordinator, sattDig: (roomId: string, plats: number) => ({ roomId, ...sattDig(plats) }) };
}

test('ett kommando klarar sig med en enda anslutning till databasen', { timeout: 60_000 }, async (t) => {
  const bas = await nyBas(t);
  const pool = bas.som('spelserver', { max: 1 });
  const { koordinator, sattDig } = bordet(bas, pool);
  const { aktor } = await logga(bas, 'a1');
  const bevis = beviset(await provaBindning(pool, aktor, OPPET.bordId, SLAG));
  const { replay } = await koordinator.command({ actorId: aktor.kontoId, authority: bevis }, sattDig(OPPET.bordId, 1));
  assert.equal(replay, false);
  assert.deepEqual([bevis.lasta, bevis.nekad], [[aktor.kontoId], null]);
  await stangBolaget(bas, ID.bolag.a);
  await assert.rejects(koordinator.command({ actorId: aktor.kontoId, authority: bevis }, sattDig(OPPET.bordId, 1)), { code: 'AUTHORITY_REJECTED' });
  assert.equal(bevis.nekad?.skal, 'spelet_stangt');
});

test('ett nekat kommando når varken kvittot eller pengarna, inte heller vid ett omförsök', async (t) => {
  const bas = await nyBas(t);
  const { pool } = lagen(bas);
  const { koordinator, sattDig } = bordet(bas, pool);
  const [a1, a2, b1] = [await logga(bas, 'a1'), await logga(bas, 'a2'), await logga(bas, 'b1')].map(({ aktor }) => aktor) as
    [SpelarAktor, SpelarAktor, SpelarAktor];
  const bindning = await provaBindning(pool, a1, OPPET.bordId, SLAG);
  const forsta = sattDig(OPPET.bordId, 1);
  await koordinator.command({ actorId: a1.kontoId, authority: beviset(bindning) }, forsta);
  const omforsok = await koordinator.command({ actorId: a1.kontoId, authority: beviset(bindning) }, forsta);
  assert.equal(omforsok.replay, true);

  const fore = await sparat(bas);
  async function nekas(
    vad: string, authority: Kommandobevis, vantat: Stangningsskal, kommandon: readonly object[], actorId = a1.kontoId,
  ): Promise<void> {
    for (const kommando of kommandon) {
      await assert.rejects(koordinator.command({ actorId, authority }, kommando), { code: 'AUTHORITY_REJECTED' }, vad);
      assert.equal(authority.nekad?.skal, vantat, vad);
    }
    assert.deepEqual(await sparat(bas), fore, vad);
  }
  const bada = [forsta, sattDig(OPPET.bordId, 2)];
  await nekas('en annan spelares session', beviset(await provaBindning(pool, a2, OPPET.bordId, SLAG)), 'nekad', bada);
  await nekas('ett annat bolags spelare', beviset({ aktor: b1, ...OPPET }), 'nekad', [sattDig(OPPET.bordId, 2)], b1.kontoId);
  await nekas('ett annat bord än bindningens', beviset(bindning), 'nekad', [sattDig(ID.bord.bOppet, 1)]);
  await stangBolaget(bas, ID.bolag.a);
  await nekas('bolaget är stängt', beviset(bindning), 'spelet_stangt', bada);
  await stangBolaget(bas, ID.bolag.a, 'active');
  await tabortSessionen(bas, a1);
  await nekas('sessionen är återkallad', beviset(bindning), 'utloggad', bada);
});

// Genom servern ------------------------------------------------------------------------------------------------------

test('bolaget stängs: kommandot, anslutningen, omläsningen och prövningen under lås ger samma nej', { timeout: 90_000 }, async (t) => {
  const bas = await nyBas(t);
  const anslutna: unknown[] = [];
  const server = await startaSpelserver(t, bas, { logga: (rad) => void (rad.slag === 'bord_ansluten' && anslutna.push(rad)) });
  const [a1, a2] = [await logga(bas, 'a1'), await logga(bas, 'a2')];
  const kommando = async (kaka: string, plats: number): Promise<[number, unknown]> => {
    const svar = await server.fraga(`/api/shared-room/${OPPET.bordId}/command`, { kropp: sattDig(plats), huvuden: { cookie: kaka } });
    return [svar.status, (svar.json() as { kod?: unknown }).kod ?? null];
  };
  assert.deepEqual(await kommando(a1.kaka, 1), [200, null]);
  const oppen = server.anslut(OPPET.bordId, { cookie: a1.kaka });
  await oppen.ram(() => true);

  const svar: Record<string, unknown> = {};
  let underLas: Promise<[number, unknown]>;
  const haller = await bas.admin.connect();
  try {
    await haller.query('BEGIN');
    await haller.query('SELECT FROM play.tables WHERE id = $1 FOR UPDATE', [OPPET.bordId]);
    // Det här kommandot har klarat den första prövningen och väntar på bordets lås när bolaget stängs.
    underLas = kommando(a2.kaka, 2);
    await vantarPaLas(bas);
    await stangBolaget(bas, ID.bolag.a);
    // Nästa kommando nekas utan att vänta på låset, och en ny anslutning innan den är kopplad till bordet.
    svar.kommando = await kommando(a2.kaka, 3);
    const ny = server.anslut(OPPET.bordId, { cookie: a2.kaka });
    svar.anslutning = await ny.stangd;
    assert.deepEqual([ny.ramar, anslutna.length], [[], 1]);
  } finally {
    await haller.query('ROLLBACK');
    haller.release();
  }
  svar.underLas = await underLas;
  svar.omlasning = await oppen.stangd;
  const [nekat, stangd] = [[403, 'spelet_stangt'], { kod: 1008, skal: 'spelet_stangt' }];
  assert.deepEqual(svar, { kommando: nekat, anslutning: stangd, underLas: nekat, omlasning: stangd });
});

/** Väntar tills spelservern står på ett lås. */
async function vantarPaLas({ admin }: Provbas): Promise<void> {
  for (let nr = 0; nr < 200; nr++) {
    const { rows } = await admin.query(
      "SELECT FROM pg_stat_activity WHERE datname = current_database() AND usename = 'spelserver' AND wait_event_type = 'Lock'");
    if (rows.length > 0) return;
    await vanta(25);
  }
  assert.fail('kommandot kom aldrig fram till låset');
}
