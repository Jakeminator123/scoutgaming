// Dealerns sidor i nya Admin: adresserna och flikarna.
import { ADMIN_BASE } from './admin-menu.mjs';
import { INHERITED_FILM_BANK_ID, filmBankLabel } from '../../../../packages/presentation/contracts/filmed-profiles/registry.mjs';
import { inheritsStandardLandings } from '../../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';

const dealerPath = id => `/dealers/${encodeURIComponent(id)}`;
export const DEALERS_HREF = `${ADMIN_BASE}/dealers`;
export const SCENES_HREF = `${ADMIN_BASE}/scenes`;
export const dealerHref = id => `${ADMIN_BASE}${dealerPath(id)}`;
export const dealerVoiceHref = id => `${dealerHref(id)}/rost`;

export const dealerTabs = (id, current) => [
  { id: 'klipp', label: 'Klipp', href: dealerHref(id) },
  { id: 'rost', label: 'Röst och persona', href: dealerVoiceHref(id) },
  { id: 'scener', label: 'Scener', href: SCENES_HREF },
  { id: 'anvands', label: 'Används av', href: `${dealerHref(id)}/anvands` },
].map(tab => ({ ...tab, current: tab.id === current }));

/** Talverktygen flyttas inte medan talet är pausat. De visas utan funktion (Jakobs beslut 6 november). */
export const pausedSpeechTools = Object.freeze([
  { id: 'taldrift', title: 'Taldrift', text: 'Talets GPU-läge' },
  { id: 'svarsbibliotek', title: 'Svarsbibliotek', text: 'Dealerns inspelade svar i kategorier' },
  { id: 'dialogtest', title: 'Dialogtest', text: 'Chatta med dealern' },
]);

/** Dealern saknar egna landningar och får reserven tyst i spelet: sidan säger det. Annars null. */
export function dealerLandingsNote(project, dealerId) {
  return inheritsStandardLandings(dealerId, { project }) ? `Ärver ${filmBankLabel(INHERITED_FILM_BANK_ID)} (PAOW): dealern har inga egna landningar.` : null;
}

/** Raden under dealerns namn: vilka bolag, hur många spelbord och scener. */
export function dealerIntro({ operators, rooms, scenes }) {
  const used = operators.length ? `Används av ${operators.map(row => row.name).join(', ')}` : 'Inget bolag använder dealern';
  return `${used} · ${rooms} spelbord · ${scenes === 1 ? '1 scen' : `${scenes} scener`}`;
}

/**
 * Prova talet: the open blackjack table the trial speaks at (its published idle clip and persona), or null when the
 * dealer has no moving speech in this environment or no open published table. The engine checks the table again.
 */
export function speechTrialRoom(catalog, dealerId) {
  if (!catalog?.movingSpeech?.dealerIds?.includes(dealerId)) return null;
  const operators = catalog.administration?.operators ?? [];
  for (const room of catalog.administration?.rooms ?? []) {
    const operator = operators.find(row => row.id === room.operatorId);
    if (room.game === 'blackjack' && room.published && room.playable && !room.settingsMissing && room.state === 'live'
      && room.dealerIds.includes(dealerId) && operator?.slug && operator.status === 'active') return { operatorSlug: operator.slug, roomId: room.id, name: room.name };
  }
  return null;
}
