// Kopplingen till spelservern, för proxyn och för sidorna som frågar den från servern.
// Filen läser inte miljo.ts, för då följer databasen med in i proxyn och varje anrop.
import { IngressFel, lasIngress, lasLokalIngress, type Ingress } from '@scout/grund-ingress';

/** Den egna datorn godtas bara när miljön uttryckligen säger det. Läget gissas aldrig ur adresserna. */
function lasUppgifter(): Ingress | null {
  if (process.env.INGRESS_LAGE !== 'lokalt') return lasIngress(process.env);
  // Next kör varje bygge som production, också på den egna datorn, så NODE_ENV säger inget här. Alla andra tecken på molnet prövas.
  const { NODE_ENV: _miljo, ...resten } = process.env;
  return lasLokalIngress(resten);
}

/** null: spelet är inte kopplat, eller fel kopplat. I proxyn går anropet då vidare till vår egen 404. */
export function lasKoppling(): Ingress | null {
  try {
    return lasUppgifter();
  } catch (fel) {
    if (!(fel instanceof IngressFel)) throw fel;
    // Bara variabelns namn, aldrig värdet.
    console.error(`Spelservern är inte kopplad: ${fel.kod} ${fel.variabel}`);
    return null;
  }
}
