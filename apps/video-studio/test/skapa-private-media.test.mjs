// Gränsen mot produkten: Studios mediakontrakt (validatePrivateMedia, som papperskorgen, raderingen och
// uppspelningen går genom) godtar bara croupier/media/. Videostudions utkast under croupier/skapa/ kan
// därför aldrig läsas, publiceras eller raderas av Studio. Modulen importeras här, så att inga
// Studio-prov rörs; den laddar @vercel/blob först vid ett anrop och inget anrop görs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePrivateMedia } from '../../studio/lib/cloud-media-store.mjs';
import { MEDIA_INDEX_KEY, coordinateKey, mediaKey } from '../lib/storage/keys.mjs';

const HASH = 'a'.repeat(64);
const record = (pathname, extra = {}) => ({ provider: 'vercel-blob', pathname, sha256: HASH, size: 1000, contentType: 'video/mp4', ...extra });

test('validatePrivateMedia nekar varje nyckel under croupier/skapa/', () => {
  for (const pathname of [mediaKey(HASH, 'mp4'), MEDIA_INDEX_KEY, coordinateKey('dealer', 'palma-man'), `croupier/skapa/media/dealers/palma-man/source/12345678-1234-1234-1234-123456789abc/${HASH}.mp4`]) {
    assert.throws(() => validatePrivateMedia(record(pathname)), error => error.statusCode === 422, pathname);
  }
  // Kontrollen: samma post under produktens prefix godtas, så det är prefixet som nekas.
  const product = `croupier/media/dealers/palma-man/review/uploads/12345678-1234-1234-1234-123456789abc/${HASH}.mp4`;
  assert.equal(validatePrivateMedia(record(product)).pathname, product);
});
