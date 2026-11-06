import test from 'node:test';
import assert from 'node:assert/strict';
import { matPassning } from '../pipelines/snabblage/lib/passning.mjs';
import { planSnabbImport, snabbPassningFits, snabbPassningTargets } from '../../../apps/studio/lib/dealers/snabb-import-plan.mjs';
import { syntheticSnabbDelivery } from '../../../test/fixtures/snabb-delivery.mjs';

// Workerns passning (steget klippkarta): spelmotorns mätning ersätts här av en fake, så provet går utan ffmpeg.
const DEALER = Object.freeze({ id: 'snabbtest', label: 'Snabbtest' });
const plan = () => { const d = syntheticSnabbDelivery(DEALER); return planSnabbImport({ dealer: DEALER, leverans: d.leverans, klippkarta: d.klippkarta, vila: d.vila, filmedProfile: d.filmedProfile, dealerManifest: d.dealerManifest }); };
const fit = s => ({ schemaVersion: 1, plane: { width: 1080, height: 1920, fps: 24 }, lead: 0, cuts: [], fits: [[s, 0, 0]] });

test('passningen mäts mot grundloopen; omätbara och felande klipp lämnas utan passning, och importen läser resultatet', async () => {
  const p = plan(), { base, targets } = snabbPassningTargets(p), calls = [];
  const measure = async ({ clipPath, referencePath, clip, siblings, frame }) => {
    calls.push(clipPath);
    assert.equal(referencePath, `/leverans/${p.items.find(item => item.key === base).rel}`);
    assert.deepEqual(frame, { s: 1, tx: 0, ty: 0 });
    assert.ok(siblings.every(row => row.metadata.endPose === 'VILA' && row.path.startsWith('/leverans/')));
    if (clip.isReference) return { sourceFit: fit(1), asBase: true, cuts: [], lead: 0, segments: [{ source: 'referens' }], warnings: [] };
    if (clipPath.endsWith('snabb_1_base.mp4')) return { sourceFit: fit(1), asBase: false, cuts: [], lead: 0, segments: [{ source: 'REDO: oförändrad' }], warnings: ['ruta 0–38: kunde inte mätas, oförändrad'] };
    if (clipPath.endsWith('snabb_2_base.mp4')) throw Object.assign(Error('x'), { code: 'clip_fit_reference_unmeasurable' });
    return { sourceFit: fit(1.05), asBase: false, cuts: [], lead: 0, segments: [{ source: 'VILA ruta 0' }], warnings: [] };
  };
  const out = await matPassning({ plan: p, pathOf: rel => `/leverans/${rel}`, measure });
  assert.deepEqual(out.bas, { key: base, sha256: p.items.find(item => item.key === base).sha256 });
  assert.deepEqual(out.omatta, [{ key: 'clip:snabb_1_base.mp4', code: 'clip_fit_unmeasurable' }, { key: 'clip:snabb_2_base.mp4', code: 'clip_fit_reference_unmeasurable' }]);
  assert.equal(out.klipp.length + out.omatta.length, targets.length);
  // De tysta gesterna delar en fil: samma mätning återanvänds bara när villkoren är lika.
  assert.ok(calls.length <= targets.length);
  const read = snabbPassningFits(JSON.parse(JSON.stringify(out)), p);
  assert.equal(read.fits.size, out.klipp.length); assert.deepEqual(read.warnings, []);
  assert.deepEqual(read.fits.get(base), fit(1));

  // Avbrytning stoppar hela mätningen i stället för att lämna klippen omätta.
  const controller = new AbortController();
  await assert.rejects(matPassning({ plan: p, pathOf: rel => `/leverans/${rel}`, signal: controller.signal,
    measure: async () => { controller.abort(); throw Object.assign(Error('avbrutet'), { code: 'clip_fit_cancelled' }); } }));
});
