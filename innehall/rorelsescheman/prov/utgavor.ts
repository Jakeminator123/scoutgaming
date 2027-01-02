// En påhittad lista i flera utgåvor, till proven av valen som följer paketet. Filmerna är bara namn, och ingen av paketets egna
// rörelser är med. Varje utgåva är en låst version av samma lista, som när dockans nya rörelser läggs in.
import assert from 'node:assert/strict';
import { MATT } from '@scout/innehall-bord/matt';
import { taDealerlas } from '@scout/innehall-personer/lagring';
import { SKON, VILAN } from '@scout/innehall-rorelser/paket/graf';
import { BORDETS_TIDER, KRAVDA } from '../blackjack/standard-1.ts';
import type { Kartklipp, Klippkort, Klippref, Klippval, Overflytt, Overflyttsvar, Schemarad, Schemasvar, Valfalt, Valrad, Vilandeval } from '../format.ts';
import {
  flyttaOverValen, frysDealernsSchema, frysSchema, lasDealernsRorelser, lasKlippval, lasVilande, type Paketlista, paketlistan, sparaKlippval,
} from '../lagring.ts';
import { rorelseId } from '../rorelse-id.ts';
import { schemarad } from './hjalp.ts';
import { avtrycket, DOCKA, gor, lasFilmen, paketets, PROVLISTAN, type Varld } from './klippval-hjalp.ts';

/** En rad i en utgåva: filmen med det namnet, på det kortet. */
export const rad = (handling: string, film: string, fran: string = VILAN, till: string = fran, mal: Schemarad['mal'] = {}): Schemarad => {
  const ra = schemarad(handling, fran, till, 5, { mal, kravs: KRAVDA.has(handling) });
  return { ...ra, kedja: ra.kedja.map((bit) => ({ ...bit, avtryck: avtrycket(film) })) };
};
/** Det som alltid behövs för att listan ska gå att spela. De här filmerna byts aldrig. */
const ALLTID = [rad('till-skon', 'till', VILAN, SKON), rad('fran-skon', 'från', SKON, VILAN), rad('ge-kort', 'kortet', SKON, SKON, { plats: 1, hand: 1, kort: 1 })];

export type Utgava = { readonly lista: { readonly id: string; readonly version: number }; readonly paket: Paketlista };
/** Lägger in rörelserna som är nya och låser utgåvan. Gamla rörelser och utgåvor ligger kvar. */
export async function utgava(v: Varld, version: number, ...rader: readonly Schemarad[]): Promise<Utgava> {
  const alla = [...rader, ...ALLTID];
  const { rows } = await v.admin.query<{ id: string }>('SELECT id FROM studio.motions');
  let nr = rows.length;
  for (const ny of alla.filter((ett) => !rows.some(({ id }) => id === rorelseId(ett)))) await paketets(v, ++nr, ny);
  const lista = { id: PROVLISTAN.id, version };
  await gor(v.studio, (tx) => frysSchema(tx, {
    ...lista, namn: 'Provlistan', bordsform: MATT.form, tider: BORDETS_TIDER, rader: alla.map((ett) => ({ rad: ett, rorelse: { id: rorelseId(ett), version: 1 } })),
  }));
  return { lista, paket: paketlistan(alla) };
}
export const klippet = (ett: Schemarad): Klippref => ({ slag: 'rorelse', id: rorelseId(ett), version: 1 });

export const raden = async ({ studio }: Varld, klipp: Klippref, dealerId = DOCKA): Promise<Valrad | null> =>
  (await lasKlippval(studio, dealerId)).val.find((ett) => ett.klipp.id === klipp.id) ?? null;
/** Sparar ett val med den revision som raden har på kartan, och svarar raden som den blev. */
export async function satt(
  v: Varld, u: Utgava, klipp: Klippref, val: Klippval, mer: { kort?: Klippkort; dealerId?: string } & Partial<Valfalt> = {},
): Promise<Valrad> {
  const { dealerId = DOCKA, ...falten } = mer;
  const revision = (await kartan(v, u, dealerId)).find((ett) => ett.klipp.id === klipp.id)?.rad?.revision ?? null;
  const svar = await gor(v.studio, (tx) => sparaKlippval(tx, { dealerId, klipp, revision, val, ...falten }, lasFilmen(v), u.paket));
  assert.ok(svar.utfall === 'sparat', JSON.stringify(svar));
  return svar.andrade[0]!.efter;
}
export const kartan = (v: Varld, { lista, paket }: Utgava, dealerId = DOCKA): Promise<readonly Kartklipp[]> => lasDealernsRorelser(v.studio, { dealerId, lista }, paket);
export const vilande = (v: Varld, { lista, paket }: Utgava, dealerId = DOCKA): Promise<readonly Vilandeval[]> => lasVilande(v.studio, { dealerId, lista }, paket);
/** Det som skärmen skickar: varje förslag, som läsningen gav det. */
export const begart = (visade: readonly Vilandeval[]): readonly Overflytt[] =>
  visade.flatMap(({ rad: { klipp, revision }, forslag }) => (forslag ? [{ klipp, revision, till: forslag.till }] : []));
export const flytta = (v: Varld, { lista, paket }: Utgava, forslag: readonly Overflytt[], dealerId = DOCKA): Promise<Overflyttsvar> =>
  gor(v.studio, (tx) => flyttaOverValen(tx, { dealerId, lista, forslag }, paket));
/** Som Lägg ut: dealerns lås ensamt och sedan schemat. */
export const laggUt = (v: Varld, { lista, paket }: Utgava): Promise<Schemasvar> => gor(v.studio, async (tx) => {
  await taDealerlas(tx, DOCKA, 'ensamt');
  return frysDealernsSchema(tx, { dealerId: DOCKA, lista }, paket);
});
/** Raderna i ett låst schema: klippets id, valet och texten. */
export async function last({ admin }: Varld, svar: Schemasvar): Promise<Record<string, string>> {
  assert.ok(svar.utfall === 'klar', JSON.stringify(svar));
  const { rows } = await admin.query<{ id: string; val: string; text: string | null }>(
    'SELECT motion_id AS id, choice AS val, description AS text FROM studio.motion_schedule_items WHERE schedule_id = $1 AND schedule_version = $2', [svar.schema.id, svar.schema.version],
  );
  return Object.fromEntries(rows.map(({ id, val, text }) => [id, text ? `${val}, ${text}` : val]));
}
/** Varje låst rad som den står, också listans. */
export async function lasta({ admin }: Varld): Promise<readonly string[]> {
  const { rows } = await admin.query<{ rad: string }>('SELECT to_jsonb(i)::text AS rad FROM studio.motion_schedule_items i ORDER BY 1');
  return rows.map(({ rad: ett }) => ett);
}
