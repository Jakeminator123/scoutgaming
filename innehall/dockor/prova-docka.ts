// Bakar kort ur ett uppackat rörelsepaket på den riktiga dockan, skriver filerna, läser dem igen och mäter dem.
//
//   node innehall/dockor/prova-docka.ts <basdockans 3D-fil> <mapp med uppackat paket> <mapp för utdata> --namnlista <fil utanför Git>
//
// Slutkod: 0 allt håller, 1 något är över sin gräns, 2 nekat. Då är inget skrivet, om inte sista raden säger något annat.
// Mappens docka.json skrivs sist, när allt är mätt. En mapp utan den är inte färdig.
//
// Paketets id:n och filnamn kan bära personnamn och visas aldrig, och inte heller en sökväg eller en text som namnlistan
// träffar. En film väljs på handling, mål och ankare. Mätningen räknar själv ut handens höjd ur de lästa filerna.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { KortId, Plats } from '@scout/innehall-bord/format';
import { skomynning } from '@scout/innehall-bord/geometri';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import { baknyckel, skapaBakare, type Bakrad, type Matt } from '@scout/innehall-rigg/baka';
import { lasBakning, packaBakning, stallningVid, type Bakning, type Stallning } from '@scout/innehall-rigg/bakfil';
import { forScen, loadFigure, poseOfFrame, type Figure } from '@scout/innehall-rigg/figur';
import type { Ankare, Rorelse, Spar } from '@scout/innehall-rorelser/format';
import { flyttaKort } from '@scout/innehall-rorelser/harled';
import { provaRorelse } from '@scout/innehall-rorelser/kontroll';
import { ankarversion, namnlisttext, type Lista, type Mal, type Rad } from '@scout/innehall-rorelser/paket/format';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { lasSpar, type Paketspar } from '@scout/innehall-rorelser/paket/spar';
import { MeshoptDecoder } from 'meshoptimizer';
import { Group, Vector3, type Object3D, type SkinnedMesh } from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GRANSER, lattaDocka, type Lattmatt } from './latt.ts';
import { type Dockmapp, MAPPFIL } from './mapp.ts';

/** Högst så långt från figurmodellen, i mm. Gäller också mellan två klipp som möts i samma ankare. */
export const HOGST_IFRAN = 0.1;
/** Så långt under filten räknas handen fortfarande som på den, i mm. Bakningen och figurmodellen har samma gräns. */
const PA_FILTEN = 0.01;
/** Högst så långt får bakningen lyfta en hand i en av källans rutor, i mm. Bakningen har samma tak i de extra rutorna, men inget i källans. */
const HOGST_LYFT = 5;
/** Kortet i skon får ligga så här långt från mynningen, i meter, och vara vridet så här lite (cosinus). */
const I_SKON = { ifran: 0.001, vridet: 0.999 } as const;
/** Så många lägen per ruta mäts mellan rutorna. Där det kan gå fort mäts det sedan `TATT` gånger tätare. */
const STEG = 8;
const TATT = 16;
/** Platserna som får kort 1 och ett framräknat kort 2. */
const PLATSER: readonly Plats[] = [1, 4, 7];
/** Korten som dealern drar till sig själv. De bakas från draget och är inga hela givar. */
const DEALERNS_DRAG = [3, 4, 5, 6, 7] as const;

export type Svar = { readonly rader: string[]; readonly kod: 0 | 1 | 2 };

/** Kommandot nekas. Meningen går att visa som den är. */
export class Nekat extends Error {}

// ---- Mapparna och namnlistan ----

/** Den riktiga sökvägen, också när mappen inte finns än. Med native blir stora och små bokstäver som på disken: Windows skiljer inte på dem. */
function riktig(vag: string): string {
  const hel = resolve(vag);
  if (existsSync(hel)) return realpathSync.native(hel);
  return dirname(hel) === hel ? hel : join(riktig(dirname(hel)), basename(hel));
}
const inomMapp = (mapp: string, vag: string): boolean => vag === mapp || vag.startsWith(mapp.endsWith(sep) ? mapp : mapp + sep);

/** Nekar en plats i en arbetskopia, den här eller en annan. En länk följs. */
export function utanforGit(vag: string, vad: string): string {
  const svar = riktig(vag);
  for (let mapp = svar; ; mapp = dirname(mapp)) {
    if (existsSync(join(mapp, '.git'))) throw new Nekat(`${vad} ligger i en arbetskopia. Välj en plats utanför Git.`);
    if (dirname(mapp) === mapp) return svar;
  }
}

/** Samma form som i innehall/rorelser/LAS-MIG.md: ett uttryck per rad, och rader som börjar med # hoppas över. */
export function lasNamnlista(text: string): RegExp[] {
  const uttryck = text.replace(/^\uFEFF/, '').split(/\r?\n/).flatMap((hel, i) => {
    const rad = hel.trim();
    if (!rad || rad.startsWith('#')) return [];
    try {
      const ett = new RegExp(rad, 'i');
      if (!ett.test('')) return [ett];
    } catch {
      // Felet bär uttrycket, så det visas inte.
    }
    throw new Nekat(`Rad ${i + 1} i namnlistan är inget uttryck som går att använda.`);
  });
  if (!uttryck.length) throw new Nekat('Namnlistan är tom.');
  return uttryck;
}

/** Om namnlistan träffar det som går att läsa i en fil. Kortare följder än tolv tecken är tal som råkar se ut som text. */
function harNamn(uttryck: readonly RegExp[], fil: Uint8Array): boolean {
  const text = (new TextDecoder().decode(fil).match(/[\p{L}\p{M}\p{N}\p{P}\p{S} ]{12,}/gu) ?? []).join('\n');
  // \b ser ingen gräns mellan ett ord och en siffra eller _. Avtrycken tas bort först: de är inga ord.
  const former = [text, text.replace(/\b[0-9a-f]{12,64}\b/g, ' ').replace(/[\d_]+/g, ' ')];
  return uttryck.some((ett) => former.some((form) => ett.test(form)));
}

/** Nekar det som namnlistan träffar, innan något skrivs. En bakad fil prövas uppackad. Felet säger bara vilken fil det är. */
export function provaNamn(uttryck: readonly RegExp[], filer: readonly { readonly vad: string; readonly namn: string; readonly fil: Uint8Array }[]): void {
  for (const { vad, namn, fil } of filer) {
    const text = fil[0] === 0x1f && fil[1] === 0x8b ? gunzipSync(fil) : fil;
    if (harNamn(uttryck, text) || harNamn(uttryck, Buffer.from(namn))) throw new Nekat(`Namnlistan träffar filen för ${vad}.`);
  }
}

// ---- Rörelserna ur paketet ----

type Vag = { readonly handling: string; readonly fran: string; readonly till: string; readonly mal?: Mal };

/** Den enda filmen med handlingen, ankarna och målet. Parkerade filmer räknas inte. */
export function valjFilm({ rader, poser }: Lista, { handling, fran, till, mal = {} }: Vag): Rad {
  const svar = rader.filter(
    (rad) =>
      rad.handling === handling &&
      rad.kategori !== 'slask' &&
      poser[rad.fran]?.ankare === fran &&
      poser[rad.till]?.ankare === till &&
      (['plats', 'hand', 'kort'] as const).every((falt) => rad.mal?.[falt] === mal[falt]),
  );
  if (svar.length === 1) return svar[0]!;
  const vart = [mal.plats && `plats ${mal.plats}`, mal.kort && `kort ${mal.kort}`].filter(Boolean).join(', ');
  throw new Nekat(`Listan har ${svar.length} filmer för ${handling}${vart && `, ${vart}`}, från ${fran} till ${till}. Det ska vara en.`);
}

/** Kortet ska ligga i skons mynning i första och sista rutan. `helGiv` prövar bara att kedjan slutar där den börjar. */
export function franSkon(rorelse: Rorelse): Rorelse {
  const { mitt, lang, ut } = skomynning(MATT);
  const langs = (a: readonly number[], b: readonly number[]): number => Math.abs(a.reduce((summa, x, i) => summa + x * b[i]!, 0));
  for (const [n, vad] of [[0, 'börjar'], [-1, 'slutar']] as const) {
    const kort = rorelse.spar.frames.at(n)?.card;
    if (!kort || Math.hypot(...kort.c.map((x, i) => x - mitt[i]!)) > I_SKON.ifran || langs(kort.l, lang) < I_SKON.vridet || langs(kort.n, ut) < I_SKON.vridet) {
      throw new Nekat(`Given ${vad} inte med kortet i skon.`);
    }
  }
  return rorelse;
}

/** En rörelse att baka, vad den kallas i tabellen, och avtrycket av filmen som lägger kortet. */
export type Prov = { readonly vad: string; readonly avtryck: string; readonly rorelse: Rorelse };

const kortnamn = (plats: Plats | null, kort: number): KortId => (plats ? `P${plats}H1C${kort}` : `DC${kort}`);

/**
 * En film i listan som en egen rörelse. Landningen gäller bara ett kort med nummer. Filmen som vänder dealerns kort lägger det
 * också, men dess mål har inget nummer, och då nekar kontrollen både landningen och spårets `rests`.
 */
export function delUr(lista: Lista, { rests, ...spar }: Spar, rad: Rad, vad: string): Prov {
  const { plats = null, hand = null, kort = null } = rad.mal ?? {};
  const landning = kort === null ? null : (rests ?? null);
  const ankare = (pos: string): Ankare => ({ namn: lista.poser[pos]!.ankare, version: lista.poser[pos]!.version });
  return {
    vad,
    avtryck: rad.avtryck,
    rorelse: {
      id: 'del', version: 1, namn: vad, handling: rad.handling!, plats, hand, kort, riktning: null, bordsform: MATT.form,
      fran: ankare(rad.fran), till: ankare(rad.till), bilderPerSekund: lista.bilderPerSekund,
      landning, handbyte: null, gjordUr: null, spar: { ...spar, ...(landning === null ? {} : { rests: landning }) },
    },
  };
}

/** Allt som bakas: hela givar till tre platser och till dealern, ett framräknat kort 2 per plats, delarna var för sig och dealerns egna drag. */
export function valjProv(lista: Lista, paket: Paketspar): Prov[] {
  const drag = valjFilm(lista, { handling: 'dra-kort', fran: 'A2.3', till: 'A2M' });
  const hel = (kedja: readonly Rad[], giv: Rad, vad: string): Prov => ({
    vad,
    avtryck: giv.avtryck,
    rorelse: franSkon(paket.helGiv(kedja.map(({ avtryck }) => avtryck), { id: 'giv', version: 1, namn: vad })),
  });
  const platser = PLATSER.flatMap((plats) => {
    const mal = { plats, hand: 1, kort: 1 } as const;
    const giv = valjFilm(lista, { handling: 'ge-kort', fran: 'A2M', till: 'A3', mal });
    const hem = valjFilm(lista, { handling: 'hand-hem', fran: 'A3', till: 'A2.3', mal });
    const kort1 = hel([drag, giv, hem], giv, `Plats ${plats}, kort 1`);
    const vad = `Plats ${plats}, kort 2, framräknat`;
    const kort2 = { id: 'flyttad', version: 1, namn: vad, plats, hand: 1, kort: 2, lage: kortplats(kortnamn(plats, 2)) } as const;
    return [
      kort1,
      { vad, avtryck: giv.avtryck, rorelse: franSkon(flyttaKort(kort1.rorelse, kort2, MATT)) },
      delUr(lista, paket.klipp(giv.avtryck), giv, `Ge kort, plats ${plats}`),
      delUr(lista, paket.klipp(hem.avtryck), hem, `Hem till skon, plats ${plats}`),
    ];
  });
  const dealer1 = valjFilm(lista, { handling: 'ge-kort', fran: 'A2M', till: 'A2.3', mal: { kort: 1 } });
  const dealer2 = valjFilm(lista, { handling: 'ge-kort', fran: 'A2.3', till: 'A2.3', mal: { kort: 2 } });
  const dealerns = DEALERNS_DRAG.map((kort) => {
    const giv = valjFilm(lista, { handling: 'ge-kort', fran: 'A2M', till: 'A1', mal: { kort } });
    return delUr(lista, paket.klipp(giv.avtryck), giv, `Ge kort, dealerns kort ${kort}`);
  });
  const alla = [
    ...platser,
    hel([drag, dealer1], dealer1, 'Dealerns kort 1'),
    hel([dealer2], dealer2, 'Dealerns kort 2'),
    delUr(lista, paket.klipp(drag.avtryck), drag, 'Dra kort'),
    ...dealerns,
  ];
  return alla.map(medNyckel);
}

/** Prövar rörelsen och ger den id:t som bakningen kräver. Nyckeln har ankarnas namn, och dem släpper kontrollen inte igenom i ett id. */
export function medNyckel({ vad, avtryck, rorelse }: Prov): Prov {
  const [brist] = provaRorelse(rorelse);
  if (brist) throw new Nekat(`${vad}: ${brist}`);
  return { vad, avtryck, rorelse: { ...rorelse, id: baknyckel(avtryck, rorelse) } };
}

// ---- Dockan som mäts ----

type Kropp = {
  readonly rot: Object3D;
  readonly leder: ReadonlyMap<string, Object3D>;
  /** Hudens punkter som följer en hand, per yta. */
  readonly hander: readonly { readonly hud: SkinnedMesh; readonly punkter: readonly number[] }[];
};

export function kroppUr(rot: Object3D): Kropp {
  const leder = new Map<string, Object3D>([['', rot]]);
  const hander: { hud: SkinnedMesh; punkter: number[] }[] = [];
  rot.traverse((o) => {
    if (o === rot) return;
    // three städar bort tecken ur ett namn och lämnar filens eget i userData.
    for (const namn of [o.name, o.userData.name as unknown]) if (typeof namn === 'string' && namn && !leder.has(namn)) leder.set(namn, o);
    const hud = o as SkinnedMesh;
    if (!hud.isSkinnedMesh) return;
    const { position, skinIndex, skinWeight } = hud.geometry.attributes;
    const hand = hud.skeleton.bones.map(({ name }) => /^(Left|Right)Hand/.test(name));
    // Samma urval som i bakningen: minst en fjärdedel av vikten sitter i handens leder.
    const punkter = Array.from({ length: position!.count }, (_, i) => i).filter(
      (i) => [0, 1, 2, 3].reduce((del, k) => del + (hand[skinIndex!.getComponent(i, k)] ? skinWeight!.getComponent(i, k) : 0), 0) >= 0.25,
    );
    if (punkter.length) hander.push({ hud, punkter });
  });
  return { rot, leder, hander };
}

function stall({ rot, leder }: Kropp, stallning: Stallning): void {
  for (const [namn, { vridning, lage, skala }] of Object.entries(stallning.leder)) {
    const led = leder.get(namn);
    if (!led) throw new Nekat('En led i den bakade filen finns inte på dockan.');
    if (vridning) led.quaternion.fromArray(vridning);
    if (lage) led.position.fromArray(lage);
    if (skala) led.scale.fromArray(skala);
  }
  rot.updateMatrixWorld(true);
}

const overFilten = ({ x, z }: Vector3): boolean => {
  const { mitt, radie, bakkant } = MATT.filt;
  return z >= bakkant && (x - mitt[0]) ** 2 + (z - mitt[2]) ** 2 <= radie ** 2;
};

type Lagen = { readonly leder: ReadonlyMap<string, Vector3>; readonly hud: readonly Vector3[]; readonly lagst: number };

/** Var lederna och handens hud är, och handens lägsta höjd över filten i mm. */
function lagen({ leder, hander }: Kropp): Lagen {
  const hud = hander.flatMap(({ hud: yta, punkter }) =>
    punkter.map((i) => yta.applyBoneTransform(i, new Vector3().fromBufferAttribute(yta.geometry.attributes.position!, i)).applyMatrix4(yta.matrixWorld)),
  );
  const lagst = hud.reduce((minst, p) => (p.y < minst && overFilten(p) ? p.y : minst), Infinity) * 1000;
  return { leder: new Map([...leder].map(([namn, led]) => [namn, led.getWorldPosition(new Vector3())])), hud, lagst };
}

const langst = (a: readonly Vector3[], b: readonly Vector3[]): number => a.reduce((mest, p, i) => Math.max(mest, p.distanceTo(b[i]!)), 0) * 1000;
/** Det största avståndet i mm mellan två ställningar. Handens hud jämförs bara på samma docka. */
function skiljer(a: Lagen, b: Lagen, namn: readonly string[], hud: boolean): number {
  const leder = langst(namn.map((n) => a.leder.get(n)!), namn.map((n) => b.leder.get(n)!));
  return hud ? Math.max(leder, langst(a.hud, b.hud)) : leder;
}

export type Dockor = {
  /** Figurmodellen, och samma docka som ställs med den bakade filen. */
  readonly figur: Figure;
  readonly bakad: Kropp;
  readonly latt?: Kropp;
};

export type Matning = {
  readonly rutor: number;
  readonly extra: number;
  /** Rutor där figurmodellen själv har handen under filten. */
  readonly under: number;
  /** Från figurmodellen i de andra rutorna. */
  readonly ifran: number;
  /** Handens lägsta höjd i mm, i källans rutor och mellan dem. */
  readonly hand: number;
  readonly mellan: number;
  /** Kortet från spårets, i mm. Oändligt när det syns i en ruta där det inte ska, eller tvärtom. */
  readonly kort: number;
  readonly latt?: { readonly hand: number; readonly mellan: number; readonly leder: number };
  /** Första och sista rutan har den ställning som ankarets version räknas ur. */
  readonly ankare: boolean;
  readonly andar: readonly { readonly ankare: Ankare; readonly lagen: Lagen }[];
};

/** Handens lägsta höjd mellan rutorna, sökt tätare i steget med den lägsta höjden och i varje steg med en extra ruta. */
function sokLagst(b: Bakning, kropp: Kropp, { hojd, tid }: { readonly hojd: number; readonly tid: number }): number {
  let lagst = hojd;
  for (const ruta of new Set([tid, ...b.huvud.tider.filter((t) => !Number.isInteger(t))].map(Math.floor))) {
    for (let i = 1; i < STEG * TATT; i++) {
      stall(kropp, stallningVid(b, ruta + i / (STEG * TATT)));
      lagst = Math.min(lagst, lagen(kropp).lagst);
    }
  }
  return lagst;
}

/** Mäter en läst fil mot figurmodellen, ruta för ruta, och handen också mellan rutorna. */
export function mat(b: Bakning, { spar, fran, till }: Rorelse, { figur, bakad, latt }: Dockor): Matning {
  const { frames, hip, synligt } = spar;
  const facit = kroppUr(figur.root);
  const namn = [...new Set([...b.huvud.kanaler, ...b.huvud.stilla].map(({ led }) => led))];
  let [under, ifran, kort, hand] = [0, 0, 0, Infinity];
  let mellan = { hojd: Infinity, tid: 0 };
  const letta = { hand: Infinity, mellan: { hojd: Infinity, tid: 0 }, leder: 0 };
  const andar: { ankare: Ankare; lagen: Lagen }[] = [];
  for (let steg = 0; steg <= (frames.length - 1) * STEG; steg++) {
    const tid = steg / STEG;
    const stallning = stallningVid(b, tid);
    stall(bakad, stallning);
    const nu = lagen(bakad);
    const iRutan = steg % STEG === 0;
    if (iRutan) hand = Math.min(hand, nu.lagst);
    else if (nu.lagst < mellan.hojd) mellan = { hojd: nu.lagst, tid };
    if (latt) {
      stall(latt, stallning);
      const lattnu = lagen(latt);
      if (iRutan) letta.hand = Math.min(letta.hand, lattnu.lagst);
      else if (lattnu.lagst < letta.mellan.hojd) letta.mellan = { hojd: lattnu.lagst, tid };
      letta.leder = Math.max(letta.leder, skiljer(nu, lattnu, namn, false));
    }
    if (!iRutan) continue;
    const n = tid;
    const lagt = synligt?.[n] === false ? null : (frames[n]!.card ?? null);
    if (lagt && stallning.kort) kort = Math.max(kort, Math.hypot(...lagt.c.map((x, i) => x - stallning.kort!.c[i]!)) * 1000);
    else if (lagt || stallning.kort) kort = Infinity;
    figur.pose(poseOfFrame(frames[n]!, hip));
    figur.root.updateMatrixWorld(true);
    const ratt = lagen(facit);
    if (ratt.lagst < 0) under++;
    else ifran = Math.max(ifran, skiljer(ratt, nu, namn, true));
    if (n === 0 || n === frames.length - 1) andar.push({ ankare: n ? till : fran, lagen: nu });
  }
  return {
    rutor: frames.length,
    extra: b.huvud.tider.length - frames.length,
    under, ifran, kort, hand, andar,
    mellan: sokLagst(b, bakad, mellan),
    ...(latt ? { latt: { ...letta, mellan: sokLagst(b, latt, letta.mellan) } } : {}),
    ankare: [[fran, b.huvud.fran, frames[0]!], [till, b.huvud.till, frames.at(-1)!]].every(([ankare, bakat, ruta]) =>
      [(bakat as Ankare).version, ankarversion(ruta as Spar['frames'][number])].every((version) => version === (ankare as Ankare).version)),
  };
}

/** Det största avståndet mellan två klipp som möts i samma ankare, per ankare. */
export function skarvar(matningar: readonly Matning[]): { ankare: string; klipp: number; mm: number }[] {
  const moten = Map.groupBy(matningar.flatMap(({ andar }) => andar), ({ ankare }) => `${ankare.namn} ${ankare.version}`);
  return [...moten.values()].map((har) => {
    const namn = [...har[0]!.lagen.leder.keys()];
    const mm = har.flatMap((a, i) => har.slice(i + 1).map((b) => skiljer(a.lagen, b.lagen, namn, true)));
    return { ankare: `${har[0]!.ankare.namn} (${har[0]!.ankare.version.slice(0, 6)})`, klipp: har.length, mm: Math.max(0, ...mm) };
  });
}

// ---- Tabellen ----

const tal = (x: number, decimaler = 2): string => (Number.isFinite(x) ? x.toFixed(decimaler).replace('.', ',') : '–');

function tabell(huvud: readonly string[], rader: readonly (readonly string[])[]): string[] {
  const bredd = huvud.map((ord, i) => Math.max(ord.length, ...rader.map((rad) => rad[i]!.length)));
  const skriv = (rad: readonly string[]): string => `| ${rad.map((ord, i) => (i ? ord.padStart(bredd[i]!) : ord.padEnd(bredd[i]!))).join(' | ')} |`;
  return [skriv(huvud), skriv(bredd.map((n) => '-'.repeat(n))), ...rader.map(skriv)];
}

/** Meningarna om det som är över sin gräns. Handen får inte vara under filten, varken i en ruta eller mellan två. */
export function brister(vad: string, { ifran, kort, hand, mellan, latt, ankare }: Matning, { storstaLyftMm }: Pick<Matt, 'storstaLyftMm'>): string[] {
  const svar: string[] = [];
  const krav = (haller: boolean, mening: string): void => void (haller || svar.push(`${vad}: ${mening}`));
  krav(ifran <= HOGST_IFRAN, `${tal(ifran, 3)} mm från figurmodellen, och gränsen är ${tal(HOGST_IFRAN, 1)}.`);
  krav(kort <= HOGST_IFRAN, 'kortet ligger inte som i spåret.');
  krav(hand >= -PA_FILTEN, `handen är ${tal(-hand, 3)} mm under filten i en ruta.`);
  krav(mellan >= -PA_FILTEN, `handen är ${tal(-mellan, 3)} mm under filten mellan två rutor.`);
  krav(storstaLyftMm <= HOGST_LYFT, `handen är lyft ${tal(storstaLyftMm, 3)} mm i en av källans rutor, och gränsen är ${HOGST_LYFT}.`);
  krav(ankare, 'ankarets version är inte den som rutan ger.');
  if (latt) {
    krav(latt.leder <= HOGST_IFRAN, `en led på den lätta dockan är ${tal(latt.leder, 3)} mm fel.`);
    krav(Math.min(latt.hand, latt.mellan) >= -PA_FILTEN, `handen på den lätta dockan är ${tal(-Math.min(latt.hand, latt.mellan), 3)} mm under filten.`);
  }
  return svar;
}

// ---- Kommandot ----

const sha256 = (fil: Uint8Array): string => createHash('sha256').update(fil).digest('hex');

/** Den lätta dockan, läst med three. Bilderna tas bort, eftersom Node inte kan öppna dem. */
async function lasLatt(fil: Uint8Array): Promise<Kropp> {
  await MeshoptDecoder.ready;
  const { scene } = await new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).parseAsync(forScen(fil, true), '');
  return kroppUr(new Group().add(scene));
}

/** Tiden i ms för att packa upp och läsa en fil: det snabbaste av många varv, som annat på datorn stör minst. */
async function lastid(fil: Uint8Array): Promise<number> {
  let snabbast = Infinity;
  for (let varv = 0; varv < 50; varv++) {
    const start = performance.now();
    await lasBakning(fil);
    snabbast = Math.min(snabbast, performance.now() - start);
  }
  return snabbast;
}

type Fil = Prov & { readonly namn: string; readonly fil: Uint8Array; readonly matt: Matt; readonly rad: Bakrad };

export type Val = { readonly docka: string; readonly paket: string; readonly ut: string; readonly namnlista: string };

/** Vilken docka som godtas, och rörelserna ur paketet. Proven lämnar egna, eftersom varken dockan eller paketet får ligga i Git. */
export type Kalla = { readonly basdocka: string; lasProv(paket: string): Promise<Prov[]> };
const PAKETET: Kalla = { basdocka: KVITTO.basdocka, lasProv: async (paket) => valjProv(LISTA, await lasSpar(paket, LISTA, KVITTO)) };

export async function provaDocka({ docka, paket, ut, namnlista }: Val, { basdocka, lasProv }: Kalla = PAKETET): Promise<Svar> {
  let steg = 'att läsa namnlistan';
  let skrivet = false;
  let uttryck: RegExp[] = [];
  const nekat = (mening: string): Svar => ({ rader: [mening, skrivet ? 'Det kan ligga filer i mappen för utdata. De är inte mätta.' : 'Inget är skrivet.'], kod: 2 });
  try {
    const text = namnlisttext(readFileSync(utanforGit(namnlista, 'Namnlistan')));
    if (text === null) throw new Nekat('Namnlistan är inte hel text i UTF-8. Spara om den som UTF-8.');
    uttryck = lasNamnlista(text);
    const utmapp = utanforGit(ut, 'Mappen för utdata');
    if (inomMapp(riktig(paket), utmapp)) throw new Nekat('Mappen för utdata ligger i paketet. Välj en annan mapp.');
    steg = 'att läsa dockan';
    const bas = new Uint8Array(readFileSync(docka));
    if (sha256(bas) !== basdocka) throw new Nekat('Det är en annan docka än den som paketet är gjort med.');
    steg = 'att läsa paketet';
    const proven = await lasProv(paket);

    steg = 'att baka';
    const bakare = await skapaBakare({ fil: bas, avtryck: basdocka, lage: 'docka' });
    const filer: Fil[] = [];
    for (const prov of proven) {
      const { bakning, matt, rad } = await bakare.bakad(prov.rorelse).catch((fel: Error) => {
        // Felet säger vilken ruta det är, men inte i vilken rörelse.
        if (fel.constructor === Error) fel.message = `${prov.vad}: ${fel.message}`;
        throw fel;
      });
      const { plats, kort } = prov.rorelse;
      const namn = [bakning.huvud.nyckel, ...(kort === null ? [] : [kortnamn(plats, kort)])].join('-');
      filer.push({ ...prov, namn: `${namn}.bakad`, fil: await packaBakning(bakning), matt, rad });
    }
    const [forsta] = filer;
    if (!forsta) throw new Nekat('Det finns ingen rörelse att baka.');
    if (new Set(filer.map(({ namn }) => namn)).size !== filer.length) throw new Nekat('Två bakade filer får samma namn.');
    steg = 'att göra dockan lätt';
    const { fil: latt, matt: lattmatt } = await lattaDocka(bas, { lage: 'docka' });
    const lattnamn = `docka-${basdocka.slice(0, 12)}-latt.glb`;
    const figur = (): Promise<Figure> => loadFigure(forScen(bas, true));
    // Figurmodellen skalar den neutrala dockan så att armarna blir lika långa som grunddockans. Källans höjd är den före skalan.
    const kallhojdMm = Math.round(forsta.rad.scene_height_mm / (await figur()).root.scale.y);
    const mappfil = JSON.stringify({ form: 1, basdocka, kallhojdMm, rad: forsta.rad } satisfies Dockmapp, null, 2);

    steg = 'att pröva namnlistan';
    provaNamn(uttryck, [...filer, { vad: 'den lätta dockan', namn: lattnamn, fil: latt }, { vad: 'dockans uppgifter', namn: MAPPFIL, fil: Buffer.from(mappfil) }]);

    steg = 'att skriva filerna';
    mkdirSync(utmapp, { recursive: true });
    // Tar disken slut halvvägs ligger några av filerna redan där.
    skrivet = true;
    rmSync(join(utmapp, MAPPFIL), { force: true });
    writeFileSync(join(utmapp, lattnamn), latt);
    for (const { namn, fil } of filer) writeFileSync(join(utmapp, namn), fil);

    steg = 'att mäta';
    const las = (namn: string): Uint8Array => new Uint8Array(readFileSync(join(utmapp, namn)));
    const lasta: (Fil & { tid: number })[] = [];
    // Tiden mäts först, innan dockorna tar minne.
    for (const ett of filer) {
      const fil = las(ett.namn);
      lasta.push({ ...ett, fil, tid: await lastid(fil) });
    }
    const dockor = { figur: await figur(), bakad: kroppUr((await figur()).root), latt: await lasLatt(las(lattnamn)) };
    const matta: (Fil & { matning: Matning; tid: number })[] = [];
    for (const ett of lasta) matta.push({ ...ett, matning: mat(await lasBakning(ett.fil), ett.rorelse, dockor) });
    const moten = skarvar(matta.map(({ matning }) => matning));
    steg = 'att skriva filerna';
    writeFileSync(join(utmapp, MAPPFIL), mappfil);
    return svaret(matta, moten, lattmatt, las(lattnamn).length);
  } catch (fel) {
    if (fel instanceof Nekat) return nekat(fel.message);
    // Felen ur vår egen kod är meningar utan text ur paketet. Ett fel från datorn har en kod, och kan bära en sökväg.
    const egen = fel instanceof Error && (fel.constructor === Error || fel.name === 'Paketfel') && !('code' in fel) && !/[\\/]/.test(fel.message);
    if (egen && !harNamn(uttryck, Buffer.from(fel.message))) return nekat(fel.message);
    return nekat(`Det gick inte ${steg} (${fel instanceof Error ? fel.constructor.name : 'okänt fel'}).`);
  }
}

function svaret(
  matta: readonly (Fil & { matning: Matning; tid: number })[],
  moten: ReturnType<typeof skarvar>,
  latt: Lattmatt,
  byte: number,
): Svar {
  const fel = matta.flatMap(({ vad, matning, matt }) => brister(vad, matning, matt));
  for (const { ankare, mm } of moten) if (mm > HOGST_IFRAN) fel.push(`Skarven i ${ankare}: ${tal(mm, 3)} mm.`);
  if (byte > GRANSER.byte) fel.push('Den lätta dockan är för stor.');
  if (latt.trianglar > GRANSER.trianglar) fel.push('Den lätta dockan har för många trianglar.');
  if (latt.storstaBild > GRANSER.bild) fel.push('Den lätta dockan har för stora bilder.');
  const rader = [
    'Handens lägsta höjd över filten och avstånden är i mm. Under är rutor där figurmodellen själv har handen under filten.',
    ...tabell(
      ['Bakad fil', 'Rutor', 'Extra', 'Under', 'Lyfta', 'Mest lyft', 'I extra', 'I rutorna', 'Mellan', 'Från figuren', 'Byte per ruta', 'Läst på ms'],
      matta.map(({ vad, matning: m, matt, fil, tid }) => [
        vad, `${m.rutor}`, `${m.extra}`, `${m.under}`, `${matt.lyfta}`, tal(matt.storstaLyftMm), tal(matt.storstaLyftExtraMm), tal(m.hand), tal(m.mellan), tal(m.ifran, 3),
        tal(fil.length / m.rutor, 0), tal(tid),
      ]),
    ),
    '',
    'Samma filer på den lätta dockan:',
    ...tabell(['Bakad fil', 'I rutorna', 'Mellan', 'Leder'], matta.map(({ vad, matning: { latt: l } }) => [vad, tal(l!.hand), tal(l!.mellan), tal(l!.leder, 3)])),
    '',
    'Skarvarna, mellan alla ändar i samma ankare:',
    ...tabell(['Ankare', 'Ändar', 'Skillnad'], moten.map(({ ankare, klipp, mm }) => [ankare, `${klipp}`, tal(mm, 3)])),
    '',
    `Den lätta dockan: ${tal(byte / 1e6)} MB, ${latt.trianglar} trianglar, ${latt.leder} leder, ${latt.former} former, största bilden ${latt.storstaBild}.`,
    ...(fel.length ? ['', 'Över gränsen:', ...fel] : ['Allt är inom gränserna.']),
  ];
  return { rader, kod: fel.length ? 1 : 0 };
}

/** Kommandots ord, eller null när de inte går att förstå. */
export function lasOrd(ord: readonly string[]): Val | null {
  const plats = ord.indexOf('--namnlista');
  const namnlista = plats < 0 ? undefined : ord[plats + 1];
  const [docka, paket, ut, ...fler] = ord.filter((_, i) => plats < 0 || (i !== plats && i !== plats + 1));
  if (!docka || !paket || !ut || !namnlista || fler.length || [docka, paket, ut, namnlista].some((ett) => ett.startsWith('-'))) return null;
  return { docka, paket, ut, namnlista };
}

if (import.meta.main) {
  const val = lasOrd(process.argv.slice(2));
  const { rader, kod }: Svar = val
    ? await provaDocka(val)
    : { rader: ['Skriv: node innehall/dockor/prova-docka.ts <basdockans 3D-fil> <mapp med uppackat paket> <mapp för utdata> --namnlista <fil utanför Git>'], kod: 2 };
  (kod === 2 ? console.error : console.log)(rader.join('\n'));
  process.exitCode = kod;
}
