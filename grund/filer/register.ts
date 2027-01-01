// Raderna i studio.assets. Registret känner inte till bolag: en bakgrund är en fil och en rad, hur många scener den än visas i.
import type { Las, Tx } from '@scout/grund-databas';
import { FilFel } from './fel.ts';
import { FILTYPER, lasFilsokvag, provaFilpost, SLAG, type Slag, STORSTA_FIL } from './format.ts';
import type { Fil } from './typer.ts';

export const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const AVTRYCK = /^[0-9a-f]{64}$/;
/** Samma tal som spärren på studio.assets.path. */
const LANGSTA_SOKVAG = 1024;

/** Prövas före frågan. Ett fel ur databasen hade fällt hela transaktionen och saknat en egen kod. */
export function kravId(id: string): void {
  if (!UUID.test(id)) throw new FilFel('felformad');
}

/** Avtryck, storlek och filtyp var för sig, så att koden säger vad som är fel. */
export function kravInnehall({ sha256, bytes, contentType }: Pick<Fil, 'sha256' | 'bytes' | 'contentType'>): void {
  if (!AVTRYCK.test(sha256) || !Number.isSafeInteger(bytes) || bytes < 1) throw new FilFel('felformad');
  if (bytes > STORSTA_FIL) throw new FilFel('for_stor');
  if (!Object.hasOwn(FILTYPER, contentType)) throw new FilFel('fel_typ');
}

/** Slaget finns, och slaget personer säger vems filen är. Annars hittar raderingen den aldrig. */
export function kravSlag(slag: Slag, personId: string | null): void {
  if (personId !== null) kravId(personId);
  if (!SLAG.includes(slag) || (slag === 'personer' && personId === null)) throw new FilFel('ogiltigt');
}

function kravFil(fil: Fil): void {
  const { store, path, slag, id, personId } = fil;
  // Först av allt: en persons fil får bara ligga i det privata lagret. Databasen har samma spärr: assets_person_private.
  if (store !== 'blob' && (personId !== null || slag === 'personer')) throw new FilFel('nekad');
  kravId(id);
  kravInnehall(fil);
  kravSlag(slag, personId);
  if (store === 'repo') {
    if (path.length < 1 || path.length > LANGSTA_SOKVAG) throw new FilFel('ogiltigt');
    return;
  }
  // rigg har ingen sökväg i lagren och går därför bara i repo.
  const delar = provaFilpost(fil) && lasFilsokvag(path);
  if (delar?.slag !== slag || delar.id !== id) throw new FilFel('ogiltigt');
}

export const KOLUMNER = 'id, kind, store, path, sha256, bytes, content_type, person_id';
export type Filrad = {
  id: string;
  kind: Slag;
  store: Fil['store'];
  path: string;
  sha256: string;
  bytes: number;
  content_type: string;
  person_id: string | null;
};

export const tillFil = ({ id, kind, store, path, sha256, bytes, content_type, person_id }: Filrad): Fil => ({
  id,
  slag: kind,
  store,
  path,
  sha256,
  bytes,
  contentType: content_type,
  personId: person_id,
});

const FALT = ['id', 'slag', 'store', 'path', 'sha256', 'bytes', 'contentType', 'personId'] as const;
const sammaFil = (a: Fil, b: Fil): boolean => FALT.every((falt) => a[falt] === b[falt]);

/** Samma fil en gång till ger samma rad. Annat innehåll på samma id eller sökväg ger inaktuell. En borttagen fil kommer aldrig tillbaka. */
export async function registreraFil(tx: Tx, fil: Fil): Promise<Fil> {
  kravFil(fil);
  // Skriver någon annan samma rad just nu väntar satsen tills den är sparad eller borta.
  const { rows: nya } = await tx.query<Filrad>(
    `INSERT INTO studio.assets (${KOLUMNER}) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT DO NOTHING RETURNING ${KOLUMNER}`,
    [fil.id, fil.slag, fil.store, fil.path, fil.sha256, fil.bytes, fil.contentType, fil.personId],
  );
  if (nya[0]) return tillFil(nya[0]);

  const { rows } = await tx.query<Filrad & { borttagen: boolean }>(
    `SELECT ${KOLUMNER}, delete_requested_at IS NOT NULL AS borttagen FROM studio.assets WHERE id = $1 OR (store = $2 AND path = $3)`,
    [fil.id, fil.store, fil.path],
  );
  // Två rader: id:t hör till en fil och sökvägen till en annan.
  const [finns] = rows;
  if (!finns || rows.length > 1 || !sammaFil(tillFil(finns), fil)) throw new FilFel('inaktuell');
  if (finns.borttagen) throw new FilFel('saknas');
  return tillFil(finns);
}

/** En okänd fil, en borttagen och en på väg bort ger alla saknas. Sökvägens form prövas inte: repo har egna sökvägar. */
export async function lasFil(db: Las, id: string): Promise<Fil> {
  kravId(id);
  const { rows } = await db.query<Filrad>(
    `SELECT ${KOLUMNER} FROM studio.assets WHERE id = $1 AND delete_requested_at IS NULL`,
    [id],
  );
  if (!rows[0]) throw new FilFel('saknas');
  return tillFil(rows[0]);
}

/** Varje rad blir ett anrop till leverantören hos den som prövar dem. Tjugo tillfällen räcker för att se att lagret är fel, och håller starten kort. */
const FLEST_NYASTE = 20;

/**
 * De senast registrerade filerna i det privata lagret, nyast först, utan dem som är begärda bort. Läser bara registret och
 * frågar aldrig leverantören. Ett antal som inte är ett heltal från 1 till 20 ger felformad.
 *
 * Jobben sparar raden före filen, så ett avbrott lämnar rader utan fil. Alla rader ur en transaktion har samma created_at, och bara en
 * av dem kommer med. Annars hade en enda avbruten omgång kunnat fylla hela svaret.
 */
export async function nyastePrivata(db: Las, antal: number): Promise<readonly Fil[]> {
  if (!Number.isSafeInteger(antal) || antal < 1 || antal > FLEST_NYASTE) throw new FilFel('felformad');
  const { rows } = await db.query<Filrad>(
    `SELECT DISTINCT ON (created_at) ${KOLUMNER} FROM studio.assets
     WHERE store = 'blob' AND delete_requested_at IS NULL AND deleted_at IS NULL
     ORDER BY created_at DESC, id LIMIT $1`,
    [antal],
  );
  return rows.map(tillFil);
}
