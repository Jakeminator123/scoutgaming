// standard-1 på en påhittad lista, och på paketets lista i repot. Inget prov nämner ett antal ur paketet.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { grafUr, SKON, spela, VILAN } from '@scout/innehall-rorelser/paket/graf';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import type { Rad } from '@scout/innehall-rorelser/paket/format';
import { BORDETS_TIDER, FORSTA_RADERNA, KRAVDA, listansRad, STANDARD_1, standardUr } from '../blackjack/standard-1.ts';
import type { Schemarad } from '../format.ts';
import { forLanga, ospelbara, provaSchema, saknas, uppgifter, vagen } from '../kontroll.ts';
import { rorelseId } from '../rorelse-id.ts';
import { BYTET, film, FILMER, lista } from './hjalp.ts';

const KORT = { plats: 1, hand: 1, kort: 1 };
const mellan = ({ fran, till }: Pick<Schemarad, 'fran' | 'till'>): string => `${fran.namn}-${till.namn}`;
const bitar = (rad: Schemarad | undefined): unknown => rad?.kedja.map((bit) => [bit.avtryck, bit.start, bit.rutor, mellan(bit)]);
const givTill = (rader: readonly Schemarad[], mal: Schemarad['mal'], till = SKON): Schemarad[] =>
  rader.filter((rad) => rad.handling === 'ge-kort' && JSON.stringify(rad.mal) === JSON.stringify(mal) && rad.till.namn === till);

test('en hel giv är draget, kortet och vägen hem, och har filmens nivå', () => {
  const [giv, ...fler] = givTill(standardUr(lista()), KORT).filter(({ fran }) => fran.namn === SKON);
  assert.equal(fler.length, 0);
  assert.deepEqual(bitar(giv), [
    ['draget', 0, 8, `${SKON}-${BYTET}`], ['kortet', 0, 9, `${BYTET}-A3`], ['kortet', 8, 12, `A3-${SKON}`],
  ]);
  // Två skarvrutor räknas en gång var: 8 + 9 + 12 - 2.
  assert.deepEqual([giv?.rutor, giv?.niva, giv?.val, giv?.kravs], [27, 2, 'forval', true]);
});

test('dealerns kort som går förbi skon kapas där, och hela filmen har en egen rad', () => {
  const rader = standardUr(lista());
  assert.deepEqual(bitar(givTill(rader, { kort: 3 })[0]), [['draget', 0, 8, `${SKON}-${BYTET}`], ['dealern-tre', 0, 15, `${BYTET}-${SKON}`]]);
  assert.deepEqual(bitar(givTill(rader, { kort: 3 }, VILAN)[0]), [['dealern-tre', 0, 40, `${BYTET}-${VILAN}`]]);
});

test('en film som själv är hela given får en enda rad, och delarna får sina', () => {
  const rader = standardUr(lista());
  assert.deepEqual(givTill(rader, { kort: 2 }).map(bitar), [[['dealern-tva', 0, 12, `${SKON}-${SKON}`]]]);
  assert.deepEqual(givTill(rader, KORT, 'A3').map(bitar), [[['kortet-ut', 0, 9, `${BYTET}-A3`]]]);
  assert.deepEqual(rader.map((rad) => rad.till.namn === SKON && rad.fran.namn === SKON), [true, true, true, ...rader.slice(3).map(() => false)]);
});

test('en parkerad film med handling blir nivå 4 och bortvald, och ingen giv går genom den', () => {
  const { niva: _niva, ...parkerad } = film('rattar', 'ratta-kort', SKON, 9, SKON, { mapp: 'Slask' });
  const { niva: _borta, ...utanDrag } = FILMER[0]!;
  const [rad] = standardUr(lista([...FILMER, parkerad])).filter(({ handling }) => handling === 'ratta-kort');
  assert.deepEqual([rad?.niva, rad?.val, rad?.kravs], [4, 'bortvald', false]);
  // Utan ett spelbart drag går kortet inte att nå från skon.
  const utan = standardUr(lista([utanDrag, ...FILMER.slice(1)]));
  assert.deepEqual(givTill(utan, KORT).filter(({ fran }) => fran.namn === SKON), []);
  assert.deepEqual(utan.filter(({ handling }) => handling === 'dra-kort').map(({ val }) => val), ['bortvald']);
});

test('en film utan handling ger ingen rad', () => {
  const { handling: _handling, ...otolkad } = film('okand', 'vila', VILAN, 30, VILAN);
  assert.deepEqual(standardUr(lista([...FILMER, otolkad])), standardUr(lista()));
});

test('två filmer på samma väg: den första spelbara blir förval och den andra bortvald', () => {
  const { niva: _niva, ...parkerad } = film('noll', 'vila', VILAN, 30, VILAN);
  const rader = standardUr(lista([parkerad, film('ett', 'vila', VILAN, 30, VILAN), film('tva', 'vila', VILAN, 20, VILAN)]));
  assert.deepEqual(rader.map(({ kedja: [bit], val }) => [bit?.avtryck, val]), [['noll', 'bortvald'], ['ett', 'forval'], ['tva', 'bortvald']]);
  assert.deepEqual(provaSchema(rader), []);
});

test('en delning från en annan hand är en egen väg med eget förval, och krävs aldrig', () => {
  const [ett, tva] = [
    film('ur-ett', 'dela', SKON, 6, SKON, { mal: { plats: 1, hand: 3, franHand: 1 } }), film('ur-tva', 'dela', SKON, 9, SKON, { mal: { plats: 1, hand: 3 } }),
  ];
  for (const rader of [[ett, tva], [tva, ett], [ett]]) {
    const hela = standardUr(lista([...FILMER, ...rader]));
    const schemat = hela.filter(({ handling }) => handling === 'dela');
    assert.deepEqual(schemat.map(({ kedja: [bit], mal, val, kravs }) => [bit?.avtryck, mal, val, kravs]),
      rader.map(({ avtryck, mal }) => [avtryck, mal, 'forval', false]), 'ensam tar den inte heller den vanligas plats');
    assert.deepEqual(provaSchema(hela), []);
    // De andra raderna är desamma som utan delningarna.
    assert.deepEqual(hela.filter(({ handling }) => handling !== 'dela'), standardUr(lista()));
  }
  const spelas = (mal: Rad['mal'] & object) => spela(grafUr(lista([...FILMER, ett, tva])), [{ handling: 'dela', mal }], SKON).led.map(({ film: { avtryck } }) => avtryck);
  assert.deepEqual([spelas({ plats: 1, hand: 3 }), spelas({ plats: 1, hand: 3, franHand: 1 })], [['ur-tva'], ['ur-ett']]);
});

test('paketets lista: varje tolkad väg finns en gång, och inget annat', () => {
  const ankaret = (pos: string) => ({ namn: LISTA.poser[pos]!.ankare, version: LISTA.poser[pos]!.version });
  const tolkade = LISTA.rader.flatMap(({ handling, mal = {}, fran, till }) => (handling ? [vagen({ handling, mal, fran: ankaret(fran), till: ankaret(till) })] : []));
  const vagar = STANDARD_1.map(vagen);
  assert.equal(new Set(vagar).size, vagar.length, 'en väg finns två gånger');
  assert.deepEqual([...new Set(tolkade)].filter((vag) => !vagar.includes(vag)), []);
  const nya = STANDARD_1.filter((rad) => !tolkade.includes(vagen(rad)));
  assert.ok(nya.every(({ handling, fran, till }) => handling === 'ge-kort' && fran.namn === SKON && till.namn === SKON));
});

test('paketets lista: varje kort till hand 1 och till dealern har en hel giv, och schemat har inga brister', () => {
  assert.deepEqual(provaSchema(STANDARD_1), []);
  const kort = [1, 2, 3, 4, 5, 6, 7];
  const ska = [...kort.flatMap((plats) => kort.map((nr) => ({ plats, hand: 1, kort: nr }))), ...kort.map((nr) => ({ kort: nr }))];
  assert.deepEqual(ska.filter((mal) => {
    const [giv] = givTill(STANDARD_1, mal).filter(({ fran, val }) => fran.namn === SKON && val === 'forval');
    return giv === undefined;
  }), []);
  // Varje bit finns i sin film, och varje spelbar rad är märkt efter kravet.
  const filmer = new Map(LISTA.rader.map((rad) => [rad.avtryck, rad]));
  for (const { kedja, handling, kravs } of STANDARD_1) {
    assert.ok(kedja.every(({ avtryck, start, rutor }) => start + rutor <= (filmer.get(avtryck)?.rutor ?? 0)));
    assert.equal(kravs, KRAVDA.has(handling));
  }
});

test('listansRad hittar varje rad i paketets lista på rörelsens id, och aldrig raden för en rörelse vars film är utbytt', () => {
  // Två rader med samma id hade gett den ena den andras avtryck.
  assert.ok(STANDARD_1.every((rad) => listansRad(rorelseId(rad)) === rad), 'en rad går inte att hitta');
  // Samma väg, samma versioner av ankarna och lika många rutor, men en av filmerna är en annan: så ser en gammal rörelse ut.
  for (const rad of STANDARD_1) {
    for (const nr of rad.kedja.keys()) {
      const gammal = { ...rad, kedja: rad.kedja.map((bit, i) => (i === nr ? { ...bit, avtryck: '0'.repeat(64) } : bit)) };
      assert.equal(listansRad(rorelseId(gammal)), null);
    }
  }
  const [rad] = STANDARD_1 as [Schemarad];
  assert.deepEqual([listansRad(rorelseId({ ...rad, handling: 'okand' })), listansRad('okand'), listansRad('')], [null, null, null]);
});

test('nollställda krav döljer inte att handen blir stående vid skon', () => {
  const utanHem = STANDARD_1.filter(({ handling }) => handling !== 'fran-skon');
  const stannar = ospelbara(utanHem);
  assert.ok(stannar.length > 0);
  assert.deepEqual(ospelbara(utanHem.map((rad) => ({ ...rad, kravs: false }))), stannar);
  assert.deepEqual(ospelbara(STANDARD_1), []);
});

test('de första raderna räcker för allt som krävs, går att spela och ryms i bordets tider', () => {
  assert.deepEqual(provaSchema(FORSTA_RADERNA), []);
  assert.deepEqual(ospelbara(FORSTA_RADERNA), []);
  assert.deepEqual(saknas(uppgifter(FORSTA_RADERNA), uppgifter(STANDARD_1.filter(({ handling }) => KRAVDA.has(handling)))), []);
  assert.deepEqual(forLanga(FORSTA_RADERNA, BORDETS_TIDER, LISTA.bilderPerSekund), []);
  // Inget mer än så: ingen annan hand, inget som kan väntas med och inga delar av en giv.
  for (const { val, handling, mal, fran, till } of FORSTA_RADERNA) {
    assert.deepEqual([val, mal.hand ?? 1], ['forval', 1]);
    assert.ok(KRAVDA.has(handling) || handling === 'fran-skon', handling);
    if (handling === 'ge-kort') assert.deepEqual([fran.namn, till.namn], [SKON, SKON]);
  }
});

test('fälls: utan fran-skon går inget kort i de första raderna att spela', () => {
  const korten = FORSTA_RADERNA.filter(({ handling }) => handling === 'ge-kort');
  const stannar = ospelbara(FORSTA_RADERNA.filter(({ handling }) => handling !== 'fran-skon'));
  assert.ok(korten.length > 0);
  assert.deepEqual(saknas(stannar, uppgifter(korten)), []);
});
