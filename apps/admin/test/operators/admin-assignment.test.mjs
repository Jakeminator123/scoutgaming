// Bolag › Tilldelat (ADMIN-FORENKLING 4.4 och 5.3) mot riktig PostgreSQL-SQL
// (PGlite): Admins skrivning av `assignment` i paketets branding genom
// operator-package (action publish-assignment). Behörighet (bara en
// N1-administratör med konto, aldrig partnern), validering (allow kan inte
// vidga miljön), CAS, journalpost och att Partnerportalen läser resultatet.
import test from 'node:test';
import assert from 'node:assert/strict';
import { partnerPostgresFixture, PARTNER_ORIGIN } from '../fixtures/partner-postgres.mjs';
import { createOperatorPackageApi } from '../../lib/operator-package-api.mjs';
import { createStudioAdminApi } from '../../lib/studio-admin-api.mjs';
import { PARTNER_ASSIGNMENT_KEY } from '../../lib/partner-assignment.mjs';
import { readPackagePresentation, publicPackageBranding } from '../../../../packages/presentation/server/presentation-package.mjs';
import { layerAssetPath } from '../../../../packages/presentation/contracts/presentation-layers.mjs';
import { STANDARD_J3_MANIFEST, tableAssetFor } from '../fixtures/table-standard-manifests.mjs';
import { layerMeasurementAuthority } from '../../../../packages/studio-registry/server/layer-measurement-authority.mjs';
import { addDealer } from '../../../../packages/presentation/contracts/studio-model.mjs';

const origin = 'https://studio.fixture.invalid';
const admin = { user: 'assignment-admin', role: 'admin', accountId: '7' };

test('Admin publishes the company assignment on PostgreSQL', async t => {
  const f = await partnerPostgresFixture(t);
  const api = createOperatorPackageApi({ pool: f.pool, scope: f.scope, repository: f.repository, videoRegistry: {} });
  let actor = admin;
  const http = createStudioAdminApi({ authorize: async () => ({ ...actor, scope: f.scope }), allowedOrigins: [origin], publicHosts: ['studio.fixture.invalid'],
    handlers: api.handlers, preparations: api.preparations, mutationTransaction: f.config.presentationTransaction });
  const post = async (body, as = admin, headers = {}) => {
    actor = as;
    const response = await http.handle(new Request(`${origin}/admin-app/api/admin/operator-package`, { method: 'POST',
      headers: { origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) }));
    return { status: response.status, body: await response.json() };
  };
  const pack = () => f.direct.getCurrentPackage('north');
  const audit = () => f.rows(`SELECT action, access_class, actor_id, changes FROM croupier_studio.operator_audit_events
    WHERE environment_id=$1 AND workspace_id=$2 AND operator_id='north' AND action='package.publish' ORDER BY after_revision`, [f.scope.environment, f.scope.workspaceId]);
  const allow = (extra = {}) => ({ dealer: true, tableAsset: false, background: false, language: true, limit: true, pause: true, ...extra });
  const body = async (assignment, extra = {}) => ({ action: 'publish-assignment', operatorId: 'north', expectedPackageRevision: (await pack()).revision, assignment, ...extra });
  const unchanged = async (call, status, message) => {
    const before = { north: await pack(), south: await f.direct.getCurrentPackage('south'), audit: (await audit()).length };
    const result = await call();
    assert.equal(result.status, status, `${message}: ${JSON.stringify(result.body)}`);
    assert.deepEqual({ north: await pack(), south: await f.direct.getCurrentPackage('south'), audit: (await audit()).length }, before, `${message}: inget ändrat`);
    return result;
  };
  const wanted = { allow: allow(), limitPresets: ['casual', 'prive'], languages: ['sv', 'en'] };

  await t.test('only an N1 administrator with an account writes the assignment', async () => {
    await unchanged(async () => post(await body(wanted), { user: 'no-account', role: 'admin' }), 403, 'an administrator without an account');
    await unchanged(async () => post(await body(wanted), { user: 'viewer', role: 'viewer', accountId: '8' }), 403, 'a non-admin role');
    await unchanged(async () => post(await body(wanted), admin, { origin: PARTNER_ORIGIN }), 403, 'another origin');
    // Partnern kan inte skriva `assignment`, inte ens genom sitt eget utseendeutkast.
    const view = await (await f.call('branding')).json();
    const partner = await f.call('branding', { body: { action: 'save-draft', expectedDraftRevision: view.draftRevision, expectedPackageRevision: view.packageRevision,
      branding: { ...view.branding, [PARTNER_ASSIGNMENT_KEY]: { allow: { pause: true } } } } });
    assert.equal(partner.status, 422, 'a partner draft carrying assignment');
    assert.equal((await pack()).branding[PARTNER_ASSIGNMENT_KEY], undefined, 'nothing assigned yet');
  });

  await t.test('allow only narrows the scene template; lists are known values', async () => {
    await unchanged(async () => post(await body({ ...wanted, allow: allow({ tableAsset: true }) })), 422, 'table graphic the scene template does not open');
    await unchanged(async () => post(await body({ ...wanted, allow: allow({ background: true }) })), 422, 'background the scene template does not open');
    await unchanged(async () => post(await body({ ...wanted, allow: { dealer: true } })), 422, 'allow without every key');
    await unchanged(async () => post(await body({ ...wanted, allow: allow({ pause: 'yes' }) })), 422, 'allow that is not yes/no');
    await unchanged(async () => post(await body({ ...wanted, limitPresets: ['vip'] })), 422, 'an unknown bet profile');
    await unchanged(async () => post(await body({ ...wanted, languages: ['sv', 'sv'] })), 422, 'a repeated language');
    await unchanged(async () => post(await body({ ...wanted, limitPresets: [] })), 422, 'limit open without a profile');
    await unchanged(async () => post(await body({ ...wanted, extra: true })), 422, 'an unknown assignment field');
    await unchanged(async () => post(await body(wanted, { extra: true })), 400, 'an unknown request field');
    await unchanged(async () => post(await body(wanted, { expectedPackageRevision: (await pack()).revision - 1 })), 409, 'a stale package revision (CAS)');
    await unchanged(async () => post(await body(wanted, { operatorId: 'ghost' })), 404, 'an unknown company');
  });

  await t.test('a valid assignment is a new package revision with a journal entry; nothing else changes', async () => {
    const before = await pack(), south = await f.direct.getCurrentPackage('south');
    const saved = await post(await body(wanted));
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    assert.equal(saved.body.packageRevision, before.revision + 1);
    assert.deepEqual(saved.body.assignment.allow, allow());
    assert.deepEqual(saved.body.assignment.adjustable, { dealer: true, tableAsset: false, background: false });
    const after = await pack();
    // Listorna sparas i fast ordning; allt annat i paketet står kvar.
    assert.deepEqual(after.branding[PARTNER_ASSIGNMENT_KEY], { allow: allow(), limitPresets: ['casual', 'prive'], languages: ['en', 'sv'] });
    assert.deepEqual([after.lanes, after.games, after.tables], [before.lanes, before.games, before.tables]);
    assert.deepEqual(publicPackageBranding(after.branding), publicPackageBranding(before.branding));
    assert.deepEqual(readPackagePresentation(after), readPackagePresentation(before));
    assert.deepEqual(await f.direct.getCurrentPackage('south'), south, 'the other company is untouched');
    const [entry] = (await audit()).slice(-1);
    assert.deepEqual([entry.access_class, entry.actor_id], ['internal-admin', '7']);
    const changes = JSON.parse(entry.changes);
    assert.deepEqual(changes.before, { assignment: null });
    assert.deepEqual(changes.after.assignment, after.branding[PARTNER_ASSIGNMENT_KEY]);
    // Partnerportalen läser den publicerade tilldelningen.
    const read = await (await f.call('assignment')).json();
    assert.deepEqual(read.assignment.allow, allow());
    assert.deepEqual(read.assignment.limitPresets, ['casual', 'prive']);
    // Admin smalnar av: dealer och paus stängs.
    const narrowed = await post(await body({ allow: allow({ dealer: false, pause: false }), limitPresets: ['casual'], languages: ['sv'] }));
    assert.equal(narrowed.status, 200, JSON.stringify(narrowed.body));
    const closed = await (await f.call('assignment')).json();
    assert.equal(closed.assignment.allow.dealer, false);
    assert.equal(closed.assignment.allow.pause, false);
    const room = closed.rooms[0];
    assert.equal((await f.call('room-state', { body: { roomId: room.id, state: 'pending', expectedState: 'live', expectedPackageRevision: closed.packageRevision } })).status, 403,
      'the partner cannot pause once Admin closed allow.pause');
  });
});

// One Admin click crosses the real HTTP/auth/preparation/SQL transaction path.
test('combined company publication is one SQL package transaction', async t => {
  // Spelbordens scen har bara dragan; den andra scenen är paows, alltså ny för bolaget (en scen åt en dealer som bolaget
  // redan har fryst fångas aldrig ur projektet).
  const f = await partnerPostgresFixture(t, { laneDealers: ['dragan'] });
  const doc = await f.raw.readDocument('project'), extra = structuredClone(f.lane);
  extra.id = 'second-scene'; extra.label = 'Second scene'; extra.operatorAdjustable = [];
  extra.dealers = ['paow']; extra.layers.dealer = { ...extra.layers.dealer, default: 'paow', allowed: ['paow'] };
  doc.value.lanes.push(extra);
  await f.raw.saveDocument('project', {value:doc.value, expectedRevision:doc.revision, actor:'fixture'});
  const registry = {loadCaptured:async snapshot=>({videos:snapshot.mediaRows.map(row=>({...row,dealer:row.classification.dealerId,bytes:row.size,available:true,integrity:'verified'})),families:[],summary:{readable:true,snapshotReadable:true}}),verifyCapturedMedia:async()=>{}};
  const api = createOperatorPackageApi({pool:f.pool,scope:f.scope,repository:f.repository,videoRegistry:registry});
  let actor = admin, revoke = false, authorizations = 0;
  const http = createStudioAdminApi({authorize:async()=>({...actor, ...(revoke && ++authorizations >= 3 ? {role:'viewer'} : {}), scope:f.scope}),
    allowedOrigins:[origin],publicHosts:['studio.fixture.invalid'],handlers:api.handlers,preparations:api.preparations,mutationTransaction:f.config.presentationTransaction});
  const pack = () => f.direct.getCurrentPackage('north');
  const assignment = {allow:{dealer:true,tableAsset:false,background:false,language:true,limit:true,pause:true},limitPresets:['casual'],languages:['sv'],dealers:['dragan','paow']};
  const body = async patch => ({action:'publish-company-assignment',operatorId:'north',lanes:[f.lane.id,extra.id],expectedPackageRevision:(await pack()).revision,assignment,...patch});
  const post = async input => {const response=await http.handle(new Request(origin+'/admin-app/api/admin/operator-package',{method:'POST',
    headers:{origin,'sec-fetch-site':'same-origin','content-type':'application/json'},body:JSON.stringify(input)}));return {status:response.status,body:await response.json()};};
  const snapshot = async () => ({north:await pack(),south:await f.direct.getCurrentPackage('south'),project:await f.raw.readDocument('project'),administration:await f.raw.readDocument('administration'),
    packages:await f.rows('SELECT row_to_json(t)::text AS row FROM croupier_studio.operator_packages t ORDER BY row'),
    audits:await f.rows('SELECT row_to_json(t)::text AS row FROM croupier_studio.operator_audit_events t ORDER BY row'),
    drafts:await f.rows('SELECT row_to_json(t)::text AS row FROM croupier_studio.operator_branding_drafts t ORDER BY row')});
  const unchanged = async (input,status) => {const before=await snapshot(),response=await post(input);assert.equal(response.status,status,JSON.stringify(response.body));assert.deepEqual(await snapshot(),before);};
  await t.test('rejects role, account, stale CAS, foreign company, invalid lanes and final assignment without changes', async () => {
    actor={user:'viewer',role:'viewer',accountId:'8'};await unchanged(await body(),403);
    actor={user:'anonymous-admin',role:'admin'};await unchanged(await body(),403);actor=admin;
    for(const [patch,status] of [[{expectedPackageRevision:1},409],[{expectedPackageRevision:null},400],[{operatorId:'ghost'},404],
      [{lanes:['unknown']},422],[{lanes:[f.lane.id,f.lane.id]},422],[{lanes:[extra.id]},422],
      [{assignment:{...assignment,languages:[]}},422],[{extra:true},400]]) await unchanged(await body(patch),status);
    revoke=true;authorizations=0;await unchanged(await body(),403);revoke=false;
    const context={body:await body(),actor:admin,scope:{...f.scope,workspaceId:'foreign'}};
    await assert.rejects(api.preparations.get('POST /admin-app/api/admin/operator-package')(context),e=>e.statusCode===403);
    const fallback=createOperatorPackageApi({pool:f.pool,scope:f.scope,project:doc.value});
    await assert.rejects(fallback.handlers.get('POST /admin-app/api/admin/operator-package')({...context,scope:f.scope}),e=>e.statusCode===503);
  });
  await t.test('an audit failure after package insertion rolls the whole transaction back', async () => {
    const connect=f.pool.connect;let inserted=false,failed=false;
    f.pool.connect=async()=>{const client=await connect();return {...client,query:async(sql,values)=>{
      if(sql.includes('operator-store:publish-package'))inserted=true;
      if(!failed&&sql.includes('operator-store:audit-write')){failed=true;throw Error('injected audit failure');}
      return client.query(sql,values);
    }};};
    try{await unchanged(await body(),503);assert.equal(inserted,true);assert.equal(failed,true);}finally{f.pool.connect=connect;}
  });
  await t.test('publishes both fields in one revision, one package audit, and keeps other companies and drafts', async () => {
    const view=await (await f.call('branding')).json();
    const draft=await f.call('branding',{body:{action:'save-draft',expectedDraftRevision:view.draftRevision,expectedPackageRevision:view.packageRevision,branding:{...view.branding,dealer:'dragan'}}});
    assert.equal(draft.status,200);
    const before=await snapshot(),oldDraft=await f.direct.getBrandingDraft('north'),response=await post(await body());
    assert.equal(response.status,200,JSON.stringify(response.body));
    const after=await snapshot();assert.equal(after.north.revision,before.north.revision+1);assert.equal(after.packages.length,before.packages.length+1);
    assert.deepEqual(after.north.lanes,[f.lane.id,extra.id].sort());assert.deepEqual(after.north.branding.assignment,assignment);
    assert.deepEqual(after.south,before.south);assert.deepEqual(after.project,before.project);assert.deepEqual(after.administration,before.administration);
    assert.deepEqual([after.north.games,after.north.tables,after.north.rooms],[before.north.games,before.north.tables,before.north.rooms]);
    const audits=await f.rows("SELECT changes, actor_id, access_class FROM croupier_studio.operator_audit_events WHERE operator_id='north' AND action='package.publish' ORDER BY after_revision");
    assert.equal(audits.length,3);const entry=audits.at(-1),changes=JSON.parse(entry.changes);
    assert.deepEqual([entry.actor_id,entry.access_class],['7','internal-admin']);assert.deepEqual(changes.after.assignment,assignment);assert.deepEqual(changes.after.lanes,after.north.lanes);
    const nextDraft=await f.direct.getBrandingDraft('north');assert.deepEqual(nextDraft.branding,oldDraft.branding);assert.equal(nextDraft.basePackageRevision,after.north.revision);
    const partner=await (await f.call('assignment')).json();assert.deepEqual(partner.assignment.allow,assignment.allow);assert.deepEqual(partner.assignment.lanes.map(row=>row.id).sort(),after.north.lanes);
    assert.deepEqual(response.body.assignment.allow,assignment.allow);assert.equal(response.body.packageRevision,after.north.revision);
  });
});

// Tilldelningen med listor (partner-assignment.mjs): Admin anger dealers, bakgrunder och bord; listan är sanningen
// för sitt lager. Bara Admins skrivning, Partnerportalen och publiceringen; spelmotorn läser det frysta paketet som förut.
const HALL = '55555555-5555-4555-8555-555555555555', SMALL = '77777777-7777-4777-8777-777777777777', OLIVE = '22222222-2222-4222-8222-222222222222';
const UNKNOWN = '00000000-0000-4000-8000-00000000dead';
function background(id, label, width = 1920, height = 1080) {
  const row = { schemaVersion: 1, id, role: 'background', label, sha256: id.replaceAll('-', '').padEnd(64, 'a').slice(0, 64), size: 1000, contentType: 'image/webp', width, height };
  return { ...row, pathname: layerAssetPath(row) };
}

test('Admin states dealer, background and table lists; Partnerportalen and the publication follow them', async t => {
  // Spelbordens scen har bara dragan, så att bildscenen åt paow är ny för bolaget när den publiceras.
  const f = await partnerPostgresFixture(t, { laneDealers: ['dragan'] });
  // Biblioteket får två bakgrunder (en liten) och ett bord; en andra scen (paows) visar en egen bildbakgrund.
  const doc = await f.raw.readDocument('project'), extra = structuredClone(f.lane);
  extra.id = 'image-scene'; extra.label = 'Bildscen'; extra.operatorAdjustable = [];
  extra.dealers = ['paow']; extra.layers.dealer = { ...extra.layers.dealer, default: 'paow', allowed: ['paow'] };
  extra.layers.background = { enabled: true, mode: 'image', default: HALL, allowed: [HALL] };
  doc.value.layerAssets = [...(doc.value.layerAssets ?? []), background(HALL, 'Hall'), background(SMALL, 'Liten', 1280, 720), tableAssetFor(STANDARD_J3_MANIFEST, OLIVE, 'Olivbordet')];
  doc.value.lanes.push(extra);
  await f.raw.saveDocument('project', { value: doc.value, expectedRevision: doc.revision, actor: 'fixture', layerMeasurementAuthority });
  const registry = { loadCaptured: async snapshot => ({ videos: snapshot.mediaRows.map(row => ({ ...row, dealer: row.classification.dealerId, bytes: row.size, available: true, integrity: 'verified' })),
    families: [], summary: { readable: true, snapshotReadable: true } }), verifyCapturedMedia: async () => {} };
  const api = createOperatorPackageApi({ pool: f.pool, scope: f.scope, repository: f.repository, videoRegistry: registry });
  const http = createStudioAdminApi({ authorize: async () => ({ ...admin, scope: f.scope }), allowedOrigins: [origin], publicHosts: ['studio.fixture.invalid'],
    handlers: api.handlers, preparations: api.preparations, mutationTransaction: f.config.presentationTransaction });
  const post = async body => {
    const response = await http.handle(new Request(`${origin}/admin-app/api/admin/operator-package`, { method: 'POST',
      headers: { origin, 'sec-fetch-site': 'same-origin', 'content-type': 'application/json' }, body: JSON.stringify(body) }));
    return { status: response.status, body: await response.json() };
  };
  const pack = () => f.direct.getCurrentPackage('north');
  const audit = () => f.rows(`SELECT changes FROM croupier_studio.operator_audit_events WHERE environment_id=$1 AND workspace_id=$2 AND operator_id='north'
    AND action='package.publish' ORDER BY after_revision`, [f.scope.environment, f.scope.workspaceId]);
  const allow = (extra = {}) => ({ dealer: true, tableAsset: true, background: true, language: true, limit: true, pause: false, ...extra });
  const lists = { dealers: ['dragan'], backgrounds: [SMALL], tables: [OLIVE] };
  const assignment = (patch = {}) => ({ allow: allow(), limitPresets: ['casual'], languages: ['sv'], ...lists, ...patch });
  const body = async (value, extra = {}) => ({ action: 'publish-assignment', operatorId: 'north', expectedPackageRevision: (await pack()).revision, assignment: value, ...extra });
  const snapshot = async () => ({ north: await pack(), south: await f.direct.getCurrentPackage('south'), audit: (await audit()).length,
    draft: await f.direct.getBrandingDraft('north') });
  const partner = async () => (await f.call('assignment')).json();
  const branding = async patch => {
    const view = await (await f.call('branding')).json();
    const response = await f.call('branding', { body: { action: 'save-draft', expectedDraftRevision: view.draftRevision, expectedPackageRevision: view.packageRevision,
      branding: { ...view.branding, ...patch } } });
    return { status: response.status, body: await response.json() };
  };
  const dealer = async name => {
    const view = await partner();
    const response = await f.call('dealer', { body: { roomId: f.id('north-a'), dealer: name, expectedDraftRevision: view.revisions.brandingDraft, expectedPackageRevision: view.revisions.package } });
    return { status: response.status, body: await response.json() };
  };

  await t.test('a list names the refused id and reason; nothing changes', async () => {
    const tooMany = Array.from({ length: 33 }, (_, n) => `dealer-${n}`);
    for (const [patch, field, id, reason] of [
      [{ backgrounds: [UNKNOWN] }, 'backgrounds', UNKNOWN, 'unknown'],
      [{ backgrounds: [OLIVE] }, 'backgrounds', OLIVE, 'role'],
      [{ tables: [SMALL] }, 'tables', SMALL, 'role'],
      [{ tables: [OLIVE, OLIVE] }, 'tables', OLIVE, 'duplicate'],
      [{ dealers: ['ghost'] }, 'dealers', 'ghost', 'unknown'],
      [{ dealers: tooMany }, 'dealers', null, 'too-many'],
      [{ backgrounds: HALL }, 'backgrounds', null, 'not-list'],
    ]) {
      const before = await snapshot(), response = await post(await body(assignment(patch)));
      assert.equal(response.status, 422, JSON.stringify(response.body));
      assert.deepEqual(response.body, { error: 'assignment_invalid', code: 'assignment_invalid', field, id, reason });
      assert.deepEqual(await snapshot(), before, `${field} ${reason}: inget ändrat`);
    }
    // Utan lista öppnar allow inte ett lager som scenen inte ger bolaget (dagens regel står kvar).
    const { tables, ...withoutTables } = assignment();
    assert.equal((await post(await body(withoutTables))).status, 422, 'tableAsset without a table list and without the scene');
  });

  await t.test('a valid assignment with lists is saved with a journal entry and names what the scenes cannot offer yet', async () => {
    const before = await pack(), south = await f.direct.getCurrentPackage('south');
    const saved = await post(await body(assignment()));
    assert.equal(saved.status, 200, JSON.stringify(saved.body));
    const after = await pack();
    assert.deepEqual(after.branding[PARTNER_ASSIGNMENT_KEY], assignment(), 'the lists are stored in Admin\'s order');
    assert.deepEqual(readPackagePresentation(after), readPackagePresentation(before), 'saving the assignment freezes nothing');
    assert.deepEqual(saved.body.assignment.lists, lists);
    assert.deepEqual(saved.body.assignment.adjustable, { dealer: true, tableAsset: true, background: true }, 'a list opens its layer for Admin');
    // Bolagets enda publicerade scen har inbakad bakgrund och inget mätt bord: båda sägs, med scen och dealer.
    assert.deepEqual(saved.body.notOffered, [
      { role: 'background', id: SMALL, laneId: f.lane.id, dealerId: 'dragan', reason: 'fixed-background' },
      { role: 'table', id: OLIVE, laneId: f.lane.id, dealerId: 'dragan', reason: 'placement' }]);
    assert.deepEqual(JSON.parse((await audit()).at(-1).changes).after.assignment, assignment());
    assert.deepEqual(await f.direct.getCurrentPackage('south'), south, 'the other company is untouched');
    const read = await partner();
    assert.deepEqual(read.assignment.source, { dealers: 'explicit', backgrounds: 'explicit', tables: 'explicit', limitPresets: 'explicit' });
    assert.deepEqual(read.assignment.dealers.map(row => row.id), ['dragan']);
    assert.deepEqual([read.assignment.backgrounds.map(row => row.id), read.assignment.tables.map(row => row.id)], [[SMALL], [OLIVE]]);
    assert.equal(read.assignment.allow.background, true, 'with a list allow alone decides');
    const other = await (await f.call('assignment', { user: 'south-admin', operator: 'south' })).json();
    assert.deepEqual(other.assignment.source.backgrounds, 'derived', 'another company keeps its derived assignment');
  });

  await t.test('the partner chooses within the lists and is told why a choice is refused', async () => {
    assert.equal((await dealer('dragan')).status, 200, 'a listed dealer');
    const outside = await dealer('paow');
    assert.deepEqual([outside.status, outside.body.reason, outside.body.field], [422, 'not-assigned', 'dealer'], 'a dealer outside the list');
    const refused = async (patch, reason, field) => {
      const before = await snapshot(), response = await branding(patch);
      assert.equal(response.status, 422, JSON.stringify(response.body));
      assert.deepEqual([response.body.reason, response.body.field], [reason, field]);
      assert.deepEqual(await snapshot(), before);
    };
    await refused({ background: HALL }, 'not-assigned', 'background');
    await refused({ background: SMALL }, 'not-offered', 'background');
    await refused({ roomOverrides: { [f.id('north-a')]: { dealer: 'dragan', table: OLIVE } } }, 'not-offered', 'table');
    // Admin stänger dealern: listan står kvar, allow avgör ensamt.
    assert.equal((await post(await body(assignment({ allow: allow({ dealer: false }) })))).status, 200);
    assert.equal((await dealer('paow')).status, 403);
    await refused({ roomOverrides: { [f.id('north-a')]: { dealer: 'paow' } } }, 'not-allowed', 'dealer');
    // Utan listor gäller dagens regel: scenens operatorAdjustable ger dealern, inte bakgrunden.
    const { dealers, backgrounds, tables, ...plain } = assignment({ allow: allow({ background: false, tableAsset: false }) });
    assert.equal((await post(await body(plain))).status, 200);
    assert.deepEqual((await partner()).assignment.source, { dealers: 'derived', backgrounds: 'derived', tables: 'derived', limitPresets: 'explicit' });
    assert.equal((await dealer('dragan')).status, 200);
    await refused({ background: SMALL }, 'not-allowed', 'background');
  });

  await t.test('publishing scenes freezes the lists into each scene and says which material does not fit where', async () => {
    const before = await pack();
    const response = await post({ action: 'publish-company-assignment', operatorId: 'north', lanes: [f.lane.id, extra.id], expectedPackageRevision: before.revision,
      assignment: assignment({ dealers: ['dragan', 'paow'] }) });
    assert.equal(response.status, 200, JSON.stringify(response.body));
    const after = await pack(), frozen = readPackagePresentation(after), scene = id => frozen.lanes.find(row => row.id === id);
    assert.deepEqual(scene(extra.id).layers.background.allowed, [HALL, SMALL], 'the image scene offers its default and the listed small background');
    assert.deepEqual(scene(f.lane.id).layers.background, readPackagePresentation(before).lanes.find(row => row.id === f.lane.id).layers.background, 'the baked scene is unchanged');
    assert.deepEqual(response.body.notOffered, [
      { role: 'background', id: SMALL, laneId: f.lane.id, dealerId: 'dragan', reason: 'fixed-background' },
      { role: 'table', id: OLIVE, laneId: f.lane.id, dealerId: 'dragan', reason: 'placement' },
      { role: 'table', id: OLIVE, laneId: extra.id, dealerId: 'paow', reason: 'placement' }]);
    assert.deepEqual(after.branding[PARTNER_ASSIGNMENT_KEY], assignment({ dealers: ['dragan', 'paow'] }));
    const read = await partner();
    assert.deepEqual(read.assignment.backgrounds, [{ id: SMALL, label: 'Liten', small: true }], 'the small background is flagged, not filtered');
  });

  // Får använda (company-allowed-flow.mjs) håller en dealer som ett spelbord har ibockad; servern prövar det själv, i båda vägarna.
  await t.test('a dealer at one of the company\'s tables stays in the list, and every listed dealer has a scene', async () => {
    const doc = await f.raw.readDocument('project');
    await f.raw.saveDocument('project', { value: addDealer(doc.value, 'nova', 'Nova'), expectedRevision: doc.revision, actor: 'fixture', layerMeasurementAuthority });
    // Scenerna är de som sidan räknar fram: bildscenen (paows) går när paow bockas ur, eftersom inget spelbord använder den.
    const company = async (patch, lanes = [f.lane.id, extra.id]) => ({ action: 'publish-company-assignment', operatorId: 'north', lanes, expectedPackageRevision: (await pack()).revision,
      assignment: assignment(patch) });
    for (const [request, id, reason, room] of [
      [await body(assignment({ dealers: ['paow'] })), 'dragan', 'in-use', { roomId: f.id('north-a') }],
      [await company({ dealers: ['paow'] }), 'dragan', 'in-use', { roomId: f.id('north-a') }],
      [await body(assignment({ dealers: ['dragan', 'nova'] })), 'nova', 'no-scene', {}],
      [await company({ dealers: ['dragan', 'nova'] }, [f.lane.id]), 'nova', 'no-scene', {}],
    ]) {
      const before = await snapshot(), response = await post(request);
      assert.equal(response.status, 422, JSON.stringify(response.body));
      assert.deepEqual(response.body, { error: 'assignment_invalid', code: 'assignment_invalid', field: 'dealers', id, reason, ...room });
      assert.deepEqual(await snapshot(), before, `${request.action} ${reason}: inget ändrat`);
    }
    assert.equal((await post(await company({ dealers: ['dragan'] }, [f.lane.id]))).status, 200, 'the table\'s dealer alone is enough');
  });
});
