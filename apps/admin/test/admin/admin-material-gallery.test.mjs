import assert from 'node:assert/strict';
import test from 'node:test';
import { CHAIR_NOTE, filterCounts, galleryFilter, galleryFilterHref, galleryModel, galleryName, galleryView, madeText, versionGroups } from '../../components/admin/material-gallery.mjs';
import { bulkRemovalNotice, bulkRemovalView, checkMaterials, consequenceKey, removeMaterials } from '../../components/admin/material-bulk-removal.mjs';
import { createDeletionClient } from '../../client/admin/lib/deletion.mjs';
import { STANDARD_SHA, operators, project, rooms, states } from '../fixtures/material-gallery.mjs';

// Materialgalleriet (Jakob 7 november 2026): korten, versionerna och Ta bort. Inga anrop till produktionen: Ta bort
// provas mot en utbytt fetch som svarar som serverns delete-check och delete.
const model = () => galleryModel({ project, states, rooms, operators });
const item = (key, value = model()) => value.items.find(row => row.key === key);

test('filtren: Allt är förvalet, gamla Admins ord leder rätt och adressen saknar filter för Allt', () => {
  assert.equal(galleryFilter().id, 'alla');
  assert.equal(galleryFilter('okänt').id, 'alla');
  assert.equal(galleryFilter('bordsgrafik').id, 'bord');
  assert.equal(galleryFilter(['stol', 'bord']).id, 'stol');
  assert.equal(galleryFilterHref(galleryFilter('alla')), '/admin/material');
  assert.equal(galleryFilterHref(galleryFilter('detaljer')), '/admin/material?filter=detaljer');
  assert.deepEqual(['bakgrund', 'bord', 'stol', 'detaljer', 'lobby', 'standarder'].map(id => galleryFilter(id).upload ?? null), ['background', 'table', null, 'detail', null, null], 'stolar och lobbymedia laddas inte upp');
  assert.match(CHAIR_NOTE, /Stolar laddas inte upp/);
});

test('namnen bär inga V-märken, versionsnummer eller tekniska parenteser, och receptet säger hur filen gjordes', () => {
  assert.deepEqual(['Robot · 3D-bord v2 valnöt (V3)', 'Kevin V3 · stabil vila', 'Vera · lobbybild v2', 'Bord A (V3, x 0,4468 y 0,90 bredd', 'Djupt bord J3', '(V3)'].map(galleryName),
    ['Robot · 3D-bord valnöt', 'Kevin · stabil vila', 'Vera · lobbybild', 'Bord A', 'Djupt bord J3', 'Namnlöst material']);
  assert.deepEqual(['miljo-v6-gröna', 'miljo-v5-skog', 'three-render-table', 'scoutgaming-ai-chair', 'djup-bord-k16', undefined].map(id => madeText(id, 'Uppladdad')),
    ['Målad på bord A', 'Renderad i 3D', 'Renderad i 3D', 'Gjord med AI', 'Uppladdad', 'Uppladdad']);
});

test('korten: vad det är, mått, hur det gjordes och var det används', () => {
  const value = model();
  assert.deepEqual(value.items.map(row => row.key).sort(), ['bordA', 'bordA2', 'film', 'hall', 'old', 'pano', 'robot', 'robot:m-bordA', 'robot:m-svart', 'still', 'svart', 'sko'].sort(),
    'rörelseklippet är inget eget kort, och biblioteksfilen i dealerns svar är inte dealerns material');
  const hall = item('hall', value);
  assert.deepEqual([hall.kind, hall.size, hall.made, hall.uses, hall.motion], ['Bakgrund', '1920 × 1440', 'Uppladdad', 'Används i 1 scen · Spelbord: Bord 1', 1], 'det arkiverade spelbordet räknas inte');
  assert.equal(item('pano', value).kind, 'Panorama');
  assert.deepEqual(item('pano', value).badges, [{ label: 'För liten', tone: 'warn' }]);
  assert.equal(item('pano', value).line, 'För liten: minst 1920 × 1080');
  assert.deepEqual([item('film', value).kind, item('film', value).uses, item('film', value).image], ['Film', 'Används inte', null]);
  assert.equal(item('sko', value).uses, 'Används i 1 scen · Spelbord: Bord 1', 'skon räknas som scenens material');
  assert.equal(item('svart', value).made, 'Målad på bord A', 'receptet följer samma bytes hos dealern');
  assert.equal(item('still', value).made, 'Gjord ur dealerns film');
  assert.equal(item('still', value).uses, 'Visas i lobbyn för Vera');
  assert.equal(item('old', value).name, 'Märta · lobbybild');
  const measured = item('robot:m-bordA', value);
  assert.deepEqual([measured.name, measured.where, measured.placement, measured.made, measured.image], ['Bord A', 'Sparad hos Orbit', 'Mätt för Standard 2', 'Ur gamla Dealer Studio',
    '/admin-app/api/forge/robot/studio/materials/m-bordA']);
  assert.equal(item('robot:m-svart', value).placement, 'Förslag för Standard 2');
});

test('bordet: Standardbord är exakt bord A, annars Eget bord med måtten som egen rad', () => {
  const value = model();
  assert.deepEqual(item('bordA', value).badges, [{ label: 'Standardbord', tone: 'ok' }]);
  assert.equal(item('bordA', value).line, null);
  assert.deepEqual(item('svart', value).badges, [{ label: 'Eget bord', tone: '' }], 'samma mått som bord A är ändå ett eget bord');
  assert.equal(item('svart', value).line, 'Rätt mått 2048 × 928');
  assert.deepEqual(item('robot', value).badges, [{ label: 'Eget bord', tone: '' }, { label: 'Fel mått', tone: 'warn' }]);
  assert.equal(item('robot', value).line, 'Fel mått: ska vara 2048 × 928');
  assert.equal(item('robot', value).name, 'Robot · 3D-bord');
  for (const row of value.items) for (const badge of row.badges) assert.doesNotMatch(badge.label, /Följer standarden|^V[23]$/);
});

test('Ta bort: publicerat material måste ersättas först, lobbymedia som visas och dealerns sparade material tas inte bort här', () => {
  const value = model();
  assert.equal(item('hall', value).remove, null);
  assert.equal(item('hall', value).blocked, 'Publicerad i Vera · Hall. Ersätt den först.');
  assert.deepEqual(item('hall', value).replace, { id: 'hall', name: 'Hall', role: 'background' }, 'Ersätt finns kvar på det som måste ersättas');
  assert.equal(item('bordA', value).remove, null);
  assert.match(item('sko', value).blocked, /Ersätt den först/);
  assert.equal(item('still', value).blocked, 'Kan inte tas bort medan dealern visar den.');
  assert.equal(item('robot:m-bordA', value).remove, null);
  assert.match(item('robot:m-bordA', value).blocked, /tas inte bort här/);
  // En scen hos ett stängt bolag är inte publicerad längre; Svarta bordet används men kan tas bort, och kontrollen visar scenen.
  assert.deepEqual(item('svart', value).remove, { id: 'svart', pathname: 'croupier/media/table/svart.png', sha256: '5'.repeat(64), size: 4096 });
  assert.deepEqual(item('old', value).remove.id, 'old');
  assert.equal(item('old', value).replace, null, 'lobbymedia ersätts inte här');
});

test('versionerna: samma fil eller samma namn är en grupp, och Ta bort de oanvända lämnar alltid något kvar', () => {
  const value = model();
  const bordA = value.groups.find(group => group.name === 'Bord A');
  assert.deepEqual(bordA.items.map(row => row.key), ['bordA', 'bordA2', 'robot:m-bordA'], 'biblioteket först, mest använd först');
  assert.deepEqual(bordA.unused.map(row => row.key), ['bordA2']);
  assert.deepEqual(bordA.keep.map(row => row.key), ['bordA', 'robot:m-bordA']);
  assert.equal(bordA.sameFile, true);
  assert.deepEqual(value.items.filter(row => row.sha256 === STANDARD_SHA).map(row => row.copies), [3, 3, 3], 'dubbletter på samma sha256');
  const svart = value.groups.find(group => group.name === 'Svarta bordet');
  assert.deepEqual(svart.unused, [], 'Svarta bordet används av en scen');
  const lone = { section: 'bakgrund', source: 'library', sceneCount: 0, used: false, remove: {}, sha256: 'x' };
  const both = versionGroups([{ ...lone, key: 'b', name: 'Lounge kopia' }, { ...lone, key: 'a', name: 'Lounge' }]);
  assert.deepEqual(both[0].unused.map(row => row.key), ['b'], 'två oanvända med samma fil: den första i namnordning blir kvar');
});

test('filtren visar sina delar, grupperna först, och räknar korten', () => {
  const value = model();
  const all = galleryView(value, galleryFilter('alla'));
  assert.deepEqual(all.map(section => section.label), ['Bakgrunder', 'Bord', 'Detaljer', 'Lobbymedia'], 'en tom del visas inte i Allt');
  const tables = galleryView(value, galleryFilter('bord'));
  assert.deepEqual(tables.map(section => [section.label, section.groups.map(group => group.name), section.singles.map(row => row.key)]), [['Bord', ['Bord A', 'Svarta bordet'], ['robot']]]);
  assert.deepEqual(galleryView(value, galleryFilter('stol')), [{ id: 'stol', label: 'Stolar', groups: [], singles: [] }], 'ett valt filter visas även tomt');
  assert.deepEqual(galleryView(value, galleryFilter('standarder')), []);
  assert.deepEqual(filterCounts(value), { bakgrund: 3, bord: 6, stol: 0, detaljer: 1, lobby: 2, alla: 12 });
});

test('standarden: rutan säger bord A, scenramen och Standard 2, och listan säger vad som avviker', () => {
  const value = model();
  assert.deepEqual({ table: value.standard.table, frame: value.standard.frame, bank: value.standard.bank, inLibrary: value.standard.tableInLibrary },
    { table: 'Bord A', frame: '1920 × 1440', bank: 'Standard 2', inLibrary: true });
  assert.deepEqual(value.deviations, [
    { label: 'Bakgrunder som är för små', items: ['la panorama'] },
    { label: 'Bord med fel mått', items: ['Robot · 3D-bord'] },
    { label: 'Scener med eget bord', items: ['Astrid · Svart'] },
    { label: 'Dealers som inte bygger på Standard 2', items: ['Astrid', 'Vera'] },
  ]);
  assert.deepEqual(value.banks.banks.map(bank => [bank.name, bank.film, bank.standard, bank.dealers]), [['Standard 2', 'Astrid 2.0', true, []], ['Standard', 'PAOW', false, ['Astrid', 'Vera']]]);
  const empty = galleryModel({ project: { dealers: [], lanes: [], layerAssets: [] } });
  assert.equal(empty.deviations[0].label, 'Standardbordet saknas i biblioteket');
});

// Serverns svar för en fil: samma form som lib/layer-asset-deletion.mjs ger.
const checkReply = (body, extra = {}) => ({ allowed: true, requires: [], blockers: [], physicalBlockers: [], cleanupPending: false, id: body.id, kind: 'material', name: body.id,
  state: 'active', expectedRevision: body.expectedRevision, keeps: ['journal', 'ledger', 'publicationHistory'], planHash: 'c'.repeat(64),
  affects: { compositions: [{ id: 'astrid-svart', name: 'Astrid · Svart' }], operators: [], rooms: [], versions: [], coverage: 'complete' }, ...extra });
function server({ changeOn = null } = {}) {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push({ url, body });
    const value = url.endsWith('/delete-check') ? checkReply(body, changeOn === body.id && body.expectedRevision !== 'rev-1'
      ? { affects: { ...checkReply(body).affects, rooms: [{ id: 'r9', name: 'Nytt bord', published: true }] } } : {}) : { deleted: true, id: body.id };
    return { ok: true, status: 200, json: async () => value };
  };
  return { calls, client: createDeletionClient({ fetchImpl }) };
}
const entry = (id, name = id) => ({ key: id, name, target: { id, pathname: `p/${id}`, sha256: 'a'.repeat(64), size: 64, expectedRevision: 'rev-1' } });

test('Ta bort för flera går genom serverns delete-check för varje fil och visar konsekvensen samlad', async () => {
  const { calls, client } = server();
  const rows = await checkMaterials(client, [entry('svart', 'Svarta bordet'), entry('old', 'Märta · lobbybild')]);
  assert.deepEqual(calls.map(call => call.url), ['/admin-app/api/layer-assets/delete-check', '/admin-app/api/layer-assets/delete-check']);
  assert.deepEqual(calls[0].body, { id: 'svart', pathname: 'p/svart', sha256: 'a'.repeat(64), size: 64, expectedRevision: 'rev-1' });
  const view = bulkRemovalView(rows, { blocked: [{ name: 'Hall', reason: 'Publicerad i Vera · Hall. Ersätt den först.' }], remaining: ['Bord A'] });
  assert.deepEqual(view.ready.map(row => row.name), ['Svarta bordet', 'Märta · lobbybild']);
  assert.deepEqual(view.sections.map(section => [section.label, section.items]), [['Miljöer', ['Astrid · Svart']]], 'samma scen en gång');
  assert.deepEqual(view.stopped, [{ name: 'Hall', text: 'Publicerad i Vera · Hall. Ersätt den först.' }]);
  assert.deepEqual(view.remaining, ['Bord A']);
  assert.equal(view.summary, '2 filer tas bort när du bekräftar. Det går inte att ångra.');
  assert.equal(view.keepsText, 'Raderas aldrig: journalen, ledgern (saldon och spelomgångar) och publiceringshistoriken.');
});

test('raderingen tar en fil i taget: den första med kontrollen som visades, nästa efter en ny kontroll mot den nya revisionen', async () => {
  const { calls, client } = server();
  const rows = await checkMaterials(client, [entry('svart'), entry('old')]);
  calls.length = 0;
  let reads = 0;
  const progress = [];
  const outcome = await removeMaterials(client, rows, { readRevision: async () => `rev-${2 + reads++}`, onProgress: row => progress.push(row.done) });
  assert.deepEqual(calls.map(call => [call.url.replace('/admin-app/api/layer-assets/', ''), call.body.id, call.body.expectedRevision, call.body.planHash ?? null]),
    [['delete', 'svart', 'rev-1', 'c'.repeat(64)], ['delete-check', 'old', 'rev-2', null], ['delete', 'old', 'rev-2', 'c'.repeat(64)]]);
  assert.deepEqual(outcome, { removed: [{ name: 'svart', cleanupPending: false }, { name: 'old', cleanupPending: false }], stopped: null, rest: [] });
  assert.deepEqual(progress, [0, 1, 2]);
  assert.equal(bulkRemovalNotice(outcome), '2 filer har tagits bort.');
});

test('säger den nya kontrollen något annat stoppar resten, och inget raderas som inte visades', async () => {
  const { calls, client } = server({ changeOn: 'old' });
  const rows = await checkMaterials(client, [entry('svart'), entry('old'), entry('film')]);
  calls.length = 0;
  const outcome = await removeMaterials(client, rows, { readRevision: async () => 'rev-2' });
  assert.deepEqual(calls.map(call => `${call.url.split('/').at(-1)}:${call.body.id}`), ['delete:svart', 'delete-check:old']);
  assert.deepEqual(outcome.removed.map(row => row.name), ['svart']);
  assert.match(outcome.stopped.text, /Något har ändrats för old sedan kontrollen/);
  assert.deepEqual(outcome.rest, ['old', 'film']);
  assert.match(bulkRemovalNotice(outcome), /^1 fil har tagits bort\. Något har ändrats .* \(2 filer står kvar\.\)$/);
  assert.notEqual(consequenceKey(checkReply({ id: 'x' })), consequenceKey(checkReply({ id: 'x' }, { requires: [{ code: 'studio_media_in_use', items: [] }], allowed: false })));
});

test('en kontroll som misslyckas eller nekar står under Måste ersättas först och tas inte med', async () => {
  const client = { check: async (kind, target) => { if (target.id === 'trasig') throw Error('Registret svarar inte just nu.'); return checkReply(target, target.id === 'nekad' ? { allowed: false, requires: [{ code: 'studio_media_in_use', items: [] }] } : {}); } };
  const rows = await checkMaterials(client, [entry('ok'), entry('trasig'), entry('nekad')]);
  const view = bulkRemovalView(rows);
  assert.deepEqual(view.ready.map(row => row.key), ['ok']);
  assert.deepEqual(view.stopped.map(row => row.name), ['trasig', 'nekad']);
  assert.equal(view.stopped[0].text, 'Registret svarar inte just nu.');
  assert.equal(view.summary, '1 fil av 3 kan tas bort. De andra står kvar.');
  assert.equal(bulkRemovalView([]).summary, 'Inget att ta bort.');
});
