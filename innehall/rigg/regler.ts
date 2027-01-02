// Vad ta-in.ts hämtar ur games, och de ändringar som inte går att räkna ut.
//
// En regel säger hur många gånger den ska träffa. Stämmer det inte stannar intaget och nämner regeln. En regel bär aldrig
// ett personnamn: den pekar ut stället med koden runt om. Fältnamn som läses ur 3D-filen ändras aldrig.

/** En fil i games och vår kopia av den. Sökvägarna går från games rot och från innehall/rigg. */
export type Kallfil = { readonly ur: string; readonly till: string; /** Vad filen gör. Står i huvudet. JSON har inget huvud. */ readonly gor?: string };

type Bas = { readonly namn: string; readonly fil: string; readonly traffar: number };
export type Regel = Bas &
  (
    | { /** Byter text. Källan är då utan kommentarer. */ readonly sok: RegExp; readonly mot: string }
    | { /** Stryker fältet ur typer och objekt, om `i` finns bara i satserna som skapar de namnen. */ readonly strykFalt: string; readonly i?: readonly string[] }
    | { /** Första gruppen i mönstret är det gamla namnet. Det byts överallt i filen. */ readonly dopOm: RegExp; readonly till: string }
    | { /** `import * as T` ur paketet blir namngivna importer. */ readonly namngeImport: string }
  );

export type Intag = {
  readonly filer: readonly Kallfil[];
  readonly regler: readonly Regel[];
  /** Filer i games som en egen fil här ersätter. */
  readonly ersatta: Readonly<Record<string, string>>;
  /** Paket som de speglade filerna får läsa. */
  readonly paket: readonly string[];
};

const KROPP = 'rorelser/rigg/dockan/kropp';

export const INTAG: Intag = {
  filer: [
    { ur: 'gemensamt/rigg/leder.json', till: 'leder.json' },
    { ur: 'gemensamt/rigg/mimik.json', till: 'mimik.json' },
    { ur: 'gemensamt/rigg/handprofiler.json', till: 'handprofiler.json' },
    // Standardskelettet: varje led med sin förälder, mimikens former och avtrycket av grunddockans yta.
    { ur: 'gemensamt/rigg/standard.json', till: 'standard.json' },
    { ur: 'rorelser/rigg/glb.ts', till: 'glb.ts', gor: 'Prövar leder och hudvikter i en dockas 3D-fil, och gör en kopia för scenen.' },
    { ur: `${KROPP}/figure-model.ts`, till: 'figur/figure-model.ts', gor: 'Laddar en docka och ställer hela kroppen i en pose.' },
    { ur: `${KROPP}/doll.ts`, till: 'figur/doll.ts', gor: 'Grunddockans mått, och var den sitter vid bordet.' },
    { ur: `${KROPP}/hand-rule.ts`, till: 'figur/hand-rule.ts', gor: 'Vad en hand kan göra: ledernas gränser, och vad som bryter mot dem.' },
    { ur: `${KROPP}/hand-pose.ts`, till: 'figur/hand-pose.ts', gor: 'Handens egna riktningar ur dess 21 punkter.' },
    { ur: `${KROPP}/armbage.ts`, till: 'figur/armbage.ts', gor: 'Armbågens hjälpleder och underarmens vridning.' },
    { ur: `${KROPP}/korttumboj.ts`, till: 'figur/korttumboj.ts', gor: 'Kortets böjning under tummen, och avståndet till papperet.' },
    { ur: `${KROPP}/fingertopp.ts`, till: 'figur/fingertopp.ts', gor: 'Fingertoppens mitt och radie, mätta på huden.' },
    { ur: `${KROPP}/vilohand.ts`, till: 'figur/vilohand.ts', gor: 'Böjer fingrarna i handen som vilar, tills huden möter filten och sargen.' },
    { ur: 'rorelser/rigg/armbagslyft.ts', till: 'figur/armbagslyft.ts', gor: 'Lyfter vänster armbåge vid skon, och räknar ut fotstödet.' },
    { ur: 'rorelser/rigg/bordskontakt.ts', till: 'figur/bordskontakt.ts', gor: 'Håller fingrar och ärmar utanför filten och sargen.' },
    { ur: 'rorelser/rigg/fingergrepp.ts', till: 'figur/fingergrepp.ts', gor: 'Böjer ett finger mot greppet med dockans egna längder.' },
    { ur: 'rorelser/rigg/kortgrepp.ts', till: 'figur/kortgrepp.ts', gor: 'Mäter fingrarnas avstånd till kortets kant, och stöder tummen när kortet vänds.' },
    { ur: 'rorelser/rigg/individuell.ts', till: 'figur/individuell.ts', gor: 'Höft, hållning och armbågar efter den enskilda kroppen.' },
    { ur: 'rorelser/rigg/handmatt.ts', till: 'figur/handmatt.ts', gor: 'Handens avstånd till kortet i skons mynning, och hur fingrarna styrs dit.' },
    { ur: 'rorelser/rigg/sarg.ts', till: 'figur/sarg.ts', gor: 'Planerar armens väg över sargen i förväg.' },
    { ur: 'rorelser/rigg/handplan.ts', till: 'figur/handplan.ts', gor: 'Vilken handpose som gäller i en ruta, och hur mycket den får flytta fingrarna.' },
    { ur: 'rorelser/rigg/nacke.ts', till: 'figur/nacke.ts', gor: 'Hur mycket halsen rätar upp sig när bålen fälls framåt.' },
    { ur: 'rorelser/rigg/markerfack.ts', till: 'figur/markerfack.ts', gor: 'Hur djupt handen får nå i brickans två markerfack.' },
    { ur: 'rorelser/rigg/hogerfingrar.ts', till: 'figur/hogerfingrar.ts', gor: 'Ger höger hands fingrar plats bredvid varandra och vid pekningen.' },
    { ur: 'rorelser/rigg/vansterfingrar.ts', till: 'figur/vansterfingrar.ts', gor: 'Skiljer vänster hands fingrar åt när de vilar.' },
    { ur: 'rorelser/rigg/insamling.ts', till: 'figur/insamling.ts', gor: 'Håller isär händerna när korten samlas in.' },
    { ur: 'rorelser/rigg/fingerplats.ts', till: 'figur/fingerplats.ts', gor: 'Vrider isär fingrar vars hud går ihop.' },
    { ur: 'rorelser/rigg/standarden/handankare.ts', till: 'figur/handankare.ts', gor: 'Fingrarnas justering i varje handpose, i millimeter.' },
    { ur: 'rorelser/rigg/standarden/skogrepp.ts', till: 'figur/skogrepp.ts', gor: 'Greppet om kortet i skons mynning: avstånd och vinklar.' },
    { ur: 'gemensamt/rigg/hand.ts', till: 'figur/hand.ts', gor: 'Handens punkter och fingrar.' },
    { ur: 'rorelser/rigg/standarden/rigg.ts', till: 'figur/rigg.ts', gor: 'Ledernas och ansiktsformernas namn, och hur en mimik sätts.' },
    { ur: 'gemensamt/hojd.ts', till: 'figur/hojd.ts', gor: 'Kroppslängd i centimeter.' },
    { ur: 'rorelser/spar.ts', till: 'figur/spar.ts', gor: 'Ett rörelsespårs form.' },
  ],
  ersatta: {
    'rorelser/rigg/standarden/space.ts': 'figur/bordet.ts',
    'rorelser/rigg/standarden/table-live.ts': 'figur/bordet.ts',
  },
  paket: ['three', 'three/addons/loaders/GLTFLoader.js'],
  regler: [
    { namn: 'om-texterna', fil: 'figur/doll.ts', traffar: 4, strykFalt: 'about' },
    { namn: 'texten om helheten', fil: 'figur/doll.ts', traffar: 3, strykFalt: 'all' },
    { namn: 'texten om platsen', fil: 'figur/doll.ts', traffar: 2, strykFalt: 'place', i: ['Seat', 'GRUNDENS_PLATS'] },
    { namn: 'importen av personlistan', fil: 'figur/doll.ts', traffar: 1, sok: /^import \{PERSONDOCKOR, type PersonDocka\} from '\.\/persondockor\.ts';\n/gm, mot: '' },
    { namn: 'persondocka', fil: 'figur/doll.ts', traffar: 1, sok: /^export function persondocka\([^]*?^\}\n/gm, mot: '' },
    { namn: 'personlistan', fil: 'figur/doll.ts', traffar: 1, sok: /, \.\.\.Object\.fromEntries\(Object\.entries\(PERSONDOCKOR\)\.map\(.*\)\)(?=\};)/g, mot: '' },
    { namn: 'variabeln för äldre exporter', fil: 'figur/figure-model.ts', traffar: 6, dopOm: /const (\w+) = !!bands\?\.Left && !!bands\?\.Right/, till: 'aldreExport' },
    { namn: 'importen av three', fil: 'figur/figure-model.ts', traffar: 1, namngeImport: 'three' },
    { namn: 'importen av three', fil: 'figur/armbage.ts', traffar: 1, namngeImport: 'three' },
    { namn: 'listor med nollor', fil: 'figur/figure-model.ts', traffar: 3, sok: /new Array<number>\((\w+)\)\.fill\(0\)/g, mot: 'Array.from({length: $1}, () => 0)' },
    { namn: 'frågan efter document', fil: 'figur/figure-model.ts', traffar: 1, sok: /typeof document !== 'undefined'/g, mot: "'document' in globalThis" },
    { namn: 'importer som ingen läser', fil: 'figur/hand-pose.ts', traffar: 1, sok: /\{add, cross, dot, length, /g, mot: '{cross, dot, ' },
    { namn: 'handposens profil finns', fil: 'figur/handplan.ts', traffar: 1, sok: /const profil=profiler\[namn\];/g, mot: 'const profil=profiler[namn]!;' },
  ],
};
