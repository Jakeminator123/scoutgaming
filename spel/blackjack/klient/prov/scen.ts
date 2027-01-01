// En påhittad scen med rörelser gjorda i kod, och en uppspelare utan 3D som håller reda på sina kort så som den riktiga dockan. På
// film är det den riktiga filmdealern, med en film utan bilder.
import type { Fyrhorning } from '@scout/innehall-bord/format';
import type { Kortspar, Scenklipp } from '@scout/innehall-filmklipp/format';
import { type Bakning, bakningUr } from '@scout/innehall-rigg/bakfil';
import type { Scenrorelse, Spelscen } from '@scout/innehall-scener/format';
import type { Bordskort } from '@scout/visning-klippvaljare';
import { KAST_MS } from '@scout/visning-klippvaljare';
import { type Docka, type Dockled, skapaFilmdealer, type Uppspelare } from '@scout/visning-scen3d';
import type { Tidtagare } from '../avbryt.ts';
import type { Scenyta } from '../scenspelaren.ts';

const rad = (handling: string, fran: string, till: string, rutor: number, mal: Scenrorelse['mal'] = {}): Scenrorelse => ({
  handling, mal, kravs: true, fran: { namn: fran, version: '1' }, till: { namn: till, version: '1' }, rutor,
  val: 'forval', hurOfta: null, slutord: null, stamning: null, styrs: false, fil: [handling, ...Object.values(mal)].join('-'),
}) as Scenrorelse;
/** Allt som dealern gör i `RUNDAN`. Ett kort går från skon och tillbaka i en rörelse. */
export const RORELSERNA: readonly Scenrorelse[] = [
  rad('vila', 'A1', 'A1', 60), rad('till-skon', 'A1', 'A2.3', 15), rad('fran-skon', 'A2.3', 'A1', 15), rad('vand-kort', 'A1', 'A1', 20),
  ...[1, 2, 3].flatMap((kort) => [rad('ge-kort', 'A2.3', 'A2.3', 20, { plats: 4, hand: 1, kort }), rad('ge-kort', 'A2.3', 'A2.3', 20, { kort })]),
];
export const SCENEN = {
  sceneId: 'provscenen', version: 1, dealer: { slag: 'docka', docka: 'provdockan', version: 1, riggversion: 'prov-1', fil: 'dockan' },
  bord: { id: 'provbordet' }, mattversion: 'bord-1', platsversion: 'platser-1', bakgrund: { slag: 'studio' }, sko: { id: 'sko' }, slask: { id: 'slask' },
  stol: null, stillbild: null, filer: { bord: 'bordet', dockaTelefon: 'lilla-dockan' }, rorelser: RORELSERNA,
} as unknown as Spelscen;

/** Rutan där ett givet kort ligger på filten. Sedan går handen tillbaka. */
export const LANDNING = 11;
/** Bara ett givet kort har en landning i filen, som i de riktiga. Vändningen säger inte när kortet byts. */
export function bakningen({ handling, fran, till, rutor }: Scenrorelse, landning: number | null = handling === 'ge-kort' ? LANDNING : null): Bakning {
  const still = { leder: { arm: { vridning: [0, 0, 0, 1] } }, kort: null, former: {} };
  return bakningUr({
    nyckel: `prov-${handling}`, handling, plats: null, hand: null, kort: null, riktning: null, fran, till, bilderPerSekund: 30, landning,
    handbyte: null, docka: 'prov', lage: 'docka', kodversion: 'prov', tider: [0, rutor],
  }, [still, still]);
}
const text = (fil: Uint8Array): string => new TextDecoder().decode(fil);
/** Filen bär bara sitt namn. Så packas den upp utan att vänta på datorns egen tid. */
export const filen = (namn: string): Uint8Array => new TextEncoder().encode(namn);
export async function las(fil: Uint8Array): Promise<Bakning> {
  const rorelsen = RORELSERNA.find((en) => en.fil === text(fil));
  if (!rorelsen) throw new Error('Den bakade filen är avklippt eller trasig.');
  return bakningen(rorelsen);
}

/** Samma rörelser på film. Bara ett kort har ett spår, och kortet lämnar handen i samma ruta som dockans kort landar. */
export const KLIPPEN: readonly Scenklipp[] = RORELSERNA.map(({ handling, mal, fran, till, rutor, val, hurOfta, slutord, stamning, styrs, fil }) => ({
  handling, plats: (mal.plats ?? null) as Scenklipp['plats'], hand: (mal.hand ?? null) as Scenklipp['hand'], kort: mal.kort ?? null, riktning: null, fran, till, rutor, bilderPerSekund: 30,
  bild: { bredd: 16, hojd: 9 }, utsnitt: { x: 0, y: 0, bredd: 16, hojd: 9 }, genomskinlighet: 'mask', slappruta: handling === 'ge-kort' ? LANDNING : null,
  val: val as Scenklipp['val'], hurOfta, slutord, stamning, styrs, film: `film-${fil}`, spar: handling === 'ge-kort' ? `spar-${fil}` : null,
}));
export const FILMSCENEN = { ...SCENEN, dealer: { slag: 'film', filmdealer: 'provfilmen', version: 1 }, rorelser: [] } as unknown as Spelscen;
const horn = (x: number): Fyrhorning => [[x, 0, 0], [x, 0, 0], [x, 0, 0], [x, 0, 0]];
/** Kortet syns till och med släpprutan. */
export const sparet = ({ rutor, bilderPerSekund }: Pick<Scenklipp, 'rutor' | 'bilderPerSekund'>): Kortspar =>
  ({ form: 1, bilderPerSekund, drag: [{ nr: 1, rutor: Array.from({ length: rutor }, (_, ruta) => (ruta <= LANDNING ? horn(ruta) : null)) }] });
/** Filmen är bara sitt namn, och kortspåret är helt. */
export function filmfilen(adress: string): Uint8Array {
  const klippet = KLIPPEN.find(({ spar }) => spar === adress);
  return filen(klippet ? JSON.stringify(sparet(klippet)) : adress);
}

const RUTA_MS = 1000 / 30;
/** Rutorna mellan två ställningar som inte möts, som i visning/scen3d. */
const OVERGANG = 18;
/**
 * Korten följer den riktiga dockans regler: ett kort som byts lämnar bordet när ledet börjar och ligger igen i filens landning.
 *
 * `ritar`: bilder kommer hela tiden, så att dealern går framåt med klockan. Utan dem står hon på rutan där hon ställdes. `slapar` är
 * hur många ms hon ligger efter. `brott` är det som den riktiga uppspelaren inte tål.
 *
 * `film` är hur filmen beter sig: `bildlos` kommer fram utan att något syns, `hanger` blir aldrig framme, och `kastar` går inte att
 * starta. Den första bilden visas alltid, annars syns hon inte alls. `tid` driver filmens bilder.
 */
export type Filmsatt = 'hel' | 'bildlos' | 'hanger' | 'kastar';
type Ytval = { ritar?: boolean; slapar?: number; klar?: Promise<void>; film?: Filmsatt; tid?: Tidtagare };
export function provyta(nu: () => number, { ritar = true, slapar = 0, klar = Promise.resolve(), film = 'hel', tid }: Ytval = {}) {
  type Andring = { readonly vid: number; readonly lagger: Bordskort | null; readonly tar: readonly string[] };
  let bas: readonly Bordskort[] = [], andringar: readonly Andring[] = [], rutor = 1, ruta = 0, gick: number | null = null, stangd = false;
  const brott: string[] = [], spelat: { led: readonly Dockled[]; bord: readonly Bordskort[] | null }[] = [], stallt: number[] = [], lagt: number[] = [];
  const oppen = (vad: string): void => { if (stangd) brott.push(`${vad} efter stang`); };
  const nuRuta = (): number => (ritar && gick !== null ? Math.min(rutor - 1, ruta + Math.max(0, nu() - gick - slapar) / RUTA_MS) : ruta);
  const pa = (vid: number): readonly Bordskort[] => andringar.filter((en) => en.vid <= vid)
    .reduce((kort, { lagger, tar }) => [...kort.filter(({ id }) => !tar.includes(id)), ...(lagger ? [lagger] : [])], bas);
  const docka: Docka = {
    spela(led, val = {}) {
      oppen('spela');
      for (const [nr, { bakning }] of led.entries()) {
        const nasta = led[nr + 1]?.bakning;
        if (bakning && nasta && bakning.huvud.till.namn !== nasta.huvud.fran.namn) throw new Error('Rörelserna går inte att spela efter varandra.');
      }
      bas = val.bord?.kort ?? pa(Infinity);
      let langd = 0, star = 'A1';
      andringar = led.flatMap(({ bakning, lagger, tar = [], kast = false, tidigast = 0, fart = 1 }): Andring[] => {
        if (bakning && bakning.huvud.fran.namn !== star) langd += OVERGANG;
        star = bakning?.huvud.till.namn ?? star;
        const borjan = langd = Math.max(langd, tidigast / RUTA_MS);
        langd += bakning ? bakning.huvud.tider.at(-1)! / fart : kast && lagger ? KAST_MS / RUTA_MS / fart : 0;
        if (!lagger) return [{ vid: langd, lagger, tar }];
        return [{ vid: borjan, lagger: null, tar }, { vid: bakning?.huvud.landning == null ? langd : borjan + bakning.huvud.landning / fart, lagger, tar: [] }];
      });
      if (star !== 'A1') langd += OVERGANG;
      [rutor, ruta, gick] = [Math.ceil(langd) + 1, 0, nu()];
      spelat.push({ led, bord: val.bord?.kort ?? null });
    },
    stall(ny) { oppen('stall'); [ruta, gick] = [Math.min(rutor - 1, Math.max(0, ny)), null]; stallt.push(nu()); },
    fortsatt() { oppen('fortsatt'); if (ruta < rutor - 1) gick ??= nu(); },
    pausa() { [ruta, gick] = [nuRuta(), null]; },
    ruta: nuRuta, rutor: () => rutor, forbered() {}, punkt: () => null, handhojd: () => 0, stang() {},
  };
  const filmat: { led: readonly { film: string; vid: number }[]; vid: number }[] = [], bilder: { film: string; ruta: number; ihanden: boolean }[] = [];
  let lamna = (): void => {}, urMinnet: (adress: string) => Promise<Blob> = () => Promise.reject(new Error('Ingen filmdealer.'));
  /** Hur många av filmerna som går att spela ur minnet nu. */
  const iMinnet = async (adresser: readonly string[]): Promise<number> => (await Promise.allSettled(adresser.map((adress) => urMinnet(adress)))).filter(({ status }) => status === 'fulfilled').length;
  /** Som filmen i visning/scen3d: bilderna går med klockan, och ett led börjar på sin tid. */
  const spelaFilmen: Uppspelare['film'] = ({ led, kort }) => {
    oppen('film');
    if (film === 'kastar' && filmat.length > 0) throw new Error('Filmen går inte att spela.');
    const satt = filmat.length === 0 ? 'hel' : film;
    filmat.push({ led: led.map(({ klipp: { adress }, tidigast = 0 }) => ({ film: adress, vid: nu() + tidigast })), vid: nu() });
    lamna();
    let timer: unknown = null, stoppad = false;
    const visa = (nr: number, ruta: number): void => {
      const bild = kort(nr, ruta, satt === 'hel');
      if (satt === 'hel') bilder.push({ film: led[nr]!.klipp.adress, ruta, ihanden: bild.losa !== undefined });
      const inne = new Set(bild.losa?.map(({ motiv }) => motiv && motiv.r + motiv.s));
      if (bild.kort.some(({ motiv }) => motiv && inne.has(motiv.r + motiv.s))) brott.push(`samma kort på bordet och i handen vid ${nu()}`);
      yta.lagg(bild);
    };
    const stanna = (): void => { if (timer !== null) tid!.rensa(timer); timer = null; };
    lamna = () => { stoppad = true; stanna(); };
    if (satt !== 'hanger') visa(0, 0);
    return {
      redo: satt === 'hanger' ? new Promise(() => {}) : Promise.resolve(),
      spela() {
        const start = nu();
        const nasta = (): void => {
          const gatt = nu() - start, nr = led.findLastIndex(({ tidigast = 0 }) => tidigast <= gatt);
          if (nr >= 0) visa(nr, Math.min(led[nr]!.sista, Math.floor((gatt - led[nr]!.tidigast!) / RUTA_MS)));
          timer = gatt > led.at(-1)!.tidigast! + led.at(-1)!.sista * RUTA_MS ? null : tid!.satt(nasta, RUTA_MS);
        };
        if (ritar && satt !== 'hanger' && !stoppad) timer = tid!.satt(nasta, RUTA_MS);
      },
      stall(nr, ruta) { stanna(); visa(nr, ruta); },
      stang() { lamna(); },
    };
  };
  const yta: Scenyta = {
    klar,
    filmdealer: ({ hamta, ...delar }) => skapaFilmdealer({
      scen: {
        film(val) {
          urMinnet = hamta;
          for (const { klipp: { adress } } of val.led) hamta(adress).catch(() => { brott.push(`${adress} finns inte i minnet`); });
          return spelaFilmen(val);
        },
        lagg: (bild) => yta.lagg(bild),
      },
      huvud: () => { throw new Error('Provets film har inga huvuden.'); }, ...delar,
    }),
    lagg({ kort }) {
      oppen('lagg');
      if (nuRuta() < rutor - 1) brott.push(`lagg mitt i en rörelse vid ${nu()}`);
      [bas, andringar] = [kort, []];
      lagt.push(nu());
    },
    async docka() { oppen('docka'); return docka; },
    bytTillbehor() { oppen('bytTillbehor'); },
    vidPlatser: () => () => {},
    stang() { if (stangd) brott.push('stang två gånger'); stangd = true; },
  };
  return { yta, brott, spelat, stallt, lagt, filmat, bilder, iMinnet, ligger: () => pa(nuRuta()), stangd: () => stangd };
}
