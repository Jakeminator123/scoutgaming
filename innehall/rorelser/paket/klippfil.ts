// Ett klipps spår som en egen JSON-fil i det privata lagret: överst formatets nummer, filmens avtryck, höftens punkt och
// numret på bilden vid skon, och sedan en rad per ruta. En ruta har samma fält som en rad i paketets spår och prövas av samma
// kod. Bara formatets fält skrivs, så paketets id:n och filnamn följer aldrig med.
//
// En sparad fil ändras aldrig. SPARFORMAT höjs när en fil som redan kan ligga i ett lager skulle få annat innehåll, och då får
// varje klipp en ny fil. Ett nytt valfritt fält som utelämnas när det saknas höjer det inte.
import { rutaUr, type Rad } from './format.ts';
import { filmpekare, type Klippruta, type Sparkalla } from './kalla.ts';
import { lasPost, Paketfel, SPARGRANSER } from './las.ts';

export const SPARFORMAT = 1;

export type Klippfil = Pick<Sparkalla, 'hoft' | 'skon'> & { readonly rutor: readonly Klippruta[] };

/** Finns i Node 24, men inte i typerna för es2024. */
const { rawJSON } = JSON as unknown as { readonly rawJSON: (text: string) => unknown };
/** JSON skriver minus noll som noll. Alla andra tal blir redan exakt desamma. */
const exakt = (_: string, v: unknown): unknown => (Object.is(v, -0) ? rawJSON('-0') : v);

export function skrivKlippfil(film: string, { hoft, skon, klipp }: Sparkalla): Uint8Array {
  const huvud = JSON.stringify({ format: SPARFORMAT, film, hoft, skon, rutor: [] }, exakt).slice(0, -2);
  const rutor = klipp(film).map(({ bild, ruta, synlig }) => JSON.stringify({ id: bild, f: rutaUr(ruta), synlig }, exakt));
  return Buffer.from(`${huvud}\n${rutor.join(',\n')}\n]}\n`);
}

const arPunkt = (v: unknown): v is number[] => Array.isArray(v) && v.length === 3 && v.every((x) => Number.isFinite(x));
const arBild = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

function prova(innehall: Uint8Array, film: string, antal: number): Klippfil {
  const text = Buffer.from(innehall.buffer, innehall.byteOffset, innehall.byteLength).toString('utf8');
  const lang = text.split('\n').findIndex((rad) => rad.length > SPARGRANSER.rad);
  if (lang >= 0) throw new Paketfel(`rad ${lang + 1} i spårfilen är längre än ${SPARGRANSER.rad} tecken.`);
  let v: Readonly<Record<string, unknown>> | null;
  try {
    v = JSON.parse(text);
  } catch {
    // Felet bär text ur filen, så det visas inte.
    throw new Paketfel('spårfilen är inte giltig JSON.');
  }
  if (v?.['format'] !== SPARFORMAT) throw new Paketfel('spårfilen har ett annat format.');
  if (v['film'] !== film) throw new Paketfel('spårfilen hör till en annan film.');
  const { hoft, skon, rutor } = v;
  if (!arPunkt(hoft)) throw new Paketfel('höftens punkt i spårfilen saknas eller har fel form.');
  if (skon !== null && !arBild(skon)) throw new Paketfel('numret på bilden vid skon i spårfilen saknas eller har fel form.');
  if (!Array.isArray(rutor) || rutor.length !== antal) throw new Paketfel('spårfilen har inte lika många rutor som listan.');
  return { hoft, skon, rutor: rutor.map((ruta, n) => lasPost(ruta, `ruta ${n} i spårfilen`)) };
}

/** `rad` är filmens rad i listan. Felet pekar ut filmen med den, och bär aldrig text ur filen. */
export function lasKlippfil(innehall: Uint8Array, rad: Rad): Klippfil {
  try {
    return prova(innehall, rad.avtryck, rad.rutor);
  } catch (fel) {
    throw fel instanceof Paketfel ? new Paketfel(fel.message, filmpekare(rad)) : fel;
  }
}
