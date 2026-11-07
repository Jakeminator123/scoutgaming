// Dealerns sida Används av: vad som krävs för spel, och var dealern står. Bara data in och text ut.
import { companyHref } from './admin-companies.mjs';
import { byName, displayName } from './admin-list-view.mjs';
import { sceneHref } from './scene-edit.mjs';

const part = (label, value) => ({ label: `${label} (${value.bound} av ${value.total})`, done: value.total > 0 && value.bound === value.total });

/** Det som krävs innan dealern kan sättas vid ett bord. Utan läst täckning visas ingenting. */
export function dealerReadiness(coverage) {
  return coverage ? [part('Giv', coverage.deal), part('Vila', coverage.idle), part('Tal', coverage.speech)] : [];
}

/** Spelborden där dealern står (inte arkiverade), med bolaget där de publiceras. */
export function dealerTables({ rooms, operators }, dealerId) {
  return rooms.filter(room => room.state !== 'archived' && room.dealers.some(row => row.id === dealerId)).map(room => ({ id: room.id, name: room.name, open: room.state === 'live',
    company: operators.find(row => row.id === room.operatorId)?.name ?? '', href: companyHref(room.operatorId) })).sort(byName);
}

/** Scenerna som har dealern. */
export function dealerScenes(project, dealerId) {
  return (project.lanes ?? []).filter(lane => lane.layers.dealer.allowed.includes(dealerId))
    .map(lane => ({ id: lane.id, name: displayName(lane.label, lane.id), href: sceneHref(lane.id) })).sort(byName);
}
