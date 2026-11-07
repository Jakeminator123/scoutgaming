// Gemensamma hjälpfunktioner för snabbläget. Portabelt: inga hårdkodade sökvägar, bara node:-moduler.
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { copyFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const sha256File = file => sha256(readFileSync(file));
export const jsonText = value => `${JSON.stringify(value, null, 2)}\n`;
export const r1 = v => Math.round(v * 10) / 10;
export const r2 = v => Math.round(v * 100) / 100;
export const r3 = v => Math.round(v * 1000) / 1000;
export const r6 = v => Math.round(v * 1e6) / 1e6;
export const clone = v => structuredClone(v);
const pad = n => String(n).padStart(2, '0');
export const lokalTid = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
export const datumKod = (d = new Date()) => `${pad(d.getDate())}${pad(d.getMonth() + 1)}`;   // 0511 = 5 nov, som worktree-namnen (…-1105 = 11-05)
export const mmdd = (d = new Date()) => `${pad(d.getMonth() + 1)}${pad(d.getDate())}`;

export async function readJson(file, fallback = undefined) {
  if (!existsSync(file)) { if (fallback !== undefined) return fallback; throw new Error(`saknas: ${file}`); }
  return JSON.parse(await readFile(file, 'utf8'));
}
export function readJsonSync(file, fallback = undefined) {
  if (!existsSync(file)) { if (fallback !== undefined) return fallback; throw new Error(`saknas: ${file}`); }
  return JSON.parse(readFileSync(file, 'utf8'));
}
/** Atomisk skrivning (tmp + rename), så att en avbruten körning aldrig lämnar halv JSON. */
export async function writeJson(file, value) {
  await mkdir(dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, jsonText(value));
  await rename(tmp, file);
  return file;
}
export async function writeText(file, text) { await mkdir(dirname(file), { recursive: true }); await writeFile(file, text); return file; }
export async function ensureDir(dir) { await mkdir(dir, { recursive: true }); return dir; }
export async function copyInto(src, dest) { await mkdir(dirname(dest), { recursive: true }); await copyFile(src, dest); return dest; }

/** Kör ett program utan skal. Argumenten går aldrig genom en kommandotolk; env ärvs och kan utökas (t.ex. nyckeln). */
/**
 * Ett ffmpeg-anrops argument med trådarna begränsade till n (SNABBLAGE_TRADAR, kinds/snabblage.mjs threadEnv): -threads före
 * varje indata (avkodaren) och före utdatat (kodaren, x264), och filtrens trådar. Ett anrop utan indata, eller som redan
 * anger -threads, lämnas som det är.
 */
export function ffmpegTradar(args, n = process.env.SNABBLAGE_TRADAR) {
  const t = String(n ?? '');
  if (!/^[1-9]\d{0,2}$/.test(t) || !args.includes('-i') || args.includes('-threads')) return args;
  const out = [];
  // Den sista är utdatat, utom när den är indatat (ett anrop som bara läser, ffmpeg -i fil).
  args.forEach((a, i) => { if (a === '-i' || (i === args.length - 1 && args[i - 1] !== '-i')) out.push('-threads', t); out.push(a); });
  return ['-filter_threads', t, '-filter_complex_threads', t, ...out];
}
const arFfmpeg = cmd => /^ffmpeg(\.exe)?$/i.test(String(cmd).split(/[\\/]/).pop());

export function run(cmd, args, { cwd, env, log, input, maxBuffer = 64 << 20, allowFail = false, binary = false, shell = false } = {}) {
  if (arFfmpeg(cmd)) args = ffmpegTradar(args);
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, { cwd, env: env ? { ...process.env, ...env } : process.env, windowsHide: true, shell });
    const out = [], err = [];
    let size = 0;
    child.stdout.on('data', chunk => { size += chunk.length; if (size <= maxBuffer) out.push(chunk); if (log && !binary) for (const line of String(chunk).split(/\r?\n/)) if (line.trim()) log(`  ${line}`); });
    child.stderr.on('data', chunk => { err.push(chunk); if (log) for (const line of String(chunk).split(/\r?\n/)) if (line.trim()) log(`  ${line}`); });
    child.on('error', reject);
    if (input !== undefined) child.stdin.end(input); else child.stdin.end();
    child.on('close', code => {
      const stdout = binary ? Buffer.concat(out) : Buffer.concat(out).toString('utf8');
      const stderr = Buffer.concat(err).toString('utf8');
      if (code !== 0 && !allowFail) { const e = new Error(`${cmd.split(/[\\/]/).pop()} ${args.slice(0, 3).join(' ')} … slutade med kod ${code}: ${stderr.slice(-800)}`); e.code = code; e.stdout = stdout; e.stderr = stderr; reject(e); return; }
      resolve({ code, stdout, stderr });
    });
  });
}

/** npm (på Windows en .cmd-fil, som bara kan startas via skalet; argumenten är fasta ord, inga användardata). */
export const runNpm = (args, opts = {}) => run('npm', args, { ...opts, shell: process.platform === 'win32' });

/** Sista JSON-objektet i en text (skript som skriver loggrader före sitt JSON-svar). */
export function lastJson(text) {
  const s = String(text).trim();
  for (let i = s.lastIndexOf('{'); i >= 0; i = s.lastIndexOf('{', i - 1)) {
    try { return JSON.parse(s.slice(i)); } catch {}
    if (i === 0) break;
  }
  return null;
}

/** Sökvägar för en körning. Allt för dealern <namn> ligger under ny-dealer/<namn>/ (= leveransen i Orbit-format). */
export function layout(ctx) {
  const dealer = join(ctx.roots.nyDealer, ctx.namn);
  const s = join(dealer, 'snabblage');
  return {
    dealer, s,
    indata: join(s, 'indata.json'), plan: join(s, 'plan.json'), planMd: join(s, 'plan.md'), status: join(s, 'status.json'),
    jobb: join(s, 'jobb'), arbetsyta: join(s, 'arbetsyta'),
    portratt: join(s, '01-portratt'), bakgrund: join(s, '02-bakgrund'), bord: join(s, '03-bord'), stol: join(s, '04-stol'),
    dealerSteg: join(s, '05-dealer'), placering: join(s, '06-placering'), scen: join(s, '07-scen'), entre: join(s, '08-entre'),
    loopar: join(s, '09-loopar'), lobby: join(s, '10-lobby'),
    material: join(ctx.roots.nyDealer, 'material', `snabblage-${ctx.namn}`),
    journal: join(dealer, 'JOURNAL.md'), paketMd: join(dealer, 'PAKET.md'),
  };
}

/** Stegstatus (snabblage/status.json): { <steg>: { status, at, ... } }. */
export async function stepState(ctx) { return readJson(layout(ctx).status, {}); }
export async function setStep(ctx, step, patch) {
  const file = layout(ctx).status, all = await readJson(file, {});
  all[step] = { ...(all[step] ?? {}), ...patch, at: new Date().toISOString() };
  await writeJson(file, all);
  return all[step];
}

export function need(cond, message) { if (!cond) { const e = new Error(message); e.snabblage = true; throw e; } }
