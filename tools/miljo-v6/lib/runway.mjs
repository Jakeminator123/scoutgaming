// Runway-anrop för miljö v6 (bakgrund och bord): Admins tunna REST-klient (apps/admin/lib/runway-client.mjs), nyckeln
// RUNWAY_API_KEY läses ur huvudcheckoutens .env.local i processen och skrivs aldrig ut. Varje bild sparas med en
// <namn>.prompt.json (modell, format, prompt, referensernas sha256, task-ID, credits) bredvid sig.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRunwayClient } from '../../../apps/admin/lib/runway-client.mjs';

const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

/** Läser en nyckel ur en .env-fil utan att skriva ut den. */
export function lasNyckel(envFile, name = 'RUNWAY_API_KEY') {
  const line = fs.readFileSync(envFile, 'utf8').split(/\r?\n/).find(row => row.startsWith(`${name}=`));
  if (!line) throw new Error(`${name} saknas i ${envFile}`);
  return line.slice(name.length + 1).trim().replace(/^["']|["']$/g, '');
}

export function runway(envFile) {
  return createRunwayClient({ env: { RUNWAY_API_KEY: lasNyckel(envFile) }, timeoutMs: 120_000 });
}

/** En referensbild som data-URI eller tillfällig uppladdning, med sin sha256 för kvittot. */
export async function referens(client, file, tag) {
  const bytes = fs.readFileSync(file);
  const type = /\.png$/i.test(file) ? 'image/png' : /\.webp$/i.test(file) ? 'image/webp' : 'image/jpeg';
  return { uri: await client.asset(new Uint8Array(bytes), type, path.basename(file)), tag, sha256: sha256(bytes), file: path.basename(file) };
}

/**
 * text_to_image → väntar → hämtar → sparar <ut> och <ut utan .png>.prompt.json. body är Runways fält utom referenceImages,
 * som ges som [{uri, tag, sha256, file}] (referens()). Returnerar kvittot.
 */
export async function genereraBild(client, { ut, body, refs = [], log = console.log, pollMs = 5000 }) {
  const started = Date.now();
  const id = await client.textToImage({ ...body, ...(refs.length ? { referenceImages: refs.map(({ uri, tag }) => ({ uri, tag })) } : {}) });
  log(`  ${path.basename(ut)}: task ${id}`);
  let task;
  for (;;) {
    await sleep(pollMs);
    task = await client.task(id);
    if (['SUCCEEDED', 'FAILED', 'CANCELLED'].includes(task.status)) break;
  }
  const kvitto = { model: body.model, ratio: body.ratio, body: { ...body }, referenser: refs.map(({ tag, sha256: sha, file }) => ({ tag, file, sha256: sha })),
    taskId: id, status: task.status, credits: task.credits, sekunder: Math.round((Date.now() - started) / 1000), at: new Date().toISOString() };
  if (task.status !== 'SUCCEEDED') {
    kvitto.failure = task.failure; kvitto.failureCode = task.failureCode;
    fs.writeFileSync(ut.replace(/\.png$/, '.prompt.json'), JSON.stringify(kvitto, null, 2));
    throw new Error(`${path.basename(ut)}: ${task.status} ${task.failure} ${task.failureCode}`);
  }
  const bytes = await client.download(task.output[0]);
  fs.writeFileSync(ut, bytes);
  kvitto.sha256 = sha256(bytes); kvitto.bytes = bytes.length;
  fs.writeFileSync(ut.replace(/\.png$/, '.prompt.json'), JSON.stringify(kvitto, null, 2));
  return kvitto;
}
