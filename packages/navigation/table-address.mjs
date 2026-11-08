import {isOperatorSlug} from './operator-slug.mjs';
import {GAMES} from './game-entry.mjs';
import {isTableAddress} from '../shared/table-address-name.mjs';

export {TABLE_ADDRESS_MIN_LENGTH, TABLE_ADDRESS_MAX_LENGTH, isTableAddress} from '../shared/table-address-name.mjs';

// Ett spelbords stabila adress på www: /{bolag}/{spel}/{spelbord}, till exempel
// /jakobsspel/blackjack/maud-skogen (operatörsvägen, P3). Exakt tre delar: bolaget klarar
// isOperatorSlug (som nekar varje toppadress i RESERVED_TOP_LEVEL), spelet är ett av GAMES och
// spelbordets namn har formen i packages/shared/table-address-name.mjs (samma som Studio 028:s CHECK och
// lagrets). Formen läses ordagrant, utan avkodning.
const pathPattern = /^\/([^/]+)\/([^/]+)\/([^/]+)$/;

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
