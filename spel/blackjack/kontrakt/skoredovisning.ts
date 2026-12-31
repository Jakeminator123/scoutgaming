// Svaret på frågan om en sko var blandad före första kortet och aldrig ändrad, och prövningen av det svaret.
// Kärnan har redan en typ som heter Skobevis: det är själva beviset, och här ligger det i proof.
import { lasare } from './lage.ts';

export type Skoredovisning = {
  status: 'open' | 'verified' | 'incomplete' | 'failed'; skoId: string; commitment: string;
  oppnad: number; stangd: number | null;
  /** Finns bara när status är verified. */
  proof?: unknown;
  /** Vilken spelversion varje runda ur skon spelades med. */
  sparning:
    | { status: 'verified'; references: readonly { roomId: string; shoeId: string; roundId: string; configVersion: number }[] }
    | { status: 'unavailable' | 'failed'; reason: string };
};

/** Svaret på skobevisrutten: skorna vid bordet, och redovisningen av den som frågan valde. */
export type Skobevissvar = {
  skor: readonly { skoId: string; commitment: string; oppnad: number; stangd: number | null }[];
  vald: Skoredovisning | null;
};

const { fel, formen, ett, post, text, uuid, tal, kanske, lista } = lasare('svar_ogiltigt');
const atagandet = formen(/^[a-f0-9]{64}$/);
const tiden = (varde: unknown): number => tal(varde);
const utfallet = ett<Skoredovisning['status']>('open', 'verified', 'incomplete', 'failed');
const sparat = ett<Skoredovisning['sparning']['status']>('verified', 'unavailable', 'failed');
/** Listan har bordets senaste skor, och en sko räcker aldrig till fler rundor än den har kort. */
const FLEST_SKOR = 50;
const FLEST_RUNDOR = 416;

function skon(varde: unknown): Skobevissvar['skor'][number] {
  const { skoId, commitment, oppnad, stangd } = post(varde);
  return { skoId: uuid(skoId), commitment: atagandet(commitment), oppnad: tiden(oppnad), stangd: kanske(stangd, tiden) };
}

/** Beviset lämnas som det är. Det är dess text som hashas, så ett borttaget fält hade gjort det falskt. */
function beviset(varde: unknown, { skoId, commitment }: { skoId: string; commitment: string }): unknown {
  const bevis = post(varde);
  return bevis.shoeId === skoId && bevis.commitment === commitment && bevis.closed === true ? varde : fel();
}
function sparningen(varde: unknown, status: Skoredovisning['status'], sko: string): Skoredovisning['sparning'] {
  const ratt = post(varde);
  const utfall = sparat(ratt.status);
  if (utfall !== 'verified') return { status: utfall, reason: text(ratt.reason) };
  if (status !== 'verified') fel();
  const references = lista(ratt.references, (rad) => {
    const { roomId, shoeId, roundId, configVersion } = post(rad);
    return { roomId: uuid(roomId), shoeId: shoeId === sko ? sko : fel(), roundId: uuid(roundId), configVersion: tal(configVersion, 1) };
  }, FLEST_RUNDOR);
  return { status: utfall, references };
}

/**
 * Kastar KontraktFel svar_ogiltigt. Beviset följer med när, och bara när, status är verified: en öppen sko visar bara sitt
 * åtagande, och ett bevis som inte höll visas aldrig som ett bevis. Här prövas formen. Om beviset stämmer avgör servern.
 */
export function tolkaSkoredovisning(varde: unknown): Skoredovisning {
  const ratt = post(varde);
  const status = utfallet(ratt.status);
  const sko = skon(ratt);
  if ((status === 'open') !== (sko.stangd === null) || (status === 'verified') !== (ratt.proof !== undefined)) fel();
  return {
    status, ...sko, ...(status === 'verified' ? { proof: beviset(ratt.proof, sko) } : {}), sparning: sparningen(ratt.sparning, status, sko.skoId),
  };
}

/** Kastar KontraktFel svar_ogiltigt. Raderna i skor bär aldrig ett bevis. */
export function tolkaSkobevissvar(varde: unknown): Skobevissvar {
  const { skor, vald } = post(varde);
  return { skor: lista(skor, skon, FLEST_SKOR), vald: kanske(vald, tolkaSkoredovisning) };
}
