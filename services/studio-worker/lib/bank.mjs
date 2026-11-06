// Filmbanken i privat Blob: croupier/bank/<bank>/… (huvudagentens beslut 2026-11-05), till exempel
// croupier/bank/paow/ med PAOW-bankens indata till Dealer Factory och paow_andas.mp4. Banken ligger
// utanför croupier/jobs/, så att varje jobbmapp förblir ett jobb och städning av gamla jobb aldrig når
// banken; produktens mediakontrakt (validatePrivateMedia) godtar den inte heller som material.
//
// croupier/bank/<bank>/BANK.json listar filerna: {schema:'studio-bank/1', bank, files:[{path, size, sha256}]}.
// Workern hämtar banken när ett jobb behöver den: varje fil kontrolleras mot storlek och sha256 och skrivs
// atomiskt under en lokal katalog; en fil som redan stämmer hämtas inte igen. Uppladdningen är ett
// engångssteg som görs för hand (services/studio-worker/README.md), aldrig av workern.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { mkdir, rename, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';

export const BANK_PREFIX = 'croupier/bank/';
export const BANK_MANIFEST = 'BANK.json';
const BANK = /^[a-z][a-z0-9-]{0,39}$/;
const PATH = /^[A-Za-z0-9][A-Za-z0-9._-]*(?:\/[A-Za-z0-9][A-Za-z0-9._-]*)*$/;
const PRIVATE_HOST = /^[a-z0-9]+\.private\.blob\.vercel-storage\.com$/;
const MAX_FILES = 200, MAX_BYTES = 512 * 1024 * 1024;

export class BankError extends Error {
  constructor(code, detail = null) { super(code); this.name = 'BankError'; this.code = code; if (detail) this.detail = String(detail).slice(0, 300); }
}
export const bankKey = (bank, path) => {
  if (!BANK.test(bank ?? '') || !PATH.test(path ?? '') || path.split('/').some(part => part === '..' || part === '.')) throw new BankError('studio_bank_key_invalid', path);
  return `${BANK_PREFIX}${bank}/${path}`;
};

function manifestFiles(value, bank) {
  if (value?.schema !== 'studio-bank/1' || value.bank !== bank || !Array.isArray(value.files) || !value.files.length || value.files.length > MAX_FILES) throw new BankError('studio_bank_manifest_invalid');
  const seen = new Set(); let total = 0;
  return value.files.map(file => {
    if (!PATH.test(file?.path ?? '') || file.path === BANK_MANIFEST || seen.has(file.path) || !Number.isSafeInteger(file.size) || file.size < 1
      || !/^[a-f0-9]{64}$/.test(file.sha256 ?? '')) throw new BankError('studio_bank_manifest_invalid', file?.path);
    seen.add(file.path); total += file.size;
    if (total > MAX_BYTES) throw new BankError('studio_bank_manifest_invalid', 'för stor');
    bankKey(bank, file.path);
    return { path: file.path, size: file.size, sha256: file.sha256 };
  });
}
async function fileSha256(path) {
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return hash.digest('hex');
}
async function matches(path, file) {
  try { return (await stat(path)).size === file.size && await fileSha256(path) === file.sha256; } catch { return false; }
}

/** Läser och verifierar banken ur Blob till `dir`. Svarar med {dir, files, fetched}. */
export function createBankReader({ env = {}, client }) {
  if (typeof client !== 'function') throw new TypeError('Explicit @vercel/blob loader required.');
  let sdk = null;
  const token = () => { const value = env.BLOB_READ_WRITE_TOKEN?.trim(); if (!value) throw new BankError('studio_bank_storage_unavailable'); return value; };
  async function read(key, limit) {
    const blob = (sdk ??= await client());
    let result;
    try { result = await blob.get(key, { access: 'private', token: token(), useCache: false, abortSignal: AbortSignal.timeout(300_000) }); }
    catch (cause) {
      if (typeof blob.BlobNotFoundError === 'function' && cause instanceof blob.BlobNotFoundError) return null;
      if (cause instanceof BankError) throw cause;
      throw new BankError('studio_bank_storage_failed');
    }
    let url; try { url = new URL(result?.blob?.url); } catch { throw new BankError('studio_bank_storage_failed'); }
    if (result.statusCode !== 200 || !result.stream || url.protocol !== 'https:' || !PRIVATE_HOST.test(url.hostname) || url.pathname !== `/${key}`) throw new BankError('studio_bank_storage_failed');
    const chunks = []; let size = 0;
    for await (const chunk of result.stream) { size += chunk.byteLength; if (size > limit) throw new BankError('studio_bank_file_mismatch', key); chunks.push(Buffer.from(chunk)); }
    return Buffer.concat(chunks);
  }
  return Object.freeze({
    /** Sant när bankens BANK.json finns och är giltig (snabbjobbets plan visar annars vad som saknas); hämtar inga filer. */
    async exists(bank) {
      const manifest = await read(bankKey(bank, BANK_MANIFEST), 1024 * 1024);
      if (!manifest) return false;
      try { manifestFiles(JSON.parse(manifest.toString('utf8')), bank); return true; } catch { return false; }
    },
    async hydrate(bank, dir) {
      const manifest = await read(bankKey(bank, BANK_MANIFEST), 1024 * 1024);
      if (!manifest) throw new BankError('studio_bank_missing', bank);
      let parsed; try { parsed = JSON.parse(manifest.toString('utf8')); } catch { throw new BankError('studio_bank_manifest_invalid'); }
      const files = manifestFiles(parsed, bank);
      let fetched = 0;
      for (const file of files) {
        const target = join(dir, ...file.path.split('/'));
        if (!target.startsWith(dir + sep)) throw new BankError('studio_bank_key_invalid', file.path);
        if (await matches(target, file)) continue;
        const bytes = await read(bankKey(bank, file.path), file.size);
        if (!bytes || bytes.length !== file.size || createHash('sha256').update(bytes).digest('hex') !== file.sha256) throw new BankError('studio_bank_file_mismatch', file.path);
        await mkdir(dirname(target), { recursive: true });
        const temporary = `${target}.${process.pid}.tmp`;
        try { await writeFile(temporary, bytes); await rename(temporary, target); } finally { await rm(temporary, { force: true }); }
        fetched += 1;
      }
      return Object.freeze({ dir, files: files.map(file => file.path), fetched });
    },
  });
}
