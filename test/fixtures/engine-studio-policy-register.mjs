import { registerHooks } from 'node:module';
const server = new URL('../../services/game/server.mjs', import.meta.url).href;
const fixture = new URL('./engine-studio-policy.mjs', import.meta.url).href;
// Preload for an engine started by test/fixtures/engine-qa.mjs with the Studio policy
// runtime: server.mjs's one Studio policy factory import resolves to the loopback
// wrapper. Every other import, including the published chat resolver, stays real.
// Each redirect is counted on stdout, before server.mjs prints its readiness line, and
// engine-qa.mjs requires at least one (it reads this exact text): after a move of server.mjs or
// studio-runtime.mjs this hook would match nothing and the engine would start, or refuse, with the real policy.
let matches = 0;
registerHooks({ resolve(specifier, context, nextResolve) {
  if (context.parentURL === server && specifier === './storage/studio-runtime.mjs') {
    process.stdout.write(`engine-qa studio policy hook matched ${++matches}\n`);
    return { url: fixture, shortCircuit: true };
  }
  return nextResolve(specifier, context);
} });
