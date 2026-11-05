// Studions lager. Läget följer bara VERCEL (lib/platform.mjs): utan den det lokala lagret (repots
// coordinates/ och workspace/media/, som i dag), med den privat Blob under croupier/skapa/. Ingen
// miljövariabel väljer lagring. Ett lager per process (Blob) respektive per appmapp (lokalt). Server only.
//
// Gränssnittet (local.mjs, blob.mjs):
//   readJson(key) → {value, etag, invalid, text} | null
//   writeJson(key, value, {ifMatch} | {create}) → {etag}        krock 409; Blob utan villkor 428
//   list(prefix) → [{key, size, etag}]
//   putImmutable(key, bytes, {sha256, size, contentType}) → {created}
//   serveMedia(request, path, {head}) → Response                 Range, ETag; Blob: strömmad, storlek mot indexet
//   uploadGrant({key, sha256, size, contentType, validUntil}) → {clientToken}
//   inspectMedia({key, sha256, size, contentType}) → {head, text}
//   readMedia({key, sha256, size, contentType}) → Buffer         hela filen, kontrollerad (bara Blob)
//   headMedia(key) → {size, contentType} | null
//   sharesDefaults: true när lagret är repots egen coordinates/-mapp (lokalt)
import { resolve } from 'node:path';
import { runsOnVercel, studioRoot } from '../platform.mjs';
import { createBlobStorage } from './blob.mjs';
import { createLocalStorage } from './local.mjs';

export { createBlobStorage, createLocalStorage };

const shared = (globalThis[Symbol.for('scoutgaming.skapa.storage')] ??= { blob: null, local: new Map() });

export function getStorage({ root, env = process.env } = {}) {
  if (runsOnVercel(env)) return (shared.blob ??= createBlobStorage({ env }));
  const directory = resolve(root ?? studioRoot());
  let storage = shared.local.get(directory);
  if (!storage) shared.local.set(directory, (storage = createLocalStorage({ root: directory })));
  return storage;
}
