import { formatJournalAmount } from '../../client/admin/lib/economy-journal.mjs';
import { ADMIN_BASE, oldAdminHref } from './admin-menu.mjs';

// Kontons logik. Åtgärderna för spelare och personal finns på sidorna (account-tools.tsx).
// Bara det sidan visar plockas ur svaren.
export const PLAYER_LIST_LIMIT = 500;
export const accountsHref = `${ADMIN_BASE}/accounts`;
/** Det som bara finns i gamla Admin för spelare: stänga ett konto för gott. */
export const closePlayerHref = oldAdminHref('accounts?flik=spelare');

export const accountTabs = current => [
  { id: 'players', label: 'Spelare', href: accountsHref, current: current === 'players' },
  { id: 'staff', label: 'Personal', href: `${accountsHref}/personal`, current: current === 'staff' },
];

const STATES = { active: ['ok', 'Aktivt'], blocked: ['danger', 'Spärrat'], closed: ['', 'Stängt'] };
const date = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'medium', timeZone: 'UTC' });
function day(value) {
  const time = value === null || value === undefined || value === '' ? NaN : new Date(value).getTime();
  return Number.isFinite(time) ? date.format(time) : '—';
}
const text = (value, fallback = '—') => typeof value === 'string' && value.trim() ? value.slice(0, 200) : fallback;
function money(balance, currency) {
  const amount = balance === null || balance === undefined || balance === '' ? NaN : Number(balance);
  return Number.isFinite(amount) ? formatJournalAmount(amount, text(currency, '')) : '—';
}

/** Sökordet ur adressen: en sträng, kapad till en rimlig längd. */
export function searchTerm(value) {
  return String((Array.isArray(value) ? value[0] : value) ?? '').trim().slice(0, 80);
}

/** Sidans adress med sökordet, som vanlig sidladdning: sidornas CSP stoppar formulär (form-action 'none'). */
export function searchHref(base, value) {
  const term = searchTerm(value);
  return term ? `${base}?q=${encodeURIComponent(term)}` : base;
}

/**
 * Spelarlistan, eller null när svaret inte går att läsa. Sökningen går på namn och spelar-ID.
 * `state` är kontots läge som servern skrev det och `passwordAllowed` om lösenordet får bytas här; `manage` är falskt när
 * servern inte lämnar ut kontohanteringen.
 * @returns {{ rows: { id: string, name: string, balance: string, tone: '' | 'ok' | 'warn' | 'danger', status: string, created: string, state: string, passwordAllowed: boolean }[], limited: boolean, manage: boolean } | null}
 */
export function playerList(payload, term = '') {
  if (!Array.isArray(payload?.players)) return null;
  const needle = term.toLocaleLowerCase('sv-SE');
  const rows = payload.players.filter(row => row && typeof row === 'object').map(row => {
    const [tone, status] = Object.hasOwn(STATES, String(row.status)) ? STATES[row.status] : ['warn', 'Okänt'];
    return { id: String(row.id ?? ''), name: text(row.name), balance: money(row.balance, row.currency), tone, status, created: day(row.created_at),
      state: String(row.status ?? ''), passwordAllowed: row.passwordChangeAllowed === true };
  });
  const matches = needle ? rows.filter(row => `${row.name} ${row.id}`.toLocaleLowerCase('sv-SE').includes(needle)) : rows;
  return { rows: matches, limited: rows.length >= PLAYER_LIST_LIMIT, manage: payload.administration === true };
}

/**
 * Scoutgamings konton, eller null när svaret inte går att läsa.
 * `self` är den inloggades eget konto, som inte kan tas bort härifrån.
 * @returns {{ username: string, active: boolean, self: boolean }[] | null}
 */
export function staffList(payload, currentUser = '') {
  if (!Array.isArray(payload?.users)) return null;
  const me = String(currentUser).trim().toLowerCase();
  return payload.users.filter(row => row && typeof row === 'object' && typeof row.username === 'string')
    .map(row => ({ username: row.username.slice(0, 254), active: Boolean(row.active), self: Boolean(me) && row.username.trim().toLowerCase() === me }));
}
