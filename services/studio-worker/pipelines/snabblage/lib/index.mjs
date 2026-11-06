// Snabbläget som portabelt bibliotek. Varje steg är en ren funktion (ctx, { plan }) → stegstatus; inga Windows-sökvägar
// här, allt kommer ur ctx (CLI:t snabblage.mjs på Jakobs dator, eller services/studio-worker i Docker).
//
// ctx = {
//   namn,                                   dealerns id (mappnamn och Admin-id om inget annat anges)
//   roots: { nyDealer, bank, studioApp, dealerFactory, repo },
//   tools: { ffmpeg, ffprobe, python, dealerFactoryPython },
//   runway: { keyProvider(): string, client(): Promise<{ asset, task, download, submit(path, body) }> },
//   journal: { plan(rad), betalt(rad) },     PLAN före varje betalt anrop, BETALT (task-id, faktiska credits) efter
//   log(text),
//   send: boolean,                          får betalda anrop göras (CLI: --send eller --kör)
//   worktree: boolean,                      steg 7 lägger koordinatfilerna i en worktree (CLI: --worktree eller --kör)
//   val: { <steg>: <kandidat> },            tvingade val (CLI: --val bakgrund=b)
//   tvinga: [ ... ],                        uttryckliga undantag (nyckelprov, inramning, block, df-omstart, klippkontroll)
//   klipp: [ ... ],                         steget omgor: klippen som görs om (grundloop, pos5, …)
//   farger: { harfarg, kladfarg },          dealerns uppmätta färger (sätts av steg 1)
// }
export { STEG, BETALDA, FORVAL, normaliseraIndata, planera, planMarkdown, indataSha } from './planera.mjs';
export { portratt } from './portratt.mjs';
export { bakgrund } from './bakgrund.mjs';
export { bord } from './bord.mjs';
export { stol } from './stol.mjs';
export { dealer, omgor } from './dealer.mjs';
export { placering } from './placering.mjs';
export { scen } from './scen.mjs';
export { entreUtgang } from './entreUtgang.mjs';
export { loopar } from './loopar.mjs';
export { lobbymedia } from './lobbymedia.mjs';
export { paket, publiceraKommando } from './paket.mjs';
export { kopplaTask, hamtaJobb, jobbStatus } from './jobb.mjs';
export { layout, stepState } from './util.mjs';

import { portratt } from './portratt.mjs';
import { bakgrund } from './bakgrund.mjs';
import { bord } from './bord.mjs';
import { stol } from './stol.mjs';
import { dealer, omgor } from './dealer.mjs';
import { placering } from './placering.mjs';
import { scen } from './scen.mjs';
import { entreUtgang } from './entreUtgang.mjs';
import { loopar } from './loopar.mjs';
import { lobbymedia } from './lobbymedia.mjs';
import { paket } from './paket.mjs';

/** Stegnamn → funktion. "publicera" körs aldrig av snabbläget (bara kommandot i PAKET.md). */
export const STEGFUNKTION = Object.freeze({ portratt, bakgrund, bord, stol, dealer, omgor, placering, scen, entre: entreUtgang, loopar, lobbymedia, paket });
