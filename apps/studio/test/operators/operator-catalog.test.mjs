import { createLegacyProject } from '../fixtures/legacy-project.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { } from '../../../../packages/presentation/contracts/studio-model.mjs';
import { buildOperatorCatalog } from '../../lib/operator-catalog.mjs';
import { studioChat } from '../../lib/studio-server.mjs';
import { prepareDecision, validateCatalog } from '../../../../packages/director/engine.mjs';
import { createLabServer } from '../../../../services/openclaw/lab/src/server.mjs';
import { readSettings } from '../../lib/director-settings.mjs';

const createSeedProject = createLegacyProject;
// The inventory carries no media families: every dealer reads its saved lines.
const inventory = () => ({ families: [], videos: [] });
const message = { dealerId: 'astrid', message: 'Vilka videor och varianter finns?', conversationId: 'operator-manifest-fixture' };
const settings = { remoteUrl: 'https://fixture.invalid', remoteToken: 'fixture-only-token' };

test('without inventory families every dealer has the explicitly labelled legacy catalog', () => {
  for (const dealer of ['astrid', 'vera', 'amira', 'mei']) {
    const catalog = buildOperatorCatalog(createSeedProject(), inventory(), dealer);
    assert.deepEqual(validateCatalog(catalog), { valid: true, errors: [] });
    assert.equal(catalog.events.length, 16);
    assert.ok(catalog.events.flatMap(node => node.variants).every(variant => variant.label.includes('2D-prov')));
    assert.ok(!catalog.events.some(node => node.id.startsWith('operator.')));
  }
});

test('studio chat sends the current inventory through the existing authenticated remote contract', async () => {
  const registry = inventory(), project = createSeedProject(), before = structuredClone(project);
  let captured;
  const result = await studioChat(message, { settings, project, videoRegistry: registry, fetchImpl: async (url, options) => {
    captured = JSON.parse(options.body);
    assert.equal(String(url), 'https://fixture.invalid/api/studio/chat');
    assert.equal(options.headers.Authorization, 'Bearer fixture-only-token');
    assert.equal(options.redirect, 'error');
    assert.deepEqual(validateCatalog(captured.catalog), { valid: true, errors: [] });
    assert.doesNotThrow(() => prepareDecision(captured.catalog, captured.input));
    return Response.json({ reply: 'En standardvideo, inga varianter.', provider: { status: 'responded' } });
  } });
  assert.equal(result.reply, 'En standardvideo, inga varianter.');
  assert.match(captured.catalog.revision, /^operator-saved-/);
  assert.equal(captured.catalog.events.length, 16);
  assert.deepEqual(project, before);
  assert.ok(!JSON.stringify(captured).includes('fixture-only-token'));
});

test('explicit unsaved draft is validated and scoped without being saved or replaced by stored project', async () => {
  const saved = createSeedProject(), draft = structuredClone(saved), registry = inventory();
  draft.idlePolicy.base[0].weight = 80; draft.idlePolicy.base[1].weight = 20;
  let captured;
  await studioChat({ ...message, project: draft }, { project: saved, videoRegistry: registry, settings, fetchImpl: async (_url, options) => {
    captured = JSON.parse(options.body);
    return Response.json({ reply: 'Utkast.', provider: { status: 'responded' } });
  } });
  assert.match(captured.catalog.revision, /^operator-draft-/);
  assert.match(captured.catalog.sourceNote, /osparat utkast/);
  assert.equal(saved.idlePolicy.base[0].weight, 90);
  await assert.rejects(studioChat({ ...message, project: { ...draft, privateShoe: ['SECRET'] } }, { settings, fetchImpl: () => assert.fail('Invalid draft must not reach a model') }), /okänt fält/);
});

test('actual authenticated relay passes the inventory catalog to the tool-less operator, not product speech', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'croupier-operator-catalog-'));
  const runtime = readSettings({ envFiles: [], env: { LAB_DATA_DIR: directory, LAB_API_TOKEN: 'fixture-relay-token',
    OPENCLAW_BASE_URL: 'http://127.0.0.1:18789', OPENCLAWAPI_KEY: 'fixture-gateway-key' } });
  let modelBody;
  const { server, store } = await createLabServer({ settings: () => runtime, fetchImpl: async (_url, options) => {
    modelBody = JSON.parse(options.body);
    return Response.json({ choices: [{ message: { content: 'Goodluck har en standardfil och inga varianter.' } }] });
  } });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); await rm(directory, { recursive: true, force: true }); });
  const before = await store.load();
  const reply = await studioChat(message, { project: createSeedProject(), videoRegistry: inventory(),
    settings: { remoteUrl: `http://127.0.0.1:${server.address().port}`, remoteToken: 'fixture-relay-token' } });
  assert.equal(reply.provider.status, 'responded');
  assert.equal(modelBody.model, 'openclaw/croupier-chat');
  assert.equal(modelBody.tool_choice, 'none');
  const payload = JSON.parse(modelBody.messages[1].content);
  assert.equal(payload.catalog.events.length, 16);
  assert.match(modelBody.messages[0].content, /shadow asks for advice but still plays baseline/);
  assert.match(modelBody.messages[0].content, /Chat cannot modify the catalog/);
  assert.match(modelBody.messages[0].content, /croupier-speech handles player replies/);
  assert.doesNotMatch(JSON.stringify(payload), /fixture-relay-token|fixture-gateway-key|exampleEvent|privateShoe|playerId/);
  assert.deepEqual(await store.load(), before, 'operator advice never overwrites the deployed catalog');
});
