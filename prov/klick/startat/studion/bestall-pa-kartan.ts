// Stegen när ett klipp beställs från kartan i steg 3, till egna-filer.test.ts: Gör klar med bara tangentbordet, två Enter som blir ett
// jobb, och ett hål där inget går. Inga egna prov. Dockan är kartdockan ur startprogrammet, med rörelserna ur startinnehållets lista. Provet spelar
// arbetaren: jobbet tas över innan sidan får sitt svar, så att den riktiga dealerworkern aldrig hinner göra något som syns. Stegen
// väntar på text och läge, aldrig på en tid. Rutterna prövas i uppladdningen.test.ts och rutan i ytor/studio.
import assert from 'node:assert/strict';
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { bakmal } from '@scout/innehall-dockor/bakjobb';
import { laggTillBakad } from '@scout/innehall-dockor/lagring';
import type { Locator, Page } from 'playwright-core';
import { filradUtanFil, KARTDOCKAN, KARTDOCKANS_MATT, laggInKartdockan } from '../../startprogram/kartdocka.ts';
import { PROVKORTET } from '../../startprogram/provklipp.ts';
import { tabbaTill } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';
import { KARTSTEGET } from './kartan.ts';
import { fragaTatare } from './rorelserna.ts';

const { namn: NAMN, direktiv: DIREKTIVET } = KARTDOCKAN;
const { handling, plats, hand, kort } = PROVKORTET;
const RUTAN = `${handling}.p${plats}.h${hand}.k${kort}`;
/** Ett hål som listan inte har någon rörelse till. Det syns när allt visas, i Redo. */
const HALET = 'vanta-vid-skon';
/** Det som provet skriver på hålets kort. */
const SKRIVET = 'Väntar lugnt vid skon';

/** Kräver en inloggad utvecklare och startinnehållet. `pool` är databasens ägare. Lämnar dockan, en beställning och ett klart jobb. */
export async function provaBestallPaKartan(sida: Page, adress: string, pool: Databaspool): Promise<void> {
  const { dealerId, version, ogjord } = await laggInKartdockan(pool);
  const malet = bakmal({ dealer: dealerId, version });
  await fragaTatare(sida);
  const innehall = sida.getByRole('main');
  const rutan = sida.getByRole('dialog', { name: 'Beställ ett klipp', exact: true });
  const tryck = async (mal: Locator, vad: string): Promise<void> => {
    await tabbaTill(sida, mal, vad);
    await sida.keyboard.press('Enter');
  };
  const harFokus = (en: Locator, vad: string): Promise<void> =>
    en.and(sida.locator(':focus')).waitFor().catch(async () => assert.fail(`${vad}: fokus är på ${await sida.evaluate('document.activeElement.textContent.slice(0, 40)')}.`));
  const ryms = async (vad: string): Promise<void> => {
    for (const [width, height] of [[390, 844], [1280, 800]] as const) {
      await sida.setViewportSize({ width, height });
      assert.deepEqual(await brister(sida), [], `${vad} i ${width}`);
    }
  };

  // Dockan går att välja bredvid Scouts, och kortets ruta öppnas med tangentbordet. Servern ritar kartan, så trycket upprepas tills
  // sidans kod är igång.
  await sida.goto(`${adress}${KARTSTEGET}?dealer=${dealerId}`);
  assert.equal(await innehall.getByRole('link', { name: NAMN, exact: true }).getAttribute('aria-current'), 'page');
  await innehall.getByRole('link', { name: 'Scouts docka', exact: true }).waitFor();
  await tabbaTill(sida, innehall.locator('table [data-ruta][tabindex="0"]'), 'Rutnätet');
  for (let forsok = 0; (await innehall.locator('[data-vald]').getAttribute('data-vald')) === ''; forsok++) {
    assert.ok(forsok < 100, 'Kartan svarar inte på ett tryck.');
    await sida.keyboard.press('Enter');
    await sida.waitForTimeout(50);
  }
  await sida.keyboard.press('ArrowDown');
  await sida.keyboard.press('Enter');
  const kortet = innehall.locator(`[data-vald="${RUTAN}"]`);
  await kortet.locator('[data-ofardig="inte"]').waitFor();

  // Gör klar öppnar rutan, ifylld med dealern, kortet och direktivet. Det enda sättet är förvalt, och köpt film har ingen knapp.
  await tryck(kortet.locator('[data-gor-klar]'), 'Gör klar på kortet');
  await rutan.locator('[data-bestall="klar"]').waitFor();
  for (const ifyllt of [NAMN, `Kort ${kort} till plats ${plats}`, DIREKTIVET]) await rutan.getByText(ifyllt, { exact: true }).waitFor();
  assert.deepEqual(await rutan.getByRole('radio').evaluateAll((alla) => alla.map((en) => [(en as unknown as { value: string }).value, (en as unknown as { checked: boolean }).checked])), [['gor-klar', true]]);
  assert.equal(await rutan.locator('[data-stangd="kopt"]').getByText('Kommer senare', { exact: true }).count(), 1);
  assert.equal(await rutan.locator('[data-stangd] button').count(), 0);
  await ryms('rutan');

  // Två Enter innan svaret kommer. Svaret hålls tills provet har tagit jobbet, som arbetaren hade gjort.
  const bada = Promise.withResolvers<void>();
  const fragor: unknown[] = [];
  let jobbId = '';
  await sida.route('**/api/bestallningar', async (fraga) => {
    fragor.push(fraga.request().postDataJSON());
    await bada.promise;
    const svaret = await fraga.fetch();
    ({ jobb: { id: jobbId } } = await svaret.json() as { jobb: { id: string } });
    await pool.query(
      `UPDATE studio.jobs SET status = 'running', attempts = 1, worker_id = 'provets-arbetare', started_at = now(), heartbeat_at = now(), finished_at = NULL,
         last_error = NULL, progress = $2 WHERE id = $1`,
      [jobbId, JSON.stringify({ steg: 'bakar', tal: { klara: 0, alla: 1 } })],
    );
    await fraga.fulfill({ response: svaret });
  });
  await tabbaTill(sida, rutan.getByRole('button', { name: 'Gör klar', exact: true }), 'Gör klar i rutan');
  await sida.keyboard.press('Enter');
  await sida.keyboard.press('Enter');
  bada.resolve();

  // Rutan stängs, klippet står som ett som görs, och fokus är kvar på kortet.
  await kortet.locator('[data-ofardig="gors"]').waitFor();
  await rutan.waitFor({ state: 'detached' });
  for (const text of ['Klippet görs', 'Pågår']) await kortet.getByText(text, { exact: true }).first().waitFor();
  await sida.waitForFunction(`document.activeElement?.closest('[data-vald="${RUTAN}"]') != null`)
    .catch(() => assert.fail('Efter beställningen står fokus inte på kortet.'));
  assert.equal(await kortet.locator('[data-gor-klar]').count(), 0);
  await ryms('klippet som görs');

  // En fråga, en beställning och ett jobb. Frågan bär kortet och id:n, aldrig direktivet: servern läser det och sparar det som notering.
  assert.equal(fragor.length, 1);
  assert.deepEqual(Object.keys(fragor[0] as object).toSorted(), ['dealerId', 'kort', 'nyckel', 'satt', 'ur', 'version']);
  const { rows: bestallningar } = await pool.query('SELECT method AS satt, note AS notering, recipe ->> \'rorelse\' AS rorelse FROM studio.orders WHERE dealer_id = $1', [dealerId]);
  assert.deepEqual(bestallningar, [{ satt: 'gor-klar', notering: DIREKTIVET, rorelse: ogjord.id }]);
  const { rows: jobben } = await pool.query('SELECT id, payload FROM studio.jobs WHERE target_key = $1', [malet]);
  assert.deepEqual(jobben, [{ id: jobbId, payload: { dealer: dealerId, version, rorelser: [ogjord.id] } }]);

  // Arbetaren blir klar. Sidan frågar själv, och sedan är klippet färdigt: inget jobb och ingen Gör klar.
  await transaktion(pool, async (tx) => {
    await laggTillBakad(tx, { dealerId, version, rorelser: [{ ...ogjord, filId: await filradUtanFil(tx, 'rorelser'), rad: KARTDOCKANS_MATT }] });
    await tx.query("UPDATE studio.jobs SET status = 'succeeded', finished_at = now(), progress = $2 WHERE id = $1", [jobbId, JSON.stringify({ steg: 'klar', tal: { klara: 1, alla: 1, gickInte: 0 } })]);
  });
  await kortet.locator('[data-ofardig]').waitFor({ state: 'detached' });
  await kortet.locator('[data-klipplage="forval"]').waitFor();

  // Ett hål som inget sätt fyller: Beställ öppnar rutan, som säger varför och inte har något att beställa. Escape lämnar tillbaka fokus.
  await sida.reload();
  const redo = innehall.locator('[data-stadium="redo"]');
  await tabbaTill(sida, redo, 'Redo');
  for (let forsok = 0; (await redo.getAttribute('aria-pressed')) !== 'true'; forsok++) {
    assert.ok(forsok < 100, 'Kartan svarar inte på ett tryck.');
    await sida.keyboard.press('Enter');
    await sida.waitForTimeout(50);
  }
  await tabbaTill(sida, innehall.getByRole('radio', { name: 'Det som krävs', exact: true }), 'Det som krävs');
  await sida.keyboard.press('ArrowRight');
  await tryck(innehall.locator(`[data-ruta="${HALET}"][data-lage="saknas"]`), 'Hålet');
  const halet = innehall.locator(`[data-vald="${HALET}"]`);
  await halet.waitFor();
  const bestall = halet.locator('[data-bestall-knapp]');
  // Först skrivs något på kortet, och Beställ trycks direkt. Sparningen hålls tills rutan har visat texten: rutan är ifylld med det som
  // står på kortet nu, inte med det som sidan lästes med.
  const slapp = Promise.withResolvers<void>();
  await sida.route('**/api/klippval', async (fraga) => {
    await slapp.promise;
    await fraga.continue();
  });
  await tabbaTill(sida, halet.getByRole('textbox', { name: 'Så här gör dealern', exact: true }), 'Fältet på hålets kort');
  await sida.keyboard.type(SKRIVET);
  for (let steg = 0; !(await bestall.evaluate((en) => en === en.ownerDocument.activeElement)); steg++) {
    assert.ok(steg < 20, 'Beställ går inte att nå bakåt från fältet.');
    await sida.keyboard.press('Shift+Tab');
  }
  await sida.keyboard.press('Enter');
  await rutan.locator('[data-bestall="klar"] [data-skal="saknas"]').waitFor();
  await rutan.getByText(SKRIVET, { exact: true }).waitFor();
  const sparat = sida.waitForResponse('**/api/klippval');
  slapp.resolve();
  assert.equal((await sparat).status(), 200);
  await sida.unroute('**/api/klippval');
  assert.deepEqual((await pool.query('SELECT description AS text FROM studio.clip_cards WHERE dealer_id = $1 AND description = $2', [dealerId, SKRIVET])).rows, [{ text: SKRIVET }]);
  await rutan.getByText(SKRIVET, { exact: true }).waitFor();
  await rutan.getByText('Rörelsen saknas. Lämna den med nästa omgång rörelser.', { exact: true }).waitFor();
  assert.ok(await rutan.locator('[data-stangd="rakna-fram"]').innerText(), 'skälet står bredvid sättet');
  assert.deepEqual([await rutan.getByRole('radio').count(), await rutan.getByRole('button', { name: /^(Beställ|Gör klar)$/ }).count()], [0, 0]);
  await ryms('hålet utan väg');
  await sida.keyboard.press('Escape');
  await rutan.waitFor({ state: 'detached' });
  await harFokus(bestall, 'Efter Escape');
  assert.equal(fragor.length, 1, 'hålet startade inget');
  assert.equal((await pool.query('SELECT FROM studio.jobs WHERE target_key = $1', [malet])).rows.length, 1);
}
