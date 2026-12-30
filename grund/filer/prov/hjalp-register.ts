// Hjälp till proven av registret och uppladdningen. Fixturen har ingen person, och dess filer har gamla sökvägar.
import { type Databaspool, type Fragare, type Tidsgranser, transaktion } from '@scout/grund-databas';
import { ID, laggInFixtur } from '@scout/prov-fixtur';
import { FilFel, type FilFelKod } from '../fel.ts';
import { filsokvag, type Slag } from '../format.ts';
import { bestallTillstand, lasTillstand, provaUppladdning, slutforUppladdning } from '../tillstand.ts';
import type { Fil, PrivatLager, Tillstandsrad } from '../typer.ts';
import { avtryck } from './hjalp-lager.ts';

export { avtryck };

export const nyttId = (nr: number): string => `00000000-0000-4000-8000-000000000${nr}`;
export const PERSON = nyttId(941);
export const SKAPARE = ID.konton.scout;
export const MINUT = 60_000;
export const efter = (tid: Date, ms: number): Date => new Date(tid.getTime() + ms);

/** Jämför på koden, aldrig på text. */
export const medKod = (kod: FilFelKod) => (fel: unknown): boolean => fel instanceof FilFel && fel.kod === kod;

/** Fixturen och en person. Kräver superanvändaren. */
export async function laggInUnderlag(pool: Databaspool): Promise<void> {
  await laggInFixtur(pool);
  await pool.query("INSERT INTO studio.persons (id, slug, label, created_by) VALUES ($1, 'person-941', 'Person 941', $2)", [PERSON, SKAPARE]);
}

/** En bakgrund i det privata lagret, om inget annat sägs. Sökvägen följer med det som ändras. */
export function nyFil(andrat: Partial<Fil> = {}): Fil {
  const fil = { id: nyttId(901), slag: 'bakgrunder' as Slag, store: 'blob' as const, sha256: avtryck('bild'), bytes: 4, contentType: 'image/webp', personId: null, ...andrat };
  return { ...fil, path: andrat.path ?? filsokvag(fil.slag, fil.id, fil.sha256, fil.contentType) };
}

export const antalFiler = async (fragare: Fragare): Promise<unknown> =>
  (await fragare.query('SELECT count(*) AS n FROM studio.assets')).rows[0]?.n;
export const antalTillstand = async (fragare: Fragare): Promise<unknown> =>
  (await fragare.query('SELECT count(*) AS n FROM studio.upload_permits')).rows[0]?.n;

/** Ett lager som bara kan pröva innehåll. Filerna ligger i minnet, och svaret kan dröja. */
export function pahittatLager(droj: () => Promise<unknown> = async () => {}) {
  const filer = new Map<string, { innehall: string; contentType: string }>();
  const lager: Pick<PrivatLager, 'provaInnehall'> = {
    async provaInnehall(post) {
      await droj();
      const fil = filer.get(post.path);
      if (!fil) throw new FilFel('saknas');
      const { innehall, contentType } = fil;
      if (post.store !== 'blob' || avtryck(innehall) !== post.sha256 || Buffer.byteLength(innehall) !== post.bytes || contentType !== post.contentType) {
        throw new FilFel('inaktuell');
      }
    },
  };
  return { lager, laggUpp: (path: string, innehall: string, contentType = 'image/webp') => filer.set(path, { innehall, contentType }) };
}

/** Beställer ett tillstånd för en bakgrund, om inget annat sägs. */
export const bestall = (
  pool: Databaspool,
  innehall: string,
  nu: Date,
  andrat: Partial<Parameters<typeof bestallTillstand>[1]> = {},
  granser?: Tidsgranser,
): Promise<Tillstandsrad> =>
  transaktion(
    pool,
    (tx) =>
      bestallTillstand(tx, {
        slag: 'bakgrunder',
        personId: null,
        sha256: avtryck(innehall),
        bytes: Buffer.byteLength(innehall),
        contentType: 'image/webp',
        skapadAv: SKAPARE,
        nu,
        ...andrat,
      }),
    granser ? { granser } : {},
  );

/** Steg 3 till 5, som rutten gör dem: läs, pröva utan transaktion och slutför. */
export async function slutanrop(
  pool: Databaspool,
  lager: Pick<PrivatLager, 'provaInnehall'>,
  tillstandId: string,
  nu: Date,
  { skapadAv = SKAPARE, granser }: { skapadAv?: string; granser?: Tidsgranser } = {},
): Promise<Fil> {
  const rad = await lasTillstand(pool, { tillstandId, skapadAv, nu });
  const prov = await provaUppladdning(lager, rad);
  return transaktion(pool, (tx) => slutforUppladdning(tx, { tillstandId, skapadAv, prov, nu }), granser ? { granser } : {});
}
