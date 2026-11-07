#!/usr/bin/env node
// Laddar upp snabblägets banker till miljöns privata Blob under croupier/bank/<bank>/ (lib/bank.mjs läser dem):
//   paow                Dealer Factorys bank/paow-v1 (de filer fabriken läser, ≈ 47 MB) och Kevins paow_andas.mp4
//   snabblage-material  ny-dealers material som stegen läser (31, 36, 37, 38; ≈ 9 MB)
//   astrid2             Standard 2: filmbanken astrid2-v1 i paow-v1:s format (≈ 45 MB), byggd ur Astrid 2.0:s gröna tagningar
//
//   node services/studio-worker/tools/upload-bank.mjs --bank paow --source <dealer-factory> --andas <paow_andas.mp4>
//   node services/studio-worker/tools/upload-bank.mjs --bank snabblage-material --source <ny-dealer>/material
//   node services/studio-worker/tools/upload-bank.mjs --bank astrid2 --source <återställningsmappen>/2026-11-07/standard-2/astrid2-v1
//   … --apply --env-file .env.local --token-env BLOB_READ_WRITE_TOKEN --expect-store store_2JzgrF9f6fNlHVTZ
//
// Förval är torrkörning: varje lokal fil kontrolleras mot storlek och sha256 (låsta nedan och, för paow, SHA256SUMS.txt)
// och planen skrivs ut; inget nätverk. --apply laddar upp privat utan slumpad ändelse, hoppar över en fil som redan finns
// med samma storlek och sha256 (läst och hashad ur lagret) och skriver BANK.json sist. Inget värde skrivs ut.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs, parseEnv } from 'node:util';

export const SCHEMA = 'studio-bank/1';
// [sökväg i banken, sökväg under --source, byte, sha256]
export const BANKS = Object.freeze({
  paow: [
    ['plan.json', 'bank/paow-v1/plan.json', 16631, '3104012ecea3c0452aed6ea263f29783271f165c28d63a1d3af539b99ca382a1'],
    ['motion_blocks/block_01.mp4', 'bank/paow-v1/motion_blocks/block_01.mp4', 11100720, 'df111e182b785614128e15f158e63c81bb67322ac466c581f327a6a075e4f18e'],
    ['motion_blocks/block_02.mp4', 'bank/paow-v1/motion_blocks/block_02.mp4', 9386891, 'ba116a251f9d799c00f3ebbe98470f38823deb921fbf0a5dc88d8b6557221d60'],
    ['motion_blocks/block_03.mp4', 'bank/paow-v1/motion_blocks/block_03.mp4', 8998091, 'ec64d5e68fce688dbd06896c86026baa0f4a5b47756ea985ac6754052bf6fe8c'],
    ['motion_blocks/block_04.mp4', 'bank/paow-v1/motion_blocks/block_04.mp4', 8884820, '866d5b18d467a9ae275f722da23bc8b11df8c802980d0fa1a59e67129a6d9071'],
    ['motion_blocks/block_05.mp4', 'bank/paow-v1/motion_blocks/block_05.mp4', 7264152, 'd07398e80a824fceb7c06804e3ff007434166c62d2c2872e042f55003d7c426f'],
    ['pose_references/VILA.png', 'bank/paow-v1/pose_references/VILA.png', 1056778, '2c33b85c1cb2ffc7db3b7200108a18c655f2d142a702d941f16ef9fa639a45ff'],
    ['reference/paow_filmed_profile_kevin-c7138759.json', 'bank/paow-v1/reference/paow_filmed_profile_kevin-c7138759.json', 254713, 'fce632aee67c6167da85cfd8e8ee14b67ebdc275fbb1a273855ba9db0a021a6a'],
    ['manifest.json', 'bank/paow-v1/manifest.json', 3495, 'c286cd9815fcc92c79ca49fdae1052aa4bc6063d3df98897a99b932169b9d2af'],
    ['paow_andas.mp4', '--andas', 912188, 'f5aa88aae58367702d644c401148e6ffdb9dad481f548d00c1321a45f2795581'],
  ],
  // Standard 2 (2026-11-07): Astrid 2.0:s gröna tagningar i paow-v1:s format, byggda med bygg-bank.mjs i
  // <återställningsmappen>/2026-11-07/standard-2/astrid2-v1/ (README där: källa, kommandon, sha256). Ingen andningsfil:
  // grundloopen görs med wan3 sedan 2026-11-06, och paow_andas.mp4 läses inte av någon kod. Blocken har PAOW-blockens
  // codecprofil (H.264 Constrained Baseline, nivå 4.0, yuv420p, bt709/iec61966-2-1, inga B-rutor, en I-ruta per block), ett block
  // per -iu-tagning (tio block).
  astrid2: [
    ['plan.json', 21632, '25bd5d1f39045e6f8445887e390fea00d7eccf5496e7ae5fecb493ea64dc5de3'],
    ['motion_blocks/block_01.mp4', 6843656, '0534f8ff23b17afb15c4293e1d5462f5753798e25cd801f93162b5d888df6300'],
    ['motion_blocks/block_02.mp4', 5443924, 'd429ba6c836a0518486c81a5daa469cb5245b77f67d1636516ba824d8d6b436f'],
    ['motion_blocks/block_03.mp4', 5430167, '85fe4eaf067684a41aeb0733b47968948372597cfe59e2ae9ee09ab4a921f193'],
    ['motion_blocks/block_04.mp4', 5382834, '49c208e5096e484b2e2c3b84398c02d4ba57802412a09a5c9daf2ab75781e9b8'],
    ['motion_blocks/block_05.mp4', 5438469, '185d93f9fc8d1e61fe850cb7a3e66c0a42285eecc0604dcf75f831bb359ebe82'],
    ['motion_blocks/block_06.mp4', 5414300, '8710031cf649e29eb2c89203556192cf6671b233a63f7c856a968c93be03969a'],
    ['motion_blocks/block_07.mp4', 5378110, '7084b81dd6b459507dac3702aea184ebcf20e74d69ffae75882b3dd8c68ff063'],
    ['motion_blocks/block_08.mp4', 5305544, 'c1ff7ba03dd9457fba6025cb94a800622c43da2be1b3a313e6087b6a52d62584'],
    ['motion_blocks/block_09.mp4', 4631735, '019c85ba408eafdcd16521e3324906e74935b7124a48f71ece0e7f886cb9a903'],
    ['motion_blocks/block_10.mp4', 6103049, '4def9624118b4fa92bf3371d93027a1fa0b2835cafe8a3bc9a3edb37701d055b'],
    ['pose_references/VILA.png', 845513, '667ca81dd2d54dfa09957d68011ae490fe22e1f4cfa98a52828dce5b7dea4a5f'],
    ['pose_references/REDO.png', 1305455, '1c88d59fe4d6c7244fe456abea05a223eccb287d9334c93f7bd693bf91a2fc7c'],
    ['reference/astrid2_filmed_profile_kevin-99d6447b.json', 265982, 'f3b3ebee677e6110ea33841e2cd75ba98659a7fee975842aad3668bb7ede2cd4'],
    ['manifest.json', 2274, 'cb7e9ecbe6c0895441e07a3663c368d51e427d6d61790f622aabb567b4d96855'],
  ].map(([path, size, sha256]) => [path, path, size, sha256]),
  'snabblage-material': [
    ['36-nordisk-bakgrund/layout/layout-info.json', 1428, 'b0debd552c0fb2991a52fc90bfa6f3b5f8c680ceba5f0d54d7d4ecc034678267'],
    ['36-nordisk-bakgrund/layout/layout-nordisk-L1-1920x1080.png', 74532, 'feff415ea4e30c227b140548f29d6bd20975ab3f5d0d7c8d442709118f6b688c'],
    ['36-nordisk-bakgrund/layout/layout-nordisk-L2-1920x1080.png', 47164, '1dd7cc8f6f2f63b5f20a3f89a2782dcb1d831ed45776ab01c485103ed2c30866'],
    ['36-nordisk-bakgrund/layout/layout-nordisk-L3-1920x1080.png', 60504, '8d7c7a5cd8d81926040096d79691986495121d22f22c06006aac8d95795396ec'],
    ['36-nordisk-bakgrund/layout/layout-nordisk-L4-1920x1080.png', 95887, '8e9951e68e8f1218abd406757ff5d44f1b94f72bde496a4fcde44463190b46a4'],
    ['37-nordiskt-bord/N1-bord.png', 1125534, '8f72a7c80da02c501717c5c178798277ab80ea6cc817aa10de4de665dcede277'],
    ['37-nordiskt-bord/N2-bord.png', 1113326, 'da0766bf60ee4b6b68961e7a8dbb73c4a9a76ae407b925d285a15879769f5dd7'],
    ['37-nordiskt-bord/N2R-bord.png', 1092838, '26c8f90771589593653a77be9a0aa1bba90e2754a678453873d4ad6b8d3f2d68'],
    ['37-nordiskt-bord/N3-bord.png', 1051851, '2e13398fbb78f4eb0c16551c3608e1a667fad3ad235331494ec7778bae465cbf'],
    ['37-nordiskt-bord/N4-bord.png', 1042111, 'b4e170323a7eb34402c241ecfa0bcee0694adf40c7d0af0566d58060bae1fb90'],
    ['37-nordiskt-bord/N5-bord.png', 1125404, '4910553d2bfb631ae627ca275e453ee086d5422ec0e9b90e323c19298ebf874f'],
    ['37-nordiskt-bord/N6-bord.png', 1081446, '6fd5853dea34db595fb143ac41c4138e0fa816967e0c80e7a0875590bb7f0e2e'],
    ['37-nordiskt-bord/N1-bord.png.v3.json', 505, '0ad1a53ef0bfc77eac8c07f931b0ddedcfc33c1093b0f34535c9888fcb2c638d'],
    ['37-nordiskt-bord/N2-bord.png.v3.json', 505, '28213cf412ad18c181b9b41da45fd543ddfe78edc8bd73c0456c465a5b48f4b5'],
    ['37-nordiskt-bord/N2R-bord.png.v3.json', 506, '4f1a2e18ccf90a6d60de84cc1ab5edb2fefd3ea28fcf5d1cff86b1700960bd71'],
    ['37-nordiskt-bord/N3-bord.png.v3.json', 505, '7db0e85d98927e06b59747479bee718fcd55c5ee6f1dd82a1dfbecf9cd2a8e53'],
    ['37-nordiskt-bord/N4-bord.png.v3.json', 505, '952d28ea31003c3f5b1e45d94146a52736ea74cb62321624d37bb37479ac2ee5'],
    ['37-nordiskt-bord/N5-bord.png.v3.json', 505, '42efcfa931383819e6cd139d8c5193d82fb8d28489a485a9cbefca245876ecaf'],
    ['37-nordiskt-bord/N6-bord.png.v3.json', 505, '3ed27be1dad5763b9174ebeb59865d630836b0350f1a7df7e79fa7e564aeded3'],
    ['37-nordiskt-bord/N1-matt.json', 2609, '6baf9e083dc8c20513eed0a7352ae7b3c1541393e688a2f1165846be60c6a5df'],
    ['37-nordiskt-bord/N2-matt.json', 2612, 'bb7be6a1de0034947ff37313203f0052950c3deb5fc2f387643cff15106690d3'],
    ['37-nordiskt-bord/N2R-matt.json', 2616, '4c450604f1d6860e8f0bb2bf71cf27a0907828ba70d83b84e0a5c8cdf450ecb0'],
    ['37-nordiskt-bord/N3-matt.json', 2618, 'b117ca914385f2e560be6860777c9de712bd419877b470b9bd3d9b004fa2e687'],
    ['37-nordiskt-bord/N4-matt.json', 2617, 'a133a13746ec98dec2ccecd0b3e64c4d7e5b1560d5a7c958d9ec201b544f2aed'],
    ['37-nordiskt-bord/N5-matt.json', 2614, '2873438dc5317c2ab584c6e3de7641b7abb3939a4f8d1415fcd4e0f0fc755d27'],
    ['37-nordiskt-bord/N6-matt.json', 2624, '87d62c08f593fc69160e9bbbf63b08556a3356da8729771e826c890fc24d23fb'],
    ['38-nordisk-stol/skript/s1-siluett-gra-pa-gront.png', 137909, '31b09443298107fb10edccd2cc767b3658ff62420eb240c8b57d7317eff400eb'],
    ['31-stolskandidater/S1-stol-alfa.png', 1345531, '89a70219fea80138a9cc4a4c0aa0c13d8f62c5789926000e98e8104d21c22dee'],
  ].map(([path, size, sha256]) => [path, path, size, sha256]),
});
const TOKEN = /^vercel_blob_rw_([A-Za-z0-9]+)_[A-Za-z0-9]+$/;
const TYPES = { '.mp4': 'video/mp4', '.png': 'image/png', '.json': 'application/json' };
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const fail = (code, detail = '') => { const error = new Error(`${code}${detail ? `: ${detail}` : ''}`); error.code = code; throw error; };

/** SHA256SUMS.txt ("<sha256>  <sökväg>"), som Dealer Factorys bank skriver den. */
export const parseSums = text => new Map(String(text).split(/\r?\n/).map(line => /^([a-f0-9]{64}) [ *]?(.+)$/.exec(line.trim())).filter(Boolean).map(([, hash, path]) => [path.trim(), hash]));

/** Läser och kontrollerar bankens filer lokalt; svarar med filerna och BANK.json (exakt det lib/bank.mjs läser). */
export async function localBank(bank, { source, andas = null, readBytes = path => readFile(path) }) {
  const spec = BANKS[bank] ?? fail('bank_unknown', bank);
  const sumsFile = bank === 'paow' ? join(source, 'bank', 'paow-v1', 'SHA256SUMS.txt') : bank === 'astrid2' ? join(source, 'SHA256SUMS.txt') : null;
  const sums = sumsFile ? parseSums(await readBytes(sumsFile).then(String, () => '')) : new Map();
  const files = [];
  for (const [path, from, size, expected] of spec) {
    const file = from === '--andas' ? (andas ?? fail('andas_missing', '--andas <paow_andas.mp4>')) : join(source, ...from.split('/'));
    const bytes = await readBytes(file).catch(() => fail('file_missing', file));
    const hash = sha(bytes);
    if (bytes.length !== size || hash !== expected) fail('file_mismatch', `${path}: ${bytes.length} byte, sha256 ${hash.slice(0, 16)}… (väntat ${size}, ${expected.slice(0, 16)}…)`);
    const listed = sums.get(from.replace(/^bank\/paow-v1\//, ''));
    if (listed && listed !== hash) fail('sums_mismatch', `${path} skiljer från SHA256SUMS.txt`);
    files.push({ path, file, size, sha256: hash, bytes });
  }
  return { files, manifest: { schema: SCHEMA, bank, files: files.map(({ path, size, sha256 }) => ({ path, size, sha256 })) } };
}

async function remoteSha(sdk, key, token) {
  try {
    const result = await sdk.get(key, { access: 'private', token, useCache: false });
    if (result?.statusCode !== 200 || !result.stream) return null;
    const hash = createHash('sha256'); let size = 0;
    for await (const chunk of result.stream) { hash.update(chunk); size += chunk.byteLength; }
    return { size, sha256: hash.digest('hex') };
  } catch (error) { if (typeof sdk.BlobNotFoundError === 'function' && error instanceof sdk.BlobNotFoundError) return null; throw error; }
}

/** Laddar upp det som saknas eller skiljer, sist BANK.json. sdk är @vercel/blob (get, put). */
export async function uploadBank({ files, manifest }, { sdk, token, log = () => {} }) {
  const prefix = `croupier/bank/${manifest.bank}/`;
  let uploaded = 0, skipped = 0;
  for (const file of files) {
    const key = prefix + file.path, remote = await remoteSha(sdk, key, token);
    if (remote && remote.size === file.size && remote.sha256 === file.sha256) { skipped += 1; log(`finns ${key}`); continue; }
    await sdk.put(key, file.bytes, { access: 'private', token, addRandomSuffix: false, allowOverwrite: true,
      contentType: TYPES[file.path.slice(file.path.lastIndexOf('.'))] ?? 'application/octet-stream', multipart: file.size > 5 * 1024 * 1024 });
    uploaded += 1; log(`uppladdad ${key} (${file.size} byte)`);
  }
  await sdk.put(`${prefix}BANK.json`, `${JSON.stringify(manifest, null, 2)}\n`, { access: 'private', token, addRandomSuffix: false, allowOverwrite: true, contentType: 'application/json' });
  log(`uppladdad ${prefix}BANK.json (${manifest.files.length} filer)`);
  return { uploaded, skipped };
}

async function main() {
  const { values } = parseArgs({ options: { bank: { type: 'string' }, source: { type: 'string' }, andas: { type: 'string' }, apply: { type: 'boolean' },
    'env-file': { type: 'string' }, 'token-env': { type: 'string' }, 'expect-store': { type: 'string' } } });
  if (!values.bank || !values.source) fail('usage', 'upload-bank.mjs --bank paow|snabblage-material|astrid2 --source <mapp> [--andas <fil>] [--apply --env-file <fil> --token-env <NAMN> --expect-store store_<id>]');
  const local = await localBank(values.bank, { source: resolve(values.source), andas: values.andas ? resolve(values.andas) : null });
  const total = local.files.reduce((sum, file) => sum + file.size, 0);
  for (const file of local.files) console.log(`ok ${file.path} ${file.size} ${file.sha256.slice(0, 16)}`);
  console.log(`${values.bank}: ${local.files.length} filer, ${total} byte, alla stämmer mot låsta sha256${['paow', 'astrid2'].includes(values.bank) ? ' och SHA256SUMS.txt' : ''}.`);
  if (!values.apply) { console.log(`Torrkörning: inget laddat upp. Med --apply: croupier/bank/${values.bank}/… och sist BANK.json.`); return; }
  const env = values['env-file'] ? parseEnv(await readFile(resolve(values['env-file']), 'utf8')) : {};
  const name = values['token-env'] ?? fail('usage', '--token-env');
  const token = (env[name] ?? process.env[name] ?? '').trim();
  const store = /^store_([A-Za-z0-9]+)$/.exec(values['expect-store'] ?? '')?.[1] ?? fail('usage', '--expect-store store_<id>');
  if (TOKEN.exec(token)?.[1]?.toLowerCase() !== store.toLowerCase()) fail('token_other_store', name);
  const sdk = await import('@vercel/blob');
  const result = await uploadBank(local, { sdk, token, log: line => console.log(line) });
  console.log(`Klart: ${result.uploaded} uppladdade, ${result.skipped} fanns redan.`);
}

if (import.meta.url === `file://${process.argv[1]?.replaceAll('\\', '/').replace(/^(?=[A-Za-z]:)/, '/')}`) {
  main().catch(error => { console.error(`upload-bank: ${error.code ?? 'failed'}${error.message && error.code !== error.message ? ` (${error.message.replace(/^[^:]+: /, '')})` : ''}`); process.exit(2); });
}
