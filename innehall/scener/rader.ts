// Utkastets koder som rader i databasen. Bara för servern, och bara rollen studio skriver. Samma kod ger alltid samma id, så samma
// val ger samma rad och en körning till hittar det som redan finns.
import { createHash } from 'node:crypto';
import { type Las, SakertFel, type Tx } from '@scout/grund-databas';
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import { lasBakgrundsfiler, type NyBakgrund, sparaBakgrund } from '@scout/innehall-bakgrunder/lagring';
import { type Rum, RUMMEN } from '@scout/innehall-bakgrunder/rummen';
import { BORDEN } from '@scout/innehall-bord/filtar';
import type { Bord, Tillbehor } from '@scout/innehall-bord/format';
import { sparaBord, sparaTillbehor } from '@scout/innehall-bord/lagring';
import { MATT } from '@scout/innehall-bord/matt';
import type { Scenutkast } from './format.ts';

export type Startslag = 'bord' | 'tillbehor' | 'bakgrund' | 'bild' | 'telefonbild' | 'rigg' | 'riggfil' | 'dealer' | 'scen' | 'schema'
  | 'rorelse' | 'rorelselista' | 'docka' | 'bakning' | 'film' | 'kortspar' | 'klipp';

/** Ett uuid av version 8, den som är till för egna sätt att räkna. Samma text ger alltid samma id. */
export function idUr(text: string): string {
  const hash = createHash('sha256').update(text).digest('hex');
  const variant = ((Number.parseInt(hash.charAt(16), 16) & 3) | 8).toString(16);
  return [hash.slice(0, 8), hash.slice(8, 12), `8${hash.slice(13, 16)}`, `${variant}${hash.slice(17, 20)}`, hash.slice(20, 32)].join('-');
}

/** Byts texten får allt nya id:n och läggs in en gång till. */
export const fastId = (slag: Startslag, namn: string): string => idUr(`scout/startinnehall/${slag}/${namn}`);

/** Docka i utkastet är Standarddealern, ur startinnehållet. */
export const STANDARDDEALERN = fastId('dealer', 'standard');

// Skon och slasken ----------------------------------------------------------------------------------------------------------

/** Ritade av kod syns de rätt från varje kamera. Det här är spelets. */
const KAMEROR = ['kamera-1'];

const tillbehor = (kod: string, slag: 'sko' | 'slask', id: string, namn: string): { kod: string; rad: Tillbehor } =>
  ({ kod, rad: { id: fastId('tillbehor', id), namn, slag, form: MATT.form } });
/** Koderna i studions utbud. De klara är startinnehållets rader. */
const TILLBEHOR = [
  tillbehor('klar', 'sko', 'sko', 'Sko'), tillbehor('rokig', 'sko', 'sko-rokig', 'Rökig sko'),
  tillbehor('klar', 'slask', 'slask', 'Slask'), tillbehor('rokig', 'slask', 'slask-rokig', 'Rökig slask'),
];
const hittaTillbehor = (slag: 'sko' | 'slask', kod: string): Tillbehor | undefined => TILLBEHOR.find((ett) => ett.kod === kod && ett.rad.slag === slag)?.rad;

const ROKIGA: readonly string[] = TILLBEHOR.filter(({ kod }) => kod === 'rokig').map(({ rad }) => rad.id);
/** Spelarens ritning väljer utseendet på id:t, så den rökiga får sin kod. Alla andra är klara och behåller sitt id. */
export const ritat = <T extends Tillbehor | null>(ett: T): T => (ett && ROKIGA.includes(ett.id) ? { ...ett, id: 'rokig' } : ett);

// Bakgrunden och bordet -----------------------------------------------------------------------------------------------------

/** Den egna färgen skrivs som i studions adress: farg- och sex tecken. */
const EGEN = /^farg-([0-9a-f]{6})$/;

/** En bakgrund utan bild: en av de fasta, eller en egen färg. */
function utanBild(kod: string): NyBakgrund | undefined {
  const [fast, tecken] = [FASTA.find(({ id }) => id === kod), EGEN.exec(kod)?.[1]];
  if (fast) return { ...fast, id: fastId('bakgrund', kod), filer: null };
  return tecken === undefined ? undefined : {
    id: fastId('bakgrund', kod), namn: 'Egen färg', visning: { slag: 'farg', farg: `#${tecken}` }, ursprung: null, filer: null,
  };
}

const hittaRum = (kod: string): Rum | undefined => RUMMEN.find(({ id }) => id === kod);
const hittaBord = (kod: string): Bord | undefined => BORDEN.find(({ id }) => id === kod);

/** Ett rum läggs in med sin bild av startinnehållet, aldrig härifrån. */
async function rumsbrister(db: Las, { id, namn }: Rum): Promise<string[]> {
  const filer = await lasBakgrundsfiler(db, fastId('bakgrund', id));
  if (!filer) return [`Rummet ${namn} är inte inlagt än.`];
  const borta = filer.bild === null || filer.bild === 'borttagen' || filer.telefonbild === 'borttagen';
  return borta ? [`Bilden till rummet ${namn} är borta.`] : [];
}

// Utkastet ------------------------------------------------------------------------------------------------------------------

/** Det som hindrar att valen blir rader, i ord. Skriver inget. */
export async function valbrister(db: Las, { bakgrund, bord, sko, slask }: Scenutkast): Promise<string[]> {
  const rum = hittaRum(bakgrund);
  return [
    ...(rum ? await rumsbrister(db, rum) : utanBild(bakgrund) ? [] : ['Bakgrunden går inte att välja längre.']),
    ...(hittaBord(bord) ? [] : ['Bordet går inte att välja längre.']),
    ...(hittaTillbehor('sko', sko) ? [] : ['Skon går inte att välja längre.']),
    ...(hittaTillbehor('slask', slask) ? [] : ['Slasken går inte att välja längre.']),
  ];
}

/**
 * Sparar valen och svarar med radernas id:n. Kräver att `valbrister` är tom. `bordsfil` är bordets 3D-fil, och varje fil ger bordet
 * ett eget id. Utan fil är det startinnehållets bord.
 *
 * Har en rad redan id:t med annat innehåll blir svaret inaktuell. En fil som tas bort i samma stund ger FilFel saknas.
 */
export async function sparaVal(tx: Tx, utkast: Scenutkast, bordsfil: string | null): Promise<{ bord: string; bakgrund: string; sko: string; slask: string }> {
  const [bordet, sko, slask] = [hittaBord(utkast.bord), hittaTillbehor('sko', utkast.sko), hittaTillbehor('slask', utkast.slask)];
  const [rum, bakgrunden] = [hittaRum(utkast.bakgrund), utanBild(utkast.bakgrund)];
  const bakgrund = rum ? fastId('bakgrund', rum.id) : bakgrunden?.id;
  if (!bordet || !sko || !slask || bakgrund === undefined) throw new SakertFel('ogiltigt', 422);
  const bord = fastId('bord', bordsfil === null ? bordet.id : `${bordet.id}/${bordsfil}`);
  await sparaBord(tx, { ...bordet, id: bord }, { fil: bordsfil });
  if (!rum && bakgrunden) await sparaBakgrund(tx, bakgrunden);
  for (const ett of [sko, slask]) await sparaTillbehor(tx, ett, { kameror: KAMEROR });
  return { bord, bakgrund, sko: sko.id, slask: slask.id };
}
