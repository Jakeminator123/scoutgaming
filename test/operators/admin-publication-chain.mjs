import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createPublicationChain, company, otherCompany, compositionId} from '../fixtures/admin-publication-chain.mjs';
import {createPresentationRoomClient, createPresentationRoomController} from '../../apps/studio/lib/rooms/presentation-room-client.mjs';
import {readPackagePresentation} from '../../packages/presentation/server/presentation-package.mjs';
import {loadLobbyCatalog, lobbySelection, playUrlFor} from '../../apps/studio/client/runtime/public-lobby-catalog.mjs';
import {gameLaneFromDocument} from '../../packages/presentation/contracts/game-selection.mjs';
import {resolvePlayerSelection} from '../../packages/presentation/runtime/player-choices.mjs';
import {createStudioNativeAuth} from '../../packages/studio-access/studio-native-auth.mjs';
import {createStudioDocumentApi} from '../../apps/studio/lib/studio-document-api.mjs';
import {createStudioAdminApi} from '../../apps/studio/lib/studio-admin-api.mjs';
import {createOperatorPackageApi} from '../../apps/studio/lib/operator-package-api.mjs';
import {validateProject} from '../../packages/presentation/contracts/studio-model.mjs';

// One package crosses actual N1/N2/public/game selectors. Only storage, account
// rows, provider metadata and runtime capabilities are synthetic. This does not
// start a game engine, prove player login, play media or certify production SQL.
const root = fileURLToPath(new URL('../..', import.meta.url));
const require = createRequire(new URL('../../apps/studio/package.json', import.meta.url));
const {build} = require('esbuild');
const browserModule = process.env.CROUPIER_BROWSER_FIXTURE_MODULE;
const roomEndpoint = '/studio/api/admin/presentation-room';
const partnerPath = slug => '/studio/api/partner/snapshot?operator=' + slug;
let bundlePromise;

function browserBundle() {
  return bundlePromise ??= build({stdin: {contents: `
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {PartnerOperatorWorkspace} from './apps/studio/components/partner/partner-operator-workspace.jsx';
    import {LobbyProvider} from './apps/studio/client/lobby/components/lobby-provider.tsx';
    import {OperatorsSection} from './apps/studio/client/lobby/components/sections/operators-section.tsx';
    import {RoomsSection} from './apps/studio/client/lobby/components/sections/rooms-section.tsx';
    import {DealersSection} from './apps/studio/client/lobby/components/sections/dealers-section.tsx';
    import {SelectionTicket} from './apps/studio/client/lobby/components/selection-ticket.tsx';
    const props = JSON.parse(document.getElementById('fixture-data').textContent);
    createRoot(document.getElementById('root')).render(props.surface === 'partner'
      ? <PartnerOperatorWorkspace {...props}/>
      : <LobbyProvider><OperatorsSection/><RoomsSection/><DealersSection/><SelectionTicket/></LobbyProvider>);
  `, resolveDir: root, loader: 'tsx'}, bundle: true, write: false, format: 'esm', platform: 'browser', jsx: 'automatic',
  outfile: resolve(root, 'fixture.js'), external: ['/composition-runtime/compositor.js'],
  // Match Next's static-image import shape without reading or serving media.
  plugins: [{name: 'fixture-image-metadata', setup(plugin) {
    plugin.onLoad({filter: /\.(?:png|jpg)$/}, () => ({contents: 'export default {src:"/fixture-image"}', loader: 'js'}));
  }}],
  nodePaths: [resolve(root, 'apps/studio/node_modules'), resolve(root, 'apps/studio/client/node_modules')],
  alias: {'@/lib/catalog.mjs': resolve(root, 'apps/studio/client/runtime/public-lobby-catalog.mjs'),
    '@': resolve(root, 'apps/studio/client/lobby'),
    'react': resolve(root, 'apps/studio/node_modules/react'), 'react-dom': resolve(root, 'apps/studio/node_modules/react-dom'),
    'next/link': resolve(root, 'apps/studio/client/runtime/navigation.tsx'),
    'next/navigation': resolve(root, 'apps/studio/client/runtime/navigation.tsx'),
    'next/image': resolve(root, 'apps/studio/client/runtime/image.ts')},
  define: {'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_LAB_BASE_PATH': '"/studio"',
    'process.env.NEXT_PUBLIC_ADMIN_WORKSPACE': '"1"'}, logLevel: 'silent'});
}

async function publishWithExistingController(f, {operator = company, name = 'C6 publicerat rum'} = {}) {
  const previousBase = process.env.NEXT_PUBLIC_LAB_BASE_PATH;
  process.env.NEXT_PUBLIC_LAB_BASE_PATH = '/studio';
  const client = createPresentationRoomClient({fetchImpl: async (path, options) => f.handle(new Request(
    new URL(path, f.origin), {...options, headers: {...options?.headers, cookie: f.auth.admin,
      ...(options?.method === 'POST' ? {origin: f.origin, 'sec-fetch-site': 'same-origin'} : {})}}))});
  const controller = createPresentationRoomController({client});
  try {
    await controller.configure({...f.props, operator});
    assert.equal(controller.getSnapshot().preflight?.ready, true, JSON.stringify(controller.getSnapshot()));
    controller.setName(name);
    await controller.create(controller.getSnapshot().key);
    assert.equal(controller.getSnapshot().status, 'success', JSON.stringify(controller.getSnapshot()));
    return controller.getSnapshot().receipt;
  } finally {
    controller.cancel();
    if (previousBase === undefined) delete process.env.NEXT_PUBLIC_LAB_BASE_PATH;
    else process.env.NEXT_PUBLIC_LAB_BASE_PATH = previousBase;
  }
}

function decodeEntry(html) {
  const dataset = {};
  for (const [, attribute, value] of html.matchAll(/data-(game-[a-z-]+)="([^"]*)"/g))
    dataset[attribute.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = value.replaceAll('&quot;', '"')
      .replaceAll('&amp;', '&').replaceAll('&#39;', "'").replaceAll('&lt;', '<').replaceAll('&gt;', '>');
  return gameLaneFromDocument(dataset);
}

async function assertPublishedChain(f, receipt) {
  assert.equal(receipt.packageRevision, 1);
  assert.notEqual(receipt.room.id, compositionId);
  assert.equal(receipt.room.operatorId, company.id);
  assert.equal(receipt.room.presentationLaneId, compositionId);
  const pack = await f.store.getCurrentPackage(company.id), frozen = readPackagePresentation(pack);
  assert.equal(pack.revision, receipt.packageRevision);
  assert.deepEqual(pack.tables, [receipt.room.id]);
  assert.equal(frozen.projectRevision, f.props.projectRevision);
  assert.equal(f.operators.tables.operator_packages.length, 1, 'only the N1 publication created a package');

  const response = await f.request(partnerPath(company.slug), {cookie: f.auth.north});
  assert.equal(response.status, 200);
  const partner = await response.json();
  assert.equal(partner.accessClass, 'partner');
  assert.equal(partner.packageRevision, String(receipt.packageRevision));
  assert.deepEqual(partner.presentation, frozen, 'N2 receives the exact newly frozen package');
  // Partnerportalen reads the room's state, resolved dealer, bound config version and lobby link from the same package.
  assert.deepEqual(partner.tables, [{id: receipt.room.id, name: receipt.room.name, operatorId: company.id,
    game: 'blackjack', state: 'live', status: 'active', presentationId: compositionId,
    dealer: {id: 'astrid', label: 'Astrid'}, configVersion: null,
    playUrl: `/game?game=blackjack&operator=${company.slug}&table=${receipt.room.id}`}]);

  const publicRooms = await f.publicRooms.read(company.slug);
  assert.equal(publicRooms.packageRevision, receipt.packageRevision);
  assert.equal(publicRooms.rooms[0].id, receipt.room.id);
  assert.equal(publicRooms.rooms[0].presentation.id, compositionId);

  // A foreign company with its own usable package must still be unable to
  // launch North's room; otherwise a missing package could mask the room guard.
  const southReceipt = await publishWithExistingController(f, {operator: otherCompany, name: 'C6 South rum'});
  const southPack = await f.store.getCurrentPackage(otherCompany.id);
  assert.equal(southReceipt.room.operatorId, otherCompany.id);
  assert.notEqual(southReceipt.room.id, receipt.room.id);
  assert.notEqual(southReceipt.room.id, compositionId);
  assert.equal(southPack.revision, southReceipt.packageRevision);
  assert.deepEqual(southPack.tables, [southReceipt.room.id]);
  assert.equal(f.operators.tables.operator_packages.length, 2, 'each N1 publication created its own company package');
  assert.deepEqual(await f.store.getCurrentPackage(company.id), pack, 'South publication does not republish North');
  const catalog = await loadLobbyCatalog({fetchImpl: path => f.request(path, {cookie: ''})});
  assert.deepEqual(catalog.operators.map(row => row.id), [company.slug, otherCompany.slug]);
  const selected = lobbySelection(catalog, {operatorId: company.slug,
    roomKey: `${company.slug}:${receipt.room.id}`, dealerId: 'astrid'});
  assert.equal(selected.room.id, receipt.room.id);
  // A new room has no published game settings yet: the lobby lists it as being prepared and offers no game
  // start (the shared table would refuse every seat with room_config_missing). The entry route itself still
  // resolves the room, which is what the rest of this chain follows.
  assert.equal(selected.room.preparing, true);
  assert.equal(playUrlFor(selected), undefined);
  const settled = selection => ({...selection, room: {...selection.room, preparing: undefined}});
  const href = playUrlFor(settled(selected));
  const launch = await f.request(href, {cookie: ''});
  assert.equal(launch.status, 200);
  const entry = decodeEntry(await launch.text());
  assert.equal(entry.operator, company.slug);
  assert.equal(entry.packageRevision, receipt.packageRevision);
  assert.equal(entry.roomId, receipt.room.id);
  assert.equal(entry.dealer, 'astrid');
  assert.equal(entry.lane, receipt.room.gameLaneId);

  const southSelection = lobbySelection(catalog, {operatorId: otherCompany.slug,
    roomKey: `${otherCompany.slug}:${southReceipt.room.id}`, dealerId: 'astrid'});
  assert.equal(southSelection.room.preparing, true);
  const southLaunch = await f.request(playUrlFor(settled(southSelection)), {cookie: ''});
  assert.equal(southLaunch.status, 200, 'South can launch its own published room before the cross-company denial');
  const southEntry = decodeEntry(await southLaunch.text());
  assert.equal(southEntry.operator, otherCompany.slug);
  assert.equal(southEntry.roomId, southReceipt.room.id);
  assert.equal(southEntry.packageRevision, southReceipt.packageRevision);
  assert.equal(southEntry.dealer, 'astrid');

  const before = structuredClone(f.operators.tables.operator_packages), administration = await f.repository.readDocument('administration');
  assert.equal((await f.request(partnerPath(company.slug), {cookie: f.auth.south})).status, 403, 'foreign membership cannot read N2');
  const south = await f.request(partnerPath(otherCompany.slug), {cookie: f.auth.south});
  assert.equal(south.status, 200);
  const southPartner = await south.json();
  assert.equal(southPartner.packageRevision, String(southReceipt.packageRevision));
  assert.deepEqual(southPartner.tables, [{id: southReceipt.room.id, name: southReceipt.room.name, operatorId: otherCompany.id,
    game: 'blackjack', state: 'live', status: 'active', presentationId: compositionId,
    dealer: {id: 'astrid', label: 'Astrid'}, configVersion: null,
    playUrl: `/game?game=blackjack&operator=${otherCompany.slug}&table=${southReceipt.room.id}`}]);
  const wrongCompany = new URL(href, f.origin); wrongCompany.searchParams.set('operator', otherCompany.slug);
  assert.equal((await f.request(wrongCompany.pathname + wrongCompany.search)).status, 404, 'foreign company cannot launch this room');
  const wrongRoom = new URL(href, f.origin); wrongRoom.searchParams.set('table', compositionId);
  assert.equal((await f.request(wrongRoom.pathname + wrongRoom.search)).status, 404, 'a composition ID is not a room');
  const body = f.publications.find(row => row.status === 200).body;
  assert.equal((await f.request(roomEndpoint, {cookie: f.auth.north, body})).status, 401, 'N2 session cannot publish through N1');
  const role = f.operators.tables.operator_roles.find(row => row.operator_id === company.id && row.role_id === 'partner-admin');
  const permissions = role.permissions; role.permissions = '[]';
  try {assert.equal((await f.request(partnerPath(company.slug), {cookie: f.auth.north})).status, 403, 'fresh role without overview permission is denied');}
  finally {role.permissions = permissions;}
  assert.deepEqual(f.operators.tables.operator_packages, before, 'denied requests never republish');
  assert.deepEqual(await f.store.getCurrentPackage(company.id), pack, 'North retains the exact revision followed through the chain');
  assert.deepEqual(await f.repository.readDocument('administration'), administration, 'denied requests never change room ownership');
  return {href, partner, pack};
}

test('C6 existing publication controller and APIs carry one new frozen revision through N2, lobby and game entry', async () => {
  const bundle = await browserBundle();
  assert.ok(bundle.outputFiles.some(file => file.path.endsWith('.js') && file.contents.length), 'real browser components remain importable in CI');
  const f = await createPublicationChain();
  const receipt = await publishWithExistingController(f);
  await assertPublishedChain(f, receipt);
});

test('C6 N2 publication shares the current registry and rolls back package, audit and draft together', async () => {
  const f = await createPublicationChain(undefined, {roomAppearance: true});
  const receipt = await publishWithExistingController(f);
  const endpoint = '/studio/api/partner/branding?operator=' + company.slug;
  const initial = await (await f.request(endpoint, {cookie: f.auth.north})).json();
  const branding = {...initial.branding, roomOverrides: {[receipt.room.id]: {color: '#445566'}}};
  const command = body => f.request(endpoint, {cookie: f.auth.north,
    body: {expectedPackageRevision: receipt.packageRevision, ...body}});
  assert.equal((await command({action: 'save-draft', expectedDraftRevision: 0, branding})).status, 200);
  const reviewResponse = await command({action: 'review', expectedDraftRevision: 1});
  assert.equal(reviewResponse.status, 200);
  const review = await reviewResponse.json(), before = structuredClone(f.operators.tables);
  const project = await f.repository.readDocument('project');
  const publish = () => command({action: 'publish', expectedDraftRevision: 1, reviewToken: review.reviewToken});
  f.operators.before('write-branding-draft', () => {throw Object.assign(Error('fixture constraint'), {code: '23514'});});
  assert.equal((await publish()).status, 422, 'failure after package publication reaches the existing operator fixture');
  assert.deepEqual(f.operators.tables, before, 'failed draft acknowledgement rolls back package and audit');
  assert.deepEqual(await f.repository.readDocument('project'), project);
  const published = await publish();
  assert.equal(published.status, 200, await published.clone().text());
  const saved = await published.json();
  assert.equal(saved.packageRevision, receipt.packageRevision + 1);
  assert.equal(saved.draft, null);
  assert.deepEqual(saved.branding, branding);
  assert.deepEqual(readPackagePresentation(await f.store.getCurrentPackage(company.id)), initial.presentation);
});

// Admin skapar spelbordet med Nytt spelbord (room-quick-create.mjs); här samma POST genom den befintliga
// kontrollern, och därefter N2 i webbläsaren.
test('C5/C6 N1 room creation, N2 room draft and reviewed publication reach the public lobby and game entry',
  {skip: browserModule ? false : 'Set CROUPIER_BROWSER_FIXTURE_MODULE to run the isolated C6 browser chain', timeout: 60_000}, async t => {
    const {chromium} = await import(pathToFileURL(browserModule).href);
    const channel = process.env.CROUPIER_BROWSER_FIXTURE_CHANNEL;
    const browser = await chromium.launch({headless: true, ...(channel ? {channel} : {}),
      args: ['--disable-background-networking', '--disable-component-update', '--disable-domain-reliability']});
    let server, f, origin;
    t.after(async () => {await browser.close(); if (server?.listening) await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));});
    const errors = [], escaped = [], bundle = await browserBundle();
    const js = bundle.outputFiles.find(file => file.path.endsWith('.js')).text;
    const css = bundle.outputFiles.find(file => file.path.endsWith('.css'))?.text ?? '';
    server = createServer(async (incoming, outgoing) => {
      try {
        const chunks = []; for await (const chunk of incoming) chunks.push(chunk);
        const body = Buffer.concat(chunks), request = new Request(origin + incoming.url,
          {method: incoming.method, headers: incoming.headers, ...(body.length ? {body} : {})});
        const path = new URL(request.url).pathname;
        let response;
        if (path === '/lobby' || /^\/(?:studio\/)?partner\//.test(path)) {
          const props = path.includes('/partner/') ? await f.partnerPageProps(request) : f.props;
          response = new Response(
          '<!doctype html><html lang="sv"><meta charset="utf-8"><link rel="stylesheet" href="/fixture.css"><div id="root"></div>'
          + '<script id="fixture-data" type="application/json">' + JSON.stringify(props).replaceAll('<', '\\u003c') + '</script>'
          + '<script type="module" src="/fixture.js"></script></html>', {headers: {'content-type': 'text/html; charset=utf-8'}});
        } else if (path === '/fixture.js') response = new Response(js, {headers: {'content-type': 'application/javascript'}});
        else if (path === '/fixture.css') response = new Response(css, {headers: {'content-type': 'text/css'}});
        // The flow does not load or accept media; decorative local image requests
        // are blank in this fixture. No media provider is reachable.
        else if (path.startsWith('/admin/_assets/lobby/') || path === '/fixture-image' || path === '/favicon.ico') response = new Response(null, {status: 204});
        else response = await f.handle(request);
        outgoing.writeHead(response.status, Object.fromEntries(response.headers)); outgoing.end(Buffer.from(await response.arrayBuffer()));
      } catch (error) {
        if ([401, 403, 404].includes(error.statusCode)) {outgoing.writeHead(error.statusCode); outgoing.end('Workspace unavailable');}
        else {errors.push(error.message); outgoing.writeHead(500); outgoing.end();}
      }
    });
    await new Promise((resolve, reject) => {server.once('error', reject); server.listen(0, '127.0.0.1', resolve);});
    origin = 'http://127.0.0.1:' + server.address().port; f = await createPublicationChain(origin, {roomAppearance: true});
    const context = await browser.newContext({viewport: {width: 1280, height: 900}, serviceWorkers: 'block'});
    context.setDefaultTimeout(10_000);
    await context.route('**/*', route => {
      if (new URL(route.request().url()).origin === origin) return route.continue();
      escaped.push(route.request().url()); return route.abort('blockedbyclient');
    });
    const useCookie = async value => {
      await context.clearCookies(); const split = value.indexOf('=');
      await context.addCookies([{name: value.slice(0, split), value: value.slice(split + 1), url: origin}]);
    };
    await useCookie(f.auth.admin);
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
      const path = new URL(response.url()).pathname;
      if (path.startsWith('/studio/api/') && response.status() >= 400) errors.push('Unexpected API response ' + response.status() + ' ' + path);
    });
    const receipt = await publishWithExistingController(f), chain = await assertPublishedChain(f, receipt);
    await useCookie(f.auth.north);
    // The page has not opened anything yet; read the partner snapshot through the same handler the server forwards to.
    const partnerResponse = await f.handle(new Request(origin + partnerPath(company.slug), {headers: {cookie: f.auth.north}}));
    const partner = {status: partnerResponse.status, body: await partnerResponse.json()};
    assert.equal(partner.status, 200); assert.deepEqual(partner.body.presentation, chain.partner.presentation);
    assert.equal(partner.body.packageRevision, String(receipt.packageRevision));
    // Unlike an API-only receipt, this mounts the complete N2 workspace from
    // authenticated production page data and follows its actual navigation.
    const overview = '/partner/' + company.slug, rooms = overview + '/rooms';
    const roomQuery = '?room=' + receipt.room.id;
    const beforePartner = structuredClone(f.operators.tables.operator_packages);
    const beforeAdministration = await f.repository.readDocument('administration');
    assert.equal((await page.goto(origin + overview + roomQuery)).status(), 200);
    const workspace = page.locator('[data-surface="partner"]');
    await workspace.getByRole('heading', {name: 'Översikt', exact: true}).waitFor();
    // The shell: company, "Tilldelning från Scoutgaming · Version N" and the role word (TERMINOLOGI).
    assert.equal(await workspace.locator('.side .context b').textContent(), 'Version ' + receipt.packageRevision);
    assert.equal(await workspace.locator('.side .foot .who .small').textContent(), 'administratör');
    const staffLinks = () => workspace.locator('a[href="/admin"], a[href^="/lobby"]');
    assert.equal(await staffLinks().count(), 0, 'ordinary N2 never receives staff portal links');
    // A menu entry may carry a count after its label (tables, pending items).
    const nav = workspace.getByRole('navigation', {name: 'Meny', exact: true});
    const menu = label => nav.getByRole('link', {name: new RegExp('^' + label + '\\s*\\d*$')});
    const brandingRead = page.waitForResponse(response => new URL(response.url()).pathname === '/studio/api/partner/branding');
    await menu('Spelbord').click();
    const brandingResponse = await brandingRead;
    assert.equal(brandingResponse.status(), 200);
    const branding = await brandingResponse.json();
    assert.equal(branding.operatorId, company.id); assert.equal(branding.packageRevision, receipt.packageRevision);
    assert.equal(branding.canConfigure, true); assert.deepEqual(branding.presentation, chain.partner.presentation);
    assert.equal(branding.rooms.find(room => room.id === receipt.room.id)?.presentationLaneId, compositionId, 'the room shows the published scene template');
    await page.waitForURL(origin + rooms + roomQuery);
    // Spelbord: a selected room opens its editor with one heading row (the room name and its
    // state), the published version in the status line and a play-test link. The breadcrumb
    // "Spelbord" opens the list of room cards; the company default is its own scope.
    const appearance = workspace.getByRole('region', {name: 'Spelbordets materialval och publicering', exact: true});
    const roomName = new RegExp('^' + receipt.room.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const assertRoom = async (packageRevision = receipt.packageRevision) => {
      await appearance.getByRole('heading', {level: 1, name: roomName}).waitFor();
      assert.match(await appearance.getByRole('heading', {level: 1}).textContent(), /öppet$/, 'the live room is marked open');
      await appearance.getByRole('status').filter({hasText: 'Publicerad version ' + packageRevision}).waitFor();
      const play = appearance.getByRole('link', {name: 'Provspela', exact: true});
      const url = new URL(await play.getAttribute('href'), origin);
      assert.equal(url.searchParams.get('operator'), company.slug); assert.equal(url.searchParams.get('table'), receipt.room.id);
      assert.equal(await staffLinks().count(), 0);
    };
    const crumbs = () => workspace.getByRole('navigation', {name: 'Brödsmulor', exact: true});
    const roomCard = async () => {
      await workspace.getByRole('heading', {level: 1, name: 'Spelbord', exact: true}).waitFor();
      const card = workspace.getByRole('list', {name: 'Spelbord', exact: true}).getByRole('button', {name: 'Öppna ' + receipt.room.name, exact: true});
      await card.waitFor(); return card;
    };
    const companyHeading = () => appearance.getByRole('heading', {level: 1, name: 'Bolagets standard', exact: true});
    await assertRoom();
    await page.reload(); await assertRoom();
    await menu('Översikt').click();
    await page.waitForURL(origin + overview + roomQuery);
    await workspace.getByRole('heading', {name: 'Översikt', exact: true}).waitFor();
    await page.goBack(); await page.waitForURL(origin + rooms + roomQuery); await assertRoom();
    await page.goForward(); await page.waitForURL(origin + overview + roomQuery);
    await workspace.getByRole('heading', {name: 'Översikt', exact: true}).waitFor();
    await menu('Spelbord').click(); await page.waitForURL(origin + rooms + roomQuery); await assertRoom();
    await crumbs().getByRole('link', {name: 'Spelbord', exact: true}).click();
    await page.waitForURL(origin + rooms);
    assert.match(await (await roomCard()).textContent(), /öppet/);
    await workspace.getByRole('button', {name: 'Bolagets standard', exact: true}).click();
    await page.waitForURL(origin + rooms + '?scope=company'); await companyHeading().waitFor();
    await page.reload(); await companyHeading().waitFor();
    await page.goBack(); await page.waitForURL(origin + rooms); await roomCard();
    await page.goBack(); await page.waitForURL(origin + rooms + roomQuery); await assertRoom();
    await page.goForward(); await page.waitForURL(origin + rooms); await roomCard();
    await page.goForward(); await page.waitForURL(origin + rooms + '?scope=company'); await companyHeading().waitFor();
    assert.equal((await page.goto(origin + '/partner/' + otherCompany.slug + '/rooms' + roomQuery)).status(), 403);
    assert.equal(await page.locator('[data-surface="partner"]').count(), 0, 'foreign page never renders a workspace');
    // The same real loader distinguishes N1 from membership-bound N2; the
    // positive control ensures absence above is not just a missing header.
    await useCookie(f.auth.admin);
    assert.equal((await page.goto(origin + '/studio' + rooms + roomQuery)).status(), 200);
    await workspace.getByRole('link', {name: 'Admin ↗', exact: true}).waitFor();
    assert.equal(await workspace.getByRole('link', {name: 'Spelarlobby ↗', exact: true}).getAttribute('href'), '/lobby?operator=' + company.slug + '&room=' + receipt.room.id);
    assert.deepEqual(f.operators.tables.operator_packages, beforePartner, 'workspace visits never republish');
    assert.deepEqual(await f.repository.readDocument('administration'), beforeAdministration, 'workspace visits never change room ownership');
    // Write through the real N2 workspace and HTTP handler. The selected room
    // owns the override; the frozen composition and company defaults stay intact.
    // Table colour is no longer a partner choice (Jakob 2026-10-28) and this lane
    // grants the company nothing else, so the editor shows every layer locked and the
    // room draft is saved with the same command the editor sends; review and
    // publication are then clicked in the editor and its review dialog.
    await useCookie(f.auth.north);
    await page.goto(origin + rooms + roomQuery); await assertRoom();
    assert.equal(await appearance.getByRole('combobox', {name: 'Bordsfärg', exact: true}).count(), 0, 'no table colour control for partners');
    assert.deepEqual(await appearance.getByRole('tab').allTextContents(), ['Materialval', 'Dealer', 'Spelinställningar', 'Tillgänglighet', 'Historik']);
    const locked = await appearance.locator('[data-locked]').evaluateAll(rows => rows.map(row => row.dataset.locked).sort());
    assert.deepEqual(locked, ['background', 'dealer', 'table'], 'background, table graphics and dealer are shown as locked, not hidden');
    assert.match(await appearance.locator('[data-locked="dealer"]').textContent(), /låst av Scoutgaming/);
    const color = '#445566', endpointPath = '/studio/api/partner/branding?operator=' + company.slug, endpoint = origin + endpointPath;
    const expectedBranding = {...branding.branding, roomOverrides: {[receipt.room.id]: {color}}};
    const southBefore = await f.store.getCurrentPackage(otherCompany.id);
    const oldEntry = decodeEntry(await (await f.request(chain.href, {cookie: ''})).text());
    assert.notEqual(oldEntry.branding.color, color);
    assert.equal(branding.draft, null);
    assert.equal(branding.draftRevision, 0);
    assert.ok(branding.presentation.lanes.find(lane => lane.id === compositionId).layers.table.colors.includes(color));
    const reviewButton = appearance.locator('[data-action="review"]');
    const saveButton = appearance.getByRole('button', {name: 'Spara utkast', exact: true});
    assert.equal(await reviewButton.isDisabled(), true, 'no draft, nothing to review or publish');
    assert.equal(await reviewButton.textContent(), 'Inget att publicera');
    assert.equal(await saveButton.isDisabled(), true, 'nothing to change, nothing to save');
    const command = async (button, action) => {
      const pending = page.waitForResponse(response => response.url() === endpoint
        && response.request().method() === 'POST' && response.request().postDataJSON().action === action);
      await button.click();
      const response = await pending; assert.equal(response.status(), 200, await response.text());
      return response.json();
    };
    const saveDraft = await f.request(endpointPath, {cookie: f.auth.north, body: {action: 'save-draft', expectedDraftRevision: 0,
      expectedPackageRevision: receipt.packageRevision, branding: expectedBranding}});
    const saveDraftBody = await saveDraft.text();
    assert.equal(saveDraft.status, 200, saveDraftBody);
    const draft = JSON.parse(saveDraftBody);
    assert.equal(draft.packageRevision, receipt.packageRevision);
    assert.equal(draft.draftRevision, 1);
    assert.equal(draft.draft.basePackageRevision, receipt.packageRevision);
    assert.deepEqual(draft.draft.branding, expectedBranding);
    assert.deepEqual(draft.branding, branding.branding);
    assert.deepEqual(f.operators.tables.operator_packages, beforePartner, 'saving a draft never publishes');
    assert.deepEqual(decodeEntry(await (await f.request(chain.href, {cookie: ''})).text()), oldEntry,
      'the public game entry keeps the published choices while a draft exists');
    const reloaded = page.waitForResponse(response => response.url() === endpoint && response.request().method() === 'GET');
    await page.reload(); await assertRoom();
    assert.deepEqual((await (await reloaded).json()).draft, draft.draft);
    await appearance.getByRole('status').filter({hasText: 'utkast sparat'}).waitFor();
    assert.equal(await saveButton.isDisabled(), true, 'reloaded saved changes are clean');
    assert.equal(await reviewButton.textContent(), 'Publicera · 1 ändring', 'the saved draft differs from live in one choice');
    assert.equal(await workspace.locator('[data-action="publish"]').count(), 0, 'reload cannot manufacture a publication review');
    // The saved draft is marked on the room card; the card opens the same editor again.
    await crumbs().getByRole('link', {name: 'Spelbord', exact: true}).click();
    await page.waitForURL(origin + rooms);
    const draftCard = await roomCard();
    assert.match(await draftCard.textContent(), /utkast/, 'the saved draft is marked on the room cards');
    await draftCard.click(); await page.waitForURL(origin + rooms + roomQuery); await assertRoom();
    const reviewed = await command(reviewButton, 'review');
    const dialog = workspace.getByRole('dialog', {name: 'Granska och publicera', exact: true});
    await dialog.waitFor();
    assert.equal(reviewed.packageRevision, receipt.packageRevision);
    assert.equal(reviewed.draftRevision, draft.draftRevision);
    assert.deepEqual(reviewed.branding, expectedBranding);
    assert.deepEqual(reviewed.affectedRooms, [receipt.room.id]);
    assert.deepEqual(reviewed.changes, [{roomId: receipt.room.id, key: 'color', before: null, after: color}]);
    const reviewPanel = dialog.getByRole('region', {name: 'Granskning före publicering', exact: true});
    assert.match(await reviewPanel.textContent(), new RegExp(receipt.room.name));
    assert.match(await reviewPanel.textContent(), /#445566/);
    assert.match(await reviewPanel.textContent(), /Utkastet är gemensamt för bolagets spelbord/, 'the review says one draft covers every table in the company');
    assert.deepEqual(f.operators.tables.operator_packages, beforePartner, 'review never publishes');
    const saved = await command(dialog.locator('[data-action="publish"]'), 'publish');
    const nextRevision = receipt.packageRevision + 1;
    assert.equal(saved.packageRevision, nextRevision);
    assert.equal(saved.draft, null); assert.equal(saved.draftRevision, draft.draftRevision + 1);
    assert.deepEqual(saved.branding, expectedBranding);
    const receiptDialog = workspace.getByRole('dialog', {name: 'Publicerat · version ' + nextRevision, exact: true});
    await receiptDialog.waitFor();
    await receiptDialog.getByRole('button', {name: 'Klart', exact: true}).click(); await receiptDialog.waitFor({state: 'hidden'});
    await assertRoom(nextRevision);
    await workspace.locator('.side .context b').filter({hasText: 'Version ' + nextRevision}).waitFor();
    assert.equal(await workspace.locator('.side .context b').textContent(), 'Version ' + nextRevision, 'the shell follows the new revision without a reload');
    assert.equal(await reviewButton.isDisabled(), true, 'successful publication cannot be repeated without a new draft');
    const current = await f.store.getCurrentPackage(company.id);
    assert.equal(current.revision, nextRevision);
    assert.deepEqual(current.tables, chain.pack.tables);
    assert.deepEqual(current.games, chain.pack.games);
    assert.deepEqual(current.lanes, chain.pack.lanes);
    assert.deepEqual(readPackagePresentation(current), readPackagePresentation(chain.pack), 'N2 never changes frozen N1 media or geometry');
    assert.deepEqual(current.branding.roomOverrides, expectedBranding.roomOverrides);
    const {roomOverrides, ...unchangedBranding} = current.branding;
    assert.deepEqual(unchangedBranding, chain.pack.branding, 'room override does not change company defaults');
    assert.deepEqual(await f.store.getCurrentPackage(otherCompany.id), southBefore);
    assert.equal(f.operators.tables.operator_packages.length, beforePartner.length + 1, 'exactly one package version was added');
    assert.deepEqual(await f.repository.readDocument('administration'), beforeAdministration, 'N2 never changes room ownership');
    assert.deepEqual(f.brandingCommands.map(row => row.body.action), ['save-draft', 'review', 'publish']);
    for (const row of f.brandingCommands) {
      assert.equal(row.status, 200); assert.equal(row.origin, origin); assert.equal(row.site, 'same-origin');
      assert.equal(row.body.expectedPackageRevision, receipt.packageRevision);
    }
    assert.equal(f.brandingCommands[2].body.reviewToken, reviewed.reviewToken);
    // A valid South room draft sent with North's cookie must fail at the same
    // real partner handler, without creating a draft or republishing South.
    const southDraftBefore = await f.store.getBrandingDraft(otherCompany.id);
    const foreignWrite = await f.request('/studio/api/partner/branding?operator=' + otherCompany.slug, {
      cookie: f.auth.north, body: {action: 'save-draft', expectedPackageRevision: southBefore.revision,
        expectedDraftRevision: southDraftBefore?.revision ?? 0,
        branding: {roomOverrides: {[southBefore.tables[0]]: {color}}}},
    });
    assert.equal(foreignWrite.status, 403, 'North cannot save South room appearance');
    assert.deepEqual(await f.store.getBrandingDraft(otherCompany.id), southDraftBefore);
    assert.deepEqual(await f.store.getCurrentPackage(otherCompany.id), southBefore);

    await page.reload(); await assertRoom(nextRevision);
    await appearance.getByRole('status').filter({hasText: 'inget utkast'}).waitFor();
    assert.equal(await reviewButton.isDisabled(), true);
    assert.equal((await f.publicRooms.read(company.slug)).packageRevision, nextRevision);
    await context.clearCookies();
    await page.goto(origin + '/lobby');
    // Keyboard activation tests the real controls without claiming visual/pointer
    // acceptance for this component fixture, which does not build Tailwind.
    const choose = async button => {
      const element = await button.elementHandle();
      await page.waitForFunction(element => !element.disabled, element);
      await button.press('Enter');
      await page.waitForFunction(element => element.getAttribute('aria-pressed') === 'true', element);
    };
    await choose(page.getByRole('list', {name: 'Spelbolag', exact: true}).getByRole('button', {name: /C6 North/}));
    await choose(page.getByRole('list', {name: 'Spelbord', exact: true}).getByRole('button', {name: /C6 publicerat rum/}));
    await choose(page.getByRole('button', {name: 'Välj Astrid', exact: true}));
    // The new table has no published game settings: the lobby shows it as being prepared and offers no
    // game start (the shared table would refuse every seat with room_config_missing).
    const chosen = page.getByRole('dialog', {name: 'Astrid', exact: true});
    await chosen.getByText('C6 publicerat rum hos C6 North').waitFor();
    assert.equal(await chosen.getByRole('link', {name: 'Spela med Astrid', exact: true}).count(), 0, 'no game start while the table is being prepared');
    await page.keyboard.press('Escape'); await chosen.waitFor({state: 'hidden'});
    await page.getByRole('complementary', {name: 'Ditt val', exact: true}).getByRole('status').filter({hasText: 'Förbereds'}).waitFor();
    // The entry route itself still resolves the table, which is what the rest of this chain follows.
    await page.goto(origin + chain.href);
    const dataset = await page.locator('html').evaluate(element => ({...element.dataset}));
    const entry = gameLaneFromDocument(dataset);
    assert.equal(entry.roomId, receipt.room.id); assert.equal(entry.packageRevision, nextRevision);
    assert.equal(entry.operator, company.slug); assert.equal(entry.dealer, 'astrid');
    assert.equal(entry.branding.color, color, 'validated game entry resolves the published room override');
    const playerChoice = resolvePlayerSelection({choices: entry.choices, branding: entry.branding,
      currentDealer: entry.dealer, composition: entry.composition});
    assert.equal(playerChoice.tableColor, color, 'the actual player choice resolver consumes the published selection');
    const write = f.publications.find(row => row.status === 200);
    assert.equal(write.origin, origin); assert.equal(write.site, 'same-origin', 'real HTTP preserves Fetch Metadata/CSRF protection');
    assert.deepEqual(errors, []); assert.deepEqual(escaped, []);
  });

// N1 writes behind the real validator in one fixture: document CAS, package CAS and partner
// sessions. Moved from the retired publication page's browser fixture; no component bundle is needed.
test('N1 project and package writes use their revisions as CAS, reject partner sessions and leave the other company untouched', async () => {
  const f = await createPublicationChain();
  const authorize = createStudioNativeAuth(f.config);
  const videoRegistry = {async loadCaptured(snapshot) {return {videos: snapshot.mediaRows.map(row => ({id: row.id,
    dealer: row.classification.dealerId, sha256: row.sha256, bytes: row.size, classification: row.classification,
    available: true, integrity: 'verified'}))};}, async verifyCapturedMedia() {}};
  const packages = createOperatorPackageApi({pool: f.operators, scope: f.config.scope, repository: f.repository, videoRegistry,
    storeFactory: async () => f.store, now: f.config.now});
  const admin = createStudioAdminApi({authorize, allowedOrigins: f.config.allowedOrigins, publicHosts: f.config.publicHosts,
    handlers: new Map([...packages.handlers]), preparations: packages.preparations, mutationTransaction: work => f.repository.transaction(work)});
  const documents = createStudioDocumentApi({repository: f.repository, authorize, config: f.config,
    validateProjectBindings: async project => validateProject(project), mutationTransaction: work => f.repository.transaction(work)});
  const packageEndpoint = '/studio/api/admin/operator-package', projectEndpoint = '/studio/api/project';
  const call = (path, {method = 'GET', body, cookie = f.auth.admin} = {}) => (path === projectEndpoint ? documents : admin).handle(new Request(f.origin + path,
    {method, headers: {cookie, ...(method !== 'GET' ? {origin: f.origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json'} : {})},
      ...(body ? {body: JSON.stringify(body)} : {})}));
  const publish = (expectedPackageRevision, cookie) => call(packageEndpoint, {method: 'POST', cookie,
    body: {operatorId: company.id, lanes: [compositionId], expectedPackageRevision}});
  const project = async () => (await (await call(projectEndpoint)).json()).project;

  // The existing room publication freezes North's first package revision.
  const receipt = await publishWithExistingController(f);
  assert.equal(receipt.packageRevision, 1);
  const frozen = await f.store.getCurrentPackage(company.id);
  const before = await project();
  // Saving the project is document CAS and never publishes.
  const changed = structuredClone(before); changed.lanes[0].label = 'C6 sparat bord';
  const saved = await call(projectEndpoint, {method: 'PUT', body: {project: changed, expectedRevision: before.revision}});
  assert.equal(saved.status, 200, await saved.clone().text());
  const savedRevision = (await saved.json()).project.revision;
  assert.notEqual(savedRevision, before.revision);
  assert.equal((await project()).lanes[0].label, 'C6 sparat bord');
  assert.deepEqual(await f.store.getCurrentPackage(company.id), frozen, 'saving cannot publish');
  const staleSave = await call(projectEndpoint, {method: 'PUT', body: {project: before, expectedRevision: before.revision}});
  assert.equal(staleSave.status, 409);
  assert.equal((await project()).revision, savedRevision, 'a stale save writes nothing');
  // Publishing freezes the saved composition; only the acknowledged revision is a valid CAS afterwards.
  const published = await publish(1);
  assert.equal(published.status, 200, await published.clone().text());
  assert.equal((await published.json()).packageRevision, 2);
  const acknowledged = await f.store.getCurrentPackage(company.id);
  assert.equal(acknowledged.revision, 2);
  assert.equal(readPackagePresentation(acknowledged).lanes[0].label, 'C6 sparat bord');
  assert.equal((await publish(1)).status, 409, 'a stale package revision is refused');
  assert.deepEqual(await f.store.getCurrentPackage(company.id), acknowledged, 'the refused write changed nothing');
  // Partner sessions, including the company's own N2 administrator, and a missing session cannot use the N1 endpoints.
  for (const cookie of [f.auth.north, f.auth.south, '']) {
    assert.equal((await publish(2, cookie)).status, 401, 'the N1 package endpoint does not accept a partner or missing session');
    const write = await call(projectEndpoint, {method: 'PUT', cookie, body: {project: changed, expectedRevision: savedRevision}});
    assert.ok([401, 403].includes(write.status), 'the N1 document endpoint does not accept a partner or missing session');
  }
  assert.deepEqual(await f.store.getCurrentPackage(company.id), acknowledged, 'rejected access never writes the package');
  assert.equal((await project()).revision, savedRevision, 'rejected access never writes the project');
  assert.equal(await f.store.getCurrentPackage(otherCompany.id), null, 'the other company is unaffected throughout');
  assert.equal(f.operators.tables.operator_packages.length, 2, 'exactly the two acknowledged publications exist');
});
