// Materialgalleriet i Admin (Jakob 7 november 2026): allt material i biblioteket på en sida, med vad det är, var det
// används, versionerna av samma sak bredvid varandra och Ta bort på varje kort. Inga anrop här: sidan läser projektet,
// dealernas sparade material och spelborden, och funktionerna nedan gör korten. Orden följer ordlistan
// (docs/TERMINOLOGI.md): inga V-märken, inga versionsnummer i namnen och "Följer standarden" används inte för material.
import { SCENE_STANDARD, backgroundFitsBand } from '../../../../packages/presentation/contracts/scene-standard.mjs';
import { TABLE_STANDARD } from '../../../../packages/presentation/contracts/table-standard.mjs';
import { INHERITED_FILM_BANK_ID, STANDARD_FILM_BANK_ID, filmBankLabel, registeredTableStandard } from '../../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import { filmBankFor } from '../../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';
import { detailAssetIds } from '../../../../packages/presentation/contracts/scene-details.mjs';
import { backgroundExperienceAssetIds } from '../../../../packages/presentation/contracts/background-experience.mjs';
import { lobbyMediaAssetIds } from '../../../../packages/presentation/contracts/lobby-media.mjs';
import { archiveMaterialUses, refersTo } from '../../lib/dealers/dealer-archive.mjs';
import { ADMIN_BASE } from './admin-menu.mjs';
import { byName, displayName, isImage, layerAssetImage, studioPath } from './admin-list-view.mjs';

/** Filtren. `upload` är rollen sidan laddar upp i filtret; stolar och lobbymedia laddas inte upp här. */
export const GALLERY_FILTERS = Object.freeze([
  { id: 'alla', label: 'Allt', none: 'Inget material än', first: 'Välj Bakgrunder, Bord eller Detaljer för att ladda upp.' },
  { id: 'bakgrund', label: 'Bakgrunder', upload: 'background', none: 'Inga bakgrunder än', first: 'Ladda upp den första.' },
  { id: 'bord', label: 'Bord', upload: 'table', none: 'Inga bord än', first: 'Ladda upp det första.' },
  { id: 'stol', label: 'Stolar', none: 'Inga stolar', first: 'En scen har ingen stol.' },
  { id: 'detaljer', label: 'Detaljer', upload: 'detail', none: 'Inga detaljer än', first: 'Ladda upp den första.' },
  { id: 'lobby', label: 'Lobbymedia', none: 'Ingen lobbymedia', first: 'Lobbybilden och lobbyloopen görs automatiskt ur dealerns film.' },
  { id: 'oanvant', label: 'Används inte', none: 'Allt används', first: 'Inget material står oanvänt just nu.' },
  { id: 'standarder', label: 'Standarder' },
].map(Object.freeze));
/**
 * Stolar laddas inte upp: en scen byggs av dealer, bakgrund, bord och detaljer, och de stolar som finns är sparade hos
 * dealerna från gamla Dealer Studio. Filtret står kvar så att de syns.
 */
export const CHAIR_NOTE = 'Stolar laddas inte upp. En scen har dealer, bakgrund, bord och detaljer, ingen stol. Stolarna här är sparade hos dealerna.';
// Delarna: en per sort, och sist rader i forge_dealers vars dealer inte finns längre (ingen egen filterknapp).
const ROLE_SECTIONS = Object.freeze(['bakgrund', 'bord', 'stol', 'detaljer', 'lobby']);
const SECTIONS = Object.freeze([...ROLE_SECTIONS, 'utan-dealer']);
const SECTION_LABELS = Object.freeze({ 'utan-dealer': 'Sparat för borttagna dealers' });
const sectionLabel = id => SECTION_LABELS[id] ?? GALLERY_FILTERS.find(row => row.id === id).label;
const ROLE_SECTION = Object.freeze({ background: 'bakgrund', 'background-audio': 'bakgrund', table: 'bord', chair: 'stol', detail: 'detaljer', portrait: 'lobby', illustration: 'lobby' });

/** Filtret i adressen; okänt eller saknat värde ger Allt. Gamla Admins ord leder till sitt filter. */
export function galleryFilter(value) {
  const id = Array.isArray(value) ? value[0] : value;
  return GALLERY_FILTERS.find(row => row.id === ({ bordsgrafik: 'bord', bakgrunder: 'bakgrund' }[id] ?? id)) ?? GALLERY_FILTERS[0];
}
export const galleryFilterHref = filter => `${ADMIN_BASE}/material${filter.id === 'alla' ? '' : `?filter=${filter.id}`}`;

/** Namnet utan teknisk märkning: parentesen sist ("(V3, placering)"), V2/V3 och versionsnummer som "v1" (ordlistan: ett namn per sak). */
export const galleryName = label => displayName(String(label ?? '').replace(/\s*\([^)]*\)?\s*$/, '').replace(/(^|[\s·])v\d+(?=$|[\s·])/gi, '$1'), 'Namnlöst material');

// Hur materialet gjordes, ur V3-manifestets recept (provenance.recipeId). Okänt recept säger bara vägen in.
const MADE = Object.freeze([[/^miljo-v6-/, 'Målad på bord A'], [/^(?:miljo-v5-|three-render)/, 'Renderad i 3D'], [/^scoutgaming-ai-/, 'Gjord med AI']]);
export const madeText = (recipeId, fallback) => MADE.find(([pattern]) => pattern.test(String(recipeId ?? '')))?.[1] ?? fallback;

const STANDARD_TABLE_SHA = registeredTableStandard(STANDARD_FILM_BANK_ID)?.tableSha256 ?? null;
const TABLE_SIZE = TABLE_STANDARD.table, BAND = SCENE_STANDARD.frame.band, FRAME = SCENE_STANDARD.frame;
export const size = (width, height) => `${width} × ${height}`;
const plural = (count, one, many) => `${count} ${count === 1 ? one : many}`;
const listed = parts => parts.length > 1 ? `${parts.slice(0, -1).join(', ')} och ${parts.at(-1)}` : parts[0] ?? '';
const few = (names, max = 3) => names.length > max ? `${names.slice(0, max).join(', ')} och ${names.length - max} till` : listed(names);
const panorama = row => isImage(row) && row.width / row.height > 16 / 9 + .01;

/** Vad filen är, i ett ord. */
export function kindLabel(row) {
  if (row.role === 'background') return !isImage(row) ? 'Film' : panorama(row) ? 'Panorama' : 'Bakgrund';
  if (row.role === 'portrait') return isImage(row) ? 'Lobbybild' : 'Lobbyloop';
  return { 'background-audio': 'Bakgrundsljud', table: 'Bord', chair: 'Stol', detail: 'Detalj', illustration: 'Lobbybild' }[row.role] ?? 'Material';
}
const measure = row => row.role === 'background-audio' ? `${Math.round((row.audio?.durationMs ?? 0) / 1000)} s` : size(row.width, row.height);

/** Allt en scen pekar på: bakgrund och bord (valt och tillåtna), bordens placering, detaljer, lobbybild och rörelseklipp. */
export function sceneMaterialIds(lane) {
  const layers = lane?.layers ?? {}, of = layer => [layer?.default, ...(layer?.allowed ?? [])];
  return new Set([...of(layers.background), ...of(layers.table), ...(lane?.composition?.blackjackTables ?? []).map(row => row.tableId),
    ...detailAssetIds(lane?.composition), lane?.illustration, ...backgroundExperienceAssetIds(lane?.backgroundExperience)].filter(id => typeof id === 'string'));
}

/**
 * Bordets två tillstånd (Jakob 7 november): Standardbord är exakt bord A (filmbankens sha256), allt annat är Eget bord,
 * och måtten står som en egen rad. En bakgrund som är mindre än spelbilden (1920 × 1080) märks För liten.
 */
export function standardState(row) {
  if (row.role === 'table') {
    const standard = Boolean(STANDARD_TABLE_SHA) && row.sha256 === STANDARD_TABLE_SHA;
    const fits = isImage(row) && row.width === TABLE_SIZE.width && row.height === TABLE_SIZE.height;
    return { badges: [standard ? { label: 'Standardbord', tone: 'ok' } : { label: 'Eget bord', tone: '' }, ...(fits ? [] : [{ label: 'Fel mått', tone: 'warn' }])],
      line: standard ? null : fits ? `Rätt mått ${size(TABLE_SIZE.width, TABLE_SIZE.height)}` : `Fel mått: ska vara ${size(TABLE_SIZE.width, TABLE_SIZE.height)}`, deviation: !fits ? 'fel mått' : null };
  }
  if (row.role === 'background' && isImage(row) && !backgroundFitsBand(row))
    return { badges: [{ label: 'För liten', tone: 'warn' }], line: `För liten: minst ${size(BAND.width, BAND.height)}`, deviation: 'för liten' };
  return { badges: [], line: null, deviation: null };
}

/** Den mätta placeringen i ett bords V3-manifest, per filmbank: "Mätt för Standard 2" eller "Förslag för Standard". */
const placementText = manifest => (manifest?.placements ?? []).map(row => `${row.method === 'uppmätt' ? 'Mätt' : 'Förslag'} för ${filmBankLabel(row.filmBank)}`).join(' · ') || null;

/** Kortstorlek finns genom en sparad scen som använder filen; annars originalet. */
function measuredImage(row, dealerId, uses) {
  if (!isImage(row)) return null;
  return studioPath(uses[0] ? `/api/forge/${encodeURIComponent(dealerId)}/studio/${encodeURIComponent(uses[0].id)}/${row.role}/preview`
    : `/api/forge/${encodeURIComponent(dealerId)}/studio/materials/${encodeURIComponent(row.id)}`);
}

const usesText = ({ scenes, tables, dealers, archive }) => {
  if (dealers.length) return `Visas i lobbyn för ${listed(dealers)}`;
  if (scenes.length) return `Används i ${plural(scenes.length, 'scen', 'scener')}${tables.length ? ` · Spelbord: ${few(tables)}` : ''}`;
  if (archive) return `Används i ${plural(archive, 'sparad scen', 'sparade scener')} i Arkivet`;
  return 'Används inte';
};
/**
 * Sparade scener (Arkivet) som pekar på en fil i biblioteket, med serverns regel (archiveMaterialUses i dealer-archive.mjs):
 * filens exakta id eller sökväg någonstans i scenen. `blocked` säger varför servern spärrar Ta bort, till exempel en sparad
 * scen som är ensam om Standardbordets uppmätta plats och inte kan släppa bordet.
 */
function archiveUses({ states, dealers, project, administration }) {
  const profiles = states.map(state => ({ dealerId: state.dealer.id, revision: null, profile: { studioVersions: state.versions ?? [], studioMaterials: state.materials ?? [] } }));
  return asset => {
    const found = archiveMaterialUses({ profiles, dealers, asset, project, administration }), stop = found.find(row => row.action === 'blocked');
    return { count: found.filter(row => row.versionId).length,
      blocked: stop ? `Kan inte tas bort: ${stop.versionId ? `den sparade scenen ${stop.name} (${stop.dealerName})` : stop.dealerName}. ${stop.text}` : null };
  };
}

/**
 * Det som stoppar Ta bort på en biblioteksfil, i serverns ordning (lib/layer-asset-deletion.mjs materialRequires) och
 * med serverns regel för spelborden: katalogen ger varje publicerat spelbord `shownMaterials` och `pausedMaterials`
 * (lib/material-shown.mjs). En dealer som visar filen i lobbyn, ett publicerat spelbord som visar den (bolagets eller
 * spelbordets val, scenens förval, ett händelseklipp, lobbybild, detalj, rörelse, eller allt i ett annat spel än
 * blackjack) och ett pausat spelbord med publicerade spelinställningar vars scen har den. Ett tillåtet val som inget
 * visar stoppar inte: Ta bort släpper det ur scenerna och publicerar om bolagen. Det som bara servern kan pröva (att
 * ett spelbords inställningar kan byggas om) säger dialogen.
 */
function removalBlock({ id, lobbyDealers, rooms, archiveBlocked }) {
  if (lobbyDealers.length) return 'Kan inte tas bort medan dealern visar den i lobbyn.';
  const shown = rooms.filter(room => room.published && (room.shownMaterials ?? []).includes(id)).map(room => room.name);
  if (shown.length) return `Visas på ${shown.length > 2 ? plural(shown.length, 'publicerat spelbord', 'publicerade spelbord') : `${shown.length === 1 ? 'spelbordet' : 'spelborden'} ${listed(shown)}`}. Ersätt den först.`;
  const paused = rooms.filter(room => room.published && (room.pausedMaterials ?? []).includes(id)).map(room => room.name);
  if (paused.length) return `${paused.length === 1 ? 'Spelbordet' : 'Spelborden'} ${few(paused)} är ${paused.length === 1 ? 'pausat' : 'pausade'} med publicerade spelinställningar. Öppna eller ta bort ${paused.length === 1 ? 'det' : 'dem'} först.`;
  return archiveBlocked;
}

/**
 * Hela galleriets innehåll. `rooms` är katalogens (readAdminCatalog): ett spelbord visar en scen (`compositionId`), och
 * ett publicerat spelbord säger vilka material det visar och håller (removalBlock ovan). Det som visas på ett publicerat
 * spelbord kan inte tas bort här utan att det först ersätts: spelbordet skulle annars tappa det i tysthet.
 */
export function galleryModel({ project, states = [], rooms = [], administration = { rooms }, orphans = [] }) {
  const assets = project.layerAssets ?? [], lanes = project.lanes ?? [], dealers = project.dealers ?? [];
  const archiveOf = archiveUses({ states, dealers, project, administration });
  const sceneIds = new Map(lanes.map(lane => [lane.id, sceneMaterialIds(lane)]));
  const motion = new Map(), attached = new Set();
  for (const lane of lanes) {
    const experience = lane.backgroundExperience;
    if (!experience) continue;
    const clips = motion.get(experience.backgroundId) ?? new Set();
    for (const row of experience.media ?? []) { clips.add(row.assetId); attached.add(row.assetId); }
    motion.set(experience.backgroundId, clips);
  }
  const open = rooms.filter(room => room.state !== 'archived');
  const lobby = new Map();
  // Också en dealer i den gamla papperskorgen visar sin lobbybild tills den tas bort (då följer lobbymedian med).
  for (const dealer of [...dealers, ...(project.dealerTrash ?? []).map(entry => entry.dealer).filter(Boolean)])
    for (const id of lobbyMediaAssetIds(dealer.lobby)) lobby.set(id, [...(lobby.get(id) ?? []), dealer.label ?? dealer.id]);
  // Ett recept ur ett dealermaterial med samma bytes säger hur biblioteksfilen gjordes (Svarta bordet: Målad på bord A).
  const recipes = new Map();
  for (const state of states) for (const row of state.materials ?? []) if (row.manifest?.provenance?.recipeId && !recipes.has(row.sha256)) recipes.set(row.sha256, row.manifest.provenance.recipeId);

  // Ett rörelseklipp är inget eget kort: det räknas på sin bakgrund ("4 rörelseklipp").
  const library = assets.filter(row => ROLE_SECTION[row.role] && !(attached.has(row.id) && isClipOnly(lanes, row.id)))
    .map(row => {
      const scenes = lanes.filter(lane => sceneIds.get(lane.id).has(row.id)), tables = open.filter(room => scenes.some(lane => lane.id === room.compositionId)).map(room => room.name);
      const shownBy = lobby.get(row.id) ?? [];
      const state = standardState(row), name = galleryName(row.label), clips = motion.get(row.id)?.size ?? 0, archive = archiveOf(row);
      const blocked = removalBlock({ id: row.id, lobbyDealers: shownBy, rooms, archiveBlocked: archive.blocked });
      // Lobbymedia som ingen dealer visar, och vars namn ("<Dealer> · lobbybild") inte är en dealer i projektet: dealern finns inte.
      const orphanLobby = row.role === 'portrait' && !shownBy.length && !dealers.some(dealer => (dealer.label ?? dealer.id) === String(row.label ?? '').split(' · ')[0]);
      // Sparade scener i Arkivet räknas inte som användning: de tas bort med filen, och dialogen säger det.
      const uses = { scenes: scenes.map(lane => displayName(lane.label, lane.id)), tables, dealers: shownBy, archive: archive.count };
      return { key: row.id, source: 'library', role: row.role, section: ROLE_SECTION[row.role], kind: kindLabel(row), name, sha256: row.sha256,
        image: isImage(row) ? layerAssetImage(row.id) : null, size: measure(row), made: shownBy.length || row.role === 'portrait' ? 'Gjord ur dealerns film' : madeText(recipes.get(row.sha256), 'Uppladdad'),
        where: orphanLobby ? 'Dealern finns inte' : 'Admins bibliotek', ...uses, uses: usesText(uses), used: Boolean(scenes.length || shownBy.length), sceneCount: scenes.length,
        motion: clips, badges: [...state.badges, ...(orphanLobby ? [{ label: 'Dealern finns inte', tone: '' }] : [])], line: state.line, deviation: state.deviation, blocked, dealer: null, archived: false, dealerRemove: null,
        remove: blocked ? null : { id: row.id, pathname: row.pathname, sha256: row.sha256, size: row.size },
        replace: ['background', 'table'].includes(row.role) ? { id: row.id, name, role: row.role } : null };
    });
  // Arkiverat material (det som ersatts eller lagts undan, till exempel en dealers tidigare lobbybild) ligger kvar tills det
  // tas bort. Inget val visar det längre (Jakob 7 november 2026); bara en sparad scen som inte kan släppa filen spärrar.
  const archivedFiles = (project.layerAssetTrash ?? []).map(entry => entry.asset).filter(row => row && ROLE_SECTION[row.role]).map(row => {
    const archive = archiveOf(row), uses = { scenes: [], tables: [], dealers: [], archive: archive.count }, name = galleryName(row.label);
    return { key: row.id, source: 'library', role: row.role, section: ROLE_SECTION[row.role], kind: kindLabel(row), name, sha256: row.sha256,
      image: isImage(row) ? layerAssetImage(row.id) : null, size: measure(row), made: row.role === 'portrait' ? 'Gjord ur dealerns film' : madeText(recipes.get(row.sha256), 'Uppladdad'),
      where: 'Arkiverad', ...uses, uses: uses.archive ? usesText(uses) : 'Arkiverad, används inte', used: false, sceneCount: 0, motion: 0,
      badges: [{ label: 'Arkiverad', tone: '' }], line: null, deviation: null, blocked: archive.blocked, dealer: null, archived: true, dealerRemove: null,
      remove: archive.blocked ? null : { id: row.id, pathname: row.pathname, sha256: row.sha256, size: row.size }, replace: null };
  });
  const measured = states.flatMap(state => (state.materials ?? []).filter(row => row.kind === 'studio-material' && ROLE_SECTION[row.role]).map(row => {
    const archive = (state.versions ?? []).filter(version => version[row.role]?.id === row.id);
    const standard = standardState(row), uses = { scenes: [], tables: [], dealers: [], archive: (state.versions ?? []).filter(version => refersTo(version, row)).length };
    return { key: `${state.dealer.id}:${row.id}`, source: 'dealer', role: row.role, section: ROLE_SECTION[row.role], kind: kindLabel(row), name: galleryName(row.label), sha256: row.sha256,
      image: measuredImage(row, state.dealer.id, archive), size: measure(row), made: madeText(row.manifest?.provenance?.recipeId, 'Ur gamla Dealer Studio'),
      where: `Sparad hos ${state.dealer.label}`, placement: placementText(row.manifest), ...uses, uses: usesText(uses), used: false, sceneCount: 0, motion: 0,
      badges: standard.badges, line: standard.line, deviation: standard.deviation, dealer: state.dealer.label, archived: false,
      // Ta bort går via dealerns adress (POST /api/forge/<dealer>/studio/materials/<id>/delete-check); sparade scener följer med.
      blocked: null, remove: null, dealerRemove: { dealerId: state.dealer.id, materialId: row.id }, replace: null };
  }));
  // En rad i forge_dealers vars dealer inte finns (dealers/dealer-remains.mjs): ett kort, och Ta bort tömmer raden.
  const leftovers = orphans.map(row => ({ key: `forge:${row.dealerId}`, source: 'dealer', role: 'profile', section: 'utan-dealer', kind: 'Sparat för en dealer',
    name: row.dealerId, sha256: `forge:${row.dealerId}`, image: null, size: [plural(row.materials, 'dealermaterial', 'dealermaterial'), plural(row.versions, 'sparad scen', 'sparade scener')].join(' · '),
    made: 'Ur gamla Dealer Studio', where: 'Dealern finns inte', scenes: [], tables: [], dealers: [], archive: row.versions, uses: 'Dealern finns inte längre', used: false,
    sceneCount: 0, motion: 0, badges: [{ label: 'Dealern finns inte', tone: '' }], line: null, deviation: null, blocked: null, dealer: row.dealerId, archived: false,
    dealerRemove: null, profileRemove: { dealerId: row.dealerId }, remove: null, replace: null }));
  const items = [...library, ...archivedFiles, ...measured, ...leftovers];
  const copies = new Map();
  for (const item of items) copies.set(item.sha256, (copies.get(item.sha256) ?? 0) + 1);
  for (const item of items) item.copies = copies.get(item.sha256);
  return { items, groups: versionGroups(items), standard: standardSummary(assets), deviations: deviations({ items, lanes, assets, dealers, project }),
    banks: filmBanks(project) };
}
// Ett rörelseklipp som också är en scens bakgrund (en film i stället för en bild) är ett eget kort.
const isClipOnly = (lanes, id) => !lanes.some(lane => lane.layers?.background?.default === id || lane.layers?.background?.allowed?.includes(id));

/**
 * Versionerna av samma sak: samma roll och samma fil (sha256) eller samma namn. Bord A finns till exempel i biblioteket
 * och hos två dealers. `unused` är biblioteksversionerna som ingen scen eller dealer använder och som går att ta bort;
 * minst en version blir alltid kvar, så "Ta bort de oanvända" tar aldrig bort saken helt.
 */
export function versionGroups(items) {
  const parent = new Map(items.map(item => [item.key, item.key]));
  const find = key => { while (parent.get(key) !== key) key = parent.get(key); return key; };
  const join = (a, b) => parent.set(find(a), find(b));
  const first = new Map();
  for (const item of items) for (const id of [`${item.section}|sha|${item.sha256}`, `${item.section}|name|${item.name.toLowerCase()}`]) {
    if (first.has(id)) join(item.key, first.get(id)); else first.set(id, item.key);
  }
  const groups = new Map();
  for (const item of items) groups.set(find(item.key), [...(groups.get(find(item.key)) ?? []), item]);
  return [...groups.values()].filter(rows => rows.length > 1).map(rows => {
    const sorted = [...rows].sort((a, b) => (a.source === b.source ? 0 : a.source === 'library' ? -1 : 1) || b.sceneCount - a.sceneCount || byName(a, b));
    let unused = sorted.filter(item => item.remove && !item.used);
    if (unused.length === sorted.length) unused = unused.slice(1);
    const keep = sorted.filter(item => !unused.includes(item));
    const name = sorted.find(item => item.source === 'library')?.name ?? sorted[0].name;
    return { key: sorted.map(item => item.key).join('+'), name, section: sorted[0].section, items: sorted, unused, keep, sameFile: new Set(sorted.map(item => item.sha256)).size < sorted.length };
  }).sort(byName);
}

/** Rutan överst: standardbordet, scenramen och filmbanken nya dealers görs av. */
function standardSummary(assets) {
  const table = assets.find(row => row.role === 'table' && row.sha256 === STANDARD_TABLE_SHA);
  return { table: table ? galleryName(table.label) : 'Bord A', tableImage: table ? layerAssetImage(table.id) : null, tableInLibrary: Boolean(table),
    tableSize: size(TABLE_SIZE.width, TABLE_SIZE.height), frame: size(FRAME.width, FRAME.height), band: size(BAND.width, BAND.height), bank: filmBankLabel(STANDARD_FILM_BANK_ID),
    seats: TABLE_STANDARD.seats?.length ?? 7 };
}

/** Det i biblioteket som avviker från standarden, en rubrik per sort. */
function deviations({ items, lanes, assets, dealers, project }) {
  const out = [], add = (label, names) => { const values = [...new Set(names)].sort((a, b) => a.localeCompare(b, 'sv')); if (values.length) out.push({ label, items: values }); };
  add('Bakgrunder som är för små', items.filter(item => item.source === 'library' && item.deviation === 'för liten').map(item => item.name));
  add('Bord med fel mått', items.filter(item => item.role === 'table' && item.deviation === 'fel mått').map(item => item.dealer ? `${item.name} (${item.dealer})` : item.name));
  add('Scener med eget bord', lanes.filter(lane => {
    const id = lane.layers?.table?.default ?? lane.layers?.table?.allowed?.[0];
    const table = assets.find(row => row.id === id);
    return table && table.sha256 !== STANDARD_TABLE_SHA;
  }).map(lane => displayName(lane.label, lane.id)));
  add('Dealers som inte bygger på Standard 2', dealers.filter(dealer => filmBankFor(dealer.id, { project }) !== STANDARD_FILM_BANK_ID).map(dealer => dealer.label ?? dealer.id));
  if (STANDARD_TABLE_SHA && !assets.some(row => row.sha256 === STANDARD_TABLE_SHA)) out.unshift({ label: 'Standardbordet saknas i biblioteket', items: [] });
  return out;
}

// Filmen bakom varje bank, i ordlistans ord (Standard 2 är Astrid 2.0:s film, Standard är PAOW).
const BANK_TEXT = Object.freeze({ [STANDARD_FILM_BANK_ID]: { film: 'Astrid 2.0', role: 'Filmbanken nya dealers görs av' },
  [INHERITED_FILM_BANK_ID]: { film: 'PAOW', role: 'Reserven för dealers utan egna landningar' } });

/** Filmbankerna och dealerna som använder dem; dealers med egen mätning står för sig. */
export function filmBanks(project) {
  const byBank = new Map([[STANDARD_FILM_BANK_ID, []], [INHERITED_FILM_BANK_ID, []]]), own = [];
  for (const dealer of project.dealers ?? []) {
    const bank = filmBankFor(dealer.id, { project }), name = dealer.label ?? dealer.id;
    if (bank) byBank.set(bank, [...(byBank.get(bank) ?? []), name]); else own.push(name);
  }
  return { banks: [...byBank].map(([id, names]) => ({ id, name: filmBankLabel(id), film: BANK_TEXT[id]?.film ?? null, role: BANK_TEXT[id]?.role ?? 'Filmbank',
    standard: id === STANDARD_FILM_BANK_ID, dealers: names.sort((a, b) => a.localeCompare(b, 'sv')) })), own: own.sort((a, b) => a.localeCompare(b, 'sv')) };
}

/**
 * Det ett filter visar: en del per sort (Allt visar alla), med versionsgrupperna först och övriga kort efter.
 * Ett kort i en grupp står bara i gruppen.
 */
export function galleryView(model, filter) {
  if (filter.id === 'oanvant') return SECTIONS.map(id => ({ id, label: sectionLabel(id), groups: [],
    singles: model.items.filter(item => item.section === id && isUnused(item)).sort((a, b) => (a.source === b.source ? 0 : a.source === 'library' ? -1 : 1) || byName(a, b)) }))
    .filter(section => section.singles.length);
  const ids = filter.id === 'alla' ? SECTIONS : SECTIONS.includes(filter.id) ? [filter.id] : [];
  return ids.map(id => {
    const groups = model.groups.filter(group => group.section === id), grouped = new Set(groups.flatMap(group => group.items.map(item => item.key)));
    const singles = model.items.filter(item => item.section === id && !grouped.has(item.key)).sort((a, b) => (a.source === b.source ? 0 : a.source === 'library' ? -1 : 1) || byName(a, b));
    return { id, label: sectionLabel(id), groups, singles };
  }).filter(section => filter.id !== 'alla' || section.groups.length || section.singles.length);
}

/** Antalet kort per filter, för filterknapparna ("Bord 17"). */
export function filterCounts(model) {
  return Object.fromEntries(ROLE_SECTIONS.map(id => [id, model.items.filter(item => item.section === id).length])
    .concat([['alla', model.items.length], ['oanvant', model.items.filter(isUnused).length]]));
}

/**
 * Används inte: ingen scen, inget spelbord och ingen dealers lobby använder det, och det går att ta bort. Hit hör lösa
 * rörelseklipp, lobbymedia vars dealer är borttagen, arkiverat material, det som bara sparade scener i Arkivet pekar på,
 * dealernas sparade material och det som är sparat för en dealer som inte finns.
 */
export const isUnused = item => !item.used && Boolean(item.remove || item.dealerRemove || item.profileRemove);

/**
 * Ta bort allt som inte används, i den ordning det tas bort: biblioteksfilerna först (de kan ta med sig sparade scener),
 * sedan dealernas sparade material och sist raderna vars dealer inte finns. Varje rad prövas med sin egen kontroll.
 */
export function unusedEntries(items, revision) {
  const loose = items.filter(isUnused);
  return [...loose.filter(item => item.remove).map(item => ({ key: item.key, name: item.name, kind: 'material', target: { ...item.remove, expectedRevision: revision } })),
    ...loose.filter(item => item.dealerRemove).map(item => ({ key: item.key, name: `${item.name} (sparad hos ${item.dealer})`, kind: 'dealer-material', target: { ...item.dealerRemove } })),
    ...loose.filter(item => item.profileRemove).map(item => ({ key: item.key, name: `Sparat för ${item.name} (dealern finns inte)`, kind: 'dealer-profile', target: { ...item.profileRemove } }))];
}
export const unusedLibrary = model => model.items.filter(item => isUnused(item) && item.remove);
