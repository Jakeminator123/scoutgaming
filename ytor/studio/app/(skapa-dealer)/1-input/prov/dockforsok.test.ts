import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Dockbrist, Dockprov } from '@scout/innehall-dockor/format';
import type { Dockfraga } from '../../../../dockrutter.ts';
import { taEmotDocka } from '../../../../texter/docka.ts';
import { dockbesked } from '../../../../texter/dockbesked.ts';
import { dockadress, type Dockfel, fragaOmDocka, provaIFliken, skapaDockforsok } from '../dockforsok.ts';

const NAMN = 'Provdocka Dolsk';
const VAL = { namn: NAMN, fil: 'fil-1', person: null, bilder: [] };
type Svarare = (kropp: Dockfraga) => Promise<Response>;

const ja: Svarare = ({ id }) => Promise.resolve(Response.json({ dealer: { id }, jobb: { id: 'jobb-1' } }));
const nej = (status: number, kod: string): Svarare => () => Promise.resolve(Response.json({ kod, begaran: 'b' }, { status }));
const bruten: Svarare = ({ namn }) => Promise.reject(new TypeError(`nätet bröts för ${namn}`));

/** En påhittad server. Varje anrop tar nästa svar i listan, och sedan ett ja. Id:na är id-1, id-2 och så vidare. */
function riggad(...svaren: Svarare[]) {
  const anrop: { vag: string; kropp: Dockfraga }[] = [];
  let nr = 0;
  const hamta: typeof fetch = (vag, val) => {
    const kropp = JSON.parse(String(val?.body)) as Dockfraga;
    anrop.push({ vag: String(vag), kropp });
    return (svaren.shift() ?? ja)(kropp);
  };
  return { anrop, ny: skapaDockforsok({ hamta, nyttId: () => `id-${++nr}` }), idn: () => anrop.map(({ kropp }) => kropp.id) };
}

test('ett tappat svar ger samma id igen, dubbla tryck en fråga, och en annan fil eller ett annat svar ett nytt id', async () => {
  const annans: Svarare = () => Promise.resolve(Response.json({ dealer: { id: 'id-9' }, jobb: { id: 'jobb-1' } }));
  const utanJobb: Svarare = ({ id }) => Promise.resolve(Response.json({ dealer: { id } }));
  for (const tappat of [bruten, nej(503, 'lagring'), annans, utanJobb]) {
    const { ny, idn, anrop } = riggad(tappat);
    assert.deepEqual(await ny(VAL), { lage: 'fel', fel: 'oklart' });
    assert.deepEqual(await Promise.all([ny({ ...VAL, namn: ` ${NAMN}  ` }), ny(VAL)]), [{ lage: 'klar', dealer: 'id-1' }, { lage: 'pagar' }]);
    assert.deepEqual(anrop[1], { vag: '/studio/api/dockor', kropp: { ...VAL, id: 'id-1', handprofil: null } });
    for (const andrat of [{}, { fil: 'fil-2' }, { person: 'person-1' }, { person: 'person-1', bilder: ['bild-1'] }]) await ny({ ...VAL, ...andrat });
    assert.deepEqual(idn(), ['id-1', 'id-1', 'id-2', 'id-3', 'id-4', 'id-5']);
  }
});

test('den valda storleken följer med i frågan från steg 2, med samma dealer och fil', async () => {
  const anrop: unknown[] = [];
  const hamta: typeof fetch = (_vag, val) => {
    anrop.push(JSON.parse(String(val?.body)));
    return Promise.resolve(Response.json({ dealer: { id: 'id-1' }, jobb: { id: 'jobb-2' } }));
  };
  const fraga: Dockfraga = { ...VAL, id: 'id-1', handprofil: 'kvinna' };
  assert.deepEqual(await fragaOmDocka(fraga, hamta), { lage: 'klar', dealer: 'id-1' });
  assert.deepEqual(anrop, [fraga]);
});

test('varje nej har sin mening, ett namn som inte duger skickas aldrig, och namnet står varken i ett fel, i adressen eller i loggen', async (t) => {
  const loggar = (['log', 'info', 'warn', 'error', 'debug'] as const).map((namn) => t.mock.method(console, namn, () => {}));
  const fallen: [Svarare, Dockfel][] = [
    [nej(401, 'ej_inloggad'), 'utloggad'], [nej(403, 'nekad'), 'nekad'], [nej(409, 'personens_namn'), 'personens_namn'], [nej(404, 'saknas'), 'saknas'],
    [nej(409, 'samtycke_saknas'), 'samtycke'], [nej(409, 'person_raderas'), 'samtycke'], [nej(409, 'inaktuell'), 'gick_inte'],
    [nej(422, 'ogiltigt'), 'gick_inte'], [nej(400, 'constructor'), 'gick_inte'], [bruten, 'oklart'],
  ];
  for (const [svarare, fel] of fallen) {
    const utfall = await riggad(svarare).ny(VAL);
    assert.deepEqual(utfall, { lage: 'fel', fel });
    assert.match(taEmotDocka.fel[fel], /^\p{Lu}.+\.$/u);
    assert.doesNotMatch(JSON.stringify(utfall) + taEmotDocka.fel[fel], /Dolsk/);
  }
  const { ny, anrop } = riggad();
  for (const namn of ['', '   ', 'a'.repeat(121)]) assert.deepEqual(await ny({ ...VAL, namn }), { lage: 'fel', fel: 'namnet' });
  assert.equal(anrop.length, 0);
  assert.equal(dockadress('id-1', 'fil-1'), '/2-docka?dealer=id-1&fil=fil-1');
  assert.deepEqual(loggar.map((logg) => logg.mock.callCount()), [0, 0, 0, 0, 0]);
});

test('kontrollen i fliken säger en egen mening per brist, grönt är ingen, och utan kontroll eller fil går inget att skicka', async () => {
  const BRISTER: readonly Dockbrist[] = ['olaslig', 'ror-sig-inte', 'for-tung', 'ogon-mun', 'handstorlek'];
  assert.deepEqual(Object.keys(dockbesked).sort(), [...BRISTER].sort());
  assert.equal(new Set(Object.values(dockbesked)).size, BRISTER.length);
  for (const mening of Object.values(dockbesked)) assert.match(mening, /^\p{Lu}.+\.$/u);
  const fil = new Blob(['en påhittad docka']);
  const med = (prov: Dockprov) => provaIFliken(fil, () => Promise.resolve({ provaDockfil: () => prov }));
  for (const brist of ['olaslig', 'ror-sig-inte', 'for-tung'] as const) assert.deepEqual(await med({ lage: 'nekad', brist }), { nekad: true, meningar: [dockbesked[brist]], valjSen: false });
  const mottagen = { lage: 'mottagen', profil: null, narmast: 'man', kallhojdMm: 1720 } as const;
  // Meningen ber om en handstorlek, och valet finns först på steg 2. valjSen ger raden som säger det.
  for (const [brister, valjSen] of [[[], false], [['ogon-mun'], false], [['ogon-mun', 'handstorlek'], true]] as const) {
    assert.deepEqual(await med({ ...mottagen, brister }), { nekad: false, meningar: brister.map((brist) => dockbesked[brist]), valjSen });
  }
  const nekat = (mening: string) => ({ nekad: true, meningar: [mening], valjSen: false });
  assert.deepEqual(await provaIFliken(fil, () => Promise.reject(new Error('inget nät'))), nekat(taEmotDocka.ingenKontroll));
  const borta = Object.assign(new Blob(['x']), { arrayBuffer: () => Promise.reject(new Error('flyttad')) });
  assert.deepEqual(await provaIFliken(borta), nekat(dockbesked.olaslig));
  // Den riktiga kontrollen, så som fliken hämtar den.
  assert.deepEqual(await provaIFliken(fil), nekat(dockbesked.olaslig));
});
