// Hela vägen: startinnehållets kommando i en egen process, och sedan ett spel med den låsta scenen genom publiceringens
// dörrar. Det är precis det som demokommandot ska göra.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import type { Aktor } from '@scout/grund-bolag';
import { type Databaspool, transaktion, type Tx } from '@scout/grund-databas';
import { filsokvag, registreraFil } from '@scout/grund-filer';
import { lasSpelstart, sattLage, skapaSpel, tilldelaScen } from '@scout/grund-publicering';
import { FASTA, GRONT } from '@scout/innehall-bakgrunder/fasta';
import { sparaBakgrund } from '@scout/innehall-bakgrunder/lagring';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { MATT } from '@scout/innehall-bord/matt';
import { nyProvdatabas, type Provdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { provaktor } from '@scout/prov-fixtur/aktor';
import { frysDocka, frysStillbild, lasPublikScen, skapaScen } from '../lagring.ts';
import { STARTSCEN } from '../startscen.ts';
import { baraPublikt, dockscenen, fixturdocka, laggInDelar, nyFil, nyttBord, nyttId, nyttRum, publicera, publikDocka, taBortFil } from './hjalp.ts';

/** Ingen import: scenerna får inte läsa en tjänst. Provet startar kommandot som en människa gör. */
const KOMMANDO = join(import.meta.dirname, '../../../tjanster/dealerworker/jobb/startinnehall.ts');

/** Kommandots rader. Adressen går genom miljön och får aldrig synas i svaret. */
async function startinnehallet(t: TestContext, databas: Provdatabas): Promise<() => string[]> {
  const mapp = await mkdtemp(join(tmpdir(), 'scout-hela-vagen-'));
  t.after(() => rm(mapp, { recursive: true, force: true }));
  const certifikat = join(mapp, 'ca.crt');
  await writeFile(certifikat, databas.ca);
  const { NODE_ENV: _miljo, SCOUT_RUMSBILDER: _bilder, ...resten } = process.env;
  const env = { ...resten, SCOUT_STUDIO_ADRESS: databas.adress('studio'), NODE_EXTRA_CA_CERTS: certifikat };
  return () => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [KOMMANDO, '--filer', join(mapp, 'filer'), '--konto', ID.konton.scout], {
      encoding: 'utf8', timeout: 120_000, env, windowsHide: true,
    });
    assert.ok(!`${stdout}${stderr}`.includes(new URL(env.SCOUT_STUDIO_ADRESS).password), 'svaret bär lösenordet');
    assert.equal(status, 0, stderr);
    return stdout.trim().split(/\r?\n/);
  };
}

/** Så läser spelarens bord sin scen: id:t, versionen och bolagets val kommer alla ur spelets egen version. */
async function spelarensScen(webb: Databaspool, gameId: string) {
  const { sceneId, sceneVersion, backgroundId, tableDesignId } = await lasSpelstart(webb, gameId);
  return lasPublikScen(webb, sceneId, sceneVersion, baraPublikt, { bakgrund: backgroundId, bord: tableDesignId });
}

async function varld(t: TestContext) {
  const databas = await nyProvdatabas(t);
  await laggInFixtur(databas.admin);
  const webb = databas.som('webb');
  const inloggning = { som: () => webb };
  const { aktor: admin } = await provaktor(inloggning, 'aAdmin');
  const { aktor: lasare } = await provaktor(inloggning, 'aLasare');
  const { aktor: annat } = await provaktor(inloggning, 'bAdmin');
  const { aktor: utvecklare } = await provaktor(inloggning, 'scout', { vy: 'utvecklare' });
  const operatorId = ID.bolag.a;
  const skriv = <T>(arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(webb, arbete);
  return {
    databas, webb,
    tilldela: (sceneId: string, operatorIds: readonly string[] = [operatorId]) =>
      skriv((tx) => tilldelaScen(tx, utvecklare, { operatorIds, sceneId, requestId: randomUUID() })),
    /**
     * Skapar ett spel, lägger ut det med scenen och öppnar det. Den andra transaktionen tar bolagets lås och läser underlaget,
     * som ytan ska göra. `som` lägger ut spelet, och administratören i samma bolag har skapat det.
     */
    async laggUt(namn: string, sceneId: string, val: { bord?: string; bakgrund?: string; som?: 'lasare' | 'annat bolag' } = {}): Promise<string> {
      const { som, ...resten } = val;
      const [skapare, bolag] = som === 'annat bolag' ? [annat, ID.bolag.b] : [admin, operatorId];
      const aktor: Aktor = som === 'lasare' ? lasare : skapare;
      const { spel } = await skriv((tx) => skapaSpel(tx, skapare, { operatorId: bolag, spel: 'blackjack', namn, adress: null, requestId: randomUUID() }));
      await skriv(async (tx) => {
        const utlagt = await publicera(tx, aktor, spel, { sceneId, version: sceneId === STARTSCEN.sceneId ? STARTSCEN.version : 1, ...resten });
        await sattLage(tx, aktor, { operatorId: bolag, gameId: spel.id, lage: 'live', expectedRevision: utlagt.revision, requestId: randomUUID() });
      });
      return spel.id;
    },
  };
}

test('startinnehållets scen går att lägga ut, med sitt eget bord och med ett valt', async (t) => {
  const { databas, webb, tilldela, laggUt } = await varld(t);
  const kor = await startinnehallet(t, databas);
  const { sceneId, version, namn } = STARTSCEN;
  assert.ok(kor().includes(`Scenen ${namn}: inlagd`));
  const antal = async () =>
    (await databas.admin.query(
      `SELECT (SELECT count(*) FROM studio.table_designs) AS bord, (SELECT count(*) FROM studio.table_props) AS tillbehor,
         (SELECT count(*) FROM studio.backgrounds) AS bakgrunder, (SELECT count(*) FROM studio.scene_versions) AS scener,
         (SELECT count(*) FROM studio.assets) AS filer`)).rows;
  const fore = await antal();
  assert.deepEqual(kor().filter((rad) => !/: (?:fanns redan$|saknas, |väntar, )/.test(rad)), [], 'den andra körningen lägger inte in något');
  assert.deepEqual(await antal(), fore);

  // Utan tilldelning går den inte att använda.
  await assert.rejects(laggUt('Demobordet', sceneId), { kod: 'scen_ej_tilldelad' });
  await tilldela(sceneId);
  const eget = await laggUt('Demobordet', sceneId);

  // Bolaget har fixturens första scen också, och får därför välja dess bord.
  const { rows: [rad] } = await databas.admin.query<{ id: string }>(
    'SELECT table_design_id AS id FROM studio.scene_versions WHERE scene_id = $1 AND version = 1', [ID.scener.scen1]);
  const valt = await laggUt('Andra bordet', sceneId, { bord: rad!.id });
  for (const [gameId, bord] of [[eget, null], [valt, rad!.id]] as const) {
    const start = await lasSpelstart(webb, gameId);
    assert.deepEqual([start.sceneId, start.sceneVersion, start.tableDesignId], [sceneId, version, bord]);
  }

  // Det som spelaren får se.
  const scen = await lasPublikScen(webb, sceneId, version, baraPublikt);
  assert.ok(scen);
  const { id: _id, ...grafit } = BORDEN[0];
  const { id: _bordsid, ...bordet } = scen.bord;
  assert.deepEqual([scen.dealer, bordet, scen.bakgrund, scen.stol, scen.stillbild], [{ slag: 'stillbild' }, grafit, FASTA[0].visning, null, null]);
  assert.deepEqual([scen.sko.form, scen.slask.form], [MATT.form, MATT.form]);
});

test('en scen vars rumsbild är raderad går inte att lägga ut', async (t) => {
  const { databas, tilldela, laggUt } = await varld(t);
  (await startinnehallet(t, databas))();
  const { rows: [start] } = await databas.admin.query<{ bord: string; sko: string; slask: string }>(
    'SELECT table_design_id AS bord, shoe_id AS sko, discard_id AS slask FROM studio.scene_versions WHERE scene_id = $1', [STARTSCEN.sceneId]);

  const [sceneId, bakgrund, bild] = [randomUUID(), randomUUID(), randomUUID()];
  const sha256 = 'a'.repeat(64);
  const path = filsokvag('bakgrunder', bild, sha256, 'image/webp');
  await transaktion(databas.som('studio'), async (tx) => {
    await registreraFil(tx, { id: bild, slag: 'bakgrunder', store: 'public', path, sha256, bytes: 1, contentType: 'image/webp', personId: null });
    await sparaBakgrund(tx, {
      id: bakgrund, namn: 'Provrum', ursprung: { kalla: 'Gjord i provet', licens: 'egen bild' }, filer: { bild, telefonbild: null },
      visning: { slag: 'rum', horisont: 0, ljusstyrka: 1, oskarpa: 0, ljus: null, vridning: 0, speglad: false },
    });
    await skapaScen(tx, { id: sceneId, namn: 'Provscen', skapadAv: ID.konton.scout });
    await frysStillbild(tx, { sceneId, version: 1, ...start!, bakgrund, stol: null, stillbild: null, skapadAv: ID.konton.scout });
  });
  await tilldela(sceneId);
  await laggUt('Medan bilden finns', sceneId);
  await taBortFil(databas.admin, path);
  await assert.rejects(laggUt('Efter raderingen', sceneId), { kod: 'scen_ej_godkand' });
});

test('en docka läggs ut hela vägen, men inte av ett annat bolag eller av den som bara får läsa', async (t) => {
  const { databas, webb, tilldela, laggUt } = await varld(t);
  const { admin } = databas;
  const [delar, dealer, sceneId] = [await laggInDelar(admin), await fixturdocka(admin, 1), nyttId(1301)];
  await publikDocka(admin, 2000, dealer, 2);
  await transaktion(databas.som('studio'), async (tx) => {
    await skapaScen(tx, { id: sceneId, namn: 'Dockscenen', skapadAv: ID.konton.scout });
    await frysDocka(tx, await dockscenen(admin, sceneId, 1, delar, dealer, 2));
  });
  const visar = async (): Promise<number> =>
    (await admin.query('SELECT 1 FROM publish.game_versions WHERE scene_id = $1', [sceneId])).rows.length;
  await assert.rejects(laggUt('För tidigt', sceneId), { kod: 'scen_ej_tilldelad' });
  await tilldela(sceneId);
  await assert.rejects(laggUt('Hos ett annat bolag', sceneId, { som: 'annat bolag' }), { kod: 'scen_ej_tilldelad' });
  await assert.rejects(laggUt('Av en läsare', sceneId, { som: 'lasare' }), { kod: 'nekad', status: 403 });
  assert.equal(await visar(), 0);

  const start = await lasSpelstart(webb, await laggUt('Dockbordet', sceneId));
  assert.deepEqual([start.sceneId, start.sceneVersion, await visar()], [sceneId, 1, 1]);
  const scen = await lasPublikScen(webb, sceneId, 1, baraPublikt);
  assert.deepEqual(scen?.dealer, { slag: 'docka', docka: dealer, version: 2, riggversion: 'rigg-1', fil: '/public/prov/2000-dator.glb' });

  // Tas en av dockans filer bort går scenen inte att lägga ut igen, också av bolaget som har den.
  await taBortFil(admin, 'prov/2000-telefon.glb');
  await assert.rejects(laggUt('Efter raderingen', sceneId), { kod: 'scen_ej_godkand' });
});

test('två bolag med samma scen har var sitt val vid bordet, och en scen som inte är tilldelad når aldrig ett annat bolags spel', async (t) => {
  const { databas, webb, tilldela, laggUt } = await varld(t);
  const { admin } = databas;
  const [delar, dealer, dockscen, bildscen] = [await laggInDelar(admin), await fixturdocka(admin, 1), nyttId(1301), nyttId(1302)];
  await publikDocka(admin, 2000, dealer, 2);
  await nyFil(admin, nyttId(1801), 'bord', 'prov/bord-1800.glb', 'public');
  const [bord, bakgrund] = [await nyttBord(admin, 1800, { asset_id: nyttId(1801) }), await nyttRum(admin, 1810)];
  await transaktion(databas.som('studio'), async (tx) => {
    await skapaScen(tx, { id: dockscen, namn: 'Dockscenen', skapadAv: ID.konton.scout });
    await frysDocka(tx, await dockscenen(admin, dockscen, 1, delar, dealer, 2));
    await skapaScen(tx, { id: bildscen, namn: 'Bildscenen', skapadAv: ID.konton.scout });
    await frysStillbild(tx, { ...delar, sceneId: bildscen, version: 1, bord, bakgrund, stol: null, stillbild: null, skapadAv: ID.konton.scout });
  });
  // Båda bolagen har dockan. Bara det första har scenen med det andra rummet och bordet.
  await tilldela(dockscen, [ID.bolag.a, ID.bolag.b]);
  await tilldela(bildscen);
  const forsta = await spelarensScen(webb, await laggUt('Med eget val', dockscen, { bord, bakgrund }));
  const andra = await spelarensScen(webb, await laggUt('Utan val', dockscen, { som: 'annat bolag' }));
  assert.ok(forsta && andra);
  assert.deepEqual([forsta.bord.id, forsta.filer.bord, 'bild' in forsta.bakgrund && forsta.bakgrund.bild], [bord, '/public/prov/bord-1800.glb', '/public/prov/1810-dator.webp']);
  assert.deepEqual([andra.bord.id, andra.filer.bord, andra.bakgrund], [delar.bord, null, { slag: 'farg', farg: GRONT }]);
  assert.deepEqual([forsta.dealer, forsta.rorelser, forsta.rorelser.length], [andra.dealer, andra.rorelser, 2]);

  // Det andra bolaget når varken scenen eller det som bara finns i den. Spelet får ingen version, och därför ingen scen.
  const nekade = [['Annans scen', bildscen, {}], ['Annans rum', dockscen, { bakgrund }], ['Annans bord', dockscen, { bord }]] as const;
  for (const [namn, sceneId, val] of nekade) {
    await assert.rejects(laggUt(namn, sceneId, { ...val, som: 'annat bolag' }), { kod: 'scen_ej_tilldelad' }, namn);
    const { rows: [spel] } = await admin.query<{ id: string }>('SELECT id FROM publish.games WHERE name = $1 AND operator_id = $2', [namn, ID.bolag.b]);
    await assert.rejects(spelarensScen(webb, spel!.id), { kod: 'saknas' }, namn);
  }
});
