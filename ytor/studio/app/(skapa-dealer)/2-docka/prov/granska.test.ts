// Bockarna och besluten utan React: en fråga i taget, och vad varje svar blir. Vad sidan ritar prövas i sidan.test.ts.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Granskafraga } from '../../../../dockrutter.ts';
import { type Granskafel, skapaGranskning } from '../granskaforsok.ts';

const DEALER = '00000000-0000-4000-8000-000000000001';
const BOCKEN: Granskafraga = { version: 2, gor: 'bocka', del: 'ogon', filer: [1, 2, 3, 4, 5].map((nr) => DEALER.replace(/1$/, `${nr}`)) };
const JA = { dealer: { id: DEALER }, version: 2 };

test('dubbla tryck ger en fråga, med versionen, det som trycktes och för en bock filerna i provet, och sidan läses om först när svaret har kommit', async () => {
  const fragor: [string, unknown][] = [];
  const svaret = Promise.withResolvers<Response>();
  let omlasta = 0;
  const svara = skapaGranskning(DEALER, () => void omlasta++, (async (vag: string, { body }: RequestInit) => {
    fragor.push([vag, JSON.parse(String(body))]);
    return fragor.length === 1 ? svaret.promise : Response.json(JA);
  }) as typeof fetch);

  const godkann: Granskafraga = { version: 2, gor: 'godkann' };
  const [forsta, andra] = [svara(godkann), svara(godkann)];
  assert.deepEqual([await andra, omlasta], [{ lage: 'pagar' }, 0]);
  svaret.resolve(Response.json(JA));
  assert.deepEqual([await forsta, omlasta], [{ lage: 'klar' }, 1]);
  assert.deepEqual(fragor, [[`/studio/api/dockor/${DEALER}/granska`, godkann]]);
  // Efter svaret går nästa fråga.
  assert.deepEqual([await svara(BOCKEN), omlasta, fragor.at(-1)![1]], [{ lage: 'klar' }, 2, BOCKEN]);
});

test('ett nej, ett tappat svar och ett ja om något annat är aldrig klart, och sidan läses om när servern har svarat', async () => {
  const nej = (status: number, kod: string) => () => Response.json({ kod }, { status });
  const fall: [string, () => Response, Granskafel][] = [
    ['utloggad', nej(401, 'ej_inloggad'), 'utloggad'],
    ['utan rätten eller med stängd grind', nej(403, 'nekad'), 'nekad'],
    ['okänd dealer', nej(404, 'saknas'), 'saknas'],
    ['en ny version i en annan flik', nej(409, 'inaktuell'), 'inaktuell'],
    ['inget ja', nej(409, 'samtycke_saknas'), 'samtycke'],
    ['personen raderas', nej(409, 'person_raderas'), 'samtycke'],
    ['fel form', nej(422, 'ogiltigt'), 'gick_inte'],
    ['en kod som inte är en kod', nej(409, 'constructor'), 'gick_inte'],
    ['servern föll', nej(500, 'fel'), 'oklart'],
    ['inget i svaret', () => Response.json({}), 'oklart'],
    ['en annan version', () => Response.json({ ...JA, version: 1 }), 'oklart'],
    ['en annan dealer', () => Response.json({ ...JA, dealer: { id: DEALER.replace(/1$/, '2') } }), 'oklart'],
  ];
  for (const [vad, svar, fel] of fall) {
    let omlasta = 0;
    const utfall = await skapaGranskning(DEALER, () => void omlasta++, (async () => svar()) as typeof fetch)(BOCKEN);
    assert.deepEqual([utfall, omlasta], [{ lage: 'fel', fel }, 1], vad);
  }
});

test('utan nät läses sidan inte om, för då hade webbläsarens felsida tagit över, och samma tryck går att göra igen', async () => {
  let nat = false;
  let omlasta = 0;
  const svara = skapaGranskning(DEALER, () => void omlasta++, (async () => {
    if (!nat) throw new TypeError('inget nät');
    return Response.json(JA);
  }) as typeof fetch);
  for (const fraga of [BOCKEN, { version: 2, gor: 'godkann' }, { version: 2, gor: 'godkann-inte' }] as const) {
    assert.deepEqual([await svara(fraga), omlasta], [{ lage: 'fel', fel: 'inget_svar' }, 0], fraga.gor);
  }
  nat = true;
  assert.deepEqual([await svara(BOCKEN), omlasta], [{ lage: 'klar' }, 1]);
});
