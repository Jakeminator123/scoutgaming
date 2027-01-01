import assert from 'node:assert/strict';
import { test } from 'node:test';
import { nyDealer, personer } from '../../../../texter/personer.ts';
import { type Dealerfel, type Knytfel, skapaKnytning, skapaNyFilmdealer } from '../dealerforsok.ts';

const NAMN = 'Provdealer A';
type Kropp = Record<string, string>;
type Svarare = (kropp: Kropp) => Promise<Response>;

const ja: Svarare = ({ id }) => Promise.resolve(Response.json({ dealer: { id } }));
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
  return { anrop, ny: skapaNyFilmdealer({ hamta, nyttId: () => `id-${++nr}` }), idn: () => anrop.map(({ kropp }) => kropp.id) };
}

test('ett tappat svar ger samma id igen, ett ja ger id:t, och sedan får samma namn ett nytt', async () => {
  const annans: Svarare = () => Promise.resolve(Response.json({ dealer: { id: 'id-9' } }));
  for (const tappat of [bruten, nej(503, 'lagring'), annans]) {
    const { ny, idn, anrop } = riggad(tappat);
    assert.deepEqual(await ny(NAMN), { lage: 'fel', fel: 'oklart' });
    // Samma namn, skrivet på ett annat sätt, är samma dealer.
    assert.deepEqual(await ny(`  ${NAMN.replace(' ', '   ')} `), { lage: 'klar', id: 'id-1' });
    assert.deepEqual(await ny(NAMN), { lage: 'klar', id: 'id-2' });
    assert.deepEqual(idn(), ['id-1', 'id-1', 'id-2']);
    assert.deepEqual(anrop[1], { vag: '/studio/api/dealrar', kropp: { id: 'id-1', namn: NAMN, slag: 'film' } });
  }
});

test('två tryck ger en fråga, och efteråt går det att trycka igen', async () => {
  const { ny, anrop } = riggad();
  assert.deepEqual(await Promise.all([ny(NAMN), ny(NAMN)]), [{ lage: 'klar', id: 'id-1' }, { lage: 'pagar' }]);
  assert.equal(anrop.length, 1);
  assert.equal((await ny(NAMN)).lage, 'klar');
});

test('varje nej har sin mening, ett namn som inte duger skickas aldrig, och namnet står varken i ett fel eller i loggen', async (t) => {
  const loggar = (['log', 'info', 'warn', 'error', 'debug'] as const).map((namn) => t.mock.method(console, namn, () => {}));
  const fallen: [Svarare, Dealerfel][] = [
    [nej(401, 'ej_inloggad'), 'utloggad'], [nej(403, 'nekad'), 'nekad'], [nej(422, 'ogiltigt'), 'gick_inte'],
    [nej(409, 'personens_namn'), 'personens_namn'], [nej(409, 'inaktuell'), 'gick_inte'], [nej(400, 'constructor'), 'gick_inte'], [bruten, 'oklart'],
  ];
  for (const [svarare, fel] of fallen) {
    const utfall = await riggad(svarare).ny(NAMN);
    assert.deepEqual(utfall, { lage: 'fel', fel });
    const mening = fel === 'personens_namn' ? nyDealer.film.personensNamn : personer.fel[fel];
    assert.match(mening, /\.$/);
    assert.doesNotMatch(JSON.stringify(utfall) + mening, /Provdealer/);
  }
  const { ny, anrop } = riggad();
  for (const namn of ['', '   ', 'a'.repeat(121)]) assert.deepEqual(await ny(namn), { lage: 'fel', fel: 'namnet' });
  assert.equal(anrop.length, 0);
  assert.deepEqual(loggar.map((logg) => logg.mock.callCount()), [0, 0, 0, 0, 0]);
});

test('Knyt en dealer skickar bara personens id, två tryck ger en fråga, och varje nej har sin mening', async () => {
  const anrop: { vag: string; kropp: unknown }[] = [];
  const med = (svara: () => Promise<Response>) => skapaKnytning('person-1', {
    hamta: (vag, val) => {
      anrop.push({ vag: String(vag), kropp: JSON.parse(String(val?.body)) });
      return svara();
    },
  });
  const knyt = med(() => Promise.resolve(Response.json({ dealer: { id: 'dealer-1' } })));
  assert.deepEqual(await Promise.all([knyt('dealer-1'), knyt('dealer-1')]), [{ lage: 'klar' }, { lage: 'pagar' }]);
  assert.deepEqual(anrop, [{ vag: '/studio/api/dealrar/dealer-1/person', kropp: { person: 'person-1' } }]);
  // Ett ja om en annan dealer är inget ja.
  assert.deepEqual(await knyt('dealer-2'), { lage: 'fel', fel: 'oklart' });
  const fallen: [number, string, Knytfel][] = [
    [401, 'ej_inloggad', 'utloggad'], [403, 'nekad', 'nekad'], [404, 'saknas', 'borta'], [409, 'samtycke_saknas', 'samtycke'], [409, 'raderad', 'samtycke'],
    [409, 'inaktuell', 'gor-klart'], [409, 'annan_person', 'annan'], [422, 'ogiltigt', 'gick_inte'], [400, 'constructor', 'gick_inte'], [503, 'lagring', 'oklart'],
  ];
  for (const [status, kod, fel] of fallen) {
    assert.deepEqual(await med(() => Promise.resolve(Response.json({ kod }, { status })))('dealer-1'), { lage: 'fel', fel }, kod);
    assert.match(personer.knyt.fel[fel], /^\p{Lu}.+\.$/u);
  }
  assert.match(personer.knyt.fel['gor-klart'], /^Gör klart dockan eller filmen först\./);
});
