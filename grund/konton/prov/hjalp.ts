// Det som flera provfiler här delar: en app mot en pool, och en riktig session.
import { type Databaspool, transaktion } from '@scout/grund-databas';
import { NU } from '@scout/prov-fixtur';
import { skapaApp } from '../app.ts';
import type { Yta } from '../roller.ts';
import { utfardaSession } from '../session.ts';
import type { App, Appval } from '../typer.ts';

export const URSPRUNG = 'https://prov.example';

/** Utan mejl och logg, på fixturens klocka och med samma nät för alla, om inget annat sägs. */
export const nyApp = (pool: Databaspool, val: Partial<Appval> = {}): App => skapaApp({
  ursprung: URSPRUNG, pool: async () => pool, mejl: null, lankvag: '/valj-losenord', sidor: [{ vag: '/valj-losenord', sok: ['t'] }],
  klientadress: () => '192.0.2.1', klocka: () => NU, logg: () => {}, ...val,
});

/** Kakan för en ny session, som webbläsaren skickar den. */
export async function sessionskaka(webb: Databaspool, kontoId: string, yta: Yta, nu = NU): Promise<string> {
  const { kaka } = await transaktion(webb, (tx) => utfardaSession(tx, { kontoId, yta, nu }));
  return kaka.slice(0, kaka.indexOf(';'));
}
