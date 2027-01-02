// En delning som tar kortet från en annan hand än den närmast före får aldrig bli den vanliga delningen här. Filmerna är påhittade.
// I varje prov är den vanliga först med, sedan parkerad och sedan borta, för då är det bara den andra som har en nivå.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Lista, Rad } from '@scout/innehall-rorelser/paket/format';
import { avtryckFor, idFor, valbaraFilmer } from '../foljdval.ts';
import { klippUrPaketet } from '../paketet.ts';
import { foreslaSnitt, lageMotListan } from '../tagning.ts';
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
const INGET = { handling: null, plats: null, hand: null, kort: null, riktning: null };

test('filen känns igen som den vanliga delningen, men en från en annan hand ger null', () => {
  for (const lista of LISTOR) assert.equal(klippUrPaketet(ANNAN.avtryck, lista), null);
  const { handling, plats, hand } = klippUrPaketet(VANLIG.avtryck, LISTOR[0])!;
  assert.deepEqual([handling, plats, hand], ['dela', 2, 3]);
});

test('valen har bara den vanliga, också när den är parkerad, och ingen när den är borta', () => {
  const id = 'dela/vilar/vilar/plats-2/hand-3';
  const delningar = LISTOR.map((lista) => valbaraFilmer(lista).filter(({ handling }) => handling === 'dela').map((val) => val.id));
  assert.deepEqual(delningar, [[id], [id], []]);
  assert.deepEqual(LISTOR.map((lista) => avtryckFor([id], lista)), [[VANLIG.avtryck], [VANLIG.avtryck], null]);
  for (const lista of LISTOR) assert.equal(idFor([ANNAN.avtryck], lista), null);
});

test('i snittet är den en film som ingen vet vad den visar, ensam och i en serie', () => {
  for (const lista of LISTOR) {
    const { snitt, brister } = foreslaSnitt(lista, [ANNAN.avtryck], FILMEN);
    assert.deepEqual(brister, []);
    const { handling, plats, hand, kort, riktning } = snitt!.led[0]!;
    assert.deepEqual({ handling, plats, hand, kort, riktning }, INGET);
  }
  const serien = foreslaSnitt(med(ANNAN, VANLIG, SERIE), [SERIE.avtryck], { forsta: 0, sista: 24 }).snitt!;
  assert.deepEqual(serien.led.map(({ handling, hand, rorelse }) => [handling, hand, rorelse!.avtryck]), [['dela', 3, VANLIG.avtryck], [null, null, SERIE.avtryck]]);
});

test('läget: den ger ingen plats, varken åt den vanligas led eller åt ett led utan handling', () => {
  const [vanlig] = foreslaSnitt(LISTOR[0]!, [VANLIG.avtryck], FILMEN).snitt!.led;
  assert.equal(vanlig!.handling, 'dela');
  assert.deepEqual(LISTOR.map((lista) => lageMotListan(vanlig!, lista)), ['passar', 'utan-plats', 'utan-plats']);
  for (const lista of LISTOR) assert.equal(lageMotListan({ ...vanlig!, ...INGET, rorelse: { avtryck: ANNAN.avtryck, ...FILMEN } }, lista), 'utan-plats');
});
