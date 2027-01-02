// Dörrens typer, delarnas signaturer, och de få av webbläsarens typer som koden behöver. Bara typer, och en rad för webbläsaren.
//
// Allt mäts i meter i bordets koordinater (innehall/bord/format.ts), och skärmen i CSS-punkter från ytans övre vänstra hörn.
import type { Bakgrundsvisning } from '@scout/innehall-bakgrunder/format';
import type { Bord, Fyrhorning, Kamera, KortId, Kortlage, Plats, Punkt, Tillbehor } from '@scout/innehall-bord/format';
import type { Bakning, Stallning } from '@scout/innehall-rigg/bakfil';
import type { Bordsscen } from '@scout/innehall-scener/format';
import type { Bordsbild, Bordskort, Kortmotiv, Lostkort } from '@scout/visning-klippvaljare';
import type { Scene, Texture, WebGLRenderer } from 'three';

/** `dator` och `telefon` har skugga och högst två bildpunkter per punkt. `enkel` har ingen skugga och en bildpunkt per punkt. */
export type Niva = 'dator' | 'telefon' | 'enkel';

/** Det scenen använder av ett `canvas`. Sidan bestämmer ytans storlek med sin stil, aldrig scenen. */
export type Rityta = {
  readonly clientWidth: number;
  readonly clientHeight: number;
  addEventListener(namn: string, svara: () => void): void;
  removeEventListener(namn: string, svara: () => void): void;
};

export type Platspunkt = { readonly plats: Plats; readonly x: number; readonly y: number };

export type Uppspelarval = {
  readonly yta: Rityta;
  readonly scen: Bordsscen;
  /** Adresser: bordets 3D-fil, och rummets bild när scenen börjar med ett rum. Studion syns tills bilden finns. */
  readonly filer: { readonly bord: string; readonly bakgrund?: string };
  readonly niva: Niva;
  /** Något gick sönder efter starten, till exempel att grafiken tappades. Texten går att visa. Stäng scenen och börja om. */
  fel(orsak: string): void;
};

// Korten på bordet bor i visning/klippvaljare, så att klienten kan läsa dem utan scenen.
export type { Bordsbild, Bordskort, Kortmotiv, Lostkort };

export type Uppspelare = {
  /** Bordet och bakgrunden syns. Nekas om bordets fil inte går att läsa, eller om scenen stängs innan den är klar. */
  readonly klar: Promise<void>;
  /** Kastar ett fel om bordet har en annan form än måtten. Det förra bordet är då kvar. */
  bytBord(bord: Bord): void;
  /**
   * Färg och studio syns genast, i samma anrop. Ett rum behöver adressen till sin bild (`bild`): löftet är klart när bilden syns
   * och nekas med en mening som går att visa. Den förra bakgrunden ligger kvar till dess. Det sista valet vinner: ett löfte för
   * ett rum som har valts bort är klart utan att rummet visas. En platt bild kastar ett fel på en gång.
   */
  bytBakgrund(bakgrund: Bakgrundsvisning, bild?: string): Promise<void>;
  /**
   * Allt som ska ligga på bordet, direkt på plats. Ersätter den förra bilden. Före `klar` sparas bilden och visas med bordet.
   * Kastar ett fel vid en okänd plats, samma plats två gånger eller för många kort. Den förra bilden är då kvar.
   */
  lagg(bild: Bordsbild): void;
  /** Ringarna nu, och varje gång ytan ändrar storlek. Svaret avslutar. */
  vidPlatser(cb: (platser: readonly Platspunkt[]) => void): () => void;
  /** Ritar en gång till, genast. För den som läser en bildpunkt direkt efteråt. */
  rita(): void;
  /** Nät, bilder och program i grafikminnet. Noll efter stang(). */
  minne(): number;
  stang(): void;
  /** Spelar filmer i samma bild som bordet och korten. Kör den efter `klar`. En ny film stänger den förra. */
  film(val: Filmval): Film;
  /** Ställer dockan vid bordet, i vila. Kör den efter `klar`. Nekas med en mening som går att visa, och bordet är då orört. */
  docka(val: Dockval): Promise<Docka>;
  /** Trianglar och ritanrop i en bild, skuggan medräknad. */
  ritning(): { readonly trianglar: number; readonly ritanrop: number };
  /** Skon och slasken. `null` tar bort båda. Utan anrop ritas ingen av dem. */
  bytTillbehor(val: Tillbehorsval | null): void;
  /**
   * Visar en färdig pose på dockan som står framme, och stannar det hon gör. Korten på bordet ligger kvar, och posens kort syns i
   * handen med baksidan. Kastar en mening som går att visa, och då är inget ändrat.
   */
  visaPose(pose: Pose): void;
  /**
   * Var på ytan hennes hand, armbåge eller blickpunkt syns nu. Null utan docka, utan yta, bakom kameran, och för blicken när ingen
   * pose med en blick visas. `sida` är hennes egen, och null för blicken.
   */
  punkt(del: Posedel, sida: 'R' | 'L' | null): Skarmpunkt | null;
  /** Scenen som den är nu, som JPEG i just det måttet. Null före `klar`, efter stang(), när bilden blev tom och när den inte gick att ta. */
  stillbild(matt: { readonly bredd: number; readonly hojd: number }): Promise<Blob | null>;
  /**
   * Ställer en okänd 3D-fil ur minnet bakom bordet, stilla eller med dess egna rörelser. Kör den efter `klar`. Den förra dealern
   * står kvar tills löftet är klart. Nekas med en mening som går att visa, och scenen är då orörd. En senare `docka` stänger modellen.
   */
  modell(val: Modellval): Promise<Modell>;
  /**
   * Ritar scenen i flera rutor på ytan, var och en med egen kamera. Ytan mellan dem är genomskinlig. `las` körs före varje bild, så
   * kamerorna får följa dockan. En tom lista ger en tom yta, och null ger bordets kamera och hela ytan tillbaka.
   */
  narbilder(las: (() => readonly Narbild[]) | null): void;
  /**
   * Byter bordet mot en 3D-fil ur minnet. Kör den efter `klar`. Det förra bordet står kvar tills löftet är klart. Nekas med en mening
   * som går att visa, och scenen är då orörd. `bytBord` färgar också det egna bordet, när filen har en filt. Korten ligger där de låg.
   */
  egetBord(val: Egetbordsval): Promise<Egetbord>;
};

/** `ruta` i CSS-punkter från ytans övre vänstra hörn. `fran` och `mot` i bordets koordinater, `synfalt` i grader på höjden. */
export type Narbild = {
  readonly ruta: { readonly x: number; readonly y: number; readonly bredd: number; readonly hojd: number };
  readonly fran: Punkt;
  readonly mot: Punkt;
  readonly synfalt: number;
};

/** En del av scenen. `slapp` tar bort den ur scenen och lämnar tillbaka allt grafikminne den har tagit. */
export type Scendel = { slapp(): void };

// Delarnas signaturer. index.ts sätter ihop dem och ritar om efter varje anrop, så delarna ritar aldrig själva.

/** Bordet i scenen. Ett dolt bord ritas inte och ger ingen skugga, men går att visa igen genast. */
export type Bordsdel = Scendel & { byt(bord: Bord): void; visa(pa: boolean): void };

/**
 * bord.ts. Löftet nekas med en mening som går att visa om filen inte går att hämta i tid eller läsa. Avbryts `avbryt` nekas det
 * genast, med dess skäl. Bordet läggs i scenen när det är helt klart. Nät som ska ge skugga har `castShadow` satt innan löftet är
 * klart.
 */
export type LaddaBord = (scen: Scene, adress: string, bord: Bord, avbryt?: AbortSignal) => Promise<Bordsdel>;

/**
 * studio.ts. Lamporna och omgivningsljuset gäller alltid. `visa` slår bara av och på fonden och golvet. `skugga` är
 * skuggbildens sida i punkter, och 0 är ingen skugga. scen.ts har redan ställt in tonkurvan och skuggans sort.
 */
export type SkapaStudio = (ritare: WebGLRenderer, scen: Scene, skugga: number) => Scendel & { visa(pa: boolean): void };

/**
 * bakgrund.ts. `byt` kastar ett fel i klartext för ett slag som inte går att visa, innan något har ändrats. Löftet svarar om ett
 * rum har lagts i scenen sedan anropet, och då behöver bilden ritas om. `hamta` är hamtaRumsbild i rum.ts.
 */
export type SkapaBakgrund = (
  scen: Scene,
  studio: { visa(pa: boolean): void },
  hamta?: (adress: string, oskarpa: number, avbryt: AbortSignal) => Promise<Texture>,
) => Scendel & { byt(visning: Bakgrundsvisning, bild?: string): Promise<boolean> };

/** kortlager.ts. `lagg` kastar innan något har ändrats. `slapp` tar inte bilden, den lämnar den tillbaka som ritade den. */
export type SkapaKortlager = (scen: Scene, bild: Texture) => Scendel & { lagg(bild: Bordsbild): void };

/** En rektangel i kortens bild, i andelar av bilden. `v0` är nederkanten. */
export type Ruta = { readonly u0: number; readonly v0: number; readonly u1: number; readonly v1: number };

/** kortbild.ts. Var i bilden motivet står. `null` är baksidan och `kant` är papperet i kortets kant. */
export type LasRuta = (motiv: Kortmotiv | null | 'kant') => Ruta;

/** kortbild.ts. Kastar i klartext om webbläsaren inte kan rita. */
export type RitaKortbild = () => Texture;

/** kortbana.ts. Andel 0 är baksidan upp, 1 är framsidan upp, precis på `lage`. */
export type Vandning = (lage: Kortlage, andel: number) => Fyrhorning;

/** kortbana.ts. Andel 0 är `kort` som de ligger, 1 är ett tomt bord. */
export type Insamling = (kort: readonly Bordskort[], andel: number) => Bordsbild;

// Webbläsaren. Rotens tsconfig har inte dess typer. Det här kan tas bort när mappen har en egen tsconfig.

/** Det som trycket och kortens bilder använder av en ritad bild. */
export type Pensel = {
  font: string;
  textAlign: 'center';
  textBaseline: 'middle';
  fillStyle: string;
  strokeStyle: string;
  lineWidth: number;
  globalAlpha: number;
  save(): void;
  restore(): void;
  translate(x: number, y: number): void;
  rotate(vinkel: number): void;
  scale(x: number, y: number): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  bezierCurveTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): void;
  closePath(): void;
  rect(x: number, y: number, bredd: number, hojd: number): void;
  arc(x: number, y: number, radie: number, fran: number, till: number): void;
  stroke(): void;
  fill(): void;
  clip(): void;
  fillRect(x: number, y: number, bredd: number, hojd: number): void;
  fillText(text: string, x: number, y: number): void;
  measureText(text: string): { readonly width: number };
};

export type Ritduk = { width: number; height: number; getContext(slag: '2d'): Pensel | null };

/** Sidans typsnitt. `load` hämtar dem som behövs för texten och svarar med dem som finns: inga, om sidan saknar typsnittet. */
export type Typsnitt = { load(typsnitt: string, text?: string): Promise<readonly unknown[]> };

export type Webblasare = {
  readonly devicePixelRatio: number;
  /** `fonts` saknas på provens påhittade sida. */
  readonly document: { createElement(namn: 'canvas'): Ritduk; readonly fonts?: Typsnitt };
  requestAnimationFrame(svara: (nu: number) => void): number;
  cancelAnimationFrame(nr: number): void;
  readonly ResizeObserver: new (svara: () => void) => { observe(del: Rityta): void; disconnect(): void };
  addEventListener(namn: 'resize', svara: () => void): void;
  removeEventListener(namn: 'resize', svara: () => void): void;
  createImageBitmap(
    kalla: unknown,
    val?: { readonly resizeWidth: number; readonly resizeHeight: number; readonly resizeQuality: 'high' },
  ): Promise<Rumsbitmap>;
};

/** Webbläsarens fönster. Läs det först när något ska ritas, aldrig när filen läses in: Node har det inte. */
export const webb = globalThis as unknown as Webblasare;

// Filmen. En ruta räknas från 0 i filmens egen bildfrekvens.

export type Filmklipp = {
  readonly adress: string;
  readonly bilderPerSekund: number;
  /** Filmens egna punkter, utan masken. */
  readonly bild: { readonly bredd: number; readonly hojd: number };
  /** Var i kamerans bild filmen ligger, i kamerans punkter. */
  readonly utsnitt: { readonly x: number; readonly y: number; readonly bredd: number; readonly hojd: number };
  /** Grön bakgrund, eller en dubbelt så hög film med bilden överst och masken under. Vitt i masken syns. */
  readonly genomskinlighet: 'gron' | 'mask';
};

/**
 * Rutorna i filmen, båda med. Ett led börjar i den bild där det förra slutade. `tidigast` är när ledets första ruta ska synas, i ms
 * från `spela` på skärmens klocka. Till dess står det förra ledets sista bild kvar. Är tiden inne tar ledet över, och är den förbi
 * hoppas det över. Utan `tidigast` går leden i ett svep.
 */
export type Filmled = { readonly klipp: Filmklipp; readonly forsta: number; readonly sista: number; readonly tidigast?: number };

export type Filmhuvud = {
  /** Det som ritas: ett videoelement eller ett canvas. */
  readonly bild: unknown;
  /** Börjar hämta en film som snart ska visas. Bilden ändras inte. Ett huvud som inte hämtar något saknar den. */
  hamta?(klipp: Filmklipp): void;
  /** Bilden står stilla på rutan när det är klart. Nekas om filmen inte går att läsa. Utan löfte är det klart genast. */
  ladda(klipp: Filmklipp, ruta: number): void | Promise<void>;
  spela(): void;
  stanna(): void;
  /** Rutan som syns, eller null när ingen har visats än. */
  ruta(): number | null;
  slapp(): void;
};

export type Filmval = {
  readonly led: readonly Filmled[];
  /** Körs två gånger: huvudena turas om. */
  readonly huvud: () => Filmhuvud;
  /** Korten i rutan. Samma objekt när inget har ändrats. `syns` är falskt när filmen inte kan visa rutan: då står den förra bilden kvar. */
  kort(led: number, ruta: number, syns?: boolean): Bordsbild;
  /** Sista rutan i sista ledet har visats. */
  klar?(): void;
};

export type Film = {
  /** Allt är ritat en gång, och filmen kan starta utan att hacka. */
  readonly redo: Promise<void>;
  /** Från början. */
  spela(): void;
  /** Stannar på rutan. Klart genast när huvudet laddar genast, annars när löftet är klart. */
  stall(led: number, ruta: number): void | Promise<void>;
  stang(): void;
};

/** Hur grön bakgrunden är: grönt minus det största av rött och blått, 0 till 1. `andel` är hur mycket av bilden som är grönt. */
export type Gronmatt = { readonly niva: number; readonly spridning: number; readonly andel: number };

/** filmyta.ts. `forbered` laddar upp bilden utan att visa den, och `gront` är null när filmen har mask. `visa` tar huvudets bild som den är nu. */
export type SkapaFilmyta = (scen: Scene, kamera: Kamera) => Scendel & {
  forbered(huvud: 0 | 1, bild: unknown, klipp: Filmklipp, gront: Gronmatt | null): void;
  visa(huvud: 0 | 1): void;
};

/** Raderna i `tillbehorslista.ts`. Ett okänt id ritas som det första i listan. */
export type Tillbehorsval = { readonly sko: Tillbehor; readonly slask: Tillbehor };

/** En uppackad bild. Den ligger i minnet tills den stängs. */
export type Rumsbitmap = { readonly width: number; readonly height: number; close(): void };

// Dockan. En ruta räknas här från 0 i hela förloppet, 30 per sekund, med övergångarna medräknade.

/** Ett led är en bakad rörelse. `bakning` är null när filen saknas eller är trasig: då läggs kortet direkt, eller kastas med `kast`. */
export type Dockled = {
  readonly bakning: Bakning | null;
  readonly lagger: Bordskort | null;
  /** Korten som lämnar bordet: från ledets första ruta när det också lägger ett kort, annars i den sista. */
  readonly tar?: readonly KortId[];
  /** Utan bakning glider kortet själv från skon till sin plats, och dealern står still. */
  readonly kast?: boolean;
  /** Ledet börjar tidigast så här många ms från planens början, och dealern står still till dess. */
  readonly tidigast?: number;
  /** 1 är rörelsens egen fart. 1,5 är en och en halv gång så fort. */
  readonly fart?: number;
};

/** `fil` är adressen till dockans 3D-fil. Vilan är sista rutan i `vila`. Utan den syns hon först när en rörelse börjar, och vilan är den rörelsens början. */
export type Dockval = {
  readonly fil: string;
  readonly vila: Bakning | null;
  /** Avbryts den innan hon står framme nekas löftet, och den förra dealern står kvar. */
  readonly avbryt?: AbortSignal;
};

export type Docka = {
  /**
   * Från början, och till vilan när leden är slut. `bord` är korten som ligger när rörelsen börjar, och utan den ligger de som
   * redan är lagda. Kastar en mening som går att visa om två led i följd inte möts. Det hon gjorde fortsätter då.
   */
  spela(led: readonly Dockled[], val?: { readonly bord?: Bordsbild; klar?(): void }): void;
  /**
   * Räknar övergångarna till och från vilan i förväg, så att samma led sedan startar genast. Sidan står still så länge, så kör den
   * när inget rör sig. Inget syns, och kastar som `spela`.
   */
  forbered(led: readonly Dockled[]): void;
  pausa(): void;
  fortsatt(): void;
  /** Stannar på rutan. */
  stall(ruta: number): void;
  ruta(): number;
  /** Hela förloppets längd, övergångarna med. */
  rutor(): number;
  /** Ledens läge på bordet, eller null om dockan inte har leden. */
  punkt(led: string): Punkt | null;
  /** Händernas lägsta punkt över filten, i meter. */
  handhojd(): number;
  /** Tar bort dockan. Korten ligger kvar. */
  stang(): void;
};

/** Ställningen vid en andel från 0 till 1. Ändarna är exakt de två ställningarna. */
export type Overgang = (andel: number) => Stallning;

export type Figur = Scendel & {
  /** Utan en enda led i ställningen syns hon inte. */
  stall(stallning: Stallning): void;
  punkt(led: string): Punkt | null;
  handhojd(): number;
  /** Från en ställning till en annan utan att handen går under filten. */
  overgang(fran: Stallning, till: Stallning): Overgang;
};

/** docka.ts. Löftet nekas som i `LaddaBord`. Dockan läggs i scenen när den är hel, och `castShadow` är då satt. */
export type LaddaDocka = (scen: Scene, adress: string, avbryt?: AbortSignal) => Promise<Figur>;

/** Det leden har gjort med korten: de lagda som ligger kvar, och platserna som är tomma i bilden från början. */
export type Bordsandring = { readonly lagda: readonly Bordskort[]; readonly borta: readonly KortId[] };

/** dockspelare.ts. Allt som syns i en ruta: ställningen, kortet i handen och det leden har gjort med korten på bordet. */
export type Forlopp = {
  readonly rutor: number;
  vid(ruta: number): { readonly stallning: Stallning; readonly hand: Lostkort | null } & Bordsandring;
};

// Posen. Den räknas av den som visar den: scenen når aldrig figurmodellen.

/** En färdig pose, i samma form som en ruta i en bakad fil. */
export type Pose = {
  readonly stallning: Stallning;
  /** Punkten hon ser på, i meter i bordets koordinater. */
  readonly blick?: Punkt;
};

export type Posedel = 'hand' | 'armbage' | 'blick';

/** CSS-punkter från ytans övre vänstra hörn. `meter` är en CSS-punkts längd på det avståndet från kameran. */
export type Skarmpunkt = { readonly x: number; readonly y: number; readonly meter: number };

// Den egna modellen. En okänd fil som någon provar, utan krav på skelett.

/** `fil` är en blob-adress. Allt annat nekas, så att en okänd fil aldrig hämtas från nätet. */
export type Modellval = {
  readonly fil: string;
  /** Falskt: modellen står stilla i filens grundläge, också när filen har egna rörelser. */
  readonly spela: boolean;
  /** Som i `Dockval`. */
  readonly avbryt?: AbortSignal;
};

/** `hojd` är som i filen, i meter, också när modellen visas i en annan storlek. `rorelser` är hur många filen har, spelade eller inte. */
export type Modell = { readonly hojd: number; readonly rorelser: number; stang(): void };

/** egen-modell.ts. Modellen ligger i scenen, men syns inte förrän `visa`. `tick` för de egna rörelserna framåt, och utan den står modellen i
 * filens grundläge. */
export type Modellfigur = Scendel & { readonly hojd: number; readonly rorelser: number; visa(): void; tick(sekunder: number): void };

/** egen-modell.ts. Löftet nekas som i `LaddaDocka`. */
export type LaddaModell = (scen: Scene, adress: string, avbryt?: AbortSignal) => Promise<Modellfigur>;

// Det egna bordet. En okänd fil som någon provar i stället för bordets egen.

/** Hur bordet i filen ställs: storleken gånger `skala`, och sedan `flytt` i meter. `{ skala: 1, flytt: [0, 0, 0] }` är som i filen. */
export type Bordsplats = { readonly skala: number; readonly flytt: Punkt };

/** `fil` och `avbryt` som i `Modellval`. `plats` kommer ur `matBord` i bordsmatning.ts. */
export type Egetbordsval = { readonly fil: string; readonly plats: Bordsplats; readonly avbryt?: AbortSignal };

/** `fargas` är falskt när filen saknar filten, och då behåller bordet sina egna färger. `stang` ger tillbaka det vanliga. */
export type Egetbord = { readonly fargas: boolean; stang(): void };

/** eget-bord.ts. Löftet nekas som i `LaddaModell`. Bordet ligger dolt i scenen. */
export type LaddaEgetBord = (scen: Scene, adress: string, plats: Bordsplats, bord: Bord, avbryt?: AbortSignal) => Promise<Bordsdel & Omit<Egetbord, 'stang'>>;
