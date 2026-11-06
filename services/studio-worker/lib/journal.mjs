// Jobbets journal i privat Blob: croupier/jobs/<id>/journal.json (steg, PLAN och BETALT, artefakter) och,
// när försöket är slut, PAKET.md (läsbar sammanfattning). Samma format som dealerjournalerna:
// PLAN = planerad kostnad, skriven före ett betalt anrop; BETALT = vad anropet faktiskt kostade.
// Skrivningarna köas i ordning, så journalen aldrig hoppar bakåt; lagringsfel stoppar försöket.
import { createHash } from 'node:crypto';
import { STUDIO_JOB_JOURNAL, STUDIO_JOB_JOURNAL_SCHEMA, STUDIO_JOB_PACKAGE, studioJobBlobKey, validateStudioJobProgress } from '../../../packages/studio-registry/server/studio-jobs-contract.mjs';

const STEP = /^[a-z0-9][a-z0-9.-]{0,59}$/;
const line = (value, max = 300) => String(value ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim().slice(0, max);
const credits = value => Number.isFinite(value) && value >= 0 ? Math.round(value * 1000) / 1000 : null;

export function createJobJournal({ job, blob, queue, kindLabel = job?.kind, now = () => new Date() } = {}) {
  if (!job?.id || typeof blob?.put !== 'function' || typeof queue?.setJournalUrl !== 'function') throw new TypeError('studio_worker_journal_configuration');
  const state = {
    schema: STUDIO_JOB_JOURNAL_SCHEMA, jobId: job.id, kind: job.kind, attempt: job.attempt, maxAttempts: job.maxAttempts,
    status: 'running', startedAt: now().toISOString(), updatedAt: null, finishedAt: null,
    steps: [], entries: [], artifacts: [], summary: null, error: null,
  };
  let chain = Promise.resolve(), linked = false;
  const write = () => {
    // Bytt kedja även efter ett fel, men felet når den som väntar på just den skrivningen.
    const next = chain.then(async () => {
      state.updatedAt = now().toISOString();
      const stored = await blob.put(studioJobBlobKey(job.id, STUDIO_JOB_JOURNAL), `${JSON.stringify(state, null, 2)}\n`, { contentType: 'application/json' });
      if (!linked) { linked = true; await queue.setJournalUrl(job, stored.url); }
    });
    chain = next.catch(() => {});
    return next;
  };
  const stepOf = id => state.steps.find(step => step.id === id);
  const at = () => now().toISOString();

  const journal = {
    state,
    /** Skriver journalen första gången och kopplar den till jobbraden. */
    open() { return write(); },
    /** Ett steg: running → done eller failed. Fel kastas vidare efter att steget sparats. */
    async step(id, label, work) {
      if (!STEP.test(id ?? '') || stepOf(id)) throw new TypeError('studio_worker_step_invalid');
      const step = { id, label: line(label, 120) || id, status: 'running', startedAt: at(), finishedAt: null };
      state.steps.push(step); await write();
      try {
        const value = await work();
        step.status = 'done'; step.finishedAt = at(); await write();
        return value;
      } catch (error) {
        step.status = 'failed'; step.finishedAt = at(); await write().catch(() => {});
        throw error;
      }
    },
    /** PLAN: planerad kostnad före ett betalt anrop. */
    // job: leverantörsjobbets eget id (till exempel snabblägets dealer-block_01), ett eget fält så att det aldrig
    // behöver läsas ur anteckningen (som kortas till 300 tecken).
    plan({ step, model, credits: planned, note, job } = {}) {
      state.entries.push({ at: at(), type: 'PLAN', step: line(step, 60), model: line(model, 80), credits: credits(planned), note: line(note), ...(job ? { job: line(job, 80) } : {}) });
      return write();
    },
    /** BETALT: vad anropet faktiskt kostade, med leverantörens uppgift (till exempel task-id). */
    // error: leverantörens svar när anropet avvisades eller utfallet är osäkert (HTTP-status och meddelande, aldrig nycklar).
    paid({ step, model, credits: actual, taskId, note, job, error } = {}) {
      state.entries.push({ at: at(), type: 'BETALT', step: line(step, 60), model: line(model, 80), credits: credits(actual), taskId: line(taskId, 120), note: line(note), ...(job ? { job: line(job, 80) } : {}), ...(error ? { error: line(error, 1000) } : {}) });
      return write();
    },
    note(text) { state.entries.push({ at: at(), type: 'NOTERING', note: line(text) }); return write(); },
    /** En artefakt under artifacts/<namn>; storlek och sha256 står i journalen. */
    async artifact(name, bytes, { contentType } = {}) {
      const body = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
      const key = studioJobBlobKey(job.id, `artifacts/${name}`);
      const stored = await blob.put(key, body, contentType === undefined ? {} : { contentType });
      state.artifacts = state.artifacts.filter(row => row.name !== name);
      state.artifacts.push({ name, size: body.length, sha256: createHash('sha256').update(body).digest('hex'), contentType: stored.contentType });
      await write();
      return key;
    },
    /** Stegen för kolumnen progress (det Admin ser utan att läsa journalen). */
    progress(note) {
      const steps = state.steps.slice(-40).map(({ id, label, status }) => ({ id, label, status }));
      return validateStudioJobProgress(note ? { steps, note: line(note) } : { steps });
    },
    /** Avslutar journalen och skriver PAKET.md. status är försökets utfall. */
    async finish(status, { summary, error } = {}) {
      state.status = status; state.finishedAt = at();
      state.summary = summary ? line(summary, 2000) : null; state.error = error ? line(error, 400) : null;
      for (const step of state.steps) if (step.status === 'running') { step.status = 'failed'; step.finishedAt = state.finishedAt; }
      await write();
      await blob.put(studioJobBlobKey(job.id, STUDIO_JOB_PACKAGE), packageText(state, kindLabel), { contentType: 'text/markdown; charset=utf-8' });
    },
  };
  return Object.freeze(journal);
}

const STATUS_WORDS = Object.freeze({ running: 'Körs', succeeded: 'Klart', failed: 'Misslyckades', cancelled: 'Avbrutet', queued: 'Köat igen' });
const STEP_WORDS = Object.freeze({ pending: 'Väntar', running: 'Körs', done: 'Klart', failed: 'Misslyckades', skipped: 'Hoppades över' });
/** PAKET.md: jobbets sammanfattning för en människa. Ingen hemlighet, inga leverantörsadresser. */
export function packageText(state, kindLabel = state.kind) {
  const rows = [`# Jobb ${state.jobId}`, '', `- Typ: ${line(kindLabel, 80)} (\`${state.kind}\`)`, `- Utfall: ${STATUS_WORDS[state.status] ?? state.status}`,
    `- Försök: ${state.attempt} av ${state.maxAttempts}`, `- Start: ${state.startedAt}`, `- Slut: ${state.finishedAt ?? '–'}`];
  if (state.summary) rows.push('', '## Sammanfattning', '', state.summary);
  if (state.error) rows.push('', '## Fel', '', state.error);
  rows.push('', '## Steg', '');
  if (state.steps.length) for (const step of state.steps) rows.push(`- ${step.label} (\`${step.id}\`): ${STEP_WORDS[step.status] ?? step.status}`);
  else rows.push('- Inga steg.');
  const money = state.entries.filter(entry => entry.type === 'PLAN' || entry.type === 'BETALT');
  if (money.length) {
    rows.push('', '## PLAN och BETALT', '');
    for (const entry of money) rows.push(`- ${entry.at} | ${entry.type} | ${entry.step} | ${entry.model} | ${entry.credits ?? '?'} credits${entry.taskId ? ` | ${entry.taskId}` : ''}${entry.note ? ` | ${entry.note}` : ''}${entry.error && !String(entry.note ?? '').includes(entry.error) ? ` | svar: ${entry.error}` : ''}`);
  }
  rows.push('', '## Filer', '');
  if (state.artifacts.length) for (const file of state.artifacts) rows.push(`- \`artifacts/${file.name}\` (${file.size} byte, sha256 ${file.sha256})`);
  else rows.push('- Inga artefakter.');
  rows.push('', 'Filerna är arbetsmaterial i jobbets mapp, inte produktens material: det som ska användas laddas upp i Admin.', '');
  return rows.join('\n');
}
