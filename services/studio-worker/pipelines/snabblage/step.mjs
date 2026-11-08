// Ett snabblägessteg i en egen Node-process (kinds/snabblage.mjs startar den). Processen får bara en
// minimal miljö: PATH, HOME och tmp, och RUNWAY_API_KEY bara när steget får skicka betalda jobb. Workerns
// databasadress, Blob-token och styrtoken når alltså aldrig biblioteket eller verktygen det startar
// (biblioteket ärver process.env till ffmpeg, Python och Dealer Factory).
//
// Begäran kommer som en rad JSON på stdin: {namn, steg, send, indata?, val, tvinga, klipp?, roots, tools}.
// Svaret är rader JSON på stdout: {type:'plan'|'betalt'|'rad'|'log', …} medan steget kör och sist
// {type:'result', …} eller {type:'error', message}. Stegen och planen är exakt CLI:ts (snabblage.mjs
// i källmappen, SOURCE.md): plan → plan.json och plan.md; ett steg kräver en aktuell plan.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import * as S from './lib/index.mjs';
import { layout, readJson, writeJson, writeText } from './lib/util.mjs';

const emit = value => process.stdout.write(`${JSON.stringify(value)}\n`);
const request = JSON.parse(readFileSync(0, 'utf8'));
const { namn, steg, send = false, indata: raw = null, val = {}, tvinga = [], klipp = [], hoppa = [], roots, tools } = request;

function runwayKey() {
  const key = process.env.RUNWAY_API_KEY?.trim();
  if (!key) throw new Error('RUNWAY_API_KEY saknas för workern (betalda steg kräver den)');
  return key;
}
let client = null;
async function runwayClient() {
  if (client) return client;
  const key = runwayKey();
  const { createRunwayClient } = await import(pathToFileURL(join(roots.repo, 'apps', 'admin', 'lib', 'runway-client.mjs')).href);
  const { submitTask } = await import(pathToFileURL(join(roots.studioApp, 'lib', 'runway', 'submit.mjs')).href);
  const created = createRunwayClient({ env: { RUNWAY_API_KEY: key }, timeoutMs: 120_000 });
  client = { asset: created.asset, task: created.task, download: created.download, submit: (path, body) => submitTask(path, body, { key, timeoutMs: 120_000 }) };
  return client;
}

const ctx = {
  namn, roots, tools,
  runway: { keyProvider: runwayKey, client: runwayClient },
  journal: { plan: rad => emit({ type: 'plan', rad }), betalt: rad => emit({ type: 'betalt', rad }), rad: text => emit({ type: 'rad', text: String(text) }) },
  log: text => emit({ type: 'log', text: String(text) }),
  send: send === true, worktree: false, val, tvinga, klipp,
  // Frivilliga delar som steget hoppar över (['tillbord'] när snabbjobbets kostnadstak inte rymmer dem).
  hoppa: Array.isArray(hoppa) ? hoppa.map(String) : [],
};
const L = layout(ctx);
// Ett nytt val gör stegen efter inaktuella (samma tabell som CLI:t). Betalda steg görs aldrig om av sig själva.
const EFTER = { portratt: ['dealer', 'placering', 'scen', 'entre', 'lobbymedia', 'paket'], bakgrund: ['placering', 'scen', 'entre', 'loopar', 'lobbymedia', 'paket'],
  stol: ['placering', 'scen', 'entre', 'lobbymedia', 'paket'], bord: ['placering', 'scen', 'entre', 'lobbymedia', 'paket'] };

async function main() {
  if (steg === 'plan') {
    const indata = S.normaliseraIndata({ ...raw, namn });
    const plan = S.planera(indata, { roots });
    await writeJson(L.indata, indata); await writeJson(L.plan, plan); await writeText(L.planMd, S.planMarkdown(plan));
    return { files: { 'plan.json': L.plan, 'plan.md': L.planMd }, total: plan.total, varningar: plan.varningar };
  }
  if (steg === 'status') return { files: { 'status.json': L.status }, status: await S.stepState(ctx) };
  const indata = await readJson(L.indata, null);
  if (!indata) throw new Error(`ingen plan för ${namn}: köa steget plan med beskrivningarna först`);
  const plan = await readJson(L.plan);
  if (S.indataSha(indata) !== plan.indataSha256) throw new Error('plan.json är inaktuell: köa steget plan igen och läs plan.md');
  ctx.adminId = plan.indata?.adminId ?? indata.adminId;
  // Snabbjobbets klippkarta (kinds/snabb.mjs): klippkartan utan scenens material, och leveransens filer.
  if (steg === 'klippkarta') {
    const { byggKlippkarta } = await import('./lib/paket.mjs');
    const { leveransFiler } = await import('./lib/leverans.mjs');
    const { leveransRam } = await import('./lib/leverans.mjs');
    const { pafyllningLage } = await import('./lib/dealer.mjs');
    const kk = await byggKlippkarta(ctx);
    // pafyllning: dealerns aktuella läge mot nästa klippnivå (vad den saknar nu), som kinds/snabb.mjs sparar för Admin.
    return { files: { 'status.json': L.status }, steg: { status: 'klar' }, pafyllning: pafyllningLage(ctx, plan.omfattning ?? indata.omfattning), leverans: leveransFiler(ctx, kk, { label: plan.indata?.etikett ?? indata.etikett ?? namn }), ram: await leveransRam(ctx),
      klippkarta: { klipp: kk.counts?.clips ?? kk.clips?.length ?? 0, vila: kk.vila?.[0] ?? null, varianter: kk.behaviours?.length ?? 0, talfack: kk.speechSlots?.length ?? 0,
        tillbord: (kk.clips ?? []).filter(c => c.frivillig === true && c.eventId === 'transition.scene').length } };
  }
  const fn = S.STEGFUNKTION[steg];
  if (!fn) throw new Error(`okänt steg ${steg}`);
  ctx.farger = (await S.stepState(ctx)).portratt?.farger ?? null;
  const result = await fn(ctx, { plan });
  if (val[steg]) {
    const state = await S.stepState(ctx);
    for (const later of EFTER[steg] ?? []) if (state[later]) {
      const { setStep } = await import('./lib/util.mjs');
      await setStep(ctx, later, { status: 'inaktuell', orsak: `nytt val i ${steg}` });
    }
  }
  // omgor: de nya klippen följer med som artefakter (kinds/snabblage.mjs laddar upp filerna under 10 MB).
  const nya = steg === 'omgor' ? Object.fromEntries((result?.nya ?? []).map(rel => [rel.replace(/\//g, '_'), join(L.dealer, ...rel.split('/'))])) : {};
  return { files: { 'status.json': L.status, 'plan.md': L.planMd, ...nya }, steg: result ?? null };
}

main().then(result => { emit({ type: 'result', ...result }); }, error => {
  emit({ type: 'error', message: String(error?.message ?? error).split('\n')[0].slice(0, 400), snabblage: error?.snabblage === true });
  process.exitCode = 1;
});
