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
const mat = (fil: string, gor: string): Kallfil => ({ ur: `motor/${fil}`, till: `matning/${fil}`, gor });
const matprov = (fil: string, gor: string, namn = fil): Kallfil => ({ ur: `tester/${fil}`, till: `prov/matning/${namn}`, gor });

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
  matning: [
    { ur: 'gemensamt/personunderlag.json', till: 'matning/personunderlag.json', gor: 'Vinklarna, övningarna och filtyperna. Inga mått av en person.' },
    mat('filer.py', 'Filavtryck, säkra filnamn, och läsningen av en bild.'),
    mat('kvalitet.py', 'Reglerna för en bild: blick, min, ljus, skärpa och vad som stoppar den.'),
    mat('omtag.py', 'Vilka av kamerans bilder som har ersatts av en nyare.'),
    mat('paket.py', 'Vinklarna ur personunderlaget, och läsningen av kamerans lista.'),
    mat('kallor.py', 'En bild ur kameran, en film eller ett foto, alltid som samma slags bildpunkter.'),
    mat('video.py', 'Läser en films bilder med FFmpeg, i rätt färg, riktning och tid.'),
    mat('mediapipe_matt.py', 'Hittar ansikte och kropp i en bild, och räknar vinkel, ljus och skärpa.'),
    mat('matning.py', 'Mäter en bild, och säger om den duger till en vinkel.'),
    mat('person.py', 'En mapp per mätning. Den syns först när allt i den är klart.'),
    mat('serie.py', 'Mäter varje bild i varje fil, och hämtar tillbaka en vald bild punkt för punkt.'),
    mat('studio.py', 'En rad per bild till urvalet.'),
    mat('urval.py', 'Väljer bästa bild per vinkel, reserverna och personens egna miner.'),
  ],
  matprov: [
    matprov('kallor.py', 'Ett ritat färgfält som bild, film och foto, för proven av mätningen.', 'provkallor.py'),
    matprov('test_matning.py', 'Mätningen av en bild, med påhittade punkter efter igenkänningen.'),
    matprov('test_serie.py', 'Läsningen av film och av kamerans lista.'),
    matprov('test_personbygge.py', 'Urvalet, på påhittade mått.', 'test_urval.py'),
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
const URVALET = 'matning/urval.py';
const FILMEN = 'matning/video.py';
const BILDPROVET = 'prov/matning/test_matning.py';
const FILMPROVET = 'prov/matning/test_serie.py';
const URVALSPROVET = 'prov/matning/test_urval.py';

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
  // Mätningen. Modellerna ligger i avbilden och vinklarna bredvid koden.
  { namn: 'mätmodellernas plats läses ur miljön', fil: 'matning/matning.py', traffar: 1, sok: /^import json\n/gm, mot: '$&import os\n' },
  { namn: 'mätmodellernas mapp i mätningen', fil: 'matning/matning.py', traffar: 2, sok: /\bROT \/ "modeller"/g, mot: 'Path(os.environ["MATMODELLER"])' },
  { namn: 'personunderlaget', fil: 'matning/paket.py', traffar: 1, sok: /\.parents\[1\] \/ "gemensamt\/personunderlag\.json"/g, mot: '.parent / "personunderlag.json"' },
  // korSteg har den enda klockan: den stoppar steget, och allt som det har startat. FFmpeg väntar medan varje bildruta mäts, så
  // förlagans egna 600 sekunder gäller hela mätningen av filmen, och en lång film såg ut som en trasig. I 4K räckte inte heller 90
  // sekunder till att läsa bildrutornas tider.
  { namn: 'klockan för mätningen av en film', fil: FILMEN, traffar: 4, sok: /^(?:from threading import Timer| +grans = Timer\(600, p\.kill\)| +grans\.(?:start|cancel)\(\))\n/gm, mot: '' },
  { namn: 'klockan för läsningen av filmens tider', fil: FILMEN, traffar: 1, sok: /, timeout=90\)/g, mot: ')' },
  // En telefon kan lägga en extra bild efter den vanliga i samma jpg, för djup eller ljus. Den första är fotot, och den läses.
  { namn: 'ett foto med en extra bild i filen', fil: 'matning/filer.py', traffar: 1, sok: /not getattr\(im, "is_animated", False\)/g, mot: '(im.format == "MPO" or not getattr(im, "is_animated", False))' },
  // Sidorna, utkasten och godkännandet hör till studion i games. Här är det studion och databasen som gör det.
  { namn: 'sidan om personen', fil: 'matning/person.py', traffar: 1, sok: /^ {8}from \.rapport import visa\n\n {8}visa\(med, data\)\n/gm, mot: '' },
  { namn: 'sidan med alla personer', fil: 'matning/person.py', traffar: 1, sok: /\n\n\ndef register\([^]*$/g, mot: '\n' },
  { namn: 'sidan med alla personer, läst av bedömningen', fil: 'matning/studio.py', traffar: 1, sok: /, kontroll, register$/gm, mot: ', kontroll' },
  { namn: 'sidan med alla personer, läst av urvalet', fil: URVALET, traffar: 1, sok: /, ny, register$/gm, mot: ', ny' },
  { namn: 'studions import och kommandon', fil: 'matning/studio.py', traffar: 1, sok: /\n\n\ndef importera\([^]*$/g, mot: '\n' },
  { namn: 'förhandsbilder, utkast och godkännande', fil: URVALET, traffar: 1, sok: /\n\n\ndef forhandsvisa\([^]*$/g, mot: '\n' },
  // Mätningens prov. Det som läser en film, ett arkiv eller en del av games som inte är intagen stryks. matprov.ts prövar
  // hela vägen på ritade bilder och filmer i stället.
  { namn: 'provpaketen ur arkivet', fil: 'prov/matning/provkallor.py', traffar: 1, sok: /^ARKIV = [^]*?(?=^def monster\()/gm, mot: '' },
  { namn: 'kommandot som provet kör', fil: BILDPROVET, traffar: 1, sok: /^from motor\.kor import demo, mat\n/gm, mot: '' },
  { namn: 'provet av rapporten', fil: BILDPROVET, traffar: 1, sok: /^ {4}def test_verklig_mediapipe_och_rapport\([^]*?(?=^ {4}def )/gm, mot: '' },
  { namn: 'provet av kommandot', fil: BILDPROVET, traffar: 1, sok: /\n\n {4}def test_felaktig_inlasning_lamnar_ingen_version\([^]*$/g, mot: '\n' },
  { namn: 'provet av alla vägar', fil: FILMPROVET, traffar: 1, sok: /^ {4}def test_alla_vagar_och_ateroppnat_uttag\([^]*?(?=^ {4}def )/gm, mot: '' },
  { namn: 'provet av filmen från en telefon', fil: FILMPROVET, traffar: 1, sok: /^ {4}def test_ojamn_roterad_hlg\([^]*?(?=^ {4}def )/gm, mot: '' },
  { namn: 'filmen från en telefon', fil: FILMPROVET, traffar: 1, sok: /^ {8}self\.hlg = .*\n/gm, mot: '' },
  { namn: 'det som urvalets prov läser ur bygget', fil: URVALSPROVET, traffar: 1, sok: /^from motor import bygg, urval, serie, bestallning, video$/gm, mot: 'from motor import urval, serie' },
  { namn: 'leveransen och historiken', fil: URVALSPROVET, traffar: 2, sok: /^from (?:motor\.leverans|tester\.test_historik) import \w+\n/gm, mot: '' },
  { namn: 'provet av studions import', fil: URVALSPROVET, traffar: 1, sok: /^ {4}def test_kameraserie_med_flera_bilder_bevarar_kalla_och_ordning\([^]*?(?=^ {4}def )/gm, mot: '' },
  { namn: 'proven av filmen, köpet och bygget', fil: URVALSPROVET, traffar: 1, sok: /\n\n {4}def test_flera_rutor_i_en_avkodning\([^]*$/g, mot: '\n' },
  ...(['prov/matning/provkallor.py', BILDPROVET, FILMPROVET, URVALSPROVET] as const).map((fil, nr) => (
    { namn: `mätningens plats i ${fil}`, fil, traffar: [1, 3, 5, 5][nr]!, sok: /\bfrom motor\b/g, mot: 'from matning' })),
  ...[BILDPROVET, FILMPROVET].map((fil) => ({ namn: `provets källor i ${fil}`, fil, traffar: 1, sok: /^from tester\.kallor import/gm, mot: 'from provkallor import' })),
  // Den fria texten säger hur talen kom till. Koden läser den inte, och den ska inte följa med dit filen läggs.
  { namn: 'förvalens fria text', fil: FORVALEN, traffar: 1, sok: /"vad":"[^"]*",/g, mot: '' },
];

export const INTAG: Intag = {
  filer: Object.values(DELAR).flat(),
  utanforGit: UTANFOR_GIT,
  regler: REGLER,
  moduler: [
    'numpy', 'scipy', 'cv2', 'PIL', 'mediapipe', 'bpy', 'mathutils',
    '__future__', 'argparse', 'collections', 'contextlib', 'copy', 'dataclasses', 'gzip', 'hashlib', 'importlib.metadata', 'io', 'itertools', 'json', 'math', 'ntpath', 'os', 'pathlib', 're', 'shutil', 'statistics', 'struct',
    'subprocess', 'sys', 'tempfile', 'threading', 'time', 'types', 'unittest', 'uuid',
  ],
};
