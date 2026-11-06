import { byName, displayName } from './admin-list-view.mjs';
import { COMPANIES_HREF, companyHref } from './admin-companies.mjs';

// Bolagets undersidor: det servern räknar ut ur katalogen innan sidan ritas. Bara data in och data ut.
const OLD_SCENE_NAMES = Object.freeze({ 'Mobile Phone Lane': 'Standardscen', 'Layer Preview Lane': 'Lagerscen' });

/** Scenens namn i Admin. De två äldsta heter fortfarande som i koden. */
export const sceneName = (label, id) => OLD_SCENE_NAMES[String(label ?? '').trim()] ?? displayName(label, id);

/** Brödsmulorna: Bolag, bolaget och sidan. */
export const companyCrumbs = (company, label) => [{ label: 'Bolag', href: COMPANIES_HREF }, { label: company.name, href: companyHref(company.id) }, { label }];

/** Det bolaget får använda i dag. Sidan och läsningen efter Spara använder samma form. */
export const selectionStart = operator => ({ lanes: [...(operator.packageLanes ?? [])], revision: operator.packageRevision ?? null, assignment: operator.assignment ?? null });

/** Scenerna att välja bland, med dealerna som följer med och bolagets spelbord på scenen. */
export function sceneChoices({ compositions, dealers, rooms }, operator) {
  const names = new Map(dealers.map(dealer => [dealer.id, dealer.name]));
  const own = rooms.filter(room => room.operatorId === operator.id && room.state !== 'archived');
  return compositions.map(scene => ({ id: scene.id, name: sceneName(scene.name, scene.id), dealers: (scene.dealerIds ?? []).map(id => names.get(id) ?? id),
    tables: own.filter(room => room.compositionId === scene.id).map(room => room.name) })).sort(byName);
}

/** Spelbord som kan bli standard för nya spel: bolagets publicerade blackjackbord. */
export const standardTables = ({ rooms }, operator) => rooms.filter(room => room.operatorId === operator.id && room.published && room.state !== 'archived' && (room.game ?? 'blackjack') === 'blackjack')
  .sort(byName).map(room => ({ id: room.id, name: room.name }));
