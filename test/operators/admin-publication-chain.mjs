import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createPublicationChain, company, otherCompany, compositionId, chainBackgrounds} from '../fixtures/admin-publication-chain.mjs';
import {createPresentationRoomClient, createPresentationRoomController} from '../../apps/admin/lib/rooms/presentation-room-client.mjs';
import {readPackagePresentation} from '../../packages/presentation/server/presentation-package.mjs';
import {loadLobbyCatalog, lobbySelection, playUrlFor} from '../../apps/admin/client/runtime/public-lobby-catalog.mjs';
import {gameLaneFromDocument} from '../../packages/presentation/contracts/game-selection.mjs';
import {resolvePlayerSelection} from '../../packages/presentation/runtime/player-choices.mjs';
import {createStudioNativeAuth} from '../../packages/studio-access/studio-native-auth.mjs';
import {createStudioDocumentApi} from '../../apps/admin/lib/studio-document-api.mjs';
import {createStudioAdminApi} from '../../apps/admin/lib/studio-admin-api.mjs';
import {COMPANY_ASSIGNMENT_ACTION, createOperatorPackageApi} from '../../apps/admin/lib/operator-package-api.mjs';
import {adminAssignmentView} from '../../apps/admin/lib/partner-assignment.mjs';
import {validateProject} from '../../packages/presentation/contracts/studio-model.mjs';

// One package crosses actual N1/N2/public/game selectors. Only storage, account
// rows, provider metadata and runtime capabilities are synthetic. This does not
// start a game engine, prove player login, play media or certify production SQL.
const root = fileURLToPath(new URL('../..', import.meta.url));
const require = createRequire(new URL('../../apps/admin/package.json', import.meta.url));
const {build} = require('esbuild');
const browserModule = process.env.CROUPIER_BROWSER_FIXTURE_MODULE;
const roomEndpoint = '/admin-app/api/admin/presentation-room';
const partnerPath = slug => '/admin-app/api/partner/snapshot?operator=' + slug;
let bundlePromise;

function browserBundle() {
  return bundlePromise ??= build({stdin: {contents: `
    import React from 'react';
    import {createRoot} from 'react-dom/client';
    import {PartnerOperatorWorkspace} from './apps/admin/components/partner/partner-operator-workspace.jsx';
    import {LobbyProvider} from './apps/admin/client/lobby/components/lobby-provider.tsx';
    import {OperatorsSection} from './apps/admin/client/lobby/components/sections/operators-section.tsx';
    import {RoomsSection} from './apps/admin/client/lobby/components/sections/rooms-section.tsx';
    import {DealersSection} from './apps/admin/client/lobby/components/sections/dealers-section.tsx';
    import {SelectionTicket} from './apps/admin/client/lobby/components/selection-ticket.tsx';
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
  nodePaths: [resolve(root, 'apps/admin/node_modules')],
  alias: {'@/lib/catalog.mjs': resolve(root, 'apps/admin/client/runtime/public-lobby-catalog.mjs'),
    '@': resolve(root, 'apps/admin/client/lobby'),
    'react': resolve(root, 'apps/admin/node_modules/react'), 'react-dom': resolve(root, 'apps/admin/node_modules/react-dom'),
    'next/link': resolve(root, 'apps/admin/client/runtime/navigation.tsx'),
    'next/navigation': resolve(root, 'apps/admin/client/runtime/navigation.tsx'),
    'next/image': resolve(root, 'apps/admin/client/runtime/image.ts')},
  define: {'process.env.NODE_ENV': '"production"', 'process.env.NEXT_PUBLIC_LAB_BASE_PATH': '"/admin-app"',
    'process.env.NEXT_PUBLIC_ADMIN_WORKSPACE': '"1"'}, logLevel: 'silent'});
}

async function publishWithExistingController(f, {operator = company, name = 'C6 publicerat rum'} = {}) {
  const previousBase = process.env.NEXT_PUBLIC_LAB_BASE_PATH;
  process.env.NEXT_PUBLIC_LAB_BASE_PATH = '/admin-app';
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

// N1 Bolag › Får använda through the real Admin package API: the company may choose the listed backgrounds at its
// tables, and the publication lays them on the company's frozen scene. Only provider metadata is synthetic.
async function allowCompanyBackgrounds(f, backgrounds) {
  const videoRegistry = {async loadCaptured(snapshot) {return {videos: snapshot.mediaRows.map(row => ({id: row.id,
    dealer: row.classification.dealerId, sha256: row.sha256, bytes: row.size, classification: row.classification,
    available: true, integrity: 'verified'})), families: [], summary: {readable: true, snapshotReadable: true}};}, async verifyCapturedMedia() {}};
  const packages = createOperatorPackageApi({pool: f.operators, scope: f.config.scope, repository: f.repository, videoRegistry,
    storeFactory: async () => f.store, now: f.config.now});
  const admin = createStudioAdminApi({authorize: createStudioNativeAuth(f.config), allowedOrigins: f.config.allowedOrigins, publicHosts: f.config.publicHosts,
    handlers: new Map([...packages.handlers]), preparations: packages.preparations, mutationTransaction: work => f.repository.transaction(work)});
  const before = await f.store.getCurrentPackage(company.id), south = await f.store.getCurrentPackage(otherCompany.id);
  const view = adminAssignmentView(before, readPackagePresentation(before));
  assert.equal(view.allow.background, false, 'the company chooses no background before Får använda');
  const response = await admin.handle(new Request(f.origin + '/admin-app/api/admin/operator-package', {method: 'POST',
    headers: {cookie: f.auth.admin, origin: f.origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json'},
    body: JSON.stringify({action: COMPANY_ASSIGNMENT_ACTION, operatorId: company.id, expectedPackageRevision: before.revision, lanes: before.lanes,
      assignment: {allow: {...view.allow, background: true}, limitPresets: view.limitPresets, languages: view.languages, ...view.current, backgrounds}})}));
  assert.equal(response.status, 200, await response.clone().text());
  const granted = await f.store.getCurrentPackage(company.id);
  assert.equal(granted.revision, before.revision + 1);
  assert.deepEqual(readPackagePresentation(granted).lanes.find(lane => lane.id === compositionId).layers.background.allowed, backgrounds);
  assert.deepEqual(await f.store.getCurrentPackage(otherCompany.id), south, 'Får använda for North leaves South alone');
  return granted;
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
  const endpoint = '/admin-app/api/partner/branding?operator=' + company.slug;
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

// Admin skapar spelbordet med Nytt spelbord (room-quick-create.mjs); här samma POST genom den befintliga kontrollern,
// utan spelinställningar, och Får använda ger bolaget en andra bakgrund. Därefter N2 i webbläsaren: spelbordets kort
// (components/table-card.tsx) sparar utkastet, granskar och publicerar med en knapp.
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
        if (path === '/lobby' || /^\/(?:admin-app\/)?partner\//.test(path)) {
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
    origin = 'http://127.0.0.1:' + server.address().port; f = await createPublicationChain(origin, {roomBackgrounds: true});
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
      if (path.startsWith('/admin-app/api/') && response.status() >= 400) errors.push('Unexpected API response ' + response.status() + ' ' + path);
    });
    const receipt = await publishWithExistingController(f), chain = await assertPublishedChain(f, receipt);
    // N1 gives the company a second background under Får använda; the room keeps the scene's own as published.
    const [salong, terrass] = chainBackgrounds;
    const granted = await allowCompanyBackgrounds(f, [salong.id, terrass.id]), grantedPresentation = readPackagePresentation(granted);
    assert.deepEqual(granted.tables, chain.pack.tables, 'Får använda keeps the room');
    await useCookie(f.auth.north);
    // The page has not opened anything yet; read the partner snapshot through the same handler the server forwards to.
    const partnerResponse = await f.handle(new Request(origin + partnerPath(company.slug), {headers: {cookie: f.auth.north}}));
    const partner = {status: partnerResponse.status, body: await partnerResponse.json()};
    assert.equal(partner.status, 200); assert.deepEqual(partner.body.presentation, grantedPresentation);
    assert.equal(partner.body.packageRevision, String(granted.revision));
    // Unlike an API-only receipt, this mounts the complete N2 workspace from
    // authenticated production page data and follows its actual navigation.
    const overview = '/partner/' + company.slug, rooms = overview + '/rooms';
    const roomQuery = '?room=' + receipt.room.id;
    const beforePartner = structuredClone(f.operators.tables.operator_packages);
    const beforeAdministration = await f.repository.readDocument('administration');
    assert.equal((await page.goto(origin + overview + roomQuery)).status(), 200);
    // The shell's root; the table card inside it carries the same data-surface for its own styles.
    const workspace = page.locator('.partner-portal[data-surface="partner"]');
    await workspace.getByRole('heading', {name: 'Översikt', exact: true}).waitFor();
    // The shell: company, "Dealers och scener · Publicerat <datum>" and the role word (TERMINOLOGI). The company
    // sees when it was last published, never the package's running number.
    const publishedBefore = await workspace.locator('.side .context b').textContent();
    assert.match(publishedBefore, /^Publicerat\s\d{1,2}\s\S+\s\d{4}$/);
    assert.equal(publishedBefore.includes('Publicering'), false);
    assert.equal(await workspace.locator('.side .foot .who .small').textContent(), 'administratör');
    const staffLinks = () => workspace.locator('a[href="/admin"], a[href^="/lobby"]');
    assert.equal(await staffLinks().count(), 0, 'ordinary N2 never receives staff portal links');
    // A menu entry may carry a count after its label (tables, pending items).
    const nav = workspace.getByRole('navigation', {name: 'Meny', exact: true});
    const menu = label => nav.getByRole('link', {name: new RegExp('^' + label + '\\s*\\d*$')});
    // The table card reads the company's appearance and its assignment (Får använda) through the partner API.
    const read = path => page.waitForResponse(response => new URL(response.url()).pathname === '/admin-app/api/partner/' + path
      && response.request().method() === 'GET');
    const brandingRead = read('branding'), assignmentRead = read('assignment');
    await menu('Spelbord').click();
    const brandingResponse = await brandingRead;
    assert.equal(brandingResponse.status(), 200);
    const branding = await brandingResponse.json();
    assert.equal(branding.operatorId, company.id); assert.equal(branding.packageRevision, granted.revision);
    assert.equal(branding.canConfigure, true); assert.deepEqual(branding.presentation, grantedPresentation);
    assert.equal(branding.rooms.find(room => room.id === receipt.room.id)?.presentationLaneId, compositionId, 'the room shows the published scene template');
    const assignmentResponse = await assignmentRead;
    assert.equal(assignmentResponse.status(), 200);
    const assignment = await assignmentResponse.json();
    assert.equal(assignment.operator.id, company.id); assert.equal(assignment.revisions.package, granted.revision);
    assert.equal(assignment.assignment.allow.background, true);
    assert.deepEqual(assignment.assignment.backgrounds.map(row => row.id), [salong.id, terrass.id], 'the company has the backgrounds Får använda gave');
    assert.deepEqual(assignment.rooms.map(room => [room.id, room.state, room.settings.published]), [[receipt.room.id, 'live', null]],
      'the new room is the company\'s only table and has no published game settings yet');
    await page.waitForURL(origin + rooms + roomQuery);
    // Spelbord: a selected room opens its card, a region named after the room with its name and state as the heading,
    // marked in the list of rooms; the shell shows the published version and the card that nothing waits. On a
    // computer the list stands beside the card; on a phone they alternate and the breadcrumb "Spelbord" leads back
    // to the list. The company default is its own scope.
    const card = workspace.getByRole('region', {name: receipt.room.name, exact: true});
    const roomName = new RegExp('^' + receipt.room.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    // includeHidden: on a phone the list is hidden while the card is shown.
    const roomButton = () => workspace.getByRole('list', {name: 'Spelbord', exact: true, includeHidden: true})
      .getByRole('button', {name: 'Öppna ' + receipt.room.name, exact: true, includeHidden: true});
    const backgrounds = card.getByRole('group', {name: 'Bakgrund från början', exact: true});
    const background = asset => backgrounds.getByRole('radio', {name: asset.label, exact: true});
    const assertRoom = async ({published = salong} = {}) => {
      await card.getByRole('heading', {level: 2, name: roomName}).waitFor();
      assert.match(await card.getByRole('heading', {level: 2}).textContent(), /Öppet$/, 'the live room is marked open');
      assert.equal(await roomButton().getAttribute('aria-current'), 'true', 'the list marks the room the card shows');
      // The company's shell shows the date of the publication, not its number; the number is asserted on the saved answers.
      await workspace.locator('.side .context b').filter({hasText: /^Publicerat\s/}).waitFor({state: 'attached'});
      await card.getByRole('status').filter({hasText: /^Allt är publicerat\.$/}).waitFor();
      assert.equal(await background(published).isChecked(), true, 'the published background is the chosen one');
      assert.equal(await staffLinks().count(), 0);
    };
    const crumbs = () => card.getByRole('navigation', {name: 'Brödsmulor', exact: true});
    const listedRoom = async () => {
      await workspace.getByRole('heading', {level: 1, name: 'Spelbord', exact: true}).waitFor();
      await roomButton().waitFor(); return roomButton();
    };
    const companyHeading = () => workspace.getByRole('heading', {level: 1, name: 'Bolagets standard', exact: true});
    await assertRoom();
    await page.reload(); await assertRoom();
    await menu('Översikt').click();
    await page.waitForURL(origin + overview + roomQuery);
    await workspace.getByRole('heading', {name: 'Översikt', exact: true}).waitFor();
    await page.goBack(); await page.waitForURL(origin + rooms + roomQuery); await assertRoom();
    await page.goForward(); await page.waitForURL(origin + overview + roomQuery);
    await workspace.getByRole('heading', {name: 'Översikt', exact: true}).waitFor();
    await menu('Spelbord').click(); await page.waitForURL(origin + rooms + roomQuery); await assertRoom();
    assert.equal(await crumbs().count(), 0, 'on a computer the list stands beside the card, without a way back');
    await page.setViewportSize({width: 390, height: 844}); await assertRoom();
    await crumbs().getByRole('link', {name: 'Spelbord', exact: true}).click();
    await page.waitForURL(origin + rooms);
    assert.match(await (await listedRoom()).textContent(), /Öppet/);
    await workspace.getByRole('button', {name: 'Bolagets standard', exact: true}).click();
    await page.waitForURL(origin + rooms + '?scope=company'); await companyHeading().waitFor();
    await page.reload(); await companyHeading().waitFor();
    await page.goBack(); await page.waitForURL(origin + rooms); await listedRoom();
    await page.goBack(); await page.waitForURL(origin + rooms + roomQuery); await assertRoom();
    await page.goForward(); await page.waitForURL(origin + rooms); await listedRoom();
    await page.goForward(); await page.waitForURL(origin + rooms + '?scope=company'); await companyHeading().waitFor();
    await page.setViewportSize({width: 1280, height: 900});
    assert.equal((await page.goto(origin + '/partner/' + otherCompany.slug + '/rooms' + roomQuery)).status(), 403);
    assert.equal(await page.locator('[data-surface="partner"]').count(), 0, 'foreign page never renders a workspace');
    // The same real loader distinguishes N1 from membership-bound N2; the
    // positive control ensures absence above is not just a missing header.
    await useCookie(f.auth.admin);
    assert.equal((await page.goto(origin + '/admin-app' + rooms + roomQuery)).status(), 200);
    await workspace.getByRole('link', {name: 'Admin ↗', exact: true}).waitFor();
    assert.equal(await workspace.getByRole('link', {name: 'Spelarlobby ↗', exact: true}).getAttribute('href'), '/lobby?operator=' + company.slug + '&room=' + receipt.room.id);
    assert.deepEqual(f.operators.tables.operator_packages, beforePartner, 'workspace visits never republish');
    assert.deepEqual(await f.repository.readDocument('administration'), beforeAdministration, 'workspace visits never change room ownership');
    // Write through the real N2 workspace and HTTP handler. The selected room owns the override; the frozen
    // composition and company defaults stay intact. Table colour is no longer a partner choice (Jakob 2026-10-28):
    // the card offers the backgrounds Får använda gave and shows the table, level, language and dealer as
    // Scoutgaming's, with the reason. Publicera saves the room's draft, reviews it and publishes it, with the same
    // three commands the editor sent; each is held at the handler until the step before it has been checked.
    await useCookie(f.auth.north);
    await page.goto(origin + rooms + roomQuery); await assertRoom();
    assert.equal(await card.getByRole('combobox', {name: 'Bordsfärg', exact: true}).count(), 0, 'no table colour control for partners');
    assert.deepEqual(await backgrounds.getByRole('radio').evaluateAll(inputs => inputs.map(input => [input.value, input.checked, input.disabled])),
      [[salong.id, true, false], [terrass.id, false, false]], 'the scene background is chosen and Får använda adds the other');
    assert.equal(await card.getByRole('radio').count(), 2, 'only the background can be chosen');
    for (const [key, reason] of [['table', 'Scoutgaming väljer bordet.'], ['limitPreset', 'Scoutgaming väljer nivån.'], ['language', 'Scoutgaming väljer språket.']])
      assert.ok((await card.locator(`[data-field="${key}"]`).textContent()).includes(reason), `${key} is shown as Scoutgaming's choice, not hidden`);
    await card.getByText('Dealer: Astrid', {exact: true}).waitFor();
    await card.getByText('Scoutgaming bestämmer vilka dealers ni har.', {exact: true}).waitFor();
    assert.equal(await card.getByRole('link', {name: 'Be om en dealer', exact: true}).getAttribute('href'), '/partner/' + company.slug + '/help?begar=dealer');
    const endpoint = origin + '/admin-app/api/partner/branding?operator=' + company.slug;
    const expectedBranding = {...branding.branding, roomOverrides: {[receipt.room.id]: {background: terrass.id}}};
    const southBefore = await f.store.getCurrentPackage(otherCompany.id);
    const entryOf = async () => decodeEntry(await (await f.request(chain.href, {cookie: ''})).text());
    const choiceOf = entry => resolvePlayerSelection({choices: entry.choices, branding: entry.branding, currentDealer: entry.dealer, composition: entry.composition});
    const oldEntry = await entryOf();
    assert.equal(oldEntry.packageRevision, granted.revision);
    assert.notEqual(oldEntry.branding.background, terrass.id);
    assert.equal(choiceOf(oldEntry).backgroundValue, salong.id, 'players see the scene background before the publication');
    assert.equal(branding.draft, null);
    assert.equal(branding.draftRevision, 0);
    const publish = card.locator('[data-action="table-card-save"]');
    assert.equal((await publish.textContent()).trim(), 'Publicera');
    assert.equal(await publish.isDisabled(), true, 'nothing chosen, nothing to publish');
    const step = () => {let resolve; const promise = new Promise(done => {resolve = done;}); return {promise, resolve};};
    const held = {review: step(), publish: step()}, arrived = {review: step(), publish: step()};
    await page.route(endpoint, async route => {
      const request = route.request(), action = request.method() === 'POST' ? request.postDataJSON()?.action : null;
      if (Object.hasOwn(held, action ?? '')) {arrived[action].resolve(); await held[action].promise;}
      await route.fallback();
    });
    const answer = action => page.waitForResponse(response => response.url() === endpoint
      && response.request().method() === 'POST' && response.request().postDataJSON().action === action);
    // The keyboard chooses, as in the lobby below: the radios move with the arrows and the changed line follows.
    await background(salong).focus(); await page.keyboard.press('ArrowRight');
    await card.getByRole('status').filter({hasText: `Ändrat: bakgrunden från början (${salong.label} → ${terrass.label}).`}).waitFor();
    assert.equal(await background(terrass).isChecked(), true);
    assert.equal(await publish.isDisabled(), false, 'one changed choice can be published');
    const saveAnswer = answer('save-draft'), reviewAnswer = answer('review'), publishAnswer = answer('publish');
    await publish.click();
    const saveResponse = await saveAnswer;
    assert.equal(saveResponse.status(), 200, await saveResponse.text());
    const draft = await saveResponse.json();
    await arrived.review.promise;
    assert.equal(draft.packageRevision, granted.revision);
    assert.equal(draft.draftRevision, 1);
    assert.equal(draft.draft.basePackageRevision, granted.revision);
    assert.deepEqual(draft.draft.branding, expectedBranding);
    assert.deepEqual(draft.branding, branding.branding);
    assert.deepEqual((await f.store.getBrandingDraft(company.id)).branding, expectedBranding, 'the room draft is saved for the company');
    assert.deepEqual(f.operators.tables.operator_packages, beforePartner, 'saving a draft never publishes');
    assert.deepEqual(await entryOf(), oldEntry, 'the public game entry keeps the published choices while a draft exists');
    await card.getByRole('status').filter({hasText: 'Publicerar bakgrunden…'}).waitFor();
    assert.equal(await publish.isDisabled(), true, 'one publication at a time');
    held.review.resolve();
    const reviewResponse = await reviewAnswer;
    assert.equal(reviewResponse.status(), 200, await reviewResponse.text());
    const reviewed = await reviewResponse.json();
    await arrived.publish.promise;
    assert.equal(reviewed.packageRevision, granted.revision);
    assert.equal(reviewed.draftRevision, draft.draftRevision);
    assert.deepEqual(reviewed.branding, expectedBranding);
    assert.deepEqual(reviewed.affectedRooms, [receipt.room.id], 'the review concerns only the selected room');
    assert.deepEqual(reviewed.changes, [{roomId: receipt.room.id, key: 'background', before: null, after: terrass.id}]);
    assert.deepEqual(f.operators.tables.operator_packages, beforePartner, 'review never publishes');
    held.publish.resolve();
    const publishResponse = await publishAnswer;
    assert.equal(publishResponse.status(), 200, await publishResponse.text());
    const saved = await publishResponse.json();
    const nextRevision = granted.revision + 1;
    assert.equal(saved.packageRevision, nextRevision);
    assert.equal(saved.draft, null); assert.equal(saved.draftRevision, draft.draftRevision + 1);
    assert.deepEqual(saved.branding, expectedBranding);
    await card.getByRole('status').filter({hasText: 'Publicerat. Syns för spelarna efter pågående runda.'}).waitFor();
    await workspace.locator('.side .context b').filter({hasNotText: publishedBefore}).waitFor();
    assert.match(await workspace.locator('.side .context b').textContent(), /^Publicerat\s\d{1,2}\s\S+\s\d{4}$/, 'the shell follows the new publication without a reload');
    assert.equal(await publish.isDisabled(), true, 'successful publication cannot be repeated without a new choice');
    assert.equal(await background(terrass).isChecked(), true, 'the card shows the published background');
    await page.unroute(endpoint);
    const current = await f.store.getCurrentPackage(company.id);
    assert.equal(current.revision, nextRevision);
    assert.deepEqual(current.tables, granted.tables);
    assert.deepEqual(current.games, granted.games);
    assert.deepEqual(current.lanes, granted.lanes);
    assert.deepEqual(readPackagePresentation(current), grantedPresentation, 'N2 never changes frozen N1 media or geometry');
    assert.deepEqual(current.branding.roomOverrides, expectedBranding.roomOverrides);
    const {roomOverrides, ...unchangedBranding} = current.branding;
    assert.deepEqual(unchangedBranding, granted.branding, 'room override does not change company defaults');
    assert.deepEqual(await f.store.getCurrentPackage(otherCompany.id), southBefore);
    assert.equal(f.operators.tables.operator_packages.length, beforePartner.length + 1, 'exactly one package version was added');
    assert.deepEqual(await f.repository.readDocument('administration'), beforeAdministration, 'N2 never changes room ownership');
    // The only partner writes were the room draft's three commands; no level, language or open/paused write.
    assert.deepEqual(f.partnerCommands.map(row => [row.path, row.body.action]), ['save-draft', 'review', 'publish']
      .map(action => ['/admin-app/api/partner/branding', action]));
    assert.deepEqual(f.partnerCommands.map(row => row.body.expectedDraftRevision), [0, 1, 1]);
    for (const row of f.partnerCommands) {
      assert.equal(row.status, 200); assert.equal(row.origin, origin); assert.equal(row.site, 'same-origin');
      assert.equal(row.body.expectedPackageRevision, granted.revision);
    }
    assert.deepEqual(f.partnerCommands[0].body.branding, expectedBranding, 'the card sends only this room\'s choice');
    assert.equal(f.partnerCommands[2].body.reviewToken, reviewed.reviewToken);
    // A valid South room draft sent with North's cookie must fail at the same
    // real partner handler, without creating a draft or republishing South.
    const southDraftBefore = await f.store.getBrandingDraft(otherCompany.id);
    const foreignWrite = await f.request('/admin-app/api/partner/branding?operator=' + otherCompany.slug, {
      cookie: f.auth.north, body: {action: 'save-draft', expectedPackageRevision: southBefore.revision,
        expectedDraftRevision: southDraftBefore?.revision ?? 0,
        branding: {roomOverrides: {[southBefore.tables[0]]: {background: terrass.id}}}},
    });
    assert.equal(foreignWrite.status, 403, 'North cannot save South room appearance');
    assert.deepEqual(await f.store.getBrandingDraft(otherCompany.id), southDraftBefore);
    assert.deepEqual(await f.store.getCurrentPackage(otherCompany.id), southBefore);

    await page.reload(); await assertRoom({published: terrass});
    assert.equal(await publish.isDisabled(), true);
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
    assert.equal(entry.branding.background, terrass.id, 'validated game entry resolves the published room override');
    assert.equal(choiceOf(entry).backgroundValue, terrass.id, 'the actual player choice resolver consumes the published selection');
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
  const packageEndpoint = '/admin-app/api/admin/operator-package', projectEndpoint = '/admin-app/api/project';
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
