// Prövar ett filmklipp som kommer utifrån. Varje brist är en mening, och en tom lista betyder godkänt. Reglerna är de som
// databasen har för studio.film_clips.
import { arPost, id, provaPost, text, type Falt, type Prov } from '@scout/innehall-bord/kontroll';
import { ANKARE, BILD, FILMEN, heltal, MAL, nagot, provaKallhand, provaKvalitet, RUTOR, tomt } from './falt.ts';
import type { Filmklipp, Scenklipp } from './format.ts';

/** Så många makroblock om 16 gånger 16 punkter måste en telefon klara i en bild. Större filmer kan bli svarta där. */
const FLEST_MAKROBLOCK = 8704;

const tal: Prov = (v) => (Number.isFinite(v) ? null : 'ska vara ett tal');
const langd: Prov = (v) => (Number.isFinite(v) && (v as number) > 0 ? null : 'ska vara ett tal över 0');

const GENOMSKINLIGHET: Falt = { genomskinlighet: ['genomskinligheten', nagot('gron', 'mask')] };
const KLIPP: Falt = {
  id: ['id', id],
  dealer: ['dealerns id', id],
  handling: ['handlingen', text(80)],
  ...MAL,
  ...FILMEN,
  handbyte: ['handbytets ruta', tomt(heltal(0))],
  slappruta: ['släpprutan', tomt(heltal(0))],
  ...GENOMSKINLIGHET,
  generation: ['generationen', text(40)],
  rattighet: ['rättigheten', nagot('unclear', 'cleared', 'blocked')],
  granskning: ['granskningen', nagot('pending', 'approved', 'rejected')],
};
const RORELSE: Falt = { ...RUTOR, id: ['id', id], version: ['versionen', heltal(1)] };
const GJORD_UR: Falt = { klipp: ['källans id', id], satt: ['sättet', nagot('flyttat-kort', 'baklanges')] };
const UTSNITT: Falt = { x: ['x', tal], y: ['y', tal], bredd: ['bredden', langd], hojd: ['höjden', langd] };

/** Fältet får inte utelämnas. Finns inget att säga är det null. */
const helEllerNull = (v: unknown, vad: string, falt: Falt): readonly string[] => (v === null ? [] : provaPost(v, vad, falt));

/** Hur fälten hänger ihop. Körs bara när varje fält för sig är rätt. */
function provaSamband(klipp: Filmklipp): readonly string[] {
  const { id: klippets, tagning, rorelse, handbyte, slappruta, gjordUr, rutor } = klipp;
  const brister = [...provaKvalitet(klipp, 'Klippet'), ...provaKallhand(klipp, 'Klippet')];
  if (tagning && tagning.sista < tagning.forsta) brister.push('Tagningen: sista rutan kommer före den första.');
  if (rorelse && rorelse.sista < rorelse.forsta) brister.push('Rörelsen: sista rutan kommer före den första.');
  if (handbyte !== null && handbyte >= rutor) brister.push('Klippet: handbytets ruta finns inte i klippet.');
  if (slappruta !== null && slappruta >= rutor) brister.push('Klippet: släpprutan finns inte i klippet.');
  if (gjordUr?.klipp === klippets) brister.push('Ursprunget: ett klipp kan inte vara gjort ur sig självt.');
  return brister;
}

export function provaKlipp(v: unknown): readonly string[] {
  if (!arPost(v)) return provaPost(v, 'Klippet', {});
  const { fran, till, tagning, rorelse, gjordUr, bild, utsnitt, ...resten } = v;
  const brister = [
    ...provaPost(resten, 'Klippet', KLIPP),
    ...provaPost(fran, 'Ankaret i början', ANKARE),
    ...provaPost(till, 'Ankaret i slutet', ANKARE),
    ...helEllerNull(tagning, 'Tagningen', RUTOR),
    ...helEllerNull(rorelse, 'Rörelsen', RORELSE),
    ...helEllerNull(gjordUr, 'Ursprunget', GJORD_UR),
    ...provaPost(bild, 'Bilden', BILD),
    ...provaPost(utsnitt, 'Utsnittet', UTSNITT),
  ];
  // Varje fält är prövat ovan, så här är värdet ett helt klipp.
  return brister.length > 0 ? brister : provaSamband(v as unknown as Filmklipp);
}

/** Det i ett sparat klipp som databasen inte har någon regel för: bildens storlek, utsnittet och genomskinligheten. */
export const provaBilden = ({ bild, utsnitt, genomskinlighet }: Readonly<Record<'bild' | 'utsnitt' | 'genomskinlighet', unknown>>): readonly string[] => [
  ...provaPost(bild, 'Bilden', BILD),
  ...provaPost(utsnitt, 'Utsnittet', UTSNITT),
  ...provaPost({ genomskinlighet }, 'Klippet', GENOMSKINLIGHET),
];

/** Array.from fyller hål i en lista med undefined, så att de också prövas. */
const arRad = (v: unknown, langden: number, prov: (x: unknown) => boolean): boolean =>
  Array.isArray(v) && v.length === langden && Array.from(v).every(prov);
const arHorn = (v: unknown): boolean => v === null || arRad(v, 4, (p) => arRad(p, 3, Number.isFinite));

const DRAG = (rutor: number, nr: number): Falt => ({
  nr: ['numret', (v) => (v === nr ? null : `ska vara ${nr}`)],
  rutor: ['rutorna', (v) => (arRad(v, rutor, arHorn) ? null : `ska vara ${rutor}, med fyra hörn eller null i varje`)],
});

/** Spåret till just klippet: samma takt, ett nummer per kort i ordning och en plats för varje ruta. */
export function provaKortspar(v: unknown, klipp: Pick<Scenklipp, 'rutor' | 'bilderPerSekund'>): readonly string[] {
  if (!arPost(v)) return provaPost(v, 'Kortspåret', {});
  const { drag, ...resten } = v;
  return [
    ...provaPost(resten, 'Kortspåret', {
      form: ['formen', (form) => (form === 1 ? null : 'ska vara 1')],
      bilderPerSekund: ['antalet bilder per sekund', (takt) => (takt === klipp.bilderPerSekund ? null : 'ska vara samma som klippets')],
    }),
    ...(Array.isArray(drag)
      ? Array.from(drag).flatMap((ett: unknown, i) => provaPost(ett, `Kort ${i + 1} i kortspåret`, DRAG(klipp.rutor, i + 1)))
      : ['Kortspåret: korten ska vara en lista.']),
  ];
}

/** Uppgiftsfilen bredvid en film. Kortspåret prövas mot klippet, så det prövas först när klippet är rätt. */
export function provaUppgiftsfil(v: unknown): readonly string[] {
  if (!arPost(v)) return provaPost(v, 'Uppgiftsfilen', {});
  const { klipp, spar, ...resten } = v;
  const brister = [...provaPost(resten, 'Uppgiftsfilen', {}), ...provaKlipp(klipp)];
  if (spar === undefined) brister.push('Uppgiftsfilen: kortspåret saknas. Skriv null om det inte finns.');
  if (brister.length > 0 || spar === null) return brister;
  return provaKortspar(spar, klipp as Filmklipp);
}

/** Om filmen är större än en telefon måste klara. Masken ligger under bilden, så med mask räknas dubbla höjden. */
export function overTaket({ bild, genomskinlighet }: Pick<Filmklipp, 'bild' | 'genomskinlighet'>): boolean {
  const hojd = genomskinlighet === 'mask' ? bild.hojd * 2 : bild.hojd;
  return Math.ceil(bild.bredd / 16) * Math.ceil(hojd / 16) > FLEST_MAKROBLOCK;
}
