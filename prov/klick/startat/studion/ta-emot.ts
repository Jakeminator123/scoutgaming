// Stegen när en färdig docka tas emot, till gra-studion.test.ts och studion.test.ts: från rutan på steg 1 till dockan som står stilla på steg 2, med bara
// tangentbordet. Inga egna prov. Stegen väntar på text och på ytans data-docka, aldrig på jobbet: dealerworkern kan vila i 15 sekunder.
// Dockorna görs här, av provdockan.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { provdocka } from '@scout/prov-klick/provdocka';
import type { Locator, Page } from 'playwright-core';
import { medPool } from '../../startprogram/konton.ts';
import { STUDION } from '../../startprogram/matris.ts';
import { tabbaTill } from '../sidan/gra-studio.ts';
import { brister } from '../sidan/lobbyn.ts';
import { INPUTSTEGET } from './personerna.ts';

export const DOCKSTEGET = `${STUDION}/2-docka`;
/** Aldrig en verklig persons namn. */
const NAMN = 'Provdocka A';
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

type Nod = { name: string; scale?: readonly number[] };

/** Provdockan med ändrade noder. Dokumentet är filens första del, och talen efter det är desamma. */
function medNoder(andra: (nod: Nod) => void): Buffer {
  const fil = Buffer.from(provdocka());
  const slut = 20 + fil.readUInt32LE(12);
  const dokument = JSON.parse(fil.toString('utf8', 20, slut)) as { nodes: Nod[] };
  dokument.nodes.forEach(andra);
  const json = Buffer.from(JSON.stringify(dokument));
  const del = Buffer.concat([json, Buffer.alloc((4 - (json.length % 4)) % 4, ' ')]);
  const ny = Buffer.concat([fil.subarray(0, 20), del, fil.subarray(slut)]);
  ny.writeUInt32LE(ny.length, 8);
  ny.writeUInt32LE(del.length, 12);
  return ny;
}

const medFingrar = (andel: number): Buffer => medNoder((nod) => {
  if (/Hand(?:Index|Middle|Ring|Pinky)1$/.test(nod.name)) nod.scale = [andel, andel, andel];
});
/** Utan brister: fingrarna är så långa som på en av handprofilerna. */
export const gronDocka = (): Buffer => medFingrar(0.69);
/** Händerna ligger mellan profilerna, närmast den minsta. Den är inte förvald när inget är mätt. */
export const mellanDocka = (): Buffer => medFingrar(0.55);
/** Saknar en arm, och kan därför inte röra sig. */
const trasigDocka = (): Buffer => medNoder((nod) => {
  if (nod.name === 'LeftArm') nod.name = 'Arm';
});

/** En docka vars händer inte känns igen: steg 1 säger var storleken väljs, den närmaste är vald på steg 2, och valet når servern. */
export async function provaHandstorlek(sida: Page, adress: string, databas: { migrator: string; ca: string }): Promise<void> {
  // Som i provaTaEmot: lyssningen på filväljaren ska vara på före trycket.
  sida.on('filechooser', () => {});
  await sida.goto(`${adress}${INPUTSTEGET}`);
  const innehall = sida.getByRole('main');
  await innehall.getByRole('button', { name: 'Ta emot en docka' }).click();
  const rutan = sida.getByRole('dialog', { name: 'Ta emot en docka' });
  await rutan.getByLabel('Namn').fill('Provdocka B');
  const valjaren = sida.waitForEvent('filechooser');
  await rutan.getByRole('button', { name: 'Välj fil' }).click();
  await (await valjaren).setFiles({ name: 'mellan.glb', mimeType: '', buffer: mellanDocka() });
  await rutan.getByText('Du väljer storleken på steg 2, när dockan är mottagen.').waitFor();
  await rutan.getByRole('group', { name: 'Syns en verklig person?' }).getByRole('radio', { name: 'Nej' }).click();
  await rutan.getByRole('button', { name: 'Ta emot', exact: true }).click();
  await sida.waitForURL((nu) => nu.pathname === DOCKSTEGET);
  const { dealer, fil } = Object.fromEntries(new URL(sida.url()).searchParams);

  // Samma svar som dealerworkern ger, utan att vänta på att den vilar klart. Har den redan tagit jobbet svarar den själv.
  await medPool(databas.migrator, databas.ca, async (pool) => void (await pool.query(
    "UPDATE studio.jobs SET status = 'succeeded', progress = $2, finished_at = now() WHERE target_key = $1 AND status = 'queued'",
    [`dealer/${dealer}/fil/${fil}`, { steg: 'handstorlek', tal: { ogonMun: 0, narmast: 2 } }],
  )));
  await sida.reload();
  await innehall.getByRole('group', { name: 'Välj handstorlek' }).getByRole('radio', { name: 'Små händer', checked: true }).waitFor();
  const svaret = sida.waitForResponse((ett) => new URL(ett.url()).pathname === '/studio/api/dockor');
  await innehall.getByRole('button', { name: 'Använd storleken' }).click();
  const fragan = (await svaret).request().postDataJSON() as Record<string, unknown>;
  assert.equal((await svaret).status(), 200);
  assert.deepEqual([fragan.id, fragan.fil, fragan.handprofil], [dealer, fil, 'kvinna']);
}

/** Kräver en inloggad utvecklare, och att ingen person är klar att använda. */
export async function provaTaEmot(sida: Page, adress: string): Promise<void> {
  const adresser: string[] = [];
  const skickat: string[] = [];
  sida.on('request', (fraga) => {
    adresser.push(decodeURIComponent(fraga.url()));
    if (fraga.method() === 'POST') skickat.push(new URL(fraga.url()).pathname.replace(/[0-9a-f-]{36}/, '…'));
  });
  // Hela vägen: slås lyssningen på först vid trycket hinner Chrome ibland öppna sin egen filväljare, och då kommer händelsen aldrig.
  sida.on('filechooser', () => {});
  const innehall = sida.getByRole('main');
  const tryck = async (...tangenter: string[]): Promise<void> => {
    for (const tangent of tangenter) await sida.keyboard.press(tangent);
  };
  const harFokus = (en: Locator): Promise<void> => en.and(sida.locator(':focus')).waitFor();
  const felfri = async (vad: string): Promise<void> => {
    for (const width of [320, 390]) {
      await sida.setViewportSize({ width, height: 844 });
      assert.deepEqual(await brister(sida), [], `${vad} i ${width}`);
    }
  };

  await sida.goto(`${adress}${INPUTSTEGET}`);
  const knappen = innehall.getByRole('button', { name: 'Ta emot en docka' });
  await knappen.and(sida.locator(':enabled')).waitFor();
  await tabbaTill(sida, knappen, 'Ta emot en docka');
  await tryck('Enter');
  const rutan = sida.getByRole('dialog', { name: 'Ta emot en docka' });
  const falt = rutan.getByLabel('Namn');
  await harFokus(falt);
  assert.equal(await falt.getAttribute('name'), null);
  const valj = async (namn: string, buffer: Buffer): Promise<void> => {
    await tabbaTill(sida, rutan.getByRole('button', { name: /^Välj (?:en annan )?fil$/ }), 'Välj fil');
    const valjaren = sida.waitForEvent('filechooser');
    await tryck('Enter');
    await (await valjaren).setFiles({ name: namn, mimeType: '', buffer });
  };
  const taEmot = rutan.getByRole('button', { name: 'Ta emot', exact: true });

  // En nekad fil får sin mening, och det finns ingen knapp att skicka den med.
  await valj('trasig.glb', trasigDocka());
  await rutan.getByText('Dockan kan inte röra sig som den är. Gör om den i games, eller välj Bygg som docka när den finns.').waitFor();
  assert.equal(await taEmot.count(), 0);
  await felfri('en brist');

  await valj('gron.glb', gronDocka());
  await rutan.getByText('Filen klarade kontrollen.').waitFor();
  // Ja är förvalt. Ingen person är klar, och rutan säger varför det inte går.
  const fragan = rutan.getByRole('group', { name: 'Syns en verklig person?' });
  await fragan.getByRole('radio', { name: 'Ja', checked: true }).waitFor();
  await rutan.getByText(/^Ingen person är klar att använda än, så dockan går inte att ta emot\./).waitFor();
  assert.ok(await taEmot.isDisabled());
  await tabbaTill(sida, fragan.getByRole('radio', { checked: true }), 'Syns en verklig person?');
  await tryck('ArrowRight');
  await fragan.getByRole('radio', { name: 'Nej', checked: true }).waitFor();
  // Utan namn skickas inget, och fokus går till fältet.
  await tabbaTill(sida, taEmot, 'Ta emot');
  await tryck('Enter');
  await rutan.getByText('Skriv ett namn på högst 120 tecken.').waitFor();
  await harFokus(falt);
  assert.deepEqual(skickat, []);
  await felfri('grönt');

  await sida.keyboard.type(NAMN);
  await tabbaTill(sida, taEmot, 'Ta emot');
  // Svaret hålls tills båda trycken är gjorda.
  const bada = Promise.withResolvers<void>();
  await sida.route('**/studio/api/filer/tillstand', async (fraga) => {
    await bada.promise;
    await fraga.continue();
  });
  await tryck('Enter', 'Enter');
  bada.resolve();
  await sida.waitForURL((nu) => nu.pathname === DOCKSTEGET);
  assert.deepEqual(skickat, ['/studio/api/filer/tillstand', '/studio/api/filer/…/klar', '/studio/api/dockor']);

  const lanken = sida.url();
  const fragor = Object.fromEntries(new URL(lanken).searchParams);
  assert.deepEqual(Object.keys(fragor), ['dealer', 'fil']);
  for (const id of Object.values(fragor)) assert.match(id, UUID);
  /** Namnet, kontrollen och dockan vid bordet. Filen syns direkt, innan kontrollen är klar. */
  const visas = async (): Promise<void> => {
    await innehall.getByRole('heading', { name: NAMN, exact: true }).waitFor();
    await innehall.locator('[data-kontroll]').getByText('Kontrollen av dockan').waitFor();
    await innehall.locator('canvas[data-docka="klar"]').waitFor();
  };
  await visas();
  await felfri('steg 2');
  await sida.reload();
  await visas();
  assert.equal(sida.url(), lanken);

  // Ett id som inte finns, eller en fil som inte är dockans, ger listan utan val. Därifrån går det att välja.
  for (const fraga of [`dealer=${randomUUID()}`, `dealer=${fragor.dealer}&fil=${randomUUID()}`]) {
    await sida.goto(`${adress}${DOCKSTEGET}?${fraga}`);
    await innehall.getByText('Dockan i länken finns inte. Välj en i listan.').waitFor();
    assert.equal(await innehall.locator('canvas').count(), 0);
  }
  const iListan = innehall.getByRole('list', { name: 'Dockorna' }).getByRole('link', { name: NAMN });
  await tabbaTill(sida, iListan, NAMN);
  await tryck('Enter');
  // Filen står kvar i länken tills dealerworkern har gjort versionen.
  await sida.waitForURL((nu) => nu.searchParams.get('dealer') === fragor.dealer && [null, fragor.fil].includes(nu.searchParams.get('fil')));
  await innehall.getByRole('heading', { name: NAMN, exact: true }).waitFor();
  assert.deepEqual(adresser.filter((en) => en.includes('Provdocka')), []);
}
