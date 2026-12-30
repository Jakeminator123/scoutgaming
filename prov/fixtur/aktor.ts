// Dörren @scout/prov-fixtur/aktor: en riktig aktör för prov i andra paket.
import type { Databaspool, Roll } from '@scout/grund-databas';
import { type Aktor, loggaIn, oppen, skapaApp, type Vy, type Yta } from '@scout/grund-konton';
import { lasSession } from '@scout/grund-konton/kanal';
import { INLOGGNING, PROVLOSENORD } from './innehall.ts';
import { NU } from './klocka.ts';
import type { Fixturid } from './typer.ts';

export type Provperson = keyof Fixturid['konton'] | keyof Fixturid['spelare'];
type Provdb = { som(roll: Roll): Databaspool };

const URSPRUNG = 'https://prov.example';
const LANKVAG = '/valj-losenord';
const YTOR: readonly Yta[] = ['scout', 'operator', 'player'];

/** En egen databas öppnar nya anslutningar för varje som(), så alla inloggningar i ett prov delar pool. */
const pooler = new WeakMap<Provdb, Databaspool>();
function webbpool(db: Provdb): Databaspool {
  const pool = pooler.get(db) ?? db.som('webb');
  pooler.set(db, pool);
  return pool;
}

/**
 * Loggar in personen på riktigt, som rollen webb, och läser aktören ur kakan. huvuden går att skicka till en rutt.
 * Vyn är chef om inget annat sägs. Bara Scout har en vy.
 */
export async function provaktor(db: Provdb, vem: Provperson, val: { vy?: Vy } = {}): Promise<{ aktor: Aktor; huvuden: Headers }> {
  const pool = webbpool(db);
  const app = skapaApp({
    ursprung: URSPRUNG, pool: async () => pool, mejl: null, klientadress: () => null, klocka: () => NU,
    lankvag: LANKVAG, sidor: [{ vag: LANKVAG, sok: ['t'] }],
  });
  const logga = oppen(app, { slag: 'skriv' }, ({ begaran }) =>
    loggaIn(app, { namn: INLOGGNING[vem], losenord: PROVLOSENORD, ytor: YTOR, begaran }));
  const svar = await logga(new Request(`${URSPRUNG}/logga-in`, { method: 'POST', headers: { origin: URSPRUNG } }), { params: Promise.resolve({}) });
  const kropp = (await svar.json()) as { yta: Yta; kod?: string };
  const [kaka] = svar.headers.getSetCookie();
  if (svar.status !== 200 || !kaka) throw new Error(`${vem} kunde inte logga in: ${kropp.kod ?? svar.status}`);

  const huvuden = new Headers({ cookie: kaka.slice(0, kaka.indexOf(';')) });
  const { yta } = kropp;
  const aktor: Aktor | null = yta === 'scout'
    ? await lasSession<'scout'>(pool, huvuden, { yta, vy: val.vy ?? 'chef', nu: NU })
    : await lasSession<'operator' | 'player'>(pool, huvuden, { yta, nu: NU });
  if (!aktor) throw new Error(`${vem} har ingen session.`);
  return { aktor, huvuden };
}
