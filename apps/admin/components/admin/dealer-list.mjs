// Dealers i nya Admin: en rad per dealer som inte är arkiverad.
import { byName, layerAssetImage, studioPath } from './admin-list-view.mjs';
import { LOBBY_LOOP_TYPES, LOBBY_MEDIA_ROLE } from '../../../../packages/presentation/contracts/lobby-media.mjs';
import { dealerHref } from './dealer-page.mjs';

export const initials = name => name.trim().split(/\s+/).slice(0, 2).map(word => word[0] ?? '').join('').toUpperCase();

/** Lobbybilden om dealern har en som finns kvar i materialbiblioteket. */
export function lobbyImage(project, dealerId) {
  const still = project.dealers?.find(row => row.id === dealerId)?.lobby?.still;
  return still && project.layerAssets?.some(asset => asset.id === still && asset.role === 'portrait') ? layerAssetImage(still) : null;
}

/** Lobbyns tysta loop om dealern har en som finns kvar i materialbiblioteket (hela filen; videor har ingen kortbild). */
export function lobbyLoop(project, dealerId) {
  const loop = project.dealers?.find(row => row.id === dealerId)?.lobby?.loop;
  const asset = loop ? project.layerAssets?.find(row => row.id === loop) : null;
  return asset?.role === LOBBY_MEDIA_ROLE && LOBBY_LOOP_TYPES.includes(asset.contentType) ? studioPath(`/api/layer-assets/${encodeURIComponent(loop)}`) : null;
}

const tablesLine = count => count ? `Vid ${count} spelbord` : 'Inget spelbord';

/** Vad täckningen betyder på kortet; utan läst täckning visas inget märke. */
export function clipBadge(coverage) {
  if (!coverage) return null;
  if (coverage.complete) return { label: 'Klipp klara', tone: 'ok' };
  return { label: coverage.anyClip ? 'Klipp saknas' : 'Inga klipp', tone: 'warn' };
}

/** `coverageOf` är dealerCoverage bunden till projekt och klipp, eller null när klippen inte kunde läsas. */
export function dealerRows({ dealers, rooms, project, coverageOf }) {
  const open = rooms.filter(room => room.state !== 'archived');
  const coverage = id => { try { return coverageOf?.(id) ?? null; } catch { return null; } };
  return dealers.filter(dealer => !dealer.archived).map(dealer => ({
    id: dealer.id, name: dealer.name, initials: initials(dealer.name), image: lobbyImage(project, dealer.id), loop: lobbyLoop(project, dealer.id),
    tables: tablesLine(open.filter(room => room.dealers.some(row => row.id === dealer.id)).length),
    clips: clipBadge(coverage(dealer.id)), href: dealerHref(dealer.id),
  })).sort(byName);
}
