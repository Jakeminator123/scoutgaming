// Bakar en rörelse: räknar om spårets punkter till ledvridningar för en docka, ruta för ruta, och håller händerna över filten.
//
// Går att köra i webbläsaren, eftersom studion får räkna i fliken. Därför inga Node-moduler. Spelarens sidor når den aldrig.
import type { Rorelse, Ruta } from '@scout/innehall-rorelser/format';
import type { SkinnedMesh } from 'three';
import { avlasare, lederna, naten } from './avlas.ts';
import { bakningUr, stallningVid, type Bakning, type Lage, type Stallning } from './bakfil.ts';
import { dealerstandard } from './figur/armbagslyft.ts';
import { dealerlage, forScen, fotstod, loadFigure, lyftkurva, planeraSarg, poseOfFrame, type Figure, type FigurePose } from './figur/index.ts';
import { KVITTO } from './figur/kvitto.ts';
import { kontrolleraLeder } from './glb.ts';
import { handmatare, type Hander } from './kontakt.ts';
import { matJustering, type Utfall } from './matjustering.ts';

/**
 * `avtryck` är SHA-256 av den basdocka som rörelserna hör till. Den som anropar har det ur paketets kvitto. `handprofil` är den
 * som någon har valt eller mätt, med versionen ur HANDPROFILER. Den går före det som filen säger om sig själv.
 */
export type Docka = { readonly fil: Uint8Array; readonly avtryck: string; readonly handprofil?: { readonly namn: string; readonly version: number } } & (
  | { readonly lage: Extract<Lage, 'docka'> }
  | { readonly lage: Extract<Lage, 'person'>; readonly langdCm: number }
);

/** De kolumner i studio.motion_bakes som bakningen vet. Resten fyller lagringen i. */
export type Bakrad = {
  readonly hand_profile: string;
  readonly hand_profile_version: number;
  readonly scene_height_mm: number;
  readonly footrest_mm: number;
  readonly profile_revision: number;
  readonly code_version: string;
};

export type Matt = {
  /** Källans rutor där en hand låg under filten och har lyfts, och det största lyftet. */
  readonly lyfta: number;
  readonly storstaLyftMm: number;
  /** Rutorna som har lagts till, och det största lyftet i dem. Där är lyftet större, så att handen går fri också på vägen dit. */
  readonly extraRutor: number;
  readonly storstaLyftExtraMm: number;
  /** Handens lägsta punkt i den färdiga bakningen: i rutorna och mellan dem. */
  readonly lagstMm: number;
  readonly lagstMellanMm: number;
};

export type Bakare = {
  /** Samma för alla rörelser på dockan. */
  readonly rad: Bakrad;
  bakad(rorelse: Rorelse): Promise<{ bakning: Bakning; rad: Bakrad; matt: Matt }>;
  /** En ruta, ställd precis som `bakad` ställer den: med personens tillägg och lyftet över filten. */
  ruta(rorelse: Rorelse, nr: number): Stallning;
  /** `matJustering` på samma docka, med samma tillägg. */
  mat(fore: Rorelse, efter: Rorelse): Utfall[];
};

/** Höj siffran när samma rörelse och docka ger en annan fil. Första delen är den commit i games som figurmodellen kommer ur. */
const KODVERSION = `${KVITTO.fran}-3`;
const delat = (delar: number): readonly number[] => Array.from({ length: delar - 1 }, (_, i) => (i + 1) / delar);
/**
 * Var i ett steg handen prövas. Vrids den går den ofta lägst nära stegets ände, så några få lägen räcker inte. Intill en extra ruta
 * vrids fingrarna fort tätt mot filten, och där prövas det dubbelt så tätt.
 */
const PROVLAGEN = delat(16);
const TATA_PROVLAGEN = delat(32);
/** Kortaste steget, i källans rutor. Ett steg får en extra ruta på halva vägen, sedan halvorna, och sist fjärdedelarna. */
const KORTAST_STEG = 0.125;
/** Räcker inte det lyfts handen i de extra rutorna, aldrig i källans. Högst så här långt, i meter, och på så många försök. */
const HOGSTA_HOJNING = 0.005;
const FORSOK = 12;
/** Lite till, så att handen går fri också mellan lägena som prövas. */
const MARGINAL = 0.000_02;

const TILLAGG = { 'flyttat kort': 'flyttad', baklänges: 'baklanges', justerad: 'justerad' } as const;

/** Nyckeln i den bakade filen: de tolv första tecknen i filmens avtryck, handlingen och ankarna. Aldrig ett namn. */
export function baknyckel(avtryck: string, { handling, fran, till, gjordUr }: Pick<Rorelse, 'handling' | 'fran' | 'till' | 'gjordUr'>): string {
  const [film, ankare] = [avtryck.slice(0, 12), [fran.namn, till.namn]];
  if (!/^[0-9a-f]{12}$/.test(film)) throw Error('Nyckeln ska börja med de tolv första tecknen i filmens avtryck.');
  if (!/^[a-z]+(-[a-z]+)*$/.test(handling) || !ankare.every((namn) => /^[A-Z]\d[A-Z0-9.]*$/.test(namn))) {
    throw Error('Handlingen eller ett ankare har ett namn som inte får stå i en nyckel.');
  }
  return [film, handling, ...ankare, ...(gjordUr ? [TILLAGG[gjordUr.satt]] : [])].join('-');
}

function provaNyckeln(rorelse: Rorelse): void {
  if (rorelse.id !== baknyckel(rorelse.id, rorelse)) throw Error('Rörelsens id är inte en nyckel ur filmens avtryck, handlingen och ankarna. Gör det med baknyckel.');
}

function provaSparet({ spar }: Rorelse): void {
  if (spar.frames.length < 2) throw Error('Rörelsen har för få rutor för att bakas.');
  // Kortbunten i handen är också en sak: filen har plats för ett kort.
  if (spar.frames.some(({ bord, card }) => bord?.length || (card?.stack ?? 1) > 1)) {
    throw Error('Rörelsen har saker på bordet, och de går inte att visa än. Bara kort går att baka.');
  }
}

/** Kortet som ska synas i en ruta. */
function kortetI({ frames, synligt }: Rorelse['spar'], nr: number): Stallning['kort'] {
  const card = frames[nr]!.card;
  return card && synligt?.[nr] !== false ? { c: card.c, l: card.l, n: card.n, ...(card.b ? { b: card.b } : {}) } : null;
}

/** Mitt emellan två rutor. Det som bara finns i den ena, och ett ord, är den förra rutans. */
function mittEmellan<T>(a: T, b: T): T {
  if (typeof a === 'number' && typeof b === 'number') return ((a + b) / 2) as T;
  if (Array.isArray(a) && Array.isArray(b) && a.length === b.length) return a.map((x, i) => mittEmellan(x, b[i])) as T;
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a)) {
    return Object.fromEntries(Object.entries(a).map(([falt, x]) => [falt, mittEmellan(x, (b as Record<string, unknown>)[falt])])) as T;
  }
  return a;
}

/** Ansiktet: en form som saknas i en ruta är noll där. */
const helaAnsiktet = (a: Ruta['a'], b: Ruta['a']): Record<string, number> => ({ ...Object.fromEntries(Object.keys(b ?? {}).map((form) => [form, 0])), ...a });

/**
 * Armbågens lyft vid skon, med ändarna satta ur bara sin egen ruta. Annars beror lyftet i ett ankare på rutorna intill, och två
 * klipp som möts där får olika ställning. Skillnaden tonas ut på lika många rutor som lyftet självt.
 */
function lyftMedEgnaAndar(rutor: readonly Ruta[], takt: number): number[] {
  const kurva = lyftkurva(rutor, takt);
  const sist = kurva.length - 1;
  const rutorna = Math.min(Math.max(1, Math.round(takt * dealerstandard.mjukTid)), sist);
  const [start, slut] = [0, sist].map((n) => lyftkurva([rutor[n]!], takt)[0]! - kurva[n]!) as [number, number];
  const kvar = (fran: number): number => {
    const t = Math.min(1, fran / rutorna);
    return 1 - t * t * (3 - 2 * t);
  };
  return kurva.map((lyft, n) => lyft + start * kvar(n) + slut * kvar(sist - n));
}

/** Det som läggs till posen vid en tid. Den neutrala dockan ställs bara med rutans pose, som i games studio. */
function tillagget(docka: Docka, figur: Figure, { spar, bilderPerSekund: takt }: Rorelse): (tid: number) => Partial<FigurePose> {
  if (docka.lage === 'docka') return () => ({});
  const stod = fotstod(docka.langdCm);
  const lyft = lyftMedEgnaAndar(spar.frames, takt);
  const sarg = planeraSarg(figur, (n) => ({ f: spar.frames[n]!, spar }), lyft, takt, stod);
  return (tid) => {
    const [fore, efter] = [sarg[Math.floor(tid)]!, sarg[Math.ceil(tid)]!];
    const vid = (sida: 0 | 1): number => fore[sida] + (efter[sida] - fore[sida]) * (tid % 1);
    return { ...dealerlage(lyft, tid, stod), sargRad: [vid(0), vid(1)] };
  };
}

function handprofilen(fil: Uint8Array): Pick<Bakrad, 'hand_profile' | 'hand_profile_version'> {
  const { handprofil, handprofilVersion = 1 } = (kontrolleraLeder(fil).doc.asset?.extras ?? {}) as { handprofil?: unknown; handprofilVersion?: number };
  // Den neutrala dockan har grunddockans händer och ingen egen profil.
  if (handprofil === undefined) return { hand_profile: 'grund', hand_profile_version: 1 };
  if (typeof handprofil !== 'string' || !/^[A-Za-z0-9._-]{1,40}$/.test(handprofil) || !(Number.isInteger(handprofilVersion) && handprofilVersion >= 1)) {
    throw Error('Dockans handprofil har fel form.');
  }
  return { hand_profile: handprofil, hand_profile_version: handprofilVersion };
}

/** En kopia av en GLB där `andra` har ändrat dokumentet. Talen efter det är desamma. */
export function medDokument(fil: Uint8Array, andra: (dokument: Record<string, unknown>) => void): Uint8Array<ArrayBuffer> {
  const slut = 20 + new DataView(fil.buffer, fil.byteOffset, fil.byteLength).getUint32(12, true);
  const dokument = JSON.parse(new TextDecoder().decode(fil.subarray(20, slut))) as Record<string, unknown>;
  andra(dokument);
  const json = new TextEncoder().encode(JSON.stringify(dokument));
  const langd = Math.ceil(json.length / 4) * 4;
  const ny = new Uint8Array(20 + langd + fil.length - slut);
  ny.set(fil.subarray(0, 20));
  ny.fill(0x20, 20, 20 + langd);
  ny.set(json, 20);
  ny.set(fil.subarray(slut), 20 + langd);
  const vy = new DataView(ny.buffer);
  vy.setUint32(8, ny.length, true);
  vy.setUint32(12, langd, true);
  return ny;
}

/** Figurmodellen läser också profilen ur filen. Den valda skrivs därför in i en kopia, så att posen och raden alltid är samma. */
function medHandprofil({ fil, handprofil }: Docka): Uint8Array {
  if (!handprofil) return fil;
  return medDokument(fil, (dokument) => {
    const asset = dokument.asset as { extras?: object };
    asset.extras = { ...asset.extras, handprofil: handprofil.namn, handprofilVersion: handprofil.version };
  });
}

const sha256 = async (fil: Uint8Array): Promise<string> =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', fil as Uint8Array<ArrayBuffer>)), (x) => x.toString(16).padStart(2, '0')).join('');

/** Laddar dockan en gång. Sedan bakas en rörelse i taget. */
export async function skapaBakare(docka: Docka): Promise<Bakare> {
  if ((await sha256(docka.fil)) !== docka.avtryck) throw Error('Dockan är en annan än den som rörelserna hör till.');
  const person = docka.lage === 'person';
  const fil = medHandprofil(docka);
  // Bilderna behövs inte för att räkna, och går inte att läsa i Node.
  const figur = await loadFigure(forScen(fil, true), person ? { person: true, provLangdCm: docka.langdCm } : {});
  const rot = figur.root;
  rot.updateMatrixWorld(true);
  const leder = lederna(figur);
  const avlast = avlasare(figur);
  const grund = [...leder.values()].map((led) => [led, led.position.clone(), led.quaternion.clone(), led.scale.clone()] as const);
  const hander = handmatare(rot);
  const rad: Bakrad = {
    ...handprofilen(fil),
    scene_height_mm: Math.round(hojden(naten(figur)) * 1000),
    footrest_mm: person ? Math.round(fotstod(docka.langdCm) * 10) : 0,
    profile_revision: dealerstandard.revision,
    code_version: KODVERSION,
  };

  const stall = ({ leder: lagen }: Stallning): void => {
    for (const [namn, { vridning, lage, skala }] of Object.entries(lagen)) {
      const led = leder.get(namn)!;
      if (vridning) led.quaternion.fromArray(vridning);
      if (lage) led.position.fromArray(lage);
      if (skala) led.scale.fromArray(skala);
    }
  };
  /** Dockan som den laddades, och figurmodellen utan minne av rutan före: den neutrala posen nollar armarnas vridning. */
  const nollstall = (p: FigurePose): void => {
    for (const [led, lage, vridning, skala] of grund) {
      led.position.copy(lage);
      led.quaternion.copy(vridning);
      led.scale.copy(skala);
    }
    figur.pose({ ...p, anpassning: 'individuell', roll: 'neutral' });
  };

  /** Ställer dockan, lyfter en hand som är lägre än `minst` och läser av. `langst` är det största lyftet, i meter. */
  const stalld = (pose: FigurePose, kort: Stallning['kort'], minst: Hander): { stallning: Stallning; langst: number } => {
    figur.pose(pose);
    const langst = Math.max(...hander.lyft(minst));
    return { stallning: avlast(kort), langst };
  };

  /** Rutan vid en tid i spåret, och kortet som ska synas. En extra ruta ligger mitt emellan två rutor som redan är bakade. */
  type Bild = {
    readonly tid: number;
    readonly ruta: Ruta;
    readonly kort: Stallning['kort'];
    /** Så högt över filten ska händerna minst vara. */
    readonly minst: Hander;
  };

  function bildMellan(a: Bild, b: Bild, bakning: Bakning): Bild {
    const tid = (a.tid + b.tid) / 2;
    const { kort } = stallningVid(bakning, tid);
    const ruta = mittEmellan({ ...a.ruta, a: helaAnsiktet(a.ruta.a, b.ruta.a) }, { ...b.ruta, a: helaAnsiktet(b.ruta.a, a.ruta.a) });
    // Vilket kort som gäller avgör bakfilen, så att extrarutan aldrig visar ett kort på väg mellan två platser.
    return { tid, ruta: { ...ruta, card: kort && a.ruta.card ? { ...a.ruta.card, ...kort } : a.ruta.card ?? null }, kort, minst: [0, 0] };
  }

  function rakna(rorelse: Rorelse, bilder: readonly Bild[], vid: (tid: number) => Partial<FigurePose>) {
    const lyft = { kallan: [] as number[], extra: [] as number[] };
    const stallningar = bilder.map(({ tid, ruta, kort, minst }, nr) => {
      const pose = { ...poseOfFrame(ruta, rorelse.spar.hip), ...vid(tid) };
      // Den sista rutan ska inte minnas rutorna före: nästa klipp börjar i samma ankare utan dem.
      if (nr === 0 || nr === bilder.length - 1) nollstall(pose);
      const { stallning, langst } = stalld(pose, kort, minst);
      if (langst) lyft[extra({ tid }) ? 'extra' : 'kallan'].push(langst * 1000);
      return stallning;
    });
    const { handling, plats, hand, kort, riktning, fran, till, bilderPerSekund, landning, handbyte } = rorelse;
    const bakning = bakningUr(
      {
        nyckel: rorelse.id, handling, plats, hand, kort, riktning,
        fran: { namn: fran.namn, version: fran.version }, till: { namn: till.namn, version: till.version },
        bilderPerSekund, landning, handbyte, docka: docka.avtryck, lage: docka.lage, kodversion: KODVERSION, tider: bilder.map(({ tid }) => tid),
      },
      stallningar,
    );
    return { bakning, lyft };
  }

  const hojdVid = (bakning: Bakning, tid: number): Hander => {
    stall(stallningVid(bakning, tid));
    return hander.lagst();
  };

  /** Tillägget räknas ur hela spåret. Det sparas per rörelse, så att en ruta i taget går fort. */
  const tillaggen = new WeakMap<Rorelse, (tid: number) => Partial<FigurePose>>();
  const tillaggetFor = (rorelse: Rorelse): ((tid: number) => Partial<FigurePose>) => {
    const vid = tillaggen.get(rorelse) ?? tillagget(docka, figur, rorelse);
    tillaggen.set(rorelse, vid);
    return vid;
  };

  return {
    rad,
    ruta(rorelse, nr) {
      provaSparet(rorelse);
      const { spar } = rorelse;
      const ruta = spar.frames[nr];
      if (!ruta) throw Error(`Rörelsen har ingen ruta ${nr}.`);
      const pose = { ...poseOfFrame(ruta, spar.hip), ...tillaggetFor(rorelse)(nr) };
      nollstall(pose);
      return stalld(pose, kortetI(spar, nr), [0, 0]).stallning;
    },
    mat: (fore, efter) => matJustering(figur, fore, efter, (rorelse, nr) => tillaggetFor(rorelse)(nr)),
    async bakad(rorelse) {
      provaNyckeln(rorelse);
      provaSparet(rorelse);
      const { frames } = rorelse.spar;
      let bilder = frames.map((ruta, tid): Bild => ({ tid, ruta, kort: kortetI(rorelse.spar, tid), minst: [0, 0] }));
      const vid = tillagget(docka, figur, rorelse);
      for (let forsok = 0; ; ) {
        const { bakning, lyft } = rakna(rorelse, bilder, vid);
        const steg = bilder.slice(1).map((efter, i) => {
          const fore = bilder[i]!;
          return (extra(fore) || extra(efter) ? TATA_PROVLAGEN : PROVLAGEN).map((del) => ({ del, hojd: hojdVid(bakning, fore.tid + (efter.tid - fore.tid) * del) }));
        });
        const under = steg.map((lagen) => lagen.some(({ hojd }) => Math.min(...hojd) < 0));
        if (!under.includes(true)) {
          const matt: Matt = {
            lyfta: lyft.kallan.length, storstaLyftMm: Math.max(0, ...lyft.kallan),
            extraRutor: bilder.length - frames.length, storstaLyftExtraMm: Math.max(0, ...lyft.extra),
            lagstMm: Math.min(...bilder.flatMap(({ tid }) => hojdVid(bakning, tid))) * 1000,
            lagstMellanMm: Math.min(...steg.flat().flatMap(({ hojd }) => hojd)) * 1000,
          };
          return { bakning, rad, matt };
        }
        const kortast = (i: number): boolean => bilder[i + 1]!.tid - bilder[i]!.tid <= KORTAST_STEG;
        const delas = under.map((ar, i) => ar && !kortast(i));
        if (delas.includes(true)) {
          bilder = bilder.flatMap((bild, i) => (delas[i] ? [bild, bildMellan(bild, bilder[i + 1]!, bakning)] : [bild]));
          continue;
        }
        const hojda = bilder.map((bild, i) => (extra(bild) ? { ...bild, minst: hogre(bild.minst, bilder, steg, i) } : bild));
        const forHogt = hojda.find(({ minst }) => Math.max(...minst) > HOGSTA_HOJNING);
        if (forHogt || ++forsok > FORSOK) {
          const ruta = Math.floor((forHogt ?? bilder[under.indexOf(true)]!).tid);
          throw Error(`Handen går under filten mellan ruta ${ruta} och ${ruta + 1}, och tre omgångar extra rutor räcker inte.`);
        }
        bilder = hojda;
      }
    },
  };
}

const extra = ({ tid }: { readonly tid: number }): boolean => !Number.isInteger(tid);

/**
 * Så högt händerna ska vara i den extra rutan `nr` för att gå fria i stegen intill. Är också grannen en extra ruta delar de
 * på lyftet. Annars lyfts den här så mycket mer, eftersom bara en del av lyftet når dit där handen är under. Högst fyra gånger
 * så mycket per försök: tätt intill källans ruta når nästan inget av lyftet fram.
 */
function hogre(minst: Hander, bilder: readonly { readonly tid: number }[], steg: readonly (readonly { readonly del: number; readonly hojd: Hander }[])[], nr: number): Hander {
  const krav = (sida: 0 | 1): number =>
    Math.max(
      0,
      ...steg[nr - 1]!.map(({ del, hojd }) => -hojd[sida] / (extra(bilder[nr - 1]!) ? 1 : Math.max(del, 0.25))),
      ...steg[nr]!.map(({ del, hojd }) => -hojd[sida] / (extra(bilder[nr + 1]!) ? 1 : Math.max(1 - del, 0.25))),
    );
  const nytt = (sida: 0 | 1): number => {
    const mer = krav(sida);
    return minst[sida] + (mer ? mer + MARGINAL : 0);
  };
  return [nytt(0), nytt(1)];
}

/** Från hälarna till hjässan i dockans grundställning, i meter i scenen. */
function hojden(nat: readonly SkinnedMesh[]): number {
  let [lagst, hogst] = [Infinity, -Infinity];
  for (const n of nat) {
    n.skeleton.update();
    const punkt = n.position.clone();
    for (let i = 0; i < n.geometry.attributes.position!.count; i++) {
      const { y } = n.getVertexPosition(i, punkt).applyMatrix4(n.matrixWorld);
      [lagst, hogst] = [Math.min(lagst, y), Math.max(hogst, y)];
    }
  }
  return hogst - lagst;
}
