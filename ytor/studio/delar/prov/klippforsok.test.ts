// Försöket bakom valen på ett klipp, mot en påhittad server. Komponenten visar bara det som står här och det som sidan läser om.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Andrad, Granskning, Klippval, Kortrad, Valfalt, Valrad } from '@scout/innehall-rorelsescheman/format';
import type { Klipprad, Kortdirektiv } from '../../klippvalsrutter.ts';
import { klippval as ord } from '../../texter/klippval.ts';
import {
  arOfardigt, farUnderkannas, farValjas, type Forsokslage, klippforsokFor, klipplaget, klippnyckeln, kortnyckeln, type Osparat, skapaKlippforsok, TEXTGRANS, VILAR,
} from '../klippforsok.ts';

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

/** Ett förval har aldrig en egen text. */
const KORTETS = { beskrivning: null, stamning: null, styrs: false };

type Anrop = { vag: string; metod: string; kropp: Record<string, unknown>; overlever: boolean };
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
    anrop.push({ vag: String(vag), metod: String(val?.method), kropp: JSON.parse(String(val?.body)) as Anrop['kropp'], overlever: val?.keepalive === true });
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
  assert.deepEqual(anrop, [{ vag: '/studio/api/klippval', metod: 'PUT', overlever: false, kropp: { slag: 'val', dealerId: DEALER, klipp: rorelsen(1), val: 'forval', revision: 4, ...KORTETS } }]);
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
    assert.deepEqual(forsok.lage(), { ...VILAR, sist: { klipp: klippnyckeln(rad()), hande: { slag: 'fel', fel } }, angras: null });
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

test('Ångra går en gång, i en enda begäran med varje ändrad rad som den var, och revisionen ur svaret', async () => {
  const gamla = valrad({ klipp: rorelsen(2), val: 'forval', revision: 7, beskrivning: 'Lugnt.', styrs: true });
  const egna = valrad({ val: 'variant', revision: 2, hurOfta: 'sallan', slutord: 'b' });
  const efter = [{ ...egna, val: 'forval', hurOfta: null, slutord: null, revision: 3 }, { ...gamla, val: 'variant', revision: 8 }] as const;
  const { anrop, forsok } = riggad(
    ja({ fore: egna, efter: efter[0] }, { fore: gamla, efter: efter[1] }),
    ja({ fore: efter[0], efter: { ...egna, revision: 4 } }, { fore: efter[1], efter: { ...gamla, revision: 9 } }),
  );
  await forsok.valj(rad({ revision: 2 }), 'forval');
  assert.equal(await forsok.angra(), true);
  assert.deepEqual(anrop.slice(1).map(({ kropp }) => kropp), [{
    slag: 'aterstall', dealerId: DEALER, rader: [
      { klipp: rorelsen(1), revision: 3, kort: KORTET, val: 'variant', hurOfta: 'sallan', slutord: 'b', styrs: false, beskrivning: null, stamning: null },
      { klipp: rorelsen(2), revision: 8, kort: KORTET, val: 'forval', hurOfta: null, slutord: null, styrs: true, beskrivning: 'Lugnt.', stamning: null },
    ],
  }]);
  assert.deepEqual(forsok.lage(), { ...VILAR, sist: { klipp: klippnyckeln(rad()), hande: { slag: 'angrat' } } });
  assert.equal(await forsok.angra(), false);
});

test('Ångra på en ny rad ger klippet kortet och valet som gällde, också när listans är ett annat, och tomma fält', async () => {
  // Har dealern ett annat klipp som förval är listans förval variant.
  for (const [klipp, listans, gallde] of [
    [rorelsen(1), 'variant', 'variant'], [rorelsen(1), 'forval', 'variant'], [filmen(1), 'forval', 'forval'], [filmen(1), 'forval', 'variant'],
  ] as const) {
    const { anrop, forsok } = riggad(ja({ fore: null, efter: valrad({ klipp, val: 'bortvald' }) }), ja({ fore: null, efter: valrad({ klipp, revision: 2 }) }));
    await forsok.valj(rad({ klipp, listans, val: gallde }), 'bortvald');
    await forsok.angra();
    assert.deepEqual(anrop[1]!.kropp, { slag: 'aterstall', dealerId: DEALER, rader: [{ klipp, revision: 1, kort: KORTET, val: gallde, ...TOMMA }] }, `${klipp.slag}, listans ${listans} och ${gallde}`);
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
  assert.deepEqual([anrop.length, forsok.lage()], [2, { ...VILAR, sist: { klipp: klippnyckeln(rad()), hande: { slag: 'fel', fel: 'krock' } }, angras: null }]);
});

test('ett Ångra vars svar tappades går att pröva igen, och är gjort också när servern svarar att inget ändrades', async () => {
  const fore = valrad({ val: 'variant', revision: 1 });
  const { anrop, forsok } = riggad(ja({ fore, efter: valrad({ revision: 2 }) }), bruten, oforandrat({ ...fore, revision: 3 }));
  await forsok.valj(rad({ revision: 1 }), 'forval');
  assert.equal(await forsok.angra(), false, 'utan svar läses sidan inte om');
  assert.deepEqual(forsok.lage(), { ...VILAR, sist: { klipp: klippnyckeln(rad()), hande: { slag: 'fel', fel: 'utan_svar' } }, angras: klippnyckeln(rad()) });
  assert.equal(await forsok.angra(), true);
  assert.deepEqual([anrop[2]!.kropp, forsok.lage().sist?.hande, forsok.lage().angras], [anrop[1]!.kropp, { slag: 'angrat' }, null]);
});

test('Ångra är allt eller inget: en krock på en av raderna är en krock för båda, och efter den finns inget kvar att ångra', async () => {
  const tva = [{ fore: valrad({ val: 'variant' }), efter: valrad({ revision: 2 }) }, { fore: valrad({ klipp: rorelsen(2) }), efter: valrad({ klipp: rorelsen(2), val: 'variant', revision: 2 }) }];
  const { anrop, forsok } = riggad(ja(...tva), nej(409, 'inaktuell'));
  await forsok.valj(rad({ revision: 1 }), 'forval');
  assert.equal(await forsok.angra(), true);
  // En enda begäran bär båda raderna, så servern kan inte lägga tillbaka den ena utan den andra.
  assert.deepEqual([anrop.length, (anrop[1]!.kropp.rader as unknown[]).length], [2, 2]);
  assert.deepEqual(forsok.lage(), { ...VILAR, sist: { klipp: klippnyckeln(rad()), hande: { slag: 'fel', fel: 'krock' } }, angras: null });
  assert.equal(await forsok.angra(), false);
});

test('ett förval som viker med en stämning som rutten inte tar emot går inte att ge tillbaka, så då erbjuds inget Ångra', async () => {
  // Varje fält måste stå med när en rad läggs tillbaka. En halv Ångra hade lämnat två förval eller inget.
  const gamla = valrad({ klipp: rorelsen(2), val: 'forval', revision: 7, stamning: 'busig' });
  const egna = valrad({ val: 'variant', revision: 2 });
  const { anrop, forsok } = riggad(ja({ fore: egna, efter: { ...egna, val: 'forval', revision: 3 } }, { fore: gamla, efter: { ...gamla, val: 'variant', revision: 8 } }));
  assert.equal(await forsok.valj(rad({ revision: 2 }), 'forval'), true);
  assert.deepEqual([forsok.lage(), await forsok.angra(), anrop.length], [VILAR, false, 1]);
});

test('Förval från ett kort bär förvalet som skärmen visar där, så att ett nyare aldrig skrivs över', async () => {
  const visat = rad({ klipp: rorelsen(2), val: 'forval', revision: 7 });
  const klippet = rad({ revision: 2 });
  const svar = () => ja({ fore: valrad({ val: 'variant', revision: 2 }), efter: valrad({ revision: 3 }) });
  const { anrop, forsok } = riggad(svar(), svar(), svar(), nej(409, 'inaktuell'));
  await forsok.valj(klippet, 'forval', [klippet, visat]);
  await forsok.valj(klippet, 'forval', [klippet, rad({ klipp: rorelsen(3), val: 'bortvald' })]);
  // Variant och Välj bort rör inget annat klipp, och utan kortets klipp prövas inget.
  await forsok.valj(klippet, 'bortvald', [klippet, visat]);
  assert.deepEqual(anrop.map(({ kropp }) => kropp.visatForval), [{ klipp: rorelsen(2), revision: 7 }, null, undefined]);
  // Gäller ett annat förval nu svarar servern med en krock, och inget är sparat.
  await forsok.valj(klippet, 'forval', [klippet, visat]);
  assert.deepEqual(forsok.lage().sist?.hande, { slag: 'fel', fel: 'krock' });
});

// Flytten till ett annat kort -----------------------------------------------------------------------------------------------

const HEMKORTET = { ...KORTET, handling: 'hand-hem' } as const;

test('en flytt är en begäran med kortet, valet och förvalet som skärmen visade, och Ångra lägger tillbaka varje rad i en enda', async () => {
  const forval = valrad({ klipp: rorelsen(2), kort: HEMKORTET, val: 'forval', revision: 7, beskrivning: 'Lugnt.' });
  const flyttad = valrad({ kort: HEMKORTET, val: 'forval', revision: 1 });
  const vek = { ...forval, val: 'variant', revision: 8 } as const;
  const { anrop, forsok } = riggad(
    ja({ fore: null, efter: flyttad }, { fore: forval, efter: vek }),
    ja({ fore: flyttad, efter: valrad({ val: 'variant', revision: 2 }) }, { fore: vek, efter: { ...forval, revision: 9 } }),
  );
  // Listans klipp har ingen rad än. Före flytten var det variant på sitt eget kort.
  const klippet = rad({ listans: 'forval', val: 'variant' });
  const nyckel = klippnyckeln(klippet);
  const visat = { klipp: rorelsen(2), revision: 7 };
  assert.equal(await forsok.flytta(klippet, HEMKORTET, 'forval', visat), true);
  assert.deepEqual(anrop[0], {
    vag: '/studio/api/klippval', metod: 'PUT', overlever: false,
    kropp: { slag: 'flytt', dealerId: DEALER, klipp: rorelsen(1), kort: HEMKORTET, val: 'forval', revision: null, visatForval: visat, ...KORTETS },
  });
  // Raden står på ett annat kort nu, så meningen säger vad som hände.
  assert.deepEqual(forsok.lage(), { ...VILAR, sist: { klipp: nyckel, hande: { slag: 'flyttat' } }, angras: nyckel });
  assert.equal(ord.hande({ slag: 'flyttat' }), 'Klippet ligger nu på det här kortet.');

  assert.equal(await forsok.angra(), true);
  assert.deepEqual(anrop[1]!.kropp, {
    slag: 'aterstall', dealerId: DEALER, rader: [
      // Klippet hade ingen rad, så kortet och valet är de som skärmen visade före flytten.
      { klipp: rorelsen(1), revision: 1, kort: KORTET, val: 'variant', ...TOMMA },
      { klipp: rorelsen(2), revision: 8, kort: HEMKORTET, val: 'forval', ...TOMMA, beskrivning: 'Lugnt.' },
    ],
  });
  assert.deepEqual([anrop.length, forsok.lage().sist?.hande, forsok.lage().angras, await forsok.angra()], [2, { slag: 'angrat' }, null, false]);
});

test('en flytt som blir variant skickar inga fält, och ett klipp som aldrig har haft ett val går ändå att flytta tillbaka', async () => {
  const flyttad = valrad({ kort: HEMKORTET, val: 'variant', revision: 1 });
  const { anrop, forsok } = riggad(ja({ fore: null, efter: flyttad }), ja({ fore: flyttad, efter: valrad({ val: 'bortvald', revision: 2 }) }));
  const ovalt = rad({ val: 'bortvald', listans: null, valt: false });
  await forsok.flytta(ovalt, HEMKORTET, 'variant', null);
  assert.deepEqual(anrop[0]!.kropp, { slag: 'flytt', dealerId: DEALER, klipp: rorelsen(1), kort: HEMKORTET, val: 'variant', revision: null, visatForval: null });
  // Ett val på ett sådant klipp går inte att ångra, men här är det kortet som ska tillbaka.
  assert.equal(forsok.lage().angras, klippnyckeln(ovalt));
  await forsok.angra();
  assert.deepEqual(anrop[1]!.kropp, { slag: 'aterstall', dealerId: DEALER, rader: [{ klipp: rorelsen(1), revision: 1, kort: KORTET, val: 'bortvald', ...TOMMA }] });
});

test('ett tappat svar på flytten glöms inte: samma flytt igen kan redan ha gått fram, och går då att ångra', async () => {
  const klippet = rad({ revision: 4, variant: { ...TOMMA, hurOfta: 'ofta' } });
  const nyckel = klippnyckeln(klippet);
  const framme = valrad({ kort: HEMKORTET, val: 'variant', revision: 5, hurOfta: 'ofta' });
  const { anrop, forsok } = riggad(bruten, oforandrat(framme), ja({ fore: framme, efter: valrad({ val: 'variant', revision: 6, hurOfta: 'ofta' }) }));
  assert.equal(await forsok.flytta(klippet, HEMKORTET, 'variant', null), false, 'utan svar läses sidan inte om');
  assert.deepEqual(forsok.lage(), { ...VILAR, sist: { klipp: nyckel, hande: { slag: 'fel', fel: 'utan_svar' } }, angras: null });
  // Sidan är inte omläst, så raden är den gamla. Servern säger att inget ändrades, med revisionen efter den egna flytten.
  assert.equal(await forsok.flytta(klippet, HEMKORTET, 'variant', null), true);
  assert.deepEqual([anrop[1]!.kropp, forsok.lage().sist?.hande, forsok.lage().angras], [anrop[0]!.kropp, { slag: 'flyttat' }, nyckel]);
  await forsok.angra();
  assert.deepEqual(anrop[2]!.kropp, { slag: 'aterstall', dealerId: DEALER, rader: [{ klipp: rorelsen(1), revision: 5, kort: KORTET, val: 'variant', ...TOMMA, hurOfta: 'ofta' }] });

  // Har någon annan gjort samma flytt är inget eget att ta tillbaka, och en annan flytt än den tappade räknas inte som den.
  for (const [revision, kort] of [[9, HEMKORTET], [5, { ...HEMKORTET, handling: 'ratta-kort' }]] as const) {
    const annan = riggad(bruten, oforandrat({ ...framme, kort, revision }));
    await annan.forsok.flytta(klippet, HEMKORTET, 'variant', null);
    assert.equal(await annan.forsok.flytta(klippet, kort, 'variant', null), true);
    assert.deepEqual([annan.forsok.lage().sist?.hande, annan.forsok.lage().angras], [{ slag: 'flyttat' }, null], String(revision));
  }
  // Vek ett förval för flytten ändrades två rader, och bara den ena är känd: då erbjuds inget halvt Ångra.
  const medForval = riggad(bruten, oforandrat({ ...framme, val: 'forval' }));
  for (let gang = 0; gang < 2; gang++) await medForval.forsok.flytta(klippet, HEMKORTET, 'forval', { klipp: rorelsen(2), revision: 7 });
  assert.equal(medForval.forsok.lage().angras, null);
});

test('ett tappat svar på Ångra efter en flytt går att pröva igen med samma begäran, och en krock tar bort den', async () => {
  const flyttad = valrad({ kort: HEMKORTET, val: 'forval', revision: 5 });
  const tillbaka = valrad({ val: 'variant', revision: 6 });
  const klippet = rad({ revision: 4, variant: TOMMA });
  const { anrop, forsok } = riggad(ja({ fore: valrad({ val: 'variant', revision: 4 }), efter: flyttad }), bruten, oforandrat(tillbaka));
  await forsok.flytta(klippet, HEMKORTET, 'forval', null);
  assert.equal(await forsok.angra(), false);
  assert.equal(forsok.lage().angras, klippnyckeln(klippet));
  assert.equal(await forsok.angra(), true);
  assert.deepEqual([anrop[2]!.kropp, forsok.lage().sist?.hande, forsok.lage().angras], [anrop[1]!.kropp, { slag: 'angrat' }, null]);

  const krock = riggad(ja({ fore: valrad({ val: 'variant', revision: 4 }), efter: flyttad }), nej(409, 'inaktuell'));
  await krock.forsok.flytta(klippet, HEMKORTET, 'forval', null);
  await krock.forsok.angra();
  assert.deepEqual([krock.forsok.lage().sist?.hande, krock.forsok.lage().angras], [{ slag: 'fel', fel: 'krock' }, null]);
});

test('ett klipp som inte passar på kortet ligger kvar: servern säger varför, ett släpp på fel kort skickar inget, och det förra går att ångra', async () => {
  const { anrop, forsok } = riggad(ja({ fore: null, efter: valrad({ klipp: rorelsen(2) }) }), nej(422, 'passar_inte', { besked: ['for_langt'] }));
  const forra = rad({ klipp: rorelsen(2) });
  await forsok.valj(forra, 'forval');
  assert.equal(await forsok.flytta(rad(), HEMKORTET, 'forval', null), true);
  assert.deepEqual([forsok.lage().sist?.hande, forsok.lage().angras], [{ slag: 'passar_inte', besked: ['for_langt'] }, klippnyckeln(forra)]);

  // Sidan vet redan att kortet inte passar. Då skickas inget, och meningen säger vilket kort och varför.
  forsok.sagPassarInte(rad(), ['fel_mal'], 'Kort 1 till plats 3');
  const { sist, angras } = forsok.lage();
  assert.deepEqual([anrop.length, sist?.klipp, angras], [2, klippnyckeln(rad()), klippnyckeln(forra)]);
  assert.equal(ord.hande(sist!.hande), 'Klippet passar inte på Kort 1 till plats 3, för det hör till en annan plats eller ett annat kort. Inget är ändrat.');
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
  assert.deepEqual(anrop[1], { vag: `/studio/api/klipp/${filmen(1).id}/granska`, metod: 'POST', overlever: false, kropp: { dealerId: DEALER, sag: 'ny', svar: 'godkand' } });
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

// Direktivet på ett kort, och fälten på en variant -----------------------------------------------------------------------

const ANDRA = { ...KORTET, mal: { plats: 3, hand: 1, kort: 1 } } as const;
const direktivet = (falt: Partial<Kortdirektiv> = {}): Kortdirektiv => ({ kort: KORTET, beskrivning: null, stamning: null, lugn: false, revision: null, ...falt });
const kortrad = (falt: Partial<Kortrad> = {}): Kortrad => ({ kort: KORTET, beskrivning: null, stamning: null, lugn: false, revision: 1, ...falt });
const TOMMA: Valfalt = { hurOfta: null, slutord: null, styrs: false, beskrivning: null, stamning: null };
const skrivet = (fore: Kortrad | null, efter: Kortrad, utfall = 'sparat'): Svarare => () => Promise.resolve(Response.json({ utfall, andrad: { fore, efter } }));
/** Ett svar som väntar tills provet släpper det. */
function vantande(svar: Svarare): [Svarare, () => void] {
  const { promise, resolve } = Promise.withResolvers<void>();
  return [() => promise.then(svar), resolve];
}
const KORTNYCKEL = kortnyckeln(KORTET);
const kropparna = (anrop: readonly Anrop[]) => anrop.map(({ kropp }) => kropp);

test('en text sparas som hela direktivet när fältet lämnas, putsad, och dubbla händelser ger en begäran', async () => {
  const fore = kortrad({ stamning: 'glad', lugn: true, revision: 3 });
  const { anrop, forsok } = riggad(skrivet(fore, { ...fore, beskrivning: 'Le mot bordet.', revision: 4 }));
  const kort = direktivet({ stamning: 'glad', lugn: true, revision: 3 });
  for (const text of ['Le', '  Le mot bordet.\0 ']) forsok.skriv(kort, text);
  assert.equal(anrop.length, 0, 'inget skickas medan man skriver');
  assert.deepEqual(await Promise.all([forsok.lamna(KORTNYCKEL), forsok.lamna(KORTNYCKEL)]), [true, true]);
  assert.deepEqual(anrop, [{
    vag: '/studio/api/klippval', metod: 'PUT', overlever: true,
    kropp: { slag: 'direktiv', dealerId: DEALER, kort: KORTET, beskrivning: 'Le mot bordet.', stamning: 'glad', lugn: true, revision: 3 },
  }]);
  assert.deepEqual(forsok.lage(), klar(KORTNYCKEL));
  // Sidan är inte omläst än, men raden är känd. Samma text och samma val igen skickar inget.
  assert.deepEqual(forsok.kortetNu(kort), { ...kort, beskrivning: 'Le mot bordet.', revision: 4 });
  forsok.skriv(kort, 'Le mot bordet. ');
  assert.deepEqual([await forsok.lamna(KORTNYCKEL), await forsok.andraKort(kort, { stamning: 'glad' }), forsok.lage().utkast.size, anrop.length], [false, false, 0, 1]);
});

test('en tom text blir null, och en för lång kortas till det som servern tar emot', async () => {
  const lang = kortrad({ beskrivning: '🂡'.repeat(TEXTGRANS), revision: 2 });
  const { anrop, forsok } = riggad(skrivet(kortrad({ beskrivning: 'Gammal.' }), lang), skrivet(lang, kortrad({ revision: 3 })));
  const kort = direktivet({ beskrivning: 'Gammal.', revision: 1 });
  for (const text of ['🂡'.repeat(TEXTGRANS + 1), ' \n ']) {
    forsok.skriv(kort, text);
    await forsok.lamna(KORTNYCKEL);
  }
  assert.deepEqual(anrop.map(({ kropp }) => [kropp.beskrivning, kropp.revision]), [['🂡'.repeat(TEXTGRANS), 1], [null, 2]]);
});

test('ändringarna går i en kö: nästa bär revisionen som den förra gav, och texten som skrivs under tiden ligger kvar', async () => {
  const [forst, slapp] = vantande(skrivet(null, kortrad({ beskrivning: 'Ett.' })));
  const med = kortrad({ beskrivning: 'Ett.', stamning: 'lekfull', revision: 2 });
  const { anrop, forsok } = riggad(forst, skrivet(kortrad({ beskrivning: 'Ett.' }), med), skrivet(med, { ...med, beskrivning: 'Ett. Två.', revision: 3 }));
  const kort = direktivet();
  forsok.skriv(kort, 'Ett.');
  const text = forsok.lamna(KORTNYCKEL);
  const stamning = forsok.andraKort(kort, { stamning: 'lekfull' });
  await Promise.resolve();
  forsok.skriv(kort, 'Ett. Två.');
  slapp();
  await Promise.all([text, stamning]);
  assert.deepEqual(forsok.lage().utkast.get(KORTNYCKEL), { text: 'Ett. Två.', revision: 2, lage: 'skrivs' });
  await forsok.lamna(KORTNYCKEL);
  assert.deepEqual(anrop.map(({ kropp }) => [kropp.beskrivning, kropp.stamning, kropp.revision]), [['Ett.', null, null], ['Ett.', 'lekfull', 1], ['Ett. Två.', 'lekfull', 2]]);
});

test('ett val på klippet medan variantens text sparas väntar och går sedan med den nya revisionen. En sen text gör det aldrig till variant igen', async () => {
  const klippet = rad({ revision: 4, variant: TOMMA });
  const nyckel = klippnyckeln(klippet);
  const medText = valrad({ val: 'variant', beskrivning: 'Snabbt.', revision: 5 });
  const [forst, slapp] = vantande(ja({ fore: valrad({ val: 'variant', revision: 4 }), efter: medText }));
  const { anrop, forsok } = riggad(forst, ja({ fore: medText, efter: { ...medText, val: 'forval', revision: 6 } }));
  forsok.skriv(klippet, 'Snabbt.');
  const text = forsok.lamna(nyckel);
  const val = forsok.valj(klippet, 'forval');
  assert.equal(forsok.lage().pagar, nyckel);
  assert.equal(await forsok.valj(klippet, 'bortvald'), false, 'ett andra val medan det första väntar skickar inget');
  slapp();
  assert.deepEqual(await Promise.all([text, val]), [true, true]);
  assert.deepEqual(kropparna(anrop), [
    { slag: 'val', dealerId: DEALER, klipp: rorelsen(1), val: 'variant', beskrivning: 'Snabbt.', revision: 4 },
    { slag: 'val', dealerId: DEALER, klipp: rorelsen(1), val: 'forval', revision: 5, ...KORTETS },
  ]);
  // Sidan är inte omläst, så fältet syns fortfarande. Klippet är förval nu.
  forsok.skriv(klippet, 'Långsamt.');
  assert.deepEqual([await forsok.lamna(nyckel), await forsok.andraVariant(klippet, { styrs: true }), anrop.length], [false, false, 2]);
  assert.equal(forsok.lage().utkast.get(nyckel)?.text, 'Långsamt.');
});

test('utkastet går till sitt eget kort när ett annat har öppnats', async () => {
  const andra = kortrad({ kort: ANDRA, beskrivning: 'Andra.' });
  const { anrop, forsok } = riggad(skrivet(null, kortrad({ beskrivning: 'Första.' })), skrivet(null, andra));
  forsok.skriv(direktivet(), 'Första.');
  forsok.skriv(direktivet({ kort: ANDRA }), 'Andra.');
  await forsok.lamna(KORTNYCKEL);
  assert.deepEqual([...forsok.lage().utkast.keys()], [kortnyckeln(ANDRA)]);
  forsok.lamnaAlla();
  await forsok.lamna(kortnyckeln(ANDRA));
  assert.deepEqual(kropparna(anrop).map(({ kort, beskrivning }) => [kort, beskrivning]), [[KORTET, 'Första.'], [ANDRA, 'Andra.']]);
});

test('en delning från en annan hand är ett eget kort: dess text blandas aldrig ihop med den vanligas', async () => {
  const vanlig = { handling: 'dela', mal: { plats: 2, hand: 3 }, fran: 'A1', till: 'A1' } as const;
  const ettan = { ...vanlig, mal: { ...vanlig.mal, franHand: 1 } };
  const { anrop, forsok } = riggad(skrivet(null, kortrad({ kort: vanlig, beskrivning: 'Från tvåan.' })));
  forsok.skriv(direktivet({ kort: vanlig }), 'Från tvåan.');
  forsok.skriv(direktivet({ kort: ettan }), 'Från ettan.');
  assert.deepEqual([...forsok.lage().utkast.values()].map(({ text }) => text), ['Från tvåan.', 'Från ettan.']);
  await forsok.lamna(kortnyckeln(vanlig));
  assert.deepEqual(kropparna(anrop).map(({ kort, beskrivning }) => [kort, beskrivning]), [[vanlig, 'Från tvåan.']]);
  assert.equal(forsok.lage().utkast.get(kortnyckeln(ettan))?.text, 'Från ettan.');
});

test('en krock behåller texten, också när sidan har lästs om. Min text skickas ovanpå den sparade, eller så gäller den sparade', async () => {
  for (const val of ['min', 'sparad'] as const) {
    const annans = direktivet({ beskrivning: 'Någon annans.', stamning: 'allvarlig', revision: 2 });
    const { anrop, forsok } = riggad(nej(409, 'inaktuell'), skrivet(kortrad({ ...annans, revision: 2 }), kortrad({ ...annans, beskrivning: 'Min.', revision: 3 })));
    forsok.skriv(direktivet({ revision: 1 }), 'Mi');
    // Omläsningen visar en nyare rad medan man skriver. Den flyttar aldrig fram det som fältet började på.
    forsok.skriv(annans, 'Min.');
    assert.equal(await forsok.lamna(KORTNYCKEL), true);
    assert.equal(anrop[0]!.kropp.revision, 1);
    assert.deepEqual([forsok.lage().utkast.get(KORTNYCKEL), forsok.lage().sist?.hande], [{ text: 'Min.', revision: 1, lage: 'krock' }, { slag: 'fel', fel: 'krock' }]);
    assert.equal(await forsok.lamna(KORTNYCKEL), false, 'en krock löses bara av ett val');
    assert.equal(await forsok.losKrock(annans, val), val === 'min');
    assert.deepEqual(kropparna(anrop.slice(1)), val === 'sparad' ? [] : [
      { slag: 'direktiv', dealerId: DEALER, kort: KORTET, beskrivning: 'Min.', stamning: 'allvarlig', lugn: false, revision: 2 },
    ]);
    assert.deepEqual([forsok.lage().utkast.size, forsok.lage().sist], [0, null]);
  }
});

test('ett tappat svar frågas om en gång med samma begäran. Sedan är det oklart, och texten ligger kvar', async () => {
  const fore = kortrad({ beskrivning: 'Före.' });
  const efter = kortrad({ beskrivning: 'Efter.', revision: 2 });
  const kort = direktivet({ beskrivning: 'Före.', revision: 1 });
  // Den första gick fram: servern svarar att inget ändrades, och Ångra har ändå raden som den var.
  const gick = riggad(bruten, skrivet(efter, efter, 'oforandrat'), skrivet(efter, { ...fore, revision: 3 }));
  gick.forsok.skriv(kort, 'Efter.');
  assert.equal(await gick.forsok.lamna(KORTNYCKEL), true);
  assert.deepEqual([gick.anrop[1]!.kropp, gick.forsok.lage()], [gick.anrop[0]!.kropp, klar(KORTNYCKEL)]);
  await gick.forsok.angra();
  assert.deepEqual([gick.anrop[2]!.kropp.beskrivning, gick.anrop[2]!.kropp.revision, gick.forsok.lage().sist?.hande], ['Före.', 2, { slag: 'angrat' }]);

  for (const [svar, fel] of [[bruten, 'utan_svar'], [nej(503, 'lagring'), 'oklart']] as const) {
    const { anrop, forsok } = riggad(svar, svar, skrivet(efter, efter, 'oforandrat'));
    forsok.skriv(kort, 'Efter.');
    assert.equal(await forsok.lamna(KORTNYCKEL), fel === 'oklart', 'utan svar läses sidan inte om');
    assert.deepEqual([anrop.length, forsok.lage().utkast.get(KORTNYCKEL), forsok.lage().sist?.hande], [2, { text: 'Efter.', revision: 1, lage: 'oklart' }, { slag: 'fel', fel }]);
    await forsok.lamna(KORTNYCKEL);
    assert.deepEqual(forsok.lage(), klar(KORTNYCKEL), 'det var sparat hela tiden');
  }
});

test('Ångra på ett direktiv ger raden som den var, och ett tomt direktiv när ingen rad fanns. På en variant bara de ändrade fälten', async () => {
  const fore = kortrad({ beskrivning: 'Före.', stamning: 'lugn', lugn: true, revision: 6 });
  const tomt = { beskrivning: null, stamning: null, lugn: false };
  for (const [kort, rads, tillbaka] of [
    [direktivet({ ...fore }), fore, { beskrivning: 'Före.', stamning: 'lugn', lugn: true }], [direktivet(), null, tomt],
  ] as const) {
    const efter = kortrad({ ...fore, stamning: 'glad', revision: (rads?.revision ?? 0) + 1 });
    const { anrop, forsok } = riggad(skrivet(rads, efter), skrivet(efter, { ...efter, revision: efter.revision + 1 }));
    await forsok.andraKort(kort, { stamning: 'glad' });
    assert.equal(await forsok.angra(), true);
    assert.deepEqual(anrop[1]!.kropp, { slag: 'direktiv', dealerId: DEALER, kort: KORTET, ...tillbaka, revision: efter.revision });
    assert.deepEqual(forsok.lage(), { ...VILAR, sist: { klipp: KORTNYCKEL, hande: { slag: 'angrat' } } });
  }
  for (const [revision, variant, tillbaka] of [
    [2, { ...TOMMA, hurOfta: 'ofta', styrs: true }, { hurOfta: 'ofta', styrs: true }], [null, TOMMA, { hurOfta: null, styrs: false }],
  ] as const) {
    const efter = valrad({ val: 'variant', hurOfta: 'sallan', revision: (revision ?? 0) + 1 });
    const { anrop, forsok } = riggad(ja({ fore: null, efter }), ja({ fore: efter, efter: { ...efter, revision: 9 } }));
    await forsok.andraVariant(rad({ revision, variant }), { hurOfta: 'sallan', styrs: !variant.styrs });
    await forsok.angra();
    assert.deepEqual(anrop[1]!.kropp, { slag: 'val', dealerId: DEALER, klipp: rorelsen(1), val: 'variant', ...tillbaka, revision: efter.revision });
  }
});

test('ett Ångra som väntar på en text tar aldrig bort den, men ångrar det som stod på ett annat ställe', async () => {
  for (const samma of [true, false]) {
    const kort = direktivet(samma ? {} : { kort: ANDRA });
    const valt = kortrad({ stamning: 'glad' });
    const text = kortrad({ ...valt, kort: kort.kort, stamning: samma ? 'glad' : null, beskrivning: 'Ny.', revision: samma ? 2 : 1 });
    const { anrop, forsok } = riggad(skrivet(null, valt), skrivet(samma ? valt : null, text), ...(samma ? [] : [skrivet(valt, kortrad({ revision: 2 }))]));
    await forsok.andraKort(direktivet(), { stamning: 'glad' });
    forsok.skriv(kort, 'Ny.');
    const sparad = forsok.lamna(kortnyckeln(kort.kort));
    assert.equal(await forsok.angra(), !samma);
    await sparad;
    assert.deepEqual([anrop.length, forsok.lage().angras], [samma ? 2 : 3, kortnyckeln(kort.kort)]);
  }
});

test('en sparad stämning som spelet inte har: texten väntar tills en annan är vald, och Ångra erbjuder aldrig den gamla', async () => {
  const gammal = direktivet({ stamning: 'busig', revision: 1 });
  const vald = kortrad({ stamning: 'glad', revision: 2 });
  const { anrop, forsok } = riggad(skrivet(kortrad({ stamning: 'busig' }), vald), skrivet(vald, { ...vald, beskrivning: 'Ny.', revision: 3 }));
  forsok.skriv(gammal, 'Ny.');
  for (const forsoket of [() => forsok.lamna(KORTNYCKEL), () => forsok.andraKort(gammal, { lugn: true })]) {
    assert.equal(await forsoket(), false);
    assert.deepEqual([anrop.length, forsok.lage().sist?.hande, forsok.lage().utkast.get(KORTNYCKEL)?.text], [0, { slag: 'fel', fel: 'valj_stamning' }, 'Ny.']);
  }
  await forsok.andraKort(gammal, { stamning: 'glad' });
  assert.deepEqual(anrop.map(({ kropp }) => [kropp.stamning, kropp.beskrivning, kropp.revision]), [['glad', null, 1], ['glad', 'Ny.', 2]]);
  assert.deepEqual(forsok.lage(), klar(KORTNYCKEL));

  const utan = riggad(skrivet(kortrad({ stamning: 'busig' }), vald));
  await utan.forsok.andraKort(gammal, { stamning: 'glad' });
  assert.equal(utan.forsok.lage().angras, null);

  // På en variant utelämnas fältet. Ett val som ska ångras måste bära varje fält, så med den stämningen erbjuds inget Ångra.
  const fore = valrad({ val: 'variant', stamning: 'busig', revision: 1 });
  const text = { ...fore, beskrivning: 'Ny.', revision: 2 };
  const varianten = riggad(ja({ fore, efter: text }), ja({ fore: text, efter: { ...text, val: 'bortvald', revision: 3 } }));
  const klippet = rad({ revision: 1, variant: { ...TOMMA, stamning: 'busig' } });
  await varianten.forsok.andraVariant(klippet, { beskrivning: 'Ny.' });
  await varianten.forsok.valj(klippet, 'bortvald');
  assert.deepEqual([varianten.forsok.lage().angras, await varianten.forsok.angra()], [null, false]);
  assert.deepEqual(varianten.anrop.map(({ kropp }) => 'stamning' in kropp), [false, false]);
});

test('en variant som blir förval följer kortet: dess egen text, stämning och Får styras tas bort, och Ångra ger dem tillbaka', async () => {
  const egna = valrad({ val: 'variant', revision: 3, beskrivning: 'Ler.', stamning: 'lekfull', styrs: true, hurOfta: 'ofta', slutord: 'b' });
  const efter = valrad({ revision: 4 });
  const { anrop, forsok } = riggad(ja({ fore: egna, efter }), ja({ fore: efter, efter: { ...egna, revision: 5 } }));
  await forsok.valj(rad({ revision: 3, variant: egna }), 'forval');
  await forsok.angra();
  const falten = ({ beskrivning, stamning, styrs, hurOfta, slutord }: Anrop['kropp']) => [beskrivning, stamning, styrs, hurOfta, slutord];
  const [valet, angrat] = kropparna(anrop);
  assert.deepEqual([falten(valet!), (angrat!.rader as Anrop['kropp'][]).map(falten)], [[null, null, false, undefined, undefined], [['Ler.', 'lekfull', true, 'ofta', 'b']]]);
});

test('ett klipp som blir variant igen får tillbaka sina fält, om ingen annan har ändrat det sedan dess', async () => {
  const falt = { hurOfta: 'ofta', slutord: 'tappa-kort', styrs: true, beskrivning: 'Ler.', stamning: 'lekfull' } as const;
  for (const [vag, annan] of [[['bortvald'], false], [['forval'], false], [['bortvald', 'forval'], false], [['bortvald'], true]] as const) {
    let nu = valrad({ val: 'variant', revision: 1, ...falt });
    const { anrop, forsok } = riggad(...[...vag, 'variant' as const].map((val) => () => {
      const fore = nu;
      nu = valrad({ val, revision: nu.revision + 1, ...(val === 'variant' && falt) });
      return ja({ fore, efter: nu })();
    }));
    for (const val of vag) await forsok.valj(rad({ val: nu.val, revision: nu.revision }), val);
    if (annan) nu = { ...nu, revision: nu.revision + 1 };
    await forsok.valj(rad({ val: nu.val, revision: nu.revision }), 'variant');
    assert.deepEqual(anrop.at(-1)!.kropp, { slag: 'val', dealerId: DEALER, klipp: rorelsen(1), val: 'variant', revision: nu.revision - 1, ...(!annan && falt) }, `${vag.join(', ')} ${annan}`);
  }
});

// Sidan stängs eller laddas om innan servern har svarat --------------------------------------------------------------------

/** Ett kort i en påhittad lagring, med samma regel som `sparaDirektiv`. Förra sidans begäran når den först när `landa` släpper den. */
function lagringen(start: Kortrad | null = null) {
  let nu = start;
  const spara = ({ kropp }: Anrop): Promise<Response> => {
    const { beskrivning, stamning, lugn, revision } = kropp as unknown as Kortrad;
    const falt = { beskrivning, stamning, lugn };
    const fore = nu;
    if (fore && JSON.stringify([fore.beskrivning, fore.stamning, fore.lugn]) === JSON.stringify(Object.values(falt))) return skrivet(fore, fore, 'oforandrat')();
    if (revision !== (fore?.revision ?? null)) return nej(409, 'inaktuell')();
    nu = kortrad({ ...falt, revision: (fore?.revision ?? 0) + 1 });
    return skrivet(fore, nu)();
  };
  const anropet = (val?: RequestInit): Anrop => ({ vag: '', metod: 'PUT', kropp: JSON.parse(String(val?.body)) as Anrop['kropp'], overlever: val?.keepalive === true });
  const pa: Anrop[] = [];
  return {
    pa,
    nu: () => nu,
    andra: (falt: Partial<Kortrad>) => void (nu = kortrad({ ...nu, ...falt, revision: (nu?.revision ?? 0) + 1 })),
    landa: async (...vilka: readonly number[]) => {
      for (const nr of vilka) await spara(pa[nr]!);
    },
    /** Sidan som stängs: dess begäran läggs på hög och får aldrig svar. */
    forra: skapaKlippforsok(DEALER, { hamta: (_vag, val) => (pa.push(anropet(val)), new Promise<Response>(() => {})) }),
    /** Nästa sida, med det som fliken lade undan. */
    nasta: (osparat: readonly Osparat[]) => skapaKlippforsok(DEALER, { osparat: JSON.parse(JSON.stringify(osparat)) as Osparat[], hamta: (_vag, val) => spara(anropet(val)) }),
  };
}

test('laddas sidan om medan man skriver står texten i fältet direkt, och den sparas en gång utan krock', async () => {
  for (const framme of [true, false]) {
    const lagret = lagringen();
    lagret.forra.skriv(direktivet(), 'Ler.');
    const osparat = lagret.forra.stangs();
    assert.deepEqual(lagret.pa.map(({ kropp, overlever }) => [kropp.beskrivning, overlever]), [['Ler.', true]], 'begäran går iväg direkt, för sidan är snart borta');
    if (framme) await lagret.landa(0);
    const nya = lagret.nasta(osparat);
    // Den nya sidan är ritad innan texten kom fram.
    assert.equal(nya.lage().utkast.get(KORTNYCKEL)?.text, 'Ler.');
    assert.equal(await nya.ateruppta(), true);
    assert.deepEqual([nya.lage(), lagret.nu()], [klar(KORTNYCKEL), kortrad({ beskrivning: 'Ler.' })], String(framme));
    assert.equal(nya.kortetNu(direktivet()).beskrivning, 'Ler.');
    assert.deepEqual([await nya.ateruppta(), nya.stangs()], [false, []]);
  }
});

test('det som väntar i kön när sidan stängs sparas av nästa sida, vad som än hann fram', async () => {
  const fore = kortrad({ lugn: true, revision: 4 });
  const kort = direktivet({ lugn: true, revision: 4 });
  const text = (forsok: ReturnType<typeof lagringen>['forra']): void => {
    forsok.skriv(kort, 'Ler.');
    void forsok.lamna(KORTNYCKEL);
  };
  const glad = (forsok: ReturnType<typeof lagringen>['forra']): void => void forsok.andraKort(kort, { stamning: 'glad' });
  for (const [vad, forst, sedan] of [['text efter val', glad, text], ['val efter text', text, glad]] as const) {
    // 0 är det som var på väg, och 1 det som skickas när sidan stängs.
    for (const framme of [[], [0], [1], [0, 1], [1, 0]]) {
      const lagret = lagringen(fore);
      forst(lagret.forra);
      await new Promise(setImmediate);
      sedan(lagret.forra);
      const osparat = lagret.forra.stangs();
      assert.equal(lagret.pa.length, 2, vad);
      await lagret.landa(...framme);
      const nya = lagret.nasta(osparat);
      assert.equal(await nya.ateruppta(), true);
      const { beskrivning, stamning, lugn } = lagret.nu()!;
      assert.deepEqual([beskrivning, stamning, lugn, nya.lage().sist, nya.lage().utkast.size], ['Ler.', 'glad', true, null, 0], `${vad}, framme: ${framme}`);
    }
  }
});

test('har någon annan ändrat kortet medan sidan laddades om är det en krock, och texten ligger kvar också efter nästa omladdning', async () => {
  const lagret = lagringen();
  lagret.forra.skriv(direktivet(), 'Min.');
  const osparat = lagret.forra.stangs();
  lagret.andra({ beskrivning: 'Någon annans.' });
  const nya = lagret.nasta(osparat);
  await nya.ateruppta();
  const krocken = { text: 'Min.', revision: null, lage: 'krock' };
  assert.deepEqual([nya.lage().utkast.get(KORTNYCKEL), lagret.nu()?.beskrivning], [krocken, 'Någon annans.']);
  const igen = lagret.nasta(nya.stangs());
  assert.deepEqual([await igen.ateruppta(), igen.lage().utkast.get(KORTNYCKEL), lagret.nu()?.revision], [false, krocken, 1]);
});

test('en variants text lämnas till nästa sida, men aldrig när klippet har blivit något annat. Oförändrat lämnas inte', async () => {
  const klippet = rad({ revision: 2, variant: TOMMA });
  const fore = valrad({ val: 'variant', revision: 2 });
  const { anrop, forsok } = riggad(() => new Promise<Response>(() => {}));
  forsok.skriv(klippet, 'Ler.');
  const [post] = forsok.stangs();
  assert.deepEqual([post?.andring, anrop[0]!.kropp], [{ beskrivning: 'Ler.' }, { slag: 'val', dealerId: DEALER, klipp: rorelsen(1), val: 'variant', revision: 2, beskrivning: 'Ler.' }]);

  // Ett fält som håller sitt ord självt lämnar det just innan, och bara så länge det finns.
  const evig: Svarare = () => new Promise<Response>(() => {});
  const ordet = riggad(evig, evig);
  const bort = ordet.forsok.foreStangning(() => void ordet.forsok.andraVariant(klippet, { slutord: 'b' }));
  assert.deepEqual(ordet.forsok.stangs().map(({ andring }) => andring), [{ slutord: 'b' }]);
  bort();
  assert.equal(ordet.forsok.stangs().length, 1, 'valet är obesvarat, men läggs inte till igen');

  const bytt = riggad(ja({ fore, efter: valrad({ revision: 3 }) }));
  await bytt.forsok.valj(klippet, 'forval');
  bytt.forsok.skriv(klippet, 'Ler.');
  assert.deepEqual([bytt.forsok.stangs(), bytt.anrop.length], [[], 1]);

  const tomt = riggad();
  tomt.forsok.skriv(direktivet(), 'L');
  tomt.forsok.skriv(direktivet(), '');
  assert.deepEqual(tomt.forsok.stangs(), []);
});
