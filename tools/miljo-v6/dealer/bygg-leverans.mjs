#!/usr/bin/env node
// Dealern Astrid (astrid-6) direkt ur Astrid 2.0-klippen, som en leverans i robot-import-formatet (klippkarta.json, vila.json,
// dealer_manifest.json, admin_export/klipp/, admin_export/filmed_profile.json, vila/, gest/), samma mönster som Märta
// (återställningsmappen 2026-11-06/astrid-in/bygg-leverans.mjs) men med filmbanken Standard 2 (kevin-astrid2-99d6447b):
// utdelningsklippen är bankens egna filer byte för byte. En kopia av banken får inte binda bankens egna filer (studio-profile.mjs),
// så landningarna är en egen mätning (kind measured, som Märta): positionerna och kortet ur meta.json, varje tagnings rutor
// (kontakt, landning, klart) ur bankens profil, som är Kevins mätning av samma filer. Inga kortspår (kortet syns vid landningen).
// Skrivbordsmappen läses bara. Inga nätanrop. Klippen kopieras till en arbetsmapp utanför repot och återställningsmappen.
//   node tools/miljo-v6/dealer/bygg-leverans.mjs [--stage <mapp>] [--paket <mapp>] [--source <Astrid-råmaterial>]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { ASTRID2_KEVIN_PROFILE as BANK } from '../../../packages/presentation/contracts/filmed-profiles/kevin-astrid2-99d6447b.mjs';
import { expandStudioFilmedProfile, validateStudioFilmedProfile } from '../../../packages/presentation/contracts/filmed-profiles/studio-profile.mjs';
import { canonicalStudioJson } from '../../../packages/studio-registry/server/document-contract.mjs';
import { parseClipFilename } from '../../../packages/presentation/contracts/clip-naming.mjs';
import { manifestFor } from '../lib/manifest.mjs';
import { TOOLS, V6, sha256, sha256File } from '../lib/verktyg.mjs';

const argv = process.argv.slice(2);
const opt = (name, fallback) => { const i = argv.indexOf(`--${name}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback; };
const DESKTOP = path.resolve(opt('source', path.join(os.homedir(), 'Desktop/Astrid-ramaterial-2026-11-06')));
const BJ = path.join(DESKTOP, 'klipp/astrid2-blackjack');
const STAGE = path.resolve(opt('stage', path.join(process.env.LOCALAPPDATA ?? os.tmpdir(), 'scoutgaming-v6-astrid', 'leverans')));
const PAKET = path.resolve(opt('paket', `${V6}/astrid/paket`));
export const DEALER_ID = 'astrid-6';   // "astrid" är basdealer i koden (dealer-identity.mjs BASE_DEALER_IDS, tal, fröprojekt)
const PREFIX = 'astrid';                // filnamnen astrid_*.mp4 ger etiketten "Astrid · pos4-i · <sha>"
const MEASURED_AT = '2026-11-07T17:00:00.000Z';

const meta = JSON.parse(fs.readFileSync(path.join(BJ, 'deal/meta.json'), 'utf8'));
const frames = file => Number(execFileSync(TOOLS.ffprobe, ['-v', 'error', '-select_streams', 'v:0', '-count_frames', '-show_entries', 'stream=nb_read_frames', '-of', 'csv=p=0', file]).toString().trim());
if (fs.existsSync(STAGE)) fs.rmSync(STAGE, { recursive: true });
for (const d of ['admin_export/klipp', 'vila', 'gest']) fs.mkdirSync(path.join(STAGE, d), { recursive: true });
fs.mkdirSync(path.join(PAKET, 'admin_export'), { recursive: true });

async function place(src, rel, { v3 = true } = {}) {
  const dst = path.join(STAGE, rel);
  if (src) fs.copyFileSync(src, dst);
  const sha256 = sha256File(dst), m = { sha256, size: fs.statSync(dst).size, frames: frames(dst) };
  if (v3) {
    const name = path.basename(rel, '.mp4').replace(`${PREFIX}_`, '');
    const { manifest } = await manifestFor(dst, { kind: 'dealer-video', assetVersion: `${DEALER_ID}-${name}-${sha256.slice(0, 12)}`, recipeId: 'astrid2-ramaterial', ffprobe: TOOLS.ffprobe });
    fs.writeFileSync(`${dst}.v3.json`, `${JSON.stringify(manifest, null, 2)}\n`);
  }
  return m;
}

// ---------- utdelningsklippen: bankens tagningar, fil för fil ----------
// Produktens varianter (clip-naming.mjs): base REDO→REDO, i VILA→REDO, v REDO→VILA, iv VILA→VILA. Bankens v/iv är Kevins
// pos*-v.mp4 och pos*-iv.mp4 (egna tagningar med retur till VILA, 39/63 rutor); -u/-iu (äldre tagningar med påskarvad retur)
// används inte (kevin-astrid2-99d6447b.mjs).
const SLOT = target => target === 'dealer' ? 'deal.dealer/dealer-up' : target === 'hole' ? 'deal.dealer/dealer-hole' : target === 'flip' ? 'reveal.dealer/dealer-hole'
  : `deal.player.${Number(target) <= 2 ? 'left' : Number(target) <= 5 ? 'centre' : 'right'}/box${Number(target) - 1}`;
const clips = [], fel = [];
for (const take of BANK.takes) {
  const src = path.join(BJ, 'deal', take.repositoryPath.split('/').at(-1)), kevin = path.basename(src, '.mp4');
  const file = `${PREFIX}_${kevin}.mp4`, slotId = SLOT(take.target), [eventId, situation] = slotId.split('/');
  const m = await place(src, `admin_export/klipp/${file}`);
  if (m.sha256 !== take.sha256) fel.push(`${kevin}: sha256 ${m.sha256.slice(0, 12)} ≠ bankens ${take.sha256.slice(0, 12)}`);
  if (m.frames !== take.frames) fel.push(`${kevin}: ${m.frames} rutor ≠ bankens ${take.frames}`);
  const parsed = parseClipFilename(file);
  if (parsed.slotId !== slotId || parsed.poses?.start !== take.startPose || parsed.poses?.end !== take.endPose)
    fel.push(`${file}: filnamnet läses som ${parsed.slotId} ${parsed.poses?.start}→${parsed.poses?.end}, banken ${slotId} ${take.startPose}→${take.endPose}`);
  clips.push({ file, slotId, eventId, situation, kind: 'action', startPose: take.startPose, endPose: take.endPose, takeKey: take.key, target: take.target,
    variant: take.variant || 'base', source: `astrid2-blackjack/deal/${kevin}.mp4`, ...m, fps: 24, hasAudio: false });
}
if (fel.length) { console.log(`STOPP: klippen stämmer inte med banken:\n  ${fel.join('\n  ')}`); process.exit(2); }

// ---------- skoövergångarna: ur pos4-i (in, rutor 0–23) och pos4-u (påskarvad retur, rutor 39–62), omkodade utan B-rutor ----------
for (const [situation, src, start, end, name, a, b] of [
  ['to-shoe', 'pos4-i.mp4', 0, meta.in, 'vila_till_redo', 'VILA', 'REDO'],
  ['from-shoe', 'pos4-u.mp4', meta.frames['4']['-'], meta.frames['4']['-u'], 'redo_till_vila', 'REDO', 'VILA']]) {
  const file = `${PREFIX}_${name}.mp4`, dst = path.join(STAGE, 'admin_export/klipp', file);
  execFileSync(TOOLS.ffmpeg, ['-v', 'error', '-y', '-i', path.join(BJ, 'deal', src), '-vf', `trim=start_frame=${start}:end_frame=${end},setpts=PTS-STARTPTS`,
    '-an', '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-bf', '0', '-pix_fmt', 'yuv420p', '-threads', '1', '-r', '24', '-movflags', '+faststart', dst]);
  const m = await place(null, `admin_export/klipp/${file}`);
  clips.push({ file, slotId: `transition.shoe/${situation}`, eventId: 'transition.shoe', situation, kind: 'transition', startPose: a, endPose: b,
    source: `astrid2-blackjack/deal/${src} rutor ${start}-${end - 1} (omkodad crf 16, -bf 0)`, ...m, fps: 24, hasAudio: false });
}

// ---------- vilan: grundloop vantahuvudb (Emils val), varianterna glest så att grundloopen dominerar ----------
const IDLE = [
  ['idle/vantahuvudb.mp4', 'vantahuvudb', 'base', 'Väntar och lutar huvudet lätt'],
  ['idle/fingrar.mp4', 'fingrar', 'variant', 'Fingrarna rör sig lätt', 60000],
  ['idle/huvudb.mp4', 'huvudb', 'variant', 'Lutar huvudet lite', 90000],
  ['idle/vantahuvud.mp4', 'vantahuvud', 'variant', 'Väntar och lutar huvudet', 90000],
  ['idle/vantadjupandetag.mp4', 'vantadjupandetag', 'variant', 'Väntar och tar ett djupt andetag', 90000],
  ['idle-bortvalda/djupandetag.mp4', 'djupandetag', 'variant', 'Ett djupare andetag', 60000],
  ['idle-bortvalda/blickvanster.mp4', 'blickvanster', 'variant', 'Blicken mot spelarna till vänster', 90000],
  ['idle-bortvalda/blickhoger.mp4', 'blickhoger', 'variant', 'Blicken mot spelarna till höger', 120000],
  ['idle-bortvalda/blickhogerb.mp4', 'blickhogerb', 'variant', 'Blicken mot spelarna till höger', 120000],
];
const vila = { schemaVersion: 1, dealer: PREFIX, note: 'Astrid (astrid-6): grundloop vantahuvudb (Emils val); varianterna glesas ut så att grundloopen dominerar.', base: [], variants: [] };
const behaviours = [];
for (const [src, name, role, description, every] of IDLE) {
  const file = `${PREFIX}_vila_${name}_01.mp4`, m = await place(path.join(BJ, src), `vila/${file}`), variant = role === 'variant';
  clips.push({ file, folder: 'vila', slotId: 'idle.ready/', eventId: 'idle.ready', situation: '', kind: 'idle', startPose: 'VILA', endPose: 'VILA',
    ...(variant ? { behaviour: true } : {}), source: `astrid2-blackjack/${src}`, ...m, fps: 24, hasAudio: false, role: variant ? 'variant' : 'standard' });
  if (variant) {
    behaviours.push(`vila/${file}`);
    vila.variants.push({ file, description, use: 'automatic', automatic: { averageEveryMs: every, jitterMs: Math.round(every / 3), cooldownMs: Math.round(every / 2), maxPerMinute: 1 } });
  } else vila.base.push({ file, weight: 100 });
}

// ---------- tyst gest i de tio talfacken: huvud.mp4 (lutar huvudet, VILA→VILA). Astrids repliker (en, pt, ko) binds inte. ----------
const gestFile = `${PREFIX}_gest_huvud_01.mp4`, g = await place(path.join(BJ, 'idle/huvud.mp4'), `gest/${gestFile}`);
const gesture = { file: gestFile, ...g, fps: 24, hasAudio: false, kind: 'speech', silentGesture: true, entryPose: 'VILA', exitPose: 'VILA', role: 'standard', source: 'astrid2-blackjack/idle/huvud.mp4' };
const SPEECH = [['speak.other', 'blackjack'], ['speak.other', 'dealerblackjack'], ['speak.other', 'dealerbust'], ['speak.double', 'double'], ['speak.goodluck', 'goodluck'],
  ['speak.insurance', 'insurance'], ['speak.other', 'lose'], ['speak.other', 'placebets'], ['speak.other', 'push'], ['speak.other', 'win']];
const speechSlots = SPEECH.map(([eventId, situation]) => ({ slotId: `${eventId}/${situation}`, eventId, situation, lineId: situation, file: gestFile, sha256: g.sha256,
  classification: { label: gestFile, notes: 'Tyst gest (lutar huvudet), platshållare: Astrids inspelade repliker är på en, pt och ko och binds inte.', dealerId: DEALER_ID,
    kind: 'speech', eventId, situation, role: 'standard', playback: 'once', silentGesture: true }, role: 'standard' }));

// ---------- landningarna: egen mätning (meta.json + bankens rutor per tagning) ----------
const positions = Object.fromEntries(['1', '2', '3', '4', '5', '6', '7', 'dealer'].map(k => [k, { cx: meta.centre[k][0], cy: meta.centre[k][1] }]));
const takes = {};
for (const c of clips.filter(row => row.takeKey)) {
  const t = BANK.takes.find(row => row.key === c.takeKey), key = `${t.target}:${t.variant || 'base'}`;
  takes[key] = { sha256: c.sha256, frames: c.frames, startPose: t.startPose, endPose: t.endPose, landFrame: t.landFrame, contactFrame: t.contactFrame, clearFrame: t.clearFrame };
}
const measurement = { card: { width: meta.card[0], height: meta.card[1] }, plane: { width: 1080, height: 1920, fps: 24 }, positions, takes };
const value = { schemaVersion: 1, kind: 'measured', ...structuredClone(measurement), measuredAt: MEASURED_AT };
const PROFILE_ID = `studio-${DEALER_ID}-${sha256(Buffer.from(canonicalStudioJson({ ...value, measuredAt: null }))).slice(0, 8)}`;
validateStudioFilmedProfile({ ...value, id: PROFILE_ID }, { dealerId: DEALER_ID });
const profile = expandStudioFilmedProfile({ ...value, id: PROFILE_ID }, { dealerId: DEALER_ID });

const klippkarta = { schemaVersion: 1, dealer: PREFIX, adminDealerId: DEALER_ID, profileId: PROFILE_ID, measuredAt: MEASURED_AT,
  notes: `Astrid 2.0 (kevin-staging 99d6447b7) som dealern ${DEALER_ID}: filmbanken Standard 2:s egna filer (${BANK.id}), egen mätning ${PROFILE_ID}. Ingen visuell acceptans.`,
  generatedAt: new Date().toISOString(), source: DESKTOP, counts: { clips: clips.length, behaviours: behaviours.length, speechSlots: speechSlots.length },
  vila: [vila.base[0].file], behaviours, clips, gesture, speechSlots };
const write = (rel, doc) => {
  const text = `${JSON.stringify(doc, null, 2)}\n`;
  fs.writeFileSync(path.join(STAGE, rel), text); fs.writeFileSync(path.join(PAKET, rel), text);
};
write('klippkarta.json', klippkarta);
write('vila.json', vila);
write('dealer_manifest.json', { tool: 'Astrid 2.0 råmaterial 2026-11-06 (miljö v6)', dealer: PREFIX, adminDealerId: DEALER_ID });
write('admin_export/filmed_measurement.json', measurement);
write('admin_export/filmed_profile.json', profile);
console.log(`Leverans: ${STAGE} (JSON även i ${PAKET})`);
console.log(`  ${clips.filter(c => c.kind === 'action').length} utdelningsklipp (= bankens ${BANK.takes.length} tagningar byte för byte), ${clips.filter(c => c.kind === 'transition').length} skoövergångar,`
  + ` ${clips.filter(c => c.kind === 'idle').length} vilor (1 grundloop), 1 gest i ${speechSlots.length} talfack, egen mätning ${PROFILE_ID} (${Object.keys(takes).length} tagningar, positioner ur meta.json)`);
