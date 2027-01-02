// Hjälpen till klickprovet av Ändra spel, Pausa och Öppna i start.test.ts. Filen har inga egna prov. Kräver spelet som
// nytt-spel.ts lägger ut.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Page } from 'playwright-core';
import { PROVBOLAG } from '../../startprogram/konton.ts';
import { enRad } from './allt.ts';
import { provaFragan } from './bolagen.ts';
import { valdI } from './gra-studio.ts';
import { brister } from './lobbyn.ts';
import { oppetSteg, steget } from './nytt-spel.ts';

type Startord = {
  start: { andra: string; sparat: { oppet(namn: string): string; pausat(namn: string): string } };
  lagesbyte: { oppna: string; pausa: { knapp: string; fraga(namn: string): string; foljder: readonly string[] } };
};
type Andringsord = { andra: { rubrik: string; spara: string; adressen: string } };
type Nyttord = { nytt: { namn: { etikett: string }; bord: string } };
/** Webben är inget paket som andra läser, så orden laddas ur filerna, som i nytt-spel.ts. */
const TEXTER = join(import.meta.dirname, '../../../../ytor/webb/texter/spelbolag');
const lasOrd = (fil: string): Promise<unknown> => import(pathToFileURL(join(TEXTER, fil)).href);
const { start, lagesbyte } = (await lasOrd('start.ts')) as Startord;
const { andra } = (await lasOrd('andra.ts')) as Andringsord;
const { nytt } = (await lasOrd('nytt.ts')) as Nyttord;

const FORE = 'Fredagsspelet';
const EFTER = 'Lördagsspelet';
/** Adressen bildades av det första namnet, och följer aldrig med när namnet byts. */
const SPELET = 'fredagsspelet';
const LOBBYN = `/${PROVBOLAG.slug}`;
const BORDET = `${LOBBYN}/blackjack/${SPELET}`;
const BREDDER = [[390, 844], [1280, 800]] as const;

/** Kontot är inne på Era spel. oppna hämtar en sida utan konto, som den som får en länk. */
export async function provaAndraSpelet(sida: Page, adress: string, oppna: (vag: string) => Promise<{ utfall: string; html: string }>): Promise<void> {
  const innehall = sida.getByRole('main');
  const eraSpel = `${adress}/spelbolag/${PROVBOLAG.slug}`;
  const rymsIBada = async (vad: string): Promise<void> => {
    for (const [width, height] of BREDDER) {
      await sida.setViewportSize({ width, height });
      assert.deepEqual(await brister(sida), [], `${vad} i ${width}`);
    }
  };
  /** Det som en besökare utan konto får: namnet på spelets kort i lobbyn, och svaret vid bordet. */
  const utifran = async (): Promise<{ iLobbyn: boolean; bordet: string }> => {
    const [{ html }, { utfall }] = [await oppna(LOBBYN), await oppna(BORDET)];
    assert.ok(!html.includes(FORE), 'lobbyn visar det gamla namnet');
    assert.equal(html.includes(EFTER), html.includes(`?bord=${SPELET}"`), 'namnet och adressen följs åt');
    return { iLobbyn: html.includes(EFTER), bordet: utfall };
  };
  const OPPET = { iLobbyn: true, bordet: `307 /logga-in?${new URLSearchParams({ till: BORDET })}` };

  const kortet = innehall.getByRole('list', { name: 'Era spel' }).getByRole('listitem').filter({ has: sida.locator(`a[href$="/spel/${SPELET}"]`) });
  const andraKnappen = kortet.getByRole('link', { name: start.andra, exact: true });
  // Länken heter likadant på varje kort. Spelets namn är beskrivningen.
  assert.equal(await sida.locator(`[id="${await andraKnappen.getAttribute('aria-describedby')}"]`).innerText(), FORE);
  // Länken Välj bord syns bara när bordet är bytt. Den går hit, direkt till borden, utan att sidan laddas om.
  await sida.evaluate((vag) => (globalThis as unknown as { next: { router: { push(vag: string): void } } }).next.router.push(vag), `${eraSpel}/spel/${SPELET}#bord`);
  await oppetSteg(sida, 'bord');
  await valdI(sida, nytt.bord).waitFor();
  await sida.goBack();
  await andraKnappen.click();
  await sida.waitForURL(`${eraSpel}/spel/${SPELET}`);
  const spara = innehall.getByRole('button', { name: andra.spara });
  await spara.and(sida.locator(':enabled')).waitFor();
  await rymsIBada(andra.rubrik);

  await steget(sida, 'namn').click();
  const namn = innehall.getByLabel(nytt.namn.etikett);
  assert.equal(await namn.inputValue(), FORE);
  await innehall.getByText(andra.adressen).waitFor();
  await namn.fill(EFTER);
  await steget(sida, 'grans').click();
  await valdI(sida, 'Gräns').press('ArrowLeft');
  await spara.click();
  await sida.waitForURL(`${eraSpel}?sparat=${SPELET}`);
  await innehall.getByRole('status').getByText(start.sparat.oppet(EFTER)).waitFor();
  const tillLobbyn = kortet.getByRole('link', { name: EFTER, exact: true });
  assert.equal(await tillLobbyn.getAttribute('href'), `${LOBBYN}?bord=${SPELET}`);
  assert.match(await enRad(kortet), /^Lördagsspelet 5,00 kr till 2 000,00 kr · Svenska · .+ Öppet Ändra Pausa /);
  assert.deepEqual(await utifran(), OPPET);
  await rymsIBada('kortet när spelet är öppet');

  await sida.setViewportSize({ width: 390, height: 844 });
  const { pausa, oppna: oppnaOrd } = lagesbyte;
  await provaFragan(sida, kortet.getByRole('button', { name: pausa.knapp }), {
    ja: pausa.knapp, text: [pausa.fraga(EFTER), ...pausa.foljder].join(' '), rutt: `/api/spelbolag/${PROVBOLAG.slug}/spel/${SPELET}/lage`,
  });
  await kortet.getByText('Pausat', { exact: true }).waitFor();
  // Den som använder tangentbord är kvar på samma knapp, som nu öppnar.
  const oppnaKnappen = kortet.getByRole('button', { name: oppnaOrd });
  await oppnaKnappen.and(sida.locator(':focus')).waitFor({ timeout: 5_000 });
  await innehall.getByRole('status').getByText(start.sparat.pausat(EFTER)).waitFor();
  assert.equal(await tillLobbyn.count(), 0, 'ett pausat spel leder inte till lobbyn');
  assert.deepEqual(await utifran(), { iLobbyn: false, bordet: '404' });
  await rymsIBada('kortet när spelet är pausat');

  await oppnaKnappen.press('Enter');
  await kortet.getByText('Öppet', { exact: true }).waitFor();
  assert.deepEqual(await utifran(), OPPET);
  await tillLobbyn.click();
  await sida.waitForURL(`${adress}${LOBBYN}?bord=${SPELET}`);
  await sida.getByRole('region', { name: 'Ditt val' }).getByText(EFTER).waitFor();
}
