// Steg 10: lobbymedia (v47: lobbybild 720², lobbyloop 540²) och en demovideo med videostudions export i worktreen
// (node scripts/export-video.mjs --scene <namn>-snabblage --start --lobby-media). Kräver headless Chromium, next och ffmpeg.
import { existsSync, readdirSync, statSync } from 'node:fs';
import { cp } from 'node:fs/promises';
import { join } from 'node:path';
import { ids } from './scen.mjs';
import { ensureDir, layout, readJson, run, setStep } from './util.mjs';

export async function lobbymedia(ctx) {
  const L = layout(ctx), st = await readJson(L.status, {}), app = st.scen?.app;
  if (!app || !existsSync(app)) throw new Error('lobbymedia: worktreen saknas; kör steg 7 med --worktree (ingår i --kör)');
  const scene = ids(ctx.namn).scen, port = String(ctx.port ?? 64698);
  await run('node', [join(app, 'scripts', 'export-video.mjs'), '--scene', scene, '--start', '--port', port, '--lobby-media'], { cwd: app, log: ctx.log });
  // Senaste exporten och dealerns lobbymedia kopieras ut ur worktreens (gitignorerade) workspace.
  const ex = join(app, 'workspace', 'exports'), out = await ensureDir(L.lobby);
  const dagar = readdirSync(ex).filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)).sort();
  const filer = dagar.length ? readdirSync(join(ex, dagar.at(-1))).filter(f => f.startsWith(`${scene}-`)).map(f => join(ex, dagar.at(-1), f)).sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs) : [];
  const studio = await ensureDir(join(L.dealer, 'studio-export'));
  for (const f of filer.slice(-2)) await cp(f, join(studio, f.split(/[\\/]/).pop()));
  const lobby = join(ex, 'lobbymedia', ctx.namn);
  if (existsSync(lobby)) await cp(lobby, join(studio, 'lobbymedia'), { recursive: true }), await cp(lobby, out, { recursive: true });
  return setStep(ctx, 'lobbymedia', { status: existsSync(join(out, 'lobbymedia.json')) ? 'klar' : 'delvis', export: filer.slice(-2).map(f => f.split(/[\\/]/).pop()) });
}
