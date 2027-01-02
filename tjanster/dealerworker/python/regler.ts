// Vad ta-in.ts hämtar ur games, och de ändringar som inte går att räkna ut.
//
// En ny del av kedjan läggs till som en rad till i DELAR och sina regler i REGLER. Kommandot ändras inte.
//
// En fil i UTANFOR_GIT läses och låses med sitt avtryck, men skrivs aldrig i repot.
//
// En regel säger hur många gånger den ska träffa. Stämmer det inte stannar intaget och nämner regeln. En regel bär aldrig
// ett personnamn: den pekar ut stället med koden runt om.

/** En fil i games och vår kopia av den. Sökvägarna går från games rot och från den här mappen. */
export type Kallfil = { readonly ur: string; readonly till: string; /** Vad filen gör. Står i huvudet. */ readonly gor: string };
/** En datafil som kedjan läser men som inte får ligga i Git. */
export type Utanfor = Kallfil & { /** En mening som står i kvittot. */ readonly varfor: string };
/** Byter text i vår kopia. Pythonkod är då utan kommentarer. */
export type Regel = { readonly namn: string; readonly fil: string; readonly traffar: number; readonly sok: RegExp; readonly mot: string };

export type Intag = {
  readonly filer: readonly Kallfil[];
  readonly utanforGit: readonly Utanfor[];
  readonly regler: readonly Regel[];
  /** Det som en speglad fil får läsa utöver de andra speglade filerna. Inget här når nätet. */
  readonly moduler: readonly string[];
};

const GRUND = 'motor/bygge/grundperson';
const bygge = (fil: string, gor: string): Kallfil => ({ ur: `motor/${fil}`, till: fil, gor });
const mun = (fil: string, gor: string): Kallfil => bygge(`bygge/miner/${fil}`, gor);
const grund = (fil: string, gor: string): Kallfil => ({ ur: `${GRUND}/${fil}`, till: `bygge/grundperson/${fil}`, gor });
const prov = (fil: string, gor: string): Kallfil => ({ ur: `tester/${fil}`, till: `prov/bygge/${fil}`, gor });

/** Kedjans delar, i den ordning de körs. */
export const DELAR: Readonly<Record<string, readonly Kallfil[]>> = {
  kropp: [
    bygge('bygge/lokalt.py', 'Var Blender, mätningens Python och mätmodellerna ligger, och hur ett hjälpprogram startas.'),
    grund('grundperson.py', 'Steget kropp: skelett, hudvikter, blinkning, mimik och armbågar på personens egen yta.'),
    grund('avatar_meshy_build.py', 'Riggar ytan och mäter ansiktet för uttryck och blinkningar.'),
    grund('avatar_digit_deformation.py', 'Håller handflatan stilla när ett finger böjs.'),
    grund('avatar_meshy_fingers.py', 'Flyttar en fingerled som hamnat fel in i sitt eget finger.'),
    grund('avatar_elbow.py', 'Armbågens hjälpleder, och valet av bindning per arm.'),
    grund('avatar_elbow_surface.py', 'Körs av Blender: räknar trianglar som korsar varandra före och efter.'),
    grund('avatar_sleeve_fit.py', 'Fördelar vikterna mellan arm och bål så att ärmen inte viker sig.'),
    grund('glb.py', 'Läser och skriver dockans 3D-fil, och räknar ledernas matriser.'),
    grund('filer.py', 'Filavtryck, och kvitton som skrivs hela eller inte alls.'),
    grund('bygg.py', 'Den neutrala modellen, utan mätklippet.'),
    grund('armbagsvikter.py', 'Rensar små handvikter ur armbågens område.'),
    grund('montera.py', 'Lägger ansiktets former på den riggade ytan.'),
    grund('rackvidd.py', 'Armens räckvidd som mätklipp, och valet av axelvikter.'),
    grund('kroppsform.py', 'Fäster ansiktet i huvudet.'),
    grund('rigg/surface.py', 'Läser ytan och ritar den från en känd vinkel.'),
    grund('rigg/bind_mesh.py', 'Anpassar skelettet till mätningarna och binder huden vid det.'),
    grund('rigg/armkedja.py', 'Ledernas lägen i armar och fingrar, lika på båda sidor.'),
    grund('rigg/render_source.py', 'Prövar att bilderna och mätningarna hör till samma yta.'),
    grund('rigg/render_poses.py', 'Ritar ytan från sju vinklar till mätningen.'),
    grund('rigg/track_render.py', 'Körs i miljön matning: hittar kropp och händer i bilderna.'),
    grund('rigg/refine_shoulders.py', 'Jämnar ut armens vikter genom armhålan.'),
    grund('portratt/mesh_atlas.py', 'Ritar ansiktet framifrån med känd kamera.'),
    grund('portratt/mesh_landmark.py', 'Körs i miljön matning: hittar ansiktets punkter i bilden.'),
    grund('ansikte/bygg_mimik.py', 'Ansiktets uttryck som former på personens egen yta.'),
    grund('ansikte/meshy_ansikte.py', 'Ögonlocken, och provet av att de sluter.'),
  ],
  mun: [
    mun('mun_blick.py', 'Steget mun: läpparnas snitt, käken, blicken och leendena på personens egen yta.'),
    mun('munhala.py', 'Munhåla, tänder och tunga, bakom läpparna.'),
    mun('minbilder.py', 'Mäter personens miner i bilder, och väljer förvalet där en bild saknas.'),
    mun('minfalt.py', 'Gör ansiktspunkternas rörelse till en mjuk rörelse i huden, och rättar trianglar som vänds.'),
    mun('drivning.py', 'Från ansiktsmätningens värden till formernas styrka.'),
    mun('kontroll.py', 'Stegets egna kontroller: det gamla är orört och de nya formerna går åt rätt håll.'),
    mun('nat.py', 'Nätets hörn och trianglar, och hur en kant delas utan hål.'),
    mun('glbfil.py', 'Läser och skriver 3D-filen för mun och munformer.'),
    mun('raster.py', 'Ritar ytan rakt framifrån med djup.'),
    mun('mp_las.py', 'Körs i miljön matning: hittar ansiktets punkter och värden i bilder.'),
  ],
  tal: [
    bygge('bygge/lappsynk/lappformer.py', 'Steget tal: munformerna för tal, och resten av ansiktets uttryck.'),
  ],
  slut: [
    grund('export.py', 'Steget slut: underarmens vridleder, axlar, hals och höft, och slutprovet mot standardskelettet.'),
    grund('hals.py', 'Halsbasens och nackens vridpunkter ur den egna ytan.'),
    bygge('bygge/referenskropp.json', 'Måtten på en påhittad kropp, gjord med reglage i ett program. Steget slut läser rotens höjd över höften.'),
  ],
  prov: [
    prov('test_tumvikt.py', 'Tummens vikter mot hand och underarm, på påhittade punkter.'),
    prov('test_armkedja.py', 'Skelettets geometri och hudens vikter, på påhittade rör.'),
  ],
};

/** Munnens förval. Den som kör steget mun säger var filen ligger, se Forval i kor.ts. */
const FORVALEN = 'forval.json';
const UTANFOR_GIT: readonly Utanfor[] = [
  { ur: 'motor/bygge/miner/forval.json', till: FORVALEN, gor: 'Minernas storlek när personens egna bilder saknas.', varfor: 'Förvalen bygger på mätningar av verkliga personer.' },
];

const LOKALT = 'bygge/lokalt.py';
const ARMBAGE = 'bygge/grundperson/avatar_elbow.py';
const SLUTET = 'bygge/grundperson/export.py';
const ARMPROVET = 'prov/bygge/test_armkedja.py';

export const REGLER: readonly Regel[] = [
  // kor.ts säger var allt ligger. Förlagan letar i sin egen mapp.
  { namn: 'mappen med förlagans motor', fil: LOKALT, traffar: 1, sok: /^MOTOR = .*\n/gm, mot: '' },
  { namn: 'mätmodellernas mapp', fil: LOKALT, traffar: 1, sok: /MOTOR \/ "modeller" \/ namn/g, mot: 'Path(os.environ["MATMODELLER"]) / namn' },
  { namn: 'mätningens Python', fil: LOKALT, traffar: 1, sok: /MOTOR\.parent \/ "\.venv" \/ \(.*\)$/gm, mot: 'Path(os.environ["MATNINGENS_PYTHON"])' },
  { namn: 'inga skript ur filen som Blender öppnar', fil: ARMBAGE, traffar: 1, sok: /^( +)"--factory-startup",\n/gm, mot: '$&$1"--disable-autoexec",\n' },
  // Utan mellanslag läser kontrollen av namn och adresser matrisprodukten som en e-postadress.
  { namn: 'mellanslag i matrisprodukten', fil: 'bygge/grundperson/glb.py', traffar: 1, sok: /\bu@np\.diag\(/g, mot: 'u @ np.diag(' },
  // Ledlistan, standardskelettet och mimiken läses ur innehall/rigg, aldrig ur en egen kopia.
  { namn: 'ledlistan', fil: 'bygge/grundperson/rigg/armkedja.py', traffar: 1, sok: /parents\[4\] \/ "gemensamt\/rigg\//g, mot: 'parents[6] / "innehall/rigg/' },
  { namn: 'ledlistan, standardskelettet och mimiken', fil: SLUTET, traffar: 4, sok: /HAR\.parents\[2\] \/ "gemensamt\/rigg\//g, mot: 'HAR.parents[4] / "innehall/rigg/' },
  { namn: 'modulens plats', fil: 'prov/bygge/test_tumvikt.py', traffar: 1, sok: /^from motor\.bygge\./gm, mot: 'from bygge.' },
  { namn: 'riggens Python är den som kör provet', fil: ARMPROVET, traffar: 1, sok: /from motor\.bygg import PYTHON/g, mot: 'from sys import executable as PYTHON' },
  { namn: 'mappen med filerna som prövas', fil: ARMPROVET, traffar: 1, sok: /parents\[1\] \/ "motor" \/ "bygge"/g, mot: 'parents[2] / "bygge"' },
  // Modulen som provet läser hör till händernas form, och den är inte intagen.
  { namn: 'provet av armhålans vikter', fil: ARMPROVET, traffar: 1, sok: /^ {8}def test_armhala_[^]*?(?=^ {8}(?:@|def ))/gm, mot: '' },
  // Förlagan visar sin dokumenttext som hjälp. Den texten följer inte med hit, och utan regeln stannar steget på den.
  { namn: 'hjälptexten ur munnens dokumenttext', fil: 'bygge/miner/mun_blick.py', traffar: 1, sok: /description=__doc__\.split\("\\n"\)\[0\]/g, mot: '' },
  { namn: 'hjälptexten ur munformernas dokumenttext', fil: 'bygge/lappsynk/lappformer.py', traffar: 1, sok: /description=__doc__\.split\("\\n"\)\[0\]/g, mot: '' },
  { namn: 'felets hänvisning till mappen i games', fil: 'bygge/lappsynk/lappformer.py', traffar: 1, sok: / \(motor\/bygge\/miner\)/g, mot: '' },
  // En fil utan egna inställningar för bilden är hel enligt glTF, och den påhittade dockan i proven är en sådan. Beställt i games.
  { namn: 'bildens inställningar får saknas när munnen läggs in', fil: 'bygge/miner/mun_blick.py', traffar: 1, sok: /j\["samplers"\]\.append\(/g, mot: 'j.setdefault("samplers", []).append(' },
  { namn: 'bildens inställningar får saknas i kontrollen', fil: 'bygge/miner/kontroll.py', traffar: 2, sok: /\bja\["samplers"\]/g, mot: 'ja.get("samplers", [])' },
  // Förvalen ligger utanför Git. Stegen tal och slut läser in samma modul men aldrig filen, så där får platsen saknas.
  { namn: 'förvalens plats läses ur miljön', fil: 'bygge/miner/minbilder.py', traffar: 1, sok: /^import json\n/gm, mot: '$&import os\n' },
  { namn: 'förvalens plats', fil: 'bygge/miner/minbilder.py', traffar: 1, sok: /^FORVAL = HAR \/ "forval\.json"$/gm, mot: 'FORVAL = Path(os.environ.get("MUNNENS_FORVAL", "MUNNENS_FORVAL saknas"))' },
  { namn: 'förvalens avtryck i munnens kvitto', fil: 'bygge/miner/mun_blick.py', traffar: 1, sok: /\bsha\(HAR \/ n\)/g, mot: 'sha(minbilder.FORVAL if n == "forval.json" else HAR / n)' },
  // Den fria texten säger hur talen kom till. Koden läser den inte, och den ska inte följa med dit filen läggs.
  { namn: 'förvalens fria text', fil: FORVALEN, traffar: 1, sok: /"vad":"[^"]*",/g, mot: '' },
];

export const INTAG: Intag = {
  filer: Object.values(DELAR).flat(),
  utanforGit: UTANFOR_GIT,
  regler: REGLER,
  moduler: [
    'numpy', 'scipy', 'cv2', 'PIL', 'mediapipe', 'bpy', 'mathutils',
    '__future__', 'argparse', 'copy', 'hashlib', 'io', 'itertools', 'json', 'math', 'os', 'pathlib', 're', 'shutil', 'struct', 'subprocess', 'sys', 'tempfile', 'time', 'unittest',
  ],
};
