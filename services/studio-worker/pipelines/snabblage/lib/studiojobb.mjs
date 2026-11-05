// Betalda jobb genom videostudions egna recept (bakgrund, stol, bakgrundsloop): samma payload, passning (1920×1088 →
// 1920×1080), maskning och V3-manifest som omgång 9 (36-nordisk-bakgrund/skript/send.mjs, 39-nordisk-miljo/skript/loopar.mjs).
// Studions arbetsyta (referenser, runway-journal, resultat) är ny-dealer/<namn>/snabblage/arbetsyta, så inget skrivs i repot.
// Regler som i jobb.mjs: ett POST per jobb, bara från status "planned"; okänt utfall skickas aldrig om.
import { existsSync } from 'node:fs';
import { copyFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { copyInto, ensureDir, layout, readJson, writeJson } from './util.mjs';
import { jobbDir, jobbStatus } from './jobb.mjs';

const PRECHECK = ['submit_reference_changed', 'job_busy', 'submit_changed', 'runway_key_missing', 'submit_sha_mismatch', 'submit_locked', 'submit_unconfirmed', 'submit_parallel_limit'];
let cached = null;

export async function studio(ctx) {
  if (cached?.ctx === ctx) return cached.studio;
  const app = ctx.roots.studioApp;
  const mod = await import(pathToFileURL(join(app, 'lib', 'runway', 'jobs.mjs')).href);
  const workspace = await ensureDir(layout(ctx).arbetsyta);
  const st = mod.createRunwayStudio({ root: app, workspace, tools: { ffmpeg: ctx.tools.ffmpeg, ffprobe: ctx.tools.ffprobe },
    keyProvider: () => { try { return { key: ctx.runway.keyProvider(), source: 'snabblage' }; } catch { return { key: null, source: null }; } } });
  cached = { ctx, studio: st };
  return st;
}
/** Lägger en referensfil i arbetsytans media (refs/snabblage/<namn>) och returnerar sökvägen studion vill ha. */
export async function ref(ctx, file, name = basename(file)) {
  const dest = join(layout(ctx).arbetsyta, 'media', 'refs', 'snabblage', name);
  if (!existsSync(dest)) await copyInto(file, dest);
  return `refs/snabblage/${name}`;
}

/** Planerar en gång per jobb-id (studion ger nya jobb-id vid varje plan, så planen sparas och återanvänds). */
export async function planeraStudiojobb(ctx, { id, steg, input, credits, text }) {
  const dir = await ensureDir(jobbDir(ctx, id)), prior = await jobbStatus(ctx, id);
  if (prior.status !== 'saknas') {
    const old = await readJson(join(dir, 'plan.json'), {});
    if (JSON.stringify(old.input) === JSON.stringify(input)) return prior;
    if (prior.status !== 'planned') throw new Error(`${id}: payloaden har ändrats efter skick (status ${prior.status}); planera ett nytt jobb-id i stället`);
    ctx.log(`${id}: planen har ändrats; planerar om (det gamla studiojobbet ${prior.studioJobId} skickas aldrig)`);
  }
  const st = await studio(ctx);
  const planned = await st.plan(input);
  if (planned.estimate?.credits !== credits) throw new Error(`${id}: studions pris ${planned.estimate?.credits} credits, planen räknar med ${credits}; stoppar`);
  await writeJson(join(dir, 'plan.json'), { id, steg, input, studioJobId: planned.jobId, requestSha256: planned.requestSha256, estimate: planned.estimate, text });
  const status = { status: 'planned', kind: 'studio', studioJobId: planned.jobId, requestSha256: planned.requestSha256, credits: { ovre: credits, forvantat: credits }, planeradAt: new Date().toISOString() };
  await writeJson(join(dir, 'status.json'), status);
  return status;
}

export async function korStudiojobb(ctx, id, { maxMinutes = 20 } = {}) {
  const dir = jobbDir(ctx, id); let status = await jobbStatus(ctx, id);
  const plan = await readJson(join(dir, 'plan.json'));
  const st = await studio(ctx);
  if (status.status === 'planned') {
    if (!ctx.send) throw new Error(`${id}: betalt jobb, kör med --send (eller --kör)`);
    const before = await st.get(status.studioJobId, { poll: false });
    if (before.requestSha256 !== status.requestSha256) throw new Error(`${id}: studions request.json har ändrats (sha)`);
    if (before.estimate?.credits !== status.credits.ovre) throw new Error(`${id}: priset i payloaden är ${before.estimate?.credits}, planen ${status.credits.ovre}`);
    await writeJson(join(dir, 'status.json'), { ...status, status: 'sending', sendingAt: new Date().toISOString() });
    await ctx.journal.plan({ steg: plan.steg, jobb: id, modell: before.model, endpoint: before.endpoint, planerat: status.credits.ovre, forvantat: status.credits.forvantat, text: `${plan.text ?? ''} (studiojobb ${status.studioJobId})` });
    let result;
    try { result = await st.submit(status.studioJobId, { confirm: true, requestSha256: status.requestSha256 }); }
    catch (error) {
      const pre = PRECHECK.includes(error?.code);
      status = { ...status, status: pre ? 'planned' : 'unknown', fel: { code: error?.code ?? null, message: String(error?.message ?? error).slice(0, 400) } };
      await writeJson(join(dir, 'status.json'), status);
      await ctx.journal.betalt({ steg: plan.steg, jobb: id, modell: before.model, planerat: status.credits.ovre, utfall: pre ? 'EJ SKICKAT' : 'OKÄNT UTFALL (räknas som betalt, skickas inte om)', fel: status.fel });
      if (pre) throw new Error(`${id}: inte skickat (${error?.code})`);
      return status;
    }
    if (result.status !== 'submitted') {
      const unknown = result.status === 'unknown';
      status = { ...status, status: unknown ? 'unknown' : 'rejected', fel: result.submit?.error ?? null };
      await writeJson(join(dir, 'status.json'), status);
      await ctx.journal.betalt({ steg: plan.steg, jobb: id, modell: before.model, planerat: status.credits.ovre, utfall: unknown ? 'OKÄNT UTFALL (räknas som betalt, skickas inte om)' : 'AVVISAD (inget debiterat)', fel: status.fel });
      return status;
    }
    status = { ...status, status: 'submitted', taskId: result.submit?.taskId ?? null, submittedAt: new Date().toISOString() };
    await writeJson(join(dir, 'status.json'), status);
  }
  if (status.status !== 'submitted') return status;
  const deadline = Date.now() + maxMinutes * 60_000; let view;
  for (;;) {
    view = await st.get(status.studioJobId);
    if (['done', 'failed', 'cancelled'].includes(view.status) || Date.now() > deadline) break;
    await new Promise(r => setTimeout(r, 6000));
  }
  if (!['done', 'failed', 'cancelled'].includes(view.status)) { ctx.log(`${id}: väntar fortfarande (${view.status}); kör --poll senare`); return status; }
  const credits = Number.isFinite(view.task?.credits) ? view.task.credits : null;
  status = { ...status, status: view.status, taskId: view.submit?.taskId ?? status.taskId, credits, result: view.result ?? null, doneAt: new Date().toISOString() };
  // Studions resultatfil (passad/maskad) och manifestet kopieras till jobbmappen.
  const jd = join(layout(ctx).arbetsyta, 'runway', `${status.studioJobId.slice(0, 4)}-${status.studioJobId.slice(4, 6)}-${status.studioJobId.slice(6, 8)}`, status.studioJobId);
  for (const f of ['request.json', 'submit.json', 'task.json', 'download.json', 'manifest.v3.json', 'output.png', 'output.fit.png', 'output.masked.png', 'output.mp4']) if (existsSync(join(jd, f))) await copyFile(join(jd, f), join(dir, f));
  if (view.result?.path) { const media = join(layout(ctx).arbetsyta, 'media', view.result.path); if (existsSync(media)) { status.resultFile = join(dir, `resultat-${basename(media)}`); await copyFile(media, status.resultFile); } }
  await writeJson(join(dir, 'status.json'), status);
  await ctx.journal.betalt({ steg: plan.steg, jobb: id, modell: view.model, planerat: status.credits.ovre, faktiskt: credits, taskId: status.taskId,
    utfall: view.status === 'done' ? 'BETALT' : `BETALT? (${view.status}: ${view.task?.failure ?? ''})`, fil: status.resultFile ?? null });
  return status;
}
