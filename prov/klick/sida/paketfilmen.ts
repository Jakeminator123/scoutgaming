// Scenen Paketfilmen: en hel runda med rörelsepaketets filmer över vårt bord och våra kort. Har servern inget paket ritas
// filmerna, så att scenen alltid går att starta. Paketets filmer är gröna, så med mask ritas de alltid.
import { MATT } from '@scout/innehall-bord/matt';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { type Filmklipp, matGront, videohuvud } from '@scout/visning-scen3d';
import type { Filmsida } from '../kontrakt.ts';
import { startaBordet } from './bordet.ts';
import { FILMADRESS } from './mall.ts';
import { ritadFilm } from './ritad-film.ts';
import { planera } from './rundan.ts';
import { fonster } from './webbtyper.ts';

/** Så många tecken av avtrycket räcker för att peka ut en film. */
const TECKEN = 12;

/** Paketets filmer visar hela kamerans bild. */
const klippet = (avtryck: string, genomskinlighet: Filmklipp['genomskinlighet']): Filmklipp => ({
  adress: `${FILMADRESS}${avtryck.slice(0, TECKEN)}.mp4`,
  bilderPerSekund: LISTA.bilderPerSekund,
  bild: LISTA.bild,
  utsnitt: { x: 0, y: 0, ...MATT.kamera.bild },
  genomskinlighet,
});

export async function startaPaketfilmen(yta: unknown, val: Readonly<Record<string, string>>): Promise<Filmsida> {
  const { plan, kort, plats } = planera(LISTA);
  const genomskinlighet = val.genomskinlighet === 'mask' ? 'mask' : 'gron';
  const huvud = genomskinlighet === 'gron' && fonster.document.body.dataset.paket === 'ja' ? () => videohuvud() : ritadFilm;
  const bordet = await startaBordet(yta, val);
  const starta = async () => {
    const film = bordet.film({
      led: plan.led.map(({ avtryck, forsta, sista }) => ({ klipp: klippet(avtryck, genomskinlighet), forsta, sista })),
      huvud,
      kort,
      klar: () => film.spela(),
    });
    await film.redo;
    return film;
  };
  let film: Awaited<ReturnType<typeof starta>>;
  try {
    film = await starta();
  } catch (fel) {
    bordet.stang();
    throw fel;
  }
  // Den som har bett om mindre rörelse får första rutan.
  if (!fonster.matchMedia('(prefers-reduced-motion: reduce)').matches) film.spela();

  return {
    ...bordet,
    plan,
    rutor: plan.rutor,
    stall(ruta) {
      const { led, ruta: iFilmen } = plats(ruta);
      return film.stall(led, iFilmen);
    },
    /** Egna kort, utan film. */
    lagg(bild) {
      film.stang();
      bordet.lagg(bild);
    },
    punkt(led) {
      throw new Error(`Filmen har inga leder, så ${led} finns inte.`);
    },
    async gront(avtryck) {
      if (!LISTA.rader.some((rad) => rad.avtryck.startsWith(avtryck)) || avtryck.length < TECKEN) throw new Error('Filmen finns inte i listan.');
      const matning = huvud();
      try {
        await matning.ladda(klippet(avtryck, genomskinlighet), 0);
        const duk = fonster.document.createElement('canvas');
        [duk.width, duk.height] = [160, 90];
        const pensel = duk.getContext('2d', { willReadFrequently: true });
        if (!pensel) throw new Error('Webbläsaren kan inte rita.');
        pensel.drawImage(matning.bild, 0, 0, duk.width, duk.height);
        return matGront(pensel.getImageData(0, 0, duk.width, duk.height).data);
      } finally {
        matning.slapp();
      }
    },
  };
}
