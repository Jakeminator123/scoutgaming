// Steg 11 (och klippkartan för steg 7): leveransen i exakt Orbit-format, så att robot-import.mjs --source <namn> och
// huvudagentens apply-kedja läser den oförändrad:
//   ny-dealer/<namn>/            admin_export/ (klipp, filmed_profile.json), klippkarta.json, filmed_profile.json, dealer_manifest.json,
//                                state.json, vila/ (+ .v3.json), vila.json, gest/ (+ .v3.json), scen/ (helscen v46), material.json,
//                                placering-v3.json, PAKET.md, JOURNAL.md
//   ny-dealer/material/snabblage-<namn>/   bakgrund.png, bord.png, stol-alfa.png, looparna <sha>.mp4, alla med <fil>.v3.json,
//                                zoner-final.json, bakgrundsupplevelse-mall.json (importen hittar material på manifestets sha256)
// Klippkartan byggs med de befintliga skripten (robot/skript/build_klippkarta_robot.mjs, add_roles.mjs, add_scene.mjs);
// standardvilan sätts sedan till andningsklippet som standardvila-andning.mjs gjorde för roboten.
import { existsSync, readdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { ankarVagar, markeraAnkrade } from './ankare.mjs';
import { markeraForarbetade } from './gronenhet.mjs';
import { TILLBORD } from './tillbord.mjs';
import { copyInto, ensureDir, layout, readJson, run, setStep, sha256File, writeJson, writeText } from './util.mjs';

export async function byggKlippkarta(ctx) {
  const L = layout(ctx), n = ctx.namn, sk = join(ctx.roots.nyDealer, 'robot', 'skript');
  const gest = join(L.dealer, 'gest', `${n}_gest_mun_01.mp4`);
  const out = join(L.dealer, 'klippkarta.json');
  if (!existsSync(join(L.dealer, 'admin_export', 'filmed_profile.json'))) throw new Error('klippkarta: dealern saknas (steg 5)');
  await run('node', [join(sk, 'build_klippkarta_robot.mjs'), ctx.roots.repo, join(L.dealer, 'admin_export'), ctx.adminId ?? n, existsSync(gest) ? gest : '-', out, join(L.dealer, 'vila')], { log: ctx.log });
  await run('node', [join(sk, 'add_roles.mjs'), out], { log: ctx.log });
  if (existsSync(join(L.dealer, 'scen')) && readdirSync(join(L.dealer, 'scen')).some(f => /_scen_(enter|exit)_full_\d+\.mp4$/.test(f))) await run('node', [join(sk, 'add_scene.mjs'), ctx.roots.repo, out, join(L.dealer, 'scen')], { log: ctx.log });
  // Standardvilan = andningsklippet (bara andas); fabrikens idle finns som varianten ror-handerna i vila/.
  const k = await readJson(out), andas = `${n}_vila_andning_01.mp4`, idle = `${n}_idle.mp4`;
  const a = k.clips.find(c => c.file === andas);
  if (a) {
    delete a.behaviour; a.role = 'standard';
    k.clips = k.clips.filter(c => c.file !== idle);
    k.vila = [andas];
    k.behaviours = k.behaviours.filter(f => f !== `vila/${andas}`);
    if (k.bySlot?.['idle.ready/']) k.bySlot['idle.ready/'] = k.bySlot['idle.ready/'].filter(r => r.file !== idle).map(r => (r.file === andas ? (({ behaviour, ...rest }) => ({ ...rest, role: 'standard' }))(r) : r));
    if (k.roles?.variant) k.roles.variant = k.roles.variant.filter(f => f !== `vila/${andas}`);
    k.standardIdleChange = { date: new Date().toISOString().slice(0, 10), by: 'snabbläget', note: 'Jakobs regel 2026-11-05: standardvilan ska bara andas. Fabrikens idle (fingrar) rör händerna och är varianten ror-handerna_01; andning_01 är gjord med wan3 med VILA som första och sista ruta.', before: idle, after: `vila/${andas}` };
    k.counts.clips = k.clips.length;
    k.counts.byKind = k.clips.reduce((a, c) => (a[c.kind] = (a[c.kind] ?? 0) + 1, a), {});
    k.counts.behaviours = k.behaviours.length;
  }
  if (k.gesture) k.gesture.poseCheck = 'wan3 med första och sista ruta = VILA-bilden; siluett-IoU mot VILA mätt i 05-dealer/delsteg.json (beteenden.gest)';
  await laggTillBord(ctx, k);
  // Grön enhet: forarbetad per klipp (på sha256) när dealern har en förteckning (nya dealers); annars oförändrad karta.
  const gron = join(L.dealer, 'gron-enhet.json');
  if (existsSync(gron)) markeraForarbetade(k, await readJson(gron));
  // Ankarbilderna: ankrad: true per klipp (på sha256) och k.ankare med ankarfilerna, när dealern har dem.
  const ankare = ankarVagar(ctx).json;
  if (existsSync(ankare)) markeraAnkrade(k, await readJson(ankare));
  await writeJson(out, k);
  return k;
}

const TILLBORD_NOTE = 'Dealerklipp på grön skärm i 16:9 (1920×1080, 24 fps, utan ljud): dealerplanet i filmbankens inramning mitt i bilden '
  + 'och grön kant åt båda sidor, så att klippet fyller dealerns 16:9-plan och dealern går ut genom bildens kant. Hela figuren syns '
  + 'utanför dealerplanet (helfigur-ankaret); i planet är allt under relingen tomt grönt, och bordet i scenen döljer benen där det står. '
  + 'Frivilligt: importen lägger in klippet med dealerns gröna nyckel och binder det i transition.scene (spelmotorns capability v54 '
  + 'ritar det genom dealerlagret); en äldre spelmotor ger bara en varning, och dealern blir klar utan det.';
/** Klippkartans poseCheck för till och från bord ur tillBordMatt på det färdiga klippet (05-dealer/tillbord/val.json). */
export function scenPoseCheck(m) {
  const ande = a => (a?.iouVila !== undefined ? `IoU ${a.iouVila} mot VILA` : a?.tomPct !== undefined ? `${a.tomPct} % dealerpixlar i den tomma änden` : null);
  return [ande(m.forsta), ande(m.sista), `${m.benRutor ?? 0} rutor med ben utanför dealerplanet`].filter(Boolean).join(', ') + ' (05-dealer/tillbord/val.json)';
}
/**
 * Till bord och från bord (tillbord.mjs) i klippkartan, när filerna finns: transition.scene/enter och /exit som
 * dealerplansklipp (plane dealer, fullScene false, frivillig), med V3-manifest. Tidigare rader för samma filer ersätts.
 */
export async function laggTillBord(ctx, k) {
  const L = layout(ctx), n = ctx.namn;
  const rows = [['enter', 'TOM', 'VILA', 'Till bord'], ['exit', 'VILA', 'TOM', 'Från bord']]
    .map(([situation, startPose, endPose, rubrik]) => ({ situation, startPose, endPose, rubrik, file: `${n}_scen_${situation}_01.mp4` }))
    .filter(r => existsSync(join(L.dealer, 'scen', r.file)) && existsSync(join(L.dealer, 'scen', `${r.file}.v3.json`)));
  if (!rows.length) return;
  const { inspectMp4Timing } = await import(pathToFileURL(join(ctx.roots.repo, 'apps', 'admin', 'lib', 'mp4-media-timing.mjs')).href);
  const files = new Set(rows.map(r => r.file));
  k.clips = k.clips.filter(c => !files.has(c.file));
  for (const [slot, list] of Object.entries(k.bySlot ?? {})) { k.bySlot[slot] = list.filter(r => !files.has(r.file)); if (!k.bySlot[slot].length) delete k.bySlot[slot]; }
  const delsteg = await readJson(join(L.dealerSteg, 'delsteg.json'), {});
  for (const r of rows) {
    const path = join(L.dealer, 'scen', r.file), bytes = await readFile(path);
    const t = inspectMp4Timing((a, b) => bytes.subarray(a, b), bytes.length);
    if ((t.audio?.length ?? 0) > 0) throw new Error(`klippkarta: scen/${r.file} har ett ljudspår`);
    const slotId = `transition.scene/${r.situation}`, sha256 = sha256File(path), matt = delsteg.tillbord?.riktningar?.[r.situation]?.slut ?? null;
    k.clips.push({ file: r.file, folder: 'scen', slotId, eventId: 'transition.scene', situation: r.situation, kind: 'transition', startPose: r.startPose, endPose: r.endPose,
      role: 'standard', plane: 'dealer', width: TILLBORD.bild.w, height: TILLBORD.bild.h, fullScene: false, frivillig: true, label: r.rubrik, v3Manifest: `scen/${r.file}.v3.json`,
      poseCheck: matt ? scenPoseCheck(matt) : null,
      note: TILLBORD_NOTE, sha256, size: bytes.length, frames: t.video.frameCount, fps: t.video.fps, hasAudio: false, seconds: +(t.video.frameCount / t.video.fps).toFixed(4) });
    (k.bySlot[slotId] ??= []).push({ file: r.file, folder: 'scen', variant: null, startPose: r.startPose, endPose: r.endPose, sha256, role: 'standard', frivillig: true });
  }
  k.sceneTransitions = { ...Object.fromEntries(rows.map(r => [r.situation, `scen/${r.file}`])), plane: 'dealer', frivillig: true, note: TILLBORD_NOTE };
  k.counts = { ...(k.counts ?? {}), clips: k.clips.length, byKind: k.clips.reduce((a, c) => (a[c.kind] = (a[c.kind] ?? 0) + 1, a), {}), slots: Object.keys(k.bySlot).length, sceneTransitions: rows.length };
  if (k.roles) k.roles.standard = k.clips.filter(c => c.role === 'standard').length + (k.gesture ? 1 : 0);
}

const MATERIAL_FILER = [['bakgrund', 'bakgrund.png'], ['bord', 'bord.png'], ['stol', 'stol-alfa.png']];

export async function paket(ctx, { plan }) {
  const L = layout(ctx), n = ctx.namn, ind = plan.indata;
  const kk = await byggKlippkarta(ctx);
  // Materialmappen (direkt under ny-dealer/material/, som importen kräver).
  await ensureDir(L.material);
  const src = { bakgrund: join(L.bakgrund, 'bakgrund.png'), bord: join(L.bord, 'bord.png'), stol: join(L.stol, 'stol-alfa.png') };
  const sha = {};
  for (const [k, f] of MATERIAL_FILER) { await copyInto(src[k], join(L.material, f)); await copyInto(`${src[k]}.v3.json`, join(L.material, `${f}.v3.json`)); sha[k] = sha256File(join(L.material, f)); }
  const loopar = (await readJson(join(L.loopar, 'val.json'), { valda: [] })).valda ?? [];
  for (const l of loopar) { await copyInto(l.fil, join(L.material, `${l.sha256}.mp4`)); if (l.v3) await copyInto(l.v3, join(L.material, `${l.sha256}.mp4.v3.json`)); }
  for (const f of ['zoner-final.json', 'bakgrundsupplevelse-mall.json', 'bakgrundsupplevelse.json']) if (existsSync(join(L.loopar, f))) await copyInto(join(L.loopar, f), join(L.material, f));
  const dir = `snabblage-${n}`;
  await writeJson(join(L.dealer, 'material.json'), {
    schemaVersion: 1,
    note: `Snabbläget (${new Date().toISOString().slice(0, 10)}). Alla material ligger i material/${dir} med <fil>.v3.json; sha256 väljer manifestet. Kör importen med --no-motion: zonlooparna gäller zoner, och bakgrundshändelsen sätts ur material/${dir}/bakgrundsupplevelse.json (eller -mall.json). Fältet snabblage läses inte av robot-import.mjs.`,
    background: { dir, sha256: sha.bakgrund, label: `${ind.etikett} · bakgrund (snabbläget, V3)` },
    loop: loopar[0] ? { dir, sha256: loopar[0].sha256, label: `${ind.etikett} · zonloop ${loopar[0].zon}` } : null,
    table: { dir, sha256: sha.bord, label: `${ind.etikett} · bord (bord-3d-v2-geometrin, V3)` },
    tableAlternatives: [],
    chair: { dir, sha256: sha.stol, label: `${ind.etikett} · stol (V3)` },
    snabblage: { plan: `${n}/snabblage/plan.json`, bakgrundsupplevelse: `material/${dir}/bakgrundsupplevelse.json`, profil: `material/${dir}/zoner-final.json`, loopar: loopar.map(l => ({ zon: l.zon, sha256: l.sha256 })) },
  });
  const importBas = `node robot-import.mjs --source ${n} --dealer-id ${ind.adminId} --dealer-label "${ind.etikett}" --lane ${n}-prov --lane-label "${ind.etikett} · ${ind.rumsnamn ?? 'snabbläget'}" --room "${ind.rumsnamn ?? ind.etikett}" --no-motion`;
  const st = await readJson(L.status, {});
  const md = [
    `# ${ind.etikett} (\`${n}\`): paket från snabbläget`, '',
    `- **Skapat:** ${new Date().toISOString()} av \`skript/snabblage\`. Plan och kostnad: \`snabblage/plan.md\`; betalda jobb: \`JOURNAL.md\`.`,
    '- **Format:** samma som `robot/` (Orbit): `robot-import.mjs --source ' + n + '` läser det oförändrat. Ingen visuell acceptans är gjord.',
    `- **Gallring:** när dealern och miljön är publicerade i produktionen.`, '',
    '## Innehåll', '', '| Fil | Vad |', '| --- | --- |',
    `| \`admin_export/klipp/\` | ${kk.clips.filter(c => !c.folder).length} fabriksklipp (Dealer Factory v1.7.0, aleph2 på PAOW-banken) |`,
    '| `admin_export/filmed_profile.json`, `filmed_profile.json` | landningarna (35 tagningar), Admins "Importera profil" |',
    `| \`klippkarta.json\` | ${kk.counts.clips} klipp, standardvila \`${kk.vila?.[0]}\`, varianter ${kk.behaviours.join(', ')}, ${kk.speechSlots.length} talfack med den tysta gesten${kk.sceneTransitions ? ', helscens-entré/utgång' : ''} |`,
    '| `vila/`, `vila.json` | standardvilan (bara andas, wan3 med VILA först och sist) och varianterna (role variant) med V3-manifest och schema |',
    '| `gest/` | tyst gest för de tio talfacken (capability v45) |',
    '| `scen/` | helscens-entré och -utgång 1920×1080 (v46) med mätning och kontaktark |',
    `| \`material.json\` → \`material/${dir}/\` | bakgrund, bord, stol, zonloopar (V3), zoner-final.json, bakgrundsupplevelse |`,
    '| `placering-v3.json` | composition + blackjackTables-rad + studioVersion (V3-manifest med bindningar), variant `snabblage` |',
    '| `snabblage/` | plan, auto-val (`*/val.json`), alla kandidater, jobbmappar (request/submit/task/result) |', '',
    '## Klippkarta (fack → standardklipp)', '', '| Fack | Klipp |', '| --- | --- |',
    ...Object.entries(kk.bySlot ?? {}).map(([slot, rows]) => `| \`${slot}\` | ${rows.map(r => `${r.file}${r.role === 'variant' ? ' (variant)' : ''}`).join(', ')} |`), '',
    '## Auto-val', '',
    ...['portratt', 'bakgrund', 'stol', 'loopar'].map(s => `- **${s}:** ${st[s]?.vald ?? st[s]?.status ?? '–'} (se \`snabblage/*/val.json\`)`),
    `- **dealer:** ${st.dealer?.status ?? '–'} (se \`snabblage/05-dealer/delsteg.json\`)`, '',
    '## Importera och publicera (produktionsagenten; snabbläget kör inte detta)', '',
    'Kör i `ny-dealer\\`. Steg för steg, stanna vid första fel:', '', '```',
    `${importBas} --validate`,
    `${importBas} --dry-run --prod --session-cache`,
    `${importBas} --apply --all --session-cache`, '```', '',
    `Bakgrundshändelsen med zonerna: \`material/${dir}/bakgrundsupplevelse.json\` (ersätt \`<ny-uuid>\` och \`<material-id …>\` med materialens id efter uppladdningen), som för Orbit (\`material/34-bod-loopar/bakgrundsupplevelse-mall.json\`).`,
    '`placering-v3.json` har standardplaceringens kontaktrad `dealerSplit {y 0,381}` i `composition`.', '',
  ].join('\n');
  await writeText(L.paketMd, `${md}\n`);
  // Offlinekontroll med importens egen validering (inget nätverk, ingen inloggning).
  const imp = await run('node', [join(ctx.roots.nyDealer, 'robot-import.mjs'), '--source', n, '--dealer-id', ind.adminId, '--no-motion', '--validate', '--repo', ctx.roots.repo, '--ffprobe', ctx.tools.ffprobe], { cwd: ctx.roots.nyDealer, allowFail: true });
  const problem = Number((/Lokalt: (\d+) problem/.exec(imp.stdout) ?? [])[1] ?? NaN);
  await writeText(join(L.s, 'import-validate.txt'), imp.stdout + imp.stderr);
  ctx.log(`paket: PAKET.md skrivet; robot-import --validate: ${Number.isFinite(problem) ? `${problem} problem` : 'okänt (se snabblage/import-validate.txt)'}`);
  return setStep(ctx, 'paket', { status: problem === 0 ? 'klar' : 'klar-med-problem', importProblem: problem });
}

export function publiceraKommando(plan) {
  const n = plan.namn, ind = plan.indata;
  const bas = `node robot-import.mjs --source ${n} --dealer-id ${ind.adminId} --dealer-label "${ind.etikett}" --lane ${n}-prov --no-motion`;
  return [`cd <ny-dealer>`, `${bas} --validate`, `${bas} --dry-run --prod --session-cache`, `${bas} --apply --all --session-cache`];
}
