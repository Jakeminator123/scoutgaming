// Var kortet är i klippet som ett led blir, och rutan där det landar. Räknas ur ledets knutar och rörelsen som filmen följer, aldrig ur
// bilden. Går det inte att räkna blir svaret nej: en plats gissas aldrig.
import { provaKortspar } from '@scout/innehall-filmklipp/kontroll';
import { kortsparUrKnutar } from '@scout/innehall-filmklipp/kortspar';
import type { Kortspar } from '@scout/innehall-filmklipp/format';
import type { Snittled } from '@scout/innehall-filmklipp/tagning';
import type { Spar } from '@scout/innehall-rorelser/format';
import type { Schemarad } from '@scout/innehall-rorelsescheman/format';
import { arFilensFel, type Val } from './filer.ts';
import { arPaketfel, type oppnaSparkalla } from './sparkalla.ts';

/** `spar` är null när ledet inte har något kort. `slappruta` räknas från ledets första ruta, och är null när inget landar i ledet. */
export type Raknat = { readonly spar: Kortspar | null; readonly slappruta: number | null };
type Kortled = Pick<Snittled, 'kort' | 'forsta' | 'sista' | 'rorelse' | 'knutar'>;

/** Hörnen i tusendelar av en millimeter. Avrundningen gör filen mindre, och lika på varje dator. */
const avrunda = (tal: number): number => Math.round(tal * 1e6) / 1e6;
const avrundat = ({ drag, ...resten }: Kortspar): Kortspar => ({
  ...resten,
  drag: drag.map(({ nr, rutor }) => ({
    nr, rutor: rutor.map((horn) => horn && ([0, 1, 2, 3] as const).map((i) => horn[i].map(avrunda)) as unknown as typeof horn),
  })),
});

/** Filmrutan där kortet landar, null när ingen landning finns i ledet, och `okand` när den inte går att säga. */
function landningen({ rorelse, knutar }: Kortled, rests: number | undefined): number | null | 'okand' {
  const inre = knutar.slice(1, -1);
  // Utan en landning i rörelsen är en ensam inre knut kortets. Är de flera vet ingen vilken som är det här kortets.
  if (rests === undefined || !rorelse) return inre.length > 1 ? 'okand' : (inre[0]?.filmruta ?? null);
  if (rests <= rorelse.forsta || rests > rorelse.sista) return null;
  return knutar.find(({ rorelseruta }) => rorelseruta === rests)?.filmruta ?? 'okand';
}

/** `spar` är rörelsen som ledet följer, och null när paketet inte har den. Svaret är null när ledet har ett kort vars plats är okänd. */
export function raknaKort(led: Kortled, spar: Spar | null, bilderPerSekund: number): Raknat | null {
  const landat = landningen(led, led.kort === null ? undefined : spar?.rests);
  if (led.kort === null) return { spar: null, slappruta: landat === null || landat === 'okand' ? null : landat - led.forsta };
  if (!led.rorelse || !spar || landat === 'okand') return null;
  let raknat: Kortspar;
  try {
    raknat = avrundat(kortsparUrKnutar(spar, led, bilderPerSekund));
  } catch {
    // Meningen säger vad i rörelsen som inte stämmer. Jobbet säger bara att platsen är okänd.
    return null;
  }
  const slappruta = landat === null ? null : landat - led.forsta;
  // Kortet landar, men rörelsen säger inte var.
  if (slappruta !== null && !raknat.drag.some(({ rutor }) => rutor[slappruta])) return null;
  if (provaKortspar(raknat, { rutor: led.sista - led.forsta + 1, bilderPerSekund }).length > 0) return null;
  return { spar: raknat, slappruta };
}

/**
 * Läser rörelserna som leden följer, en film i taget. Null när paketet inte har filmen, eller när spåret saknas eller är trasigt: då går
 * klippet att göra en annan gång. Svarar lagret inte kastas felet.
 */
export function sparlasare(val: Val, oppna: typeof oppnaSparkalla): (avtryck: string) => Promise<Spar | null> {
  let kallan: ReturnType<typeof oppnaSparkalla> | undefined;
  return async (avtryck) => {
    try {
      // Källan läser bara filmernas avtryck ur raden.
      const rad = { kedja: [{ avtryck }] } as unknown as Schemarad;
      const spar = await (await (kallan ??= oppna(val)))(rad, val.avbryt);
      return spar.klipp(avtryck);
    } catch (fel) {
      if (arPaketfel(fel) || arFilensFel(fel)) return null;
      throw fel;
    }
  };
}
