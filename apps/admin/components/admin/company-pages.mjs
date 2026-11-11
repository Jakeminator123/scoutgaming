import { byName, displayName } from './admin-list-view.mjs';
import { COMPANIES_HREF, companyHref } from './admin-companies.mjs';

// Bolagets undersidor: det servern räknar ut ur katalogen innan sidan ritas. Bara data in och data ut.
// Får använda har sitt eget underlag i company-allowed.mjs.
const OLD_SCENE_NAMES = Object.freeze({ 'Mobile Phone Lane': 'Standardscen', 'Layer Preview Lane': 'Lagerscen' });

/** Scenens namn i Admin. De två äldsta heter fortfarande som i koden. */
export const sceneName = (label, id) => OLD_SCENE_NAMES[String(label ?? '').trim()] ?? displayName(label, id);

/** Brödsmulorna: Bolag, bolaget och sidan. */
export const companyCrumbs = (company, label) => [{ label: 'Bolag', href: COMPANIES_HREF }, { label: company.name, href: companyHref(company.id) }, { label }];

/** Spelbord som kan bli standard för nya spel: bolagets publicerade blackjackbord. */
export const standardTables = ({ rooms }, operator) => rooms.filter(room => room.operatorId === operator.id && room.published && room.state !== 'archived' && (room.game ?? 'blackjack') === 'blackjack')
  .sort(byName).map(room => ({ id: room.id, name: room.name }));
