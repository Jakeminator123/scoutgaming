// Bolag › Tilldelat i Admin: utkastet ur tilldelningen och publiceringen av hela
// tilldelningen till paketets publiceringsväg (operator-package,
// publish-assignment) med CAS på revisionen. Serverns regler provas i
// admin-assignment.test.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { allowLocked, assignmentDirty, assignmentDraft, assignmentProblem, assignmentPublishError, publishAssignment, publishCompanyAssignment, toggleAllow, toggleListItem } from '../../lib/operator-assignment-client.mjs';
import { PACKAGE_RECEIPT_MISMATCH } from '../../lib/operator-package-client.mjs';

const view = { allow: { dealer: true, tableAsset: false, background: false, language: false, limit: true, pause: false },
  adjustable: { dealer: true, tableAsset: false, background: true }, limitPresets: ['casual'], languages: ['sv', 'en'],
  options: { limitPresets: ['casual', 'prive', 'high'], languages: ['en', 'sv'] } };

test('the draft narrows, stays inside the scene template and keeps a fixed list order', () => {
  let draft = assignmentDraft(view);
  assert.equal(assignmentDirty(view, draft), false);
  assert.equal(allowLocked(view, 'tableAsset'), true);
  assert.equal(allowLocked(view, 'background'), false);
  assert.equal(allowLocked(view, 'pause'), false);
  draft = toggleAllow(draft, 'pause', true);
  draft = toggleListItem(draft, 'limitPresets', 'high', true, view.options.limitPresets);
  draft = toggleListItem(draft, 'limitPresets', 'prive', true, view.options.limitPresets);
  assert.deepEqual(draft.limitPresets, ['casual', 'prive', 'high']);
  assert.equal(assignmentDirty(view, draft), true);
  assert.equal(assignmentProblem(view, draft), '');
  assert.match(assignmentProblem(view, toggleAllow(draft, 'tableAsset', true)), /miljön/);
  assert.match(assignmentProblem(view, { ...draft, limitPresets: [] }), /insatsprofil/);
  assert.match(assignmentProblem(null, draft), /ingen publicerad miljö/);
});

test('saving posts the whole assignment to the package path and checks the receipt', async () => {
  const calls = [];
  const draft = toggleAllow(assignmentDraft(view), 'pause', true);
  const fetchImpl = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) });
    return Response.json({ ok: true, operatorId: 'north', packageRevision: 5, assignment: { ...view, allow: draft.allow } });
  };
  const saved = await publishAssignment({ endpoint: '/admin-app/api/admin/operator-package', operatorId: 'north', revision: 4, draft, fetchImpl });
  assert.equal(saved.ok, true);
  assert.equal(saved.revision, 5);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, '/admin-app/api/admin/operator-package');
  assert.equal(calls[0].init.method, 'POST');
  assert.equal(calls[0].init.credentials, 'same-origin');
  assert.deepEqual(calls[0].body, { action: 'publish-assignment', operatorId: 'north', expectedPackageRevision: 4,
    assignment: { allow: draft.allow, limitPresets: ['casual'], languages: ['sv', 'en'] } });
  // Fel revision i kvittot, en konflikt och ett nätfel bekräftas aldrig som sparade.
  const wrong = await publishAssignment({ endpoint: '/x', operatorId: 'north', revision: 4, draft,
    fetchImpl: async () => Response.json({ ok: true, operatorId: 'north', packageRevision: 9, assignment: view }) });
  assert.deepEqual([wrong.ok, wrong.needsRefresh], [false, true]);
  const conflict = await publishAssignment({ endpoint: '/x', operatorId: 'north', revision: 4, draft,
    fetchImpl: async () => Response.json({ error: 'Conflict' }, { status: 409 }) });
  assert.deepEqual([conflict.ok, conflict.needsRefresh], [false, true]);
  assert.match(conflict.error, /Inget publicerades/);
  const offline = await publishAssignment({ endpoint: '/x', operatorId: 'north', revision: 4, draft, fetchImpl: async () => { throw new Error('offline'); } });
  assert.equal(offline.ok, false);
});

// Combined edits are one request and one revision; separate edits keep their contracts.
test('one Publicera publishes both edits atomically and keeps single-edit contracts', async () => {
  const draft = toggleAllow(assignmentDraft(view), 'pause', true);
  const run = async (payload, status = 200, { lanes = ['one', 'two'], withDraft = true } = {}) => {
    const calls = [];
    const result = await publishCompanyAssignment({ endpoint: '/x', operatorId: 'north', revision: 4, lanes, draft: withDraft ? draft : null,
      fetchImpl: async (_url, init) => { calls.push(JSON.parse(init.body)); return Response.json(payload, { status }); } });
    return { calls, result };
  };
  const receipt = { ok: true, operatorId: 'north', packageRevision: 5, lanes: ['one', 'two'], assignment: { ...view, ...draft } };
  const both = await run(receipt);
  assert.deepEqual(both.calls, [{ action: 'publish-company-assignment', operatorId: 'north', expectedPackageRevision: 4, lanes: ['one', 'two'], assignment: draft }]);
  assert.deepEqual([both.result.ok, both.result.revision, both.result.done], [true, 5, ['lanes', 'assignment']]);
  assert.match(both.result.message, /Version 5/);
  const onlyLanes = await run(receipt, 200, { withDraft: false });
  assert.deepEqual(onlyLanes.calls, [{operatorId: 'north', lanes: ['one', 'two'], expectedPackageRevision: 4}]);
  assert.deepEqual([onlyLanes.result.ok, onlyLanes.result.done], [true, ['lanes']]);
  const onlyAssignment = await run(receipt, 200, { lanes: null });
  assert.deepEqual(onlyAssignment.calls.map(body => [body.action, body.expectedPackageRevision]), [['publish-assignment', 4]]);
  assert.deepEqual([onlyAssignment.result.ok, onlyAssignment.result.done], [true, ['assignment']]);
  for (const status of [403, 409, 422, 503]) {
    const failed = await run({ error: 'rejected' }, status);
    assert.equal(failed.calls.length, 1);
    assert.deepEqual([failed.result.ok, failed.result.revision, failed.result.done, failed.result.needsRefresh], [false, 4, [], status === 409 || status >= 500]);
    assert.doesNotMatch(failed.result.error, /Urvalet är publicerat/);
  }
  for (const patch of [{operatorId:'south'}, {packageRevision:6}, {package_revision:6}, {lanes:['one']}, {assignment:null}, {assignment:view}]) {
    const wrong = await run({...receipt,...patch});
    assert.deepEqual([wrong.calls.length, wrong.result.done, wrong.result.needsRefresh, wrong.result.error], [1, [], true, PACKAGE_RECEIPT_MISMATCH]);
  }
  const offline = await publishCompanyAssignment({endpoint:'/x',operatorId:'north',revision:4,lanes:['one','two'],draft,
    fetchImpl:async()=>{throw Error('connection lost after commit');}});
  assert.deepEqual([offline.ok,offline.done,offline.revision,offline.needsRefresh],[false,[],4,true]);
  assert.match(offline.error,/kunde inte bekräftas/);
  assert.doesNotMatch(offline.error,/Inget publicerades/);
});

// Admins listor (partner-assignment.mjs): dagens sida ändrar dem inte, men en sparning får aldrig ta bort dem.
test('the page sends Admin\'s lists back unchanged and names a refused list item', async () => {
  const lists = { dealers: ['paow'], backgrounds: ['55555555-5555-4555-8555-555555555555'] };
  const listed = { ...view, lists };
  const draft = toggleAllow(assignmentDraft(listed), 'pause', true);
  assert.equal(assignmentDirty(listed, assignmentDraft(listed)), false);
  const bodies = [];
  const fetchImpl = async (url, init) => { bodies.push(JSON.parse(init.body)); return Response.json({ ok: true, operatorId: 'north', packageRevision: 5, assignment: { ...listed, allow: draft.allow } }); };
  assert.equal((await publishAssignment({ endpoint: '/x', operatorId: 'north', revision: 4, draft, fetchImpl })).ok, true);
  assert.deepEqual(bodies[0].assignment, { allow: draft.allow, limitPresets: ['casual'], languages: ['sv', 'en'], ...lists });
  // Utan listor skickas exakt dagens tre fält.
  assert.deepEqual(Object.keys(assignmentDraft(view)).sort(), ['allow', 'languages', 'limitPresets']);
  const refused = await publishAssignment({ endpoint: '/x', operatorId: 'north', revision: 4, draft,
    fetchImpl: async () => Response.json({ error: 'assignment_invalid', code: 'assignment_invalid', field: 'backgrounds', id: 'gone', reason: 'unknown' }, { status: 422 }) });
  assert.equal(refused.error, 'Tilldelningen godtogs inte: Bakgrundslistan (gone) finns inte i biblioteket. Inget publicerades.');
});
