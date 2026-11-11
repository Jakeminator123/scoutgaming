import { ADMIN_BASE } from './admin-menu.mjs';

// Vylogiken för Bolag och Bolaget i nya Admin. Bara data in och text ut; läsningen och behörigheten ligger i
// lib/admin-pages.ts. Borttagna bolag finns inte i katalogen; arkiverade hålls utanför listan och visas för sig.
const GAMES = Object.freeze({ blackjack: 'Blackjack', roulette: 'Roulette' });
const enc = encodeURIComponent;
const byName = (a, b) => a.name.localeCompare(b.name, 'sv');

export const COMPANIES_HREF = `${ADMIN_BASE}/companies`;
export const NEW_COMPANY_HREF = `${COMPANIES_HREF}/new`;
export const companyHref = id => `${COMPANIES_HREF}/${enc(id)}`;
export const companyPageHref = (id, page) => `${companyHref(id)}/${page}`;
export const portalTableHref = (slug, tableId) => `/partner/${enc(slug)}/rooms?room=${enc(tableId)}`;

/** Bolagets undersidor, i den ordning de visas. */
export const companyLinks = id => [
  { label: 'Får använda', text: 'Dealers, bakgrunder, bord, nivåer och språk.', href: companyPageHref(id, 'urval') },
  { label: 'Team', text: 'Bjud in och ändra roller.', href: companyPageHref(id, 'team') },
  { label: 'Inställningar', text: 'Standard för nya spel, journal och Ta bort.', href: companyPageHref(id, 'settings') },
];

// Avstängt och arkiverat följs åt (operator-store.mjs) och arkiverade bolag visas inte, så varje bolag här är aktivt.
export const companyStatus = () => ({ label: 'Aktivt', tone: 'ok' });

/** Bolagslistan: alla utom arkiverade, efter namn. */
export function companyList({ operators, rooms }) {
  return operators.filter(operator => !operator.archivedAt).sort(byName).map(operator => ({ id: operator.id, name: operator.name, href: companyHref(operator.id),
    tables: `${rooms.filter(room => room.operatorId === operator.id).length} spelbord`, status: companyStatus() }));
}

const archivedDay = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'medium', timeZone: 'UTC' });
/**
 * Bolag som arkiverades före Ta bort (Jakobs beslut Q7, 2026-11-04): de kan inte öppnas igen, bara tas bort, precis som i
 * gamla Admin. Efter namn; `archived` är dagen som text, eller tomt när servern inte lämnar en läsbar tid.
 */
export function archivedCompanies({ operators }) {
  return operators.filter(operator => operator.archivedAt).sort(byName).map(operator => {
    const time = new Date(operator.archivedAt).getTime();
    return { id: operator.id, name: operator.name, archived: Number.isFinite(time) ? archivedDay.format(time) : '' };
  });
}

/**
 * Bolagets arkiverade spelbord (arkiverade före Ta bort, `_scoutLifecycle`): inget spelar på dem, men de håller kvar sin
 * scen så att den inte kan tas bort. Visas märkta arkiverade med bara Ta bort; efter namn.
 */
export function archivedTables(operator) {
  return (operator?.archivedRooms ?? []).map(room => {
    const time = new Date(room.archivedAt ?? '').getTime();
    return { id: room.id, name: room.name || room.id, archived: Number.isFinite(time) ? archivedDay.format(time) : '' };
  }).sort(byName);
}

/** Bolaget för adressens id. Next kan lämna segmentet kodat, och ett trasigt segment är bara ett okänt bolag. */
export function companyFor({ operators }, segment) {
  let id;
  try { id = decodeURIComponent(segment); } catch { return null; }
  return operators.find(operator => operator.id === id && !operator.archivedAt) ?? null;
}

/** Spelbord som servern kan jämföra med det publicerade. Andra svarar 404, så då läses ingenting. */
export const tablePublishable = room => tablePublishHint(room) === '';

/** Varför Publicera inte finns för spelbordet; tomt när det kan jämföras. */
export function tablePublishHint(room) {
  if (room.game !== 'blackjack') return 'Bara blackjack kan publiceras här.';
  if (room.state !== 'live') return 'Ett pausat spelbord kan inte publiceras.';
  if (!room.published) return 'Spelbordet är inte publicerat hos bolaget än. Spara och publicera under Får använda först.';
  return '';
}

function tableWarnings(room) {
  return [room.settingsMissing ? 'Saknar spelinställningar. Spelare kan inte sätta sig.' : '',
    room.materialWarning ? 'Materialet stämmer inte med spelinställningarna.' : ''].filter(Boolean);
}

/** Bolagets spelbord som kort, efter namn. */
export function tableCards({ rooms }, operator) {
  return rooms.filter(room => room.operatorId === operator.id).sort(byName).map(room => ({ id: room.id, name: room.name,
    dealer: room.dealers.map(dealer => dealer.name).join(', ') || 'Ingen dealer', game: GAMES[room.game] ?? 'Spel',
    open: room.state === 'live', published: room.published === true, pausable: room.published === true, publishable: tablePublishable(room), hint: tablePublishHint(room),
    warnings: tableWarnings(room), laneId: room.compositionId, portalHref: portalTableHref(operator.slug, room.id) }));
}

// Gamla val i adressen leder till sidans egen adress (old-links.mjs).
export { movedPage } from './old-links.mjs';
