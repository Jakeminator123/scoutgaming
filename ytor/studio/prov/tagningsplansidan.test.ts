// Tagningsplanen visar ett pris men köper inget. Provet läser leveransens filer. Vad sidan svarar provas i tagningsplanen.test.ts,
// och vem som kommer in i prov/klick/startat/studion.
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { tagningsplan } from '../texter/tagningsplan.ts';

const STUDION = join(import.meta.dirname, '..');
const FILMKLIPP = join(STUDION, '../../innehall/filmklipp');
const SIDAN = join(STUDION, 'app/(studion)/3-rorelser/tagningsplan');

/** Det som hade gjort uppgiften till ett köp, eller nått någon utanför studion. */
const FORBJUDET: Readonly<Record<string, RegExp>> = {
  'en knapp': /<(?:button|Knapp|Ikonknapp|Bekrafta|Dialog|Prisruta)\b|\bonClick\b|\bkommer\b/,
  'ett formulär': /<(?:form|input|select|textarea|Falt|Rullista|Segment|Bildval|Reglage)\b|\b(?:formAction|onSubmit)\b/,
  'kod som svarar på ett tryck': /['"]use (?:server|client)['"]/,
  'ett anrop': /\bfetch\b|\bXMLHttpRequest\b|\bWebSocket\b|\bsendBeacon\b|['"](?:node:)?(?:https?|http2|net|tls|dgram|child_process)['"]|delar\/posta/,
  'en webbadress': /\b(?:https?|wss?):\/\//,
  'köpen, kön eller en leverantör': /grund-jobb|grund\/jobb|filmtjanst|leverantor/,
};

test('tagningsplanens filer har ingen knapp, inget formulär, ingen rutt, inget anrop, ingen webbadress och når inte köpen', () => {
  const sidans = readdirSync(SIDAN, { recursive: true, encoding: 'utf8' });
  // En rutt eller en egen skärmfil i mappen hade gått förbi listan nedanför.
  assert.deepEqual(sidans, ['page.tsx']);
  const filer = [
    ...sidans.map((fil) => join(SIDAN, fil)),
    ...['tagningsplanen.ts', 'filmpris.ts', 'texter/tagningsplan.ts'].map((fil) => join(STUDION, fil)),
    ...['tagningsplan.ts', 'filmuppgifter.ts', 'tagningspris.ts', 'lagring.ts'].map((fil) => join(FILMKLIPP, fil)),
  ];
  const brott = filer.flatMap((fil) => {
    // En kommentar får säga vad som inte finns.
    const kod = readFileSync(fil, 'utf8').replaceAll(/\/\*[^]*?\*\/|(?<!:)\/\/.*$/gm, '');
    return Object.entries(FORBJUDET).flatMap(([vad, monster]) => (monster.test(kod) ? [`${fil.slice(STUDION.length + 1)}: ${vad}`] : []));
  });
  assert.deepEqual(brott, []);
});

test('ett pris som saknas heter Okänt, en annan valuta blir aldrig USD, och korten som räknas fram står per plats', () => {
  const rader = [tagningsplan.pris(null), tagningsplan.pris({ minsta: 1411, valuta: 'USD' }), tagningsplan.pris({ minsta: 1411, valuta: 'EUR' })];
  assert.deepEqual(rader.map((rad) => rad.replaceAll('\u00a0', ' ')), ['Okänt', '14,11 USD', '14,11 €']);
  const korten = [{ plats: 1, kort: 2 }, { plats: 2, kort: 2 }, { plats: 1, kort: 3 }, { plats: 1, kort: 4 }].map((mal) => ({ mal }));
  assert.deepEqual(tagningsplan.framraknade.rader(korten), ['Plats 1: kort 2, 3 och 4', 'Plats 2: kort 2']);
});
