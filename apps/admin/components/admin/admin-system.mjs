import { journalType } from '../../client/admin/lib/economy-journal.mjs';
import { ADMIN_BASE } from './admin-menu.mjs';
import { plural, wholeNumber } from './admin-overview.mjs';

// Drifts logik: läsande spelstatus, kortlekar och spelintegritet. Ett värde som inte går att läsa visas som saknat.
export const systemHref = `${ADMIN_BASE}/system`;
export const INTERNAL_LOBBY_HREF = `${ADMIN_BASE}/lobby`;

export const systemAgentsHref = `${systemHref}/agenter`;

// OpenClaws roller med namn, uppgift och vem som skriver till dem, i klartext. Rollens id står bara under
// Tekniska detaljer. Ordningen är sidans: först rollen du själv pratar med, sist spelets egna roller.
const AGENTS = Object.freeze({
  'croupier-operator': ['Hjälpen i dashboarden', 'Svarar dig i OpenClaws egen dashboard och hjälper till med driften.', 'Du, i OpenClaws egen dashboard.'],
  'croupier-chat': ['Samtal om klippträdet', 'Svarar på frågor om dealerns klipp och klippträdet.', 'Du, när du frågar om klippträdet i Admin.'],
  'croupier-director': ['Klippval', 'Väljer klipp åt dealern vid spelhändelser, när rådgivning är påslagen.', 'Spelet, vid spelhändelser och i bordets chatt.'],
  'croupier-speech': ['Dealerns tal', 'Skriver det dealern säger. Ett enskilt anrop kan välja en annan modell.', 'Spelet, när dealern ska säga något.'],
});
export const AGENT_ORDER = Object.freeze(Object.keys(AGENTS));
/** @returns {{ name: string, text: string, writer: string }} */
export function agentWords(id) {
  const [name, text, writer] = AGENTS[id] ?? [id, 'Registrerad AI-agent.', 'Okänt.'];
  return { name, text, writer };
}
/**
 * Systems verktyg. Gamla Admins Beroenden finns inte här: dealerns Används av, scenens sida och Ta bort-kontrollerna
 * svarar på samma sak där frågan uppstår.
 */
export const systemTools = Object.freeze([
  { id: 'agents', title: 'AI-agenter', text: 'Rollernas personlighet, vad de får göra och vilken modell de använder', href: systemAgentsHref },
  { id: 'integration', title: 'Integration', text: 'API-nycklar för bolagens egna system', href: `${systemHref}/integration` },
  { id: 'demo', title: 'Demolänk', text: 'Skapas på bolagets sida, med knappen Demolänk', href: `${ADMIN_BASE}/companies` },
]);

const shown = value => wholeNumber(value) ?? '—';

/**
 * Spelstatus ur A:overview, eller null när svaret inte går att läsa.
 * @returns {{ players: number | null, rooms: number | null, events: { label: string, count: number }[] } | null}
 */
export function gameStatus(payload) {
  if (!payload || typeof payload !== 'object') return null;
  // Samma räkning som Översikt: arkiverade spelbord räknas inte.
  const players = wholeNumber(payload.players), rooms = Array.isArray(payload.rooms) ? payload.rooms.filter(row => row?.state !== 'archived').length : null;
  if (players === null && rooms === null) return null;
  const events = (Array.isArray(payload.tx) ? payload.tx : []).map(row => ({ type: String(row?.type ?? ''), count: wholeNumber(row?.n) }))
    .filter(row => row.type && row.count).sort((a, b) => b.count - a.count).slice(0, 6).map(row => ({ label: journalType(row.type), count: row.count }));
  return { players, rooms, events };
}

const time = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' });

/**
 * Kortlekarna ur A:shoes, eller null när svaret inte går att läsa.
 * @returns {{ items: [string, string | number][], partial: string, observed: string } | null}
 */
export function shoeStatus(payload) {
  if (!payload || typeof payload !== 'object' || wholeNumber(payload.tableCount) === null) return null;
  const rules = payload.rules && typeof payload.rules === 'object' ? payload.rules : {};
  const observed = new Date(payload.observedAt ?? NaN).getTime();
  return { items: [['Sparade bord', shown(payload.tableCount)], ['Skor', shown(payload.shoes)], ['Pågående rundor', shown(payload.activeRounds)], ['Cut card nådd', shown(payload.cutReached)],
    ['Kortlekar per sko', shown(rules.decks)], ['Kort per sko', shown(rules.total)]],
    partial: payload.partial === true ? `Visar ${shown(payload.sampledTables)} av ${shown(payload.tableCount)} bord.` : '',
    observed: Number.isFinite(observed) ? `${time.format(observed)} UTC` : '' };
}

/**
 * Spelborden som har spelintegritet att läsa: publicerade blackjackbord som inte är arkiverade.
 * @returns {{ id: string, name: string, company: string, href: string }[]}
 */
export function proofRooms({ operators, rooms }) {
  return rooms.filter(row => row.game === 'blackjack' && row.published && row.state !== 'archived').map(row => ({ id: row.id, name: row.name,
    company: operators.find(item => item.id === row.operatorId)?.name ?? 'Okänt bolag', href: `${systemHref}?spelbord=${encodeURIComponent(row.id)}#spelintegritet` }));
}

// Läsarens orsak när bara det begränsade fönstret överskrids och den kontrollerade delen är hel.
const WINDOW_ONLY = 'Audit exceeds the bounded verification window';
/**
 * Spelintegriteten för ett spelbord ur A:shared-table-proof, eller null när svaret inte stämmer med spelbordet.
 * @returns {{ tone: 'ok' | 'warn' | 'danger', label: string, checked: number, total: number, shoes: number, closed: number, open: number } | null}
 */
export function proofStatus(payload, roomId) {
  if (!payload || payload.roomId !== roomId || !Array.isArray(payload.shoes) || typeof payload.chain?.ok !== 'boolean' || typeof payload.chain?.complete !== 'boolean') return null;
  const checked = wholeNumber(payload.chain.count), total = wholeNumber(payload.chain.total);
  if (checked === null || total === null) return null;
  // Ofullständig bara när det kontrollerade fönstret är helt och loggen är längre: läsaren (lib/shared-table-proof-
  // readout.mjs) anger då exakt WINDOW_ONLY. Ett brott i den kontrollerade delen, eller en okänd orsak, är aldrig
  // bara ofullständigt, också när loggen är längre än fönstret.
  const { ok, complete } = payload.chain, closed = payload.shoes.filter(row => row?.closedAt != null).length;
  const verified = ok && complete, incomplete = !verified && !complete && payload.chain.reason === WINDOW_ONLY;
  return { tone: verified ? 'ok' : incomplete ? 'warn' : 'danger',
    label: verified ? 'Verifierad' : incomplete ? 'Ofullständig' : 'Kunde inte verifieras',
    checked, total, shoes: payload.shoes.length, closed, open: payload.shoes.length - closed };
}

const SHOE_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;
const shoeHref = (roomId, shoeId) => `${systemHref}?spelbord=${encodeURIComponent(roomId)}&sko=${encodeURIComponent(shoeId)}#spelintegritet`;

/**
 * Skorna vid spelbordet ur A:shared-table-proof, i serverns ordning (nyast först). Tom lista när svaret inte gäller spelbordet.
 * @returns {{ id: string, open: boolean, href: string }[]}
 */
export function proofShoes(payload, roomId) {
  if (!payload || payload.roomId !== roomId || !Array.isArray(payload.shoes)) return [];
  return payload.shoes.filter(row => typeof row?.shoeId === 'string' && SHOE_ID.test(row.shoeId)).map(row => ({ id: row.shoeId, open: row.closedAt == null, href: shoeHref(roomId, row.shoeId) }));
}

/**
 * En skos bevis ur samma läsning med shoeId, eller null när svaret inte gäller skon. En öppen sko visar bara sitt
 * åtagande: kortordningen lämnas ut först när skon är stängd.
 * @returns {{ id: string, open: boolean, commitment: string, status: { tone: 'ok' | 'danger', label: string } | null, rounds: string, download: string | null } | null}
 */
export function shoeProof(payload, roomId, shoeId) {
  const selected = payload?.selected;
  if (!payload || payload.roomId !== roomId || !selected || selected.shoeId !== shoeId || !/^[a-f0-9]{64}$/.test(selected.commitment ?? '')) return null;
  if (selected.closedAt == null) return { id: shoeId, open: true, commitment: selected.commitment, status: null, rounds: 'Kortordningen och beviset lämnas inte ut medan skon är öppen.', download: null };
  const trace = selected.traceability;
  const rounds = trace?.status === 'verified' && Array.isArray(trace.references) ? `${plural(trace.references.length, 'runda är verifierad', 'rundor är verifierade')} mot auditkedjan.`
    : trace?.status === 'failed' ? 'Kopplingen till rundorna kunde inte verifieras.'
    : trace?.reason === 'audit_incomplete' ? 'Rundorna kan inte visas eftersom auditkedjan är ofullständig.' : 'Kopplingen till rundorna saknas i det sparade underlaget.';
  return { id: shoeId, open: false, commitment: selected.commitment, status: selected.verification?.status === 'verified' ? { tone: 'ok', label: 'Verifierat' } : { tone: 'danger', label: 'Inte verifierat' }, rounds,
    download: typeof selected.rawProof === 'string' ? `data:application/json;charset=utf-8,${encodeURIComponent(selected.rawProof)}` : null };
}

// Gamla val i adressen leder till sidans egen adress (old-links.mjs).
export { movedPage } from './old-links.mjs';
