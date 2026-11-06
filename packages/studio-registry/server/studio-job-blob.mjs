// Studio-jobbens filer i privat Blob: croupier/jobs/<id>/journal.json, PAKET.md och artifacts/<namn>.
// Workern (services/studio-worker) skriver; Studio-API:t läser och strömmar dem bakom Admin-sessionen, och
// skriver bara snabbjobbets foto (artifacts/foto.<typ>, apps/studio/lib/snabb-api.mjs) innan planen köas och dealerns
// bindning till kedjan (artifacts/dealer-bindning.json, apps/studio/lib/snabb-binding.mjs) innan dealern skapas.
// Nycklarna valideras av studio-jobs-contract.mjs och ligger utanför produktens mediakontrakt
// (validatePrivateMedia godtar bara croupier/media/), så inget här kan bli material, publiceras eller
// raderas av produktens flöden. Konsumenten skickar sin egen @vercel/blob-laddare, så att modulen löses
// ur konsumentens node_modules (Studio på Vercel, workern i sin image). Server only.
import { STUDIO_JOB_PREFIX, StudioJobError, parseStudioJobBlobKey, studioJobFileType, studioJobPrivateUrl } from './studio-jobs-contract.mjs';

const unavailable = () => new StudioJobError('studio_job_storage_unavailable', 503);
const failed = () => new StudioJobError('studio_job_storage_failed', 503);

export function createStudioJobBlob({ env = process.env, client, timeoutMs = 30_000 } = {}) {
  if (typeof client !== 'function') throw new TypeError('Explicit @vercel/blob loader required.');
  let sdk = null;
  const blob = async () => (sdk ??= await client());
  const token = () => { const value = env.BLOB_READ_WRITE_TOKEN?.trim(); if (!value) throw unavailable(); return value; };
  const isError = (sdkModule, name, cause) => typeof sdkModule?.[name] === 'function' && cause instanceof sdkModule[name];
  const checkedKey = key => { const parsed = parseStudioJobBlobKey(key); if (!parsed) throw new StudioJobError('studio_job_file_invalid', 404); return parsed; };

  return Object.freeze({
    prefix: STUDIO_JOB_PREFIX,
    /** Skriver (eller skriver över) en fil i jobbets mapp och svarar med den privata adressen. */
    async put(key, body, { contentType } = {}) {
      const { name } = checkedKey(key), type = studioJobFileType(name);
      if (contentType !== undefined && contentType !== type) throw new StudioJobError('studio_job_file_type', 422);
      const secret = token(), sdkModule = await blob();
      let result;
      try {
        result = await sdkModule.put(key, body, { access: 'private', token: secret, addRandomSuffix: false, allowOverwrite: true,
          contentType: type, cacheControlMaxAge: 60, abortSignal: AbortSignal.timeout(timeoutMs) });
      } catch { throw failed(); }
      const url = studioJobPrivateUrl(result?.url, key);
      if (!url || (result.pathname !== undefined && result.pathname !== key)) throw failed();
      return Object.freeze({ url, pathname: key, contentType: type });
    },
    /** {stream, size, contentType} för en fil, null när den inte finns. Läser förbi CDN-cachen. */
    async get(key) {
      const { name } = checkedKey(key), type = studioJobFileType(name);
      const secret = token(), sdkModule = await blob();
      let result;
      try { result = await sdkModule.get(key, { access: 'private', token: secret, useCache: false, abortSignal: AbortSignal.timeout(timeoutMs) }); }
      catch (cause) { if (isError(sdkModule, 'BlobNotFoundError', cause)) return null; throw failed(); }
      if (!result) return null;
      if (result.statusCode !== 200 || !result.stream || !studioJobPrivateUrl(result.blob?.url, key)) throw failed();
      const size = Number.isSafeInteger(result.blob?.size) ? result.blob.size : null;
      return Object.freeze({ stream: result.stream, size, contentType: type });
    },
  });
}
