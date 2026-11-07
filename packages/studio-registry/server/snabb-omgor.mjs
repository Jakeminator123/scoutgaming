// Ett klipp i taget i en snabbdealers klippserie (/skapa/snabb, POST /studio/api/jobs/snabb/<kedja>/omgor): facken som
// steget omgor i snabblaget gör om eller lägger till (services/studio-worker/pipelines/snabblage/lib/dealer.mjs
// OMGOR_KLIPP), deras namn på sidan och vad en omgörning kostar enligt prislistan. Ingen modul här anropar något betalt.

/** Vilovarianter som kan läggas till eller göras om (wan3, VILA först och sist; dealer.mjs BETEENDE). */
export const OMGOR_BETEENDEN = Object.freeze(['blinkar', 'kliar-huvud', 'blick', 'nickar', 'ler']);
/** Klippen som steget omgor tar; samma mönster som dealer.mjs OMGOR_KLIPP och kontraktets SNABBLAGE_KLIPP. */
export const OMGOR_KLIPP = /^(grundloop|tillbord|(pos[1-7]|posdealer)(-(i|v|iv))?|hole|hole-i|flip|vila_till_redo|redo_till_vila|beteende:(blinkar|kliar-huvud|blick|nickar|ler)|block:block_0[1-5])$/;
/** Högst så många klipp i en omgörning (kontraktet). */
export const OMGOR_MAX = 8;

// Filmbankens segment i bildrutor (paow-v1 plan.json, 2026-11-07). Ett segment under 49 rutor skickas förlängt till 49
// (Runways minsta aleph2-källa, dealer.mjs omgorKalla), så det kostar som 49 rutor. Workern räknar på bankens egen
// plan.json och skriver det verkliga beloppet i jobbets journal; tabellen ger sidan priset innan något köas.
const RUTOR = Object.freeze({
  'pos1-iv': 81, 'pos1-i': 60, pos1: 39, 'pos1-v': 60, 'pos2-iv': 78, 'pos2-i': 60, pos2: 39, 'pos2-v': 57,
  'pos3-iv': 80, 'pos3-i': 60, pos3: 39, 'pos3-v': 59, 'pos4-iv': 77, 'pos4-i': 60, pos4: 39, 'pos4-v': 56,
  'pos5-iv': 72, 'pos5-i': 60, pos5: 39, 'pos5-v': 51, 'pos6-iv': 73, 'pos6-i': 60, pos6: 39, 'pos6-v': 52,
  'pos7-iv': 80, 'pos7-i': 60, pos7: 39, 'pos7-v': 59, 'posdealer-iv': 68, 'posdealer-i': 60, posdealer: 39, 'posdealer-v': 47,
  'hole-i': 60, hole: 39, flip: 56, vila_till_redo: 21, redo_till_vila: 21,
});
const ALEPH2_MIN_RUTOR = 49;
// Ett helt block (block:block_0N) kostar som i steget dealer: snabblagets kostnad.mjs BLOCK (övre, förväntat), samma
// tal som Dealer Factorys estimat och Runways debitering för tidigare dealrar.
const BLOCK_PRIS = Object.freeze({ block_01: [277, 252], block_02: [229, 224], block_03: [215, 196], block_04: [219, 196], block_05: [182, 168] });
/** Vad varje block innehåller, i sidans ord. */
const BLOCK_INNEHALL = Object.freeze({ block_01: 'giv till plats 1–2 och till och från skon', block_02: 'giv till plats 3–4', block_03: 'giv till plats 5–6',
  block_04: 'giv till plats 7 och till dealern', block_05: 'dolt kort och vändning' });
/** Blocket i ett klippnamn block:<block>, annars null. */
export const omgorBlock = klipp => /^block:(block_0[1-5])$/.exec(klipp)?.[1] ?? null;
// Prislistan (snabblagets kostnad.mjs): aleph2 28 credits/s, wan3 20 credits/s (5 s = 100).
const aleph2 = sekunder => ({ hogst: Math.ceil(sekunder * 28), forvantat: Math.floor(sekunder) * 28 });
const WAN3 = 100;
/** Grundloopens kandidater i en omgörning (snabblagets kandidater.beteende, förval 2). */
const GRUNDLOOP_KANDIDATER = 2;

const PLATS = { i: 'från vila', v: 'åter till vila', iv: 'från vila och åter' };
const BETEENDE_NAMN = Object.freeze({ blinkar: 'Blinkar', 'kliar-huvud': 'Kliar sig i huvudet', blick: 'Tittar åt sidan', nickar: 'Nickar', ler: 'Ler' });
/** Fackets namn på sidan, utan tekniska ord. */
export function omgorRubrik(klipp) {
  if (klipp === 'grundloop') return 'Vila';
  if (klipp === 'tillbord') return 'Kommer till bordet och går därifrån';
  if (klipp.startsWith('beteende:')) return BETEENDE_NAMN[klipp.slice(9)] ?? klipp.slice(9);
  if (klipp === 'hole') return 'Dolt kort till dealern';
  if (klipp === 'hole-i') return `Dolt kort till dealern, ${PLATS.i}`;
  if (klipp === 'flip') return 'Vänder det dolda kortet';
  if (klipp === 'vila_till_redo') return 'Från vila till redo';
  if (klipp === 'redo_till_vila') return 'Från redo till vila';
  const block = omgorBlock(klipp);
  if (block) return `Hela blocket ${Number(block.slice(-2))}: ${BLOCK_INNEHALL[block]}`;
  const m = /^(pos([1-7])|posdealer)(?:-(i|v|iv))?$/.exec(klipp);
  if (!m) return klipp;
  const mal = m[2] ? `Giv till plats ${m[2]}` : 'Giv till dealern';
  return m[3] ? `${mal}, ${PLATS[m[3]]}` : mal;
}

/** Facken i den ordning sidan visar dem, i tre grupper. */
export const OMGOR_FACK = Object.freeze([
  ...['grundloop', ...OMGOR_BETEENDEN.map(b => `beteende:${b}`)].map(klipp => ({ klipp, grupp: 'vila' })),
  { klipp: 'tillbord', grupp: 'bordet' },
  ...[...[1, 2, 3, 4, 5, 6, 7].map(n => `pos${n}`), 'posdealer'].flatMap(p => ['', '-i', '-v', '-iv'].map(s => ({ klipp: `${p}${s}`, grupp: 'giv' }))),
  ...['hole', 'hole-i', 'flip', 'vila_till_redo', 'redo_till_vila'].map(klipp => ({ klipp, grupp: 'giv' })),
  // Ett helt block gör om alla dess klipp i en tagning (när blocket som helhet blev fel, till exempel en dealer som växt).
  ...[1, 2, 3, 4, 5].map(nr => ({ klipp: `block:block_0${nr}`, grupp: 'giv' })),
].map(row => Object.freeze({ ...row, rubrik: omgorRubrik(row.klipp) })));
export const OMGOR_GRUPPER = Object.freeze({ vila: 'Vila och gester', bordet: 'Till och från bordet', giv: 'Giv och kort' });

/** En omgörnings klipp, kontrollerade: 1–8 olika av OMGOR_KLIPP, annars null. */
export function omgorKlipp(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > OMGOR_MAX || new Set(value).size !== value.length
    || value.some(klipp => typeof klipp !== 'string' || !OMGOR_KLIPP.test(klipp))) return null;
  return [...value];
}

/** Vad omgörningen kostar enligt prislistan: {hogst, forvantat, rader:[{klipp, rubrik, hogst, forvantat}]}. */
export function omgorKostnad(klipp) {
  const rader = klipp.map(k => {
    const pris = k === 'grundloop' ? { hogst: GRUNDLOOP_KANDIDATER * WAN3, forvantat: GRUNDLOOP_KANDIDATER * WAN3 }
      : k === 'tillbord' ? { hogst: 2 * WAN3, forvantat: 2 * WAN3 }
        : k.startsWith('beteende:') ? { hogst: WAN3, forvantat: WAN3 }
          : omgorBlock(k) ? { hogst: BLOCK_PRIS[omgorBlock(k)][0], forvantat: BLOCK_PRIS[omgorBlock(k)][1] }
          : aleph2(Math.max(RUTOR[k] ?? ALEPH2_MIN_RUTOR, ALEPH2_MIN_RUTOR) / 24);
    return { klipp: k, rubrik: omgorRubrik(k), ...pris };
  });
  return { hogst: rader.reduce((sum, row) => sum + row.hogst, 0), forvantat: rader.reduce((sum, row) => sum + row.forvantat, 0), rader };
}
