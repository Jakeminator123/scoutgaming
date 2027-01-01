// Försöket bakom valen på ett klipp, mot en påhittad server. Komponenten visar bara det som står här och det som sidan läser om.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Andrad, Granskning, Klippval, Valrad } from '@scout/innehall-rorelsescheman/format';
import type { Klipprad } from '../../klippvalsrutter.ts';
import { klippval as ord } from '../../texter/klippval.ts';
import { arOfardigt, farUnderkannas, farValjas, type Forsokslage, klippforsokFor, klipplaget, klippnyckeln, skapaKlippforsok, VILAR } from '../klippforsok.ts';

const DEALER = 'd0000000-0000-4000-8000-000000000001';
const KORTET = { handling: 'ge-kort', mal: { plats: 2, hand: 1, kort: 1 }, fran: 'A2.3', till: 'A2.3' } as const;
const rorelsen = (nr: number) => ({ slag: 'rorelse', id: `a0000000-0000-4000-8000-00000000000${nr}`, version: 1 }) as const;
const filmen = (nr: number) => ({ slag: 'film', id: `f0000000-0000-4000-8000-00000000000${nr}` }) as const;

const rad = (falt: Partial<Klipprad> = {}): Klipprad => ({
  klipp: rorelsen(1), kort: KORTET, namn: 'Klipp 1', granskning: 'godkand', val: 'variant', listans: 'variant', valt: true, revision: null, fil: null, ...falt,
});
const valrad = (falt: Partial<Valrad> = {}): Valrad => ({
  klipp: rorelsen(1), avtryck: 'a'.repeat(64), kort: KORTET, val: 'forval', vilande: false, lage: 'kvar', revision: 1,
  hurOfta: null, slutord: null, styrs: false, beskrivning: null, stamning: null, ...falt,
});

type Anrop = { vag: string; metod: string; kropp: Record<string, unknown> };
type Svarare = () => Promise<Response>;
const ja = (...andrade: Andrad<Valrad>[]): Svarare => () => Promise.resolve(Response.json({ utfall: 'sparat', andrade }));
const oforandrat = (en: Valrad): Svarare => () => Promise.resolve(Response.json({ utfall: 'oforandrat', andrade: [{ fore: en, efter: en }] }));
const granskat = (granskning: Granskning): Svarare => () => Promise.resolve(Response.json({ utfall: 'sparat', granskning }));
const nej = (status: number, kod: string, mer: object = {}): Svarare => () => Promise.resolve(Response.json({ kod, begaran: 'b', ...mer }, { status }));
const bruten: Svarare = () => Promise.reject(new TypeError('nätet bröts'));

/** Varje anrop tar nästa svar i listan. Ett anrop för mycket fäller provet. */
function riggad(...svaren: Svarare[]) {
  const anrop: Anrop[] = [];
  const hamta: typeof fetch = (vag, val) => {
    anrop.push({ vag: String(vag), metod: String(val?.method), kropp: JSON.parse(String(val?.body)) as Anrop['kropp'] });
    const svar = svaren.shift();
    assert.ok(svar, 'ett anrop för mycket');
    return svar();
  };
  return { anrop, forsok: skapaKlippforsok(DEALER, { hamta }) };
}
const klar = (angras: string | null = null): Forsokslage => ({ ...VILAR, angras });

test('ett val skickas som det färdiga valet, och försöket säger aldrig vad det blev', async () => {
  const klippet = rad({ revision: 4 });
  const { anrop, forsok } = riggad(ja({ fore: valrad({ val: 'variant', revision: 4 }), efter: valrad({ revision: 5 }) }));
  const sedda: Forsokslage[] = [];
  forsok.lyssna(() => sedda.push(forsok.lage()));
  assert.equal(await forsok.valj(klippet, 'forval'), true);
  assert.deepEqual(anrop, [{ vag: '/studio/api/klippval', metod: 'PUT', kropp: { slag: 'val', dealerId: DEALER, klipp: rorelsen(1), val: 'forval', revision: 4 } }]);
  const nyckel = klippnyckeln(klippet);
  assert.deepEqual(sedda, [{ ...VILAR, pagar: nyckel }, klar(nyckel)]);
});

test('ett andra tryck medan svaret väntas skickar inget, vilket klipp det än gäller', async () => {
  const { anrop, forsok } = riggad(ja({ fore: null, efter: valrad() }), ja({ fore: null, efter: valrad({ klipp: rorelsen(2), val: 'bortvald' }) }));
  const annat = rad({ klipp: rorelsen(2) });
  assert.deepEqual(await Promise.all([forsok.valj(rad(), 'forval'), forsok.valj(rad(), 'forval'), forsok.valj(annat, 'bortvald'), forsok.angra()]), [true, false, false, false]);
  assert.equal(anrop.length, 1);
  assert.equal(await forsok.valj(annat, 'bortvald'), true, 'efter svaret går det att trycka igen');
});

test('ett val som redan gäller skickar inget, men ett klipp som ingen har valt går att välja bort', async () => {
  const { anrop, forsok } = riggad(oforandrat(valrad({ val: 'bortvald' })), ja({ fore: null, efter: valrad({ val: 'bortvald' }) }));
  for (const val of ['forval', 'variant', 'bortvald'] as const) assert.equal(await forsok.valj(rad({ val }), val), false, val);
  assert.deepEqual([anrop.length, forsok.lage()], [0, VILAR]);
  // Någon annan hann före med samma val. Servern ändrade inget, så det finns inget att ångra.
  assert.equal(await forsok.valj(rad(), 'bortvald'), true);
  assert.deepEqual(forsok.lage(), VILAR);
  // Inte valt än räknas som bortvalt, men raden finns inte.
  assert.equal(await forsok.valj(rad({ klipp: filmen(1), val: 'bortvald', listans: null, valt: false }), 'bortvald'), true);
  assert.equal(anrop.length, 2);
});

test('en krock, ett tappat svar och ett nej sparar inget att ångra, och varje fel har sin egen mening', async () => {
  const tomt: Svarare = () => Promise.resolve(new Response('<!doctype html>'));
  const halvt: Svarare = () => Promise.resolve(Response.json({ utfall: 'sparat', andrade: [] }));
  const fallen = [
    [nej(409, 'inaktuell'), 'krock'], [nej(404, 'saknas'), 'borta'], [nej(409, 'person_raderas'), 'raderas'], [nej(409, 'raderad'), 'raderas'],
    [nej(401, 'ej_inloggad'), 'utloggad'], [nej(403, 'nekad'), 'nekad'], [nej(422, 'ogiltigt'), 'gick_inte'],
    [bruten, 'utan_svar'], [nej(503, 'lagring'), 'oklart'], [tomt, 'oklart'], [halvt, 'oklart'],
  ] as const;
  for (const [svar, fel] of fallen) {
    // Det förra valet gick bra, så det finns något att ångra före felet.
    const { forsok } = riggad(ja({ fore: null, efter: valrad() }), svar);
    await forsok.valj(rad(), 'forval');
    // Utan svar är nätet borta. Läses sidan om då byter webbläsaren den mot sin egen felsida.
    assert.equal(await forsok.valj(rad({ val: 'forval', revision: 1 }), 'bortvald'), fel !== 'utan_svar', `${fel}: ska sidan läsas om?`);
    assert.deepEqual(forsok.lage(), { pagar: null, sist: { klipp: klippnyckeln(rad()), hande: { slag: 'fel', fel } }, angras: null });
  }
  const meningar = new Set(fallen.map(([, fel]) => ord.hande({ slag: 'fel', fel })));
  assert.equal(meningar.size, new Set(fallen.map(([, fel]) => fel)).size);
});

test('ett klipp som inte passar säger varför, och det förra valet går fortfarande att ångra', async () => {
  const { forsok } = riggad(ja({ fore: null, efter: valrad({ klipp: rorelsen(2) }) }), nej(422, 'passar_inte', { besked: ['for_langt', 'fel_kamera'] }));
  const forra = rad({ klipp: rorelsen(2) });
  await forsok.valj(forra, 'forval');
  await forsok.valj(rad(), 'forval');
  const { sist, angras } = forsok.lage();
  assert.deepEqual([sist?.hande, angras], [{ slag: 'passar_inte', besked: ['for_langt', 'fel_kamera'] }, klippnyckeln(forra)]);
  assert.equal(ord.hande(sist!.hande), 'Klippet passar inte här, för det är för långt och det är filmat från ett annat håll. Inget är ändrat.');
});

test('Ångra går en gång, med en begäran per ändrad rad i svarets ordning och revisionen ur svaret', async () => {
  const gamla = valrad({ klipp: rorelsen(2), val: 'forval', revision: 7, beskrivning: 'Lugnt.', styrs: true });
  const egna = valrad({ val: 'variant', revision: 2, hurOfta: 'sallan', slutord: 'b' });
  const { anrop, forsok } = riggad(
    ja({ fore: egna, efter: { ...egna, val: 'forval', hurOfta: null, slutord: null, revision: 3 } }, { fore: gamla, efter: { ...gamla, val: 'variant', revision: 8 } }),
    ja({ fore: null, efter: valrad({ revision: 4 }) }), ja({ fore: null, efter: valrad({ klipp: rorelsen(2), revision: 9 }) }),
  );
  await forsok.valj(rad({ revision: 2 }), 'forval');
  assert.equal(await forsok.angra(), true);
  const lika = { slag: 'val', dealerId: DEALER, stamning: null };
  assert.deepEqual(anrop.slice(1).map(({ kropp }) => kropp), [
    { ...lika, klipp: rorelsen(1), revision: 3, val: 'variant', hurOfta: 'sallan', slutord: 'b', styrs: false, beskrivning: null },
    // Bara raden som blir förval igen säger att kortet inte har något.
    { ...lika, klipp: rorelsen(2), revision: 8, val: 'forval', visatForval: null, hurOfta: null, slutord: null, styrs: true, beskrivning: 'Lugnt.' },
  ]);
  assert.deepEqual(forsok.lage(), { ...VILAR, sist: { klipp: klippnyckeln(rad()), hande: { slag: 'angrat' } } });
  assert.equal(await forsok.angra(), false);
});

test('Ångra på en ny rad ger klippet det som gällde, också när listans är ett annat', async () => {
  // Har dealern ett annat klipp som förval är listans förval variant.
  for (const [klipp, listans, gallde] of [
    [rorelsen(1), 'variant', 'variant'], [rorelsen(1), 'forval', 'variant'], [filmen(1), 'forval', 'forval'], [filmen(1), 'forval', 'variant'],
  ] as const) {
    const { anrop, forsok } = riggad(ja({ fore: null, efter: valrad({ klipp, val: 'bortvald' }) }), ja({ fore: null, efter: valrad({ klipp, revision: 2 }) }));
    await forsok.valj(rad({ klipp, listans, val: gallde }), 'bortvald');
    await forsok.angra();
    assert.deepEqual(anrop[1]!.kropp, { slag: 'val', dealerId: DEALER, klipp, revision: 1, val: gallde, ...(gallde === 'forval' && { visatForval: null }) }, `${klipp.slag}, listans ${listans} och ${gallde}`);
  }
});

test('det första valet på ett klipp som inget gällde för går inte att ångra, för servern gör det aldrig nytt igen. Nästa val går', async () => {
  for (const klipp of [rorelsen(1), filmen(1)]) {
    const utan = rad({ klipp, val: 'bortvald', listans: null, valt: false });
    for (const val of ['forval', 'variant', 'bortvald'] as const) {
      const efter = valrad({ klipp, val });
      // Ett annat klipp valdes strax före. Dess Ångra får inte stå kvar.
      const annat = valrad({ klipp: rorelsen(2), val: 'variant', revision: 4 });
      const { anrop, forsok } = riggad(
        ja({ fore: annat, efter: { ...annat, val: 'bortvald', revision: 5 } }), ja({ fore: null, efter }),
        ja({ fore: efter, efter: { ...efter, val: val === 'variant' ? 'forval' : 'variant', revision: 2 } }),
      );
      await forsok.valj(rad({ klipp: rorelsen(2), revision: 4 }), 'bortvald');
      assert.equal(await forsok.valj(utan, val), true);
      assert.deepEqual([forsok.lage(), await forsok.angra(), anrop.length], [VILAR, false, 2], `${klipp.slag} ${val}`);
      const nu = rad({ klipp, val, listans: null, revision: 1 });
      await forsok.valj(nu, val === 'variant' ? 'forval' : 'variant');
      assert.equal(forsok.lage().angras, klippnyckeln(nu));
    }
  }
});

test('har raden redan blivit som förut utan att Ångra gjorde det är det en krock, och ingen fler rad skickas', async () => {
  const fore = valrad({ val: 'variant', revision: 1 });
  const andra = valrad({ klipp: rorelsen(2) });
  const { anrop, forsok } = riggad(ja({ fore, efter: valrad({ revision: 2 }) }, { fore: andra, efter: { ...andra, val: 'variant', revision: 2 } }), oforandrat({ ...fore, revision: 3 }));
  await forsok.valj(rad({ revision: 1 }), 'forval');
  assert.equal(await forsok.angra(), true);
  assert.deepEqual([anrop.length, forsok.lage()], [2, { pagar: null, sist: { klipp: klippnyckeln(rad()), hande: { slag: 'fel', fel: 'krock' } }, angras: null }]);
});

test('ett Ångra vars svar tappades går att pröva igen, och är gjort också när servern svarar att inget ändrades', async () => {
  const fore = valrad({ val: 'variant', revision: 1 });
  const { anrop, forsok } = riggad(ja({ fore, efter: valrad({ revision: 2 }) }), bruten, oforandrat({ ...fore, revision: 3 }));
  await forsok.valj(rad({ revision: 1 }), 'forval');
  assert.equal(await forsok.angra(), false, 'utan svar läses sidan inte om');
  assert.deepEqual(forsok.lage(), { pagar: null, sist: { klipp: klippnyckeln(rad()), hande: { slag: 'fel', fel: 'utan_svar' } }, angras: klippnyckeln(rad()) });
  assert.equal(await forsok.angra(), true);
  assert.deepEqual([anrop[2]!.kropp, forsok.lage().sist?.hande, forsok.lage().angras], [anrop[1]!.kropp, { slag: 'angrat' }, null]);
});

test('Ångra som stannar halvvägs säger det, och bara ett tappat svar går att pröva igen från raden där det stannade', async () => {
  const tva = [{ fore: valrad({ val: 'variant' }), efter: valrad({ revision: 2 }) }, { fore: valrad({ klipp: rorelsen(2) }), efter: valrad({ klipp: rorelsen(2), val: 'variant', revision: 2 }) }];
  const tillbaka = ja({ fore: null, efter: valrad({ revision: 3 }) });
  const { anrop, forsok } = riggad(ja(...tva), tillbaka, bruten, tillbaka);
  await forsok.valj(rad({ revision: 1 }), 'forval');
  assert.equal(await forsok.angra(), false);
  assert.deepEqual(forsok.lage(), { pagar: null, sist: { klipp: klippnyckeln(rad()), hande: { slag: 'halvvags', fel: 'utan_svar' } }, angras: klippnyckeln(rad()) });
  await forsok.angra();
  assert.deepEqual(anrop.slice(1).map(({ kropp }) => kropp.klipp), [rorelsen(1), rorelsen(2), rorelsen(2)]);
  assert.deepEqual([anrop[3]!.kropp, forsok.lage().angras], [anrop[2]!.kropp, null]);

  const krock = riggad(ja(...tva), tillbaka, nej(409, 'inaktuell'));
  await krock.forsok.valj(rad({ revision: 1 }), 'forval');
  await krock.forsok.angra();
  assert.deepEqual([krock.forsok.lage().sist?.hande, krock.forsok.lage().angras], [{ slag: 'halvvags', fel: 'krock' }, null]);
  const halvvags = (fel: 'krock' | 'oklart' | 'utan_svar') => ord.hande({ slag: 'halvvags', fel });
  assert.deepEqual([halvvags('krock') === halvvags('oklart'), halvvags('oklart') === halvvags('utan_svar')], [false, true]);
});

test('en dockas rörelse: Godkänn är förval på ett kort utan förval och annars variant, och Underkänn är bortvald', async () => {
  const ny = rad({ granskning: 'ny', val: 'bortvald', listans: null, valt: false });
  for (const [svar, andra, val] of [
    ['godkand', 'bortvald', 'forval'], ['godkand', 'variant', 'forval'], ['godkand', 'forval', 'variant'], ['underkand', 'forval', 'bortvald'],
  ] as const) {
    const { anrop, forsok } = riggad(ja({ fore: null, efter: valrad({ val }) }));
    assert.equal(await forsok.granska(ny, svar, [rad({ klipp: rorelsen(2), val: andra }), ny]), true);
    // Ett förval tar bara en ledig plats: kortet kan ha fått ett annat sedan det visades.
    assert.deepEqual(anrop.map(({ vag, kropp }) => [vag, kropp.val, kropp.visatForval]), [['/studio/api/klippval', val, val === 'forval' ? null : undefined]], `${svar} bredvid ${andra}`);
    // Raden säger vad klippet blev. Ångra hade gjort det bortvalt, vad ägaren än svarade.
    assert.deepEqual(forsok.lage(), VILAR);
  }
});

test('ett filmklipp går genom granskningen med det som skärmen visade, samma svar skickas inte, och inget går att ångra', async () => {
  const ny = rad({ klipp: filmen(1), granskning: 'ny', val: 'bortvald', listans: null, valt: false });
  const { anrop, forsok } = riggad(ja({ fore: null, efter: valrad({ klipp: filmen(2) }) }), granskat('godkand'), granskat('underkand'), nej(409, 'inaktuell'));
  await forsok.valj(rad({ klipp: filmen(2) }), 'forval');
  assert.equal(await forsok.granska(ny, 'godkand', [ny]), true);
  assert.deepEqual(anrop[1], { vag: `/studio/api/klipp/${filmen(1).id}/granska`, metod: 'POST', kropp: { dealerId: DEALER, sag: 'ny', svar: 'godkand' } });
  assert.deepEqual(forsok.lage(), VILAR);
  // Servern svarade med något annat än det begärda: då är det oklart vad som gäller.
  await forsok.granska(ny, 'godkand', [ny]);
  assert.deepEqual(forsok.lage().sist?.hande, { slag: 'fel', fel: 'oklart' });
  await forsok.granska(ny, 'underkand', [ny]);
  assert.deepEqual(forsok.lage().sist?.hande, { slag: 'fel', fel: 'krock' });
  assert.equal(await forsok.granska(rad({ klipp: filmen(1) }), 'godkand', []), false);
});

test('läget: en underkänd film går inte att välja men en bortvald rörelse går, och servern delar aldrig ett försök mellan besökare', () => {
  const laget = (falt: Partial<Klipprad>) => [klipplaget(rad(falt)), farValjas(rad(falt))];
  for (const val of ['forval', 'variant', 'bortvald'] satisfies Klippval[]) assert.deepEqual(laget({ val }), [val, true]);
  assert.deepEqual(laget({ granskning: 'underkand', val: 'bortvald' }), ['bortvald', true]);
  assert.deepEqual(laget({ klipp: filmen(1), granskning: 'underkand', val: 'bortvald' }), ['underkant', false]);
  assert.deepEqual(laget({ granskning: 'ny', val: 'bortvald', listans: null, valt: false }), ['nytt', false]);
  assert.deepEqual(laget({ klipp: filmen(1), granskning: 'ny', val: 'forval', listans: 'forval' }), ['nytt-med', false]);
  assert.deepEqual(laget({ klipp: filmen(1), val: 'bortvald', listans: null, valt: false }), ['inte-valt', true]);
  assert.equal(new Set(Object.values(ord.lagen)).size, 7);

  // Bara ett godkänt filmklipp går att underkänna igen, och bara dockans egna klipp utan fil stoppar Lägg ut, tills de är bortvalda.
  assert.deepEqual((['ny', 'godkand', 'underkand'] as const).map((granskning) => farUnderkannas(rad({ klipp: filmen(1), granskning }))), [false, true, false]);
  assert.equal(farUnderkannas(rad()), false);
  const eget = { listans: null, fil: null };
  assert.deepEqual((['forval', 'variant', 'bortvald'] as const).map((val) => arOfardigt(rad({ ...eget, val }))), [true, true, false]);
  for (const annat of [{ listans: 'forval' }, { fil: 'ge-kort' }, { granskning: 'ny', val: 'bortvald', valt: false }, { klipp: filmen(1) }] satisfies Partial<Klipprad>[]) {
    assert.equal(arOfardigt(rad({ ...eget, ...annat })), false, JSON.stringify(annat));
  }
  assert.notEqual(klippforsokFor(DEALER), klippforsokFor(DEALER));
});
