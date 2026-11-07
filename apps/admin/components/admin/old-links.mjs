import { ADMIN_BASE } from './admin-menu.mjs';

// Gamla Admin valde flik och vy med frågan i adressen (/admin/system?flik=agenter). De sidorna har nu egna adresser.
// Ett gammalt bokmärke, och de pensionerade adresser som kartan i packages/navigation/admin-workspace-routes.mjs
// skickar hit, ska landa rätt. Tom sträng: adressen är redan sidans egen.
const one = value => Array.isArray(value) ? value[0] : value;
const MOVED = Object.freeze({
  system: query => ({ agenter: '/system/agenter', integration: '/system/integration', spelare: '/accounts', personal: '/accounts/personal' })[one(query.flik)] ?? '',
  accounts: query => one(query.flik) === 'personal' ? '/accounts/personal' : '',
  companies: query => one(query.view) === 'create' ? '/companies/new' : '',
  material: query => one(query.filter) === 'bordsgrafik' ? '/material?filter=bord' : '',
});

/**
 * Sidans nya adress för ett gammalt val i frågan, eller tom sträng.
 * @param {'system' | 'accounts' | 'companies' | 'material'} page
 * @param {Record<string, string | string[] | undefined> | undefined} query
 */
export function movedPage(page, query) {
  const target = MOVED[page]?.(query ?? {}) ?? '';
  return target ? ADMIN_BASE + target : '';
}

// Gamla klippkartans val i frågan (?flik=klipp&panel=intake, ?flik=tal, ?tool=import). Klippkartan är borta:
// klippen byts och laddas upp på dealerns sida Klipp, rösten ändras på Röst och persona, klippens användning står
// under Används av.
const DEALER_KEYS = Object.freeze(['flik', 'panel', 'tool', 'verktyg']);
const DEALER_TABS = Object.freeze({ tal: '/rost', installningar: '/anvands' });

/**
 * Dealerns sida för en gammal adress med klippkartans val, eller tom sträng när frågan inte har några.
 * @param {string} id dealerns id
 * @param {Record<string, string | string[] | undefined> | undefined} query
 */
export function movedDealerPage(id, query) {
  if (!DEALER_KEYS.some(key => query?.[key] !== undefined)) return '';
  return `${ADMIN_BASE}/dealers/${encodeURIComponent(id)}${DEALER_TABS[one(query.flik)] ?? ''}`;
}
