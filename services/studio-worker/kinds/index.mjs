// Jobbtyperna som den här workern kör. Varje typ har en rad i kontraktet
// (packages/studio-registry/server/studio-jobs-contract.mjs: validering, försök, lease och tidsgräns) och en
// modul här med run({job, journal, signal, workDir, env, log}) → {summary}. Workern hämtar bara typer som
// finns här, så en äldre worker lämnar en ny typ köad.
//   echo        gratis rökprov för kedjan
//   snabblage   snabbläget, ett steg per jobb (adapter runt pipelines/snabblage, källan i dess SOURCE.md)
//   snabb       snabbjobbet (/studio/snabb): en dealer ur foto och/eller beskrivning, en kedja med ett steg per jobb
//   talbank     dealerns talbank (rörligt tal) ur vilan, skoövergångarna och givklippen: CPU-poolen här, op "prep" på endpointen, bindningen i Admin
//   repliker    dealerns inspelade repliker med dealerns egen röst: ElevenLabs-ljudet här, op "bake" på endpointen, registreringen i Admin
//   talplats    dealerns GPU-plats: skapar eller tar över dealerns serverless-endpoint hos RunPod, läser tillbaka den och lämnar den till Admin
// Senare typer enligt motorkärnans plan (docs/plans/MOTORKARNA.md, steg 12): klippmätning och lobbymedia.
import { createStudioJobBlob } from '../../../packages/studio-registry/server/studio-job-blob.mjs';
import { createBankReader } from '../lib/bank.mjs';
import { runEcho } from './echo.mjs';
import { createSnabbKind } from './snabb.mjs';
import { createSnabblageKind } from './snabblage.mjs';
import { createReplikerKind } from './repliker.mjs';
import { createTalbankKind } from './talbank.mjs';
import { createTalplatsKind } from './talplats.mjs';

/**
 * Typerna med workerns resurser. blobEnv är lagrets token (config.blobEnv); filmbankens läsare får den,
 * medan stegets egen miljö (config.kindEnv) bara bär RUNWAY_API_KEY. client är workerns @vercel/blob-laddare.
 */
export function createWorkerKinds({ blobEnv = null, client = null, snabblage = {}, snabb = {}, talbank = {}, repliker = {}, talplats = {} } = {}) {
  const bank = blobEnv && client ? createBankReader({ env: blobEnv, client }) : null;
  // Snabbjobbets plan läser fotot ur planjobbets mapp med samma token; stegets process får det aldrig.
  const jobBlob = blobEnv && client ? createStudioJobBlob({ env: blobEnv, client }) : null;
  return Object.freeze({
    echo: runEcho,
    snabblage: createSnabblageKind({ ...snabblage, bank }),
    snabb: createSnabbKind({ ...snabb, bank, jobBlob }),
    // Talbanken läser dealerns klipp och skriver banken i lagret med samma token; utan lager nekas jobbet (talbank_nyckel_saknas).
    talbank: createTalbankKind({ ...talbank, blobEnv, client }),
    // Replikerna läser bankens manifest och skriver klippen i dealerns mediamapp med samma token; utan lager nekas jobbet (repliker_nyckel_saknas).
    repliker: createReplikerKind({ ...repliker, blobEnv, client }),
    // GPU-platsen talar bara med RunPod och Admin (STUDIO_WORKER_RUNPOD_API_KEY, STUDIO_WORKER_ADMIN_TOKEN); inget lager.
    talplats: createTalplatsKind(talplats),
  });
}

/** Typerna utan lagerresurser (prov och kontraktskontroller); snabblägets bank nekas då. */
export const WORKER_KINDS = createWorkerKinds();
