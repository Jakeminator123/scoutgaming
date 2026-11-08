import {isOperatorSlug} from './operator-slug.mjs';
import {GAMES} from './game-entry.mjs';

// Ett spelbords stabila adress på www: /{bolag}/{spel}/{spelbord}, till exempel
// /jakobsspel/blackjack/maud-skogen (operatörsvägen, P3). Exakt tre delar: bolaget klarar
// isOperatorSlug (som nekar varje toppadress i RESERVED_TOP_LEVEL), spelet är ett av GAMES och
// spelbordets namn har samma form som Studio 028:s CHECK. isTableAddress är den enda definitionen av
// namnets form: lagret (packages/operators/server/operator-portal-store.mjs) importerar den. Formen läses
// ordagrant, utan avkodning: ett procenttecken, en stor bokstav eller ett snedstreck till faller.
export const TABLE_ADDRESS_MIN_LENGTH = 2;
export const TABLE_ADDRESS_MAX_LENGTH = 48;
const addressPattern = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const pathPattern = /^\/([^/]+)\/([^/]+)\/([^/]+)$/;

export const isTableAddress = value => typeof value === 'string' && value.length >= TABLE_ADDRESS_MIN_LENGTH
  && value.length <= TABLE_ADDRESS_MAX_LENGTH && addressPattern.test(value);

/** /{bolag}/{spel}/{spelbord}; kastar för en del som inte har adressens form. */
export function tableAddressPath({operator, game, address} = {}) {
  if (!isOperatorSlug(operator) || !GAMES.includes(game) || !isTableAddress(address)) throw new Error('Invalid table address');
  return `/${operator}/${game}/${address}`;
}

/** {operator, game, address} för en giltig adress, annars null. Ingen fråga, ingen avkodning. */
export function parseTableAddressPath(pathname) {
  if (typeof pathname !== 'string' || pathname.length > 200) return null;
  const match = pathPattern.exec(pathname);
  if (!match) return null;
  const [, operator, game, address] = match;
  if (!isOperatorSlug(operator) || !GAMES.includes(game) || !isTableAddress(address)) return null;
  return Object.freeze({operator, game, address});
}
