// Prövar en scen som kommer utifrån. Varje brist är en mening, och en tom lista betyder godkänt.
//
// Här prövas bara scenens form. Om den får läggas ut (rättigheter, täckning, samtycke) är en egen fråga som kommer senare.
import { filadress, provaBakgrundsvisning } from '@scout/innehall-bakgrunder/kontroll';
import { arPost, id, provaBord, provaPost, provaTillbehor, type Falt, type Prov } from '@scout/innehall-bord/kontroll';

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
