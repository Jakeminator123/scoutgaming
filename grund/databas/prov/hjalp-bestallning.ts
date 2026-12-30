// Rader till proven av beställningen: personer, dealrar, beställningar, jobb, köp och tak. Fixturen har ingen person.
import { ID } from '@scout/prov-fixtur';
import type { Fragare, Rad } from '../typer.ts';
import { laggIn } from './hjalp-film.ts';

const av = ID.konton.scout;
/** Numren 800 till 899 hör till de här proven. */
export const nyttId = (nr: number): string => `00000000-0000-4000-8000-000000000${nr}`;
export const nekas = (constraint: string, code = '23514'): { code: string; constraint: string } => ({ code, constraint });

export const PERSON = { a: nyttId(801), b: nyttId(802) };
export const DEALER = { utanPerson: nyttId(811), medPersonA: nyttId(812) };
export const LEVERANTOR = 'leverantor-1';
export const PLAN = 'ab'.repeat(32);

export const dealer = (fragare: Fragare, nr: number, person_id: string | null = null): Promise<void> =>
  laggIn(fragare, 'studio.dealers', { id: nyttId(nr), slug: `dealer-${nr}`, label: `Dealer ${nr}`, person_id });

/** Person A och B, en dealer utan person och en som är person A. */
export async function laggInDealrar(fragare: Fragare): Promise<void> {
  await laggIn(fragare, 'studio.persons', { id: PERSON.a, slug: 'person-a', label: 'Person A', created_by: av });
  await laggIn(fragare, 'studio.persons', { id: PERSON.b, slug: 'person-b', label: 'Person B', created_by: av });
  await dealer(fragare, 811);
  await dealer(fragare, 812, PERSON.a);
}

/** En beställning med ett eget request_key. JSON skrivs som text, så att en lista inte blir en lista i databasen. */
export const bestallning = (fragare: Fragare, nr: number, andrat: Rad = {}): Promise<void> =>
  laggIn(fragare, 'studio.orders', {
    id: nyttId(nr), request_key: nyttId(nr), dealer_id: DEALER.utanPerson, method: 'filma-docka', recipe: '{}', plan_hash: PLAN, created_by: av, ...andrat,
  });

export const jobb = (fragare: Fragare, nr: number, andrat: Rad = {}): Promise<void> =>
  laggIn(fragare, 'studio.jobs', { id: nyttId(nr), kind: 'prov-steg', payload: '{}', max_attempts: 3, lease_seconds: 60, created_by: av, ...andrat });

/** Satser som för ett jobb framåt. */
export const KORS = `status = 'running', started_at = now(), heartbeat_at = now(), worker_id = 'arbetare-1', attempts = 1`;
export const slut = (status: 'succeeded' | 'failed' | 'cancelled'): string => `status = '${status}', finished_at = now()`;
export const andraJobb = (fragare: Fragare, nr: number, sats: string): Promise<unknown> =>
  fragare.query(`UPDATE studio.jobs SET ${sats} WHERE id = $1`, [nyttId(nr)]);

/** Ett köp till dealern utan person. Steget är köpets nummer, så att bara det som provas kan krocka. */
export const kop = (fragare: Fragare, nr: number, job: number, andrat: Rad = {}): Promise<void> =>
  laggIn(fragare, 'studio.purchases', {
    id: nyttId(nr), job_id: nyttId(job), step: `steg-${nr}`, dealer_id: DEALER.utanPerson, provider: LEVERANTOR, credits_max: 30, approved_by: av, ...andrat,
  });

export const tak = (fragare: Fragare, andrat: Rad = {}): Promise<void> =>
  laggIn(fragare, 'studio.purchase_limits', { provider: LEVERANTOR, per_purchase: 10, per_day: 100, approver_id: av, ...andrat });
