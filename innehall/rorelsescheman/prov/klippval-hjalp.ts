// Hjälp till proven av klippvalens lagring: två dockor och en filmdealer utan person, rörelser ur paketets lista, egna rörelser
// och filmklipp. Korten kommer ur STANDARD_1. Allt annat är påhittat.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import type { TestContext } from 'node:test';
import { inspect } from 'node:util';
import { type Databaspool, type Fragare, Lagringsfel, type Las, type Rad, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { MATT } from '@scout/innehall-bord/matt';
import { sparaPaketlistan, sparaRorelse } from '@scout/innehall-rorelser/lagring';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { nyPglite } from '@scout/prov-databas';
import { taDealerlas } from '@scout/innehall-personer/lagring';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { BORDETS_TIDER, STANDARD_1 } from '../blackjack/standard-1.ts';
import type {
  Andrad, Aterstalld, Borttagen, Borttagning, Direktivsvar, Kartklipp, Klippkort, Klippref, Klippuppgift, Klippval, Schemarad, Schemasvar, Valrad, Valsvar,
} from '../format.ts';
import {
  aterstallKlippval, frysDealernsSchema, frysSchema, type LasFilm, lasDealernsRorelser, lasKlippval, sparaDirektiv, sparaKlippval, taBortKlipp,
} from '../lagring.ts';
import { rorelseId } from '../rorelse-id.ts';
import { type Urvalsklipp, urvalet } from '../urval.ts';

export const nyttId = (nr: number): string => `00000000-0000-4000-8000-00000000c${nr}`;
export const [DOCKA, ANNAN_DOCKA, FILMDEALER] = [nyttId(101), nyttId(102), nyttId(103)] as const;
const LISTAN = nyttId(111);

/** Den första raden i listan som duger. */
export const raden = (duger: (rad: Schemarad) => boolean): Schemarad => {
  const rad = STANDARD_1.find(duger);
  assert.ok(rad, 'listan har ingen sådan rad');
  return rad;
};
/** Ett förval som är flera filmer i följd, ett som är en hel film, och en rad som listan själv har valt bort. */
export const KEDJAN = raden(({ val, kedja }) => val === 'forval' && kedja.length > 1);
export const HEL_FILM = raden(({ val, kedja }) => val === 'forval' && kedja.length === 1);
export const BORTVALD = raden(({ val }) => val === 'bortvald');
/** Kortet som ett klipp är gjort för. */
export const kortet = ({ handling, mal, fran, till }: Pick<Schemarad, 'handling' | 'mal' | 'fran' | 'till'>): Klippkort =>
  ({ handling, mal, fran: fran.namn, till: till.namn });

/** `iVersionen` är valet som dealerns låsta version har på klippet. */
type Filmen = { dealerId: string; uppgift: Klippuppgift; avtryck: string; underkant: boolean; kanSpelas: boolean; iVersionen?: Klippval };
export type Varld = { readonly admin: Databaspool; readonly studio: Databaspool; readonly filmer: Map<string, Filmen> };

/** En vanlig transaktion med gott om tid, så att en lastad dator inte ger ett falskt fel. */
export const gor = <T>(pool: Databaspool, arbete: (tx: Tx) => Promise<T>): Promise<T> => transaktion(pool, arbete, { granser: { satsMs: 60_000, lasMs: 60_000 } });

export async function laggIn(fragare: Fragare, tabell: string, rad: Rad): Promise<void> {
  const kolumner = Object.keys(rad);
  await fragare.query(`INSERT INTO ${tabell} (${kolumner.join(', ')}) VALUES (${kolumner.map((_, nr) => `$${nr + 1}`).join(', ')})`, Object.values(rad));
}

/** Fixturen, de tre dealrarna och paketets lista. Går mot vilken provdatabas som helst. */
export async function varld(admin: Databaspool, studio: Databaspool): Promise<Varld> {
  await laggInFixtur(admin);
  for (const [id, kind] of [[DOCKA, 'docka'], [ANNAN_DOCKA, 'docka'], [FILMDEALER, 'film']] as const) {
    await laggIn(admin, 'studio.dealers', { id, kind, slug: `prov-${id.slice(-4)}`, label: 'Provdealer' });
  }
  await gor(studio, (tx) => sparaPaketlistan(tx, { filId: LISTAN }));
  return { admin, studio, filmer: new Map() };
}
export async function start(t: TestContext): Promise<Varld> {
  const { pool, som } = await nyPglite(t);
  return varld(pool, som('studio'));
}

export const avtrycket = (text: string): string => createHash('sha256').update(text).digest('hex');
async function nyFil(admin: Databaspool, id: string, kind: 'rorelser' | 'filmklipp'): Promise<string> {
  const sha256 = avtrycket(id);
  await laggIn(admin, 'studio.assets', { id, kind, store: 'blob', path: `${kind}/${id}/${sha256}.bin`, sha256, bytes: 4, content_type: 'application/octet-stream' });
  return sha256;
}
const malfalt = ({ plats, hand, franHand, kort, riktning }: Schemarad['mal']): Rad =>
  ({ seat: plats ?? null, hand: hand ?? null, source_hand: franHand ?? null, card: kort ?? null, direction: riktning ?? null });
const ankarfalt = ({ fran, till }: Pick<Schemarad, 'fran' | 'till'>): Rad =>
  ({ start_anchor: fran.namn, start_anchor_version: fran.version, end_anchor: till.namn, end_anchor_version: till.version });

/** Raden som en äldre lista hade den: samma väg, ankare och rutor, men en annan film. */
export const medGammalFilm = (rad: Schemarad): Schemarad => ({ ...rad, kedja: rad.kedja.map((bit) => ({ ...bit, avtryck: avtrycket(`gammal ${bit.avtryck}`) })) });
/** Paketets rörelse på en rad i listan, sparad med radens id som när dockan läggs in. `nr` skiljer bara namnen i adressen åt. */
export async function paketets({ studio }: Varld, nr: number, rad: Schemarad): Promise<Klippref> {
  const { handling, mal, fran, till, rutor } = rad;
  const id = rorelseId(rad);
  await gor(studio, (tx) => sparaRorelse(tx, {
    id, slug: `rorelse-${nr}`, namn: 'Provrörelse', version: 1, filId: LISTAN, handling, mal, fran, till, bilderPerSekund: LISTA.bilderPerSekund, rutor, handbyte: null,
    bordsform: MATT.form, kalla: 'film', rattighet: 'unclear',
  }));
  return { slag: 'rorelse', id, version: 1 };
}

export const PROVLISTAN = { id: nyttId(601), version: 1 };
/** En låst lista med rörelserna som förval. Den behöver inte gå att spela, så den läggs in förbi `frysSchema`. */
export async function laggInLista({ admin }: Varld, rorelserna: readonly (readonly [Klippref, Schemarad])[]): Promise<void> {
  await laggIn(admin, 'studio.motion_schedules', { ...PROVLISTAN, game_kind: 'blackjack', label: 'Provlistan', table_shape: MATT.form });
  for (const [position, [{ id }, { niva, handling, kravs, mal }]] of rorelserna.entries()) {
    await laggIn(admin, 'studio.motion_schedule_items', {
      schedule_id: PROVLISTAN.id, schedule_version: PROVLISTAN.version, position, level: niva, action: handling, required: kravs, motion_id: id, motion_version: 1,
      ...malfalt(mal), choice: 'forval',
    });
  }
}

const A1 = ({ fran, till }: Schemarad): boolean => fran.namn === 'A1' && till.namn === 'A1';
const handlingen = (handling: string, duger: (rad: Schemarad) => boolean = () => true): Schemarad =>
  raden((rad) => rad.handling === handling && rad.val === 'forval' && duger(rad));
const heltKort = (plats: number): Schemarad => handlingen('ge-kort', ({ mal, kedja }) => mal.plats === plats && mal.hand === 1 && mal.kort === 1 && kedja.length > 1);
/** En lista som går att spela: vilan, vägen till skon och hem, två kort och en handling som inte krävs. */
export const SPELBARA = {
  vila: handlingen('vila', A1), till: handlingen('till-skon', ({ fran }) => fran.namn === 'A1'), fran: handlingen('fran-skon'),
  ettan: heltKort(1), tvaan: heltKort(2), titta: handlingen('titta', A1),
};
type Namn = keyof typeof SPELBARA;
export type Spelbar = Readonly<Record<Namn, Klippref>>;
/** `PROVLISTAN` med de raderna, låst som när dockan läggs in. */
export async function laggInSpelbarLista(v: Varld): Promise<Spelbar> {
  const namnen = Object.keys(SPELBARA) as Namn[];
  const lista: Partial<Record<Namn, Klippref>> = {};
  for (const [nr, namn] of namnen.entries()) lista[namn] = await paketets(v, 401 + nr, SPELBARA[namn]);
  const hel = lista as Spelbar;
  await gor(v.studio, (tx) => frysSchema(tx, {
    ...PROVLISTAN, namn: 'Provlistan', bordsform: MATT.form, tider: BORDETS_TIDER,
    rader: namnen.map((namn) => ({ rad: SPELBARA[namn], rorelse: { id: hel[namn].id, version: 1 } })),
  }));
  return hel;
}
/** Som Lägg ut: dealerns lås ensamt och sedan schemat. */
export const frys = ({ studio }: Varld, dealerId: string = DOCKA): Promise<Schemasvar> => gor(studio, async (tx) => {
  await taDealerlas(tx, dealerId, 'ensamt');
  return frysDealernsSchema(tx, { dealerId, lista: PROVLISTAN });
});

type Gjord = Pick<Schemarad, 'handling' | 'mal' | 'fran' | 'till'>;
/** En egen rörelse hos en dealer, gjord för ett kort. Den är en sekund lång om inget annat sägs. */
export async function egen({ admin }: Varld, nr: number, gjord: Gjord, andrat: { dealerId?: string; rutor?: number; rattighet?: string } = {}): Promise<Klippref> {
  const [id, fil] = [nyttId(nr), nyttId(nr + 300)];
  await laggIn(admin, 'studio.motions', { id, slug: `egen-${nr}`, label: 'Egen rörelse', action: gjord.handling, ...malfalt(gjord.mal), dealer_id: andrat.dealerId ?? DOCKA });
  await nyFil(admin, fil, 'rorelser');
  await laggIn(admin, 'studio.motion_versions', {
    motion_id: id, version: 1, asset_id: fil, fps: 30, frames: andrat.rutor ?? 30, ...ankarfalt(gjord), table_shape: MATT.form, source: 'editor',
    rights: andrat.rattighet ?? 'unclear',
  });
  return { slag: 'rorelse', id, version: 1 };
}
/** Ett filmklipp hos filmdealern, gjort för ett kort. */
export async function film(
  { admin, filmer }: Varld, nr: number, gjord: Gjord, andrat: Partial<Klippuppgift> = {},
): Promise<Klippref> {
  const [id, fil] = [nyttId(nr), nyttId(nr + 300)];
  const uppgift: Klippuppgift = {
    slag: 'film', handling: gjord.handling, mal: gjord.mal, fran: gjord.fran, till: gjord.till, rutor: 30, bilderPerSekund: 30, bordsform: MATT.form,
    kamera: 'kamera-1', rattighet: 'unclear', ...andrat,
  };
  const avtryck = await nyFil(admin, fil, 'filmklipp');
  await laggIn(admin, 'studio.film_clips', {
    id, dealer_id: FILMDEALER, action: uppgift.handling, ...malfalt(uppgift.mal), ...ankarfalt(uppgift), method: 'docka-filmad', frames: uppgift.rutor,
    fps: uppgift.bilderPerSekund, camera: uppgift.kamera, table_shape: uppgift.bordsform, crop: '{}', transparency: 'mask', generation: 'generation-1',
    film_asset_id: fil, rights: uppgift.rattighet,
  });
  filmer.set(id, { dealerId: FILMDEALER, uppgift, avtryck, underkant: false, kanSpelas: uppgift.rattighet !== 'blocked' });
  return { slag: 'film', id };
}

/** Det som innehall/filmklipp gör. Schemapaketet får inte läsa det. */
export const lasFilmen = ({ filmer }: Varld): LasFilm => async (_db, { id, dealerId }) => {
  const klipp = filmer.get(id);
  return klipp && klipp.dealerId === dealerId ? klipp : null;
};

export type Klippvalet = Parameters<typeof sparaKlippval>[1];
/** Sparar ett val. Utan dealer är det dockans för en rörelse och filmdealerns för en film. */
export const valj = (v: Varld, ny: Omit<Klippvalet, 'dealerId'> & { dealerId?: string }): Promise<Valsvar> =>
  gor(v.studio, (tx) => sparaKlippval(tx, { dealerId: ny.klipp.slag === 'film' ? FILMDEALER : DOCKA, ...ny }, lasFilmen(v)));
/** Raderna som ett svar bär. */
export function andrade(svar: Valsvar): readonly Andrad<Valrad>[] {
  assert.ok(svar.utfall !== 'passar_inte', inspect(svar));
  return svar.andrade;
}
/**
 * Begäran som tar tillbaka ett svar: varje rad som den var, med revisionen som den fick. Ett klipp som inte hade någon rad får kortet
 * och valet som kartan visade, och tomma fält.
 */
export const tillbaka = (svar: Valsvar, visad?: Kartklipp): Aterstalld[] => andrade(svar).map(({ fore, efter: { klipp, revision } }) => {
  const innan = fore ?? (visad && { ...visad, hurOfta: null, slutord: null, styrs: false, beskrivning: null, stamning: null });
  assert.ok(innan?.kort, 'raden är ny, och då behövs det som kartan visade');
  const { kort, val, hurOfta, slutord, styrs, beskrivning, stamning } = innan;
  return { klipp, revision, kort, val, hurOfta, slutord, styrs, beskrivning, stamning };
});
export const aterstall = (v: Varld, begarda: readonly Aterstalld[], dealerId: string = DOCKA): Promise<Valsvar> =>
  gor(v.studio, (tx) => aterstallKlippval(tx, { dealerId, rader: begarda }, lasFilmen(v)));
/** Dealerns karta: dockans över `PROVLISTAN`. Filmdealerns är som i innehall/filmklipp, som visar bara det som är kvar. */
export async function lasKartan({ filmer }: Varld, db: Las, dealerId: string = DOCKA): Promise<readonly Kartklipp[]> {
  if (dealerId !== FILMDEALER) return lasDealernsRorelser(db, { dealerId, lista: PROVLISTAN });
  const underlag = [...filmer].map(([id, { uppgift, avtryck, iVersionen: val }]): Urvalsklipp => ({
    klipp: { slag: 'film', id }, uppgift, avtryck, granskning: 'godkand', niva: 1,
    listans: val ? { val, hurOfta: null, slutord: null, beskrivning: null, stamning: null, styrs: false } : null,
  }));
  return urvalet(underlag, await lasKlippval(db, dealerId)).klipp.filter(({ rad }) => rad === null || rad.lage === 'kvar');
}
export type Bort = Omit<Borttagning, 'dealerId' | 'av'> & { dealerId?: string; av?: string };
/** Drar tillbaka eller raderar. Utan dealer är det dockans för en rörelse och filmdealerns för en film. */
export function taBort(v: Varld, bort: Bort): Promise<Borttagen> {
  const val = { dealerId: bort.klipp.slag === 'film' ? FILMDEALER : DOCKA, av: ID.konton.scout, ...bort };
  return gor(v.studio, (tx) => taBortKlipp(tx, val, { film: lasFilmen(v), kartan: (db) => lasKartan(v, db, val.dealerId) }));
}
export const skrivDirektiv = (v: Varld, ny: Partial<Parameters<typeof sparaDirektiv>[1]> & { kort: Klippkort }): Promise<Direktivsvar> =>
  gor(v.studio, (tx) => sparaDirektiv(tx, { dealerId: DOCKA, revision: null, beskrivning: null, stamning: null, lugn: false, ...ny }));

/** Valet för varje klipp hos en dealer, efter klippets id. */
export const valen = async ({ studio }: Varld, dealerId: string = DOCKA): Promise<Record<string, string>> =>
  Object.fromEntries((await lasKlippval(studio, dealerId)).val.map(({ klipp, val, vilande }) => [klipp.id, vilande ? `${val}, vilande` : val]));

/** Varje rad om kort och val, så att ett prov ser att inget är skrivet. */
export async function rader(admin: Fragare): Promise<string[]> {
  const alla: string[] = [];
  for (const tabell of ['clip_cards', 'clip_choices']) {
    const { rows } = await admin.query<{ rad: string }>(`SELECT to_jsonb(r)::text AS rad FROM studio.${tabell} r ORDER BY 1`);
    alla.push(...rows.map(({ rad }) => `${tabell} ${rad}`));
  }
  return alla;
}

/** Jämför koden och statusen, aldrig texten. */
export const medKod = (kod: string, status: number) => (fel: unknown): boolean => {
  assert.ok(fel instanceof SakertFel, String(fel));
  assert.deepEqual([fel.kod, fel.status], [kod, status]);
  return true;
};
export const [OGILTIGT, SAKNAS, INAKTUELL] = [medKod('ogiltigt', 422), medKod('saknas', 404), medKod('inaktuell', 409)] as const;
export const arLagringsfel = (fel: unknown): fel is Lagringsfel => fel instanceof Lagringsfel;
