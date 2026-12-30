// Prövar en scen som kommer utifrån. Varje brist är en mening, och en tom lista betyder godkänt.
//
// provaBordsscen prövar bara scenens form. Om en låst scen får läggas ut avgör provaScen, ur det som lasScenunderlag har läst.
import type { Scenprov, Tider } from '@scout/grund-publicering';
import { filadress, provaBakgrundsvisning } from '@scout/innehall-bakgrunder/kontroll';
import { arPost, id, provaBord, provaPost, provaTillbehor, type Falt, type Prov } from '@scout/innehall-bord/kontroll';
import type { Dealerslag, Scenunderlag } from './format.ts';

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

/** En docka och en film går att visa, men täckningen i deras rörelser och klipp prövas inte än. Därför nekas de. */
const INTE_AN: Readonly<Record<Dealerslag, readonly string[]>> = {
  docka: ['En scen med en docka går inte att lägga ut än.'],
  film: ['En scen med en filmad dealer går inte att lägga ut än.'],
  stillbild: [],
};

/** Allt som hindrar att scenen läggs ut. En tom lista betyder att den är klar. */
export function scenbrister({ slag, scen, raderade, privata }: Scenunderlag): readonly string[] {
  return [
    ...INTE_AN[slag],
    ...raderade.map((del) => `Filen till ${del} är borta.`),
    ...privata.map((del) => `Filen till ${del} ligger inte där spelaren kan hämta den.`),
    ...provaBordsscen(scen),
  ];
}

/**
 * Får scenen läggas ut? Svaret är beviset som publiceraVersion tar, och bristerna. Slaget och formerna kommer ur underlaget,
 * aldrig ur en begäran. `krav` gäller dealerns rörelser. En stillbild har inga, så där läses det inte.
 */
export function provaScen(
  underlag: Scenunderlag,
  _krav: { handlingar: readonly string[]; tider: Tider },
): Scenprov & { readonly brister: readonly string[] } {
  const { sceneId, version: sceneVersion, slag: dealer, rattighet, bordsform, valtBordsform } = underlag;
  const brister = scenbrister(underlag);
  return { sceneId, sceneVersion, godkand: brister.length === 0, rattighet, dealer, bordsform, valtBordsform, brister };
}
