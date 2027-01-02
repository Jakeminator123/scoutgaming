// Bygger en docka av en färdig yta: kropp, mun, tal och slut. Filen ur varje steg sparas i bygget så snart den är klar, så ett omförsök
// börjar där det förra slutade. Den färdiga filen går sedan samma väg som en docka som någon har laddat upp, och blir en version som
// väntar på granskning. Ett nej om ytan är ett svar: jobbet blir klart, och svaret står i dess sista framsteg.
//
// Kedjans fel kan bära en sökväg och ett stegs logg filnamn. Ingen av dem lämnar den här filen.
import { existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { dirname } from 'node:path';
import { setFlagsFromString } from 'node:v8';
import { runInNewContext } from 'node:vm';
import { type Bygge, type Byggfil, type Byggfilslag, BYGGSTEG, type Byggsteg, gallandeFil } from '@scout/innehall-dockor/byggformat';
import { type Byggforlopp, type Byggjobb, byggmal, type Byggsvar, lasByggjobb, valjByggstart } from '@scout/innehall-dockor/byggjobb';
import { HANDPROFILER } from '@scout/innehall-dockor/format';
import { dockfilForStor } from '@scout/innehall-dockor/kontroll';
import { lasBygge, sparaByggfil } from '@scout/innehall-dockor/lagring';
import { taEmotDocka } from '@scout/innehall-dockor/ta-emot';
import { byggDockan, type Dockval, PLATSER, type Stegfil } from '../python/kor.ts';
import { Stegfel } from '../steg.ts';
import { type Jobbkod, Jobbstopp, type Resultat } from '../typer.ts';
import { bakaProvet, kravDealer, medVersion, type OppnaSparkalla, sparaDocka, sparaProvet } from './dockversion.ts';
import { hamtaTill, idUr, type Knyt, lasPost, medStopp, type Val } from './filer.ts';
import { type Forvalskalla, skapaForvalskalla } from './munnens-forval.ts';
import { oppnaSparkalla } from './sparkalla.ts';
import { lasNamn } from './ta-emot-docka.ts';
import { YTA } from './yta.ts';

/** Det som proven byter: Blender och Python, munnens förval, om programmen finns och rörelsernas spår. */
export type Byggkallor = {
  readonly kedja?: typeof byggDockan;
  readonly forval?: Forvalskalla;
  readonly verktyg?: () => boolean;
  readonly oppna?: OppnaSparkalla;
};

const ALLA = BYGGSTEG.length;
/** Så många steg är klara när filen finns. */
const klaraMed = (slag: Byggfil['slag'] | undefined): number => BYGGSTEG.indexOf(slag as Byggsteg) + 1;

/** Programmen ligger bara i avbilden, se Dockerfile. */
const verktygenFinns = (): boolean => Object.values(PLATSER).every((plats) => existsSync(plats));

/**
 * Lämnar tillbaka stora buffertar nu. Node gör det annars först när det behöver plats, och medan Blender går gör det inget: uppmätt
 * låg 250 MB kvar. Maskinen har 2 GB, och Blender ska ha dem.
 */
function slappMinnet(): void {
  setFlagsFromString('--expose-gc');
  (runInNewContext('gc') as () => void)();
}

/** Svaret ur jobbet, och framsteget under det. */
type Svara = (svar: Byggsvar, tal?: Readonly<Record<string, number>>) => Resultat;
const meddela = ({ framsteg }: Val, steg: Byggforlopp, tal: Readonly<Record<string, number>>): void => framsteg({ steg, tal });

/** Ytan i jobbets mapp, eller null när den inte duger. Den är hel i minnet bara medan den prövas. */
async function hamtaYtan(val: Val, filId: string): Promise<string | null> {
  const post = await lasPost(val, filId, 'dockor');
  if (post.bytes > YTA.storst) return null;
  const plats = await hamtaTill(val, post, 'bygge/yta.glb');
  return (await YTA.prova(await readFile(plats, { signal: val.avbryt }))) === null ? null : plats;
}

/**
 * Var försöket börjar, se `valjByggstart`. En fils rad skrivs före filen, så efter ett avbrott under uppladdningen har lagret den inte.
 * Då räknas inte raden, och steget görs om.
 */
async function valjStart(val: Val, filer: readonly Byggfil[], jobb: Byggjobb): Promise<Byggfil | null> {
  const fore = valjByggstart(filer, { id: val.hamtat.id, steg: jobb.steg });
  if (!fore || (await val.privat.provaMetadata(await lasPost(val, fore.filId, 'dockor'), val.avbryt)) !== 404) return fore;
  return valjStart(val, filer.filter((fil) => fil !== fore), jobb);
}

/** Filen som jobbet fortsätter från. Lagret prövar den mot sitt avtryck, och kedjan gör det en gång till. */
async function hamtaSteget(val: Val, filId: string): Promise<Stegfil> {
  const post = await lasPost(val, filId, 'dockor');
  return { modell: await hamtaTill(val, post, 'bygge/fran.glb'), sha256: post.sha256 };
}

/**
 * Filens rad i bygget. Den skrivs ihop med filens egen rad, före uppladdningen: bryts jobbet mitt i, eller blir det ingen version,
 * hittar Radera dealern ändå filen. Kedjan ger samma fil av samma underlag, så ett annat jobb kan redan ha skrivit raden.
 */
const iBygget = ({ hamtat }: Val, byggId: string, slag: Byggfilslag): Knyt => async (tx, filId) => {
  if ((await lasBygge(tx, byggId))?.filer.some((fil) => fil.filId === filId)) return;
  await sparaByggfil(tx, { byggId, slag, vy: null, filId, jobbId: hamtat.id });
};

/** Sparar filen ur ett steg, i bygget och i lagret. Svaret är filens id. */
const sparaSteget = async (val: Val, { dealerId, id }: Bygge, steg: Byggsteg, { modell }: Stegfil): Promise<string> =>
  sparaDocka(val, dealerId, await readFile(modell, { signal: val.avbryt }), iBygget(val, id, steg));

/**
 * Det som ett steg skriver när felet är datorns och inte ytans: ett program som steget startade dödades eller tog för lång tid, minnet
 * eller disken tog slut, eller så gick nätet inte att stänga. Steget självt slutar ändå med en vanlig slutkod.
 */
const DATORNS_FEL = /died with <Signals\.|TimeoutExpired|MemoryError|No space left on device|Programmet startas inte/;

/** Sa steget nej till ytan? Annars säger felet inget om den. */
const saNej = ({ skal, slutkod, logg }: Stegfel): boolean => skal === 'slutkod' && slutkod !== null && !DATORNS_FEL.test(logg);

/** Den färdiga filen blir en version, som en mottagen docka. */
async function taEmot(val: Val, { dealerId, id: byggId }: Bygge, slut: { filId: string; plats: string }, oppna: OppnaSparkalla, svara: Svara): Promise<Resultat> {
  if (dockfilForStor((await stat(slut.plats)).size)) return svara('for-tung');
  const docka = { fil: await readFile(slut.plats, { signal: val.avbryt }), personensNamn: await lasNamn(val.db, val.hamtat.personId) };
  let svar = await taEmotDocka({ ...docka, handprofil: null });
  val.avbryt.throwIfAborted();
  // Ingen väntar på att få välja en storlek. Den närmaste gäller, och versionens rad säger vilken det blev.
  const narmast = svar.lage === 'handstorlek' && !svar.ogonMun ? svar.narmast : null;
  if (narmast !== null) svar = await taEmotDocka({ ...docka, handprofil: narmast });
  val.avbryt.throwIfAborted();
  if (svar.lage === 'nekad') return svara(svar.brist);
  // En version vars ögon eller mun står stilla går aldrig att godkänna. Spärren mot det i lagring.ts läser bara ta-emot-docka.
  if (svar.lage === 'handstorlek' || svar.ogonMun) return svara('ror-sig-inte');
  const bakade = await bakaProvet(val, svar.bakare, oppna);
  val.avbryt.throwIfAborted();
  if (bakade === null) return svara('ror-sig-inte');

  const { tvattad, kallhojdMm, rad } = svar;
  const spara = (innehall: Uint8Array): Promise<string> => sparaDocka(val, dealerId, innehall, iBygget(val, byggId, 'docka'));
  const kalla = tvattad === null ? slut.filId : await spara(tvattad);
  const dator = await spara(svar.dator);
  const telefon = svar.telefon === svar.dator ? dator : await spara(svar.telefon);
  const provet = await sparaProvet(val, dealerId, bakade, iBygget(val, byggId, 'prov'));
  const tal = { namnBort: Number(svar.namnBort), ...(narmast !== null && { narmast: HANDPROFILER.indexOf(narmast) }) };
  return medVersion(val, { dealerId, kalla, dator, telefon, kallhojdMm, rad }, provet, tal);
}

export const skapaByggDocka = (
  { kedja = byggDockan, forval: oppnaForval = skapaForvalskalla(), verktyg = verktygenFinns, oppna = oppnaSparkalla }: Byggkallor = {},
): Jobbkod => (val) => medStopp(async (): Promise<Resultat> => {
  const { hamtat, db, mapp, avbryt } = val;
  const svara: Svara = (svar, tal = {}) => {
    meddela(val, svar, tal);
    return { lage: 'klart' };
  };
  const jobb = lasByggjobb(hamtat.payload);
  const dealerId = idUr({ payload: {}, mal: hamtat.mal }, 'dealer');
  if (!jobb || hamtat.mal !== byggmal({ dealer: dealerId, bygge: jobb.bygge })) throw new Jobbstopp('okant');
  await kravDealer(val, dealerId);
  const bygge = await lasBygge(db, jobb.bygge);
  if (bygge?.dealerId !== dealerId) throw new Jobbstopp('underlag');

  const fore = await valjStart(val, bygge.filer, jobb);
  let klara = klaraMed(fore?.slag);
  const borja = (): void => meddela(val, 'hamtar', { klara, alla: ALLA });
  if (fore?.slag === 'slut') {
    borja();
    return taEmot(val, bygge, { filId: fore.filId, plats: (await hamtaSteget(val, fore.filId)).modell }, oppna, svara);
  }
  const yta = fore ? null : gallandeFil(bygge.filer, 'yta');
  if (!fore && !yta) throw new Jobbstopp('underlag');

  // Det som går fort att svara på kommer före den stora filen.
  if (!verktyg()) return svara('verktyg-saknas');
  const forval = klara < klaraMed('mun') ? await oppnaForval(val) : '';
  if (forval === null) return svara('forval-saknas');
  borja();
  const ytan = yta ? await hamtaYtan(val, yta.filId) : '';
  if (ytan === null) return svara('ytan-duger-inte');
  const efter = fore ? { steg: fore.slag as NonNullable<Dockval['efter']>['steg'], ...(await hamtaSteget(val, fore.filId)) } : undefined;
  slappMinnet();

  let slutet = '';
  const klart = async (steg: Byggsteg, fil: Stegfil): Promise<void> => {
    slutet = await sparaSteget(val, bygge, steg, fil);
    klara = klaraMed(steg);
    meddela(val, steg, { klara, alla: ALLA });
    slappMinnet();
  };
  // Varje steg får en egen mapp i `ut`. Programmen har mappen ovanför som sin.
  const ut = await mapp.plats('bygge/steg');
  let docka: Stegfil;
  try {
    docka = await kedja({ yta: ytan, ut, beteckning: bygge.id, mapp: dirname(ut), avbryt, forval, efter, klart });
  } catch (fel) {
    // Ett avbrott dödar programmet, och då säger dess fel inget.
    avbryt.throwIfAborted();
    if (!(fel instanceof Stegfel)) throw fel;
    if (saNej(fel)) return svara('steget-gick-inte', { steg: klara });
    throw new Jobbstopp(fel.skal === 'tid' ? 'tidsgrans' : 'okant', { omtag: true });
  }
  return taEmot(val, bygge, { filId: slutet, plats: docka.modell }, oppna, svara);
});
