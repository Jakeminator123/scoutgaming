// Det första Scout-kontot. Databasfunktionen i schema/002-forsta-konto.sql skapar det, en enda gång.
import { saktDatabasfel } from './fel.ts';
import { hashaLosenord } from './losenord.ts';
import { Installationsfel } from './schemafiler.ts';
import type { ForstaKonto, Fragare } from './typer.ts';

// eslint-disable-next-line no-control-regex
const STYRTECKEN = /[\u0000-\u001f\u007f-\u009f]/;
/** Samma lägsta längd som den personal som väljer sitt lösenord själv, se LOSENORD i grund/konton. Ägarens beslut 31 december 2026. */
const KORTAST = 8;

/** Felet säger vilken regel som bröts, aldrig vad som skrevs. */
function provaKonto({ anvandarnamn, visningsnamn, losenord }: ForstaKonto): void {
  const nej = (skal: string): never => {
    throw new Installationsfel('ogiltigt_val', skal);
  };
  if (!/^[a-z][a-z0-9._-]{2,63}$/.test(anvandarnamn)) {
    nej('Användarnamnet ska ha 3 till 64 tecken: gemener a till z, siffror, punkt, streck och understreck, med en bokstav först.');
  }
  const langd = [...visningsnamn].length;
  if (langd < 2 || langd > 40 || visningsnamn !== visningsnamn.trim() || STYRTECKEN.test(visningsnamn)) {
    nej('Visningsnamnet ska ha 2 till 40 tecken utan blanksteg i kanterna.');
  }
  if (losenord.length < KORTAST || losenord.length > 256 || STYRTECKEN.test(losenord)) {
    nej(`Lösenordet ska ha ${KORTAST} till 256 tecken utan styrtecken.`);
  }
}

/** Skapar kontot om databasen saknar ett Scout-konto. Finns ett ändras ingenting. */
export async function skapaForstaScoutkonto(fragare: Fragare, konto: ForstaKonto): Promise<{ skapat: boolean }> {
  provaKonto(konto);
  const { salt, hash } = await hashaLosenord(konto.losenord);
  try {
    const { rows } = await fragare.query<{ skapat: boolean }>(
      'SELECT identity.create_first_scout_account($1, $2, $3, $4) AS skapat',
      [konto.anvandarnamn, konto.visningsnamn, salt, hash],
    );
    return { skapat: rows[0]?.skapat === true };
  } catch (fel) {
    // Databasens feldetalj kan visa hela raden, med salt och hash.
    throw saktDatabasfel(fel);
  }
}
