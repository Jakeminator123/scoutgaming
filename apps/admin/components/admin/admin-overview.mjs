import { ADMIN_BASE } from './admin-menu.mjs';

// Översiktens logik: siffrorna och vad som väntar, ur katalogen och klippens täckning. Inga anrop här.
const id = value => encodeURIComponent(value);
const activeOperator = row => row.status === 'active' && !row.archivedAt;
const activeRoom = row => row.state !== 'archived';

/** Böjning på servern: portalens `count` ligger i en klientmodul och går inte att anropa här. */
export const plural = (value, one, many) => `${value} ${value === 1 ? one : many}`;

/** Ett heltal ur ett API-svar, eller null: ett värde som inte går att läsa blir aldrig en nolla. */
export function wholeNumber(value) {
  if (value === null || value === undefined || value === '' || typeof value === 'boolean') return null;
  const number = Number(value);
  return Number.isSafeInteger(number) && number >= 0 ? number : null;
}

export function overviewCounts({ operators, rooms, dealers }) {
  const open = rooms.filter(activeRoom);
  return { companies: operators.filter(activeOperator).length, rooms: open.length, liveRooms: open.filter(row => row.state === 'live').length,
    dealers: dealers.filter(row => !row.archived).length };
}

/** Dealers med luckor i klippen. `coverage` ger dealerCoverage för ett dealer-id. */
export function clipGaps(dealers, coverage) {
  return dealers.flatMap(dealer => {
    const { complete, deal, speech, idle } = coverage(dealer.id);
    return complete ? [] : [{ id: dealer.id, name: dealer.label, deal, speech, idle }];
  });
}

const share = ({ bound, total }) => `${bound}/${total}`;
// Spelbordet åtgärdas på sitt kort på bolagets sida: spelinställningar, Publicera och öppna eller pausa.
const tableHref = room => `${ADMIN_BASE}/companies/${id(room.operatorId)}`;

/** Väntelistan, viktigast först. Varje rad har en länk dit det åtgärdas; `gaps` är null när klippen inte gick att läsa. */
export function waitingRows({ operators, rooms }, gaps) {
  const company = row => operators.find(item => item.id === row.operatorId)?.name ?? 'Okänt bolag';
  const open = rooms.filter(activeRoom), rows = [];
  const add = (key, tone, type, title, text, href) => rows.push({ key, tone, type, title, text, href });
  for (const room of open) if (room.state === 'live' && room.settingsMissing === true) {
    add(`settings:${room.id}`, 'danger', 'Saknar spelinställningar', room.name, `${company(room)} · Spelare kan inte sätta sig`, tableHref(room));
  }
  for (const room of open) if (room.materialWarning) {
    add(`material:${room.id}`, 'warn', 'Material stämmer inte', room.name, `${company(room)} · Granska materialet före nästa publicering`, tableHref(room));
  }
  for (const room of open) if (!room.published) {
    add(`unpublished:${room.id}`, 'warn', 'Inte publicerat', room.name, `${company(room)} · Spelare ser inte spelbordet`, tableHref(room));
  }
  for (const dealer of gaps ?? []) {
    add(`clips:${dealer.id}`, 'warn', 'Klipp saknas', dealer.name, `Giv ${share(dealer.deal)} · tal ${share(dealer.speech)} · vila ${share(dealer.idle)}`, `${ADMIN_BASE}/dealers/${id(dealer.id)}`);
  }
  for (const room of open) if (room.published && room.state === 'pending') {
    add(`paused:${room.id}`, 'info', 'Pausat', room.name, `${company(room)} · Öppnas på spelbordets kort`, tableHref(room));
  }
  for (const operator of operators.filter(row => activeOperator(row) && row.packageRevision === null)) {
    add(`company:${operator.id}`, 'accent', 'Inget under Får använda', operator.name, 'Bolaget har inget att använda ännu', `${ADMIN_BASE}/companies/${id(operator.id)}`);
  }
  return rows;
}
