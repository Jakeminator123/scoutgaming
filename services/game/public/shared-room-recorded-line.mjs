import { OPENING_SPEECH_QUERY } from './shared-room-opening-speech.mjs';
import { BUDGET_LINE_ID } from '../../../packages/presentation/contracts/budget-line.mjs';

// Smet slut (Jakob 11 Nov 2026): a recorded line the server asks the room to play outside every plan, today only the
// line for a spent speech budget (budget-line.mjs). The server names the room's own standard take of the line in the
// config's frozen package ({id, sha256}); the browser never chooses a clip or decides that the money is spent. A socket
// asks for these frames with RECORDED_LINE_QUERY, so a client that does not know them never receives one.
export const RECORDED_LINE_QUERY = OPENING_SPEECH_QUERY + '&recorded-lines=1';
const ROOM_LINES = new Set([BUDGET_LINE_ID]);
const ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/, SHA = /^[a-f0-9]{64}$/;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const exact = (value, keys) => object(value) && Object.keys(value).sort().join(',') === keys;

/** A frame {type, roomId, line, configVersion, speechTake: {id, sha256}}: frozen, or null for a line this client does not
 * play (a later server's). Any other shape is refused. */
export function readRecordedLine(frame, roomId) {
  if (!exact(frame, 'configVersion,line,roomId,speechTake,type') || frame.type !== 'shared-room-recorded-line' || frame.roomId !== roomId
    || typeof frame.line !== 'string' || !/^[a-z][a-z0-9]{1,39}$/.test(frame.line) || typeof frame.configVersion !== 'string' || !ID.test(frame.configVersion)
    || !exact(frame.speechTake, 'id,sha256') || typeof frame.speechTake.id !== 'string' || !ID.test(frame.speechTake.id)
    || typeof frame.speechTake.sha256 !== 'string' || !SHA.test(frame.speechTake.sha256)) throw new Error('shared_room_invalid_state');
  if (!ROOM_LINES.has(frame.line)) return null;
  return Object.freeze({ line: frame.line, configVersion: frame.configVersion, speechTake: Object.freeze({ id: frame.speechTake.id, sha256: frame.speechTake.sha256 }) });
}
