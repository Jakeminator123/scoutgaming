// Kommandot före bytet, som egen process mot riktig PostgreSQL. Fel svar här bryter ett betalt jobb, så allt som inte är ett ja
// ska ge en annan slutkod än 0.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { test, type TestContext } from 'node:test';
import type { Databaspool } from '@scout/grund-databas';
import { hamta } from '@scout/grund-jobb';
import { nyProvdatabas, provadress } from '@scout/prov-databas';
import { ID } from '@scout/prov-fixtur';
import { provaBytet } from '../far-rullas-ut.ts';
import { jobbraden, koaJobb, laggInUnderlag, PROVTYP } from './hjalp.ts';
import { MOLNMILJO } from './pahittat-moln.ts';

const JA = { slutkod: 0, rad: 'Inget betalt jobb pågår eller väntar. Den nya versionen får ta över.' };
const PAGAR = { slutkod: 2, rad: 'Ett betalt jobb pågår. Försök igen när det är klart.' };
const VANTAR = { slutkod: 2, rad: 'Ett betalt jobb väntar i kön. Försök igen när det är klart, eller avbryt det först.' };
const fel = (text: string): { slutkod: number; rad: string } => ({ slutkod: 1, rad: `Det gick inte att pröva bytet: ${text}` });
/** Längre än jobbets lease på 300 s. */
const LANGE_SEDAN = 10 * 60_000;
/** Det som skiljer tjänstens miljö i produktionen från den på den egna datorn. */
const I_MOLNET = { ...MOLNMILJO, DEALERWORKER_FILMAPP: undefined };

async function varld(t: TestContext) {
  const databas = await nyProvdatabas(t);
  const { admin } = databas;
  await laggInUnderlag(admin);
  await admin.query(`INSERT INTO studio.purchase_limits (provider, per_purchase, per_day, approver_id) VALUES ('leverantor-1', 30, 1000, $1)`, [ID.konton.scout]);
  const rot = realpathSync(await mkdtemp(join(tmpdir(), 'scout-bytet-')));
  t.after(() => rm(rot, { recursive: true, force: true, maxRetries: 5 }));
  await writeFile(join(rot, 'ca.crt'), databas.ca);
  const [studio, worker] = [databas.som('studio'), databas.som('dealerworker')];
  const miljo = {
    DEALERWORKER_DATABAS_URL: databas.adress('dealerworker'), DEALERWORKER_MAPP: join(rot, 'arbete'), DEALERWORKER_FILMAPP: join(rot, 'filer'),
  };
  const jobben: string[] = [];
  return {
    databas, admin, worker, miljo,
    /** Ett köat jobb. Ett köp gör det betalt, vilken typ det än har. */
    async jobb(nr: number, { betalt = false, nu }: { betalt?: boolean; nu?: Date } = {}): Promise<string> {
      const id = await koaJobb(studio, nr, { ...(nu && { nu }) });
      jobben.push(id);
      if (betalt) await laggInKop(admin, nr, id);
      return id;
    },
    /** Kör kommandot till slut. Ett ja står på stdout och allt annat på stderr, och inget ur miljön eller kön står där. */
    async kor(andrat: Record<string, string | undefined> = {}): Promise<{ slutkod: unknown; rad: string }> {
      const egna: Record<string, string | undefined> = { ...miljo, ...andrat };
      const { SystemRoot, TEMP, TMPDIR } = process.env;
      const { slutkod, ut, felut } = await new Promise<{ slutkod: unknown; ut: string; felut: string }>((klar) => {
        execFile(process.execPath, [join(import.meta.dirname, '../far-rullas-ut.ts')],
          { env: { SystemRoot, TEMP, TMPDIR, NODE_EXTRA_CA_CERTS: join(rot, 'ca.crt'), ...egna }, timeout: 60_000 },
          (orsak, stdout, stderr) => klar({ slutkod: orsak ? orsak.code : 0, ut: stdout, felut: stderr }));
      });
      const adress = new URL(egna.DEALERWORKER_DATABAS_URL ?? miljo.DEALERWORKER_DATABAS_URL);
      for (const hemligt of [...Object.values(egna), adress.password, adress.host, databas.namn, basename(rot), ...jobben]) {
        if (hemligt) assert.ok(!`${ut}${felut}`.includes(hemligt), 'utskriften bär ett id eller ett värde ur miljön');
      }
      for (const mapp of [miljo.DEALERWORKER_MAPP, miljo.DEALERWORKER_FILMAPP]) assert.equal(existsSync(mapp), false, 'kommandot rörde disken');
      assert.equal(slutkod === 0 ? felut : ut, '');
      const text = ut + felut;
      assert.match(text, /^[^\n]+\n$/, 'svaret är en rad');
      return { slutkod, rad: text.trimEnd() };
    },
  };
}

/** Köpets rad och dess dealer, godkänd förbi koden som i hjalp-leverantor.ts. */
async function laggInKop(admin: Databaspool, nr: number, jobb: string): Promise<void> {
  const dealer = `00000000-0000-4000-8000-000000000${nr}`;
  await admin.query('INSERT INTO studio.dealers (id, slug, label) VALUES ($1, $2, $3)', [dealer, `dealer-${nr}`, `Dealer ${nr}`]);
  await admin.query(
    `INSERT INTO studio.purchases (job_id, step, dealer_id, provider, credits_max, approved_by) VALUES ($1, 'kop', $2, 'leverantor-1', 30, $3)`,
    [jobb, dealer, ID.konton.scout]);
}

const hamtaNu = async (worker: Databaspool, nu: Date): Promise<string | undefined> => (await hamta(worker, { typer: [PROVTYP], arbetare: 'arbetare-1', nu }))?.id;

test('en tom kö ger ja, och det gör också ett kostnadsfritt jobb som väntar eller pågår', async (t) => {
  const v = await varld(t);
  assert.deepEqual(await v.kor(), JA);
  assert.deepEqual(await v.kor(I_MOLNET), JA);
  const id = await v.jobb(101);
  assert.deepEqual(await v.kor(), JA);
  assert.equal(await hamtaNu(v.worker, new Date()), id);
  const fore = await jobbraden(v.admin, id);
  assert.equal(fore.lage, 'running');
  assert.deepEqual(await v.kor(), JA);
  assert.deepEqual(await jobbraden(v.admin, id), fore, 'frågan ändrar inget i kön');
});

test('ett betalt jobb som väntar eller pågår ger nej med skälet', async (t) => {
  const v = await varld(t);
  const id = await v.jobb(111, { betalt: true });
  assert.deepEqual(await v.kor(), VANTAR);
  assert.equal(await hamtaNu(v.worker, new Date()), id);
  assert.deepEqual(await v.kor(), PAGAR);
});

test('ett betalt jobb vars livstecken har tystnat hindrar bara tills en arbetare har gått ett varv', async (t) => {
  const v = await varld(t);
  const da = new Date(Date.now() - LANGE_SEDAN);
  const id = await v.jobb(121, { betalt: true, nu: da });
  assert.equal(await hamtaNu(v.worker, da), id);
  assert.deepEqual(await v.kor(), PAGAR);
  assert.equal(await hamtaNu(v.worker, new Date()), undefined, 'ett betalt jobb köas aldrig om');
  assert.equal((await jobbraden(v.admin, id)).lage, 'failed');
  assert.deepEqual(await v.kor(), JA);
});

test('en annan roll, ett schema som saknas och en databas som nekar frågan ger 1', async (t) => {
  const v = await varld(t);
  assert.deepEqual(await v.kor({ DEALERWORKER_DATABAS_URL: v.databas.adress('studio') }), fel('Tjänsten ska vara inloggad som rollen dealerworker.'));
  // Här svarar databasen på allt utom själva frågan, och dess fel bär tabellens namn.
  await v.admin.query('REVOKE SELECT ON studio.purchases FROM dealerworker');
  assert.deepEqual(await v.kor(), fel('Ett okänt fel.'));
  const tom = await nyProvdatabas(t, { tom: true });
  const svar = await v.kor({ DEALERWORKER_DATABAS_URL: tom.adress('dealerworker') });
  assert.equal(svar.slutkod, 1);
  assert.match(svar.rad, /Schemat saknar version 001, .*Kör installationen\.$/);
});

test('en databas som inte svarar ger 1', async (t) => {
  const v = await varld(t);
  const stangd = new URL(v.miljo.DEALERWORKER_DATABAS_URL);
  stangd.port = '1';
  assert.deepEqual(await v.kor({ DEALERWORKER_DATABAS_URL: stangd.href }), fel('Databasen svarade otillganglig.'));
});

test('var och en av de tre variablerna krävs, och nycklarna i produktionen, och felet nämner bara namnet', async () => {
  const hel = { DEALERWORKER_DATABAS_URL: provadress(undefined, 'dealerworker'), DEALERWORKER_MAPP: join(tmpdir(), 'a'), DEALERWORKER_FILMAPP: join(tmpdir(), 'b') };
  for (const namn of Object.keys(hel)) assert.deepEqual(await provaBytet({ ...hel, [namn]: undefined }), fel(`${namn} saknas.`));
  assert.deepEqual(await provaBytet({ ...hel, ...I_MOLNET, DEALERWORKER_PUBLIK_NYCKEL: undefined }), fel('DEALERWORKER_PUBLIK_NYCKEL saknas.'));
});
