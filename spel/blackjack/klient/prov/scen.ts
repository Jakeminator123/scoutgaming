// En påhittad scen med rörelser gjorda i kod, och en uppspelare utan 3D som håller reda på sina kort så som den riktiga dockan.
import { type Bakning, bakningUr } from '@scout/innehall-rigg/bakfil';
import type { Scenrorelse, Spelscen } from '@scout/innehall-scener/format';
import type { Bordskort } from '@scout/visning-klippvaljare';
import { KAST_MS } from '@scout/visning-klippvaljare';
import type { Docka, Dockled } from '@scout/visning-scen3d';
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

const RUTA_MS = 1000 / 30;
/** Rutorna mellan två ställningar som inte möts, som i visning/scen3d. */
const OVERGANG = 18;
/**
 * Korten följer den riktiga dockans regler: ett kort som byts lämnar bordet när ledet börjar och ligger igen i filens landning.
 *
 * `ritar`: bilder kommer hela tiden, så att dealern går framåt med klockan. Utan dem står hon på rutan där hon ställdes. `slapar` är
 * hur många ms hon ligger efter. `brott` är det som den riktiga uppspelaren inte tål.
 */
export function provyta(nu: () => number, { ritar = true, slapar = 0, klar = Promise.resolve() }: { ritar?: boolean; slapar?: number; klar?: Promise<void> } = {}) {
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
  const yta: Scenyta = {
    klar,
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
  return { yta, brott, spelat, stallt, lagt, ligger: () => pa(nuRuta()), stangd: () => stangd };
}
