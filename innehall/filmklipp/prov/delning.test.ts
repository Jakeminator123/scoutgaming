// En delning som tar kortet från en annan hand än den närmast före är en egen sak här, och får aldrig bli den vanliga. Filmerna är
// påhittade.
// I varje prov är den vanliga först med, sedan parkerad och sedan borta, för då är det bara den andra som har en nivå.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Lista, Rad } from '@scout/innehall-rorelser/paket/format';
import { avtryckFor, idFor, valbaraFilmer } from '../foljdval.ts';
import { provaKlipp } from '../kontroll.ts';
import { klippUrPaketet } from '../paketet.ts';
import { foreslaSnitt, lageMotListan, provaSnitt } from '../tagning.ts';
import { somUppgift } from '../uppgift.ts';
import { KLIPP } from './provklipp.ts';
import { avtryck, HELA } from './smalistor.ts';

const delning = (nr: number, mal: Rad['mal'] & object): Rad => ({ ...HELA.rader[6]!, avtryck: avtryck(nr), niva: 1, segment: [`delning-${nr}`], handling: 'dela', mal });
const VANLIG = delning(41, { plats: 2, hand: 3 });
const ANNAN = delning(42, { plats: 2, hand: 3, franHand: 1 });
const { niva: _, ...PARKERAD } = VANLIG;
/** En film av båda delningarna i följd, utan egen handling. */
const SERIE: Rad = {
  avtryck: avtryck(43), kategori: 'prov', mapp: 'L1', niva: 1, fran: 'vilar', till: 'vilar', rutor: 25, skarvar: [[12, 12, 'vilar']],
  segment: [...VANLIG.segment, ...ANNAN.segment],
};
const med = (...rader: readonly Rad[]): Lista => ({ ...HELA, rader: [...rader, ...HELA.rader] });
const LISTOR = [med(ANNAN, VANLIG), med(ANNAN, PARKERAD), med(ANNAN)];
const FILMEN = { forsta: 0, sista: 12 };

test('filen känns igen som sin egen delning, också när den vanliga är parkerad eller borta', () => {
  for (const lista of LISTOR) {
    const { handling, plats, hand, franHand } = klippUrPaketet(ANNAN.avtryck, lista)!;
    assert.deepEqual([handling, plats, hand, franHand], ['dela', 2, 3, 1]);
  }
  const vanlig = klippUrPaketet(VANLIG.avtryck, LISTOR[0])!;
  assert.deepEqual([vanlig.handling, vanlig.plats, vanlig.hand, Object.hasOwn(vanlig, 'franHand')], ['dela', 2, 3, false]);
});

test('valen har båda, och källhanden står sist i id:t, bara när den finns', () => {
  const id = 'dela/vilar/vilar/plats-2/hand-3';
  const delningar = LISTOR.map((lista) => valbaraFilmer(lista).filter(({ handling }) => handling === 'dela').map((val) => val.id).toSorted());
  assert.deepEqual(delningar, [[id, `${id}/franHand-1`], [id, `${id}/franHand-1`], [`${id}/franHand-1`]]);
  assert.deepEqual(LISTOR.map((lista) => avtryckFor([id], lista)), [[VANLIG.avtryck], [VANLIG.avtryck], null]);
  for (const lista of LISTOR) assert.deepEqual(idFor([ANNAN.avtryck], lista), [`${id}/franHand-1`]);
});

test('snittet säger källhanden, ensam och i en serie, och den vanligas led saknar fältet', () => {
  for (const lista of LISTOR) {
    const { snitt, brister } = foreslaSnitt(lista, [ANNAN.avtryck], FILMEN);
    assert.deepEqual(brister, []);
    const { handling, plats, hand, franHand } = snitt!.led[0]!;
    assert.deepEqual([handling, plats, hand, franHand], ['dela', 2, 3, 1]);
  }
  const serien = foreslaSnitt(med(ANNAN, VANLIG, SERIE), [SERIE.avtryck], { forsta: 0, sista: 24 }).snitt!;
  assert.deepEqual(serien.led.map((led) => [led.handling, led.hand, led.franHand, led.rorelse!.avtryck]), [['dela', 3, undefined, VANLIG.avtryck], ['dela', 3, 1, ANNAN.avtryck]]);
  assert.equal(Object.hasOwn(serien.led[0]!, 'franHand'), false);
});

test('läget: ett led passar bara mot delningen från sin egen hand', () => {
  const [vanlig] = foreslaSnitt(LISTOR[0]!, [VANLIG.avtryck], FILMEN).snitt!.led;
  const [annan] = foreslaSnitt(LISTOR[0]!, [ANNAN.avtryck], FILMEN).snitt!.led;
  assert.deepEqual(LISTOR.map((lista) => lageMotListan(vanlig!, lista)), ['passar', 'utan-plats', 'utan-plats']);
  assert.deepEqual(LISTOR.map((lista) => lageMotListan(annan!, lista)), ['passar', 'passar', 'passar']);
  assert.equal(lageMotListan(annan!, med(VANLIG)), 'utan-plats');
  // Är källan utskriven fast den är handen närmast före är ledet ändå det vanliga.
  assert.equal(lageMotListan({ ...vanlig!, franHand: 2 }, LISTOR[0]!), 'passar');
});

test('ett led och ett klipp nekas när källhanden inte är rätt, och uppgiften utelämnar handen närmast före', () => {
  const { snitt } = foreslaSnitt(LISTOR[0]!, [ANNAN.avtryck], FILMEN);
  const fel = (andrat: object): readonly string[] => provaSnitt({ ...snitt!, led: [{ ...snitt!.led[0]!, ...andrat }] }, { rutor: 13 });
  const KALLAN = 'Led 1: bara en delning tar kortet från en annan hand, och den ska vara lägre än handen som får det.';
  assert.deepEqual(fel({}), []);
  for (const andrat of [{ franHand: 3 }, { handling: 'ge-kort' }, { handling: null }, { hand: null }]) assert.deepEqual(fel(andrat), [KALLAN], JSON.stringify(andrat));
  assert.deepEqual(fel({ franHand: 4 }), ['Led 1: handen som kortet tas från ska vara ett heltal från 1 till 3.']);
  assert.deepEqual(provaKlipp({ ...KLIPP, handling: 'dela', hand: 3, kort: null, franHand: 1 }), []);
  assert.deepEqual(provaKlipp({ ...KLIPP, franHand: 1 }), [KALLAN.replace('Led 1', 'Klippet')]);

  const uppgiften = (franHand?: 1 | 2) => somUppgift({ ...klippUrPaketet(VANLIG.avtryck, LISTOR[0])!, rattighet: 'cleared', ...(franHand && { franHand }) }).mal;
  assert.deepEqual([uppgiften(), uppgiften(2), uppgiften(1)], [{ plats: 2, hand: 3 }, { plats: 2, hand: 3 }, { plats: 2, hand: 3, franHand: 1 }]);
});
