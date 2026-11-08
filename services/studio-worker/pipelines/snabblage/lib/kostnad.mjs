// Priser i Runway-credits (1 credit = 0,01 USD). Samma tal som videostudions recipes.mjs och Dealer Factorys config.py,
// och "förväntat" är vad Runway faktiskt debiterade för Vera/Orbit 2026-11-05 (JOURNAL.md, robot/JOURNAL.md).
import { SNABB_BLOCK, SNABB_BLOCK_STANDARD_2 } from '../../../../../packages/studio-registry/server/snabb-omgor.mjs';

export const USD_PER_CREDIT = 0.01;

export const PRIS = Object.freeze({
  gen4_image: { per: 'bild', credits: 8, kalla: 'recipes.mjs gen4ImageEstimate: 8 credits per bild i 1080p' },
  gpt_image_2_5_flare: { per: 'bild', credits: 8, forvantat: 6, kalla: 'Dealer Factory config.py IMAGE_CREDITS_ESTIMATE 8; uppmätt 6 (Vera, robot)' },
  aleph2: { perSekund: 28, kalla: 'Dealer Factory config.py VIDEO_CREDITS_PER_SECOND 28 (uppåt till hela credits); Runway debiterade hela sekunder nedåt' },
  wan3_1080p: { perSekund: 20, kalla: 'recipes.mjs dealer-clip-i2v: wan3 auto_1080p 20 credits/s (entre-utgang/README.md: 100 per 5 s-klipp)' },
  'kling3.0_standard': { perSekund: 9, sekunder: 5, credits: 45, kalla: 'recipes.mjs LOOP_MODELS: 9 credits/s × 5 s, utan ljud' },
});

export const aleph2 = sekunder => ({ ovre: Math.ceil(sekunder * 28), forvantat: Math.floor(sekunder) * 28 });

// Blockens pris per filmbank ur den delade tabellen i packages/studio-registry/server/snabb-omgor.mjs (SNABB_BLOCKBANKER),
// som sidans omgörning också räknar med: en tabell per bank, och kedjans bank väljer.
// PAOW-bankens fem block (bank/paow-v1/plan.json) och uppmätt debitering (palma-man, Vera, robot).
export const BLOCK = Object.freeze(SNABB_BLOCK.map(({ block, ovre, forvantat }) => Object.freeze({ block, ovre, forvantat })));
// Standard 2 (bank/astrid2-v1/plan.json, 2026-11-07): Astrids -iu-tagningar, 160, 174, 174, 174 och 189 rutor. Inte debiterat
// ännu, så förväntat är prislistans (hela sekunder nedåt, som Runway debiterade PAOW-blocken).
export const BLOCK_ASTRID2 = Object.freeze(SNABB_BLOCK_STANDARD_2.map(({ block, rutor, ovre, forvantat }) => Object.freeze({ block, rutor, ovre, forvantat })));

/**
 * Filmbankerna som Dealer Factory gör dealrar ur, per namn i Blob (croupier/bank/<bank>/) och kedjans indata (filmbank).
 * dir är fabrikens bankmapp, bankId plan.json:s bankId (fabrikens state.json sparar det per dealer), profil registrets
 * profil-id (filmed-profiles/registry.mjs), reling bankens relingsrad (plan.json reling.rad, som inramning.mjs bankensRelingsrad
 * läser ur den hämtade banken; PAOW har inget fält och FILMBANK_BORDSKANT 737). En kedja utan filmbank i sin indata är PAOW.
 */
export const FILMBANKER = Object.freeze({
  paow: Object.freeze({ bank: 'paow', dir: 'paow-v1', bankId: 'paow-motion-reference-v1', profil: 'kevin-paow-c7138759', namn: 'PAOW-banken', block: BLOCK, reling: 737 }),
  astrid2: Object.freeze({ bank: 'astrid2', dir: 'astrid2-v1', bankId: 'astrid2-motion-reference-v1', profil: 'kevin-astrid2-99d6447b', namn: 'Standard 2 (astrid2-v1)', block: BLOCK_ASTRID2, reling: 737 }),
});
/** Banken som nya dealrar görs ur (registrets STANDARD_FILM_BANK_ID). */
export const STANDARD_FILMBANK = 'astrid2';
/** Kedjans filmbank ur planens indata: fältet filmbank, annars PAOW (indata från före Standard 2). */
export function filmbankAv(indata) {
  const namn = indata?.filmbank ?? 'paow', bank = Object.hasOwn(FILMBANKER, namn) ? FILMBANKER[namn] : null;
  if (!bank) throw new Error(`okänd filmbank "${namn}" (kända: ${Object.keys(FILMBANKER).join(', ')})`);
  return bank;
}
// Grundloopen, varianterna, gesten, väntbitarna och till/från bord: wan3(5) = 100 per kandidat. Tal-kroppen (talkropp.mjs):
// wan3(10) = 200 per kandidat, två kandidater = 400 per dealer. Väntbitarna (dealer.mjs VANTBITAR, 2026-11-07): tre à en
// kandidat = 300 per dealer. Till och från bord i helfigur (tillbord.mjs): helfigur-ankaret 2 × 8 och fyra wan3-delar à 100
// (en per riktning och kandidat; delen mellan VILA och ankaret är syntetisk och gratis sedan 2026-11-08) = 416 (förväntat 412);
// dealerstegets högsta blir då 3 140 (förväntat 3 094) på PAOW och 3 114 (förväntat 3 066) på Standard 2. Blocken räknas på källan förlängd till hela sekunder för nyckelbilderna i par
// (nyckelbilder.mjs; PAOW 1 176 i stället för 1 122, Standard 2 1 150 i stället för 1 062).
export const wan3 = (sekunder = 5) => ({ ovre: 20 * sekunder, forvantat: 20 * sekunder });
export const usd = credits => (credits * USD_PER_CREDIT).toFixed(2).replace('.', ',');
