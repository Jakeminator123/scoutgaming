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
