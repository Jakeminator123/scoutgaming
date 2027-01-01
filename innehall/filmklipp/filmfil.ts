// Läser storlek, antal rutor och takt ur en MP4, i webbläsaren. Bara lådornas huvuden och lådan moov läses, aldrig bilderna.
//
// Varje fel är en mening som går att visa som den är. Filnamnet står aldrig där. För Node finns innehall/rorelser/paket/mp4.ts,
// som läser mer.

/** Filen går inte att använda. Meningen säger varför. */
export class Filmfel extends Error {}

export type Filmfakta = {
  /** Filens bild. Har filmen en mask ligger den i höjden. */
  readonly bredd: number;
  readonly hojd: number;
  readonly rutor: number;
  /** Kan ha decimaler, som 29,97. Är takten ojämn är det snittet. */
  readonly bilderPerSekund: number;
  /** Om varje ruta ligger på sin plats i en jämn takt, sånär som på filens egen avrundning. Den sista får visas olika länge. */
  readonly jamnTakt: boolean;
};

/** Ger `langd` byte från `fran`, eller färre om filen tar slut. */
type Las = (fran: number, langd: number) => Promise<Uint8Array>;

/** Lådan med tabellerna läses hel in i minnet, så den får inte vara hur stor som helst. En kort film har några kB. */
const STORSTA_MOOV = 16 * 1024 * 1024;
/** En vanlig film har under tio lådor. Taket hindrar att en trasig fil läses i miljoner små steg. */
const FLEST_LADOR = 1000;

const AVHUGGEN = 'Filmen är avhuggen. Spara den igen.';
const TRASIG = 'Filmen går inte att läsa. Spara den igen som MP4.';
const INTE_MP4 = 'Filen är inte en film i formatet MP4.';
const WEBM = 'Filmen är en WebM. Bara MP4 går att använda.';
const DELAD = 'Filmen är sparad i delar. Spara den som en vanlig MP4.';

const vy = (b: Uint8Array): DataView => new DataView(b.buffer, b.byteOffset, b.byteLength);
const typen = (v: DataView, fran: number): string => String.fromCharCode(v.getUint8(fran), v.getUint8(fran + 1), v.getUint8(fran + 2), v.getUint8(fran + 3));

type Huvud = { readonly typ: string; readonly huvud: number; readonly langd: number };

/** Ett lådhuvud. `langd` är hela lådan. Storleken 0 betyder att den går till slutet. */
function huvudUr(v: DataView, fran: number, kvar: number): Huvud {
  if (kvar < 8) throw new Filmfel(AVHUGGEN);
  const typ = typen(v, fran + 4);
  const kort = v.getUint32(fran);
  const lang = kort === 1;
  const huvud = lang ? 16 : 8;
  const langd = lang ? v.getUint32(fran + 8) * 2 ** 32 + v.getUint32(fran + 12) : kort || kvar;
  if (langd < huvud) throw new Filmfel(TRASIG);
  if (langd > kvar) throw new Filmfel(AVHUGGEN);
  return { typ, huvud, langd };
}

/** Innehållet i lådorna av ett slag, i en del av filen som redan är läst. */
function alla(v: DataView, typ: string): DataView[] {
  const svar: DataView[] = [];
  for (let fran = 0; fran < v.byteLength; ) {
    const lada = huvudUr(v, fran, v.byteLength - fran);
    if (lada.typ === typ) svar.push(new DataView(v.buffer, v.byteOffset + fran + lada.huvud, lada.langd - lada.huvud));
    fran += lada.langd;
  }
  return svar;
}

function en(v: DataView, ...vag: readonly string[]): DataView {
  let inne = v;
  for (const typ of vag) {
    const [forsta] = alla(inne, typ);
    if (!forsta) throw new Filmfel(TRASIG);
    inne = forsta;
  }
  return inne;
}

async function lasMoov(storlek: number, las: Las): Promise<DataView> {
  const del = async (fran: number, langd: number): Promise<DataView> => {
    const b = await las(fran, langd).catch(() => {
      throw new Filmfel('Filen gick inte att läsa. Välj den igen.');
    });
    if (b.byteLength < langd) throw new Filmfel(AVHUGGEN);
    return vy(b);
  };
  let moov: DataView | undefined;
  let fran = 0;
  for (let nr = 0; fran < storlek; nr++) {
    if (nr === FLEST_LADOR) throw new Filmfel(TRASIG);
    const kvar = storlek - fran;
    const v = await del(fran, Math.min(16, kvar));
    if (nr === 0) {
      if (kvar >= 4 && v.getUint32(0) === 0x1a45dfa3) throw new Filmfel(WEBM);
      if (kvar < 8 || typen(v, 4) !== 'ftyp') throw new Filmfel(INTE_MP4);
    }
    const { typ, huvud, langd } = huvudUr(v, 0, kvar);
    if (typ === 'moof') throw new Filmfel(DELAD);
    if (typ === 'moov') {
      if (moov || langd > STORSTA_MOOV) throw new Filmfel(TRASIG);
      moov = await del(fran + huvud, langd - huvud);
    }
    fran += langd;
  }
  // Tabellerna ligger ofta sist, så en film som slutar för tidigt saknar dem.
  if (!moov) throw new Filmfel(fran === 0 ? INTE_MP4 : AVHUGGEN);
  return moov;
}

function storlekUr(trak: DataView, stbl: DataView): { readonly bredd: number; readonly hojd: number } {
  const [avc1] = alla(new DataView(...efter(en(stbl, 'stsd'), 8)), 'avc1');
  if (avc1) return { bredd: avc1.getUint16(24), hojd: avc1.getUint16(26) };
  // Andra slags bild har storleken sist i spårets huvud, med 16 bitar efter kommat.
  const tkhd = en(trak, 'tkhd');
  const sist = tkhd.byteLength - 8;
  return { bredd: tkhd.getUint16(sist), hojd: tkhd.getUint16(sist + 4) };
}
const efter = (v: DataView, langd: number): [ArrayBufferLike, number, number] => [v.buffer, v.byteOffset + langd, v.byteLength - langd];

/**
 * Raderna i stts: antal rutor, och hur länge var och en visas. Tiderna är heltal i filens tidsenhet, så en fast takt som inte går
 * jämnt upp växlar mellan två steg, som 33 och 34 tusendelar i 30 bilder per sekund. Regeln är densamma som i dealerworkerns
 * `arJamn`: varje ruta får ligga högst ett steg från sin plats, och aldrig mer än en fjärdedels ruta.
 */
function takten(mdhd: DataView, stts: DataView): Pick<Filmfakta, 'rutor' | 'bilderPerSekund' | 'jamnTakt'> {
  const perSekund = mdhd.getUint32(mdhd.getUint8(0) === 1 ? 20 : 12);
  const rader = Array.from({ length: stts.getUint32(4) }, (_, i) => ({ antal: stts.getUint32(8 + i * 8), steg: stts.getUint32(12 + i * 8) }));
  const rutor = rader.reduce((summa, { antal }) => summa + antal, 0);
  const tid = rader.reduce((summa, { antal, steg }) => summa + antal * steg, 0);
  const [forsta, sista] = [rader[0]?.steg ?? 0, rader.at(-1)?.steg ?? 0];
  if (rutor === 0) throw new Filmfel(DELAD);
  if (perSekund === 0 || forsta === 0) throw new Filmfel(TRASIG);

  // Från den första rutans början till den sistas.
  const ruta = rutor > 1 ? (tid - sista) / (rutor - 1) : forsta;
  const hogst = Math.min(1.001, ruta / 4);
  let [fore, start] = [0, 0];
  let jamnTakt = true;
  for (const { antal, steg } of rader) {
    // Inne i en rad är steget detsamma, så avståndet är störst i någon av radens ändar.
    if (Math.abs(start - fore * ruta) > hogst) jamnTakt = false;
    fore += antal;
    start += antal * steg;
  }
  return { rutor, bilderPerSekund: jamnTakt ? perSekund / ruta : (rutor * perSekund) / tid, jamnTakt };
}

/** `storlek` är filens storlek i byte. Löftet nekas alltid med ett Filmfel. */
export async function lasFilmfil(storlek: number, las: Las): Promise<Filmfakta> {
  const moov = await lasMoov(storlek, las);
  try {
    if (alla(moov, 'mvex').length > 0) throw new Filmfel(DELAD);
    const bildspar = alla(moov, 'trak').filter((trak) => typen(en(trak, 'mdia', 'hdlr'), 8) === 'vide');
    const [trak] = bildspar;
    if (!trak) throw new Filmfel('Filen har ingen bild.');
    if (bildspar.length > 1) throw new Filmfel('Filen har mer än en film i sig. Spara filmen för sig.');
    const stbl = en(trak, 'mdia', 'minf', 'stbl');
    const { bredd, hojd } = storlekUr(trak, stbl);
    if (bredd === 0 || hojd === 0) throw new Filmfel(TRASIG);
    return { bredd, hojd, ...takten(en(trak, 'mdia', 'mdhd'), en(stbl, 'stts')) };
  } catch (fel) {
    // En läsning utanför en låda betyder att lådan är för kort.
    throw fel instanceof RangeError ? new Filmfel(TRASIG) : fel;
  }
}
