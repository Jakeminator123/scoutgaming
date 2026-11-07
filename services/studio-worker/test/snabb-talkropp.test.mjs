// Tal-kroppen i dealersteget (pipelines/snabblage/lib/talkropp.mjs): wan3 10 s med VILA först och sist, läpparna stängda,
// urval som gesten men med minst rörelse i munregionen, och en manuell vilovariant som aldrig spelas av sig själv.
import test from 'node:test';
import assert from 'node:assert/strict';
import { TALKROPP_JOBB, TALKROPP_PROMPT, TALKROPP_SEKUNDER, TALKROPP_VILA, talkroppFil, talkroppJobb, valjTalkropp } from '../pipelines/snabblage/lib/talkropp.mjs';
import { idleShareEstimate } from '../../../packages/presentation/runtime/idle-policy.mjs';
import { createIdlePolicyFixture } from '../../../apps/studio/test/fixtures/idle-policy.mjs';

test('the speaking body is two wan3 candidates of 10 s at 200 credits, with closed lips in the prompt', () => {
  assert.deepEqual(talkroppJobb(['a', 'b']), [{ id: 'dealer-talkropp-a', credits: { ovre: 200, forvantat: 200 } }, { id: 'dealer-talkropp-b', credits: { ovre: 200, forvantat: 200 } }]);
  assert.equal(TALKROPP_SEKUNDER, 10);
  assert.ok(TALKROPP_JOBB.test('dealer-talkropp-a') && !TALKROPP_JOBB.test('dealer-gest-a'));
  assert.match(TALKROPP_PROMPT, /lips stay closed and relaxed/);
  assert.match(TALKROPP_PROMPT, /looks straight into the camera/);
  assert.match(TALKROPP_PROMPT, /hands resting on the table edge/);
  assert.equal(talkroppFil('bo'), 'bo_vila_talkropp_01.mp4');
});

test('the choice takes the approved candidate with the least mouth motion, and none when none is approved', () => {
  const ok = { status: 'done', iouForsta: 0.97, iouSista: 0.96, golvMaxPct: 0.1, klippkontroll: { godkand: true } };
  const rows = [{ ...ok, kandidat: 'a', munLuma: 4.2, munSiluettPct: 1 }, { ...ok, kandidat: 'b', munLuma: 1.3, munSiluettPct: 2 },
    { ...ok, kandidat: 'c', munLuma: 0.2, munSiluettPct: 0, iouSista: 0.9 }, { ...ok, kandidat: 'd', munLuma: 0.1, munSiluettPct: 0, klippkontroll: { godkand: false } }];
  assert.equal(valjTalkropp(rows).kandidat, 'b');
  assert.equal(valjTalkropp(rows.slice(2)), null);
  assert.equal(valjTalkropp([{ kandidat: 'a', status: 'failed' }]), null);
});

test('in vila.json the body is a manual variant: the idle policy never plays it by itself', () => {
  assert.equal(TALKROPP_VILA.use, 'manual');
  assert.ok(TALKROPP_VILA.description.length <= 80);
  const policy = createIdlePolicyFixture();
  const body = '99999999-2222-4333-8444-555555555555';
  policy.variants.push({ videoId: body, durationMs: 10000, use: TALKROPP_VILA.use, automatic: null, description: TALKROPP_VILA.description });
  assert.equal(idleShareEstimate(policy).shares[body], 0);
});
