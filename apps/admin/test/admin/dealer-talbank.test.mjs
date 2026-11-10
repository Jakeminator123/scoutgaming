// Kortet Talbank (apps/admin/components/admin/dealer-talbank-view.mjs): läget i ord, vad som ingår och när knappen går att trycka på.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { TALBANK_COST, talbankErrorText, talbankHref, talbankView } from '../../components/admin/dealer-talbank-view.mjs';

test('the card says the state in words, what is included and the rough cost, and builds only when it can', () => {
  assert.equal(talbankHref('anna-v1'), '/admin-app/api/jobs/talbank/anna-v1');
  assert.match(TALBANK_COST, /under 1 kr/);
  const missing = talbankView({ state: 'saknas', bank: null, plan: { ok: true, clips: 9, deals: 8 } });
  assert.deepEqual([missing.label, missing.planned, missing.canBuild, missing.buttonText], ['Saknas', 'Vilan, givklippen och rörelserna till och från skon: 9 klipp.', true, 'Bygg talbank']);
  const building = talbankView({ state: 'byggs', plan: { ok: true, clips: 9 } });
  assert.deepEqual([building.label, building.canBuild, building.building], ['Byggs…', false, true]);
  const done = talbankView({ state: 'klar', bank: { builtAtMs: Date.UTC(2026, 10, 9, 12), enabled: true, clips: 9 }, plan: { ok: true, clips: 9 } });
  assert.match(done.line, /^Klar 9 nov\.? 2026, 9 klipp$/);
  assert.equal(done.buttonText, 'Bygg om talbanken');
  const refused = talbankView({ state: 'saknas', plan: { ok: false, text: 'Dealern saknar en publicerad vila. Lägg till vilan först.' } });
  assert.deepEqual([refused.canBuild, refused.problem], [false, 'Dealern saknar en publicerad vila. Lägg till vilan först.']);
  assert.equal(talbankView(null).canBuild, false);
  assert.equal(talbankErrorText({ message: 'Talbanken kan inte byggas.' }, 422), 'Talbanken kan inte byggas.');
  assert.match(talbankErrorText(null, 409), /byggs redan/);
});

test('no technical words reach the card, and it sits on the voice page', () => {
  const words = [readFileSync(new URL('../../components/admin/dealer-talbank-view.mjs', import.meta.url), 'utf8'), readFileSync(new URL('../../components/admin/dealer-talbank.tsx', import.meta.url), 'utf8')]
    .join('\n').match(/'[^'\n]*'|>[^<{}\n]+</g).join(' ');
  for (const word of ['worker', 'hash', 'endpoint', 'manifest', 'RunPod', 'GPU', 'Blob']) assert.equal(new RegExp(word, 'i').test(words.replace(/\/admin-app\/api\/jobs\/talbank/g, '')), false, word);
  assert.match(readFileSync(new URL('../../components/admin/dealer-voice-tool.tsx', import.meta.url), 'utf8'), /<DealerTalbank key=\{`talbank-\$\{dealer\.id\}`\} dealerId=\{dealer\.id\} \/>/);
});
