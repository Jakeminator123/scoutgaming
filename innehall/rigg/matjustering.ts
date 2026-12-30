// Mäter en justering på dockan: hur mycket som blev av det receptet ber om, och om en hand eller handled har blivit sämre än i källan.
//
// Dockan har gränser som spåret inte har. Därför ställs den före och efter, och bara det som syns på den räknas.
import { toning } from '@scout/innehall-rorelser/justera';
import type { Andring, Rorelse } from '@scout/innehall-rorelser/format';
import { Vector3, type SkinnedMesh } from 'three';
import type { Vec3 } from './figur/bordet.ts';
import { blickcentrum } from './figur/figure-model.ts';
import { HANDLED, handFaults, handledensBojning } from './figur/hand-rule.ts';
import { poseOfFrame, type Figure, type FigurePose } from './figur/index.ts';

type Tre = readonly [number, number, number];
type Sida = 'R' | 'L';

export type Samre = {
  readonly regel: 'handleden' | 'filten' | 'kortet';
  readonly sida: Sida;
  /** Rutan där det är värst. */
  readonly ruta: number;
  /** Så mycket mer än i källan, utöver det regeln tillåter. */
  readonly mer: number;
  readonly enhet: 'mm' | 'grader';
};

export type Utfall = {
  /** Plats i receptet, från 0. */
  readonly andring: number;
  /** Rutan närmast ändringens tid. */
  readonly ruta: number;
  /** Meter: allt receptet ber om för samma led i rutan. */
  readonly begart: Tre;
  /** Meter, mätt på dockan. */
  readonly blev: Tre;
  /** Från 0 till 1, längs det begärda. */
  readonly andel: number;
  /** Falskt när mindre än hälften blev av. */
  readonly racker: boolean;
  /** Tom: inget är sämre än i källan. */
  readonly samre: readonly Samre[];
};

/** Blir det mindre än så här av det begärda räcker det inte. */
const RACKER = 0.5;
/** Kortare än så här, i meter, är inget begärt. */
const INGET = 0.0001;
/** Så lite sämre räknas inte. Handregeln och figurmodellen avrundar till en tiondel, och handregeln släpper igenom en halv grad. */
const SLACK = { mm: 0.15, grader: 0.5 } as const;

const REGLER = [['handleden', 'grader'], ['filten', 'mm'], ['kortet', 'mm']] as const;
/** Figurmodellens ordning på armarna, dockans namn på dem, och handens tecken i handregeln. */
const SIDOR = [{ sida: 'R', nr: 0, namn: 'Right', tecken: 1 }, { sida: 'L', nr: 1, namn: 'Left', tecken: -1 }] as const;

/** Hur långt en hand går över varje gräns, för sig per finger och per håll. */
type Over = Record<Samre['regel'], Map<string | number, number>>;
type Arm = { readonly handled: Vec3; readonly armbage: Vec3; readonly over: Over };
/** `ogon` är punkten mitt emellan ögonen, och `blick` riktningen de ser åt. */
type Matning = { readonly ogon: Vec3; readonly blick: Vec3; readonly armar: Record<Sida, Arm> };

const vag = (a: readonly number[], b: readonly number[], andel = 1): Vec3 => [(b[0]! - a[0]!) * andel, (b[1]! - a[1]!) * andel, (b[2]! - a[2]!) * andel];
const summa = (delar: readonly Tre[]): Vec3 => delar.reduce<Vec3>((s, d) => [s[0] + d[0], s[1] + d[1], s[2] + d[2]], [0, 0, 0]);
const langd = (d: Tre): number => Math.hypot(...d);
const gangerTal = (d: Tre, k: number): Vec3 => [d[0] * k, d[1] * k, d[2] * k];

/** Punkten mitt emellan ögonen, i huvudets egna riktningar. Samma punkt som figurmodellen räknar blicken från. */
function ogonensMitt(figur: Figure): Vector3 {
  const { root } = figur;
  root.updateMatrixWorld(true);
  const huvud = root.getObjectByName('Head')!;
  const [v, h] = ['eyeL', 'eyeR'].map((namn) => root.getObjectByName(namn)?.getWorldPosition(new Vector3()));
  if (v && h) return huvud.worldToLocal(v.lerp(h, 0.5));
  // En docka utan ögonleder har blicken i ansiktets former.
  let mitt: Vector3 | null = null;
  root.traverse((o) => {
    if ((o as SkinnedMesh).isSkinnedMesh) mitt ??= blickcentrum(o as SkinnedMesh, huvud);
  });
  return mitt ?? new Vector3();
}

function mat(figur: Figure, ogon: Vector3, rorelse: Rorelse, nr: number, tillagg: Partial<FigurePose>): Matning {
  const ruta = rorelse.spar.frames[nr]!;
  // Ett kort som spåret säger inte syns ritas inte, och räknas inte som något handen rör.
  const kort = (rorelse.spar.synligt?.[nr] === false ? null : (ruta.card ?? null)) as Parameters<typeof handFaults>[3];
  figur.pose({ ...poseOfFrame(ruta, rorelse.spar.hip), ...tillagg });
  const { eyeDir, wristAsked } = figur.measure();
  const led = (namn: string): Vec3 => figur.root.getObjectByName(namn)!.getWorldPosition(new Vector3()).toArray();
  const arm = ({ sida, nr: i, namn, tecken }: (typeof SIDOR)[number]): Arm => {
    const [handled, armbage, punkter] = [led(`${namn}Hand`), led(`${namn}ForeArm`), ruta[sida].p as Vec3[]];
    const { sida: utat } = handledensBojning(armbage, handled, punkter, tecken);
    const over: Over = {
      // Vinkeln från underarmen är den strängaste gränsen för böjd och sträckt. Åt sidan är de egna gränserna snävare.
      handleden: new Map([
        ['mot lillfingret', utat - HANDLED.lillfingret], ['mot tummen', -utat - HANDLED.tumsidan],
        ['från underarmen', wristAsked[i]! - HANDLED.kon],
      ]),
      filten: new Map(),
      kortet: new Map(),
    };
    // Kortet prövas som det ritas, med sin böjning.
    for (const { kind, by, fingers } of handFaults(punkter, tecken, null, kort, 'ritad')) {
      if (kind === 'filten' || kind === 'kortet') over[kind].set(fingers[0]!, Math.max(by, over[kind].get(fingers[0]!) ?? 0));
    }
    return { handled, armbage, over };
  };
  const huvud = figur.root.getObjectByName('Head')!;
  huvud.updateWorldMatrix(true, false);
  return { ogon: huvud.localToWorld(ogon.clone()).toArray(), blick: eyeDir as Vec3, armar: { R: arm(SIDOR[0]), L: arm(SIDOR[1]) } };
}

/** Allt som är sämre än i källan i en ruta. Ett fel som källan har räknas bara till den del det har vuxit. */
function samreVid(ruta: number, fore: Matning, efter: Matning): Samre[] {
  return SIDOR.flatMap(({ sida }) =>
    REGLER.flatMap(([regel, enhet]) => {
      const kallans = fore.armar[sida].over[regel];
      const mer = Math.max(0, ...[...efter.armar[sida].over[regel]].map(([vad, over]) => over - Math.max(0, kallans.get(vad) ?? 0)));
      return mer > SLACK[enhet] ? [{ regel, sida, ruta, mer: Math.round(mer * 10) / 10, enhet }] : [];
    }),
  );
}

/** Den värsta rutan per regel och sida. */
function varst(rader: readonly Samre[]): Samre[] {
  const varsta = new Map<string, Samre>();
  for (const rad of rader) {
    const nyckel = `${rad.regel} ${rad.sida}`;
    if (rad.mer > (varsta.get(nyckel)?.mer ?? 0)) varsta.set(nyckel, rad);
  }
  return [...varsta.values()];
}

/** Riktningen `mot`, med längden 1. */
const riktning = (mot: Tre): Vec3 => gangerTal(mot, 1 / (langd(mot) || 1));

/** Det som receptet ber om för ändringens led vid en tid. `mot` är vägen från ögonen till blickpunkten i källan. */
function begartVid({ del, sida }: Andring, recept: readonly Andring[], tid: number, mot: Tre): Vec3 {
  const flytt = (vilken: Andring['del'], andel = 1): Vec3[] =>
    recept.filter((a) => a.del === vilken && a.sida === sida).map((a) => gangerTal(a.flytt, toning(a, tid) * andel));
  if (del === 'hand') return summa(flytt('hand'));
  // Armbågen följer med handen halva vägen.
  if (del === 'armbage') return summa([...flytt('armbage'), ...flytt('hand', 0.5)]);
  // Längre bort eller närmare åt samma håll syns inte på ögonen. Därför räknas bara vägen i sidled, på källans avstånd.
  return vag(riktning(mot), riktning(summa([mot, ...flytt('blick')])), langd(mot));
}

function blevAv({ del, sida }: Andring, { fore, efter }: { readonly fore: Matning; readonly efter: Matning }, mot: Tre): Vec3 {
  if (del === 'blick') {
    // Vrids huvudet flyttas också ögonen. Därför jämförs punkterna de ser på, inte bara riktningarna.
    const punkt = ({ ogon, blick }: Matning): Vec3 => summa([ogon, gangerTal(blick, langd(mot))]);
    return vag(punkt(fore), punkt(efter));
  }
  const led = del === 'hand' ? 'handled' : 'armbage';
  return vag(fore.armar[sida!][led], efter.armar[sida!][led]);
}

function andelen(begart: Tre, blev: Tre): number {
  const hela = langd(begart);
  if (hela < INGET) return 1;
  const langs = begart.reduce((s, x, i) => s + x * blev[i]!, 0) / hela ** 2;
  return Math.min(1, Math.max(0, langs));
}

/**
 * Ett utfall per ändring i receptet, i receptets ordning. `tillagg` läggs till posen för en persons docka. Utan det mäts den
 * neutrala. Dockan står kvar i den sista posen.
 */
export function matJustering(
  figur: Figure,
  fore: Rorelse,
  efter: Rorelse,
  tillagg: (rorelse: Rorelse, ruta: number) => Partial<FigurePose> = () => ({}),
): Utfall[] {
  // Ändrar receptet ingen ruta svarar justera med källan själv.
  if (efter === fore) return [];
  const { gjordUr, bilderPerSekund } = efter;
  if (gjordUr?.satt !== 'justerad' || gjordUr.rorelse !== fore.id || gjordUr.version !== fore.version) {
    throw Error(`${efter.namn} är inte justerad ur den här versionen av ${fore.namn}.`);
  }
  const [kallans, nya] = [fore.spar.frames, efter.spar.frames];
  if (kallans.length !== nya.length) throw Error(`${efter.namn} har inte lika många rutor som ${fore.namn}.`);

  const { andringar } = gjordUr;
  const rutaFor = ({ tid }: Andring): number => Math.min(kallans.length - 1, Math.round(tid * bilderPerSekund));
  const svarar = new Set(andringar.map(rutaFor));
  const rutor = [...kallans.keys()].filter((n) => svarar.has(n) || (kallans[n] !== nya[n] && JSON.stringify(kallans[n]) !== JSON.stringify(nya[n])));
  const ogon = ogonensMitt(figur);
  // Hela källan först: figurmodellen minns armens vridning från rutan före.
  const [matFore, matEfter] = [fore, efter].map((rorelse) => rutor.map((n) => mat(figur, ogon, rorelse, n, tillagg(rorelse, n)))) as [Matning[], Matning[]];
  const matt = new Map(rutor.map((n, i) => [n, { fore: matFore[i]!, efter: matEfter[i]! }]));

  /** Ändringarna som raden hör till: de på samma arm, och annars de som når armen genom kroppen. */
  const horTill = ({ sida, ruta }: Samre): readonly Andring[] => {
    const verkar = andringar.filter((a) => a.del !== 'blick' && toning(a, ruta / bilderPerSekund) > 0);
    const armens = verkar.filter((a) => a.sida === sida);
    return armens.length ? armens : verkar;
  };
  const samre = [...matt].flatMap(([n, m]) => samreVid(n, m.fore, m.efter)).map((rad) => ({ rad, till: horTill(rad) }));

  return andringar.map((andring, nr) => {
    const ruta = rutaFor(andring);
    const vid = matt.get(ruta)!;
    const mot = vag(vid.fore.ogon, kallans[ruta]!.g);
    const begart = begartVid(andring, andringar, ruta / bilderPerSekund, mot);
    const blev = blevAv(andring, vid, mot);
    const andel = andelen(begart, blev);
    return { andring: nr, ruta, begart, blev, andel, racker: andel >= RACKER, samre: varst(samre.filter(({ till }) => till.includes(andring)).map(({ rad }) => rad)) };
  });
}
