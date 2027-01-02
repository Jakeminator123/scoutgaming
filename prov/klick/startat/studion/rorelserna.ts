// Stegen när en dockas rörelser görs klara på steg 2, till dealern.test.ts: förloppet, Avbryt, omladdningen och Försök igen, med bara
// tangentbordet. Inga egna prov. Provet spelar arbetaren: jobbet läggs in som redan hämtat, så att den riktiga dealerworkern aldrig tar
// det. Stegen väntar på text, aldrig på en tid. Vad jobbet räknar ut prövas i dealerworkern, och rutten i uppladdningen.test.ts.
import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { koa } from '@scout/grund-jobb';
import { type Bakjobb, bakmal } from '@scout/innehall-dockor/bakjobb';
import { laggTillBakad, lasBakade } from '@scout/innehall-dockor/lagring';
import type { Locator, Page } from 'playwright-core';
import { tabbaTill } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';
import { laggInProvdealer, laggInProvlistan } from './provlistan.ts';
import { DOCKSTEGET } from './ta-emot.ts';

/** Aldrig en verklig persons namn. */
const NAMN = 'Provdocka C';
const DELARNA = join(import.meta.dirname, '../../../../ytor/studio/.next/static/chunks');

const framsteg = (klara: number): string => JSON.stringify({ steg: 'bakar', tal: { klara, alla: 3 } });

/** 3D-kodens filer hålls inne, som i lagg-ut.ts. Dockan har ingen fil i lagret, och att hon syns prövas i ta-emot.ts. */
async function hallInne3d(sida: Page): Promise<void> {
  const tunga: string[] = [];
  for (const fil of await readdir(DELARNA)) if (fil.endsWith('.js') && (await readFile(join(DELARNA, fil), 'utf8')).includes('WebGLRenderer')) tunga.push(fil);
  assert.ok(tunga.length > 0, '3D-koden finns inte i bygget');
  for (const fil of tunga) await sida.context().route(`**/${fil}`, () => {});
}

/**
 * Sidan frågar om jobbet efter 1 sekund och sedan var tredje. De två väntorna går fyra gånger fortare, så att fallet blir kort. Inget
 * steg räknar med det, och frågornas egen tidsgräns är orörd. Hur ofta sidan frågar prövas i ytor/studio.
 */
export const fragaTatare = (sida: Page): Promise<unknown> =>
  sida.addInitScript(() => {
    const fonstret = globalThis as unknown as { setTimeout(gor: () => void, ms?: number, ...resten: unknown[]): number };
    const vanlig = fonstret.setTimeout.bind(globalThis);
    fonstret.setTimeout = (gor, ms, ...resten) => vanlig(gor, ms === 1_000 || ms === 3_000 ? ms / 4 : ms, ...resten);
  });

/** Köas och hämtas i samma transaktion. Arbetaren har just hört av sig, så kön räknar det inte som tappat på fem minuter. */
const laggInHamtat = (pool: Databaspool, jobbet: Bakjobb, av: string): Promise<string> => transaktion(pool, async (tx) => {
  const { jobb } = await koa(tx, {
    typ: 'baka-rorelser', payload: jobbet, bestallning: null, mal: bakmal(jobbet), person: null, efter: null, skapadAv: av, nu: new Date(),
  });
  await tx.query(
    "UPDATE studio.jobs SET status = 'running', attempts = 1, worker_id = 'provets-arbetare', started_at = now(), heartbeat_at = now(), progress = $2 WHERE id = $1",
    [jobb.id, framsteg(1)],
  );
  return jobb.id;
});

/** Kräver en inloggad utvecklare. `pool` är databasens ägare. Lämnar listan, dockan och ett nytt jobb efter sig. */
export async function provaRorelserna(sida: Page, adress: string, pool: Databaspool, anvandarnamn: string): Promise<void> {
  const { rows: [konto] } = await pool.query<{ id: string }>('SELECT account_id AS id FROM identity.account_logins WHERE name_key = $1', [anvandarnamn]);
  const lista = await laggInProvlistan(pool);
  assert.equal(lista.length, 3);
  const { id: dealerId, version } = await laggInProvdealer(pool, { namn: NAMN, klara: 1 });
  const jobbet: Bakjobb = { dealer: dealerId, version, rorelser: [] };
  const jobbId = await laggInHamtat(pool, jobbet, konto!.id);

  const adresser: string[] = [];
  const skickat: string[] = [];
  sida.on('request', (fraga) => {
    adresser.push(decodeURIComponent(fraga.url()));
    if (fraga.method() === 'POST') skickat.push(new URL(fraga.url()).pathname.replace(/[0-9a-f-]{36}/, '…'));
  });
  await hallInne3d(sida);
  await fragaTatare(sida);
  const innehall = sida.getByRole('main');
  const visas = (text: string): Promise<void> => innehall.getByText(text, { exact: true }).first().waitFor();
  const tryck = async (knapp: Locator, vad: string): Promise<void> => {
    await tabbaTill(sida, knapp, vad);
    await sida.keyboard.press('Enter');
  };
  const felfri = async (vad: string): Promise<void> => {
    for (const [width, height] of [[390, 844], [1280, 800]] as const) {
      await sida.setViewportSize({ width, height });
      assert.deepEqual(await brister(sida), [], `${vad} i ${width}`);
    }
  };

  // 3D-filerna hålls inne för alltid, så inget steg väntar på att hela sidan är laddad.
  await sida.goto(`${adress}${DOCKSTEGET}?dealer=${dealerId}`, { waitUntil: 'domcontentloaded' });
  for (const text of ['Rörelserna görs klara', 'Pågår', '1 av 3']) await visas(text);
  // Arbetaren sparar en rörelse till. Sidan frågar servern själv.
  await transaktion(pool, async (tx) => {
    const { rader: [forsta] } = await lasBakade(tx, { dealerId, version });
    const nasta = lista.find(({ id }) => id !== forsta!.id)!;
    await laggTillBakad(tx, { dealerId, version, rorelser: [{ ...forsta!, id: nasta.id, version: nasta.version }] });
    await tx.query('UPDATE studio.jobs SET progress = $2 WHERE id = $1', [jobbId, framsteg(2)]);
  });
  await visas('2 av 3');
  await felfri('förloppet');

  await tryck(innehall.getByRole('button', { name: 'Avbryt', exact: true }), 'Avbryt');
  await visas('Avbryts');
  const { rows: [begart] } = await pool.query('SELECT status, cancel_requested_by AS av FROM studio.jobs WHERE id = $1', [jobbId]);
  assert.deepEqual(begart, { status: 'running', av: konto!.id });
  await pool.query("UPDATE studio.jobs SET status = 'cancelled', last_error = 'avbruten', finished_at = now() WHERE id = $1", [jobbId]);
  const avbrutet = async (): Promise<void> => {
    for (const text of ['Avbrutet', '2 av 3 rörelser är klara.']) await visas(text);
  };
  await avbrutet();
  await sida.reload({ waitUntil: 'domcontentloaded' });
  await avbrutet();
  await felfri('avbrutet');

  // Svaret hålls tills båda trycken är gjorda. Hur det nya jobbet går sägs inte här, för den riktiga dealerworkern kan ta det.
  const bada = Promise.withResolvers<void>();
  await sida.route('**/gor-klara', async (fraga) => {
    await bada.promise;
    await fraga.continue();
  });
  const igen = innehall.getByRole('button', { name: 'Försök igen', exact: true });
  // Knappen svarar först när sidans kod är igång.
  await sida.waitForFunction((en) => Object.keys(en as object).some((namn) => namn.startsWith('__reactProps')), await igen.elementHandle());
  const svaret = sida.waitForResponse((ett) => ett.url().endsWith('/gor-klara'));
  await tryck(igen, 'Försök igen');
  await sida.keyboard.press('Enter');
  bada.resolve();
  const { jobb: nytt } = await (await svaret).json() as { jobb: { id: string } };
  // Det nya jobbet visas, vilket läge det än har.
  await innehall.getByText('Avbrutet', { exact: true }).waitFor({ state: 'detached' });
  assert.deepEqual(skickat, ['/studio/api/jobb/…/avbryt', '/studio/api/dealrar/…/gor-klara']);
  const { rows: jobben } = await pool.query('SELECT id, payload FROM studio.jobs WHERE target_key = $1 ORDER BY created_at', [bakmal(jobbet)]);
  assert.deepEqual(jobben, [jobbId, nytt.id].map((id) => ({ id, payload: jobbet })));
  assert.deepEqual(adresser.filter((en) => en.includes('Provdocka')), []);
}
