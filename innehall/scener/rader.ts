// Utkastets koder som rader i databasen. Bara för servern, och bara rollen studio skriver. Samma kod ger alltid samma id, så samma
// val ger samma rad och en körning till hittar det som redan finns.
import { createHash } from 'node:crypto';
import { type Las, SakertFel, type Tx } from '@scout/grund-databas';
import { FASTA } from '@scout/innehall-bakgrunder/fasta';
import { lasBakgrundsfiler, type NyBakgrund, sparaBakgrund } from '@scout/innehall-bakgrunder/lagring';
import { type Rum, RUMMEN } from '@scout/innehall-bakgrunder/rummen';
import { BORDEN } from '@scout/innehall-bord/filtar';
import type { Bord, Tillbehor } from '@scout/innehall-bord/format';
import { lasSparatBord, sparaBord, sparaTillbehor } from '@scout/innehall-bord/lagring';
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

/** En sparad rad ändras aldrig. Den fasta bakgrund som har fått ett nytt innehåll sparas därför under ett nytt namn, med samma kod. */
const OMGJORDA: ReadonlyMap<string, string> = new Map([['gron', 'gron-2']]);
/** Radens id för en bakgrund, räknat på koden för en av de fasta, ett rum eller en egen färg. Enda stället som räknar det. */
export const bakgrundsId = (kod: string): string => fastId('bakgrund', OMGJORDA.get(kod) ?? kod);

/** Id:t på bordet `kod` med den 3D-filen. En ny fil ger alltså en ny rad, och ett bord i en låst scen byter aldrig fil. */
export const bordMedFil = (kod: string, fil: string): string => fastId('bord', `${kod}/${fil}`);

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
export const EGEN_FARG = 'Egen färg';
/** En rad ur biblioteket har sitt eget id som kod. */
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

/** En bakgrund utan bild: en av de fasta, eller en egen färg. */
function utanBild(kod: string): NyBakgrund | undefined {
  const [fast, tecken] = [FASTA.find(({ id }) => id === kod), EGEN.exec(kod)?.[1]];
  if (fast) return { ...fast, id: bakgrundsId(kod), filer: null };
  return tecken === undefined ? undefined : {
    id: bakgrundsId(kod), namn: EGEN_FARG, visning: { slag: 'farg', farg: `#${tecken}` }, ursprung: null, filer: null,
  };
}

const hittaRum = (kod: string): Rum | undefined => RUMMEN.find(({ id }) => id === kod);
const hittaBord = (kod: string): Bord | undefined => BORDEN.find(({ id }) => id === kod);

/** Ett rum läggs in med sin bild av startinnehållet, aldrig härifrån. */
async function rumsbrister(db: Las, { id, namn }: Rum): Promise<string[]> {
  const filer = await lasBakgrundsfiler(db, bakgrundsId(id));
  if (!filer) return [`Rummet ${namn} är inte inlagt än.`];
  const borta = filer.bild === null || filer.bild === 'borttagen' || filer.telefonbild === 'borttagen';
  return borta ? [`Bilden till rummet ${namn} är borta.`] : [];
}

async function bakgrundsbrister(db: Las, kod: string): Promise<string[]> {
  const rum = hittaRum(kod);
  if (rum) return rumsbrister(db, rum);
  if (utanBild(kod)) return [];
  const egen = UUID.test(kod) ? await lasBakgrundsfiler(db, kod) : null;
  // En rad utan bild är en färg eller studion. De väljs med sina egna koder.
  if (!egen || egen.bild === null) return ['Bakgrunden går inte att välja längre.'];
  if (egen.bild === 'borttagen' || egen.telefonbild === 'borttagen') return [`Bilden till bakgrunden ${egen.namn} är borta.`];
  return egen.saknarLicens ? [`Bakgrunden ${egen.namn} saknar licens. Lägg till den i biblioteket.`] : [];
}

async function bordsbrister(db: Las, kod: string): Promise<string[]> {
  if (hittaBord(kod)) return [];
  const eget = UUID.test(kod) ? await lasSparatBord(db, kod) : null;
  if (!eget) return ['Bordet går inte att välja längre.'];
  return eget.fil === 'borttagen' ? [`Filen till bordet ${eget.bord.namn} är borta.`] : [];
}

// Utkastet ------------------------------------------------------------------------------------------------------------------

/** Det som hindrar att valen blir rader, i ord. Skriver inget. */
export async function valbrister(db: Las, { bakgrund, bord, sko, slask }: Scenutkast): Promise<string[]> {
  return [
    ...(await bakgrundsbrister(db, bakgrund)),
    ...(await bordsbrister(db, bord)),
    ...(hittaTillbehor('sko', sko) ? [] : ['Skon går inte att välja längre.']),
    ...(hittaTillbehor('slask', slask) ? [] : ['Slasken går inte att välja längre.']),
  ];
}

/** Bakgrundens rad. De fasta och en egen färg skrivs här. Ett rum och en rad ur biblioteket finns redan. */
async function taBakgrunden(tx: Tx, kod: string): Promise<string> {
  const rum = hittaRum(kod);
  if (rum) return bakgrundsId(rum.id);
  const fast = utanBild(kod);
  if (fast) await sparaBakgrund(tx, fast);
  else if (!(await lasBakgrundsfiler(tx, kod))) throw new SakertFel('ogiltigt', 422);
  return fast?.id ?? kod;
}

/**
 * Bordets rad. Ett eget bord med egen fil används som det är, och det gör också ett utan när det inte finns någon gemensam fil. Annars
 * får bordet den gemensamma, på en rad med ett uträknat id.
 */
async function taBordet(tx: Tx, kod: string, bordsfil: string | null): Promise<string> {
  const fast = hittaBord(kod);
  const eget = fast ? null : await lasSparatBord(tx, kod);
  const bord = fast ?? eget?.bord;
  if (!bord) throw new SakertFel('ogiltigt', 422);
  if (eget && (eget.fil !== null || bordsfil === null)) return bord.id;
  const id = bordsfil === null ? fastId('bord', bord.id) : bordMedFil(bord.id, bordsfil);
  await sparaBord(tx, { ...bord, id }, { fil: bordsfil });
  // Raderingen av en person kan ha bytt det egna bordets namn mellan läsningen och raden här. Kopian hade då burit namnet kvar.
  // Härifrån väntar raderingen på den här transaktionen, och ser sedan kopian.
  if (eget && (await lasSparatBord(tx, kod))?.bord.namn !== bord.namn) throw new SakertFel('inaktuell', 409);
  return id;
}

/**
 * Sparar valen och svarar med radernas id:n. Kräver att `valbrister` är tom. `bordsfil` är den gemensamma 3D-filen, och varje fil
 * ger bordet ett eget id. Utan fil är det startinnehållets bord.
 *
 * Har en rad redan id:t med annat innehåll blir svaret inaktuell. En fil som tas bort i samma stund ger FilFel saknas.
 */
export async function sparaVal(tx: Tx, utkast: Scenutkast, bordsfil: string | null): Promise<{ bord: string; bakgrund: string; sko: string; slask: string }> {
  const [sko, slask] = [hittaTillbehor('sko', utkast.sko), hittaTillbehor('slask', utkast.slask)];
  if (!sko || !slask) throw new SakertFel('ogiltigt', 422);
  const bord = await taBordet(tx, utkast.bord, bordsfil);
  const bakgrund = await taBakgrunden(tx, utkast.bakgrund);
  for (const ett of [sko, slask]) await sparaTillbehor(tx, ett, { kameror: KAMEROR });
  return { bord, bakgrund, sko: sko.id, slask: slask.id };
}
