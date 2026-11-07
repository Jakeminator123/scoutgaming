// Dagens förbrukning och ett valfritt dagligt kredittak för Runway på webben (/studio). Server only.
//
// Förbrukningen journalförs alltid i lagret som croupier/skapa/runway/<ÅÅÅÅ-MM-DD>/usage.json (UTC-dygn):
// en post per jobb-id, så att samma jobb aldrig räknas två gånger, och summan av posterna som inte är
// släppta. Varje skrivning är villkorad (create eller If-Match); vid krock läses filen om och ändringen
// görs igen på den nya versionen.
//
// Taket är av som förval (Jakobs beslut 2026-11-05). SKAPA_RUNWAY_DAILY_CREDITS satt till ett heltal ≥ 0
// slår på det: ett submit som skulle passera taket svarar 429 runway_daily_budget och inget skickas. Ett
// satt men ogiltigt värde stoppar betalda anrop (503 runway_budget_invalid) i stället för att tyst släppa
// taket. Att sätta eller höja taket är Jakobs beslut.
//
//   reserve   före det betalda anropet: posten {credits: uppskattningen, status: reserved}.
//   settle    efter anropet: submitted (den högsta av studions och Runways uppskattning), unknown (räknas,
//             kan vara debiterat) eller released (not_sent och rejected: säkert obetalt, räknas inte).
//   release   när jobbet aldrig gick att skicka (krock om submit.json): posten släpps om den är vår.
//
// En reservation som inte avslutats (funktionen dog) räknas tills vidare; den tas bara över av samma jobb
// efter RESERVATION_STALE_MS, och räknas då fortfarande en gång.
import { randomUUID } from 'node:crypto';
import { StudioRunwayError } from './errors.mjs';
import { RUNWAY_PREFIX } from '../storage/keys.mjs';

const MAX_DAILY_CREDITS = 1_000_000;
const ATTEMPTS = 6;
export const RESERVATION_STALE_MS = 10 * 60 * 1000;
const COUNTED = new Set(['reserved', 'submitted', 'unknown']);

/** Taket ur miljön: {limit, source}. Osatt: inget tak (limit null). Ogiltigt: source 'invalid'. */
export function dailyCreditLimit(env = process.env) {
  const raw = env?.SKAPA_RUNWAY_DAILY_CREDITS;
  if (raw === undefined || (typeof raw === 'string' && raw.trim() === '')) return { limit: null, source: 'unset' };
  if (typeof raw === 'string' && /^\d{1,7}$/.test(raw.trim()) && Number(raw.trim()) <= MAX_DAILY_CREDITS) return { limit: Number(raw.trim()), source: 'env' };
  return { limit: null, source: 'invalid' };
}

/** usage.json för ett UTC-datum. */
export const usageKey = date => {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new StudioRunwayError('Ogiltigt datum.', 400, 'budget_date');
  return `${RUNWAY_PREFIX}${date}/usage.json`;
};
export const utcDate = at => at.toISOString().slice(0, 10);

const plain = value => value !== null && typeof value === 'object' && !Array.isArray(value);
function normalize(value, date) {
  const jobs = plain(value?.jobs) ? value.jobs : {};
  return { schemaVersion: 1, date, jobs };
}
/** Summan av posterna som räknas (reserved, submitted, unknown). */
export function usedCredits(usage) {
  let sum = 0;
  for (const row of Object.values(usage?.jobs ?? {})) if (plain(row) && COUNTED.has(row.status) && Number.isFinite(row.credits) && row.credits > 0) sum += row.credits;
  return Math.round(sum * 1000) / 1000;
}

export function createBudget({ storage, env = process.env, now = () => new Date() }) {
  if (!storage || storage.mode !== 'blob') throw new Error('Kredittaket finns bara med lagret på webben.');
  const limitOf = () => dailyCreditLimit(env);

  async function read(date) {
    const entry = await storage.readJson(usageKey(date));
    if (entry?.invalid) throw new StudioRunwayError('Dagens förbrukning i journalen är skadad; inget skickas.', 503, 'budget_corrupt');
    return { usage: normalize(entry?.value, date), etag: entry?.etag ?? null };
  }

  /** Läs, ändra och skriv villkorat; vid krock om igen. `change` får kasta (t.ex. 429) eller ge null (ingen ändring). */
  async function update(date, change) {
    for (let attempt = 0; attempt < ATTEMPTS; attempt += 1) {
      const { usage, etag } = await read(date);
      const next = change(usage);
      if (!next) return usage;
      const value = { ...next, schemaVersion: 1, date, used: usedCredits(next), updatedAt: now().toISOString() };
      try {
        await storage.writeJson(usageKey(date), value, etag ? { ifMatch: etag } : { create: true });
        return value;
      } catch (error) { if (error?.statusCode !== 409) throw error; }
    }
    throw new StudioRunwayError('Dagens förbrukning ändras just nu av ett annat anrop. Försök igen om en stund.', 409, 'budget_busy');
  }

  async function summary() {
    const date = utcDate(now());
    const { limit, source } = limitOf();
    const { usage } = await read(date);
    const used = usedCredits(usage);
    return { date, limit, limitSource: source, used, remaining: limit === null ? null : Math.max(0, Math.round((limit - used) * 1000) / 1000) };
  }

  async function reserve(jobId, credits) {
    if (!Number.isFinite(credits) || credits < 0) throw new StudioRunwayError('Jobbet saknar uppskattning av kostnaden; planera om.', 409, 'budget_estimate_missing');
    const date = utcDate(now()), token = randomUUID(), at = now();
    const { limit, source } = limitOf();
    if (source === 'invalid') throw new StudioRunwayError('SKAPA_RUNWAY_DAILY_CREDITS är satt men inte ett heltal; inget skickas förrän värdet rättas eller tas bort.', 503, 'runway_budget_invalid');
    await update(date, usage => {
      const current = usage.jobs[jobId];
      if (plain(current) && current.status === 'reserved' && at.getTime() - Date.parse(current.at ?? 0) < RESERVATION_STALE_MS) {
        throw new StudioRunwayError('Jobbet skickas redan från en annan flik eller server. Vänta och ladda om.', 409, 'job_busy');
      }
      if (plain(current) && (current.status === 'submitted' || current.status === 'unknown')) {
        throw new StudioRunwayError('Jobbet är redan skickat i dag och skickas aldrig igen.', 409, 'submit_locked');
      }
      const others = usedCredits({ jobs: { ...usage.jobs, [jobId]: undefined } });
      if (limit !== null && others + credits > limit) {
        throw new StudioRunwayError(`Dagens budget för Runway på webben räcker inte: ${others} av ${limit} credits är använda och jobbet kostar ≈ ${credits}. Taket gäller per UTC-dygn; att höja det är Jakobs beslut.`, 429, 'runway_daily_budget');
      }
      return { ...usage, jobs: { ...usage.jobs, [jobId]: { credits, estimate: credits, status: 'reserved', token, at: at.toISOString() } } };
    });
    return { date, jobId, token, credits };
  }

  /** Utfallet för en reservation: submitted, unknown eller not_sent/rejected (släpps). Bara vår egen post ändras. */
  async function settle(reservation, outcome) {
    if (!reservation) return null;
    const { date, jobId, token } = reservation;
    const status = outcome.status === 'submitted' ? 'submitted' : outcome.status === 'unknown' ? 'unknown' : 'released';
    return update(date, usage => {
      const current = usage.jobs[jobId];
      if (!plain(current) || current.token !== token) return null;
      const runway = Number.isFinite(outcome.estimatedCredits) && outcome.estimatedCredits >= 0 ? outcome.estimatedCredits : null;
      const credits = status === 'released' ? 0 : Math.max(current.estimate ?? current.credits ?? 0, runway ?? 0);
      return { ...usage, jobs: { ...usage.jobs, [jobId]: { ...current, status, credits, runwayCredits: runway, settledAt: now().toISOString(), ...(outcome.taskId ? { taskId: outcome.taskId } : {}) } } };
    });
  }

  const release = reservation => settle(reservation, { status: 'not_sent' });
  return Object.freeze({ summary, reserve, settle, release, limit: () => limitOf().limit });
}
