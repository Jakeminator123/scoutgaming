// Steg 5: dealern. Dealer Factory v1.7.0 (Python, venv) gör referensbilden och de fem aleph2-blocken på PAOW-banken
// (38 klipp + filmad profil), sedan efterarbetet som Vera/Orbit (golvfix, -bf 0, Admin-export, verify-admin-import).
// Därefter tre saker utanför fabriken, direkt mot Runway (jobb.mjs):
//   - standardvilan ur Kevins paow_andas.mp4 (bara andas, vila-matning.md) med aleph2 och dealerns referensbild,
//   - beteendevarianterna (blinkar, kliar-huvud) och den tysta gesten med wan3, första = sista ruta = VILA,
//   - fabrikens vila (fingrar, rör händerna) blir varianten ror-handerna (gratis).
// Varje delsteg är idempotent och har sin status i 05-dealer/delsteg.json. Fabriken anropas som underprocess med
// RUNWAY_API_KEY i miljön (aldrig som argument) och RUNWAY_API_KEY_DESKTOP tom, så att fabrikens .env aldrig används.
import { existsSync, readdirSync } from 'node:fs';
import { cp, readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { decode, dealerklipp, probe, rorelse, siluett } from './matning.mjs';
import { aleph2, BLOCK, PRIS } from './kostnad.mjs';
import { felText, hamtaJobb, jobbStatus, planeraJobb, skickaJobb } from './jobb.mjs';
import { skrivV3 } from './v3.mjs';
import { copyInto, ensureDir, layout, r3, readJson, run, setStep, sha256File, writeJson } from './util.mjs';

const VILA_PROMPT = 'Replace only the dealer with the exact fictional dealer shown in the keyframe image, and keep that identity, face, hair, clothing and accessories identical in every frame. '
  + 'Preserve the original calm breathing motion exactly: only the chest rises and falls gently, both hands rest completely still on the table edge, the head stays still. '
  + 'Keep the table, card shoe, bright green chroma-key background, fixed camera and portrait framing exactly. Do not add speech, gestures, blinking sequences, cards, chips, text or logos.';
const BETEENDE = {
  blinkar: { prompt: 'the dealer sits still with both hands resting on the table edge and blinks naturally twice, otherwise completely still, locked camera, plain bright green background', beskrivning: 'Blinkar lugnt' },
  'kliar-huvud': { prompt: 'the dealer lifts the right hand, briefly scratches the side of the head, and returns the hand to exactly the resting pose on the table edge, locked camera, plain bright green background', beskrivning: 'Kliar sig i huvudet' },
  blick: { prompt: 'the dealer glances to the side and back with a calm expression, both hands resting still on the table edge, locked camera, plain bright green background', beskrivning: 'Blickar åt sidan och tillbaka' },
  gest: { prompt: 'the dealer lifts the right hand and points at their own mouth with the index finger, then returns the hand to exactly the resting pose on the table edge, locked camera, plain bright green background', beskrivning: 'Tyst gest: pekar på munnen' },
};
const SCHEMA = { 'ror-handerna': [45000, 15000, 30000, 1, 'Lyfter händerna lätt från bordet'], blinkar: [30000, 10000, 20000, 2], 'kliar-huvud': [90000, 30000, 60000, 1], blick: [45000, 15000, 30000, 1] };

export const PAOW_ANDAS_SHA = 'f5aa88aae58367702d644c401148e6ffdb9dad481f548d00c1321a45f2795581';   // Kevins PAOW v2/andas.mp4, 39 rutor, 912 188 byte
const sub = async (ctx, patch) => { const f = join(layout(ctx).dealerSteg, 'delsteg.json'); const all = await readJson(f, {}); Object.assign(all, patch); await writeJson(f, all); return all; };
const subState = async ctx => readJson(join(layout(ctx).dealerSteg, 'delsteg.json'), {});

function df(ctx) {
  const root = ctx.roots.dealerFactory;
  const py = ctx.tools.dealerFactoryPython ?? ctx.tools.python;
  const env = () => ({ RUNWAY_API_KEY: ctx.runway.keyProvider(), RUNWAY_API_KEY_DESKTOP: '', PYTHONIOENCODING: 'utf-8' });
  return {
    root, out: join(root, 'dealer_outputs', ctx.namn),
    cli: (args, { paid = false } = {}) => run(py, ['cli.py', ...args], { cwd: root, env: paid ? env() : { RUNWAY_API_KEY: '', RUNWAY_API_KEY_DESKTOP: '', PYTHONIOENCODING: 'utf-8' }, log: ctx.log }),
    script: (file, args) => run(py, [file, ...args], { cwd: root, env: { PYTHONIOENCODING: 'utf-8' }, log: ctx.log }),
    state: () => readJson(join(root, 'dealer_outputs', ctx.namn, 'state.json'), null),
  };
}

/** Nyckelprov på referensbilden (Vera-lärdomen): torson opak och bakgrunden bortnycklad med standardnyckeln. */
export async function nyckelprov(ctx, png) {
  const img = await decode(ctx, png, { width: 1080, height: 1920 });
  const m = siluett(img);
  const frac = ([x0, y0, x1, y1], v) => { let s = 0, n = 0; for (let y = y0; y < y1; y += 2) for (let x = x0; x < x1; x += 2) { s += m[y * 1080 + x] === v ? 1 : 0; n++; } return s / n; };
  const torso = frac([440, 460, 640, 700], 1), bakgrund = (frac([20, 300, 240, 700], 0) + frac([860, 100, 1060, 600], 0)) / 2;
  return { torsoOpakPct: r3(torso * 100), bakgrundBortPct: r3(bakgrund * 100), godkand: torso >= 0.95 && bakgrund >= 0.98, krav: 'torso ≥ 95 % opak (x 440–640, y 460–700), bakgrund ≥ 98 % bortnycklad (x 20–240 och 860–1060)' };
}

/** Kroppens mått i VILA (som studions dealerfiler): översta/nedersta icke-gröna rad i x < 756, y < 1400. */
export async function kroppsmatt(ctx, png) {
  const img = await decode(ctx, png, { width: 1080, height: 1920 }), m = siluett(img);
  let crown = null, hand = null;
  for (let y = 0; y < 1400; y++) { let c = 0; for (let x = 0; x < 756; x++) c += m[y * 1080 + x]; if (c >= 3) { if (crown === null) crown = y; hand = y; } }
  let x0 = 1080, x1 = 0; const row = crown + 60; for (let x = 0; x < 756; x++) if (m[row * 1080 + x]) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); }
  const cx = Math.round((x0 + x1) / 2);
  return { crownY: crown, handY: hand, waistY: hand - 100, cropHeight: hand + 75, huvudMittX: cx,
    regioner: { ogon: [cx - 90, crown + 85, cx + 90, crown + 160], huvud: [cx - 220, Math.max(0, crown - 40), cx + 220, crown + 260], mun: [cx - 160, crown + 120, cx + 160, crown + 340], hander: [286, hand - 160, 769, hand + 40] } };
}

/** wan3 30 fps (150 rutor) → 24 fps 120 rutor med första och sista rutan kvar, 1080×1920, H.264 yuv420p, -bf 0, utan ljud. */
async function till24(ctx, raw, out, { frames = 120 } = {}) {
  const fsp = await import('node:fs/promises');
  const tmp = await ensureDir(`${out}.rutor`);
  await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', raw, '-vf', 'scale=1080:1920:flags=lanczos,setsar=1', join(tmp, 'r%04d.png')]);
  const all = readdirSync(tmp).filter(f => /^r\d{4}\.png$/.test(f)).sort();
  for (let i = 0; i < frames; i++) await fsp.copyFile(join(tmp, all[Math.round(i * (all.length - 1) / (frames - 1))]), join(tmp, `s${String(i + 1).padStart(4, '0')}.png`));
  await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-framerate', '24', '-i', join(tmp, 's%04d.png'), '-frames:v', String(frames),
    '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-bf', '0', '-an', '-movflags', '+faststart', out]);
  await fsp.rm(tmp, { recursive: true, force: true });
  return out;
}

/** Klipper rutorna [a, b) ur en video till ett nytt klipp (24 fps, -bf 0, crf 16). */
async function klipp(ctx, src, out, a, n) {
  await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-i', src, '-vf', `select=between(n\\,${a}\\,${a + n - 1}),setpts=N/24/TB,scale=1080:1920:flags=lanczos,setsar=1`,
    '-frames:v', String(n), '-r', '24', '-c:v', 'libx264', '-crf', '16', '-preset', 'medium', '-pix_fmt', 'yuv420p', '-bf', '0', '-an', '-movflags', '+faststart', out]);
  return out;
}

export async function dealer(ctx, { plan }) {
  const L = layout(ctx), F = df(ctx), n = ctx.namn, ind = plan.indata;
  await ensureDir(L.dealerSteg);
  let st = await subState(ctx);
  const portratt = join(L.portratt, existsSync(join(L.portratt, 'portratt.png')) ? 'portratt.png' : 'portratt.jpg');
  if (!existsSync(portratt)) throw new Error('dealer: porträttet saknas (kör steg 1 först)');

  // a. Referensbild (betald, ~6–8 cr). Fabriken beställer ALLTID en ny bild vid "keyframe", så den körs bara en gång.
  let s = await F.state();
  if (!s?.keyframe?.sha256) {
    if (s?.keyframe?.taskId || st.referensbild?.status === 'sending') throw new Error(`dealer: referensbilden har ett skickat jobb (${s?.keyframe?.taskId ?? 'okänt task-id'}) utan fil. Kontrollera Runway-portalen; hämta bilden och kör "python cli.py split --name ${n} --keyframe <bild>" i Dealer Factory. Ingen ny beställning görs automatiskt.`);
    if (!ctx.send) { ctx.log('dealer: referensbilden är planerad (inget skickat). Kör med --send.'); return setStep(ctx, 'dealer', { status: 'planerad' }); }
    await sub(ctx, { referensbild: { status: 'sending', at: new Date().toISOString() } });
    await ctx.journal.plan({ steg: 'dealer', jobb: 'dealer-referensbild', modell: 'gpt_image_2_5_flare', endpoint: '/v1/text_to_image (Dealer Factory)', planerat: PRIS.gpt_image_2_5_flare.credits, forvantat: PRIS.gpt_image_2_5_flare.forvantat, text: `cli.py keyframe --identity ${basename(portratt)}` });
    const desc = `Dress the person as a calm professional blackjack dealer in a ${plan.tolkning.dealer.klader}.`;
    try { await F.cli(['keyframe', '--name', n, '--identity', portratt, '--description', desc, '--yes'], { paid: true }); }
    catch (error) { s = await F.state(); await sub(ctx, { referensbild: { status: s?.keyframe?.taskId ? 'submitted' : 'unknown', fel: error.message.slice(0, 400) } }); await ctx.journal.betalt({ steg: 'dealer', jobb: 'dealer-referensbild', modell: 'gpt_image_2_5_flare', planerat: 8, utfall: 'OKÄNT UTFALL (fabriken avbröt; skickas inte om)', taskId: s?.keyframe?.taskId ?? null }); throw error; }
    s = await F.state();
    await sub(ctx, { referensbild: { status: 'done', taskId: s.keyframe.taskId, credits: s.keyframe.credits, sha256: s.keyframe.sha256 } });
    await ctx.journal.betalt({ steg: 'dealer', jobb: 'dealer-referensbild', modell: 'gpt_image_2_5_flare', planerat: 8, faktiskt: s.keyframe.credits, taskId: s.keyframe.taskId, utfall: 'BETALT', fil: s.keyframe.file });
  }
  const keyframe = join(F.out, 'generated', 'dealer_keyframe.png');

  // b. Nyckelprov före blocken (gratis). Underkänt = stopp, ingen ny bild beställs automatiskt.
  st = await subState(ctx);
  if (!st.nyckelprov || st.nyckelprov.sha256 !== s.keyframe.sha256) {
    const prov = { ...(await nyckelprov(ctx, keyframe)), sha256: s.keyframe.sha256 };
    await sub(ctx, { nyckelprov: prov });
    if (!prov.godkand) { ctx.log(`dealer: nyckelprovet underkänt (${JSON.stringify(prov)}); inga block beställs.`); return setStep(ctx, 'dealer', { status: 'stoppad', note: 'nyckelprov underkänt', prov }); }
  } else if (!st.nyckelprov.godkand && !ctx.tvinga?.includes('nyckelprov')) return setStep(ctx, 'dealer', { status: 'stoppad', note: 'nyckelprov underkänt (--tvinga nyckelprov för att ändå köra)' });

  // c. Fem block (betalt, ~1 036–1 122 cr). Fabriken återupptar väntande jobb ur state.json utan ny debitering.
  s = await F.state();
  const blocks = s.blocks ?? {};
  const kfSha = s.keyframe.sha256;
  const stale = Object.entries(blocks).filter(([, b]) => b.keyframeSha256 && b.keyframeSha256 !== kfSha).map(([k]) => k);
  if (stale.length && !ctx.tvinga?.includes('block')) throw new Error(`dealer: blocken ${stale.join(', ')} är gjorda med en annan referensbild och skulle köras om (dyrt). Stoppar; --tvinga block för att tillåta.`);
  const klara = b => blocks[b]?.status === 'SUCCEEDED' && blocks[b]?.keyframeSha256 === kfSha && existsSync(join(F.out, 'generated', 'blocks', `${b}.mp4`));
  const kvar = BLOCK.filter(b => !klara(b.block));
  if (kvar.length) {
    const utanTask = kvar.filter(b => !blocks[b.block]?.taskId).map(b => b.block);
    if (st.block?.status === 'sending' && utanTask.length && !ctx.tvinga?.includes('df-omstart')) throw new Error(`dealer: en tidigare fabrikskörning avbröts och ${utanTask.join(', ')} saknar task-id. Kontrollera Runway-portalen innan något skickas igen (--tvinga df-omstart).`);
    if (!ctx.send) { ctx.log(`dealer: ${kvar.length} block väntar (inget skickat). Kör med --send.`); return setStep(ctx, 'dealer', { status: 'planerad' }); }
    for (const b of kvar.filter(x => !blocks[x.block]?.taskId)) await ctx.journal.plan({ steg: 'dealer', jobb: `dealer-${b.block}`, modell: 'aleph2', endpoint: '/v1/video_to_video (Dealer Factory)', planerat: b.ovre, forvantat: b.forvantat, text: 'cli.py generate' });
    await sub(ctx, { block: { status: 'sending', utanTask, at: new Date().toISOString() } });
    try { await F.cli(['generate', '--name', n, '--yes'], { paid: true }); }
    catch (error) {
      const after = (await F.state()).blocks ?? {};
      for (const b of utanTask) if (!after[b]?.taskId) await ctx.journal.betalt({ steg: 'dealer', jobb: `dealer-${b}`, modell: 'aleph2', planerat: BLOCK.find(x => x.block === b).ovre, utfall: 'OKÄNT UTFALL (fabriken avbröt utan task-id; skickas inte om automatiskt)' });
      throw error;
    }
    const after = (await F.state()).blocks;
    for (const b of kvar) await ctx.journal.betalt({ steg: 'dealer', jobb: `dealer-${b.block}`, modell: 'aleph2', planerat: b.ovre, faktiskt: after[b.block]?.credits ?? null, taskId: after[b.block]?.taskId ?? null, utfall: after[b.block]?.status === 'SUCCEEDED' ? 'BETALT' : `BETALT? (${after[b.block]?.status})` });
    await sub(ctx, { block: { status: 'done', at: new Date().toISOString() } });
  }

  // d–g. Efterarbete (gratis), en gång per blockuppsättning.
  st = await subState(ctx);
  const blockSig = BLOCK.map(b => sha256File(join(F.out, 'generated', 'blocks', `${b.block}.mp4`)).slice(0, 12)).join(',');
  if (st.efterarbete?.blockSig !== blockSig) {
    const nyD = join(ctx.roots.nyDealer);
    const skr = { scanKey: join(nyD, 'robot', 'skript', 'scan_key.py'), patchFloor: join(nyD, 'vera-stopp2', 'patch_floor.py'), timing: join(nyD, 'robot', 'skript', 'timing_check.mjs'),
      reencode: join(nyD, 'robot', 'skript', 'reencode_bf0.py'), exportAdmin: join(nyD, 'robot', 'skript', 'export_admin.py'), verify: join(nyD, 'robot', 'skript', 'verify-admin-import.scratch.mjs') };
    const golv = {};
    for (const b of BLOCK) {
      const file = join(F.out, 'generated', 'blocks', `${b.block}.mp4`);
      const { stdout } = await run(ctx.tools.python, ['-I', skr.scanKey, ctx.tools.ffmpeg, file], { env: { SCAN_Y: '1450' } });
      golv[b.block] = Number((/kvar max ([\d.]+) %/.exec(stdout) ?? [])[1] ?? NaN);
    }
    const lagas = Object.entries(golv).filter(([, v]) => !(v <= 0.5)).map(([k]) => k);
    if (lagas.length) {
      const orig = await ensureDir(join(L.dealerSteg, 'original_fore_golvfix'));
      for (const b of lagas) {
        const file = join(F.out, 'generated', 'blocks', `${b}.mp4`);
        if (!existsSync(join(orig, `${b}.mp4`))) await copyInto(file, join(orig, `${b}.mp4`));
        await run(ctx.tools.python, ['-I', skr.patchFloor, ctx.tools.ffmpeg, join(orig, `${b}.mp4`), join(ctx.roots.bank, 'motion_blocks', `${b}.mp4`), file, '1450'], { log: ctx.log });
      }
      await F.cli(['split', '--name', n]);
    }
    // MP4-läsaren (repots inspectMp4Timing) och omkodning utan B-rutor för underkända klipp.
    const tc = await run('node', [skr.timing, ctx.roots.repo, join(F.out, 'generated', 'assets')], { allowFail: true });
    const fel = [...tc.stdout.matchAll(/^FEL (\S+)\.mp4:/gm)].map(m => m[1].replace(new RegExp(`^${n}_`), ''));
    if (fel.length) await F.script(skr.reencode, [n, ...fel]);
    await F.script(skr.exportAdmin, [n, ind.adminId]);
    const ver = await run('node', [skr.verify, ctx.roots.repo, F.out, ind.adminId], { allowFail: true });
    const verifyOk = ver.code === 0 && !/^FEL /m.test(ver.stdout + ver.stderr);
    await sub(ctx, { efterarbete: { blockSig, golv, golvLagade: lagas, bf0: fel, verifyAdminImport: verifyOk ? 'OK' : 'FEL', verifyUtdrag: (ver.stdout + ver.stderr).slice(-1200), at: new Date().toISOString() } });
    if (!verifyOk) { ctx.log('dealer: verify-admin-import underkände exporten; se 05-dealer/delsteg.json'); return setStep(ctx, 'dealer', { status: 'stoppad', note: 'verify-admin-import FEL' }); }
    // Leveransen i Orbit-format: hela verktygsmappen till ny-dealer/<namn>/.
    for (const d of ['admin_export', 'generated', 'qa']) if (existsSync(join(F.out, d))) await cp(join(F.out, d), join(L.dealer, d), { recursive: true, force: true });
    for (const f of ['state.json', 'dealer_manifest.json']) if (existsSync(join(F.out, f))) await copyInto(join(F.out, f), join(L.dealer, f));
    await copyInto(join(L.dealer, 'admin_export', 'filmed_profile.json'), join(L.dealer, 'filmed_profile.json'));
  }

  const vila = join(L.dealer, 'generated', 'pose', `${n}_vila.png`);
  const kropp = await kroppsmatt(ctx, vila);
  await sub(ctx, { kropp });
  await ensureDir(join(L.dealer, 'vila')); await ensureDir(join(L.dealer, 'gest'));

  // h. Fabrikens vila (rör händerna) blir varianten ror-handerna (gratis).
  const ror = join(L.dealer, 'vila', `${n}_vila_ror-handerna_01.mp4`);
  if (!existsSync(ror)) { await copyInto(join(L.dealer, 'admin_export', 'klipp', `${n}_idle.mp4`), ror); await skrivV3(ctx, { kind: 'dealer-video', file: ror, recipeId: 'dealer-factory-split', sourceSha256: sha256File(vila), requireSilent: true }); }

  // i. Standardvilan ur paow_andas (betald, aleph2).
  const cyk = ind.vilaCykler, andasSrc = ctx.roots.paowAndas;
  if (!andasSrc || !existsSync(andasSrc) || sha256File(andasSrc) !== PAOW_ANDAS_SHA) throw new Error(`dealer: paow_andas.mp4 saknas eller har fel sha256 (${andasSrc}); väntat ${PAOW_ANDAS_SHA}`);
  const kalla = join(L.dealerSteg, `paow_andas_x${cyk}.mp4`);
  if (!existsSync(kalla)) {
    const tmp = join(L.dealerSteg, 'andas-lista.txt');
    await (await import('node:fs/promises')).writeFile(tmp, Array.from({ length: cyk }, () => `file '${andasSrc.replace(/\\/g, '/')}'`).join('\n') + '\n');
    await run(ctx.tools.ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', tmp, '-c:v', 'libx264', '-crf', '10', '-preset', 'slow', '-pix_fmt', 'yuv420p', '-bf', '0', '-an', '-r', '24', kalla]);
  }
  const andasSec = (await probe(ctx, kalla)).frames / 24;
  await planeraJobb(ctx, { id: 'dealer-vila-andas', steg: 'dealer', endpoint: '/v1/video_to_video', model: 'aleph2', credits: aleph2(andasSec), text: `standardvila ur paow_andas × ${cyk}`,
    refs: { video: kalla, keyframe }, body: { model: 'aleph2', videoUri: { $ref: 'video' }, promptText: VILA_PROMPT, keyframes: [{ uri: { $ref: 'keyframe' }, seconds: 0 }], outputFormat: 'mp4', seed: 4242 } });

  // j. Beteenden och gest (betalda, wan3 auto_1080p, första = sista = VILA).
  const typer = [...ind.beteenden, ...(ind.gest ? ['gest'] : [])];
  const bokst = Array.from({ length: ind.kandidater.beteende }, (_, i) => String.fromCharCode(97 + i));
  for (const typ of typer) for (const c of bokst) {
    await planeraJobb(ctx, { id: `dealer-${typ}-${c}`, steg: 'dealer', endpoint: '/v1/image_to_video', model: 'wan3', credits: { ovre: 100, forvantat: 100 }, text: `${typ} kandidat ${c}`,
      refs: { vila }, body: { model: 'wan3', promptText: BETEENDE[typ].prompt, ratio: 'auto_1080p', duration: 5, audio: false, promptImage: [{ uri: { $ref: 'vila' }, position: 'first' }, { uri: { $ref: 'vila' }, position: 'last' }] } });
  }
  if (!ctx.send) { ctx.log('dealer: vila, beteenden och gest är planerade (inget skickat). Kör med --send.'); return setStep(ctx, 'dealer', { status: 'delvis', note: 'fabriken klar; vila/beteenden planerade' }); }
  // En kandidat är uppgiven när den inte kan bli klar av en ny körning: Runway avvisade den två gånger (4xx, inget
  // debiterat), eller jobbet misslyckades eller avbröts hos Runway (skickas aldrig om). Okänt utfall är inte uppgivet.
  const uppgiven = j => ['failed', 'cancelled'].includes(j.status) || (j.status === 'rejected' && (j.avvisningar ?? 0) >= 2);
  const kor = async id => { let j = await jobbStatus(ctx, id); if (j.status === 'planned') j = await skickaJobb(ctx, id); if (['submitted', 'sending'].includes(j.status) && j.taskId) j = await hamtaJobb(ctx, id); return j; };

  // Vilan: bästa cykeln (lägst söm bland dem där händerna står still).
  const andasStd = join(L.dealer, 'vila', `${n}_vila_andning_01.mp4`);
  const va = await kor('dealer-vila-andas');
  if (va.status === 'done' && !existsSync(andasStd)) {
    const rader = [];
    for (let i = 0; i < cyk; i++) {
      const cand = await klipp(ctx, va.output, join(L.dealerSteg, `andas-cykel-${i + 1}.mp4`), i * 39, 39);
      const m = await dealerklipp(ctx, cand, vila, { regions: { hander: kropp.regioner.hander } });
      const r = await rorelse(ctx, cand, { crop: [kropp.regioner.hander[0], kropp.regioner.hander[1], kropp.regioner.hander[2] - kropp.regioner.hander[0], kropp.regioner.hander[3] - kropp.regioner.hander[1]] });
      rader.push({ cykel: i + 1, fil: cand, sömMad: r.seam, handLumaMaxPct: r3(r.motion / 2.55), handSiluettPct: m.siluettAndringPct.hander, golvMaxPct: m.golvMaxPct, iouForsta: m.iouForstaVila });
    }
    const ok = rader.filter(r => r.handSiluettPct < 1 && r.handLumaMaxPct < 1.5 && r.golvMaxPct <= 0.5);
    const vald = [...(ok.length ? ok : rader)].sort((a, b) => a.sömMad - b.sömMad)[0];
    await copyInto(vald.fil, andasStd);
    await skrivV3(ctx, { kind: 'dealer-video', file: andasStd, recipeId: 'dealer-clip-v2v', sourceSha256: sha256File(kalla), requireSilent: true });
    await sub(ctx, { vila: { rader, vald: vald.cykel, bara_andas: ok.includes(vald), regel: 'händernas siluettändring < 1 %, luma < 1,5 %, golv ≤ 0,5 %; lägst söm vinner (vila-matning.md)' } });
  }

  // Beteenden och gest: godkända (IoU ≥ 0,94 mot VILA i båda ändar, golv ≤ 0,5 %) med mest rörelse i målregionen.
  const region = { blinkar: 'ogon', 'kliar-huvud': 'huvud', blick: 'huvud', gest: 'mun' };
  const resultat = {};
  for (const typ of typer) {
    const ut = typ === 'gest' ? join(L.dealer, 'gest', `${n}_gest_mun_01.mp4`) : join(L.dealer, 'vila', `${n}_vila_${typ}_01.mp4`);
    if (existsSync(ut)) continue;
    const rader = [];
    for (const c of bokst) {
      const j = await kor(`dealer-${typ}-${c}`);
      if (j.status !== 'done') {
        const svar = felText(j.senasteAvvisning ?? j.fel) || (j.failure ? String(j.failure).slice(0, 300) : '');
        rader.push({ kandidat: c, status: j.status, ...(j.avvisningar ? { avvisningar: j.avvisningar } : {}), ...(svar ? { svar } : {}), uppgiven: uppgiven(j) });
        continue;
      }
      const fil = await till24(ctx, j.output, join(L.dealerSteg, `${typ}-${c}.mp4`));
      const reg = kropp.regioner[region[typ]];
      const m = await dealerklipp(ctx, fil, vila, { regions: { [region[typ]]: reg } });
      const r = await rorelse(ctx, fil, { crop: [reg[0], reg[1], reg[2] - reg[0], reg[3] - reg[1]] });
      rader.push({ kandidat: c, fil, status: 'done', iouForsta: m.iouForstaVila, iouSista: m.iouSistaVila, golvMaxPct: m.golvMaxPct, regionLuma: r.motion, regionSiluettPct: m.siluettAndringPct[region[typ]] });
    }
    const klar = rader.filter(r => r.status === 'done');
    const ok = klar.filter(r => r.iouForsta >= 0.94 && r.iouSista >= 0.94 && r.golvMaxPct <= 0.5);
    const vald = [...(ok.length ? ok : klar)].sort((a, b) => b.regionLuma - a.regionLuma)[0];
    resultat[typ] = { rader, vald: vald?.kandidat ?? null, godkand: Boolean(vald && ok.includes(vald)), regel: 'IoU ≥ 0,94 mot VILA i första och sista rutan, golv ≤ 0,5 %; mest rörelse (luma) i målregionen vinner',
      ...(vald ? {} : { uppgiven: rader.length > 0 && rader.every(r => r.uppgiven) }) };
    if (!vald) continue;
    await copyInto(vald.fil, ut);
    await skrivV3(ctx, { kind: 'dealer-video', file: ut, recipeId: 'dealer-clip-i2v', sourceSha256: sha256File(vila), requireSilent: true });
  }
  await sub(ctx, { beteenden: { ...(st.beteenden ?? {}), ...resultat } });

  // vila.json (importens schema per variant).
  const varianter = [['ror-handerna', `${n}_vila_ror-handerna_01.mp4`], ...ind.beteenden.map(b => [b, `${n}_vila_${b}_01.mp4`])].filter(([, f]) => existsSync(join(L.dealer, 'vila', f)));
  await writeJson(join(L.dealer, 'vila.json'), { schemaVersion: 1, dealer: n,
    note: `Snabbläget: standardvilan är vila/${n}_vila_andning_01.mp4 (ur paow_andas, bara andas; klippkartans vila[0]) och står därför inte här. Varianterna nedan är role variant. Schemana följer robot/vila.json.`,
    variants: varianter.map(([b, file]) => { const [avg, jit, cool, max, text] = SCHEMA[b] ?? SCHEMA.blick; return { file, description: text ?? BETEENDE[b]?.beskrivning ?? b, use: 'automatic', automatic: { averageEveryMs: avg, jitterMs: jit, cooldownMs: cool, maxPerMinute: max } }; }) });
  // Klart = standardvilan och gesten finns (importen kräver båda: klippkartans vila[0] och talfacken). En beteendevariant
  // (blinkar, kliar-huvud) som inte gick att göra (alla kandidater avvisade två gånger, eller misslyckade hos Runway)
  // utelämnas med en rad om vad som saknas; importen tar dealern utan den (vila.json och klippkartan listar bara filer
  // som finns).
  const fil = t => (t === 'gest' ? join(L.dealer, 'gest', `${n}_gest_mun_01.mp4`) : join(L.dealer, 'vila', `${n}_vila_${t}_01.mp4`));
  const saknas = typer.filter(t => !existsSync(fil(t)));
  const utan = saknas.filter(t => t !== 'gest' && resultat[t]?.uppgiven);
  const varfor = t => resultat[t]?.rader?.find(r => r.svar)?.svar ?? resultat[t]?.rader?.map(r => `${r.kandidat}: ${r.status}`).join(', ') ?? 'ej körd';
  const klart = existsSync(andasStd) && saknas.every(t => utan.includes(t));
  const kroppMatt = { crownY: kropp.crownY, handY: kropp.handY, waistY: kropp.waistY };
  if (klart) {
    const rad = utan.length ? `dealern är klar utan ${utan.join(' och ')} (${utan.map(t => `${t}: ${varfor(t)}`).join('; ')})` : null;
    if (rad) ctx.log(`dealer: ${rad}`);
    return setStep(ctx, 'dealer', { status: 'klar', kropp: kroppMatt, utan, note: rad });
  }
  const vilaSvar = va.status === 'done' ? null : `vila: ${felText(va.senasteAvvisning ?? va.fel) || va.status}`;
  const note = [vilaSvar, ...saknas.filter(t => !utan.includes(t)).map(t => `${t}: ${varfor(t)}`)].filter(Boolean).join('; ');
  if (note) ctx.log(`dealer: saknas ${note}`);
  return setStep(ctx, 'dealer', { status: 'delvis', kropp: kroppMatt, utan, note: note || null });
}
export const _intern = { till24, klipp, readFile };
