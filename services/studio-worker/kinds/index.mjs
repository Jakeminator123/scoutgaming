// Jobbtyperna som den här workern kör. Varje typ har en rad i kontraktet
// (packages/studio-registry/server/studio-jobs-contract.mjs: validering, försök, lease och tidsgräns) och en
// modul här med run({job, journal, signal, workDir, env, log}) → {summary}. Workern hämtar bara typer som
// finns här, så en äldre worker lämnar en ny typ köad.
//   echo        gratis rökprov för kedjan
//   snabblage   snabbläget, ett steg per jobb (adapter runt pipelines/snabblage, källan i dess SOURCE.md)
// Senare typer enligt motorkärnans plan (docs/plans/MOTORKARNA.md, steg 12): klippmätning och lobbymedia.
import { runEcho } from './echo.mjs';
import { runSnabblage } from './snabblage.mjs';

export const WORKER_KINDS = Object.freeze({
  echo: runEcho,
  snabblage: runSnabblage,
});
