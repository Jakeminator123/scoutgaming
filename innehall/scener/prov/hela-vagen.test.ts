// Hela vägen: startinnehållets kommando i en egen process, och sedan ett spel med den låsta scenen genom publiceringens
// dörrar. Det är precis det som demokommandot ska göra.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { type TestContext, test } from 'node:test';
import { transaktion, type Tx } from '@scout/grund-databas';
import { filsokvag, registreraFil } from '@scout/grund-filer';
import { lasSpelstart, publiceraVersion, type Regelprov, sattLage, skapaSpel, tilldelaScen } from '@scout/grund-publicering';
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import { sparaBakgrund } from '@scout/innehall-bakgrunder/lagring';
import { BORDEN } from '@scout/innehall-bord/filtar';
import { MATT } from '@scout/innehall-bord/matt';
import { nyProvdatabas, type Provdatabas } from '@scout/prov-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { provaktor } from '@scout/prov-fixtur/aktor';
import { provaScen } from '../kontroll.ts';
import { frysStillbild, lasPublikScen, lasScenunderlag, skapaScen } from '../lagring.ts';
import { STARTSCEN } from '../startscen.ts';
import { baraPublikt, taBortFil } from './hjalp.ts';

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

/** Beviset byggs av provaRegler i spelbordet, som scenerna aldrig läser. Samma omvandling som i publiceringens prov. */
const regelprov = {
  spel: 'blackjack', sprak: 'sv',
  granser: { forval: 'casual', minMinor: 100, maxMinor: 50_000, sidoMaxMinor: 5_000, pafyllningMinor: 50_000, markerMinor: [100, 500, 1_000] },
  tider: { insatsMs: 20_000, beslutMs: 15_000, ledMs: 2_000, kortMs: 1_500 },
} as unknown as Regelprov;
const KRAV = { handlingar: ['ge-kort'], tider: regelprov.tider };

async function varld(t: TestContext) {
  const databas = await nyProvdatabas(t);
  await laggInFixtur(databas.admin);
  const webb = databas.som('webb');
  const inloggning = { som: () => webb };
  const { aktor: admin } = await provaktor(inloggning, 'aAdmin');
  const { aktor: utvecklare } = await provaktor(inloggning, 'scout', { vy: 'utvecklare' });
  const operatorId = ID.bolag.a;
  const skriv = <T>(arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(webb, arbete);
  return {
    databas, webb,
    tilldela: (sceneId: string) => skriv((tx) => tilldelaScen(tx, utvecklare, { operatorIds: [operatorId], sceneId, requestId: randomUUID() })),
    /** Skapar ett spel, lägger ut det med scenen och öppnar det. Underlaget läses i samma transaktion, som ytan ska göra. */
    async laggUt(namn: string, sceneId: string, val: { bord?: string; bakgrund?: string } = {}): Promise<string> {
      const { bord: tableDesignId = null, bakgrund: backgroundId = null } = val;
      const { spel } = await skriv((tx) => skapaSpel(tx, admin, { operatorId, spel: 'blackjack', namn, adress: null, requestId: randomUUID() }));
      await skriv(async (tx) => {
        const scenprov = provaScen(await lasScenunderlag(tx, sceneId, 1, tableDesignId), KRAV);
        const { spel: utlagt } = await publiceraVersion(tx, admin, {
          operatorId, gameId: spel.id, expectedRevision: spel.revision, regelprov, scenprov, backgroundId, tableDesignId, requestId: randomUUID(),
        });
        await sattLage(tx, admin, { operatorId, gameId: spel.id, lage: 'live', expectedRevision: utlagt.revision, requestId: randomUUID() });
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
  assert.deepEqual(kor().filter((rad) => !/: (?:fanns redan$|saknas, )/.test(rad)), [], 'den andra körningen lägger inte in något');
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
