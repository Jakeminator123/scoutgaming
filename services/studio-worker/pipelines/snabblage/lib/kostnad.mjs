// Priser i Runway-credits (1 credit = 0,01 USD). Samma tal som videostudions recipes.mjs och Dealer Factorys config.py,
// och "förväntat" är vad Runway faktiskt debiterade för Vera/Orbit 2026-11-05 (JOURNAL.md, robot/JOURNAL.md).
import { SNABB_BLOCK } from '../../../../../packages/studio-registry/server/snabb-omgor.mjs';

export const USD_PER_CREDIT = 0.01;

export const PRIS = Object.freeze({
  gen4_image: { per: 'bild', credits: 8, kalla: 'recipes.mjs gen4ImageEstimate: 8 credits per bild i 1080p' },
  gpt_image_2_5_flare: { per: 'bild', credits: 8, forvantat: 6, kalla: 'Dealer Factory config.py IMAGE_CREDITS_ESTIMATE 8; uppmätt 6 (Vera, robot)' },
  aleph2: { perSekund: 28, kalla: 'Dealer Factory config.py VIDEO_CREDITS_PER_SECOND 28 (uppåt till hela credits); Runway debiterade hela sekunder nedåt' },
  wan3_1080p: { perSekund: 20, kalla: 'recipes.mjs dealer-clip-i2v: wan3 auto_1080p 20 credits/s (entre-utgang/README.md: 100 per 5 s-klipp)' },
  'kling3.0_standard': { perSekund: 9, sekunder: 5, credits: 45, kalla: 'recipes.mjs LOOP_MODELS: 9 credits/s × 5 s, utan ljud' },
});

// PAOW-bankens fem block (bank/paow-v1/plan.json) och uppmätt debitering (palma-man, Vera, robot): ur den delade tabellen
// i packages/studio-registry/server/snabb-omgor.mjs (SNABB_BLOCK), som sidans omgörning också räknar med.
export const BLOCK = Object.freeze(SNABB_BLOCK.map(({ block, ovre, forvantat }) => Object.freeze({ block, ovre, forvantat })));

export const aleph2 = sekunder => ({ ovre: Math.ceil(sekunder * 28), forvantat: Math.floor(sekunder) * 28 });
// Grundloopen, varianterna, gesten och till/från bord: wan3(5) = 100 per kandidat. Tal-kroppen (talkropp.mjs): wan3(10) = 200
// per kandidat, två kandidater = 400 per dealer; dealerstegets högsta blir då 2 770 (förväntat 2 642).
export const wan3 = (sekunder = 5) => ({ ovre: 20 * sekunder, forvantat: 20 * sekunder });
export const usd = credits => (credits * USD_PER_CREDIT).toFixed(2).replace('.', ',');
