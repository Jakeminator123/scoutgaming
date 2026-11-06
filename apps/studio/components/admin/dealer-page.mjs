// Dealerns sidor i nya Admin: adresserna och flikarna. Det som inte flyttats ännu länkar till gamla Admin.
import { ADMIN_BASE, oldAdminHref } from './admin-menu.mjs';

const dealerPath = id => `/dealers/${encodeURIComponent(id)}`;
export const DEALERS_HREF = `${ADMIN_BASE}/dealers`;
export const SCENES_HREF = `${ADMIN_BASE}/scenes`;
export const dealerHref = id => `${ADMIN_BASE}${dealerPath(id)}`;
export const dealerVoiceHref = id => `${dealerHref(id)}/rost`;
/** Inspelat tal och realtidstal ligger kvar i klippkartans talpanel. */
export const dealerSpeechHref = id => `${dealerHref(id)}?flik=tal`;

export const dealerTabs = (id, current) => [
  { id: 'klipp', label: 'Klipp', href: dealerHref(id) },
  { id: 'rost', label: 'Röst och persona', href: dealerVoiceHref(id) },
  { id: 'scener', label: 'Scener ↗', href: oldAdminHref(`${dealerPath(id)}?flik=miljo`) },
  { id: 'anvands', label: 'Används av ↗', href: oldAdminHref(`${dealerPath(id)}?flik=anvands`) },
  { id: 'installningar', label: 'Inställningar ↗', href: oldAdminHref(`${dealerPath(id)}?flik=installningar`) },
].map(tab => ({ ...tab, current: tab.id === current }));

/** Talverktygen flyttas inte medan talet är pausat. De visas utan funktion (Jakobs beslut 6 november). */
export const pausedSpeechTools = Object.freeze([
  { id: 'taldrift', title: 'Taldrift', text: 'Talets GPU-läge' },
  { id: 'svarsbibliotek', title: 'Svarsbibliotek', text: 'Dealerns inspelade svar i kategorier' },
  { id: 'dialogtest', title: 'Dialogtest', text: 'Chatta med dealern' },
]);

/** Raden under dealerns namn: vilka bolag, hur många spelbord och scener. */
export function dealerIntro({ operators, rooms, scenes }) {
  const used = operators.length ? `Används av ${operators.map(row => row.name).join(', ')}` : 'Inget bolag använder dealern';
  return `${used} · ${rooms} spelbord · ${scenes === 1 ? '1 scen' : `${scenes} scener`}`;
}
