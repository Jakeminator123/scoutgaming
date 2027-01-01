// Stegen på studions tagningsplan, till dealern.test.ts: från första sidan till planen, och byte av dealer. Inga egna prov.
import assert from 'node:assert/strict';
import type { Page } from 'playwright-core';
import { DIREKTIVEN, FILMDEALER } from '../../startprogram/filmdealern.ts';
import { STUDION } from '../../startprogram/matris.ts';
import { brister } from '../sidan/lobbyn.ts';

/** Kräver en inloggad utvecklare, och filmdealern ur laggInFilmdealern. */
export async function provaTagningsplanen(sida: Page, adress: string): Promise<void> {
  const annat: string[] = [];
  sida.on('request', (fraga) => {
    if (fraga.method() !== 'GET' || new URL(fraga.url()).origin !== adress) annat.push(`${fraga.method()} ${new URL(fraga.url()).origin}`);
  });
  await sida.goto(`${adress}${STUDION}`);
  const innehall = sida.getByRole('main');
  await innehall.getByRole('link', { name: 'Tagningsplan', exact: true }).click();
  await sida.getByRole('heading', { level: 1, name: 'Tagningsplan' }).waitFor();

  const dealrarna = innehall.getByRole('navigation', { name: 'Välj dealer' });
  const vald = (namn: string) => dealrarna.getByRole('link', { name: namn, exact: true }).and(sida.locator('[aria-current="page"]'));
  await vald('En ny dealer').waitFor();
  assert.equal(await innehall.getByText('Inget direktiv', { exact: true }).count() > 0, true);
  assert.equal(await innehall.getByText(DIREKTIVEN[0].beskrivning).count(), 0);

  await dealrarna.getByRole('link', { name: FILMDEALER.namn, exact: true }).click();
  await vald(FILMDEALER.namn).waitFor();
  for (const { beskrivning } of DIREKTIVEN) await innehall.getByText(beskrivning, { exact: true }).waitFor();
  await innehall.getByText('Priset är en uppgift. Inget köps här.', { exact: true }).waitFor();
  assert.match(await innehall.innerText(), /\d,\d\d\sUSD/);
  assert.equal(await innehall.locator('button, input, select, textarea, form').count(), 0);

  await sida.setViewportSize({ width: 390, height: 844 });
  assert.deepEqual(await brister(sida), []);
  assert.deepEqual(annat, []);
}
