#!/usr/bin/env node
// Miljö v6 in i Admin som nya objekt: materialen Kasinohallen, Svarta bordet och Gröna bordet, bordens V3-manifest som
// studiomaterial hos dealern, och två scener med Astrid. Torrkörning är förval (bara GET och en plan). Skriver aldrig över
// eller tar bort något befintligt, och publicerar ingenting: ett spelbord skapas inte (det publicerar bolagets paket).
//   node tools/miljo-v6/admin.mjs [--steg material|manifest|scen] [--apply]
// Vägar (samma som Admins egna klienter):
//   material: POST /admin-app/api/layer-assets/upload {operation:'prepare',…} → Blob put (privat, klienttoken) → {operation:'commit', ticket}
//   manifest: POST /admin-app/api/forge/<dealer>/studio/materials, multipart {file, metadata:{requestId, expectedRevision, label, role:'table', manifest}}
//   scen:     scene-edit.mjs withBackground/withTable (laneWithTableStandard 'reset' med bordets placering och J3-konturen),
//             PUT /admin-app/api/project {project, expectedRevision} med en ny scen; andra scener orörda
// Sessionen: %LOCALAPPDATA%\scoutgaming-vera-import\session.json (bo_jwt), läses i processen och skrivs aldrig ut.
// Kvitto per skrivning (före/efter) i <återställningsmappen>/2026-11-07/v6/kvitton/.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { validateProject } from '../../packages/presentation/contracts/studio-model.mjs';
import { layerAssetPath } from '../../packages/presentation/contracts/layer-asset-contract.mjs';
import { validateMediaStandardV3 } from '../../packages/presentation/contracts/media-standard-v3.mjs';
import { TABLE_STANDARD, tableContourFor } from '../../packages/presentation/contracts/table-standard.mjs';
import { withBackground, withTable } from '../../apps/admin/components/admin/scene-edit.mjs';
import { FILMBANK } from './lib/manifest.mjs';
import { REPO, V6 } from './lib/verktyg.mjs';

const ORIGIN = 'https://www.scoutgaming.tech', API = '/admin-app/api';
const DEALER = 'astrid-6', TEMPLATE = 'empa-prov', KVITTON = `${V6}/kvitton`;
const MATERIAL = Object.freeze([
  { key: 'kasinohallen', file: `${V6}/kasinohallen/kasinohallen.png`, role: 'background', label: 'Kasinohallen' },
  { key: 'svart', file: `${V6}/bord/svart/svarta-bordet.png`, role: 'table', label: 'Svarta bordet', game: 'blackjack' },
  { key: 'gront', file: `${V6}/bord/gront/grona-bordet.png`, role: 'table', label: 'Gröna bordet', game: 'blackjack' },
]);
const SCENER = Object.freeze([
  { id: 'astrid-6-kasinohallen', label: 'Astrid · Kasinohallen', bakgrund: 'kasinohallen', bord: 'svart' },
  { id: 'astrid-6-grona-bordet', label: 'Astrid · Gröna bordet', bakgrund: 'kasinohallen', bord: 'gront' },
]);
const STEPS = ['material', 'manifest', 'scen'];
const args = process.argv.slice(2), APPLY = args.includes('--apply');
const only = args.includes('--steg') ? args[args.indexOf('--steg') + 1] : null;
if (only && !STEPS.includes(only)) { console.log(`--steg: ${STEPS.join(', ')}`); process.exit(1); }

const session = JSON.parse(fs.readFileSync(path.join(process.env.LOCALAPPDATA, 'scoutgaming-vera-import', 'session.json'), 'utf8'));
const base = { cookie: `bo_jwt=${session.bo_jwt}`, accept: 'application/json', origin: ORIGIN, referer: `${ORIGIN}/admin`, 'sec-fetch-site': 'same-origin', 'sec-fetch-mode': 'cors',
  'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 scoutgaming-miljo-v6' };
class Stop extends Error {}
const stop = text => { throw new Stop(text); };
const short = text => String(text).replace(/\s+/g, ' ').slice(0, 600);
const get = async p => { const r = await fetch(ORIGIN + p, { headers: base }); const t = await r.text(); if (r.status !== 200) stop(`GET ${p} → ${r.status} ${short(t)}`); return JSON.parse(t); };
const send = async (method, p, body, json = true) => {
  const r = await fetch(ORIGIN + p, { method, headers: json ? { ...base, 'content-type': 'application/json' } : base, body: json ? JSON.stringify(body) : body });
  const t = await r.text(); let value = null; try { value = JSON.parse(t); } catch { /* text */ }
  return { status: r.status, value, text: t };
};
const canonical = v => Array.isArray(v) ? `[${v.map(canonical).join(',')}]` : v && typeof v === 'object' ? `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}` : JSON.stringify(v ?? null);
const same = (a, b) => canonical(a) === canonical(b);
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const stableId = text => { const h = sha256(text); return `${h.slice(0, 8)}-${h.slice(8, 12)}-5${h.slice(13, 16)}-${(8 | parseInt(h[16], 16) & 3).toString(16)}${h.slice(17, 20)}-${h.slice(20, 32)}`; };
const receipt = (name, data) => {
  fs.mkdirSync(KVITTON, { recursive: true });
  const file = path.join(KVITTON, `${new Date().toISOString().replace(/[:.]/g, '-')}-${name}.json`);
  fs.writeFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), ...data }, null, 2)}\n`);
  console.log(`  kvitto: ${path.basename(file)}`);
};

const files = Object.fromEntries(MATERIAL.map(item => {
  const bytes = fs.readFileSync(item.file);
  if (bytes.readUInt32BE(0) !== 0x89504e47) stop(`${item.file} är ingen PNG`);
  const manifest = item.role === 'table' ? validateMediaStandardV3(JSON.parse(fs.readFileSync(`${item.file}.v3.json`, 'utf8'))) : null;
  const out = { ...item, bytes, sha256: sha256(bytes), size: bytes.length, width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20), name: path.basename(item.file), manifest };
  if (manifest && (manifest.sha256 !== out.sha256 || manifest.size !== out.size || manifest.width !== out.width || manifest.height !== out.height)) stop(`${out.name}: manifestet hör inte till filen`);
  if (manifest && !manifest.placements?.some(p => p.filmBank === FILMBANK)) stop(`${out.name}: manifestet saknar placering för ${FILMBANK}`);
  return [item.key, out];
}));
const findAsset = (project, item) => (project.layerAssets ?? []).find(row => row.role === item.role && row.sha256 === item.sha256) ?? null;
const label = asset => asset ? `${asset.label} (${asset.id.slice(0, 8)})` : 'inget';

async function material() {
  console.log('\n== material (biblioteket)');
  const project = (await get(`${API}/project`)).project;
  console.log(`projekt ${project.revision} · ${project.layerAssets.length} material`);
  for (const item of Object.values(files)) {
    const existing = findAsset(project, item), twins = project.layerAssets.filter(row => row.label === item.label && row.sha256 !== item.sha256);
    console.log(`- ${item.role} "${item.label}": ${item.name} ${item.width}×${item.height} ${item.size} B sha ${item.sha256.slice(0, 12)} → ${existing ? `finns redan som ${label(existing)}` : 'LADDAS UPP'}`);
    if (twins.length) console.log(`  OBS: samma namn finns redan på ${twins.map(label).join(', ')}`);
    if (existing) continue;
    const prepare = { operation: 'prepare', sha256: item.sha256, size: item.size, contentType: 'image/png', role: item.role, label: item.label, width: item.width, height: item.height, ...(item.game ? { game: item.game } : {}) };
    console.log(`  ${APPLY ? '' : 'skulle '}POST ${API}/layer-assets/upload ${JSON.stringify({ ...prepare, sha256: prepare.sha256.slice(0, 12) + '…' })}, put och commit`);
    if (!APPLY) continue;
    const grant = await send('POST', `${API}/layer-assets/upload`, prepare);
    if (grant.status !== 200 || !grant.value?.ticket || !grant.value?.clientToken) stop(`prepare → ${grant.status} ${short(grant.text)}`);
    const pathname = layerAssetPath({ id: grant.value.id, role: item.role, sha256: item.sha256, contentType: 'image/png' });
    if (grant.value.pathname !== pathname) stop(`uppladdningens mål stämmer inte: ${grant.value.pathname}`);
    const { put } = createRequire(path.join(REPO, 'apps/admin/package.json'))('@vercel/blob/client');
    const stored = await put(pathname, item.bytes, { access: 'private', token: grant.value.clientToken, contentType: 'image/png', multipart: item.size > 5 * 1024 * 1024 });
    if (stored.pathname !== pathname) stop(`Blob svarade med annan sökväg: ${stored.pathname}`);
    const commit = await send('POST', `${API}/layer-assets/upload`, { operation: 'commit', ticket: grant.value.ticket });
    const asset = commit.value?.project?.layerAssets?.find(row => row.id === grant.value.id);
    const ok = commit.status === 200 && asset?.sha256 === item.sha256 && asset.role === item.role && asset.width === item.width && asset.height === item.height;
    receipt(`material-${item.key}`, { file: item.file, sha256: item.sha256, role: item.role, label: item.label, prepare, assetId: grant.value.id, pathname,
      revisionBefore: project.revision, revisionAfter: commit.value?.project?.revision ?? null, status: commit.status, ok, asset: asset ?? null, response: ok ? null : short(commit.text) });
    if (!ok) stop(`commit → ${commit.status} ${short(commit.text)}`);
    console.log(`  SPARAT: ${label(asset)} · projekt ${commit.value.project.revision}`);
  }
}

async function manifest() {
  console.log(`\n== manifest (bordens V3-manifest som studiomaterial hos ${DEALER})`);
  const project = (await get(`${API}/project`)).project;
  if (!project.dealers.some(d => d.id === DEALER)) { console.log(`dealern ${DEALER} finns inte än: kör dealerimporten först`); return; }
  for (const item of Object.values(files).filter(row => row.manifest)) {
    const forge = await get(`${API}/forge/${DEALER}/studio`);
    const exact = (forge.materials ?? []).find(m => m.kind === 'studio-material' && m.manifest && same(m.manifest, item.manifest));
    const clash = [...(forge.materials ?? []).map(m => m.manifest), ...(forge.versions ?? []).flatMap(v => Object.values(v.manifests ?? {}))].find(m => m?.assetVersion === item.manifest.assetVersion && !same(m, item.manifest));
    console.log(`- ${item.label}: manifest ${item.manifest.assetVersion} (placering ${FILMBANK}, ${item.manifest.placements[0].method}) → ${exact ? `finns redan som ${exact.id}` : clash ? 'KROCK på assetVersion' : 'LADDAS UPP'} · forge-revision ${forge.revision ?? null}`);
    if (exact) continue;
    if (clash) stop(`${DEALER} har redan ${item.manifest.assetVersion} med annat innehåll`);
    const requestId = stableId(`miljo-v6:${DEALER}:${item.sha256}:${item.manifest.assetVersion}`);
    console.log(`  ${APPLY ? '' : 'skulle '}POST ${API}/forge/${DEALER}/studio/materials multipart {file ${item.name}, metadata {requestId ${requestId}, expectedRevision ${forge.revision ?? null}, label "${item.label}", role "table", manifest}}`);
    if (!APPLY) continue;
    const form = new FormData();
    form.append('file', new Blob([item.bytes], { type: 'image/png' }), item.name);
    form.append('metadata', JSON.stringify({ requestId, expectedRevision: forge.revision ?? null, label: item.label, role: 'table', manifest: item.manifest }));
    const r = await send('POST', `${API}/forge/${DEALER}/studio/materials`, form, false);
    const ok = r.status === 200 && r.value?.material?.sha256 === item.sha256 && same(r.value.material.manifest, item.manifest);
    receipt(`manifest-${item.key}`, { dealer: DEALER, requestId, label: item.label, sha256: item.sha256, assetVersion: item.manifest.assetVersion, forgeRevisionBefore: forge.revision ?? null,
      revisionAfter: r.value?.revision ?? null, materialId: r.value?.material?.id ?? null, status: r.status, ok, response: ok ? null : short(r.text) });
    if (!ok) stop(`POST materials → ${r.status} ${short(r.text)}`);
    console.log(`  SPARAT: studiomaterial ${r.value.material.id} · forge-revision ${r.value.revision}`);
  }
}

async function scen() {
  console.log('\n== scen');
  for (const s of SCENER) {
    const project = (await get(`${API}/project`)).project, revision = project.revision;
    if (!project.dealers.some(d => d.id === DEALER)) { console.log(`dealern ${DEALER} finns inte än: kör dealerimporten först`); return; }
    const bakgrund = findAsset(project, files[s.bakgrund]), bord = findAsset(project, files[s.bord]);
    if (!bakgrund || !bord) { console.log(`- ${s.label}: ${!bakgrund ? files[s.bakgrund].label : files[s.bord].label} finns inte i biblioteket än: kör steget material först`); continue; }
    const template = project.lanes.find(l => l.id === TEMPLATE) ?? stop(`${TEMPLATE} saknas`);
    const placement = files[s.bord].manifest.placements.find(p => p.filmBank === FILMBANK);
    const contour = tableContourFor(bord) ?? stop(`${bord.label} är inte 2048 × 928: ingen J3-kontur`);
    const standard = { status: 'ready', tableId: bord.id, placement, contour, filmBank: FILMBANK, table: { sha256: bord.sha256, label: bord.label } };
    // Kopia av Empas scen (renderer, faser, tal av, justeringar), bara dealern, bakgrunden, bordet, id och namn byts.
    let draft = structuredClone(template);
    draft.id = s.id; draft.label = s.label; draft.dealers = [DEALER];
    draft.layers.dealer = { ...draft.layers.dealer, enabled: true, default: DEALER, allowed: [DEALER] };
    draft = withBackground(template, draft, bakgrund.id);
    draft.layers.table = { ...draft.layers.table, allowed: [bord.id], default: bord.id };
    if (draft.composition?.blackjackTables) draft.composition.blackjackTables = [];
    if (draft.composition?.details) delete draft.composition.details;
    const withLane = { ...project, lanes: [...project.lanes.filter(l => l.id !== s.id), draft] };
    draft = withTable(withLane, draft, bord.id, standard) ?? stop(`${s.label}: withTable (laneWithTableStandard) sa nej`);
    const c = draft.composition;
    console.log(`- ny scen ${s.id} "${s.label}" (kopia av ${TEMPLATE}): dealer ${DEALER} · bakgrund ${label(bakgrund)} ${bakgrund.width}×${bakgrund.height} · bord ${label(bord)} (enda)`);
    console.log(`  dator dealer ${JSON.stringify(c.desktop.dealer)} bord ${JSON.stringify(c.desktop.table)} · mobil dealer ${JSON.stringify(c.mobile.dealer)} bord ${JSON.stringify(c.mobile.table)} · kontaktrad ${JSON.stringify(c.dealerSplit ?? null)} · kontur ${c.blackjackTables[0].contour.length} punkter (J3: ${same(c.blackjackTables[0].contour, TABLE_STANDARD.contour)}) · faser ${JSON.stringify(draft.openclaw)}`);
    const existing = project.lanes.find(l => l.id === s.id);
    if (existing) { console.log(same(existing, draft) ? '  finns redan exakt så: inget att spara' : '  FINNS REDAN men skiljer sig: skriver inte över'); continue; }
    const next = { ...project, lanes: [...project.lanes, draft] };
    validateProject(structuredClone(next));
    console.log(`  klarar validateProject lokalt. ${APPLY ? '' : 'skulle '}PUT ${API}/project {expectedRevision "${revision}"} med en ny scen (${project.lanes.length} → ${next.lanes.length})`);
    if (!APPLY) continue;
    const r = await send('PUT', `${API}/project`, { project: next, expectedRevision: revision });
    const saved = r.value?.project, after = saved?.lanes?.find(l => l.id === s.id) ?? null;
    const othersSame = saved ? project.lanes.every(l => same(l, saved.lanes.find(x => x.id === l.id))) : false;
    const ok = r.status === 200 && same(after, draft) && othersSame;
    receipt(`scen-${s.id}`, { revisionBefore: revision, revisionAfter: saved?.revision ?? null, status: r.status, ok, othersSame, laneBefore: null, sent: draft, after, template: TEMPLATE,
      response: r.status === 200 ? null : short(r.text) });
    if (r.status !== 200) stop(`PUT project → ${r.status} ${short(r.text)}`);
    console.log(`  ${ok ? 'SPARAT' : 'SPARAT MEN AVVIKER (se kvittot)'}: projekt ${saved.revision}`);
  }
}

try {
  console.log(`${APPLY ? 'SKRIVER' : 'TORRKÖRNING'} · ${only ? `steg ${only}` : 'alla steg'} · dealer ${DEALER} · inget publiceras`);
  for (const step of only ? [only] : STEPS) await { material, manifest, scen }[step]();
  if (!APPLY) console.log('\nTORRKÖRNING: inget skrevs.');
} catch (error) {
  if (error instanceof Stop) { console.log(`STOPP: ${error.message}`); process.exit(3); }
  throw error;
}
