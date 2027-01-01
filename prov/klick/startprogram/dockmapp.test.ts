// Provdockans mapp, läst med samma dörrar som dockspelaren och kommandot använder. Att kommandot tar emot den prövas i klickprovet.
import assert from 'node:assert/strict';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import type { KortId } from '@scout/innehall-bord/format';
import { kortplats } from '@scout/innehall-bord/platser';
import { lasMappfil, MAPPFIL } from '@scout/innehall-dockor/mapp';
import { lasBakning, stallningVid } from '@scout/innehall-rigg/bakfil';
import { FORSTA_RADERNA } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import { skrivDockmapp } from './dockmapp.ts';

test('mappen har en docka och en bakad fil per rad, och varje givet kort landar på sin egen plats', async (t) => {
  const mapp = await mkdtemp(join(tmpdir(), 'scout-dockmapp-'));
  t.after(() => rm(mapp, { recursive: true, force: true }));
  await skrivDockmapp(mapp);

  const namnen = await readdir(mapp);
  assert.equal(namnen.filter((namn) => namn.endsWith('.glb')).length, 1);
  assert.equal(namnen.length, FORSTA_RADERNA.length + 2);
  const uppgifter = lasMappfil(await readFile(join(mapp, MAPPFIL), 'utf8'));
  assert.ok(uppgifter);

  let givna = 0;
  for (const [nr, { handling, mal, fran, till, rutor }] of FORSTA_RADERNA.entries()) {
    const bakning = await lasBakning(await readFile(join(mapp, `prov-${nr}.bakad`)));
    const { huvud } = bakning;
    assert.deepEqual(
      [huvud.handling, huvud.fran, huvud.till, huvud.tider.length, huvud.docka], [handling, fran, till, rutor, uppgifter.basdocka], `rad ${nr}`,
    );
    if (handling !== 'ge-kort') continue;
    givna++;
    const id = (mal.plats ? `P${mal.plats}H${mal.hand}C${mal.kort}` : `DC${mal.kort}`) as KortId;
    const { mitt } = kortplats(id);
    const { kort } = stallningVid(bakning, huvud.landning!);
    assert.ok(kort && Math.hypot(...kort.c.map((x, i) => x - mitt[i]!)) < 1e-4, `${id} ligger på sin plats`);
    assert.equal(stallningVid(bakning, 0).kort, null, `${id} är i skon från början`);
    assert.equal(stallningVid(bakning, huvud.landning! + 1).kort, null, `${id} följer inte med hem`);
  }
  assert.ok(givna > 0);
});
