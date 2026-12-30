// Uppladdningen i fem steg: korta transaktioner, och aldrig ett anrop till leverantören inne i en.
// nu är klockslaget då anropet kom in. Slutanropet använder samma nu i steg 3 och 5.
import { randomUUID } from 'node:crypto';
import type { Las, Tx } from '@scout/grund-databas';
import { FilFel } from './fel.ts';
import { filsokvag, type Slag } from './format.ts';
import { kravId, kravInnehall, kravSlag, lasFil, registreraFil } from './register.ts';
import type { Fil, Filprov, PrivatLager, Tillstand, Tillstandsrad, Utfardare } from './typer.ts';

const GILTIG_MS = 15 * 60_000;
const NYCKELFALT = 'token';

/** Alla bevis som provaUppladdning har gett. Ett påhittat finns inte här, inte heller en kopia. */
const UTFARDADE = new WeakSet<Filprov>();

/** 1. Skriver raden. Den ska vara sparad innan leverantören ger en nyckel. */
export async function bestallTillstand(
  tx: Tx,
  begaran: {
    slag: Slag;
    personId: string | null;
    sha256: string;
    bytes: number;
    contentType: string;
    skapadAv: string;
    nu: Date;
  },
): Promise<Tillstandsrad> {
  const { slag, personId, sha256, bytes, contentType, skapadAv, nu } = begaran;
  kravId(skapadAv);
  kravInnehall(begaran);
  kravSlag(slag, personId);
  // Riggen ligger i repot och laddas aldrig upp.
  if (slag === 'rigg') throw new FilFel('ogiltigt');

  // Tillståndets id blir filens id. Varje tillstånd får alltså en egen sökväg och kan aldrig skriva på en gammal fil.
  const id = randomUUID();
  const path = filsokvag(slag, id, sha256, contentType);
  const gallerTill = new Date(nu.getTime() + GILTIG_MS);
  await tx.query(
    `INSERT INTO studio.upload_permits (id, path, kind, person_id, sha256, bytes, content_type, created_by, created_at, expires_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [id, path, slag, personId, sha256, bytes, contentType, skapadAv, nu, gallerTill],
  );
  return { id, path, sha256, bytes, contentType, gallerTill };
}

/** 2. Efter commit, utan transaktion. */
export async function hamtaNyckel(utfardare: Utfardare, rad: Tillstandsrad): Promise<Tillstand> {
  const { id, path, contentType, bytes, gallerTill } = rad;
  let nyckel: string;
  try {
    nyckel = await utfardare({ path, contentType, bytes, gallerTill });
  } catch (fel) {
    // Leverantörens text kan bära en adress eller en nyckel. FilFel släpper bara igenom felkoden.
    throw new FilFel('lagring', { orsak: fel });
  }
  if (!nyckel.trim()) throw new FilFel('lagring');
  return { id, path, gallerTill, [NYCKELFALT]: nyckel };
}

type Rad = {
  id: string;
  path: string;
  kind: Slag;
  person_id: string | null;
  sha256: string;
  bytes: number;
  content_type: string;
  expires_at: Date;
  finished_at: Date | null;
};

/** Bara egna tillstånd. Ett utgånget ger inaktuell, om det inte redan är avslutat. */
async function lasEgetTillstand(
  db: Las,
  { tillstandId, skapadAv, nu }: { tillstandId: string; skapadAv: string; nu: Date },
  las: '' | 'FOR NO KEY UPDATE' = '',
): Promise<Rad> {
  kravId(tillstandId);
  kravId(skapadAv);
  const { rows } = await db.query<Rad>(
    `SELECT id, path, kind, person_id, sha256, bytes, content_type, expires_at, finished_at
     FROM studio.upload_permits WHERE id = $1 AND created_by = $2 ${las}`,
    [tillstandId, skapadAv],
  );
  const [rad] = rows;
  if (!rad) throw new FilFel('saknas');
  if (!rad.finished_at && rad.expires_at.getTime() <= nu.getTime()) throw new FilFel('inaktuell');
  return rad;
}

/** 3. När filen är uppe: läs raden. Ett avslutat tillstånd går igenom, så att den som inte fick svaret kan fråga igen. */
export async function lasTillstand(
  db: Las,
  begaran: { tillstandId: string; skapadAv: string; nu: Date },
): Promise<Tillstandsrad> {
  const { id, path, sha256, bytes, content_type, expires_at } = await lasEgetTillstand(db, begaran);
  return { id, path, sha256, bytes, contentType: content_type, gallerTill: expires_at };
}

/** 4. Utan transaktion. Får ta den tid det tar. */
export async function provaUppladdning(
  lager: Pick<PrivatLager, 'provaInnehall'>,
  rad: Tillstandsrad,
  avbryt?: AbortSignal,
): Promise<Filprov> {
  // Beviset bär värdena som de var när läsningen började, också om raden ändras under tiden.
  const { path, sha256, bytes, contentType } = rad;
  await lager.provaInnehall({ store: 'blob', path, sha256, bytes, contentType }, avbryt);
  const prov = Object.freeze({ path, sha256, bytes, contentType }) as Filprov;
  UTFARDADE.add(prov);
  return prov;
}

/** 5. Kort transaktion: låser tillståndet, jämför med provet och registrerar. */
export async function slutforUppladdning(
  tx: Tx,
  begaran: { tillstandId: string; skapadAv: string; prov: Filprov; nu: Date },
): Promise<Fil> {
  const { prov, nu } = begaran;
  if (!UTFARDADE.has(prov)) throw new FilFel('nekad');
  // Den andra av två samtidiga väntar här och ser sedan att tillståndet är avslutat.
  const rad = await lasEgetTillstand(tx, begaran, 'FOR NO KEY UPDATE');
  const { id, path, sha256, bytes, content_type: contentType } = rad;
  if (prov.path !== path || prov.sha256 !== sha256 || prov.bytes !== bytes || prov.contentType !== contentType) {
    throw new FilFel('inaktuell');
  }
  if (rad.finished_at) return lasFil(tx, id);

  const fil = await registreraFil(tx, { id, slag: rad.kind, store: 'blob', path, sha256, bytes, contentType, personId: rad.person_id });
  await tx.query('UPDATE studio.upload_permits SET finished_at = $2 WHERE id = $1', [id, nu]);
  return fil;
}

/**
 * När det sista tillståndet för sökvägen går ut. Använda och utgångna räknas också: leverantörens nyckel lever sin tid ut
 * även när filen redan är registrerad. Raderingen i etapp 6 väntar till efter den tiden.
 */
export async function sistaTillstand(db: Las, path: string): Promise<Date | null> {
  const { rows } = await db.query<{ sista: Date | null }>(
    'SELECT max(expires_at) AS sista FROM studio.upload_permits WHERE path = $1',
    [path],
  );
  return rows[0]?.sista ?? null;
}
