// Var studion kör och var appmappen ligger. Server only.
//
// Vercel sätter VERCEL (värdet 1) i bygget och i varje funktion; lokalt finns den inte. Ingen egen
// variabel väljer läge, lagring eller skydd: utan VERCEL är studion den lokala studion på 127.0.0.1
// som i dag, med VERCEL kräver den Admin-session och lagrar i privat Blob. En satt men oväntad
// VERCEL räknas som Vercel, så att skyddet aldrig faller tillbaka till lokalt läge.
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

export function runsOnVercel(env = process.env) {
  return typeof env?.VERCEL === 'string' && env.VERCEL.trim() !== '';
}

const APP_NAME = 'scoutgaming-video-studio';
/**
 * Appmappen: VIDEO_STUDIO_ROOT, annars cwd eller cwd/apps/video-studio (Next kör i appmappen, proven
 * och Vercels funktioner i repots rot). package.json följer med bygget (outputFileTracingIncludes).
 */
export function studioRoot() {
  const candidates = [process.env.VIDEO_STUDIO_ROOT, process.cwd(), join(process.cwd(), 'apps', 'video-studio')].filter(Boolean);
  for (const candidate of candidates) {
    try {
      if (JSON.parse(readFileSync(join(candidate, 'package.json'), 'utf8')).name === APP_NAME) return resolve(candidate);
    } catch {}
  }
  throw Object.assign(new Error('Hittar inte apps/video-studio'), { statusCode: 500 });
}
