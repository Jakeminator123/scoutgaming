import assert from 'node:assert/strict';
import test from 'node:test';
import { addDealer, createEmptyProject } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { clipDealerError, clipDealerPlan, clipDealerView, clipIntakeHref, createClipDealer } from '../../components/admin/clip-dealer-flow.mjs';
import { dealerHref } from '../../components/admin/dealer-page.mjs';

// Ny dealer med egna klipp: gamla Admins klient (createStudioClient) mot en låtsasserver.
const seed = () => ({ ...addDealer(createEmptyProject(), 'saga', 'Saga Lind'), revision: 'p1' });

function server({ put = null } = {}) {
  let project = seed();
  const writes = [];
  const reply = (status, data) => ({ ok: status >= 200 && status < 300, status, json: async () => data });
  const fetchImpl = async (url, init = {}) => {
    const path = String(url);
    if (init.method === 'PUT' && path === '/admin-app/api/project') {
      const body = JSON.parse(init.body);
      writes.push(body);
      if (put) { const answer = put(body); if (answer.saved) project = { ...body.project, revision: `p${writes.length + 1}` }; return reply(answer.status, answer.data); }
      if (body.expectedRevision !== project.revision) return reply(409, { error: 'studio_revision_conflict' });
      project = { ...body.project, revision: `p${writes.length + 1}` };
      return reply(200, { project });
    }
    if (path === '/admin-app/api/project') return reply(200, { project });
    if (path === '/admin/_data/catalog') return reply(200, { source: 'registered', administration: { revisions: { project: project.revision } } });
    if (path === '/admin-app/api/videos') return reply(200, { videos: [] });
    return reply(404, { error: 'not_found' });
  };
  return { fetchImpl, writes, project: () => project, flow: createClipDealer({ fetchImpl }) };
}

async function named(name, options) {
  const s = server(options);
  await s.flow.open();
  s.flow.change(name);
  return s;
}

test('id:t räknas fram ur namnet som i gamla Admin, och ett upptaget id får ett nummer', () => {
  const project = seed();
  assert.deepEqual(clipDealerPlan(project, '  Åsa Öberg '), { label: 'Åsa Öberg', id: 'asa-oberg', stop: null });
  assert.equal(clipDealerPlan(project, 'Saga').id, 'saga-2', 'saga är upptaget av Saga Lind');
  const trashed = { ...project, dealerTrash: [{ dealer: { id: 'vera', label: 'Vera' } }] };
  assert.equal(clipDealerPlan(trashed, 'Vera').id, 'vera-2', 'en dealer i papperskorgen håller kvar sitt id');
  assert.deepEqual(clipDealerPlan(project, ''), { label: '', id: null, stop: null });
});

test('ett namn som redan finns stoppar innan något sparas', async () => {
  const s = await named('saga lind');
  const view = clipDealerView(s.flow.getState());
  assert.match(view.plan.stop, /redan en dealer som heter Saga Lind/);
  assert.equal(view.canCreate, false);
  await s.flow.create();
  assert.equal(s.writes.length, 0);
});

test('Skapa dealer sparar projektet med den nya dealern och går till klippuppladdningen', async () => {
  const s = await named('Åsa');
  assert.equal(clipDealerView(s.flow.getState()).canCreate, true);
  await s.flow.create();
  assert.equal(s.writes.length, 1);
  const [write] = s.writes;
  assert.equal(write.expectedRevision, 'p1');
  assert.deepEqual(write.project.dealers.map(row => [row.id, row.label]), [['saga', 'Saga Lind'], ['asa', 'Åsa']]);
  assert.ok(write.project.lines.some(line => line.dealerId === 'asa'), 'addDealer ger dealern sina standardrepliker');
  const state = s.flow.getState();
  assert.deepEqual(state.created, { id: 'asa', label: 'Åsa' });
  assert.equal(clipDealerView(state).href, dealerHref('asa'));
  assert.equal(clipIntakeHref('asa'), '/admin/dealers/asa', 'dealerns sida Klipp, där varje fack har Ladda upp klipp');
  await s.flow.create();
  assert.equal(s.writes.length, 1, 'en sparad dealer skapas aldrig igen');
});

test('ett id som ett snabbjobb har reserverat sägs utan tekniska ord, och namnet står kvar', async () => {
  const s = await named('Nova', { put: () => ({ status: 409, data: { error: 'studio_dealer_reserved', message: 'reserverat' } }) });
  await s.flow.create();
  const state = s.flow.getState();
  assert.equal(state.created, null);
  assert.equal(state.pending, null);
  assert.equal(state.name, 'Nova');
  assert.match(state.error, /skapas från foto just nu\. Välj ett annat namn\. Namnet finns kvar\./);
  assert.doesNotMatch(state.error, /utkast|id:t/i);
});

test('ett nej från servern sägs, och ett nytt försök läser den senaste listan', async () => {
  let first = true;
  const s = await named('Nova', { put: body => { if (first) { first = false; return { status: 409, data: { error: 'studio_revision_conflict' } }; } return { status: 200, saved: true, data: { project: { ...body.project, revision: 'p3' } } }; } });
  await s.flow.create();
  assert.match(s.flow.getState().error, /Någon annan sparade samtidigt/);
  assert.equal(clipDealerView(s.flow.getState()).canCreate, true);
  await s.flow.create();
  assert.deepEqual(s.flow.getState().created, { id: 'nova', label: 'Nova' });
});

test('ett serverfel prövas mot registret: sparad dealer godtas, annars sägs felet', async () => {
  const lost = await named('Nova', { put: () => ({ status: 502, saved: true, data: { error: 'bad_gateway' } }) });
  await lost.flow.create();
  assert.deepEqual(lost.flow.getState().created, { id: 'nova', label: 'Nova' }, 'svaret kom bort men dealern sparades');
  const failed = await named('Nova', { put: () => ({ status: 500, data: { error: 'studio_failed' } }) });
  await failed.flow.create();
  assert.equal(failed.flow.getState().created, null);
  assert.equal(failed.flow.getState().error, 'Dealern kunde inte sparas. Försök igen. Namnet finns kvar.');
  assert.equal(clipDealerError({ statusCode: 401 }), 'Du är inte inloggad längre. Logga in igen och försök sedan.');
});

test('går det inte att se om dealern sparades står försöket kvar tills det är kontrollerat', async () => {
  const s = server({ put: () => ({ status: 502, saved: true, data: { error: 'bad_gateway' } }) });
  // Läsningen direkt efter felet misslyckas en gång.
  let failNext = true;
  const flow = createClipDealer({ fetchImpl: async (url, init) => {
    if (String(url) === '/admin-app/api/project' && !init?.method && failNext && s.writes.length) { failNext = false; return { ok: false, status: 503, json: async () => ({}) }; }
    return s.fetchImpl(url, init);
  } });
  await flow.open();
  flow.change('Nova');
  await flow.create();
  let state = flow.getState();
  assert.deepEqual(state.pending, { id: 'nova', label: 'Nova' });
  assert.match(state.error, /Tryck Kontrollera/);
  assert.equal(clipDealerView(state).canCreate, false, 'ett osäkert försök skapar inte igen');
  flow.close();
  await flow.open();
  assert.deepEqual(flow.getState().pending, { id: 'nova', label: 'Nova' }, 'försöket står kvar när dialogen öppnas igen');
  await flow.check();
  state = flow.getState();
  assert.deepEqual(state.created, { id: 'nova', label: 'Nova' });
  assert.equal(s.writes.length, 1);
});
