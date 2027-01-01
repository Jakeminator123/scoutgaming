// Stegen för driftraden och Kontrollera kortleken, till ett fall i start.test.ts. Filen har inga egna prov. Kräver laggUtSpelen.
// Två kortlekar läggs in i Kvällsbordet utan att någon spelar. Beviset i den som är slut är trasigt, så svaret från den riktiga
// spelservern ska vara nej. Att ett riktigt bevis håller prövas i spel/blackjack och tjanster/spelserver.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Databaspool } from '@scout/grund-databas';
import type { Locator, Page } from 'playwright-core';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import { FIXTURBOLAG, PROVSPEL } from '../../startprogram/spelen.ts';
import { enRad } from './allt.ts';
import { provaSidan } from './bolagen.ts';
import { brister } from './lobbyn.ts';
import { bordetFor } from './spelet.ts';

type Ord = {
  kortleken: {
    rubrik: string; nu: string; knapp: string; underlag: string; svaret: string; listan: { rubrik: string }; svar: { open: string; failed: { scout: string; operator: string } };
  };
};
/** Webben är inget paket som andra läser, så orden laddas ur filen, som i bolagen.ts. */
const TEXTEN = join(import.meta.dirname, '../../../../ytor/webb/texter/kortleken.ts');
const { kortleken: ord } = (await import(pathToFileURL(TEXTEN).href)) as Ord;

const KVALL = PROVSPEL[0];
const sidan = (yta: 'chef/bolag' | 'spelbolag', bolag: string, spel: string): string => `/${yta}/${bolag}/spel/${spel}/kortleken`;
const HOS_CHEFEN = sidan('chef/bolag', PROVBOLAG.slug, KVALL.adress);
const HOS_BOLAGET = sidan('spelbolag', PROVBOLAG.slug, KVALL.adress);
const [OPPEN, STANGD] = [{ id: randomUUID(), kod: 'a'.repeat(64) }, { id: randomUUID(), kod: 'b'.repeat(64) }];
/** Står i det trasiga beviset, och får aldrig nå en sida. */
const MARKE = 'trasigt-bevis-prov';

/** En kortlek som används nu och en som är slut. pool är migratorn: ingen sida kan skriva här. */
async function laggInKortlekar(pool: Databaspool): Promise<void> {
  await pool.query(
    `INSERT INTO play.shoes (id, table_id, commitment, opened_at, closed_at, proof) VALUES
       ($1, $3, $4, now() - interval '1 hour', NULL, NULL),
       ($2, $3, $5, now() - interval '3 hours', now() - interval '2 hours', $6::json)`,
    [OPPEN.id, STANGD.id, await bordetFor(pool, PROVBOLAG.slug, KVALL.adress), OPPEN.kod, STANGD.kod, JSON.stringify({ version: 2, shoeId: STANGD.id, marke: MARKE })],
  );
}

/** Från /chef, inloggad som Scout. loggaInBolaget fyller i formuläret, som sidan leder till när bolagets konto saknas. */
export async function provaKortleken(sida: Page, adress: string, pool: Databaspool, loggaInBolaget: () => Promise<void>): Promise<void> {
  const innehall = sida.getByRole('main');
  const raderna = innehall.getByRole('list', { name: ord.listan.rubrik }).getByRole('listitem');
  const kontrollera = (del: Locator): Locator => del.getByRole('link', { name: ord.knapp, exact: true });
  /** Listan på sidan: nyast först, och bara den som är slut går att kontrollera. */
  const lasListan = async (): Promise<string[]> => {
    await raderna.first().waitFor();
    const rader = await Promise.all((await raderna.all()).map(enRad));
    assert.equal(rader.length, 2, rader.join('\n'));
    assert.ok(rader[0]!.includes(OPPEN.kod) && rader[0]!.includes(ord.nu) && rader[0]!.includes(ord.svar.open), rader[0]);
    assert.ok(rader[1]!.includes(STANGD.kod) && !rader[1]!.includes(ord.nu), rader[1]);
    assert.deepEqual([await kontrollera(raderna.nth(0)).count(), await kontrollera(raderna.nth(1)).count()], [0, 1]);
    return rader;
  };
  const tillKortleken = (lista: string): Locator =>
    innehall.getByRole('list', { name: lista, exact: true }).getByRole('listitem').filter({ hasText: KVALL.namn }).getByRole('link', { name: ord.rubrik, exact: true });

  await innehall.getByText('Spelet svarar', { exact: true }).waitFor();
  assert.match(await enRad(innehall), /Spelet svarar Kontrollerat \d\d\.\d\d /);

  await laggInKortlekar(pool);
  await sida.goto(`${adress}/chef/bolag/${PROVBOLAG.slug}`);
  await tillKortleken('Spel').click();
  await sida.waitForURL(`${adress}${HOS_CHEFEN}`);
  assert.equal(await sida.getByRole('heading', { level: 1 }).innerText(), ord.rubrik);
  const chefens = await lasListan();
  assert.equal(await innehall.getByRole('heading', { name: ord.svaret }).count(), 0, 'ett svar utan vald kortlek');

  await kontrollera(raderna.nth(1)).click();
  await sida.waitForURL(`${adress}${HOS_CHEFEN}?sko=${STANGD.id}`);
  await innehall.getByText(ord.svar.failed.scout, { exact: true }).waitFor();
  assert.deepEqual(await lasListan(), chefens);
  // Ett bevis som inte håller lämnas aldrig ut, varken som fil eller i sidans kod.
  assert.equal(await innehall.getByRole('link', { name: ord.underlag }).count(), 0);
  assert.ok(!(await sida.content()).includes(MARKE), 'det trasiga beviset står i sidan');
  await provaSidan(sida, []);

  // Samma lista hos bolaget, med bolagets eget konto.
  await sida.goto(`${adress}/spelbolag/${PROVBOLAG.slug}`);
  await loggaInBolaget();
  await sida.waitForURL(`${adress}/spelbolag/${PROVBOLAG.slug}`);
  await tillKortleken('Era spel').click();
  await sida.waitForURL(`${adress}${HOS_BOLAGET}`);
  assert.deepEqual(await lasListan(), chefens);
  for (const [width, height] of [[390, 844], [1280, 800]] as const) {
    await sida.setViewportSize({ width, height });
    assert.deepEqual(await brister(sida), [], `bolagets sida i ${width}`);
  }
  await kontrollera(raderna.nth(1)).click();
  await innehall.getByText(ord.svar.failed.operator, { exact: true }).waitFor();
}

/** Ett annat bolags spel, för bolagets konto: 403, samma sida som för ett bolag som inte finns. */
export async function provaNekadKortlek(sida: Page, adress: string): Promise<void> {
  const svaren: string[] = [];
  for (const bolag of ['bolag-a', 'finns-inte']) {
    const svaret = await sida.goto(`${adress}${sidan('spelbolag', bolag, 'spel-a1')}`);
    svaren.push(`${svaret?.status()} ${await enRad(sida.getByRole('main'))}`);
    const html = await sida.content();
    for (const { namn, spel } of FIXTURBOLAG) assert.ok(!html.includes(namn) && !html.includes(spel), `${bolag} visar något om ${namn}`);
  }
  assert.match(svaren[0]!, /^403 .*Du har inte tillgång/);
  assert.equal(svaren[1], svaren[0]);
}
