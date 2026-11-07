// Material i nya Admin: filtren och korten. Uppmätt material sparas per dealer, äldre ligger i biblioteket.
import { backgroundFollowsStandard, tableFollowsStandard } from '../../../../packages/presentation/contracts/appearance-options.mjs';
import { v3Materials } from '../../client/admin/lib/scenes/v3-environments.mjs';
import { byName, displayName, isImage, layerAssetImage, SMALL_BACKGROUND, studioPath } from './admin-list-view.mjs';
import { ADMIN_BASE } from './admin-menu.mjs';

export const materialFilters = Object.freeze([
  { id: 'bakgrund', label: 'Bakgrund', role: 'background', none: 'Inga bakgrunder än', first: 'Ladda upp den första.' },
  { id: 'bord', label: 'Bord', role: 'table', none: 'Inga bord än', first: 'Ladda upp det första.' },
  { id: 'stol', label: 'Stol', role: 'chair', none: 'Inga stolar', first: 'En scen har ingen stol.' },
  { id: 'detaljer', label: 'Detaljer', role: 'detail', none: 'Inga detaljer än', first: 'Ladda upp den första.' },
]);

/** Filtret i adressen; okänt eller saknat värde ger det första. */
export function materialFilter(value) {
  const id = Array.isArray(value) ? value[0] : value;
  return materialFilters.find(row => row.id === id) ?? materialFilters[0];
}
export const materialFilterHref = filter => `${ADMIN_BASE}/material?filter=${filter.id}`;
/**
 * Det som laddas upp på sidan. Stolar laddas inte upp: en scen byggs av dealer, bakgrund, bord och detaljer, och de
 * stolar som finns hör till äldre scener i Arkivet. Filtret står kvar så att de går att se och ta bort.
 */
export const materialUploadRole = filter => filter.role === 'chair' ? null : filter.role;
export const CHAIR_NOTE = 'Stolar laddas inte upp. En scen har dealer, bakgrund, bord och detaljer, ingen stol. Stolarna här hör till äldre scener i Arkivet.';

/** Kortstorlek finns genom scenen som använder filen; annars originalet, som sidan laddar först när det syns. */
function measuredImage(row) {
  if (!isImage(row)) return null;
  const use = row.uses[0];
  return studioPath(use ? `/api/forge/${encodeURIComponent(row.dealerId)}/studio/${encodeURIComponent(use.id)}/${row.role}/preview` : row.url);
}

/** Materialets namn utan den tekniska märkningen sist i namnet, som "(V3, förlustfri WebP)". */
export const materialName = label => displayName(String(label ?? '').replace(/\s*\([^)]*\)\s*$/, ''), 'Namnlöst material');

/**
 * Standarden för en bakgrund (bild i minst 1920 × 1080: 16:9, 4:3-ramen eller ett panorama, samma regel som scenens märke
 * och spelarens val, appearance-options.mjs) eller ett bord (djupt brett, 2048 × 928); null för stol och detalj, som
 * standarden inte mäter. En för liten bakgrund får samma etikett som i scenens och Sätt vid bords bakgrundsval.
 */
export function materialStandard(row) {
  const check = { background: backgroundFollowsStandard, table: tableFollowsStandard }[row?.role];
  if (!check) return null;
  if (check(row)) return { label: 'Följer standarden', tone: 'ok' };
  if (!isImage(row)) return { label: 'Avviker: video', tone: 'warn' };
  return { label: row.role === 'background' ? SMALL_BACKGROUND : 'Avviker: storleken', tone: 'warn' };
}

/** Rörelseklippen hör till en bakgrund genom scenens rörelse (lane.backgroundExperience): bakgrundens id → klippens id. */
function motionClips(lanes) {
  const byBackground = new Map();
  for (const { backgroundExperience: motion } of lanes) {
    if (!motion) continue;
    const clips = byBackground.get(motion.backgroundId) ?? new Set();
    for (const row of motion.media ?? []) clips.add(row.assetId);
    byBackground.set(motion.backgroundId, clips);
  }
  return byBackground;
}

/**
 * Korten och filmerna utan scen. Ett rörelseklipp är inget eget kort: det räknas på sin bakgrund. En film som en scen har
 * som bakgrund är ett kort, och en film som ingen scen använder hamnar i `loose`. Stolar finns bara som uppmätt material.
 * En bakgrundsbild mindre än spelbilden göms inte: kortets märke (`standard`) säger att den är för liten.
 */
export function materialRows({ filter, states, assets, lanes = [] }) {
  const motion = motionClips(lanes), attached = new Set([...motion.values()].flatMap(clips => [...clips]));
  const chosen = new Set(lanes.flatMap(lane => [lane.layers.background.default, ...lane.layers.background.allowed]));
  // remove är filens identitet som Ta bort skickar till serverns kontroll (client/admin/lib/deletion.mjs).
  // Biblioteket är V2 (Admins material), det uppmätta V3 (dealerns sida).
  const card = row => ({ key: row.id, name: materialName(row.label), dealer: null, measured: false, version: 'v2', standard: materialStandard(row),
    image: isImage(row) ? layerAssetImage(row.id) : null, role: row.role,
    motion: motion.get(row.id)?.size ?? 0, remove: { id: row.id, pathname: row.pathname, sha256: row.sha256, size: row.size } });
  const measured = v3Materials(states, filter.role).map(row => ({ key: `${row.dealerId}:${row.id}`, name: materialName(row.label), dealer: row.dealerLabel,
    measured: true, version: 'v3', standard: materialStandard(row), image: measuredImage(row), motion: 0 })).sort(byName);
  const own = assets.filter(row => row.role === filter.role && !attached.has(row.id)), film = row => !isImage(row) && !chosen.has(row.id);
  return { rows: [...measured, ...own.filter(row => !film(row)).map(card).sort(byName)], loose: own.filter(film).map(card).sort(byName) };
}

/** "4 rörelseklipp" på bakgrundens kort; inget när bakgrunden står still. */
export const motionText = count => count ? `${count} rörelseklipp` : null;

// Gamla val i adressen leder till sidans egen adress (old-links.mjs).
export { movedPage } from './old-links.mjs';
