// Prövar en scen som kommer utifrån. Varje brist är en mening, och en tom lista betyder godkänt.
//
// provaBordsscen prövar bara scenens form. Om en låst scen får läggas ut avgör provaScen, ur det som lasScenunderlag har läst.
import type { Scenprov, Tider } from '@scout/grund-publicering';
import { filadress, provaBakgrundsvisning } from '@scout/innehall-bakgrunder/kontroll';
import { arPost, id, provaBord, provaPost, provaTillbehor, type Falt, type Prov } from '@scout/innehall-bord/kontroll';
import type { Dealerslag, Dockrorelse, Scenunderlag } from './format.ts';

/** Högsta heltalet i databasens kolumn för versionen. */
const HOGSTA_VERSION = 2_147_483_647;

const version: Prov = (v) =>
  Number.isInteger(v) && (v as number) >= 1 && (v as number) <= HOGSTA_VERSION ? null : 'ska vara ett heltal från 1';

const SCEN: Falt = {
  sceneId: ['id', id],
  version: ['versionen', version],
  mattversion: ['versionen av måtten', id],
  platsversion: ['versionen av kortens platser', id],
  stillbild: ['stillbilden', (v) => (v === null ? null : filadress(v))],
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

/** Det som gäller dealerns slag. En film går att visa, men täckningen i klippen prövas inte än, så den nekas alltid. */
const DEALERBRISTER: Readonly<Record<Dealerslag, (underlag: Scenunderlag) => readonly string[]>> = {
  docka: dockbrister,
  film: () => ['En scen med en filmad dealer går inte att lägga ut än.'],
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

/**
 * Får scenen läggas ut? Svaret är beviset som publiceraVersion tar, och bristerna. Slaget och formerna kommer ur underlaget,
 * aldrig ur en begäran. En version som har fått en nyare nekas, så att den som väntade på dealerns lås väljer om.
 *
 * `krav.handlingar` är det som dockan måste kunna. En stillbild har inga rörelser, så där läses det inte. `krav.tider` läses
 * inte än: det kommer med täckningen per plats och hand.
 */
export function provaScen(
  underlag: Scenunderlag,
  krav: { handlingar: readonly string[]; tider: Tider },
): Scenprov & { readonly brister: readonly string[] } {
  const { sceneId, version: sceneVersion, slag: dealer, rattighet, bordsform, valtBordsform, docka, nyare } = underlag;
  const klara = new Set(docka?.rorelser.filter(({ lage }) => lage === 'klar').map(({ handling }) => handling));
  const saknade = dealer === 'docka' ? [...new Set(krav.handlingar)].filter((handling) => !klara.has(handling)) : [];
  const brister = [
    ...scenbrister(underlag),
    ...saknade.map((handling) => `Dockan saknar en rörelse: ${handling.replaceAll('-', ' ')}.`),
    ...(nyare === null ? [] : ['Scenen har fått en nyare version. Välj den igen.']),
  ];
  return { sceneId, sceneVersion, godkand: brister.length === 0, rattighet, dealer, bordsform, valtBordsform, brister };
}
