import { ADMIN_BASE } from './admin-menu.mjs';
import { dealerRest, laneCover } from './scene-list.mjs';

// Översiktens lägesbild (app/admin/page.tsx): genvägarna överst och alla spelbord som bildkort per bolag. Väntelistan
// räknas i admin-overview.mjs och rörs inte här. Inga anrop: sidan ger katalogen, det sparade projektet och klippen.
const enc = encodeURIComponent;
const activeOperator = row => row.status === 'active' && !row.archivedAt;
const byName = (a, b) => a.name.localeCompare(b.name, 'sv');
const GAMES = { blackjack: 'Blackjack', roulette: 'Roulette' };
// Raden under namnet: spelet och dealern, utan dealern när spelbordet heter som den.
const tableLine = room => {
  const dealer = room.dealers?.map(row => row.name).join(', ') || 'Ingen dealer', game = GAMES[room.game] ?? 'Spel';
  return dealer === room.name ? game : `${game} · ${dealer}`;
};
export const companyHref = id => `${ADMIN_BASE}/companies/${enc(id)}`;

/** Översiktens tre genvägar. Nytt spelbord görs på bolagets sida: med ett bolag leder kortet dit, annars väljer man bolag på kortet. */
export function overviewActions(operators = []) {
  const companies = operators.filter(activeOperator).sort(byName).map(row => ({ id: row.id, name: row.name, href: companyHref(row.id) }));
  return [
    { id: 'dealer', title: 'Ny dealer', text: 'Ett foto räcker.', href: '/snabb', icon: 'dealer' },
    { id: 'table', title: 'Nytt spelbord', text: companies.length === 1 ? `Hos ${companies[0].name}.` : 'Välj bolaget, så öppnas dess sida.',
      href: companies.length === 1 ? companies[0].href : `${ADMIN_BASE}/companies`, icon: 'table', companies: companies.length > 1 ? companies : [] },
    { id: 'background', title: 'Ladda upp bakgrund', text: 'En bild i minst 1920 × 1080, som spelborden kan visa.', href: `${ADMIN_BASE}/material?filter=bakgrund`, icon: 'background' },
  ];
}

/**
 * Bolagen med sina spelbord, i namnordning: namn, dealer, öppet eller pausat, adressen i spelet (bara öppna) och scenens
 * bild (laneCover, samma som Scener visar; dealerns vila när klippen gick att läsa). `project` får saknas: då utan bild.
 */
export function tableBoard({ operators = [], rooms = [] }, project = null, inventory = null) {
  const lanes = new Map((project?.lanes ?? []).map(lane => [lane.id, lane]));
  const rests = new Map();
  const restOf = dealerId => { if (!rests.has(dealerId)) rests.set(dealerId, dealerRest(project, inventory, dealerId)); return rests.get(dealerId); };
  const coverOf = room => {
    const lane = lanes.get(room.compositionId);
    if (!lane) return null;
    try {
      const layer = lane.layers?.dealer;
      return laneCover(lane, project.layerAssets ?? [], restOf(layer?.default ?? layer?.allowed?.[0] ?? null));
    } catch { return null; }
  };
  return operators.filter(activeOperator).sort(byName).map(operator => {
    const tables = rooms.filter(room => room.operatorId === operator.id && room.state !== 'archived').sort(byName).map(room => ({
      id: room.id, name: room.name, dealer: tableLine(room),
      open: room.state === 'live', playUrl: room.state === 'live' && room.playUrl ? room.playUrl : null, cover: coverOf(room),
    }));
    return { id: operator.id, name: operator.name, href: companyHref(operator.id), tables, open: tables.filter(row => row.open).length };
  });
}
