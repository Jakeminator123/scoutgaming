// Tagningen av dockan: fyra hela givar i följd, kort 1 till plats 1 till 4 och hem till skon varje gång. Ren kod.
//
// Allt kommer ur dockans bakade filer: antalet rutor, ankarna med sina versioner, landningen och kortets läge. Tagningens ruta
// är rörelsens ruta, så knutarna stämmer exakt.
import type { Fyrhorning, HandNr, Plats } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import type { Filmklipp, Uppgiftsfil } from '@scout/innehall-filmklipp/format';
import { provaUppgiftsfil } from '@scout/innehall-filmklipp/kontroll';
import { kortIRuta, kortsparUrKnutar } from '@scout/innehall-filmklipp/kortspar';
import { provaSnitt, provaTagning, type Snitt, type Snittled, type Tagningsuppgift } from '@scout/innehall-filmklipp/tagning';
import { lasBakning, type Stallning, stallningVid } from '@scout/innehall-rigg/bakfil';
import type { Ruta } from '@scout/innehall-rorelser/format';
import type { Dockfiler } from '../jobb/startinnehall/dockan.ts';
import { FILMDEALERN } from '../jobb/startinnehall/filmdealern.ts';
import { fastId } from '../jobb/startinnehall/id.ts';
import { Stopp } from '../jobb/startinnehall/rad.ts';

/** En ruta att rita. `kort` är kortet som dealern håller i, och null när det ligger på bordet eller inte syns. */
export type Ritruta = { readonly stallning: Stallning; readonly kort: Fyrhorning | null };
export type Tagningsplan = {
  readonly uppgift: Tagningsuppgift;
  readonly snitt: Snitt;
  readonly rutor: readonly Ritruta[];
  readonly klipp: readonly { readonly namn: string; readonly uppgift: Uppgiftsfil }[];
};
type Bakad = Dockfiler['bakade'][number];

const PLATSER: readonly Plats[] = [1, 2, 3, 4];
const [HAND, KORT]: readonly [HandNr, number] = [1, 1];
/** Kamerans hela bild, i en storlek som en telefon klarar också med masken under. */
const BILD = { bredd: 1280, hojd: 720 };
/** Kameran som bordets mått gäller för. Samma namn som i innehall/filmklipp/paketet.ts: klipp med olika namn möts aldrig. */
const KAMERA = 'kamera-1';
const METOD = { metod: 'docka-filmad', kvalitet: null } as const;

/** Klipp av olika dockor spelas aldrig ihop. Räknas ur 3D-filen, så att en tagning till av samma docka hör ihop med den här. */
const generationen = ({ docka }: Pick<Dockfiler, 'docka'>): string => `docka-${docka.fil.sha256.slice(0, 16)}`;

function given(bakade: readonly Bakad[], plats: Plats): Bakad {
  const bakad = bakade.find(({ rad: { handling, mal } }) => handling === 'ge-kort' && mal.plats === plats && mal.hand === HAND && mal.kort === KORT);
  if (!bakad) throw new Stopp(`Dockan har ingen rörelse som ger kort ${KORT} till plats ${plats}.`);
  return bakad;
}

/** Ett klipp av tagningen som börjar i rutan `start`: ledet i snitten, uppgiften, och rutorna att rita, båda ändarna med. */
async function planeraKlipp({ rad, id, handbyte, fil }: Bakad, plats: Plats, start: number, generation: string) {
  const bakning = await lasBakning(fil.innehall);
  const { landning, bilderPerSekund } = bakning.huvud;
  const slut = rad.rutor - 1;
  const stallningar = Array.from({ length: rad.rutor }, (_, ruta) => stallningVid(bakning, ruta));
  const rutor = { forsta: start, sista: start + slut };
  const knutar = [...new Set([0, landning ?? 0, slut])].map((ruta) => ({ filmruta: start + ruta, rorelseruta: ruta }));
  // Kortspåret läser bara kortet i rutan.
  const frames = stallningar.map(({ kort }) => ({ card: kort }) as Ruta);
  const spar = kortsparUrKnutar({ frames }, { ...rutor, knutar }, bilderPerSekund);
  const malet = { handling: rad.handling, plats, hand: HAND, kort: KORT, riktning: null, fran: rad.fran, till: rad.till };
  const led: Snittled = { ...rutor, ...malet, rorelse: { avtryck: fil.fil.sha256, forsta: 0, sista: slut }, knutar };
  const namn = `ge-kort-plats-${plats}-hand-${HAND}-kort-${KORT}`;
  const klipp: Filmklipp = {
    id: fastId('klipp', `${generation}/${namn}`), dealer: FILMDEALERN.id, ...malet, tagning: rutor,
    rorelse: { id, version: 1, forsta: 0, sista: slut }, handbyte, slappruta: landning, ...METOD, gjordUr: null,
    rutor: rad.rutor, bilderPerSekund, bild: BILD, utsnitt: { x: 0, y: 0, ...MATT.kamera.bild }, genomskinlighet: 'mask',
    generation, kamera: KAMERA, bordsform: MATT.form, rattighet: 'unclear', granskning: 'pending',
  };
  // Från landningen ligger kortet på bordet. Nästa kort ur skon är ett annat drag, och det håller hon i.
  const landat = landning === null ? undefined : spar.drag.find((drag) => drag.rutor[landning])?.nr;
  const iHanden = (ruta: number): Fyrhorning | null => {
    const nr = spar.drag.find((drag) => drag.rutor[ruta])?.nr;
    return nr === undefined || (nr === landat && ruta >= landning!) ? null : kortIRuta(spar, nr, ruta);
  };
  const attRita = stallningar.map((stallning, ruta): Ritruta => ({ stallning, kort: iHanden(ruta) }));
  return { led, rutor: attRita, klipp: { namn, uppgift: { klipp, spar } } };
}

/** Kastar Stopp när dockans filer inte ger en tagning som går att spela. */
export async function planeraTagning(docka: Pick<Dockfiler, 'docka' | 'bakade'>): Promise<Tagningsplan> {
  const generation = generationen(docka);
  const delar: Awaited<ReturnType<typeof planeraKlipp>>[] = [];
  let start = 0;
  for (const plats of PLATSER) {
    const del = await planeraKlipp(given(docka.bakade, plats), plats, start, generation);
    delar.push(del);
    start = del.led.sista;
  }
  const snitt: Snitt = { form: 1, led: delar.map(({ led }) => led) };
  // Skarvrutan är gemensam. Den hör till den senare given, som i dockspelaren.
  const rutor = delar.flatMap((del, nr) => (nr === delar.length - 1 ? del.rutor : del.rutor.slice(0, -1)));
  const klipp = delar.map((del) => del.klipp);
  const { bilderPerSekund, kamera, bordsform } = klipp[0]!.uppgift.klipp;
  const uppgift: Tagningsuppgift = { ...METOD, kamera, bordsform, rutor: rutor.length, bilderPerSekund, bild: BILD, kort: 'syns-inte', gront: null };
  const [brist] = [...provaTagning(uppgift), ...provaSnitt(snitt, uppgift), ...klipp.flatMap((ett) => provaUppgiftsfil(ett.uppgift))];
  if (brist !== undefined) throw new Stopp(`Dockans rörelser går inte att filma i följd. ${brist}`);
  return { uppgift, snitt, rutor, klipp };
}
