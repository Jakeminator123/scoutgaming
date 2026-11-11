import assert from 'node:assert/strict';
import test from 'node:test';
import { CHAIR_NOTE, filterCounts, galleryFilter, galleryFilterHref, galleryModel, galleryName, galleryView, madeText, unusedEntries, unusedLibrary, versionGroups } from '../../components/admin/material-gallery.mjs';
import { bulkRemovalNotice, bulkRemovalView, checkMaterials, consequenceKey, removeMaterials } from '../../components/admin/material-bulk-removal.mjs';
import { createDeletionClient, deletionView } from '../../components/admin/lib/deletion.mjs';
import { roomMaterialLists, roomMaterialUse } from '../../lib/material-shown.mjs';
import { SHOWN, STANDARD_SHA, operators, project, rooms, states } from '../fixtures/material-gallery.mjs';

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

test('Ta bort: förval på ett publicerat spelbord måste ersättas först, ett tillåtet val tas bort direkt, lobbymedia som visas stannar och dealerns sparade material tas bort på dealerns adress', () => {
  const value = model();
  assert.equal(item('hall', value).remove, null);
  assert.equal(item('hall', value).blocked, 'Visas på spelbordet Bord 1. Ersätt den först.');
  // Filmen är bara ett tillåtet val i den publicerade scenen: inget spelbord visar den, så Ta bort finns (servern publicerar om bolaget).
  const allowedOnly = { ...project, lanes: project.lanes.map(lane => lane.id === 'vera-hall' ? { ...lane, layers: { ...lane.layers, background: { ...lane.layers.background, allowed: ['hall', 'film'] } } } : lane) };
  const offered = galleryModel({ project: allowedOnly, states, rooms }).items.find(row => row.key === 'film');
  assert.equal(offered.blocked, null);assert.equal(offered.remove.id, 'film');assert.equal(offered.uses, 'Används i 1 scen · Spelbord: Bord 1');
  const twice = galleryModel({ project, states, rooms: [...rooms, { id: 'r3', name: 'Bord 3', compositionId: 'vera-hall', state: 'live', published: true, shownMaterials: [...SHOWN] }] });
  assert.equal(twice.items.find(row => row.key === 'hall').blocked, 'Visas på spelborden Bord 1 och Bord 3. Ersätt den först.');
  const unpublished = galleryModel({ project, states, rooms: rooms.map(room => ({ ...room, published: false })) });
  assert.equal(unpublished.items.find(row => row.key === 'bordA').blocked, null, 'ett spelbord som inte är publicerat visar inget');
  assert.deepEqual(item('hall', value).replace, { id: 'hall', name: 'Hall', role: 'background' }, 'Ersätt finns kvar på det som måste ersättas');
  assert.equal(item('bordA', value).remove, null);
  assert.match(item('sko', value).blocked, /Ersätt den först/);
  assert.equal(item('still', value).blocked, 'Kan inte tas bort medan dealern visar den i lobbyn.');
  assert.equal(item('robot:m-bordA', value).remove, null);
  assert.equal(item('robot:m-bordA', value).blocked, null);
  assert.deepEqual(item('robot:m-bordA', value).dealerRemove, { dealerId: 'robot', materialId: 'm-bordA' });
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
  assert.deepEqual(filterCounts(value), { bakgrund: 3, bord: 6, stol: 0, detaljer: 1, lobby: 2, alla: 12, oanvant: 6 });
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
  assert.deepEqual(view.sections.map(section => [section.label, section.items]), [['Scener', ['Astrid · Svart']]], 'samma scen en gång');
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

test('Används inte: lösa rörelseklipp, lobbymedia utan dealer, arkiverat och det som bara Arkivet pekar på', () => {
  const lounge = { ...project.layerAssets[5], id: 'lounge', label: 'Lounge', pathname: 'croupier/media/lounge.png', sha256: '9'.repeat(64), width: 1920, height: 1080 };
  const archived = { ...project.layerAssets[5], id: 'gammal', label: 'Vera · Lounge variant 2 (V3, alternativ)', pathname: 'croupier/media/gammal.png', sha256: '8'.repeat(64), width: 1920, height: 1080 };
  const withArchive = [...states, { dealer: { id: 'vera', label: 'Vera' }, versions: [{ id: 'v1', background: lounge }, { id: 'v2', background: lounge }], materials: [] }];
  const value = galleryModel({ project: { ...project, layerAssets: [...project.layerAssets, lounge], layerAssetTrash: [{ asset: archived, archivedAt: '2026-11-01T00:00:00.000Z' }] },
    states: withArchive, rooms, operators });
  const of = key => value.items.find(row => row.key === key);
  assert.deepEqual([of('lounge').uses, of('lounge').used, Boolean(of('lounge').remove)], ['Används i 2 sparade scener i Arkivet', false, true], 'Arkivet hindrar inte Ta bort');
  assert.deepEqual([of('gammal').name, of('gammal').uses, of('gammal').badges, of('gammal').archived, of('gammal').remove.id],
    ['Vera · Lounge variant 2', 'Arkiverad, används inte', [{ label: 'Arkiverad', tone: '' }], true, 'gammal']);
  assert.equal(of('gammal').image, '/admin-app/api/layer-assets/gammal/preview');
  const unused = galleryView(value, galleryFilter('oanvant'));
  assert.deepEqual(unused.map(section => [section.id, section.groups.length, section.singles.map(row => row.key)]),
    [['bakgrund', 0, ['film', 'lounge', 'gammal']], ['bord', 0, ['bordA2', 'robot', 'robot:m-bordA', 'robot:m-svart']], ['lobby', 0, ['old']]],
    'lobbymedia som en dealer visar och publicerat material står inte bland det oanvända');
  assert.deepEqual(unusedLibrary(value).map(row => row.key).sort(), ['bordA2', 'film', 'gammal', 'lounge', 'old', 'robot']);
  assert.equal(galleryFilter('oanvant').label, 'Används inte');
});

test('dialogen säger vad som händer med de sparade scenerna och vad som stoppar', () => {
  const check = { kind: 'material', id: 'lounge', allowed: true, requires: [], keeps: [], planHash: 'a'.repeat(64), affects: { archive: [
    { dealerId: 'vera', dealerName: 'Vera', versionId: 'v1', name: 'Lounge vila', action: 'remove' },
    { dealerId: 'vera', dealerName: 'Vera', versionId: 'v2', name: 'Lounge redo', action: 'strip' }] } };
  const view = deletionView('material', check, { target: { id: 'lounge' } });
  assert.deepEqual(view.sections.map(row => [row.label, row.items, row.note]), [
    ['Sparade scener i Arkivet', ['Lounge vila (Vera)'], 'Tas bort tillsammans med materialet.'],
    ['Sparade scener som blir kvar', ['Lounge redo (Vera)'], 'Blir kvar utan materialet, eftersom de bär Standardbordets uppmätta plats.']]);
  assert.equal(view.ready, true);
  const stopped = deletionView('material', { ...check, allowed: false, requires: [{ code: 'studio_material_published', items: [{ id: 'r1', name: 'Bord 1' }] }] }, { target: { id: 'lounge' } });
  assert.deepEqual([stopped.ready, stopped.requires[0].text, stopped.requires[0].items], [false, 'Ett publicerat spelbord använder materialet. Byt det med Ersätt först:', ['Bord 1']]);
  assert.match(deletionView('material', { ...check, allowed: false, requires: [{ code: 'studio_material_in_archived_scene', items: [{ id: 'v', name: 'x' }] }] }).requires[0].text, /sparad scen i Arkivet/);
});

test('två filer som båda rör samma dealers sparade scener tas bort i en bekräftelse: profilens revision stoppar inte', async () => {
  // Dealern Veras profil har revision 3. Den första filen tar bort scenen v1 och höjer revisionen; den andra filen pekar
  // på v1 och v2. Den nya kontrollen ser revision 4 och har inte längre v1 (redan borta), annars samma sak.
  let profile = 3, gone = false;
  const archive = id => id === 'lounge' ? [{ dealerId: 'vera', dealerName: 'Vera', revision: profile, versionId: 'v1', name: 'Lounge vila', action: 'remove' }]
    : [...(gone ? [] : [{ dealerId: 'vera', dealerName: 'Vera', revision: profile, versionId: 'v1', name: 'Lounge vila', action: 'remove' }]),
      { dealerId: 'vera', dealerName: 'Vera', revision: profile, versionId: 'v2', name: 'Lounge redo', action: 'remove' }];
  const calls = [];
  const client = {
    check: async (kind, target) => { calls.push(`check:${target.id}`); return checkReply(target, { affects: { ...checkReply(target).affects, archive: archive(target.id) } }); },
    remove: async (kind, target) => { calls.push(`delete:${target.id}`); profile += 1; gone = true; return { deleted: true, id: target.id }; },
  };
  const rows = await checkMaterials(client, [entry('lounge'), entry('golv')]);
  calls.length = 0;
  const outcome = await removeMaterials(client, rows, { readRevision: async () => 'rev-2' });
  assert.deepEqual(calls, ['delete:lounge', 'check:golv', 'delete:golv']);
  assert.deepEqual([outcome.removed.map(row => row.name), outcome.stopped], [['lounge', 'golv'], null]);
  // En scen som inte visades, eller en scen som byter vad som händer med den, stoppar fortfarande.
  const shown = checkReply({ id: 'golv' }, { affects: { archive: [{ dealerId: 'vera', versionId: 'v2', action: 'remove', revision: 3 }] } });
  assert.equal(consequenceKey(checkReply({ id: 'golv' }, { affects: { archive: [{ dealerId: 'vera', versionId: 'v2', action: 'remove', revision: 9 }] } })), consequenceKey(shown));
  assert.notEqual(consequenceKey(checkReply({ id: 'golv' }, { affects: { archive: [{ dealerId: 'vera', versionId: 'v2', action: 'strip', revision: 3 }] } })), consequenceKey(shown));
  assert.notEqual(consequenceKey(checkReply({ id: 'golv' }, { affects: { archive: [{ dealerId: 'vera', versionId: 'v3', action: 'remove', revision: 3 }] } })), consequenceKey(shown));
});

test('galleriet räknar och spärrar sparade scener med serverns regel: sökvägen räknas, och bara en scen som ensam bär Standardbordets plats spärrar', () => {
  const placed = { sha256: STANDARD_SHA, placements: [{ filmBank: 'b', method: 'uppmätt' }] }, own = { ...placed, sha256: '6'.repeat(64) };
  const lounge = { ...project.layerAssets[5], id: 'lounge', label: 'Lounge', pathname: 'croupier/media/lounge.png', sha256: '9'.repeat(64), width: 1920, height: 1080 };
  const bord = { ...project.layerAssets[5], id: 'eget-bord', role: 'table', label: 'Eget bord', pathname: 'croupier/media/eget-bord.png', sha256: '6'.repeat(64), width: 2048, height: 928 };
  const gammal = { ...lounge, id: 'gammal', label: 'Gammal', pathname: 'croupier/media/gammal.png', sha256: '8'.repeat(64) };
  const vera = { dealer: { id: 'vera', label: 'Vera' }, materials: [], versions: [
    // Bara sökvägen: en äldre kopia utan id. Servern raderar scenen, så kortet säger att Arkivet använder filen.
    { id: 'v1', title: 'Lounge vila', background: { pathname: lounge.pathname } },
    // Ensam om ett eget bords uppmätta plats: scenen går med bordet (bara Standardbordets plats skyddas).
    { id: 'v2', title: 'Bordet', table: { id: bord.id, pathname: bord.pathname }, manifests: { table: own } },
    { id: 'v3', title: 'Gamla', table: { id: gammal.id }, manifests: { table: { ...own, sha256: '5'.repeat(64) } } },
    // Ensam om Standardbordets uppmätta plats och pekar på en kopia av Standardbordet: kan inte släppa den.
    { id: 'v5', title: 'Standard', table: { id: 'bordA2', pathname: 'croupier/media/table/bordA2.png' }, manifests: { table: placed } },
    // En längre sökväg som börjar med lounge-filens är en annan fil.
    { id: 'v4', title: 'Manifest', background: { pathname: `${lounge.pathname}.v3.json` } }] };
  const value = galleryModel({ project: { ...project, layerAssets: [...project.layerAssets, lounge, bord], layerAssetTrash: [{ asset: gammal, archivedAt: '2026-11-01T00:00:00.000Z' }] },
    states: [...states, vera], rooms });
  const of = key => value.items.find(row => row.key === key);
  assert.deepEqual([of('lounge').uses, Boolean(of('lounge').remove), of('lounge').blocked], ['Används i 1 sparad scen i Arkivet', true, null]);
  assert.deepEqual([of('eget-bord').uses, Boolean(of('eget-bord').remove), of('eget-bord').blocked], ['Används i 1 sparad scen i Arkivet', true, null]);
  assert.deepEqual([of('gammal').archived, Boolean(of('gammal').remove), of('gammal').blocked], [true, true, null], 'det arkiverade bordet går med sin sparade scen');
  assert.equal(of('bordA2').remove, null);
  assert.match(of('bordA2').blocked, /^Kan inte tas bort: den sparade scenen Standard \(Vera\)\. Den sparade scenen är ensam om Standardbordets uppmätta plats/);
  assert.deepEqual(unusedLibrary(value).filter(row => ['gammal', 'eget-bord', 'bordA2'].includes(row.key)).map(row => row.key).sort(), ['eget-bord', 'gammal']);
});

test('nekar raderingen med ett materialstopp säger dialogen samma sak som kontrollen, inte att något ändrats', async () => {
  for (const [code, text] of [['studio_material_published', /^Ett publicerat spelbord använder materialet\. Byt det med Ersätt först\.$/],
    ['studio_material_in_archived_scene', /^En sparad scen i Arkivet kan inte släppa materialet\.$/]]) {
    const client = createDeletionClient({ fetchImpl: async () => ({ ok: false, status: 409, json: async () => ({ error: code, code }) }) });
    await assert.rejects(client.check('material', entry('x').target), error => error.code === code && text.test(error.message));
  }
});

// En regel för när Ta bort visas (granskningens fynd 4): katalogens listor kommer ur samma funktion som serverns kontroll.
test('kortet följer serverns regel: bolagets och spelbordets val, händelseklipp, andra spel än blackjack och ett pausat spelbord med inställningar', () => {
  const lane = { id: 'scen', layers: { background: { enabled: true, default: 'hall', allowed: ['hall', 'film', 'eget', 'regel'] }, table: { enabled: false, default: 'bordA', allowed: ['bordA', 'svart'] } },
    composition: { details: [{ kind: 'sko', assetId: 'sko' }] }, backgroundPlayback: { rules: [{ assetId: 'regel' }] } };
  const presentation = { lanes: [lane] }, room = { id: 'r1', presentationLaneId: 'scen' };
  const use = (branding, value = room) => { const { carries, shows } = roomMaterialUse({ branding }, presentation, value); return [[...carries].sort(), [...shows].sort()]; };
  assert.deepEqual(use({}), [['bordA', 'eget', 'film', 'hall', 'regel', 'sko', 'svart'], ['hall', 'regel', 'sko']], 'förval, händelseklipp och detalj visas; ett tillåtet val och ett avslaget lager gör det inte');
  assert.deepEqual(use({ background: 'film' })[1], ['film', 'hall', 'regel', 'sko'], 'bolagets eget val');
  assert.deepEqual(use({ roomOverrides: { r1: { background: 'eget' } } })[1], ['eget', 'hall', 'regel', 'sko'], 'spelbordets eget val');
  assert.deepEqual(use({ roomOverrides: { r2: { background: 'eget' } } })[1], ['hall', 'regel', 'sko'], 'ett annat spelbords val');
  assert.deepEqual(use({}, { ...room, game: 'roulette' })[1], use({})[0], 'ett annat spel visar allt scenen har');
  const lists = roomMaterialLists({ branding: { roomGameConfigVersions: { r1: 'room-config-x' } } }, presentation, room, { paused: true });
  assert.deepEqual([lists.shownMaterials, lists.pausedMaterials], [['hall', 'regel', 'sko'], ['bordA', 'eget', 'film', 'hall', 'regel', 'sko', 'svart']]);
  assert.deepEqual(roomMaterialLists({ branding: {} }, presentation, room, { paused: true }).pausedMaterials, [], 'utan publicerade inställningar håller pausen inget');
  assert.deepEqual(roomMaterialLists({ branding: { roomGameConfigVersions: { r1: 'room-config-x' } } }, presentation, room, { paused: true, companyActive: false }).pausedMaterials, [],
    'ett stängt bolag publiceras inte om');
  // Galleriet läser listorna: det som visas kräver Ersätt, ett pausat spelbord med inställningar kräver att det öppnas eller tas bort.
  const paused = { id: 'r4', name: 'Bord 4', compositionId: 'astrid-svart', state: 'pending', published: true, shownMaterials: ['pano'], pausedMaterials: ['pano', 'svart'] };
  const value = galleryModel({ project, states, rooms: [...rooms, paused] }), of = key => value.items.find(row => row.key === key);
  assert.equal(of('svart').blocked, 'Spelbordet Bord 4 är pausat med publicerade spelinställningar. Öppna eller ta bort det först.');
  assert.equal(of('svart').remove, null);
  assert.equal(of('pano').blocked, 'Visas på spelbordet Bord 4. Ersätt den först.', 'det som visas säger Ersätt först');
  assert.equal(of('film').blocked, null);
});

test('lobbymedia vars dealer inte finns märks så, och en dealer i den gamla papperskorgen håller sin lobbybild', () => {
  const value = model(), of = key => value.items.find(row => row.key === key);
  assert.deepEqual([of('old').where, of('old').badges.map(row => row.label), Boolean(of('old').remove)], ['Dealern finns inte', ['Dealern finns inte'], true]);
  assert.deepEqual([of('still').where, of('still').badges], ['Admins bibliotek', []]);
  const trashed = galleryModel({ project: { ...project, dealerTrash: [{ dealer: { id: 'marta', label: 'Märta', lobby: { still: 'old' } } }] }, states, rooms });
  const old = trashed.items.find(row => row.key === 'old');
  assert.deepEqual([old.blocked, old.remove, old.uses], ['Kan inte tas bort medan dealern visar den i lobbyn.', null, 'Visas i lobbyn för Märta']);
});

// Dealerns egna svar (lib/dealers/dealer-studio-service.mjs materialRemovalCheck och dealer-remains.mjs orphanProfilePlan).
function forgeServer() {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body), parts = url.replace('/admin-app/api/forge/', '').split('/'), dealerId = parts[0];
    calls.push({ url, body });
    const material = parts[2] === 'materials', id = material ? parts[3] : null, check = parts.at(-1) === 'delete-check';
    const held = id === 'm-bordA';
    const value = check ? material
      ? { material: { id, label: id, role: 'table' }, archive: [], token: (held ? 'e' : 'd').repeat(64),
        requires: held ? [{ code: 'material_holds_placement', text: 'Materialet är ensamt om Standardbordets uppmätta plats, som nya scener behöver.' }] : [] }
      : { dealerId, revision: 3, materials: 2, versions: 1, requires: [], archive: [], token: 'f'.repeat(64) }
      : { removed: material ? id : dealerId };
    return { ok: true, status: 200, json: async () => value };
  };
  return { calls, client: createDeletionClient({ fetchImpl }) };
}

test('Ta bort allt som inte används tar också dealernas sparade material och det som är sparat för borttagna dealers, och säger vad som blir kvar och varför', async () => {
  const value = galleryModel({ project, states, rooms, orphans: [{ dealerId: 'ghost', revision: 3, materials: 2, versions: 1 }] });
  const ghost = value.items.find(row => row.key === 'forge:ghost');
  assert.deepEqual([ghost.section, ghost.where, ghost.size, Boolean(ghost.profileRemove)], ['utan-dealer', 'Dealern finns inte', '2 dealermaterial · 1 sparad scen', true]);
  assert.equal(galleryView(value, galleryFilter('oanvant')).at(-1).label, 'Sparat för borttagna dealers');
  const entries = unusedEntries(value.items, 'rev-1');
  assert.deepEqual(entries.filter(row => row.kind !== 'material').map(row => [row.kind, row.key]),
    [['dealer-material', 'robot:m-bordA'], ['dealer-material', 'robot:m-svart'], ['dealer-profile', 'forge:ghost']]);
  assert.equal(entries.findIndex(row => row.kind !== 'material'), entries.filter(row => row.kind === 'material').length, 'biblioteket först');
  const { calls, client } = forgeServer(), dealer = entries.filter(row => row.kind !== 'material');
  const rows = await checkMaterials(client, dealer), view = bulkRemovalView(rows);
  assert.deepEqual(calls.map(call => call.url), ['/admin-app/api/forge/robot/studio/materials/m-bordA/delete-check', '/admin-app/api/forge/robot/studio/materials/m-svart/delete-check',
    '/admin-app/api/forge/ghost/studio/profile/delete-check']);
  assert.equal(view.summary, '2 filer av 3 kan tas bort. De andra står kvar.');
  assert.deepEqual(view.stopped, [{ name: 'Bord A (sparad hos Orbit)', text: 'Materialet är ensamt om Standardbordets uppmätta plats, som nya scener behöver.' }]);
  assert.deepEqual(view.sections.map(section => [section.label, section.items]), [['Sparat hos dealern', ['2 dealermaterial', '1 sparad scen']]]);
  calls.length = 0;
  const outcome = await removeMaterials(client, view.ready, { readRevision: async () => 'rev-2' });
  assert.deepEqual(calls.map(call => [call.url.replace('/admin-app/api/forge/', ''), call.body]), [['robot/studio/materials/m-svart/delete', { token: 'd'.repeat(64) }],
    ['ghost/studio/profile/delete-check', {}], ['ghost/studio/profile/delete', { token: 'f'.repeat(64) }]]);
  assert.deepEqual(outcome.removed.map(row => row.name), ['Svarta bordet (sparad hos Orbit)', 'Sparat för ghost (dealern finns inte)']);
  assert.equal(bulkRemovalNotice(outcome), '2 filer har tagits bort.');
});

// Granskningen av radering del 2: ett eget bord i biblioteket tar med sig dealermaterialet som bara bär dess plats
// (affects.archive med materialId). Samma dealermaterial står också i Ta bort allt; det är då redan borta och får inte
// stoppa resten med "Materialet finns inte längre".
test('Ta bort allt: ett dealermaterial som ett borttaget bord redan tog med sig räknas som borttaget, och resten fortsätter', async () => {
  const calls = [];
  const fetchImpl = async (url, init) => {
    const body = JSON.parse(init.body);
    calls.push(url.replace(/^\/admin-app\/api\//, ''));
    if (url.endsWith('layer-assets/delete-check')) return { ok: true, status: 200, json: async () => checkReply(body, { affects: { ...checkReply(body).affects,
      archive: [{ dealerId: 'robot', dealerName: 'Orbit', revision: 3, versionId: null, materialId: 'm-svart', name: 'Svarta bordet', action: 'remove' }] } }) };
    if (url.endsWith('layer-assets/delete')) return { ok: true, status: 200, json: async () => ({ deleted: true, id: body.id }) };
    if (url.includes('/materials/m-svart/')) return { ok: false, status: 404, json: async () => ({ error: 'studio_forge_material_missing', message: 'Materialet finns inte längre.' }) };
    const check = url.endsWith('/delete-check');
    return { ok: true, status: 200, json: async () => check ? { dealerId: 'ghost', revision: 3, materials: 1, versions: 0, requires: [], archive: [], token: 'f'.repeat(64) } : { removed: 'ghost' } };
  };
  const client = createDeletionClient({ fetchImpl });
  const shown = [entry('svart', 'Svarta bordet'),
    { key: 'robot:m-svart', name: 'Svarta bordet (sparad hos Orbit)', kind: 'dealer-material', target: { dealerId: 'robot', materialId: 'm-svart' } },
    { key: 'forge:ghost', name: 'Sparat för ghost (dealern finns inte)', kind: 'dealer-profile', target: { dealerId: 'ghost' } }];
  // Kontrollen före Bekräfta: dealermaterialet finns ännu och är godkänt.
  const rows = shown.map(row => ({ ...row, error: '', check: row.kind === 'dealer-material'
    ? { kind: 'dealer-material', id: 'm-svart', name: 'Svarta bordet', allowed: true, requires: [], keeps: [], token: 'd'.repeat(64), affects: { archive: [] } } : null }));
  rows[0].check = await client.check('material', rows[0].target);
  rows[2].check = await client.check('dealer-profile', rows[2].target);
  calls.length = 0;
  const outcome = await removeMaterials(client, rows, { readRevision: async () => 'rev-2' });
  assert.deepEqual(calls, ['layer-assets/delete', 'forge/ghost/studio/profile/delete-check', 'forge/ghost/studio/profile/delete'], 'dealermaterialet prövas inte igen');
  assert.deepEqual([outcome.removed.map(row => row.name), outcome.stopped], [shown.map(row => row.name), null]);
  assert.equal(bulkRemovalNotice(outcome), '3 filer har tagits bort.');
});
