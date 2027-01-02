// Prövar en scen som kommer utifrån. Varje brist är en mening, och en tom lista betyder godkänt.
//
// provaBordsscen och provaSpelscen prövar bara scenens form. Om en låst scen får läggas ut avgör provaScen, ur det som
// lasScenunderlag har läst. Får läsas av webbläsaren, så här läses aldrig lagring.ts.
import type { Scenprov, Tider } from '@scout/grund-publicering';
import { filadress, provaBakgrundsvisning } from '@scout/innehall-bakgrunder/kontroll';
import { arPost, id, provaBord, provaPost, provaTillbehor, text, type Falt, type Prov } from '@scout/innehall-bord/kontroll';
import type { Kortbrist, Uppgift } from '@scout/innehall-rorelsescheman/format';
import { arStamning, saknas } from '@scout/innehall-rorelsescheman/kontroll';
import type { Dealerslag, Dockrorelse, Scenunderlag, Scenutkast } from './format.ts';

/** Högsta heltalet i databasens kolumn för versionen. */
const HOGSTA_VERSION = 2_147_483_647;

const version: Prov = (v) =>
  Number.isInteger(v) && (v as number) >= 1 && (v as number) <= HOGSTA_VERSION ? null : 'ska vara ett heltal från 1';
const ellerNull = (prov: Prov): Prov => (v) => (v === null ? null : prov(v));

const SCEN: Falt = {
  sceneId: ['id', id],
  version: ['versionen', version],
  mattversion: ['versionen av måtten', id],
  platsversion: ['versionen av kortens platser', id],
  stillbild: ['stillbilden', ellerNull(filadress)],
};

// Slaget är redan prövat när fälten väljs.
const SLAG = ['slaget', () => null] as const;
const DEALER: Readonly<Record<string, Falt>> = {
  docka: {
    slag: SLAG, docka: ['dockans id', id], version: ['dockans version', version],
    riggversion: ['riggens version', id], fil: ['dockans fil', filadress],
  },
  film: { slag: SLAG, filmdealer: ['filmdealerns id', id], version: ['filmdealerns version', version] },
  stillbild: { slag: SLAG },
};

function provaDealer(v: unknown): readonly string[] {
  if (!arPost(v)) return provaPost(v, 'Dealern', {});
  const falt = typeof v.slag === 'string' && Object.hasOwn(DEALER, v.slag) ? DEALER[v.slag] : undefined;
  return falt ? provaPost(v, 'Dealern', falt) : ['Dealern: slaget ska vara docka, film eller stillbild.'];
}

/** Ett tillbehör på sin plats: rätt slag, och samma form som bordet när formen spelar roll för korten. */
function provaPlats(v: unknown, slag: 'sko' | 'slask' | 'stol', vad: string, bordsform: unknown): readonly string[] {
  if (!arPost(v)) return provaPost(v, vad, {});
  const brister = [...provaTillbehor(v)];
  if (brister.length > 0) return brister;
  if (v.slag !== slag) brister.push(`${vad}: ett tillbehör av fel slag ligger på den platsen.`);
  if (bordsform !== undefined && v.form !== bordsform) brister.push(`${vad} passar inte bordet: de har olika form.`);
  return brister;
}

export function provaBordsscen(v: unknown): readonly string[] {
  if (!arPost(v)) return provaPost(v, 'Scenen', {});
  const { dealer, bord, bakgrund, sko, slask, stol, ...resten } = v;
  const bordsbrister = provaBord(bord);
  // Är bordet trasigt sägs det en gång, inte en gång till för varje tillbehör.
  const form = bordsbrister.length === 0 && arPost(bord) ? bord.form : undefined;
  return [
    ...provaPost(resten, 'Scenen', SCEN),
    ...provaDealer(dealer),
    ...bordsbrister,
    ...provaBakgrundsvisning(bakgrund),
    ...provaPlats(sko, 'sko', 'Skon', form),
    ...provaPlats(slask, 'slask', 'Slasken', form),
    ...(stol === null ? [] : provaPlats(stol, 'stol', 'Stolen', undefined)),
  ];
}

const FILER: Falt = { bord: ['bordets 3D-fil', ellerNull(filadress)], dockaTelefon: ['dockan för telefon', ellerNull(filadress)] };

const nagotAv = (...ord: readonly string[]): Prov => (v) => (ord.includes(v as string) ? null : `ska vara ${ord.join(' eller ')}`);
const jaEllerNej: Prov = (v) => (typeof v === 'boolean' ? null : 'ska vara ja eller nej');
/** Ett nummer inom scenen, i stället för något som inte ska nå spelaren. */
const nummer: Prov = (v) => (typeof v === 'string' && /^[1-9]\d{0,3}$/.test(v) ? null : 'ska vara ett nummer från 1 till 9999');
/** Bortvald är inget svar här: en sådan rad spelas aldrig och ska inte nå spelaren. Slutordet och stämningen är aldrig fri text. */
const RORELSE: Falt = {
  handling: ['handlingen', text(80)],
  kravs: ['kravet', jaEllerNej],
  rutor: ['antalet rutor', version],
  val: ['valet', nagotAv('forval', 'variant')],
  hurOfta: ['hur ofta', ellerNull(nagotAv('sallan', 'ibland', 'ofta'))],
  slutord: ['slutordet', ellerNull(nummer)],
  stamning: ['stämningen', ellerNull((v) => (arStamning(v) ? null : 'ska vara en av spelets stämningar'))],
  styrs: ['styrningen', jaEllerNej],
  fil: ['filen', filadress],
};
/** Versionen är ett nummer inom scenen. Rörelsens egen, som räknas ur innehållet, ska aldrig nå spelaren. */
const ANKARE: Falt = {
  namn: ['namnet', text(40)],
  version: ['versionen', nummer],
};
/** Ett mål har bara de fält som gäller handlingen. */
const valfritt = (prov: Prov): Prov => (v) => (v === undefined ? null : prov(v));
const hogst = (tal: number): Prov => (v) => (version(v) === null && (v as number) <= tal ? null : `ska vara ett heltal från 1 till ${tal}`);
const MAL: Falt = {
  plats: ['platsen', valfritt(hogst(7))],
  hand: ['handen', valfritt(hogst(4))],
  franHand: ['handen som kortet tas från', valfritt(hogst(3))],
  kort: ['kortets nummer', valfritt(version)],
  riktning: ['riktningen', valfritt(nagotAv('ut', 'in'))],
};

function provaRorelse(v: unknown, vad: string): readonly string[] {
  if (!arPost(v)) return provaPost(v, vad, {});
  const { mal, fran, till, ...resten } = v;
  return [
    ...provaPost(resten, vad, RORELSE), ...provaPost(mal, `${vad}, målet`, MAL),
    ...provaPost(fran, `${vad}, början`, ANKARE), ...provaPost(till, `${vad}, slutet`, ANKARE),
  ];
}

/** Scenen som spelarens bord ritar den: scenens form, filerna och rörelserna. Nekar okända fält på varje nivå. */
export function provaSpelscen(v: unknown): readonly string[] {
  if (!arPost(v)) return provaPost(v, 'Scenen', {});
  const { filer, rorelser, ...scen } = v;
  const harDocka = arPost(scen.dealer) && scen.dealer.slag === 'docka';
  return [
    ...provaBordsscen(scen),
    ...provaPost(filer, 'Filerna', FILER),
    ...(Array.isArray(rorelser) ? rorelser.flatMap((en, nr) => provaRorelse(en, `Rörelse ${nr + 1}`)) : ['Rörelserna saknas eller har fel form.']),
    ...(harDocka || !Array.isArray(rorelser) || rorelser.length === 0 ? [] : ['Scenen: bara en docka har rörelser.']),
  ];
}

const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
/** Studions två slag, eller en filmdealers id. Om dealern finns och går att välja avgör lagringen. */
const dealerkod: Prov = (v) => (v === 'docka' || v === 'film' || (typeof v === 'string' && UUID.test(v)) ? null : 'ska vara docka, film eller en filmdealers id');
const UTKAST: Readonly<Record<keyof Scenutkast, Falt[string]>> = {
  dealer: ['dealern', dealerkod], bakgrund: ['bakgrunden', id], bord: ['bordet', id], sko: ['skon', id], slask: ['slasken', id],
};

/** Valen i steg 4 som de sparas: exakt fem koder. Om en kod finns i utbudet prövas inte, för utbudet hör till studion. */
export const provaUtkast = (v: unknown): readonly string[] => provaPost(v, 'Utkastet', UTKAST);

/** `en` när det är en rörelse, annars `flera`, där % är antalet. Tomt när det inte är någon. */
const rorelsebrist = (antal: number, en: string, flera: string): readonly string[] =>
  antal === 0 ? [] : [antal === 1 ? en : flera.replace('%', String(antal))];

/** Dockan ska vara godkänd, och allt som kan spelas ska vara bakat och nå spelaren. Saknas uppgifterna om dockan nekas den. */
function dockbrister({ docka }: Scenunderlag): readonly string[] {
  const rorelser = docka?.rorelser ?? [];
  const antal = (lage: Dockrorelse['lage']): number => rorelser.filter((rorelse) => rorelse.lage === lage).length;
  return [
    ...(docka?.godkand === true ? [] : ['Dockan är inte godkänd.']),
    ...(rorelser.length > 0 ? [] : ['Dockan har inga rörelser.']),
    ...rorelsebrist(antal('obakad'), 'En rörelse är inte gjord för dockan än.', '% rörelser är inte gjorda för dockan än.'),
    ...rorelsebrist(antal('borta'), 'Filen till en rörelse är borta.', 'Filerna till % rörelser är borta.'),
    ...rorelsebrist(
      antal('privat'), 'Filen till en rörelse ligger inte där spelaren kan hämta den.',
      'Filerna till % rörelser ligger inte där spelaren kan hämta dem.',
    ),
  ];
}

/** Det som hindrar att en scen med en filmdealer läggs ut. */
export const FILMBRIST = 'En scen med en filmad dealer går inte att lägga ut än.';

/** Det som gäller dealerns slag. Filmens klipp prövas när scenen låses, av `frysFilm`. */
const DEALERBRISTER: Readonly<Record<Dealerslag, (underlag: Scenunderlag) => readonly string[]>> = {
  docka: dockbrister,
  film: () => [],
  stillbild: () => [],
};

/**
 * Det som är fel i själva versionen. En tom lista betyder att den är hel. Den som låser en scen prövar den så här, också en
 * version som inte är den senaste.
 */
export function scenbrister(underlag: Scenunderlag): readonly string[] {
  return [
    ...DEALERBRISTER[underlag.slag](underlag),
    ...underlag.raderade.map((del) => `Filen till ${del} är borta.`),
    ...underlag.privata.map((del) => `Filen till ${del} ligger inte där spelaren kan hämta den.`),
    ...provaBordsscen(underlag.scen),
  ];
}

/** Uppgiften i ord, till exempel "ge kort 5 till plats 2". Hand 1 sägs inte: den har varje plats. */
function iOrd({ handling, mal: { plats, hand = 1, franHand, kort, riktning } }: Uppgift): string {
  const vad = handling.replaceAll('-', ' ');
  const handen = [...(hand > 1 ? [`hand ${hand}`] : []), ...(franHand ? [`från hand ${franHand}`] : [])];
  if (handling === 'ge-kort' && kort) return [`${vad} ${kort} till ${plats ? `plats ${plats}` : 'dealern'}`, ...handen].join(', ');
  return [vad, ...(plats ? [`plats ${plats}`] : []), ...handen, ...(kort ? [`kort ${kort}`] : []), ...(riktning ? [riktning] : [])].join(', ');
}

/** Början och slutet på meningen om ett kort på kartan. Mellan dem står kortet, eller hur många de är. */
const KORTMENING: Readonly<Record<Kortbrist['slag'], readonly [fore: string, efter: string]>> = {
  'utan-klipp': ['Inget klipp är valt på', 'Välj ett förval på kartan.'],
  'utan-forval': ['Det finns varianter men inget förval på', 'Välj ett förval på kartan.'],
  'gar-inte-hem': ['Handen kommer inte från vilan och tillbaka på', 'Välj ett annat förval på kartan.'],
  'for-langt': ['Ett klipp är för långt på', 'Välj ett kortare på kartan.'],
};

/** Kortet i ord, med vägen när bristen bara gäller den: samma ankare som i kartans läsbara rad. */
const kortetIOrd = ({ uppgift, vag }: Kortbrist): string => `${iOrd(uppgift)}${vag ? `, från ${vag.fran} till ${vag.till}` : ''}`;

/** Det som är fel på dealerns egna kort, en mening per fel och handling, aldrig med ett id. */
export function kortbrister(brister: readonly Kortbrist[]): readonly string[] {
  return [...Map.groupBy(brister, ({ slag, uppgift }) => `${slag} ${uppgift.handling}`).values()].map((lika) => {
    const [fore, efter] = KORTMENING[lika[0]!.slag];
    const [forst, ...fler] = [...new Set(lika.map(kortetIOrd))];
    return `${fore} ${fler.length === 0 ? `kortet ${forst}` : `${fler.length + 1} kort: ${forst}, och ${fler.length} till`}. ${efter}`;
  });
}

/** Frivilliga kort utan klipp, med samma mening. De stoppar inget: bordet klarar sig utan dem. */
export const tommaKort = (tomma: readonly Uppgift[]): readonly string[] => kortbrister(tomma.map((uppgift) => ({ slag: 'utan-klipp', uppgift })));

/**
 * Luckorna i det som dockan kan spela, en mening per handling. Handlingen prövas mot varje plats och kort som den har i
 * underlagets uppgifter. Har den inga räcker en rörelse med namnet.
 */
function tackningsbrister(docka: Scenunderlag['docka'], handlingar: readonly string[]): readonly string[] {
  const klara = docka?.rorelser.filter(({ lage }) => lage === 'klar') ?? [];
  return [...new Set(handlingar)].flatMap((handling) => {
    const ska = docka?.uppgifter.filter((uppgift) => uppgift.handling === handling) ?? [];
    if (ska.length === 0) return klara.some((rorelse) => rorelse.handling === handling) ? [] : [`Dockan saknar en rörelse: ${iOrd({ handling, mal: {} })}.`];
    const [forst, ...fler] = saknas(klara, ska);
    if (!forst) return [];
    return [fler.length === 0 ? `Dockan saknar en rörelse: ${iOrd(forst)}.` : `Dockan saknar ${fler.length + 1} rörelser: ${iOrd(forst)}, och ${fler.length} till.`];
  });
}

/**
 * Får scenen läggas ut? Svaret är beviset som publiceraVersion tar, och bristerna. Slaget och formerna kommer ur underlaget,
 * aldrig ur en begäran. En version som har fått en nyare nekas, så att den som väntade på dealerns lås väljer om.
 *
 * `krav.handlingar` är det som dockan måste kunna, till varje plats och kort. En stillbild har inga rörelser, så där läses det
 * inte. En lucka nekar bara att scenen läggs ut. Den ändrar aldrig vilka kort som delas. En film går att låsa och visa, men
 * täckningen i klippen prövas inte än, så den går aldrig att lägga ut.
 *
 * `krav.tider` läses inte. En yta prövar scenen som rollen webb, och den får inte läsa hur fort en rörelses rutor går. Tiderna
 * prövas i stället när schemat låses, av rollen studio.
 */
export function provaScen(
  underlag: Scenunderlag,
  krav: { handlingar: readonly string[]; tider: Tider },
): Scenprov & { readonly brister: readonly string[] } {
  const { sceneId, version: sceneVersion, slag: dealer, rattighet, bordsform, valtBordsform, docka, nyare } = underlag;
  const brister = [
    ...(dealer === 'film' ? ['En scen med en filmad dealer går inte att lägga ut än.'] : []),
    ...scenbrister(underlag),
    ...(dealer === 'docka' ? tackningsbrister(docka, krav.handlingar) : []),
    ...(nyare === null ? [] : ['Scenen har fått en nyare version. Välj den igen.']),
  ];
  return { sceneId, sceneVersion, godkand: brister.length === 0, rattighet, dealer, bordsform, valtBordsform, brister };
}
