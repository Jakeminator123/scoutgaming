// Hjälpen till klickprovet av bolagets rapport och chefens översikt i spelarens-rundor.test.ts. Filen har inga egna prov. Kräver laggUtSpelen
// och händerna som filen redan har spelat vid Provbolagets bord: de väntade talen räknas ur databasen.
import assert from 'node:assert/strict';
import type { Databaspool } from '@scout/grund-databas';
import type { Locator, Page } from 'playwright-core';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import { type Igang, PROVSPEL } from '../../startprogram/spelen.ts';
import type { OppenSida } from '../../webblasare.ts';
import { enRad, fyllOchSkicka, riktiga } from './allt.ts';
import { brister } from './lobbyn.ts';

type Tal = { rundor: number; insats: number; ater: number; aktiva: number };
/** Plånbokens avräkningar vid bolagets spel, i hela ören. Allt i provets databas är spelat i dag. */
async function avraknat(pool: Databaspool): Promise<Tal> {
  const { rows } = await pool.query<Tal & { slug: string; valuta: string; spel: string }>(
    `SELECT o.slug, s.currency AS valuta, g.name AS spel, count(DISTINCT s.round_id)::int AS rundor, count(DISTINCT s.player_id)::int AS aktiva,
       sum(s.staked_minor)::int AS insats, sum(s.returned_minor)::int AS ater
     FROM play.settlements s JOIN identity.operators o ON o.id = s.game_operator_id JOIN publish.games g ON g.id = s.game_id GROUP BY 1, 2, 3`,
  );
  const [rad, ...fler] = rows;
  assert.ok(rad, 'inga händer är spelade: fallet ska ligga efter provet av en hel hand');
  const { slug, valuta, spel, ...tal } = rad;
  assert.deepEqual([slug, valuta, spel, fler], [PROVBOLAG.slug, PROVBOLAG.valuta, PROVSPEL[0].namn, []], 'bara Provbolagets ena spelbord är spelat');
  return tal;
}

const kronor = (oren: number): string =>
  new Intl.NumberFormat('sv-SE', { style: 'currency', currency: PROVBOLAG.valuta }).format(oren / 100).replaceAll(/\s+/g, ' ');

/** Länkarna i en lista där hela raden är tryckytan, som i bolagen.ts. */
const RADLANKAR = `[...document.querySelectorAll('li a')].filter((en) =>
  getComputedStyle(en, '::after').position === 'absolute' && en.closest('li').getBoundingClientRect().height >= 44).map((en) => en.textContent.trim())`;
/** Telefon och dator. Den sista är den som provet fortsätter i. */
async function felfri(sida: Page): Promise<void> {
  for (const [width, height] of [[390, 844], [1280, 800]] as const) {
    await sida.setViewportSize({ width, height });
    const hela = await sida.evaluate<string[]>(RADLANKAR);
    assert.deepEqual((await brister(sida)).filter((rad) => !hela.some((namn) => rad.startsWith(`${namn}: `))), [], `${sida.url()} i ${width}`);
  }
}

/** Bolagets rapport, chefens översikt och chefens sida för bolaget: samma händer, samma tal, och plånbokens. */
export async function provaRapporten({ sida, fel }: OppenSida, { adress, konton: [scout, bolagets] }: Igang, pool: Databaspool): Promise<void> {
  assert.ok(scout && bolagets);
  const { rundor, insats, ater, aktiva } = await avraknat(pool);
  // Resultatet är bolagets: det spelarna satsade minus det de fick.
  const [insatsen, utbetalningen, resultatet] = [insats, ater, insats - ater].map(kronor) as [string, string, string];
  const talen = `Insats ${insatsen} Utbetalning ${utbetalningen} Rundor ${rundor}`;
  const innehall = sida.getByRole('main');
  const innehaller = async (del: Locator, text: string, vad: string): Promise<void> => {
    const hela = await enRad(del);
    assert.ok(hela.includes(text), `${vad} saknar "${text}": ${hela}`);
  };
  /** Rapporten, lika hos bolaget och hos chefen. Allt är spelat vid samma spelbord. */
  const provaTalen = async (vad: string): Promise<void> => {
    // Resultatet är det stora talet och står först.
    await innehaller(innehall, `${resultatet} Resultat de senaste `, vad);
    await innehaller(innehall, talen, vad);
    await innehaller(innehall, 'En hand räknas när den är avgjord.', vad);
    const spelen = innehall.getByRole('list', { name: 'Per spel' }).getByRole('listitem');
    assert.equal(await spelen.count(), 1, vad);
    for (const text of [PROVSPEL[0].namn, `Insats ${insatsen}`, `Utbetalning ${utbetalningen}`, `Rundor ${rundor}`, `Resultat ${resultatet}`]) await innehaller(spelen, text, vad);
    assert.doesNotMatch(await enRad(innehall), /Kunde inte läsas|—/, vad);
  };

  const bolagetsSida = `/spelbolag/${PROVBOLAG.slug}`;
  await sida.goto(`${adress}/logga-in?${new URLSearchParams({ till: bolagetsSida })}`);
  await fyllOchSkicka(sida, bolagets.namn, bolagets.losenord);
  await sida.waitForURL(`${adress}${bolagetsSida}`);
  await sida.getByRole('navigation').first().getByRole('link', { name: 'Rapport' }).click();
  await sida.waitForURL(`${adress}${bolagetsSida}/rapport`);
  await sida.getByRole('heading', { level: 1, name: 'Rapport', exact: true }).waitFor();
  await provaTalen('bolagets rapport');
  assert.doesNotMatch(await enRad(innehall), /Scouts spelare/, 'Scouts del är bara chefens');
  await felfri(sida);
  await innehall.getByRole('link', { name: '30 dagar' }).click();
  await sida.waitForURL(`${adress}${bolagetsSida}/rapport?dagar=30`);
  await provaTalen('bolagets rapport för 30 dagar');

  // Samma fönster, nu med Scouts konto bredvid bolagets.
  await sida.goto(`${adress}/logga-in?${new URLSearchParams({ till: '/chef' })}`);
  await fyllOchSkicka(sida, scout.namn, scout.losenord);
  await sida.waitForURL(`${adress}/chef`);
  await sida.getByRole('heading', { level: 1, name: 'Översikt', exact: true }).waitFor();
  await innehaller(innehall, `${talen} Aktiva spelare ${aktiva} `, 'översikten');
  await innehaller(innehall, `${resultatet} Resultat de senaste 7 dagarna`, 'översikten');
  const bolagen = innehall.getByRole('list', { name: 'Bolagen' }).getByRole('listitem');
  assert.equal(await bolagen.count(), 1, 'bara Provbolaget har rundor');
  for (const text of [PROVBOLAG.namn, `Insats ${insatsen}`, `Utbetalning ${utbetalningen}`, `Rundor ${rundor}`, `Aktiva spelare ${aktiva}`, `Resultat ${resultatet}`]) await innehaller(bolagen, text, 'bolagets rad');
  // Före listan, så att en läsning som gick fel säger det direkt.
  assert.doesNotMatch(await enRad(innehall), /Kunde inte läsas|—/);
  // Fixturens pausade spel.
  await innehaller(innehall.getByRole('list', { name: 'Väntar' }), 'Spel A2', 'Väntar');
  await felfri(sida);

  await bolagen.getByRole('link', { name: PROVBOLAG.namn }).click();
  await sida.waitForURL(`${adress}/chef/bolag/${PROVBOLAG.slug}`);
  await sida.getByRole('heading', { level: 1, name: PROVBOLAG.namn, exact: true }).waitFor();
  await provaTalen('chefens sida för bolaget');
  await innehaller(innehall, `Varav Scouts spelare Insats ${kronor(0)} · Utbetalning ${kronor(0)} · Rundor 0`, 'Scouts del');
  await felfri(sida);

  assert.deepEqual(await avraknat(pool), { rundor, insats, ater, aktiva }, 'ingen hand avgjordes medan sidorna lästes');
  assert.deepEqual(riktiga(fel), []);
}
