#!/usr/bin/env node
// Kandidater med Runway för miljö v6: Kasinohallen (bakgrund) och borden (svart, grönt). Kostar credits.
//   node tools/miljo-v6/generera.mjs <bakgrund|svart|gront> --ut <mapp> [--bara <id,id>] [--env-file <.env.local>]
// Referensbilden (Jakobs kasinohall) och bord A läses ur återställningsmappen. Varje kandidat blir <id>.png + <id>.prompt.json.
import fs from 'node:fs';
import path from 'node:path';
import { genereraBild, referens, runway } from './lib/runway.mjs';
import { KANDIDATER } from './lib/recept.mjs';
import { ENV_LOCAL } from './lib/verktyg.mjs';

const args = process.argv.slice(2), del = args[0];
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i >= 0 ? args[i + 1] : fallback; };
if (!KANDIDATER[del]) { console.log(`del: ${Object.keys(KANDIDATER).join(', ')}`); process.exit(1); }
const ut = path.resolve(opt('ut', '.'));
const envFile = opt('env-file', ENV_LOCAL);
const bara = opt('bara') ? new Set(opt('bara').split(',')) : null;
fs.mkdirSync(ut, { recursive: true });
const client = runway(envFile);
const before = (await client.organization()).creditBalance;
console.log(`${del}: ${KANDIDATER[del].length} kandidater → ${ut} · saldo ${before} credits`);
const cache = new Map();
const jobb = KANDIDATER[del].filter(k => !bara || bara.has(k.id)).map(async k => {
  const refs = [];
  for (const [tag, file] of Object.entries(k.refs ?? {})) {
    if (!cache.has(file)) cache.set(file, referens(client, file, tag));
    refs.push({ ...(await cache.get(file)), tag });
  }
  try {
    const kvitto = await genereraBild(client, { ut: path.join(ut, `${k.id}.png`), body: k.body, refs });
    console.log(`  ${k.id}: klar, ${kvitto.credits ?? '?'} credits, ${kvitto.sekunder} s`);
  } catch (error) { console.log(`  ${k.id}: FEL ${error.message}`); }
});
await Promise.all(jobb);
const after = (await client.organization()).creditBalance;
console.log(`saldo ${after} credits (förbrukat ${before - after})`);
