import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SAMTYCKESTEXT } from '@scout/innehall-personer/samtyckestext';
import { personer as ord } from '../../../../texter/personer.ts';
import { type Personfel, skapaNyPerson, skapaSamtycke } from '../personforsok.ts';

const NAMN = 'Provperson A';
type Kropp = Record<string, string>;
type Svarare = (kropp: Kropp) => Promise<Response>;

const ja: Svarare = ({ id }) => Promise.resolve(Response.json({ person: { id } }));
const nej = (status: number, kod: string): Svarare => () => Promise.resolve(Response.json({ kod, begaran: 'b' }, { status }));
const bruten: Svarare = ({ namn }) => Promise.reject(new TypeError(`nätet bröts för ${namn}`));

/** En påhittad server. Varje anrop tar nästa svar i listan, och sedan ett ja. Id:na är id-1, id-2 och så vidare. */
function riggad(...svaren: Svarare[]) {
  const anrop: { vag: string; kropp: Kropp }[] = [];
  let nr = 0;
  const hamta: typeof fetch = (vag, val) => {
    const kropp = JSON.parse(String(val?.body)) as Kropp;
    anrop.push({ vag: String(vag), kropp });
    return (svaren.shift() ?? ja)(kropp);
  };
  return { anrop, hamta, ny: skapaNyPerson({ hamta, nyttId: () => `id-${++nr}` }), idn: () => anrop.map(({ kropp }) => kropp.id) };
}

test('ett tappat svar ger samma id igen, och ett ändrat namn ett nytt', async () => {
  const tomt: Svarare = () => Promise.resolve(new Response('<!doctype html>'));
  const annans: Svarare = () => Promise.resolve(Response.json({ person: { id: 'id-9' } }));
  for (const tappat of [bruten, nej(503, 'lagring'), tomt, annans]) {
    const { ny, idn, anrop } = riggad(tappat);
    assert.deepEqual(await ny(NAMN), { lage: 'fel', fel: 'oklart' });
    // Samma namn, skrivet på ett annat sätt, är samma person.
    assert.deepEqual(await ny(`  ${NAMN.replace(' ', '   ')} `), { lage: 'klar' });
    assert.deepEqual(idn(), ['id-1', 'id-1']);
    assert.deepEqual(anrop[1], { vag: '/studio/api/personer', kropp: { id: 'id-1', namn: NAMN } });
  }
  const { ny, idn } = riggad(bruten, bruten);
  for (const namn of [NAMN, 'Provperson B', NAMN]) await ny(namn);
  assert.deepEqual(idn(), ['id-1', 'id-2', 'id-1'], 'det första namnet har kvar sitt id');
});

test('efter ett ja får samma namn ett nytt id, för två personer får heta lika', async () => {
  const { ny, idn } = riggad();
  assert.deepEqual([await ny(NAMN), await ny(NAMN)], [{ lage: 'klar' }, { lage: 'klar' }]);
  assert.deepEqual(idn(), ['id-1', 'id-2']);
});

test('två tryck ger en fråga, både för personen och för samtycket, och efteråt går det att trycka igen', async () => {
  const { ny, anrop, hamta } = riggad(ja, () => Promise.resolve(Response.json({ samtycke: { id: 'ja-1' } })));
  assert.deepEqual(await Promise.all([ny(NAMN), ny(NAMN)]), [{ lage: 'klar' }, { lage: 'pagar' }]);
  assert.equal(anrop.length, 1);
  const lamna = skapaSamtycke('person-1', { hamta });
  assert.deepEqual(await Promise.all([lamna(), lamna()]), [{ lage: 'klar' }, { lage: 'pagar' }]);
  assert.deepEqual(anrop.slice(1), [{ vag: '/studio/api/personer/person-1/samtycke', kropp: { textversion: SAMTYCKESTEXT.version } }]);
  assert.equal((await ny(NAMN)).lage, 'klar');
});

test('varje nej har sin egen mening, ett tomt namn skickas aldrig, och namnet står varken i ett fel eller i loggen', async (t) => {
  const loggar = (['log', 'info', 'warn', 'error', 'debug'] as const).map((namn) => t.mock.method(console, namn, () => {}));
  const fallen: [Svarare, Personfel][] = [
    [nej(401, 'ej_inloggad'), 'utloggad'], [nej(403, 'nekad'), 'nekad'], [nej(409, 'inaktuell'), 'inaktuell'],
    [nej(404, 'saknas'), 'borta'], [nej(409, 'person_raderas'), 'borta'], [nej(409, 'raderad'), 'borta'],
    [nej(409, 'annan_person'), 'gick_inte'], [nej(400, 'constructor'), 'gick_inte'], [bruten, 'oklart'],
  ];
  for (const [svarare, fel] of fallen) {
    const { ny, hamta } = riggad(svarare, svarare);
    for (const utfall of [await ny(NAMN), await skapaSamtycke('person-1', { hamta })()]) {
      assert.deepEqual(utfall, { lage: 'fel', fel });
      assert.doesNotMatch(JSON.stringify(utfall) + ord.fel[fel], /Provperson/);
    }
  }
  assert.equal(new Set(Object.values(ord.fel)).size, Object.keys(ord.fel).length);

  const { ny, anrop } = riggad();
  for (const namn of ['', '   ', 'a'.repeat(121)]) assert.deepEqual(await ny(namn), { lage: 'fel', fel: 'namnet' });
  assert.equal(anrop.length, 0);
  assert.deepEqual(loggar.map((logg) => logg.mock.callCount()), [0, 0, 0, 0, 0]);
});
