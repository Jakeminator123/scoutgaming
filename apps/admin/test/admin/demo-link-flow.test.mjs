import assert from 'node:assert/strict';
import test from 'node:test';
import { createDemoLink, demoLinkView, demoTables } from '../../components/admin/demo-link-flow.mjs';

const ORIGIN = 'https://spel.example.test', TOKEN = ['aa', 'bb', 'cc'].join('.');
const company = { id: 'bolag-1', slug: 'jakobsspel', name: 'Jakobsspel' };
const room = (id, name, extra = {}) => ({ id, name, operatorId: 'bolag-1', game: 'blackjack', state: 'live', published: true, playable: true, dealerIds: ['nora'], dealers: [{ id: 'nora', name: 'Vera' }], playUrl: null, ...extra });
const tablesOf = rooms => demoTables({ rooms }, 'bolag-1');
const session = (actions = ['POST apikeys/create', 'POST apikeys/launch', 'POST apikeys/revoke']) => ({ availableActions: actions, gameOrigin: ORIGIN });
const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

/** Servern i provet: sessionen, och svaren per action i den ordning de anropas. */
function server({ actions, create, launch, revoke } = {}) {
  const calls = [];
  const fetchImpl = async (input, init = {}) => {
    const url = String(input), body = init.body ? JSON.parse(init.body) : null;
    calls.push({ url, method: init.method ?? 'GET', body });
    if (url === '/admin-app/api/auth/session') return reply(200, session(actions));
    if (url.endsWith('/apikeys/create')) return create ?? reply(200, { ok: true, key: { id: 'nyckel-1', name: body.name } });
    if (url.endsWith('/apikeys/launch')) return launch ?? reply(200, { ok: true, url: `${ORIGIN}/game?launch=${TOKEN}`, playerId: 'spelare-1', balance: 1000, currency: 'EUR', expiresIn: 21600 });
    if (url.endsWith('/apikeys/revoke')) return revoke ?? reply(200, { ok: true });
    throw Error('oväntat anrop ' + url);
  };
  return { fetchImpl, calls, writes: () => calls.filter(call => call.method === 'POST').map(call => call.url.split('/admin/')[1]) };
}

test('bara spelbara spelbord går att välja, och skälet står med nya Admins ord', () => {
  const tables = tablesOf([room('b', 'Bord B'), room('a', 'Bord A', { state: 'paused' }), room('c', 'Bord C', { published: false }), room('d', 'Bord D', { playable: false }),
    room('e', 'Bord E', { game: 'roulette' }), room('f', 'Bord F', { dealers: [] }), room('x', 'Annat bolag', { operatorId: 'bolag-2' }), room('g', 'Arkiverat', { state: 'archived' })]);
  assert.deepEqual(tables.map(row => [row.name, row.hinder]), [['Bord A', 'Spelbordet är pausat.'], ['Bord B', ''], ['Bord C', 'Spelbordet är inte publicerat.'], ['Bord D', 'Spelbordet går inte att spela just nu.'],
    ['Bord E', 'Demolänken startar bara blackjack.'], ['Bord F', 'Spelbordet har ingen dealer.']]);
  for (const row of tables) assert.doesNotMatch(row.hinder, /version|paket|miljö|tilldel/i);
});

test('ett enda spelbart spelbord med en dealer är förvalt, och demon heter som bolaget: ett tryck räcker', async () => {
  const { fetchImpl, calls, writes } = server();
  const flow = createDemoLink({ company, tables: tablesOf([room('bord-1', 'Vera'), room('bord-2', 'Pausat', { state: 'paused' })]), fetchImpl });
  assert.equal(demoLinkView(flow.getState()).canStart, false, 'inget går att skapa innan behörigheten är läst');
  await flow.open();
  const view = demoLinkView(flow.getState());
  assert.deepEqual([view.table.id, view.dealer.id, view.keyName, view.canStart, view.hinder], ['bord-1', 'nora', 'demo-Jakobsspel', true, '']);
  await flow.start();
  const { result, busy } = flow.getState();
  assert.equal(busy, false);
  assert.equal(result.link, `${ORIGIN}/game?launch=${TOKEN}&operator=jakobsspel&table=bord-1&dealer=nora`);
  assert.deepEqual(writes(), ['apikeys/create', 'apikeys/launch']);
  assert.deepEqual(calls[1].body, { operatorId: 'bolag-1', name: 'demo-Jakobsspel', scopes: ['launch', 'play'], purpose: 'demo' }, 'nyckeln hör till bolaget och får minsta rättigheter');
  assert.deepEqual(calls[2].body, { id: 'nyckel-1', displayName: 'Jakobsspel', currency: 'EUR', language: 'en' });
  await flow.start();
  assert.deepEqual(writes(), ['apikeys/create', 'apikeys/launch'], 'en klar demo skapas inte en gång till');
});

test('flera spelbara spelbord kräver ett val, och ett spelbord med två dealers kräver en dealer', async () => {
  const { fetchImpl, writes } = server();
  const two = { dealers: [{ id: 'nora', name: 'Vera' }, { id: 'robot', name: 'Robot' }] };
  const flow = createDemoLink({ company, tables: tablesOf([room('bord-1', 'Ett'), room('bord-2', 'Två', two)]), fetchImpl });
  await flow.open();
  assert.deepEqual([demoLinkView(flow.getState()).canStart, demoLinkView(flow.getState()).missing], [false, 'Välj ett spelbord.']);
  flow.change({ tableId: 'bord-2' });
  assert.deepEqual([demoLinkView(flow.getState()).canStart, demoLinkView(flow.getState()).missing], [false, 'Välj en dealer.']);
  flow.change({ dealerId: 'robot' });
  assert.equal(demoLinkView(flow.getState()).canStart, true);
  flow.change({ tableId: 'finns-inte' });
  assert.equal(demoLinkView(flow.getState()).canStart, false, 'ett okänt spelbord väljs aldrig');
  flow.change({ tableId: 'bord-1', name: '  ' });
  assert.deepEqual([demoLinkView(flow.getState()).canStart, demoLinkView(flow.getState()).missing], [false, 'Ge demon ett namn.']);
  await flow.start();
  assert.deepEqual(writes(), [], 'utan namn skrivs ingenting');
});

test('utan spelbart spelbord eller utan behörighet stoppar dialogen innan något skrivs', async () => {
  const none = createDemoLink({ company, tables: [], fetchImpl: server().fetchImpl });
  await none.open();
  assert.match(demoLinkView(none.getState()).hinder, /inget spelbord/);
  const paused = createDemoLink({ company, tables: tablesOf([room('bord-1', 'Vera', { state: 'paused' })]), fetchImpl: server().fetchImpl });
  await paused.open();
  assert.equal(demoLinkView(paused.getState()).hinder, 'Inget av bolagets spelbord går att spela just nu. Spelbordet är pausat.');
  const reader = server({ actions: ['GET overview'] });
  const denied = createDemoLink({ company, tables: tablesOf([room('bord-1', 'Vera')]), fetchImpl: reader.fetchImpl });
  await denied.open();
  assert.match(demoLinkView(denied.getState()).hinder, /kräver rollen admin/);
  await denied.start();
  assert.deepEqual(reader.writes(), []);
});

test('ett försök som hann skapa nyckeln men inte länken måste stängas innan nästa försök', async () => {
  const { fetchImpl, writes } = server({ launch: reply(503, { error: 'unavailable' }) });
  const flow = createDemoLink({ company, tables: tablesOf([room('bord-1', 'Vera')]), fetchImpl });
  await flow.open();
  await flow.start();
  const failed = flow.getState();
  assert.equal(failed.result, null);
  assert.deepEqual(failed.error.key, { id: 'nyckel-1', name: 'demo-Jakobsspel' });
  assert.deepEqual([demoLinkView(failed).orphan, demoLinkView(failed).canStart], [true, false]);
  flow.change({ name: 'Annat namn' });
  assert.equal(flow.getState().error.key.id, 'nyckel-1', 'en ändring i formuläret tappar inte bort nyckeln som ska stängas');
  await flow.start();
  assert.deepEqual(writes(), ['apikeys/create', 'apikeys/launch'], 'ingen andra nyckel skapas medan den första ligger kvar');
  assert.equal(flow.close(), true);
  await flow.end();
  assert.deepEqual(writes().at(-1), 'apikeys/revoke');
  assert.deepEqual([flow.getState().closing, demoLinkView(flow.getState()).canStart], ['done', true], 'när den halva demon är stängd går det att försöka igen');
});

test('Stäng demon återkallar nyckeln en gång, och ett fel lämnar knappen kvar', async () => {
  const broken = server({ revoke: reply(503, { error: 'unavailable' }) });
  const flow = createDemoLink({ company, tables: tablesOf([room('bord-1', 'Vera')]), fetchImpl: broken.fetchImpl });
  await flow.open();
  await flow.start();
  await flow.end();
  assert.equal(flow.getState().closing, 'idle');
  assert.match(flow.getState().closeError, /kunde inte återkallas/);

  const { fetchImpl, calls, writes } = server();
  const good = createDemoLink({ company, tables: tablesOf([room('bord-1', 'Vera')]), fetchImpl });
  await good.open();
  await good.start();
  await Promise.all([good.end(), good.end()]);
  await good.end();
  assert.deepEqual(writes(), ['apikeys/create', 'apikeys/launch', 'apikeys/revoke']);
  assert.deepEqual(calls.at(-1).body, { id: 'nyckel-1' });
  good.reset();
  assert.deepEqual([good.getState().result, good.getState().closing, demoLinkView(good.getState()).canStart], [null, 'idle', true], 'Ny demolänk börjar om med samma förval');

  const noRevoke = server({ actions: ['POST apikeys/create', 'POST apikeys/launch'] });
  const limited = createDemoLink({ company, tables: tablesOf([room('bord-1', 'Vera')]), fetchImpl: noRevoke.fetchImpl });
  await limited.open();
  await limited.start();
  await limited.end();
  assert.deepEqual(noRevoke.writes(), ['apikeys/create', 'apikeys/launch'], 'utan rätten att återkalla skickas inget');
});

test('dialogen stängs inte mitt i en skrivning, och sessionen läses en gång', async () => {
  let release;
  const gate = new Promise(resolve => { release = resolve; });
  const { fetchImpl, calls } = server();
  const slow = async (input, init) => { if (String(input).endsWith('/apikeys/create')) await gate; return fetchImpl(input, init); };
  const flow = createDemoLink({ company, tables: tablesOf([room('bord-1', 'Vera')]), fetchImpl: slow });
  await flow.open();
  const running = flow.start();
  assert.equal(flow.getState().busy, true);
  assert.equal(flow.close(), false);
  assert.equal(flow.getState().open, true);
  release();
  await running;
  assert.equal(flow.close(), true);
  await flow.open();
  assert.ok(flow.getState().result, 'länken finns kvar när dialogen öppnas igen');
  assert.equal(calls.filter(call => call.url === '/admin-app/api/auth/session').length, 1);
});
