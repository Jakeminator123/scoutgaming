// Gör en mottagen docka färdig: kontrollen, tvätten av namn, måtten och de två lätta filerna. Bara för servern. Filer in, filer
// ut: här läses och skrivs inget annat.
import { createHash } from 'node:crypto';
import { setImmediate as andas } from 'node:timers/promises';
import { type Bakare, type Bakrad, medDokument, skapaBakare } from '@scout/innehall-rigg/baka';
import { packaBakning } from '@scout/innehall-rigg/bakfil';
import { forScen, loadFigure } from '@scout/innehall-rigg/figur';
import { HANDPROFILER, LEDLISTA, MIMIK } from '@scout/innehall-rigg/format';
import { kontrolleraLeder } from '@scout/innehall-rigg/kontroll';
import type { Rorelse } from '@scout/innehall-rorelser/format';
import type { Handprofil } from './format.ts';
import { provaDockfil } from './kontroll.ts';
import { arForTung, lattaDocka, utanPrefix } from './latt.ts';

export type Mottaget =
  | { readonly lage: 'nekad'; readonly brist: 'olaslig' | 'ror-sig-inte' | 'for-tung' }
  | { readonly lage: 'handstorlek'; readonly narmast: Handprofil; readonly ogonMun: boolean }
  | {
      readonly lage: 'klar';
      /** Källan, när den är en annan fil än den som kom: alltid med en person, och annars när en leds namn har rättats. */
      readonly tvattad: Uint8Array | null;
      readonly dator: Uint8Array;
      readonly telefon: Uint8Array;
      readonly kallhojdMm: number;
      readonly rad: Bakrad;
      /** Bakar rörelser för källan, den tvättade när det finns en. Måtten är `rad`. */
      readonly bakare: Bakare;
      /** Sant när ögonen eller munnen inte rör sig. Då går dockan inte att godkänna. */
      readonly ogonMun: boolean;
      readonly namnBort: boolean;
    };

/** Bildens längsta sida på telefonen. Bilderna tar mest av telefonens minne. */
const TELEFONBILD = 1024;

// Tvätten -----------------------------------------------------------------------------------------------------------------

type Uppgifter = Record<string, unknown>;
type Dokument = {
  asset: { version: string; extras?: Uppgifter };
  nodes: { name?: string; extras?: Uppgifter | null }[];
  skins: { joints: number[]; extras?: Uppgifter }[];
  meshes: { extras?: Uppgifter }[];
  extensionsUsed?: string[];
  extensionsRequired?: string[];
} & Uppgifter;

/** Nycklarna vars text är en kod ur filformatet. All annan text i dokumentet är fri. */
const FORMATETS: ReadonlySet<string> = new Set(['type', 'mimeType', 'path', 'interpolation', 'alphaMode']);
/** Ett tillägg med bara fria uppgifter, till exempel upphov och titel. */
const UPPGIFTER = 'KHR_xmp_json_ld';
/** Det som riggen läser ur filens extra uppgifter. */
const RIGGENS_UPPGIFTER: ReadonlySet<string> = new Set(['casinoLangdCm', 'casinoRig', 'gamesGrundperson', 'handprofil', 'handprofilVersion']);
const KOD = /^[\w.:-]{1,40}$/;

const { fingrar, spets } = LEDLISTA.hand;
const FINGERTOPP = new RegExp(`^(?:Left|Right)Hand(?:${fingrar.join('|')})${spets}$`);
/** Lederna som riggen hittar på namnet, utöver ledlistan. */
const RIGGENS_LED = /^(?:Spine0?\d|Chest|(?:Left|Right)(?:Shoulder|ForeArmTwist\d)|eye\.?[LR])$/;
const LEDNAMN: ReadonlySet<string> = new Set([...LEDLISTA.leder, ...LEDLISTA.hals]);
const FORMER: ReadonlySet<string> = new Set([...MIMIK.gemensam, ...MIMIK.personextra]);

/** Känner riggen namnet? Prefixet som vissa program sätter framför är redan struket, av `namngeLeder`. */
const arRiggens = (namn: string): boolean => LEDNAMN.has(namn) || FINGERTOPP.test(namn) || RIGGENS_LED.test(namn);

/** Bara bokstäver och siffror, små och utan accenter. */
const jamfort = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');

/** Står namnet, eller en del av det på minst tre bokstäver, i texten? */
function namnletare(namn: string): (text: string) => boolean {
  const delar = [jamfort(namn), ...namn.split(/[^\p{L}\p{M}\p{N}]+/u).map(jamfort).filter((del) => del.length >= 3)].filter(Boolean);
  return (text) => {
    const hela = jamfort(text);
    return delar.some((del) => hela.includes(del));
  };
}

const NUMRERAD = /^led-\d+$/;

/**
 * Ger varje led det namn som spelaren får. Ledernas namn följer med dit, i de lätta filerna och i varje bakad rörelse, och de tre
 * måste säga samma sak. Därför byts namnen redan i källan, och har alla leder rätt namn är filen orörd.
 *
 * En led som riggen känner får namnet ur riggens egen kopia, den som bakas: där är prefixet som vissa program sätter framför
 * struket. En annan led får ett nummer, också när svaret är att ingen person syns: svaret kan vara fel.
 *
 * En led kan bära ett namn till, i `extras.name`. Så sparar three en docka som den själv har laddat, och när three läser filen går
 * det före ledens namn. De lätta filerna har inga extra uppgifter, så det tas bort här. `borta` är namnen som försvann, utan
 * prefix och utom dem som riggen känner.
 */
function namngeLeder(fil: Uint8Array): { fil: Uint8Array; borta: readonly string[] } {
  const riggens = kontrolleraLeder(fil).doc.nodes.map(({ name }) => name ?? '');
  const nya = new Map<string, string>();
  const borta: string[] = [];
  let orord = true;
  const ny = medDokument(fil, (dokument) => {
    const { nodes, skins } = dokument as Dokument;
    const leder = new Set(skins.flatMap(({ joints }) => joints));
    nodes.forEach((nod, nr) => {
      const utan = riggens[nr]!;
      const kand = arRiggens(utan);
      if (nod.extras?.name !== undefined && (kand || leder.has(nr))) {
        const { name } = nod.extras;
        const andra = typeof name === 'string' ? utanPrefix(name) : JSON.stringify(name);
        if (!arRiggens(andra)) borta.push(andra);
        delete nod.extras.name;
        orord = false;
      }
      // Kontrollen har redan nekat två leder med samma namn. En nod utanför skelettet, som en fingertopp, byter bara till ett ledigt.
      const byts = leder.has(nr) || (kand && riggens.indexOf(utan) === riggens.lastIndexOf(utan));
      const namn = kand ? utan : `led-${nr}`;
      if (!byts || nod.name === undefined || nod.name === namn) return;
      nya.set(nod.name, namn).set(utan, namn);
      nod.name = namn;
      orord = false;
      if (!kand) borta.push(utan);
    });
    // Armbågarnas mått pekar ut sina leder med namn, som det står på noden eller som riggen läser det.
    const folj = (del: unknown): unknown => {
      if (typeof del === 'string') return nya.get(del) ?? del;
      if (Array.isArray(del)) return del.map(folj);
      return typeof del === 'object' && del !== null ? Object.fromEntries(Object.entries(del).map(([falt, varde]) => [falt, folj(varde)])) : del;
    };
    for (const { extras } of skins) if (extras?.avatarElbows !== undefined) extras.avatarElbows = folj(extras.avatarElbows);
  });
  return { fil: orord ? fil : ny, borta };
}

/**
 * Tar bort all fri text ur filens dokument: namn på noder som inte är leder, på nät, material, bilder, rörelser och scener,
 * upphov, program och extra uppgifter. Det som riggen läser är kvar, men bara som tal, sant eller falskt och korta koder. En form
 * som riggen inte känner får ett nummer. Lederna har redan gått genom `namngeLeder`, och `namnen` är de som försvann där.
 */
function tvatta(fil: Uint8Array, personensNamn: string, namnen: readonly string[]): { fil: Uint8Array; namnBort: boolean } {
  const harNamn = namnletare(personensNamn);
  const bort = [...namnen];
  const bytta = new Map<string, string>();
  const arKand = (namn: string): boolean => arRiggens(namn) || NUMRERAD.test(namn) || FORMER.has(namn);

  function koder(del: unknown): unknown {
    if (Array.isArray(del)) return del.map(koder).filter((ett) => ett !== undefined);
    if (typeof del === 'object' && del !== null) {
      return Object.fromEntries(Object.entries(del).flatMap(([nyckel, varde]) => {
        const [falt, kvar] = [koder(nyckel), koder(varde)];
        return falt === undefined || kvar === undefined ? [] : [[falt, kvar]];
      }));
    }
    if (typeof del !== 'string') return del;
    const text = bytta.get(del) ?? del;
    if (KOD.test(text) && (arKand(text) || !harNamn(text))) return text;
    bort.push(del);
    return undefined;
  }

  function utanText(del: unknown): unknown {
    if (Array.isArray(del)) return del.filter((ett) => typeof ett !== 'string').map(utanText);
    if (typeof del !== 'object' || del === null) return del;
    return Object.fromEntries(Object.entries(del).flatMap(([nyckel, varde]) => {
      const fritt = nyckel === 'extras' || nyckel === UPPGIFTER || (typeof varde === 'string' && !FORMATETS.has(nyckel));
      if (fritt) bort.push(JSON.stringify(varde));
      return fritt ? [] : [[nyckel, utanText(varde)]];
    }));
  }

  const ny = medDokument(fil, (dokument) => {
    const dok = dokument as Dokument;
    // Det som ska vara kvar tas undan först. Resten av texten går genom utanText.
    const leder = new Set(dok.skins.flatMap(({ joints }) => joints));
    const lednamn = dok.nodes.map((nod, nr) => {
      const { name } = nod;
      if (name === undefined || !(leder.has(nr) || arRiggens(name))) return undefined;
      delete nod.name;
      return name;
    });
    const former = dok.meshes.map(({ extras }) => {
      const formnamn = extras?.targetNames;
      if (!Array.isArray(formnamn) || !formnamn.every((namn) => typeof namn === 'string')) return undefined;
      delete extras!.targetNames;
      return formnamn.map((namn, nr) => {
        if (FORMER.has(namn)) return namn;
        bort.push(namn);
        bytta.set(namn, `form-${nr}`);
        return `form-${nr}`;
      });
    });
    const armbagar = dok.skins.map(({ extras }) => {
      const { avatarElbows } = extras ?? {};
      if (extras) delete extras.avatarElbows;
      return koder(avatarElbows);
    });
    const { version: _, extras = {}, ...ovrigt } = dok.asset;
    bort.push(JSON.stringify(Object.values(ovrigt)));
    const riggens = Object.fromEntries(Object.entries(extras).filter(([falt]) => RIGGENS_UPPGIFTER.has(falt)));
    // Blicken hos en docka utan ögonleder. Resten av tabellen munBlick läser ingen.
    const ogon = (extras.munBlick as { drivning?: { ogon?: unknown } } | undefined)?.drivning?.ogon;
    if (ogon !== undefined) riggens.munBlick = { drivning: { ogon } };
    bort.push(JSON.stringify(Object.fromEntries(Object.entries(extras).filter(([falt]) => !Object.hasOwn(riggens, falt)))));

    const { asset: _asset, extensionsUsed = [], extensionsRequired = [], ...resten } = dok;
    const rensat = utanText(resten) as Dokument;
    for (const falt of Object.keys(dok)) delete dok[falt];
    Object.assign(dok, { asset: { version: '2.0', extras: koder(riggens) } }, rensat);
    dok.nodes.forEach((nod, nr) => lednamn[nr] !== undefined && (nod.name = lednamn[nr]));
    dok.meshes.forEach((nat, nr) => former[nr] && (nat.extras = { targetNames: former[nr] }));
    dok.skins.forEach((hud, nr) => armbagar[nr] !== undefined && (hud.extras = { avatarElbows: armbagar[nr] }));
    for (const [falt, alla] of Object.entries({ extensionsUsed, extensionsRequired })) {
      const tillagg = alla.filter((namn) => namn !== UPPGIFTER);
      if (tillagg.length > 0) dok[falt] = tillagg;
    }
  });
  return { fil: ny, namnBort: bort.some(harNamn) };
}

// Måtten och de lätta filerna ---------------------------------------------------------------------------------------------

/**
 * Det som bakar rörelser för dockan, och dess mått. Mottagningen bakar rörelseprovet med den, och jobbet baka-rorelser resten.
 * Kastar när figurmodellen inte kan ställa dockan.
 */
export async function skapaDockbakare(fil: Uint8Array, handprofil: { namn: string; version: number }): Promise<Bakare> {
  // Figurmodellen väljer själv dockans längd: den som filen anger, annars filens egen.
  const { autoCm } = (await loadFigure(forScen(fil, true), { person: true })).about;
  const avtryck = createHash('sha256').update(fil).digest('hex');
  return skapaBakare({ fil, avtryck, lage: 'person', langdCm: Number(autoCm), handprofil });
}

/**
 * De två lätta filerna, för dator och telefon. Är bilderna redan små nog för telefonen är de samma fil. Ett nej om gränserna
 * säger `arForTung`.
 */
export async function lattaVarianter(kalla: Uint8Array): Promise<{ dator: Uint8Array; telefon: Uint8Array }> {
  const { fil: dator, matt } = await lattaDocka(kalla, { lage: 'person' });
  if (matt.storstaBild <= TELEFONBILD) return { dator, telefon: dator };
  return { dator, telefon: (await lattaDocka(kalla, { lage: 'person', bild: TELEFONBILD })).fil };
}

/**
 * Prövar dockan och gör den färdig. Ett nej om filen är ett svar och inget fel. Utan vald handprofil och utan en som passar
 * svarar den `handstorlek`, och då görs inget mer. `personensNamn` är null när ingen verklig person syns.
 */
export async function taEmotDocka(
  { fil, personensNamn, handprofil }: { fil: Uint8Array; personensNamn: string | null; handprofil: Handprofil | null },
): Promise<Mottaget> {
  const prov = provaDockfil(fil);
  if (prov.lage === 'nekad') return prov;
  const ogonMun = prov.brister.includes('ogon-mun');
  const vald = handprofil ?? prov.profil;
  if (vald === null) return { lage: 'handstorlek', narmast: prov.narmast, ogonMun };

  const namngiven = namngeLeder(fil);
  const { fil: kalla, namnBort } = personensNamn === null ? { ...namngiven, namnBort: false } : tvatta(namngiven.fil, personensNamn, namngiven.borta);
  let bakare: Bakare;
  try {
    bakare = await skapaDockbakare(kalla, { namn: vald, version: HANDPROFILER.version });
  } catch {
    return { lage: 'nekad', brist: 'ror-sig-inte' };
  }
  try {
    const latta = await lattaVarianter(kalla);
    return { lage: 'klar', tvattad: kalla === fil ? null : kalla, ...latta, kallhojdMm: prov.kallhojdMm, rad: bakare.rad, bakare, ogonMun, namnBort };
  } catch (fel) {
    // Skelettet och huden är redan prövade. Det som är kvar att falla på är det som ligger i filen, till exempel en trasig bild.
    return { lage: 'nekad', brist: arForTung(fel) ? 'for-tung' : 'olaslig' };
  }
}

/** Så börjar riggens två fel om dockans händer, i baka.ts och kontakt.ts. De har ingen egen klass, så de känns igen på orden. */
const UNDER_FILTEN = /^Handen (?:går|är) under filten /;

/**
 * Bakar rörelserna i ordning och packar dem som filer. Ingen av dem bär ett namn: ledernas kommer ur källan, och resten är talen ur
 * spåret. Mellan två rörelser får annat sin tur, så att ett avbrott märks.
 *
 * null när dockan inte klarar en av dem: en hand går under filten och går inte att lyfta fri. Allt annat kastas, för ett fel i ett
 * spår eller i koden säger inget om dockan.
 */
export async function bakaRorelser(bakare: Bakare, rorelser: readonly Rorelse[], avbryt: AbortSignal): Promise<readonly { fil: Uint8Array; rad: Bakrad }[] | null> {
  const bakade: { fil: Uint8Array; rad: Bakrad }[] = [];
  try {
    for (const rorelse of rorelser) {
      await andas();
      avbryt.throwIfAborted();
      const { bakning, rad } = await bakare.bakad(rorelse);
      bakade.push({ fil: await packaBakning(bakning), rad });
    }
  } catch (fel) {
    if (fel instanceof Error && UNDER_FILTEN.test(fel.message)) return null;
    throw fel;
  }
  return bakade;
}
