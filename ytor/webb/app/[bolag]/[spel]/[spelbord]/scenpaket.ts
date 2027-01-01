// Allt som bordets scen behöver för en version av spelet, med adresser som webbläsaren når. Sidan och rutten läser det här.
import type { Scenpaket } from '@scout/spel-blackjack-klient/scenpaket';
import { lasBordsscen, type Val } from './bordsscen.ts';
import type { Scenval } from './bordsstart.ts';
import { lasBordsval } from './bordsval.ts';

/**
 * Kastar aldrig: null är en läsning som föll eller dröjde, av scenen eller av listan. Ett bord som redan är öppet behåller då det som
 * det visar. Sidan har inget att behålla: med `utanLista` får den scenen utan menyval, och utan scen visar den `plattPaket`. `val` kommer ur bordsstart.ts, som har prövat spelaren. Anropa den när den läsningen är stängd. Inne i den hade ett fel
 * fällt allt.
 */
export async function lasScenpaket(val: Scenval, { utanLista = false, ...hjalp }: Val & { utanLista?: boolean } = {}): Promise<Scenpaket | null> {
  const last = await lasBordsscen(val, hjalp);
  if (!last) return null;
  const { scen, klipp } = last;
  // Bolagets id stannar här. Ut går bara bakgrunderna och borden.
  const valen = await lasBordsval(val.bolagId, scen, hjalp);
  return valen || utanLista ? { version: val.spelversion, scen, klipp, utseende: valen?.lista ?? null } : null;
}

/** Ett platt bord, när scenen inte gick att läsa. Bordet går att spela ändå. */
export const plattPaket = ({ spelversion }: Pick<Scenval, 'spelversion'>): Scenpaket => ({ version: spelversion, scen: null, klipp: [], utseende: null });
