// Steg 8: helscens-entré och -utgång (v46) med skript/entre-utgang: stills.mjs (studion måste köra scenen) → prep.py
// (tom scen + kortskon) → wan3 auto_1080p med första/sista ruta (jobb.mjs, samma regler som runway-i2v.mjs) →
// finish.py --measure-only per kandidat → auto-val → finish.py → write_v3_full.mjs. Klippen läggs i <namn>/scen/.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { hamtaJobb, jobbStatus, planeraJobb, skickaJobb } from './jobb.mjs';
import { byggKlippkarta } from './paket.mjs';
import { byggKoordinater, ids, worktree } from './scen.mjs';
import { copyInto, ensureDir, layout, readJson, run, setStep, sha256File, writeJson, writeText } from './util.mjs';

function prompt(kind, dealerEn, stol) {
  const who = `The blackjack dealer (${dealerEn})`;
  return kind === 'enter'
    ? `Static locked-off camera, no camera movement, no zoom. ${who} walks into the shot from the right edge of the frame, behind the blackjack table, stops in front of the ${stol}, sits down and rests both hands on the edge of the table, looking at the camera with a calm smile. The dealer stays behind the table the whole time; the table hides the legs. The table, the card shoe, the chair and the whole room stay exactly as they are; nothing else moves. Smooth natural motion, photorealistic, consistent lighting.`
    : `Static locked-off camera, no camera movement, no zoom. ${who} sitting behind the blackjack table stands up, turns to the right and walks behind the table out of the frame on the right side. The dealer stays behind the table the whole time; the table hides the legs. The table, the card shoe, the chair and the whole room stay exactly as they are; nothing else moves. Smooth natural motion, photorealistic, consistent lighting.`;
}
/** finish.py-måttet → poäng (lägre bättre) och om kraven i entre-utgang/README.md håller. */
export function entreMatt(m) {
  const r = m.rawMeasure;
  const ok = r.endVila.robotBox < 1 && r.emptyEnd.frame < 0.5 && r.otherMax < 0.5;
  return { endVilaRobotBox: r.endVila.robotBox, emptyEnd: r.emptyEnd.frame, otherMax: r.otherMax, ok, poang: r.endVila.robotBox + 4 * Math.max(0, r.otherMax - 0.5) + 4 * Math.max(0, r.emptyEnd.frame - 0.5) };
}

export async function entreUtgang(ctx, { plan }) {
  const L = layout(ctx), n = ctx.namn, I = ids(n), st = await readJson(L.status, {});
  const EU = join(ctx.roots.nyDealer, 'skript', 'entre-utgang');
  const stills = join(L.entre, 'stills');
  const steg = plan.steg.find(s => s.id === 'entre');
  await ensureDir(L.entre);
  // a. Stillbilder ur studion (gratis). Kräver worktreen ur steg 7 med node_modules.
  if (!existsSync(join(stills, 'empty.png'))) {
    const app = st.scen?.app;
    if (!app || !existsSync(app)) throw new Error('entre: worktreen saknas; kör steg 7 med --worktree (ingår i --kör)');
    const { startStudioServer } = await import(pathToFileURL(join(app, 'lib', 'export', 'server.mjs')).href);
    const port = ctx.port ?? 64699;
    const server = await startStudioServer({ root: app, port, logDir: join(L.entre, 'logg') });
    try { await run('node', [join(EU, 'stills.mjs'), '--app', app, '--scene', I.scen, '--vila-ms', '0', '--out', stills, '--port', String(port)], { log: ctx.log }); }
    finally { await server.stop(); }
    await run(ctx.tools.python, [join(EU, 'prep.py'), stills, '--keep', '800,705,920,830'], { log: ctx.log });
  }
  const stol = 'armchair';
  for (const k of ['enter', 'exit']) await writeText(join(L.entre, `prompt-${k}.txt`), `${prompt(k, plan.tolkning.dealer.en, stol)}\n`);
  for (const j of steg.jobb) {
    const kind = j.id.includes('-enter-') ? 'enter' : 'exit';
    const [first, last] = kind === 'enter' ? ['empty', 'vila'] : ['vila', 'empty'];
    await planeraJobb(ctx, { id: j.id, steg: 'entre', endpoint: '/v1/image_to_video', model: 'wan3', credits: { ovre: j.ovre, forvantat: j.forvantat }, text: j.vad,
      refs: { first: join(stills, `${first}.png`), last: join(stills, `${last}.png`) },
      body: { model: 'wan3', promptText: prompt(kind, plan.tolkning.dealer.en, stol), ratio: 'auto_1080p', duration: 5, audio: false, promptImage: [{ uri: { $ref: 'first' }, position: 'first' }, { uri: { $ref: 'last' }, position: 'last' }] } });
  }
  if (!ctx.send) { ctx.log('entre: planerad (inget skickat). Kör med --send.'); return setStep(ctx, 'entre', { status: 'planerad' }); }
  const val = {};
  for (const kind of ['enter', 'exit']) {
    const rows = [];
    for (const j of steg.jobb.filter(x => x.id.includes(`-${kind}-`))) {
      let s = await jobbStatus(ctx, j.id);
      if (s.status === 'planned') s = await skickaJobb(ctx, j.id);
      if (['submitted', 'sending'].includes(s.status) && s.taskId) s = await hamtaJobb(ctx, j.id);
      if (s.status !== 'done') { rows.push({ jobb: j.id, status: s.status }); continue; }
      const dir = join(L.jobb, j.id);
      await run(ctx.tools.python, [join(EU, 'finish.py'), '--raw', s.output, '--kind', kind, '--stills', stills, '--out', dir, '--name', j.id, '--measure-only'], { log: ctx.log });
      rows.push({ jobb: j.id, status: 'done', raw: s.output, ...entreMatt(await readJson(join(dir, `${j.id}.measure.json`))) });
    }
    const klara = rows.filter(r => r.status === 'done');
    const vald = [...klara].sort((a, b) => (b.ok - a.ok) || a.poang - b.poang)[0] ?? null;
    val[kind] = { rader: rows, vald: vald?.jobb ?? null, kravOk: Boolean(vald?.ok), regel: 'kraven: VILA-änden < 1 % i robotrutan, tomma änden < 0,5 %, otherMax < 0,5 % (rått, finish.py); bland dem lägst VILA-avvikelse. Klarar ingen väljs den bästa och omtag flaggas. Titta på kontaktarket: dealern ska gå bakom bordet och ut genom bildkanten.' };
    if (!vald) continue;
    const name = `${n}_scen_${kind}_full_01`, out = await ensureDir(join(L.dealer, 'scen'));
    if (!existsSync(join(out, `${name}.mp4`))) {
      await run(ctx.tools.python, [join(EU, 'finish.py'), '--raw', vald.raw, '--kind', kind, '--stills', stills, '--out', out, '--name', name], { log: ctx.log });
      await run('node', [join(EU, 'write_v3_full.mjs'), 'video', join(out, `${name}.mp4`), sha256File(join(stills, 'vila.png')), 'wan3-image-to-video'], { log: ctx.log });
    }
  }
  await writeJson(join(L.entre, 'val.json'), { ...val, at: new Date().toISOString() });
  // Klippkartan och dealerfilen får transition.scene/enter och /exit; worktreen uppdateras.
  await byggKlippkarta(ctx);
  await byggKoordinater(ctx, { plan });
  if (st.scen?.worktree) await worktree(ctx, { stage: join(L.scen, 'koordinater') });
  const klar = ['enter', 'exit'].every(k => existsSync(join(L.dealer, 'scen', `${n}_scen_${k}_full_01.mp4`)));
  return setStep(ctx, 'entre', { status: klar ? 'klar' : 'delvis', vald: { enter: val.enter?.vald, exit: val.exit?.vald }, kravOk: { enter: val.enter?.kravOk, exit: val.exit?.kravOk } });
}
