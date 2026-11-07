// Filmbanken per kedja (Standard 2, 2026-11-07): nya planer görs på astrid2-v1, en plan från före Standard 2 är PAOW och
// behåller sin indata-sha, blockens pris är bankens, och dealersteget nekar innan något skickas när den hämtade banken
// eller fabrikens påbörjade dealer har en annan bank än kedjan. Inget betalt, ingen Dealer Factory (state.json skrivs här).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BLOCK, BLOCK_ASTRID2, FILMBANKER, STANDARD_FILMBANK, aleph2, filmbankAv } from '../pipelines/snabblage/lib/kostnad.mjs';
import { normaliseraIndata, planera } from '../pipelines/snabblage/lib/planera.mjs';
import { kedjansFilmbank } from '../pipelines/snabblage/lib/dealer.mjs';
import { SNABB_SCEN_FORVAL } from '../kinds/snabb.mjs';
import { STANDARD_FILM_BANK_ID, INHERITED_FILM_BANK_ID, registeredFilmedProfileById } from '../../../packages/presentation/contracts/filmed-profiles/registry.mjs';

const indata = extra => normaliseraIndata({ ...SNABB_SCEN_FORVAL, namn: 'prov-dealer', dealer: 'kvinna, vit skjorta och svart väst', foto: 'f.jpg', fotoSha256: 'a'.repeat(64), ...extra });
const dealerSteg = plan => plan.steg.find(row => row.id === 'dealer');

test('the standard bank is Standard 2 and every film bank names its registered profile', () => {
  assert.equal(STANDARD_FILMBANK, 'astrid2');
  assert.equal(FILMBANKER[STANDARD_FILMBANK].profil, STANDARD_FILM_BANK_ID, 'the library and the register agree on the standard');
  assert.equal(FILMBANKER.paow.profil, INHERITED_FILM_BANK_ID, 'PAOW stays the bank a dealer without a profile inherits');
  for (const bank of Object.values(FILMBANKER)) {
    assert.ok(registeredFilmedProfileById(bank.profil), bank.profil);
    assert.deepEqual(bank.block.map(row => row.block), ['block_01', 'block_02', 'block_03', 'block_04', 'block_05']);
  }
  assert.equal(filmbankAv({}), FILMBANKER.paow, 'an input from before Standard 2 is PAOW');
  assert.equal(filmbankAv({ filmbank: 'astrid2' }), FILMBANKER.astrid2);
  assert.throws(() => filmbankAv({ filmbank: 'okand' }), /okänd filmbank/);
  // Standard 2:s block: 160, 174, 174, 174 och 189 rutor à 28 credits/s (uppåt), förväntat hela sekunder nedåt.
  assert.deepEqual(BLOCK_ASTRID2.map(row => row.rutor), [160, 174, 174, 174, 189]);
  assert.deepEqual(BLOCK_ASTRID2.map(row => [row.ovre, row.forvantat]), [[187, 168], [203, 196], [203, 196], [203, 196], [221, 196]]);
  assert.deepEqual(BLOCK_ASTRID2[0], { block: 'block_01', rutor: 160, ...aleph2(160 / 24) });
  assert.equal(BLOCK.reduce((sum, row) => sum + row.ovre, 0), 1122, 'PAOW unchanged');
});

test('a new plan saves its film bank; a plan from before Standard 2 keeps its input digest and stays on PAOW', () => {
  const gammal = indata({}), paow = indata({ filmbank: 'paow' }), ny = indata({ filmbank: STANDARD_FILMBANK });
  assert.equal(Object.hasOwn(gammal, 'filmbank'), false);
  assert.deepEqual(paow, gammal, 'PAOW is implicit: the field never appears for it');
  assert.equal(planera(paow).indataSha256, planera(gammal).indataSha256);
  assert.equal(ny.filmbank, 'astrid2');
  assert.notEqual(planera(ny).indataSha256, planera(gammal).indataSha256);
  assert.throws(() => indata({ filmbank: 'okand' }), /okänd filmbank/);
  // Dealersteget: PAOW högst 2 770 (förväntat 2 642), Standard 2 högst 2 665 (förväntat 2 558); bara blocken skiljer.
  const [d0, d1] = [planera(gammal), planera(ny)].map(dealerSteg);
  assert.deepEqual([d0.ovre, d0.forvantat], [2770, 2642]);
  assert.deepEqual([d1.ovre, d1.forvantat], [2665, 2558]);
  assert.deepEqual(d1.jobb.filter(job => /^dealer-block_/.test(job.id)).map(job => job.ovre), [187, 203, 203, 203, 221]);
  assert.equal(d0.indata.filmbank, 'paow'); assert.equal(d1.indata.filmbank, 'astrid2');
  assert.match(d1.indata.bank, /^bank\/astrid2-v1 \(5 block/);
});

test('the dealer step refuses before anything is sent when the fetched bank or the started dealer has another bank', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'snabb-filmbank-'));
  const out = join(dir, 'df', 'dealer_outputs', 'anna');
  await mkdir(out, { recursive: true }); await mkdir(join(dir, 'bank'), { recursive: true });
  const ctx = { namn: 'anna', roots: { bank: join(dir, 'bank') } };
  const F = { state: async () => JSON.parse(await readFile(join(out, 'state.json'), 'utf8').catch(() => 'null')) };
  const ny = indata({ filmbank: 'astrid2' }), gammal = indata({});
  await assert.rejects(kedjansFilmbank(ctx, F, ny), /banken i .* är tom/);
  await writeFile(join(dir, 'bank', 'plan.json'), JSON.stringify({ bankId: 'paow-motion-reference-v1' }));
  await assert.rejects(kedjansFilmbank(ctx, F, ny), /kedjans filmbank är Standard 2/);
  assert.equal(await kedjansFilmbank(ctx, F, gammal), FILMBANKER.paow);
  await writeFile(join(dir, 'bank', 'plan.json'), JSON.stringify({ bankId: 'astrid2-motion-reference-v1' }));
  assert.equal(await kedjansFilmbank(ctx, F, ny), FILMBANKER.astrid2);
  // Fabriken sparade PAOW när dealern skapades: en dealer byter aldrig bank mitt i.
  await writeFile(join(out, 'state.json'), JSON.stringify({ bankId: 'paow-motion-reference-v1', blocks: {} }));
  await assert.rejects(kedjansFilmbank(ctx, F, ny), /byter aldrig bank/);
  await writeFile(join(out, 'state.json'), JSON.stringify({ bankId: 'astrid2-motion-reference-v1', blocks: {} }));
  assert.equal((await kedjansFilmbank(ctx, F, ny)).bank, 'astrid2');
});
