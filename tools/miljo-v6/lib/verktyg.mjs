// Delade sökvägar och små hjälpare för miljö v6. sharp lånas ur apps/admin (huvudcheckoutens node_modules via worktree-deps).
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
/**
 * Huvudcheckouten: i en worktree (.worktrees/<uppdrag>) pekar `.git` som fil på `<huvudcheckout>/.git/worktrees/<namn>`.
 * Jakob har två datorer (användare jakob och jakem), så inga användarsökvägar står i koden.
 */
export function huvudcheckout(repo = REPO) {
  const git = path.join(repo, '.git');
  try {
    if (fs.statSync(git).isFile()) {
      const dir = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(git, 'utf8'))?.[1]?.trim();
      if (dir) return path.resolve(repo, dir, '../../..');
    }
  } catch { /* Ingen .git: repot självt. */ }
  return repo;
}
export const HUVUD = huvudcheckout();
/** Återställningsmappen är syskonmappen till huvudcheckouten (START-HERE, Lokala mappar). */
export const REC = path.join(path.dirname(HUVUD), 'scoutgaming-recovery').split(path.sep).join('/');
export const V6 = `${REC}/2026-11-07/v6`;
/** Huvudcheckoutens .env.local (Runway-nyckeln läses där och skrivs aldrig ut). */
export const ENV_LOCAL = path.join(HUVUD, '.env.local');
/** ffmpeg och ffprobe ur PATH, eller FFMPEG och FFPROBE. */
export const TOOLS = Object.freeze({ ffmpeg: process.env.FFMPEG ?? 'ffmpeg', ffprobe: process.env.FFPROBE ?? 'ffprobe' });
export const FILER = Object.freeze({
  bordA: `${REC}/2026-11-05/ny-dealer/material/43-djupt-bord-tryckt/A-oliv-tryckt.png`,
  bordAStandard2: `${REC}/2026-11-07/standard-2/astrid2-v1/A-oliv-tryckt.standard-2.png.v3.json`,
  vila: `${REC}/2026-11-07/standard-2/astrid2-v1/pose_references/VILA.png`,
  referens: `${V6}/referens-kasinohall.png`,
});
export function sharp() { return createRequire(path.join(REPO, 'apps/admin/package.json'))('sharp'); }
export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
export const sha256File = file => sha256(fs.readFileSync(file));
export const r1 = v => Math.round(v * 10) / 10;
export const r3 = v => Math.round(v * 1000) / 1000;
export const r6 = v => Math.round(v * 1e6) / 1e6;
/** RGBA-bild {data, width, height} ur en fil. */
export async function lasRgba(file) {
  const { data, info } = await sharp()(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  return { data, width: info.width, height: info.height };
}
export async function skrivPng(img, file) {
  await sharp()(img.data, { raw: { width: img.width, height: img.height, channels: 4 } }).png({ compressionLevel: 9 }).toFile(file);
}
export const skrivJson = (file, value) => fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
