// Klippnivåerna Grund och Utökad (packages/presentation/contracts/clip-tiers.mjs, 2026-11-08): planen gör bara nivåns jobb och
// visar kostnaden per nivå, en kedja utan nivå planeras exakt som förut (Utökad, samma indata-sha), kontraktet tar nivån bara
// i planen, och en Grund-dealer fylls på till Utökad med omgörningen niva:utokad, som bara gör det dealern saknar.
// Inga betalda anrop: planera är ren, omgörningen bara send:false (planering); provet med ffmpeg hoppas över utan ffmpeg.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { CLIP_SLOT_KINDS, CLIP_TIERS, CLIP_TIER_PLAN, CLIP_TIER_SLOTS, clipTier, clipTierFill, clipTierSlotFor, clipTierSlots, isClipTier, nextClipTier } from '../../../packages/presentation/contracts/clip-tiers.mjs';
import { FORVAL, indataSha, nivaIndata, normaliseraIndata, planMarkdown, planera } from '../pipelines/snabblage/lib/planera.mjs';
import { OMGOR_KLIPP, OMGOR_PAFYLLNING, omgorKlipp, omgorKostnad, omgorNiva, omgorRubrik } from '../../../packages/studio-registry/server/snabb-omgor.mjs';
import { validateStudioJobRequest } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';
import { snabbContinuation, snabbChainView, snabbPlanPayload } from '../../../packages/studio-registry/server/snabb-chain.mjs';
import { SNABB_SCEN_FORVAL, snabbNivaer } from '../kinds/snabb.mjs';
import { defaultRoots } from '../kinds/snabblage.mjs';
import { run } from '../pipelines/snabblage/lib/util.mjs';
import * as dealer from '../pipelines/snabblage/lib/dealer.mjs';
import { talkroppFil } from '../pipelines/snabblage/lib/talkropp.mjs';

const bas = extra => ({ ...SNABB_SCEN_FORVAL, namn: 'prov-dealer', dealer: 'kvinna, vit skjorta och svart väst', foto: 'f.jpg', fotoSha256: 'a'.repeat(64), filmbank: 'astrid2', ...extra });
const dealerSteg = plan => plan.steg.find(s => s.id === 'dealer');
const jobbId = plan => dealerSteg(plan).jobb.map(j => j.id);
/** Kontraktets fel (StudioJobError): koden studio_job_invalid och texten i detail. */
const ogiltig = text => error => error?.code === 'studio_job_invalid' && text.test(error.detail ?? '');

test('the tiers: every slot has a kind and an area, Grund plans only the necessary ones, Utökad adds the recommended ones', () => {
  assert.deepEqual(CLIP_TIERS, ['grund', 'utokad']);
  assert.deepEqual([clipTier(undefined), clipTier('grund'), clipTier('ultra'), clipTier(''), clipTier(null)], ['utokad', 'grund', null, null, null]);
  assert.deepEqual([isClipTier('grund'), isClipTier(null), isClipTier(undefined), isClipTier('Grund')], [true, false, false, false]);
  assert.deepEqual([nextClipTier('grund'), nextClipTier('utokad'), nextClipTier(undefined)], ['utokad', null, null]);
  for (const row of CLIP_TIER_SLOTS) assert.ok(CLIP_SLOT_KINDS.includes(row.slag) && row.omrade && row.spel, row.id);
  // Grund: grundloopen, åtta giv (sju platser och dealern), dolt kort, vändning, skon, gesten, till och från bord och fabrikens
  // vila (gratis ur blocken).
  assert.deepEqual(clipTierSlots('grund').map(row => row.id), ['grundloop', 'giv:pos1', 'giv:pos2', 'giv:pos3', 'giv:pos4', 'giv:pos5', 'giv:pos6', 'giv:pos7', 'giv:posdealer',
    'hole', 'flip', 'sko', 'gest', 'tillbord', 'beteende:ror-handerna']);
  assert.ok(clipTierSlots('grund').filter(row => row.slag !== 'nodvandig').every(row => !row.klipp.length), 'the only non-necessary Grund slot is free');
  assert.ok(CLIP_TIER_SLOTS.filter(row => row.slag === 'nodvandig').every(row => row.niva === 'grund'));
  assert.deepEqual(clipTierFill('grund', 'utokad'), ['beteende:blinkar', 'beteende:kliar-huvud', 'vantbit:1', 'vantbit:2', 'vantbit:3', 'talkropp']);
  assert.deepEqual(clipTierFill('utokad', 'grund'), []);
  // De rekreationella planeras av ingen nivå och läggs till med omgörningen.
  assert.deepEqual(CLIP_TIER_SLOTS.filter(row => row.niva === null).map(row => [row.id, row.slag]), [['beteende:blick', 'rekreationell'], ['beteende:nickar', 'rekreationell'], ['beteende:ler', 'rekreationell']]);
  // Varje klippnyckel i tabellen är en omgörningsnyckel, och givfacken har -i, -v och -iv ur samma block.
  for (const row of CLIP_TIER_SLOTS) for (const k of row.klipp) assert.ok(OMGOR_KLIPP.test(k), k);
  assert.deepEqual(clipTierSlotFor('pos4-iv').id, 'giv:pos4');
  // Utökad är det planen gjorde före nivåerna (inget försvinner för den som väljer Utökad).
  assert.deepEqual([FORVAL.beteenden, FORVAL.vantbitar], [[...CLIP_TIER_PLAN.utokad.beteenden], CLIP_TIER_PLAN.utokad.vantbitar]);
  for (const [k, v] of Object.entries(CLIP_TIER_PLAN.utokad.kandidater)) assert.equal(FORVAL.kandidater[k], v, k);
});

test('a chain without a tier is planned exactly as before: Utökad, the same indata sha and the same jobs', () => {
  const utan = normaliseraIndata(bas()), utokad = normaliseraIndata(bas({ omfattning: 'utokad' })), grund = normaliseraIndata(bas({ omfattning: 'grund' }));
  assert.equal('omfattning' in utan, false);
  assert.equal(indataSha(utokad), indataSha(utan), 'utokad written out does not change the plan');
  assert.notEqual(indataSha(grund), indataSha(utan));
  assert.deepEqual([utan.beteenden, utan.vantbitar, utan.talkropp, utan.kandidater.entre], [['blinkar', 'kliar-huvud'], 3, true, 2]);
  assert.deepEqual([grund.omfattning, grund.beteenden, grund.vantbitar, grund.talkropp, grund.kandidater.entre, grund.kandidater.beteende], ['grund', [], 0, false, 1, 2]);
  // Ett uttryckligt fält i indata går före nivån.
  assert.deepEqual(normaliseraIndata(bas({ omfattning: 'grund', vantbitar: 2 })).vantbitar, 2);
  assert.throws(() => normaliseraIndata(bas({ omfattning: 'ultra' })), /omfattning ska vara grund eller utokad/);
  assert.equal(planera(utan).omfattning, 'utokad');
});

test('Grund plans only what the game needs; the plan shows the cost per tier (Standard 2: 1 806 and 3 114 for the dealer step)', () => {
  const utokad = planera(normaliseraIndata(bas())), grund = planera(normaliseraIndata(bas({ omfattning: 'grund' })));
  const ids = jobbId(grund);
  assert.ok(ids.some(id => /^dealer-block_10$/.test(id)) && ids.filter(id => /^dealer-block_/.test(id)).length === 10, 'all ten blocks');
  assert.deepEqual(ids.filter(id => /andning|gest|tillbord|franbord|helfigur/.test(id)), ['dealer-andning-a', 'dealer-andning-b', 'dealer-gest-a', 'dealer-gest-b',
    'dealer-helfigur-a', 'dealer-tillbord-a-1', 'dealer-franbord-a-2']);
  assert.equal(ids.some(id => /blinkar|kliar|talkropp|vantbit/.test(id)), false);
  assert.ok(['blinkar-a', 'kliar-huvud-b', 'talkropp-b', 'vantbit-3-a', 'tillbord-b-1', 'helfigur-b'].every(s => jobbId(utokad).includes(`dealer-${s}`)));
  // Kostnaden: dealersteget på Standard 2 (foto, inget porträtt): Utökad som före nivåerna, Grund utan vilovarianterna (400),
  // väntbitarna (300), tal-kroppen (400) och det andra till och från bord-paret (208: ankaret och två wan3-delar; delen mellan
  // VILA och ankaret är syntetisk sedan 2026-11-08).
  assert.deepEqual([dealerSteg(utokad).ovre, dealerSteg(utokad).forvantat, dealerSteg(grund).ovre, dealerSteg(grund).forvantat], [3114, 3066, 1806, 1760]);
  assert.deepEqual(grund.nivaer, utokad.nivaer, 'the same table whichever tier the plan makes');
  assert.deepEqual(Object.entries(grund.nivaer).map(([niva, r]) => [niva, r.fack, r.dealer.jobb, r.dealer.ovre, r.dealer.forvantat]),
    [['grund', 15, 23, 1806, 1760], ['utokad', 21, 35, 3114, 3066]]);
  // PAOW (en kedja från före Standard 2): 1 832 och 3 140.
  const paow = planera(normaliseraIndata(bas({ filmbank: 'paow' })));
  assert.deepEqual([paow.nivaer.grund.dealer.ovre, paow.nivaer.utokad.dealer.ovre], [1832, 3140]);
  assert.deepEqual(nivaIndata(normaliseraIndata(bas()), 'utokad'), normaliseraIndata(bas()), 'Utökad of a default plan is the plan itself');
  // Uttryckliga indata går före nivåns förval: raden för planens nivå är planens total, och den andra nivån behåller dem.
  for (const extra of [{ vantbitar: 2 }, { kandidater: { beteende: 3 } }, { omfattning: 'grund', talkropp: true }, { beteenden: ['ler'] }]) {
    const p = planera(normaliseraIndata(bas(extra)));
    assert.deepEqual([p.nivaer[p.omfattning].dealer.ovre, p.nivaer[p.omfattning].total.ovre], [dealerSteg(p).ovre, p.total.ovre], JSON.stringify(extra));
  }
  assert.equal(nivaIndata(normaliseraIndata(bas({ vantbitar: 2 })), 'grund').vantbitar, 2);
  assert.equal(nivaIndata(normaliseraIndata(bas({ kandidater: { beteende: 3 } })), 'grund').kandidater.beteende, 3);
  const md = planMarkdown(grund);
  assert.match(md, /## Kostnad per nivå/);
  assert.match(md, /\| Grund \(vald\) \| 15 \| 23 \| 1 806 \| 1 760 \|/);
  assert.match(md, /niva:utokad/);
  // Kedjans plan (kinds/snabb.mjs): porträttet och dealersteget per nivå; utan foto två porträtt à 8.
  const steg = [{ steg: 'portratt', hogst: 16, forvantat: 16 }, { steg: 'dealer', hogst: 1806, forvantat: 1760 }];
  assert.deepEqual(snabbNivaer(grund, steg), { grund: { rubrik: 'Grund', fack: 15, hogst: 1822, forvantat: 1776 }, utokad: { rubrik: 'Utökad', fack: 21, hogst: 3130, forvantat: 3082 } });
  assert.equal(snabbNivaer({}, steg), null);
});

test('the job contract takes the tier only in the plan, as grund or utokad, and the chain keeps it when the plan is redone', () => {
  const kedja = '6f1c2b3a-4d5e-4f60-8a71-000000000501', namn = 'anna', etikett = 'Anna';
  const plan = omfattning => validateStudioJobRequest({ kind: 'snabb', payload: snabbPlanPayload({ kedja, namn, etikett, prov: false, beskrivning: 'kvinna', omfattning }) });
  assert.equal(plan('grund').payload.omfattning, 'grund');
  assert.equal('omfattning' in plan(undefined).payload, false);
  assert.throws(() => plan('ultra'), ogiltig(/omfattning ska vara grund eller utokad/));
  const dealerPayload = { kedja, nr: 2, efter: kedja, steg: 'dealer', namn, etikett, prov: false, tak: 2500 };
  assert.throws(() => validateStudioJobRequest({ kind: 'snabb', payload: { ...dealerPayload, omfattning: 'grund' } }), ogiltig(/omfattning hör till steget plan/));
  assert.throws(() => validateStudioJobRequest({ kind: 'snabblage', payload: { namn, steg: 'plan', indata: { ...SNABB_SCEN_FORVAL, dealer: 'kvinna', omfattning: 'ultra' } } }), ogiltig(/indata.omfattning/));
  assert.equal(validateStudioJobRequest({ kind: 'snabblage', payload: { namn, steg: 'plan', indata: { ...SNABB_SCEN_FORVAL, dealer: 'kvinna', omfattning: 'grund' } } }).payload.indata.omfattning, 'grund');
  // Kedjans vy och en ny plan: nivån följer den senaste planen; en ny nivå före de betalda stegen gör om planen med den.
  const job = (payload, status = 'succeeded') => ({ id: payload.nr === 1 ? kedja : `6f1c2b3a-4d5e-4f60-8a71-00000000050${payload.nr}`, kind: 'snabb', status, payload, createdAt: `2026-11-08T10:00:0${payload.nr}Z` });
  const jobs = [job(plan('grund').payload)];
  assert.equal(snabbChainView(jobs, kedja).omfattning, 'grund');
  const igen = snabbContinuation(jobs, kedja, { tak: 0, planIgen: true });
  assert.deepEqual(igen.map(row => [row.payload.steg, row.payload.omfattning]), [['plan', 'grund']]);
  const byt = snabbContinuation(jobs, kedja, { tak: 0, planIgen: true, omfattning: 'utokad' });
  assert.deepEqual(byt.map(row => [row.payload.steg, row.payload.omfattning]), [['plan', 'utokad']]);
  assert.equal(snabbChainView([...jobs, job({ ...byt[0].payload })], kedja).omfattning, 'utokad');
  assert.equal(snabbChainView([job(plan(undefined).payload)], kedja).omfattning, 'utokad', 'a chain from before the tiers is Utökad');
});

test('the fill to Utökad is one omgörning key alone, priced as everything Utökad adds; the tal-kropp can be redone on its own', () => {
  assert.equal(omgorNiva('niva:utokad'), 'utokad');
  assert.equal(omgorNiva('niva:grund'), null, 'there is nothing to fill to the lowest tier');
  assert.equal(OMGOR_KLIPP.test('niva:grund'), false);
  assert.deepEqual(OMGOR_PAFYLLNING.utokad, clipTierFill('grund', 'utokad'));
  assert.deepEqual(omgorKlipp(['niva:utokad'], { filmbank: 'astrid2' }), ['niva:utokad']);
  assert.equal(omgorKlipp(['niva:utokad', 'pos1']), null, 'a fill stands alone');
  assert.deepEqual(omgorKlipp(['talkropp', 'beteende:ler']), ['talkropp', 'beteende:ler']);
  const fyll = omgorKostnad(['niva:utokad'], { filmbank: 'astrid2' });
  // Vilovarianterna 2 × 100, väntbitarna 3 × 100 och tal-kroppen två kandidater à 200: högst 900.
  assert.deepEqual([fyll.hogst, fyll.forvantat, fyll.rader[0].rubrik, fyll.rader[0].delar.map(r => [r.klipp, r.hogst])], [900, 900, 'Fyll på till Utökad',
    [['beteende:blinkar', 100], ['beteende:kliar-huvud', 100], ['vantbit:1', 100], ['vantbit:2', 100], ['vantbit:3', 100], ['talkropp', 400]]]);
  assert.equal(omgorRubrik('talkropp'), 'Underlag för tal');
  // Kedjans kandidater (som jobbmotorn) och bara det som saknas.
  assert.deepEqual([omgorKostnad(['talkropp'], { kandidater: 1 }).hogst, omgorKostnad(['grundloop'], { kandidater: 3 }).hogst, omgorKostnad(['niva:utokad'], { delar: ['talkropp'], kandidater: 1 }).hogst], [200, 300, 200]);
  assert.ok(OMGOR_KLIPP.test('niva:utokad') && !OMGOR_KLIPP.test('niva:') && !OMGOR_KLIPP.test('niva:ultra'));
  assert.deepEqual(dealer.omgorKostnad({ klipp: ['talkropp'], kandidater: 2 }).map(r => [r.klipp, r.modell, r.ovre, r.forvantat]), [['talkropp', 'wan3', 400, 400]]);
  assert.deepEqual(dealer._intern.omgorJobb('omgor2', ['talkropp', 'gest'], ['a', 'b'], ['a']), ['omgor2-gest', 'omgor2-talkropp-a', 'omgor2-talkropp-b']);
});

const hasFfmpeg = spawnSync('ffmpeg', ['-version'], { stdio: 'ignore' }).status === 0;
test('a Grund dealer is filled to Utökad with only what it lacks; a fill with nothing missing does nothing', { skip: !hasFfmpeg && 'ffmpeg saknas' }, async () => {
  const namn = 'grund-dealer', state = await mkdtemp(join(tmpdir(), 'snabb-nivaer-')), roots = defaultRoots({ state }), dir = join(roots.nyDealer, namn);
  await mkdir(join(dir, 'generated', 'pose'), { recursive: true }); await mkdir(join(dir, 'admin_export'), { recursive: true }); await mkdir(join(dir, 'vila'), { recursive: true });
  for (const pose of ['vila', 'redo']) {
    await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', 'color=c=0x14D228:s=1080x1920,drawbox=x=340:y=300:w=360:h=700:color=0x3C281E:t=fill', '-frames:v', '1', join(dir, 'generated', 'pose', `${namn}_${pose}.png`)]);
  }
  await writeFile(join(dir, 'admin_export', 'filmed_profile.json'), '{}');
  // Dealern har redan blinkar (till exempel en tidigare omgörning) och väntbit 2.
  for (const f of [`${namn}_vila_blinkar_01.mp4`, `${namn}_vila_vantbit-2_01.mp4`]) await writeFile(join(dir, 'vila', f), 'x');
  const logs = [], ctx = klipp => ({ namn, roots, tools: { ffmpeg: 'ffmpeg', ffprobe: 'ffprobe' }, send: false, klipp, log: text => logs.push(text) });
  const plan = planera(normaliseraIndata({ ...SNABB_SCEN_FORVAL, namn, dealer: 'kvinna, vit skjorta och svart väst', foto: 'f.jpg', omfattning: 'grund' }));
  assert.deepEqual(dealer.pafyllningKlipp(ctx([]), 'utokad'), ['beteende:kliar-huvud', 'vantbit:1', 'vantbit:3', 'talkropp']);
  // Klippkartans fil för Admin: dealerns aktuella läge mot nästa nivå (filnamnen är leveransens, dealer.mjs och talkropp.mjs).
  assert.deepEqual(dealer.pafyllningLage(ctx([]), 'grund'), { schema: 'snabb-pafyllning/1', omfattning: 'grund', till: 'utokad', saknas: ['beteende:kliar-huvud', 'vantbit:1', 'vantbit:3', 'talkropp'] });
  assert.deepEqual(dealer.pafyllningLage(ctx([]), undefined), { schema: 'snabb-pafyllning/1', omfattning: 'utokad', till: null, saknas: [] });
  assert.equal(talkroppFil(namn), `${namn}_vila_talkropp_01.mp4`);
  const status = await dealer.omgor(ctx(['niva:utokad']), { plan });
  assert.equal(status.status, 'planerad', JSON.stringify(status));
  assert.deepEqual(status.klipp, ['beteende:kliar-huvud', 'vantbit:1', 'vantbit:3', 'talkropp']);
  assert.deepEqual(status.kostnad.map(r => [r.klipp, r.ovre]), [['beteende:kliar-huvud', 100], ['vantbit:1', 100], ['vantbit:3', 100], ['talkropp', 400]]);
  const jobb = id => join(dir, 'snabblage', 'jobb', id, 'request.json');
  for (const id of ['omgor1-beteende-kliar-huvud', 'omgor1-vantbit-1', 'omgor1-vantbit-3', 'omgor1-talkropp-a', 'omgor1-talkropp-b']) assert.ok(existsSync(jobb(id)), id);
  for (const id of ['omgor1-beteende-blinkar', 'omgor1-vantbit-2']) assert.equal(existsSync(jobb(id)), false, `${id}: the dealer has it`);
  const tal = JSON.parse(await readFile(jobb('omgor1-talkropp-a'), 'utf8'));
  assert.deepEqual([tal.body.model, tal.body.duration, tal.body.promptImage.map(row => row.position), tal.credits], ['wan3', 10, ['first', 'last'], { ovre: 200, forvantat: 200 }]);
  assert.match(logs.join('\n'), /påfyllningen till utokad gör beteende:kliar-huvud, vantbit:1, vantbit:3, talkropp/);
  // Har dealern allt som Utökad har blir påfyllningen klar utan jobb.
  for (const f of [`${namn}_vila_kliar-huvud_01.mp4`, `${namn}_vila_vantbit-1_01.mp4`, `${namn}_vila_vantbit-3_01.mp4`, `${namn}_vila_talkropp_01.mp4`]) await writeFile(join(dir, 'vila', f), 'x');
  // Stegets nr och klipp från förra omgörningen står kvar (ingen nr null).
  await writeFile(join(dir, 'snabblage', 'status.json'), JSON.stringify({ omgor: { status: 'klar', nr: 3, klipp: ['pos1'] } }));
  const tom = await dealer.omgor(ctx(['niva:utokad']), { plan });
  assert.deepEqual([tom.status, tom.nr, tom.klipp, tom.nya, tom.note], ['klar', 3, ['pos1'], [], 'inget saknas för utokad']);
  // Kontrollerna först: en dealer som inte finns färdig är ett fel, också när inget skulle göras.
  const utan = 'utan-pose', utanDir = join(roots.nyDealer, utan);
  await mkdir(join(utanDir, 'vila'), { recursive: true });
  for (const f of ['blinkar', 'kliar-huvud', 'vantbit-1', 'vantbit-2', 'vantbit-3', 'talkropp']) await writeFile(join(utanDir, 'vila', `${utan}_vila_${f}_01.mp4`), 'x');
  await assert.rejects(dealer.omgor({ ...ctx(['niva:utokad']), namn: utan }, { plan }), /finns inte färdig/);
  await assert.rejects(dealer.omgor(ctx(['niva:utokad', 'pos1']), { plan }), /niva:utokad står ensam/);
});
