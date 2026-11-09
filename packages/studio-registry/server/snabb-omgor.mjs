// Ett klipp i taget i en snabbdealers klippserie (/studio/snabb, POST /admin-app/api/jobs/snabb/<kedja>/omgor): facken som
// steget omgor i snabblaget gör om eller lägger till (services/studio-worker/pipelines/snabblage/lib/dealer.mjs
// OMGOR_KLIPP), deras namn på sidan och vad en omgörning kostar enligt prislistan. Ingen modul här anropar något betalt.
// Påfyllningen till en högre klippnivå (niva:<nivå>, klippnivåerna i packages/presentation/contracts/clip-tiers.mjs) är en
// omgörning av det som nivån har och dealern saknar; workern läser vad som saknas ur dealerns filer.
import { CLIP_TIERS, CLIP_TIER_LABELS, clipTierFill, isClipTier } from '../../presentation/contracts/clip-tiers.mjs';

/** Kedjans klippnivå (omfattning) ur ett angivet värde: grund eller utokad; null för allt annat (clip-tiers.mjs isClipTier). */
export const omgorOmfattning = value => (isClipTier(value) ? value : null);
/** Nivåerna som går att fylla på till: alla utom den lägsta. */
const PAFYLLNINGSNIVAER = CLIP_TIERS.slice(1);

/** Vilovarianter som kan läggas till eller göras om (wan3, VILA först och sist; dealer.mjs BETEENDE). */
export const OMGOR_BETEENDEN = Object.freeze(['blinkar', 'kliar-huvud', 'blick', 'nickar', 'ler']);
/**
 * Väntbitarna (Kevin/Emil, dealers.js:95-103): korta vilor på cirka 1 s som spelas medan spelaren bestämmer sig (fasen
 * decide), VILA först och sist. Steget dealer gör kedjans förval av dem (planera.mjs FORVAL.vantbitar) och omgor gör om
 * eller lägger till en i taget som facket vantbit:<n> (wan3, en kandidat, 100 credits; dealer.mjs VANTBITAR).
 */
export const OMGOR_VANTBITAR = Object.freeze([1, 2, 3]);
/**
 * Klippen som steget omgor tar: den enda definitionen (dealer.mjs och kontraktet studio-jobs-contract.mjs läser den härifrån).
 * Ett helt block är block:block_NN; vilka block som finns avgör kedjans filmbank (SNABB_BLOCKBANKER: PAOW 5, Standard 2 10),
 * och omgorKlipp nekar ett block som banken inte har. gest är den tysta gesten i talfacken (wan3, VILA först och sist,
 * 100 credits).
 */
export const OMGOR_KLIPP = new RegExp(`^(grundloop|tillbord|gest|talkropp|${PAFYLLNINGSNIVAER.map(niva => `niva:${niva}`).join('|')}|(pos[1-7]|posdealer)(-(i|v|iv))?|hole|hole-i|flip|vila_till_redo|redo_till_vila|beteende:(blinkar|kliar-huvud|blick|nickar|ler)|vantbit:[1-3]|block:block_(?:0[1-9]|[1-9][0-9]))$`);
/**
 * Påfyllningens nivå i ett klippnamn niva:<nivå> (bara en högre nivå än Grund går att fylla på till), annars null. En
 * påfyllning står ensam i omgörningen: workern gör den till klippen som dealern saknar (OMGOR_PAFYLLNING).
 */
export const omgorNiva = klipp => { const m = /^niva:([a-z]+)$/.exec(klipp ?? ''); return m && PAFYLLNINGSNIVAER.includes(m[1]) ? m[1] : null; };
/** Klippen som en påfyllning till nivån högst gör (de som nivån har och Grund saknar), i klippnivåernas ordning. */
export const OMGOR_PAFYLLNING = Object.freeze(Object.fromEntries(PAFYLLNINGSNIVAER.map(niva => [niva, Object.freeze(clipTierFill(CLIP_TIERS[0], niva))])));
/** Väntbitens typ i vila.json och filnamnet (vantbit-<n>; dealer.mjs vantbitTyp). */
export const omgorVantbitTyp = nr => `vantbit-${nr}`;
/**
 * Filnamnet för en vila/-leverans av typen typ (vilovariant, väntbit, talkropp): den enda definitionen. dealer.mjs
 * (variantFil, vila.json) och talkropp.mjs (talkroppFil) bygger sina filnamn med den.
 */
export const omgorVilaFil = (namn, typ) => `${namn}_vila_${typ}_01.mp4`;
/** Leveransens fil för ett av påfyllningens klipp (vilovariant, väntbit eller tal-kroppen), relativt dealerns mapp, eller null. */
export function omgorLeveransFil(klipp, namn) {
  if (klipp === 'talkropp') return `vila/${omgorVilaFil(namn, 'talkropp')}`;
  const vantbit = /^vantbit:([1-3])$/.exec(klipp ?? '')?.[1];
  if (vantbit) return `vila/${omgorVilaFil(namn, omgorVantbitTyp(vantbit))}`;
  const beteende = /^beteende:([a-z-]+)$/.exec(klipp ?? '')?.[1];
  return beteende ? `vila/${omgorVilaFil(namn, beteende)}` : null;
}
/** Högst så många klipp i en omgörning (kontraktet). */
export const OMGOR_MAX = 8;

// Filmbankens segment i bildrutor (paow-v1 plan.json, 2026-11-07). Ett segment under 49 rutor skickas förlängt till 49
// (Runways minsta aleph2-källa, dealer.mjs omgorKalla), så det kostar som 49 rutor. Workern räknar på bankens egen
// plan.json och skriver det verkliga beloppet i jobbets journal; tabellen ger sidan priset innan något köas.
const RUTOR_PAOW = Object.freeze({
  'pos1-iv': 81, 'pos1-i': 60, pos1: 39, 'pos1-v': 60, 'pos2-iv': 78, 'pos2-i': 60, pos2: 39, 'pos2-v': 57,
  'pos3-iv': 80, 'pos3-i': 60, pos3: 39, 'pos3-v': 59, 'pos4-iv': 77, 'pos4-i': 60, pos4: 39, 'pos4-v': 56,
  'pos5-iv': 72, 'pos5-i': 60, pos5: 39, 'pos5-v': 51, 'pos6-iv': 73, 'pos6-i': 60, pos6: 39, 'pos6-v': 52,
  'pos7-iv': 80, 'pos7-i': 60, pos7: 39, 'pos7-v': 59, 'posdealer-iv': 68, 'posdealer-i': 60, posdealer: 39, 'posdealer-v': 47,
  'hole-i': 60, hole: 39, flip: 56, vila_till_redo: 21, redo_till_vila: 21,
});
// Standard 2 (astrid2-v1 plan.json, 2026-11-07): varje giv är en -iu-tagning på 87 rutor (24 in, 39 giv, 24 ut).
const RUTOR_STANDARD_2 = Object.freeze({
  ...Object.fromEntries([1, 2, 3, 4, 5, 6, 7, 'dealer'].flatMap(n => [[`pos${n}-iv`, 87], [`pos${n}-i`, 63], [`pos${n}`, 39], [`pos${n}-v`, 63]])),
  'hole-i': 63, hole: 39, flip: 39, vila_till_redo: 24, redo_till_vila: 24,
});
const RUTOR = Object.freeze({ paow: RUTOR_PAOW, astrid2: RUTOR_STANDARD_2 });
const ALEPH2_MIN_RUTOR = 49;
/**
 * Källans rutor när poserna låses med nyckelbilder i par (services/studio-worker/pipelines/snabblage/lib/nyckelbilder.mjs):
 * klippets sista ruta får en nyckelbild, och Runway tar en nyckelbild bara inom källans längd i hela sekunder nedåt, så
 * källan förlängs till nästa hela sekund (Empas nyckelbildsprov 2026-11-07). aleph2 debiteras per sekund källa.
 */
export const nyckelbildRutor = rutor => kallaForNyckelbild(rutor - 1, rutor);
/**
 * Runways regel för nyckelbilderna, den enda implementationen (workerns nyckelbilder.mjs förlänger källan med den): en
 * nyckelbild i ruta `sista` ryms bara inom källans längd i hela sekunder nedåt, så källan på `kallaRutor` rutor blir
 * nästa hela sekund när den inte gör det. Svarar källans rutor efter förlängningen.
 */
export function kallaForNyckelbild(sista, kallaRutor, fps = 24) {
  return sista / fps > Math.floor(kallaRutor / fps) ? Math.ceil(sista / fps) * fps : kallaRutor;
}
/** Ett blockklipps källa i omgörningen: minst 49 rutor (Runways minsta aleph2-källa) och förlängd för nyckelbilderna. */
export const omgorKallaRutor = rutor => (rutor < ALEPH2_MIN_RUTOR ? ALEPH2_MIN_RUTOR : nyckelbildRutor(rutor));
/** aleph2 för ett block eller en källa på `rutor` rutor (28 credits/s, övre uppåt, förväntat hela sekunder nedåt). */
const aleph2Block = rutor => ({ ovre: Math.ceil(rutor / 24 * 28), forvantat: Math.floor(rutor / 24) * 28 });
/**
 * PAOW-bankens fem block (paow-v1 plan.json): rutor, pris (aleph2 på källan förlängd till hela sekunder för nyckelbilderna,
 * nyckelbildRutor; före nyckelbilderna debiterade Runway hela sekunder nedåt, 252/224/196/196/168 för palma-man, Vera och
 * robot), innehåll i sidans ord och de klipp ur blocket som steget omgor tar. Den enda tabellen:
 * snabblagets kostnad.mjs BLOCK (steget dealer, planen) och steget omgor läser den härifrån, och ett helt block och ett
 * av dess egna klipp i samma omgörning nekas här (omgorKlipp, kontraktet) innan något jobb köas.
 */
export const SNABB_BLOCK = Object.freeze([
  { block: 'block_01', rutor: 237, innehall: 'giv till plats 1–2 och till och från skon',
    klipp: ['pos1-iv', 'pos1-i', 'pos1', 'pos1-v', 'pos2-iv', 'pos2-i', 'pos2', 'pos2-v', 'vila_till_redo', 'redo_till_vila'] },
  { block: 'block_02', rutor: 196, innehall: 'giv till plats 3–4', klipp: ['pos3-iv', 'pos3-i', 'pos3', 'pos3-v', 'pos4-iv', 'pos4-i', 'pos4', 'pos4-v'] },
  { block: 'block_03', rutor: 184, innehall: 'giv till plats 5–6', klipp: ['pos5-iv', 'pos5-i', 'pos5', 'pos5-v', 'pos6-iv', 'pos6-i', 'pos6', 'pos6-v'] },
  { block: 'block_04', rutor: 187, innehall: 'giv till plats 7 och till dealern',
    klipp: ['pos7-iv', 'pos7-i', 'pos7', 'pos7-v', 'posdealer-iv', 'posdealer-i', 'posdealer', 'posdealer-v'] },
  { block: 'block_05', rutor: 156, innehall: 'dolt kort och vändning', klipp: ['hole-i', 'hole', 'flip'] },
].map(row => Object.freeze({ ...row, ...aleph2Block(nyckelbildRutor(row.rutor)), klipp: Object.freeze(row.klipp) })));
// Standard 2 (astrid2-v1 plan.json, 2026-11-07): ett block per -iu-tagning (ledarens beslut efter Empas klipp: aleph2 låser
// bara blockets ruta 0, så VILA mitt i ett långt block drev). pos1 112 rutor (25 rutor andning efter, för redo_till_vila),
// pos2–pos7 och posdealer 87, hole 73 (10 rutor andning efter, för hole) och flip med vilan fingrar 112. Pris ur prislistan
// (aleph2 28 credits/s på källan förlängd till hela sekunder för nyckelbilderna, nyckelbildRutor); inget block är debiterat ännu.
const giv = p => [`${p}-iv`, `${p}-i`, p, `${p}-v`];
export const SNABB_BLOCK_STANDARD_2 = Object.freeze([
  { block: 'block_01', rutor: 112, innehall: 'giv till plats 1 och till och från skon', klipp: [...giv('pos1'), 'vila_till_redo', 'redo_till_vila'] },
  ...[2, 3, 4, 5, 6, 7].map(n => ({ block: `block_0${n}`, rutor: 87, innehall: `giv till plats ${n}`, klipp: giv(`pos${n}`) })),
  { block: 'block_08', rutor: 87, innehall: 'giv till dealern', klipp: giv('posdealer') },
  { block: 'block_09', rutor: 73, innehall: 'dolt kort', klipp: ['hole-i', 'hole'] },
  { block: 'block_10', rutor: 112, innehall: 'vändning av det dolda kortet', klipp: ['flip'] },
].map(row => Object.freeze({ ...row, ...aleph2Block(nyckelbildRutor(row.rutor)), klipp: Object.freeze(row.klipp) })));
/**
 * Blocktabellen per filmbank (kedjans indata filmbank; snabblagets kostnad.mjs FILMBANKER läser den härifrån). En kedja
 * utan filmbank är gjord före Standard 2 och är PAOW.
 */
export const SNABB_BLOCKBANKER = Object.freeze({ paow: SNABB_BLOCK, astrid2: SNABB_BLOCK_STANDARD_2 });
/** Kedjans filmbank som namn i tabellen: paow (förval) eller astrid2; null för en okänd bank. */
export const omgorFilmbank = (filmbank = 'paow') => (typeof filmbank === 'string' && Object.hasOwn(SNABB_BLOCKBANKER, filmbank) ? filmbank : null);
const tabell = filmbank => SNABB_BLOCKBANKER[omgorFilmbank(filmbank) ?? 'paow'];
const blockRad = (block, filmbank) => tabell(filmbank).find(row => row.block === block) ?? null;
/** Blocket i ett klippnamn block:<block>, annars null. */
export const omgorBlock = klipp => /^block:(block_(?:0[1-9]|[1-9][0-9]))$/.exec(klipp)?.[1] ?? null;
/** Ett helt block och ett av dess egna klipp i samma lista: [[block:<block>, klipp], …] (tomt när listan går ihop). */
export function omgorBlockKrock(klipp, filmbank = 'paow') {
  return klipp.filter(omgorBlock).flatMap(k => klipp.filter(x => blockRad(omgorBlock(k), filmbank)?.klipp.includes(x)).map(x => [k, x]));
}
// Prislistan (snabblagets kostnad.mjs): aleph2 28 credits/s, wan3 20 credits/s (5 s = 100).
const aleph2 = sekunder => ({ hogst: Math.ceil(sekunder * 28), forvantat: Math.floor(sekunder) * 28 });
const WAN3 = 100;
/**
 * Till och från bord i en omgörning: helfigur-ankaret (en gpt_image_2_5_flare-bild, 8 credits, uppmätt 6) och en wan3-del
 * per riktning (workerns tillbord.mjs tillBordJobb; delen mellan VILA och ankaret är syntetisk och gratis). Priset kan inte
 * härledas ur tillBordJobb här: paketet läses av Admin, och tillbord.mjs läser prislistan i kostnad.mjs, som läser
 * blocktabellerna härifrån, så en import åt andra hållet blir ett kretsberoende och drar in workerns ffmpeg-kod i Admin.
 * services/studio-worker/test/snabb-tillbord.test.mjs låser i stället att priset är summan av de jobb som workerns omgor
 * planerar och samma som workerns omgorKostnad (taket).
 */
const OMGOR_TILLBORD_PRIS = Object.freeze({ hogst: 2 * WAN3 + 8, forvantat: 2 * WAN3 + 6 });
/**
 * Kandidaterna för grundloopen och tal-kroppen i en omgörning: kedjans kandidater.beteende (snabb-plan.json kandidater, som
 * jobbmotorns omgor tar ur planens indata), förval 2.
 */
const BETEENDE_KANDIDATER = 2;
/** Tal-kroppens längd i sekunder (wan3; jobbmotorns talkropp.mjs TALKROPP_SEKUNDER läser den härifrån). */
export const OMGOR_TALKROPP_SEKUNDER = 10;
const wan3Pris = sekunder => 20 * sekunder;

const PLATS = { i: 'från vila', v: 'åter till vila', iv: 'från vila och åter' };
const BETEENDE_NAMN = Object.freeze({ blinkar: 'Blinkar', 'kliar-huvud': 'Kliar sig i huvudet', blick: 'Tittar åt sidan', nickar: 'Nickar', ler: 'Ler' });
const VANTBIT_NAMN = Object.freeze({ 1: 'Väntar: andas djupt', 2: 'Väntar: lutar huvudet', 3: 'Väntar: rör fingrarna' });
/** Väntbitens nummer i ett klippnamn vantbit:<n>, annars null. */
export const omgorVantbit = klipp => { const m = /^vantbit:([1-3])$/.exec(klipp ?? ''); return m ? Number(m[1]) : null; };
/** Fackets namn på sidan, utan tekniska ord. */
export function omgorRubrik(klipp, filmbank = 'paow') {
  if (klipp === 'grundloop') return 'Vila';
  if (klipp === 'tillbord') return 'Kommer till bordet och går därifrån';
  if (klipp === 'gest') return 'Gest när dealern talar';
  if (klipp === 'talkropp') return 'Underlag för tal';
  if (omgorNiva(klipp)) return `Fyll på till ${CLIP_TIER_LABELS[omgorNiva(klipp)]}`;
  if (klipp.startsWith('beteende:')) return BETEENDE_NAMN[klipp.slice(9)] ?? klipp.slice(9);
  if (omgorVantbit(klipp)) return VANTBIT_NAMN[omgorVantbit(klipp)];
  if (klipp === 'hole') return 'Dolt kort till dealern';
  if (klipp === 'hole-i') return `Dolt kort till dealern, ${PLATS.i}`;
  if (klipp === 'flip') return 'Vänder det dolda kortet';
  if (klipp === 'vila_till_redo') return 'Från vila till redo';
  if (klipp === 'redo_till_vila') return 'Från redo till vila';
  const block = omgorBlock(klipp);
  if (block) return `Hela blocket ${Number(block.slice(-2))}: ${blockRad(block, filmbank)?.innehall ?? "finns inte i filmbanken"}`;
  const m = /^(pos([1-7])|posdealer)(?:-(i|v|iv))?$/.exec(klipp);
  if (!m) return klipp;
  const mal = m[2] ? `Giv till plats ${m[2]}` : 'Giv till dealern';
  return m[3] ? `${mal}, ${PLATS[m[3]]}` : mal;
}

/** Facken i den ordning sidan visar dem, i tre grupper, med rubrikerna för kedjans filmbank (blockens innehåll skiljer). */
export const omgorFack = (filmbank = 'paow') => Object.freeze([
  ...['grundloop', ...OMGOR_BETEENDEN.map(b => `beteende:${b}`), ...OMGOR_VANTBITAR.map(n => `vantbit:${n}`), 'gest', 'talkropp'].map(klipp => ({ klipp, grupp: 'vila' })),
  { klipp: 'tillbord', grupp: 'bordet' },
  ...[...[1, 2, 3, 4, 5, 6, 7].map(n => `pos${n}`), 'posdealer'].flatMap(p => ['', '-i', '-v', '-iv'].map(s => ({ klipp: `${p}${s}`, grupp: 'giv' }))),
  ...['hole', 'hole-i', 'flip', 'vila_till_redo', 'redo_till_vila'].map(klipp => ({ klipp, grupp: 'giv' })),
  // Ett helt block gör om alla dess klipp i en tagning (när blocket som helhet blev fel, till exempel en dealer som växt).
  ...tabell(filmbank).map(row => ({ klipp: `block:${row.block}`, grupp: 'giv' })),
].map(row => Object.freeze({ ...row, rubrik: omgorRubrik(row.klipp, filmbank) })));
/** PAOW-kedjans fack (en kedja från före Standard 2). */
export const OMGOR_FACK = omgorFack('paow');
export const OMGOR_GRUPPER = Object.freeze({ vila: 'Vila och gester', bordet: 'Till och från bordet', giv: 'Giv och kort' });

/**
 * En omgörnings klipp, kontrollerade: 1–8 olika av OMGOR_KLIPP, inget helt block tillsammans med ett av dess egna klipp
 * i kedjans filmbank (blocket gör om dem alla; omgorBlockKrock) och en påfyllning (niva:<nivå>) ensam, annars null. Utan filmbank: PAOW (en kedja från före
 * Standard 2; kontraktet får kedjans bank i omgörningens payload).
 */
export function omgorKlipp(value, { filmbank = 'paow' } = {}) {
  if (!omgorFilmbank(filmbank) || !Array.isArray(value) || value.length < 1 || value.length > OMGOR_MAX || new Set(value).size !== value.length
    || value.some(klipp => typeof klipp !== 'string' || !OMGOR_KLIPP.test(klipp) || (omgorBlock(klipp) && !blockRad(omgorBlock(klipp), filmbank)))
    || omgorBlockKrock(value, filmbank).length || (value.some(omgorNiva) && value.length > 1)) return null;
  return [...value];
}

/**
 * Vad omgörningen kostar enligt prislistan och kedjans filmbank: {hogst, forvantat, rader:[{klipp, rubrik, hogst, forvantat}]}.
 * En påfyllning kostar högst som alla dess klipp (raden har dem i delar); workern gör bara dem som dealern saknar.
 */
export function omgorKostnad(klipp, { filmbank = 'paow', kandidater = BETEENDE_KANDIDATER, delar: pafyllning = null } = {}) {
  const k2 = Number.isInteger(kandidater) && kandidater >= 1 && kandidater <= 4 ? kandidater : BETEENDE_KANDIDATER;
  const rader = klipp.map(k => {
    if (omgorNiva(k)) {
      // pafyllning: de av nivåns klipp som kedjan ännu saknar (snabb-api.mjs), annars alla.
      const delar = omgorKostnad([...(pafyllning ?? OMGOR_PAFYLLNING[omgorNiva(k)])], { filmbank, kandidater: k2 });
      return { klipp: k, rubrik: omgorRubrik(k, filmbank), hogst: delar.hogst, forvantat: delar.forvantat, delar: delar.rader };
    }
    const pris = k === 'grundloop' ? { hogst: k2 * WAN3, forvantat: k2 * WAN3 }
      : k === 'talkropp' ? { hogst: k2 * wan3Pris(OMGOR_TALKROPP_SEKUNDER), forvantat: k2 * wan3Pris(OMGOR_TALKROPP_SEKUNDER) }
      : k === 'tillbord' ? { ...OMGOR_TILLBORD_PRIS }
        : k.startsWith('beteende:') || omgorVantbit(k) || k === 'gest' ? { hogst: WAN3, forvantat: WAN3 }
          : omgorBlock(k) ? { hogst: blockRad(omgorBlock(k), filmbank).ovre, forvantat: blockRad(omgorBlock(k), filmbank).forvantat }
          : aleph2(omgorKallaRutor(RUTOR[omgorFilmbank(filmbank) ?? 'paow'][k] ?? ALEPH2_MIN_RUTOR) / 24);
    return { klipp: k, rubrik: omgorRubrik(k, filmbank), ...pris };
  });
  return { hogst: rader.reduce((sum, row) => sum + row.hogst, 0), forvantat: rader.reduce((sum, row) => sum + row.forvantat, 0), rader };
}
