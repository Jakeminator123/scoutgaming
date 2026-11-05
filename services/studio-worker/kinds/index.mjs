// Jobbtyperna som den här workern kör. Varje typ har en rad i kontraktet
// (packages/studio-registry/server/studio-jobs-contract.mjs: validering, försök, lease och tidsgräns) och en
// modul här med run({job, journal, signal, workDir, env, log}) → {summary}. Workern hämtar bara typer som
// finns här, så en äldre worker lämnar en ny typ köad.
//   echo        gratis rökprov för kedjan
//   snabblage   snabbläget, ett steg per jobb (adapter runt pipelines/snabblage, källan i dess SOURCE.md)
// Senare typer enligt motorkärnans plan (docs/plans/MOTORKARNA.md, steg 12): klippmätning och lobbymedia.
import { createBankReader } from '../lib/bank.mjs';
import { runEcho } from './echo.mjs';
import { createSnabblageKind } from './snabblage.mjs';

/**
 * Typerna med workerns resurser. blobEnv är lagrets token (config.blobEnv); filmbankens läsare får den,
 * medan stegets egen miljö (config.kindEnv) bara bär RUNWAY_API_KEY. client är workerns @vercel/blob-laddare.
 */
export function createWorkerKinds({ blobEnv = null, client = null, snabblage = {} } = {}) {
  const bank = blobEnv && client ? createBankReader({ env: blobEnv, client }) : null;
  return Object.freeze({
    echo: runEcho,
    snabblage: createSnabblageKind({ ...snabblage, bank }),
  });
}

/** Typerna utan lagerresurser (prov och kontraktskontroller); snabblägets bank nekas då. */
export const WORKER_KINDS = createWorkerKinds();
