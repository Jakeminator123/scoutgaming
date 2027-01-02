// Rörelsen i databasen som ett led följer, och rutorna räknade i hela rörelsen. Alla avtryck är påhittade.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Kedjebit, Schemarad } from '@scout/innehall-rorelsescheman/format';
import type { lasListansRorelser } from '@scout/innehall-rorelsescheman/lagring';
import { rorelseForLed } from '../ledrorelse.ts';

const [FILM, ANNAN, OKAND] = ['aa', 'bb', 'cc'].map((par) => par.repeat(32)) as [string, string, string];
const VILA = { namn: 'A1', version: 'v1' };
const bit = (avtryck: string, start: number, rutor: number): Kedjebit => ({ avtryck, start, rutor, fran: VILA, till: VILA });
/** Listan har samma form som dörren svarar med, så att typerna faller om den ändras. */
type Listan = Awaited<ReturnType<typeof lasListansRorelser>>;
const rorelse = (nr: number, ...kedja: readonly Kedjebit[]): Listan[number] => {
  const rad: Schemarad = {
    handling: 'vila', mal: {}, niva: 1, kravs: false, fran: VILA, till: VILA, kedja, rutor: kedja.reduce((summa, { rutor }) => summa + rutor - 1, 1),
    val: 'forval', hurOfta: null, slutord: null, beskrivning: null, stamning: null, styrs: false,
  };
  return { id: `00000000-0000-4000-8000-0000000000${nr}`, version: nr, rad };
};
const led = (avtryck: string, forsta: number, sista: number) => ({ avtryck, forsta, sista });

const HEL = rorelse(11, bit(FILM, 0, 50));
const KEDJAN = rorelse(12, bit(ANNAN, 0, 31), bit(FILM, 10, 21), bit(ANNAN, 30, 11));
const UTAN_RAD: Listan[number] = { id: HEL.id, version: 9, rad: null };

test('en rörelse som är filmen ensam ger ledets egna rutor', () => {
  const { id, version } = HEL;
  assert.deepEqual(rorelseForLed(led(FILM, 0, 49), [HEL]), { id, version, forsta: 0, sista: 49 });
  assert.deepEqual(rorelseForLed(led(FILM, 7, 20), [HEL]), { id, version, forsta: 7, sista: 20 });
  assert.deepEqual(rorelseForLed(led(FILM, 12, 20), [rorelse(11, bit(FILM, 10, 21))]), { id, version, forsta: 2, sista: 10 }, 'en film som börjar senare');
});

test('en bit mitt i en kedja räknas från rörelsens början, och en skarvruta räknas en gång', () => {
  const { id, version } = KEDJAN;
  // Den första biten är ruta 0 till 30. Ruta 30 är också den andra bitens första, som är ruta 10 i filmen.
  assert.deepEqual(rorelseForLed(led(FILM, 10, 30), [KEDJAN]), { id, version, forsta: 30, sista: 50 });
  assert.deepEqual(rorelseForLed(led(FILM, 12, 20), [KEDJAN]), { id, version, forsta: 32, sista: 40 });
  // Samma film två gånger i kedjan: biten som har rutorna gäller.
  assert.deepEqual(rorelseForLed(led(ANNAN, 30, 40), [KEDJAN]), { id, version, forsta: 50, sista: 60 });
  assert.deepEqual(rorelseForLed(led(ANNAN, 0, 30), [KEDJAN]), { id, version, forsta: 0, sista: 30 });
  assert.equal(KEDJAN.rad!.rutor, 61, 'den sista rutan i kedjan är 60');
});

test('filmens egen rad går före en kedja, och sedan gäller listans ordning', () => {
  assert.equal(rorelseForLed(led(FILM, 12, 20), [KEDJAN, HEL])?.id, HEL.id);
  // Ledet ryms inte i den egna raden, så kedjan gäller.
  assert.equal(rorelseForLed(led(FILM, 12, 20), [rorelse(13, bit(FILM, 0, 15)), KEDJAN])?.id, KEDJAN.id);
  const [helIgen, kedjanIgen] = [rorelse(14, ...HEL.rad!.kedja), rorelse(15, ...KEDJAN.rad!.kedja)];
  assert.equal(rorelseForLed(led(FILM, 12, 20), [kedjanIgen, KEDJAN])?.id, kedjanIgen.id);
  assert.equal(rorelseForLed(led(FILM, 12, 20), [helIgen, HEL])?.id, helIgen.id);
});

test('utan rörelse, utan känd film, utan rad eller med rutor utanför blir det null', () => {
  const alla = [UTAN_RAD, KEDJAN, HEL];
  assert.equal(rorelseForLed(null, alla), null);
  assert.equal(rorelseForLed(led(FILM, 0, 49), []), null, 'tom lista');
  assert.equal(rorelseForLed(led(OKAND, 0, 9), alla), null);
  assert.equal(rorelseForLed(led(FILM, 0, 49), [UTAN_RAD]), null, 'paketet har inte rörelsen längre');
  for (const [forsta, sista] of [[0, 50], [49, 60]] as const) assert.equal(rorelseForLed(led(FILM, forsta, sista), alla), null, `${forsta} till ${sista}`);
  // I kedjan är filmen ruta 10 till 30. Ett led över skarven ryms inte i en bit.
  for (const [forsta, sista] of [[9, 20], [20, 31]] as const) assert.equal(rorelseForLed(led(FILM, forsta, sista), [KEDJAN]), null, `${forsta} till ${sista}`);
  assert.equal(rorelseForLed(led(ANNAN, 20, 35), [KEDJAN]), null, 'rutor ur två bitar');
});
