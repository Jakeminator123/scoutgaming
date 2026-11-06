// Dealers i nya Admin: en rad per dealer som inte är arkiverad.
import { byName, layerAssetImage } from './admin-list-view.mjs';
import { oldAdminHref } from './admin-menu.mjs';

const initials = name => name.trim().split(/\s+/).slice(0, 2).map(word => word[0] ?? '').join('').toUpperCase();

/** Lobbybilden om dealern har en som finns kvar i materialbiblioteket. */
function lobbyImage(project, dealerId) {
  const still = project.dealers?.find(row => row.id === dealerId)?.lobby?.still;
  return still && project.layerAssets?.some(asset => asset.id === still && asset.role === 'portrait') ? layerAssetImage(still) : null;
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
    id: dealer.id, name: dealer.name, initials: initials(dealer.name), image: lobbyImage(project, dealer.id),
    tables: tablesLine(open.filter(room => room.dealers.some(row => row.id === dealer.id)).length),
    clips: clipBadge(coverage(dealer.id)), href: oldAdminHref(`/dealers/${encodeURIComponent(dealer.id)}`),
  })).sort(byName);
}
