// Spelarens val av bakgrund och bord: vad som går att välja, vad webbläsaren minns och bytet i scenen. Ren kod, utan webbläsarens typer.
//
// Valet är bara bild. Det läser aldrig läget, skickar inget kommando och kastar aldrig. Listan kommer från servern, och ett id som
// inte står i den ger förvalet: webbläsaren kan bära vad som helst, också ett annat bolags id.
import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import type { Bord } from '@scout/innehall-bord/format';
import type { Uppspelare } from '@scout/visning-scen3d';

/** namn är null för en bakgrund som inte längre finns i bolagets scener. */
export type Bakgrundsrad = { readonly id: string; readonly namn: string | null; readonly visning: Bakgrundsvisning };
/** Den första i varje lista är förvalet. Ingen av dem är tom. */
export type Utseendelista = { readonly bakgrunder: readonly Bakgrundsrad[]; readonly bord: readonly Bord[] };
/** null: förvalet. */
export type Sparat = { readonly bakgrund: string | null; readonly bord: string | null };
/** Det valet använder av webbläsarens localStorage. */
export type Lagring = { getItem(nyckel: string): string | null; setItem(nyckel: string, varde: string): void };
/** Det som scenen visar. */
export type Visat = { readonly bakgrund: Bakgrundsvisning; readonly bord: Bord };

/** En enda nyckel för alla bord. */
export const NYCKEL = 'scout-blackjack-utseende';
export const FORVALET: Sparat = { bakgrund: null, bord: null };

/** Listan när det finns något att välja, annars null: ett ensamt val är inget val. */
export const attValja = (lista: Utseendelista | null | undefined): Utseendelista | null =>
  (lista && lista.bakgrunder.length > 0 && lista.bord.length > 0 && lista.bakgrunder.length + lista.bord.length > 2 ? lista : null);

/** Trasig text och fel typer ger förvalet. Varje del prövas för sig. */
export function lasSparat(text: string | null): Sparat {
  try {
    const varde = JSON.parse(text ?? 'null') as Partial<Record<keyof Sparat, unknown>> | null;
    const del = (namn: keyof Sparat): string | null => (typeof varde?.[namn] === 'string' ? varde[namn] : null);
    return { bakgrund: del('bakgrund'), bord: del('bord') };
  } catch {
    return FORVALET;
  }
}

const rad = <T extends { readonly id: string }>(rader: readonly T[], id: string | null): T => rader.find((en) => en.id === id) ?? rader[0]!;
/** Raden för varje del. Ett id som inte står i listan ger den första. */
export const valtUtseende = (lista: Utseendelista, sparat: Sparat): { bakgrund: Bakgrundsrad; bord: Bord } =>
  ({ bakgrund: rad(lista.bakgrunder, sparat.bakgrund), bord: rad(lista.bord, sparat.bord) });
/** Det som scenen ska visa. Förvalet är scenens egna delar, så att den som inte har valt något aldrig får ett byte. */
export function visasNu({ bakgrund, bord }: Visat, lista: Utseendelista | null, sparat: Sparat): Visat {
  if (!lista) return { bakgrund, bord };
  const valt = valtUtseende(lista, sparat);
  return { bakgrund: valt.bakgrund === lista.bakgrunder[0] ? bakgrund : valt.bakgrund.visning, bord: valt.bord === lista.bord[0] ? bord : valt.bord };
}

/**
 * Valet, för useSyncExternalStore: `las` ger samma objekt tills något ändras. Går webbläsarens lagring inte att läsa eller skriva
 * gäller valet under besöket.
 */
export function skapaUtseendeval(lagring: () => Lagring): {
  las(): Sparat; lyssna(ritaOm: () => void): () => void; valj(lista: Utseendelista, del: keyof Sparat, id: string): void;
} {
  const lyssnare = new Set<() => void>();
  let nu: Sparat | null = null;
  function las(): Sparat {
    if (nu) return nu;
    try {
      nu = lasSparat(lagring().getItem(NYCKEL));
    } catch {
      nu = FORVALET;
    }
    return nu;
  }
  return {
    las,
    lyssna(ritaOm) {
      lyssnare.add(ritaOm);
      return () => { lyssnare.delete(ritaOm); };
    },
    valj(lista, del, id) {
      const rader: readonly { readonly id: string }[] = del === 'bakgrund' ? lista.bakgrunder : lista.bord;
      if (!rader.some((en) => en.id === id)) return;
      // Det första är förvalet. Det sparas som tomt, så att nästa byte hos bolaget syns.
      nu = { ...las(), [del]: id === rader[0]!.id ? null : id };
      try {
        lagring().setItem(NYCKEL, JSON.stringify(nu));
      } catch {
        // Full eller avstängd lagring.
      }
      for (const ritaOm of lyssnare) ritaOm();
    },
  };
}

/** Adressen till rummets bild. Färg och studio har ingen. */
export const rumsbilden = (visning: Bakgrundsvisning, telefon: boolean): string | undefined =>
  visning.slag === 'rum' ? ((telefon ? visning.telefonbild : null) ?? visning.bild) : undefined;

/** Den högsta ljusheten hos fältet under scenen på telefon, räknad som i en kontrast. Bordets egen gröna ligger strax under. */
const LJUSAST = 0.036;
/** Filtens färg till fältet, dämpad när den är så ljus att texten på den inte hade gått att läsa. Nyansen är kvar. */
export function faltfarg(filt: string): string {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((fran) => {
    const del = Number.parseInt(filt.slice(fran, fran + 2), 16) / 255;
    return del <= 0.04045 ? del / 12.92 : ((del + 0.055) / 1.055) ** 2.4;
  });
  const andel = Math.min(1, LJUSAST / (0.2126 * r + 0.7152 * g + 0.0722 * b));
  return `#${[r, g, b].map((del) => {
    const ljus = del * andel, kanal = ljus <= 0.0031308 ? ljus * 12.92 : 1.055 * ljus ** (1 / 2.4) - 0.055;
    return Math.round(kanal * 255).toString(16).padStart(2, '0');
  }).join('')}`;
}

/** Det som inte går att visa lämnar det förra kvar. Tar både det som kastas och ett löfte som nekas. */
async function forsok(byt: () => unknown): Promise<void> {
  try {
    await byt();
  } catch {
    // Bilden är den förra.
  }
}
/** Byter det som har ändrats, var för sig, i samma anrop. Kastar aldrig, och lämnar inget ofångat löfte. */
export function bytUtseende(yta: Pick<Uppspelare, 'bytBord' | 'bytBakgrund'>, fore: Visat, nu: Visat, telefon: boolean): void {
  if (fore.bord !== nu.bord) void forsok(() => yta.bytBord(nu.bord));
  if (fore.bakgrund !== nu.bakgrund) void forsok(() => yta.bytBakgrund(nu.bakgrund, rumsbilden(nu.bakgrund, telefon)));
}
