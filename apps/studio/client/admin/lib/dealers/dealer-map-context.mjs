import {dealerUses} from './dealer-coverage.mjs';

// The clip map's context (company, table, environment, game) belongs to the dealer whose map is open (Jakob
// 2026-11-05: "Mannen i blått" opened with Kevin V3's environment and table). A dealer's map opens on the table the
// dealer is used at, never on an environment that does not allow the dealer; a choice made on the map is kept per
// dealer, not for the next dealer.

const KEY = 'sg-clip-map-context:';
const memory = new Map();
const game = value => value === 'roulette' ? 'roulette' : 'blackjack';

/**
 * Where a dealer's map opens: the table that uses the dealer in an environment that allows it (open and published
 * first, then the company with the newest published version), else the environment that allows the dealer (its
 * default first), else nothing ("Ingen miljö än").
 * @returns {{operatorId:string;roomId:string;compositionId:string;game:'blackjack'|'roulette'}}
 */
export function dealerMapContext(catalog, project, dealerId) {
  const lanes = project?.lanes ?? [];
  const allows = laneId => lanes.some(lane => lane.id === laneId && lane.layers?.dealer?.allowed?.includes(dealerId));
  const operators = catalog?.administration?.operators ?? [];
  const version = operatorId => operators.find(row => row.id === operatorId)?.packageRevision ?? -1;
  const live = room => room.published === true && room.state === 'live';
  const rooms = catalog?.administration ? dealerUses(catalog, dealerId).rooms.filter(room => allows(room.compositionId)) : [];
  const room = rooms.map((row, index) => ({row, index}))
    .sort((a, b) => Number(live(b.row)) - Number(live(a.row)) || Number(b.row.published === true) - Number(a.row.published === true)
      || version(b.row.operatorId) - version(a.row.operatorId) || a.index - b.index)[0]?.row;
  if (room) return {operatorId:room.operatorId, roomId:room.id, compositionId:'', game:game(room.game)};
  const lane = lanes.find(row => row.layers?.dealer?.allowed?.includes(dealerId) && row.layers.dealer.default === dealerId)
    ?? lanes.find(row => row.layers?.dealer?.allowed?.includes(dealerId));
  return {operatorId:'', roomId:'', compositionId:lane?.id ?? '', game:'blackjack'};
}

const valid = value => value && typeof value === 'object' && ['operatorId', 'roomId', 'compositionId'].every(key => typeof value[key] === 'string')
  && ['blackjack', 'roulette'].includes(value.game);

/** The context last used on this dealer's map, or null. Kept per dealer for the session (sessionStorage when it works). */
export function readDealerMapContext(dealerId, storage = globalThis.sessionStorage) {
  if (memory.has(dealerId)) return memory.get(dealerId);
  try {
    const value = JSON.parse(storage?.getItem(KEY + dealerId) ?? 'null');
    if (valid(value)) { memory.set(dealerId, value); return value; }
  } catch { /* no storage: memory only */ }
  return null;
}

/** Remembers this dealer's map context: {operatorId, roomId, compositionId, game, gameExplicit, chosen}. */
export function writeDealerMapContext(dealerId, value, storage = globalThis.sessionStorage) {
  if (!dealerId || !valid(value)) return;
  memory.set(dealerId, value);
  try { storage?.setItem(KEY + dealerId, JSON.stringify(value)); } catch { /* memory only */ }
}

/** For tests: forget every remembered context. */
export function clearDealerMapContexts(storage = globalThis.sessionStorage) {
  memory.clear();
  try { for (let index = (storage?.length ?? 0) - 1; index >= 0; index--) { const key = storage.key(index); if (key?.startsWith(KEY)) storage.removeItem(key); } }
  catch { /* memory only */ }
}
