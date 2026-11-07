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
  }
  assert.deepEqual(FILMBANKER.paow.block.map(row => row.block), ['block_01', 'block_02', 'block_03', 'block_04', 'block_05']);
  assert.deepEqual(FILMBANKER.astrid2.block.map(row => row.block), ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10'].map(n => `block_${n}`), 'Standard 2: ett block per -iu-tagning');
  assert.equal(filmbankAv({}), FILMBANKER.paow, 'an input from before Standard 2 is PAOW');
  assert.equal(filmbankAv({ filmbank: 'astrid2' }), FILMBANKER.astrid2);
  assert.throws(() => filmbankAv({ filmbank: 'okand' }), /okänd filmbank/);
  // Standard 2:s block: pos1 + 25 vilorutor (112), pos2–pos7 och posdealer (87), hole + 10 vilorutor (73), flip + fingrar (112),
  // à 28 credits/s (uppåt), förväntat hela sekunder nedåt. Varje block minst 2 s (Runways minsta aleph2-källa, 49 rutor).
  assert.deepEqual(BLOCK_ASTRID2.map(row => row.rutor), [112, 87, 87, 87, 87, 87, 87, 87, 73, 112]);
  // Källan förlängd till hela sekunder för nyckelbilderna (sista rutan är en VILA-gräns): 112 → 120, 87 → 96, 73 ryms (3 s).
  assert.deepEqual(BLOCK_ASTRID2.map(row => [row.ovre, row.forvantat]), [[140, 140], ...Array(7).fill([112, 112]), [86, 84], [140, 140]]);
  assert.deepEqual(BLOCK_ASTRID2[0], { block: 'block_01', rutor: 112, ...aleph2(120 / 24) });
  assert.ok(BLOCK_ASTRID2.every(row => row.rutor >= 49));
  assert.deepEqual([BLOCK_ASTRID2.reduce((s, r) => s + r.ovre, 0), BLOCK_ASTRID2.reduce((s, r) => s + r.forvantat, 0)], [1150, 1148]);
  assert.equal(BLOCK.reduce((sum, row) => sum + row.ovre, 0), 1176, 'PAOW: 240, 216, 192, 192 och 168 rutor');
});

test('a new plan saves its film bank; a plan from before Standard 2 keeps its input digest and stays on PAOW', () => {
  const gammal = indata({}), paow = indata({ filmbank: 'paow' }), ny = indata({ filmbank: STANDARD_FILMBANK });
  assert.equal(Object.hasOwn(gammal, 'filmbank'), false);
  assert.deepEqual(paow, gammal, 'PAOW is implicit: the field never appears for it');
  assert.equal(planera(paow).indataSha256, planera(gammal).indataSha256);
  assert.equal(ny.filmbank, 'astrid2');
  assert.notEqual(planera(ny).indataSha256, planera(gammal).indataSha256);
  assert.throws(() => indata({ filmbank: 'okand' }), /okänd filmbank/);
  // Dealersteget: PAOW högst 2 770 (förväntat 2 642), Standard 2 högst 2 710 (förväntat 2 502); bara blocken skiljer.
  const [d0, d1] = [planera(gammal), planera(ny)].map(dealerSteg);
  assert.deepEqual([d0.ovre, d0.forvantat], [3124, 3082]);
  assert.deepEqual([d1.ovre, d1.forvantat], [3098, 3054]);
  assert.deepEqual(d1.jobb.filter(job => /^dealer-block_/.test(job.id)).map(job => job.ovre), [140, ...Array(7).fill(112), 86, 140]);
  assert.equal(d0.indata.filmbank, 'paow'); assert.equal(d1.indata.filmbank, 'astrid2');
  assert.match(d1.indata.bank, /^bank\/astrid2-v1 \(10 block/);
  assert.equal(d1.indata.filmbankProfil, STANDARD_FILM_BANK_ID); assert.equal(d0.indata.filmbankProfil, INHERITED_FILM_BANK_ID);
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

test('omgörningen följer kedjans filmbank: blockens innehåll och pris är bankens, i kontraktet, på sidan och i workern', async () => {
  const sida = await import('../../../packages/studio-registry/server/snabb-omgor.mjs');
  const { validateStudioJobRequest } = await import('../../../packages/studio-registry/server/studio-jobs-contract.mjs');
  const { omgorKostnad } = await import('../pipelines/snabblage/lib/dealer.mjs');
  // En tabell per bank i snabb-omgor.mjs; workerns block är samma tal.
  assert.deepEqual(BLOCK_ASTRID2.map(({ block, ovre, forvantat }) => ({ block, ovre, forvantat })), sida.SNABB_BLOCK_STANDARD_2.map(({ block, ovre, forvantat }) => ({ block, ovre, forvantat })));
  assert.equal(FILMBANKER.astrid2.block, BLOCK_ASTRID2); assert.equal(sida.SNABB_BLOCKBANKER.paow, sida.SNABB_BLOCK);
  const blockklipp = ['pos1', 'pos2', 'pos3', 'pos4', 'pos5', 'pos6', 'pos7', 'posdealer'].flatMap(p => ['', '-i', '-v', '-iv'].map(s => `${p}${s}`)).concat(['hole', 'hole-i', 'flip', 'vila_till_redo', 'redo_till_vila']);
  assert.deepEqual(sida.SNABB_BLOCK_STANDARD_2.flatMap(b => b.klipp).sort(), blockklipp.sort(), 'varje blockklipp hör till precis ett block i Standard 2');
  // Standard 2:s block_02 är pos2 (PAOW:s pos3–4): pos4 krockar bara i PAOW. Block 06–10 finns bara i Standard 2.
  assert.deepEqual(sida.omgorBlockKrock(['block:block_02', 'pos4'], 'astrid2'), []);
  assert.ok(sida.omgorBlockKrock(['block:block_02', 'pos4']).length);
  assert.deepEqual(sida.omgorKlipp(['block:block_02', 'pos4'], { filmbank: 'astrid2' }), ['block:block_02', 'pos4']);
  assert.equal(sida.omgorKlipp(['block:block_08', 'posdealer'], { filmbank: 'astrid2' }), null);
  assert.deepEqual(sida.omgorKlipp(['block:block_10'], { filmbank: 'astrid2' }), ['block:block_10']);
  assert.equal(sida.omgorKlipp(['block:block_10']), null, 'PAOW har fem block');
  assert.equal(sida.omgorKlipp(['block:block_11'], { filmbank: 'astrid2' }), null);
  assert.equal(sida.omgorKlipp(['pos1'], { filmbank: 'okand' }), null);
  assert.equal(sida.omgorRubrik('block:block_10', 'astrid2'), 'Hela blocket 10: vändning av det dolda kortet');
  assert.deepEqual(sida.omgorFack('astrid2').filter(row => row.klipp.startsWith('block:')).map(row => row.klipp), ['01', '02', '03', '04', '05', '06', '07', '08', '09', '10'].map(n => `block:block_${n}`));
  assert.equal(sida.omgorFack('astrid2').find(row => row.klipp === 'block:block_02').rubrik, 'Hela blocket 2: giv till plats 2');
  assert.equal(sida.OMGOR_FACK.find(row => row.klipp === 'block:block_02').rubrik, 'Hela blocket 2: giv till plats 3–4');
  assert.equal(sida.OMGOR_FACK.filter(row => row.klipp.startsWith('block:')).length, 5);
  // Priset (källan förlängd till hela sekunder för nyckelbilderna): hela block_08 (posdealer, 87 → 96 rutor) högst 112 på
  // Standard 2, PAOW:s block_05 (156 → 168) 196; ett -iv-klipp (87 respektive 81 rutor → 96) 112 i båda.
  assert.deepEqual([sida.omgorKostnad(['block:block_08'], { filmbank: 'astrid2' }).hogst, sida.omgorKostnad(['block:block_05']).hogst], [112, 196]);
  assert.deepEqual([sida.omgorKostnad(['pos1-iv'], { filmbank: 'astrid2' }).hogst, sida.omgorKostnad(['pos1-iv']).hogst], [112, 112]);
  assert.deepEqual(omgorKostnad({ klipp: ['block:block_10'], kandidater: 2, block: FILMBANKER.astrid2.block }).map(r => [r.ovre, r.forvantat]), [[140, 140]]);
  // Kontraktet: omgörningen bär kedjans bank (bara astrid2; utan fältet PAOW) och prövar blocken mot den.
  const payload = { namn: 'ny-dealer', steg: 'omgor', send: true, klipp: ['block:block_02', 'pos4'] };
  assert.throws(() => validateStudioJobRequest({ kind: 'snabblage', payload }), error => error?.code === 'studio_job_invalid');
  assert.deepEqual(validateStudioJobRequest({ kind: 'snabblage', payload: { ...payload, filmbank: 'astrid2' } }).payload.filmbank, 'astrid2');
  assert.deepEqual(validateStudioJobRequest({ kind: 'snabblage', payload: { ...payload, klipp: ['block:block_10'], filmbank: 'astrid2' } }).payload.klipp, ['block:block_10']);
  assert.throws(() => validateStudioJobRequest({ kind: 'snabblage', payload: { ...payload, klipp: ['block:block_10'] } }), error => error?.code === 'studio_job_invalid');
  // Planens indata får namnge banken (en omplanering byter den aldrig utan att be om det).
  const indata = { rum: 'r', bord: 'b', stol: 's', dealer: 'd' };
  assert.equal(validateStudioJobRequest({ kind: 'snabblage', payload: { namn: 'ny-dealer', steg: 'plan', indata: { ...indata, filmbank: 'paow' } } }).payload.indata.filmbank, 'paow');
  assert.throws(() => validateStudioJobRequest({ kind: 'snabblage', payload: { namn: 'ny-dealer', steg: 'plan', indata: { ...indata, filmbank: 'okand' } } }), error => error?.code === 'studio_job_invalid');
  for (const bad of [{ ...payload, filmbank: 'paow' }, { ...payload, filmbank: 'okand' }, { namn: 'ny-dealer', steg: 'dealer', filmbank: 'astrid2' }])
    assert.throws(() => validateStudioJobRequest({ kind: 'snabblage', payload: bad }), error => error?.code === 'studio_job_invalid', JSON.stringify(bad));
});

test('the worker refuses an omgörning whose film bank is not the chain\'s saved bank, before anything runs', async () => {
  const { createSnabblageKind, defaultRoots } = await import('../kinds/snabblage.mjs');
  const state = await mkdtemp(join(tmpdir(), 'snabb-filmbank-omgor-'));
  await mkdir(join(state, 'anna', 'snabblage'), { recursive: true });
  await writeFile(join(state, 'anna', 'snabblage', 'indata.json'), JSON.stringify({ namn: 'anna', filmbank: 'astrid2' }));
  const kind = createSnabblageKind({ roots: defaultRoots({ state }), checks: {}, bank: { hydrate: async () => { throw new Error('inget hämtas'); } } });
  const journal = { step: async (_id, _label, fn) => fn(), note: async () => {}, artifact: async () => {} };
  await assert.rejects(kind({ job: { payload: { namn: 'anna', steg: 'omgor', send: true, klipp: ['block:block_02'] } }, journal, signal: new AbortController().signal, workDir: state }),
    error => error.code === 'snabblage_filmbank_avviker');
});
