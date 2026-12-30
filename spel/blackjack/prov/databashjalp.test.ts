// Uppställningen för databasproven: ett utlagt spel går att spela, varje ingrepp gör det som det säger, och böckernas krok
// fäller ett prov som lämnar fel efter sig.
import assert from 'node:assert/strict';
import { type TestContext, test } from 'node:test';
import { ID } from '@scout/prov-fixtur';
import { provversion } from '@scout/prov-fixtur/bordslager';
import { RESULT_HOLD_MS } from '../spelbord/koordinator.ts';
import { bordMot, korningen, nekas, SPELARE } from './bordshjalp.ts';
import {
  allt, lagret, laggInVersion, laggSko, laggUtSpel, nyVersion, pglite, provaBocker, riktig, sattBolaget, sattSpelet, START, taBortBolaget,
  taBortSpelet, vantarPaLas,
} from './databashjalp.ts';

/** Bolag A:s spelare, och Scouts. Båda har SEK. */
const { ett, tre: scouts } = SPELARE;

test('ett utlagt spel går att spela som spelserver, och en ny version gäller från nästa fönster', async (t) => {
  const bas = await pglite(t);
  const spel = await laggUtSpel(bas);
  const lager = lagret(bas);
  const bord = bordMot(lager, { start: START, bordId: spel.bordId });
  const versionen = await lager.read.version(spel.bordId);
  assert.deepEqual([versionen.gameId, versionen.version, versionen.sprak, versionen.granser.forval], [spel.spelId, 1, 'sv', 'casual']);
  assert.equal(await lager.read.oppet(spel.bordId), true);

  await bord.anslut(ett, [3]);
  await bord.satsa(ett, 3, 1000);
  // 20 mot dealerns 17.
  await laggSko(bas, spel.bordId, ['10', '10', 'K', '7']);
  await bord.klar(ett);
  assert.equal(await nyVersion(bas, spel, { sprak: 'en', forval: 'prive' }), 2);
  const klar = await bord.spelaKlart();
  assert.deepEqual([klar.phase, klar.configVersion, klar.me.available], ['settled', 1, 101_000]);
  const { rows } = await bas.admin.query(
    'SELECT game_id, player_id, staked_minor, returned_minor, currency FROM play.settlements',
  );
  assert.deepEqual(rows, [{ game_id: spel.spelId, player_id: ett, staked_minor: 1000, returned_minor: 2000, currency: 'SEK' }]);

  // Samma nej som i minnet, och inget är sparat.
  const fore = await allt(bas);
  assert.deepEqual([fore.rounds?.length, fore.settlements?.length, fore.shoes?.length], [1, 1, 1]);
  await nekas(bord.skicka(ett, 'bet', { windowId: 'ett annat', seat: 3, field: 'main', chip: 1000 }), 'BETTING_CLOSED');
  assert.deepEqual(await allt(bas), fore);

  bord.tid += RESULT_HOLD_MS + 1;
  await bord.tomKlockan();
  const nasta = await bord.lage();
  assert.deepEqual([nasta.phase, nasta.configVersion, nasta.settings.language, nasta.settings.limits.min], ['bets', 2, 'en', 500]);
  assert.notDeepEqual(await allt(bas), fore);

  // Körningen, med en annan port mot samma databas, ser samma bord.
  const korning = await korningen(t, bord);
  await korning.pumpa();
  assert.deepEqual([korning.halsa().failed, korning.halsa().bord], [false, []]);
});

test('egna tal, paus, borttagning och ett stängt bolag når bordet', async (t) => {
  const bas = await pglite(t);
  const [forsta, andra] = [await laggUtSpel(bas), await laggUtSpel(bas, { sprak: 'en', forval: 'prive' })];
  assert.notEqual(forsta.bordId, andra.bordId);
  const { read } = lagret(bas);
  // Bolagets egen spelare. Hennes konto är detsamma vad som än händer med bolaget.
  const konto = async (): Promise<unknown> => {
    const { rows } = await bas.admin.query(
      'SELECT k.status AS konto, k.epoch, s.status AS spelare FROM identity.accounts k JOIN play.players s ON s.id = k.id WHERE k.id = $1', [ett],
    );
    return rows;
  };
  const aktivt = [{ konto: 'active', epoch: 1, spelare: 'active' }];
  const oppna = async (): Promise<boolean[]> => [await read.oppet(forsta.bordId), await read.oppet(andra.bordId), await read.oppet(ID.bord.bOppet)];

  const egna = {
    granser: { forval: 'borttagen', minMinor: 1100, maxMinor: 3300, sidoMaxMinor: 0, pafyllningMinor: 1300, markerMinor: [1100, 2200] },
    tider: { insatsMs: 7000, beslutMs: 3000, ledMs: 0, kortMs: 1 },
  };
  assert.equal(await laggInVersion(bas, forsta, egna), 2);
  const { granser, tider, version, sceneId } = await read.version(forsta.bordId);
  assert.deepEqual({ granser, tider, version, sceneId }, { ...egna, version: 2, sceneId: ID.scener.scen1 });
  // Proven i minnet räknar med den här, men den går aldrig att lägga ut.
  await assert.rejects(laggInVersion(bas, forsta, provversion()), { constraint: 'game_versions_smallest_chip' });
  // Publiceringens egen kod fortsätter där.
  assert.equal(await nyVersion(bas, forsta), 3);

  assert.deepEqual(await oppna(), [true, true, true]);
  await sattSpelet(bas, forsta, 'paused');
  assert.deepEqual(await oppna(), [false, true, true]);
  await sattSpelet(bas, forsta, 'live');
  await sattBolaget(bas, 'suspended');
  assert.deepEqual([await oppna(), await konto()], [[false, false, true], aktivt]);
  await sattBolaget(bas, 'active');
  await taBortSpelet(bas, forsta);
  assert.deepEqual(await oppna(), [false, true, true]);
  await taBortBolaget(bas);
  assert.deepEqual([await oppna(), await konto()], [[false, false, true], aktivt]);
  assert.equal((await read.funds(scouts)).available, 100_000);
});

test('böckernas krok fäller ett prov som lämnar fel efter sig, och stänger databasen före felet', async (t) => {
  for (const bocker of [undefined, false]) {
    const krokar: (() => Promise<void>)[] = [];
    const inre = { after: (krok: () => Promise<void>) => krokar.push(krok) } as unknown as TestContext;
    // Faller provet innan krokarna har körts stänger det ändå databasen.
    t.after(async () => {
      for (const krok of krokar.slice(1)) await krok();
    });
    const bas = await pglite(inre, { bocker });
    await bas.admin.query('ALTER TABLE play.players DISABLE TRIGGER USER');
    await bas.admin.query('UPDATE play.players SET balance_minor = balance_minor + 100 WHERE id = $1', [ett]);
    if (bocker === false) {
      await krokar[0]!();
      await bas.admin.query('SELECT 1');
    } else {
      await assert.rejects(krokar[0]!(), /böckerna stämmer inte/);
      await assert.rejects(bas.admin.query('SELECT 1'), /closed/);
    }
  }
  // Utan en öppnad databas finns inget att pröva: felet som fällde provet får inte döljas.
  const krokar: (() => Promise<void>)[] = [];
  provaBocker({ after: (krok: () => Promise<void>) => krokar.push(krok) } as unknown as TestContext);
  await krokar[0]!();
});

test('i riktig PostgreSQL är varje pool en egen anslutning, och ett bord som någon annan låser väntar', async (t) => {
  const bas = await riktig(t);
  const spel = await laggUtSpel(bas);
  const bord = bordMot(lagret(bas, { pool: bas.som('spelserver', { max: 1 }) }), { start: START, bordId: spel.bordId });
  assert.match(bas.adress('spelserver'), /^postgres/);
  assert.match(bas.ca, /BEGIN CERTIFICATE/);

  // En klient och inte transaktion(): bordets anrop hade ärvt den transaktionen, och en annan pool i den nekas.
  const haller = await bas.som('spelserver', { max: 1 }).connect();
  try {
    await haller.query('BEGIN');
    await haller.query('SELECT FROM play.tables WHERE id = $1 FOR UPDATE', [spel.bordId]);
    const vantande = bord.anslut(ett, [0]);
    await vantarPaLas(bas, 1);
    await haller.query('COMMIT');
    await vantande;
  } finally {
    haller.release();
  }
  assert.deepEqual((await bord.lage()).me.seats, [0]);
});
