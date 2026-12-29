// Kör facitproven i arbetskopian, en process per provfil som i CI (node --test), fyra i taget.
//   node .cache/facit/kor.mjs --ut <namn> [--bara <regex>] [--samtidigt 4] [--utan-webblasare]
// Utfallet hamnar i .cache/facit/utfall/<namn>/: sammanfattning.json, en .ndjson per provfil och utskriften.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const har = dirname(fileURLToPath(import.meta.url)), repo = resolve(har, '../..');
const arg = (n, d) => { const i = process.argv.indexOf('--' + n); return i < 0 ? d : process.argv[i + 1]; };
const namn = arg('ut', 'varv'), bara = new RegExp(arg('bara', '')), samtidigt = Number(arg('samtidigt', 4));
const ut = join(har, 'utfall', namn); mkdirSync(ut, { recursive: true });
const lista = JSON.parse(readFileSync(join(har, 'provlista.json'), 'utf8')).filter(x => bara.test(x.fil) && ['node --test', 'node'].includes(x.satt_korning));
export function renMiljo() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(CROUPIER_|DATABASE_|PG|BLOB_|RESEND_|RUNPOD_|CARTESIA_|OPENCLAW_|ELEVENLABS_|OPENAI_|ANTHROPIC_|CLAUDE|NEON_|VERCEL|RENDER|MESHY|RUNWAY|FLY_|AWS_|GH_|GITHUB_|NODE_|npm_|FUZZ_|LAB_)/i.test(k) || /(TOKEN|SECRET|API_KEY|PASSWORD)/i.test(k)) delete env[k];
  return env;
}
const webb = join(har, 'driver/node_modules/playwright-core/index.mjs');
async function kor(x) {
  const bas = join(ut, x.fil.replace(/[\\/]/g, '__')); rmSync(bas + '.ndjson', { force: true });
  const env = renMiljo();
  if (x.webblasare && !process.argv.includes('--utan-webblasare')) { env.CROUPIER_BROWSER_FIXTURE_MODULE = webb; env.CROUPIER_BROWSER_FIXTURE_CHANNEL = 'chrome'; }
  if (process.env.FACIT_NATVAKT) { env.NODE_OPTIONS = '--import=' + pathToFileURL(join(har, 'natvakt.mjs')).href; env.FACIT_NATLOGG = process.env.FACIT_NATVAKT; }
  const args = x.satt_korning === 'node' ? [x.fil]
    : ['--test', '--test-reporter=' + pathToFileURL(join(har, 'rapportor.mjs')).href, '--test-reporter-destination=' + bas + '.ndjson', x.fil];
  const t0 = performance.now(); let text = '', tid = false;
  const kod = await new Promise(ja => {
    const c = spawn(process.execPath, args, { cwd: repo, env, stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
    c.stdout.on('data', d => { text += d; }); c.stderr.on('data', d => { text += d; });
    const t = setTimeout(() => { tid = true; c.kill('SIGKILL'); }, 600000);
    c.once('error', e => { clearTimeout(t); text += e; ja(-1); }); c.once('close', k => { clearTimeout(t); ja(k); });
  });
  const sekunder = Math.round((performance.now() - t0) / 100) / 10;
  writeFileSync(bas + '.txt', text);
  const rader = existsSync(bas + '.ndjson') ? readFileSync(bas + '.ndjson', 'utf8').split('\n').filter(Boolean).map(r => JSON.parse(r)) : [];
  const summa = rader.find(r => r.summa)?.summa ?? null, roda = rader.filter(r => r.utfall === 'röd');
  let antal = summa?.tests ?? null;
  if (x.satt_korning === 'node') { const m = /^(\d+) passed, (\d+) failed/m.exec(text); antal = m ? +m[1] + +m[2] : null; }
  const utfall = tid || kod !== 0 ? 'röd' : summa && summa.tests > 0 && summa.skipped === summa.tests ? 'hoppad' : summa && !summa.tests ? 'inga prov' : 'grön';
  const r = { fil: x.fil, grupp: x.grupp, satt: x.satt_korning, utfall, antal_prov: antal, grona: summa?.passed ?? null, hoppade: summa?.skipped ?? null, roda: summa?.failed ?? null, sekunder, kod, tidsgrans: tid,
    rodaprov: roda.map(p => ({ prov: p.prov, fel: p.fel })), hoppadeprov: rader.filter(p => p.utfall === 'hoppad').map(p => ({ prov: p.prov, skal: p.skal ?? null })) };
  console.log(`${utfall.padEnd(7)} ${String(sekunder).padStart(6)} s ${String(antal ?? '-').padStart(4)} prov ${r.hoppade ? '(' + r.hoppade + ' hoppade) ' : ''}${x.fil}${utfall === 'röd' ? '\n          ' + String(roda[0]?.fel ?? text.slice(-300)).split('\n').find(Boolean)?.slice(0, 200) : ''}`);
  return r;
}
const t0 = performance.now(), resultat = [], ko = [...lista];
await Promise.all(Array.from({ length: samtidigt }, async () => { while (ko.length) resultat.push(await kor(ko.shift())); }));
resultat.sort((a, b) => a.fil < b.fil ? -1 : 1);
const antal = {}; for (const r of resultat) antal[r.utfall] = (antal[r.utfall] ?? 0) + 1;
writeFileSync(join(ut, 'sammanfattning.json'), JSON.stringify({ node: process.version, plattform: process.platform, sekunder: Math.round((performance.now() - t0) / 1000), antal, resultat }, null, 1));
console.log(JSON.stringify({ filer: resultat.length, antal, sekunder: Math.round((performance.now() - t0) / 1000) }));
