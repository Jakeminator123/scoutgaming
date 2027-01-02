// Dockan ur en mapp utanför repot: den lätta 3D-filen, en bakad fil per rörelse och uppgifterna om dem. Hela mappen prövas
// innan något skrivs. Sedan kommer filerna, rörelserna med schemat, och sist dockan med sin bakning.
//
// Meningarna nämner aldrig ett filnamn eller en sökväg. Ett filnamn är inte vårt eget och kan bära vad som helst.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { type Databaspool, type Las, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { type BlobKlient, FilFel, registreraFil } from '@scout/grund-filer';
import { MATT } from '@scout/innehall-bord/matt';
import { dockanKlar, godkannDockversion, sparaBakning, sparaDockversion } from '@scout/innehall-dockor/lagring';
import { type Dockmapp, lasMappfil, MAPPFIL } from '@scout/innehall-dockor/mapp';
import { taDealerlas } from '@scout/innehall-personer/lagring';
import { type Bakhuvud, lasBakning } from '@scout/innehall-rigg/bakfil';
import { sparaPaketlistan, sparaRorelse } from '@scout/innehall-rorelser/lagring';
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { BORDETS_TIDER, FORSTA_RADERNA } from '@scout/innehall-rorelsescheman/blackjack/standard-1';
import type { Schemarad } from '@scout/innehall-rorelsescheman/format';
import { frysSchema, schematFinns } from '@scout/innehall-rorelsescheman/lagring';
import { LISTANS_FIL, rorelseId } from '../provets-rorelser.ts';
import { RIGG } from './dealern.ts';
import { DOCKAN, SCHEMAT } from './dockscener.ts';
import { avtryck, InteILagret, type Lagerfil, skrivFil, tillLagerfil } from './lagret.ts';
import { sparaMedRad, Stopp } from './rad.ts';

export { LISTANS_FIL, PROVETS_RADER } from '../provets-rorelser.ts';

/** En rad i schemat med sin bakade fil. `handbyte` står bara i filens huvud. */
type Bakad = { readonly rad: Schemarad; readonly id: string; readonly handbyte: number | null; readonly fil: Lagerfil };
export type Dockfiler = { readonly docka: Lagerfil; readonly uppgifter: Dockmapp; readonly bakade: readonly Bakad[] };

const KLAR = { dealerId: DOCKAN.id, version: DOCKAN.version, bakning: DOCKAN.bakning } as const;

// Mappen ---------------------------------------------------------------------------------------------------------------

/** Rörelsens namn i databasen och i meningarna, till exempel "Ge kort, plats 4, hand 1, kort 2, A2.3 till A2.3". */
function namnet({ handling, mal: { plats, hand, franHand, kort, riktning }, fran, till }: Schemarad): string {
  const vad = handling.replaceAll('-', ' ');
  const mal = [plats && `plats ${plats}`, hand && `hand ${hand}`, franHand && `från hand ${franHand}`, kort && `kort ${kort}`, riktning].filter(Boolean);
  return [vad.charAt(0).toUpperCase() + vad.slice(1), ...mal, `${fran.namn} till ${till.namn}`].join(', ');
}

/** Källans rutor. En extra ruta har en tid med decimaler. Noll när tiderna inte är varje ruta från 0 till den sista. */
function kallrutor({ tider }: Bakhuvud): number {
  const hela = tider.filter(Number.isInteger).length;
  return tider[0] === 0 && tider.at(-1) === hela - 1 ? hela : 0;
}

type Kant = Pick<Bakhuvud, 'handling' | 'riktning' | 'fran' | 'till'> & { readonly [falt in 'plats' | 'hand' | 'kort']: number | null };
/** Det som en bakad fil och dess rad i schemat ska ha lika. */
const nyckeln = ({ handling, plats, hand, kort, riktning, fran, till }: Kant, rutor: number): string =>
  JSON.stringify([handling, plats, hand, kort, riktning, fran.namn, fran.version, till.namn, till.version, rutor]);
const radensNyckel = ({ handling, mal, fran, till, rutor }: Schemarad): string =>
  nyckeln({ plats: null, hand: null, kort: null, riktning: null, ...mal, handling, fran, till }, rutor);

/** GLB 2.0 med hela sin längd. Att det är rätt docka syns bara för den som tittar på den. */
function arHelGlb(fil: Buffer): boolean {
  return fil.length > 12 && fil.toString('latin1', 0, 4) === 'glTF' && fil.readUInt32LE(4) === 2 && fil.readUInt32LE(8) === fil.length;
}

/** Läser och prövar hela mappen mot dockans första rader. Varje fel är ett stopp, och här är inget skrivet än. */
export async function lasDockfiler(mapp: string): Promise<Dockfiler> {
  const namnen = await readdir(mapp).catch(() => {
    throw new Stopp('Mappen efter --docka finns inte eller går inte att läsa.');
  });
  const med = (slut: string): string[] => namnen.filter((namn) => namn.toLowerCase().endsWith(slut)).sort();
  const las = (namn: string): Promise<Buffer> => readFile(join(mapp, namn)).catch(() => {
    throw new Stopp('En fil i mappen med dockan går inte att läsa.');
  });

  const uppgifter = namnen.includes(MAPPFIL) ? lasMappfil((await las(MAPPFIL)).toString('utf8')) : null;
  if (!uppgifter) throw new Stopp('Mappen saknar uppgifterna om dockan, eller så har de fel form. Gör om mappen.');
  if (uppgifter.basdocka !== KVITTO.basdocka) throw new Stopp('Mappen är gjord med en annan docka än den som rörelserna hör till.');
  const [glb, ...fler] = med('.glb');
  if (glb === undefined || fler.length > 0) throw new Stopp('Mappen med dockan ska ha precis en 3D-fil.');
  const dockan = await las(glb);
  if (!arHelGlb(dockan)) throw new Stopp('3D-filen i mappen med dockan är trasig.');

  const kvar = new Map<string, { readonly innehall: Buffer; readonly huvud: Bakhuvud }>();
  for (const namn of med('.bakad')) {
    const innehall = await las(namn);
    const { huvud } = await lasBakning(innehall).catch(() => {
      throw new Stopp('En bakad fil i mappen med dockan är trasig.');
    });
    const ratt = huvud.docka === uppgifter.basdocka && huvud.lage === 'docka' && huvud.kodversion === uppgifter.rad.code_version
      && huvud.bilderPerSekund === LISTA.bilderPerSekund;
    if (!ratt) throw new Stopp('En bakad fil hör inte till dockan i mappen: basdockan, takten eller kodens version är en annan.');
    const nyckel = nyckeln(huvud, kallrutor(huvud));
    if (kvar.has(nyckel)) throw new Stopp('Två bakade filer i mappen med dockan är samma rörelse.');
    kvar.set(nyckel, { innehall, huvud });
  }
  const bakade = FORSTA_RADERNA.map((rad): Bakad => {
    const nyckel = radensNyckel(rad);
    const bakad = kvar.get(nyckel);
    if (!bakad) throw new Stopp(`Mappen med dockan har ingen fil som stämmer med rörelsen ${namnet(rad)}.`);
    kvar.delete(nyckel);
    // Filens id kommer ur innehållet, så en fil som är gjord om blir en ny fil och aldrig en ändrad.
    const fil = tillLagerfil('rorelser', 'bakning', avtryck(bakad.innehall), bakad.innehall, 'application/gzip');
    return { rad, id: rorelseId(rad), handbyte: bakad.huvud.handbyte, fil };
  });
  if (kvar.size > 0) throw new Stopp('Mappen har en bakad fil som inte är någon av dockans rörelser.');
  return { docka: tillLagerfil('dockor', 'docka', avtryck(dockan), dockan, 'model/gltf-binary'), uppgifter, bakade };
}

// Databasen --------------------------------------------------------------------------------------------------------------

/** Raden när ingen mapp är vald. Då läggs varken rörelserna, schemat eller dockan in: ett schema låses aldrig före sin docka. */
export async function dockanUtanMapp(db: Las): Promise<string> {
  const klar = (await dockanKlar(db, KLAR)) && (await schematFinns(db, SCHEMAT));
  return `Dockan: ${klar ? 'fanns redan' : 'väntar, den är inte inlagd och godkänd'}`;
}

/** Kommandot skriver filerna och raderna. `godkann` är ägarens ord om att dockan är sedd, och kontot är den som godkänner. */
export async function laggInDockan(val: {
  pool: Databaspool; klient: BlobKlient; filer: Dockfiler; godkann: boolean; skapadAv: string;
}): Promise<string[]> {
  const { pool, klient, filer, godkann, skapadAv } = val;
  try {
    // Filerna först. Avbryts kommandot innan raderna är sparade används de nästa gång.
    for (const fil of [filer.docka, ...filer.bakade.map((bakad) => bakad.fil)]) await skrivFil(klient, fil);
  } catch (fel) {
    if (fel instanceof InteILagret) return ['Dockan: väntar, en av filerna finns inte i lagret än'];
    throw fel;
  }
  const rader = await transaktion(pool, (tx) => laggInRorelserna(tx, filer));
  try {
    return [...rader, ...(await transaktion(pool, (tx) => laggInDockversionen(tx, filer, godkann ? skapadAv : null)))];
  } catch (fel) {
    if (fel instanceof FilFel && fel.kod === 'saknas') return [...rader, 'Dockan: väntar, en av filerna är borttagen'];
    throw fel;
  }
}

/**
 * Rörelserna hör till paketet och har ingen dealer. Deras fil är listan i repot, så inget spår ur paketet lämnar datorn. `handbyte`
 * är rutan där kortet byter hand i den hela given, och samma rad med ett annat handbyte ger inaktuell.
 */
export async function laggInRader(tx: Tx, rader: readonly Pick<Bakad, 'rad' | 'handbyte'>[]): Promise<'ny' | 'fanns'> {
  await sparaPaketlistan(tx, { filId: LISTANS_FIL });
  let utfall: 'ny' | 'fanns' = 'fanns';
  for (const { rad, handbyte } of rader) {
    const id = rorelseId(rad);
    const { handling, mal, fran, till, rutor } = rad;
    const sparad = await sparaRorelse(tx, {
      id, slug: `rorelse-${id.slice(-12)}`, namn: namnet(rad), version: 1, filId: LISTANS_FIL, handling, mal, fran, till,
      bilderPerSekund: LISTA.bilderPerSekund, rutor, handbyte, bordsform: MATT.form, kalla: 'film', rattighet: 'unclear',
    });
    if (sparad === 'ny') utfall = 'ny';
  }
  return utfall;
}

async function laggInRorelserna(tx: Tx, { bakade }: Dockfiler): Promise<string[]> {
  return [
    await sparaMedRad('Rörelserna', () => laggInRader(tx, bakade), 'inlagda'),
    await sparaMedRad('Rörelseschemat', () => frysSchema(tx, {
      ...SCHEMAT, namn: 'Standard 1', bordsform: MATT.form, tider: BORDETS_TIDER,
      rader: bakade.map(({ rad, id }) => ({ rad, rorelse: { id, version: 1 } })),
    }), 'inlagt'),
  ];
}

/** `av` är kontot som godkänner dockan, eller null när den ska vänta. */
async function laggInDockversionen(tx: Tx, { docka, uppgifter, bakade }: Dockfiler, av: string | null): Promise<string[]> {
  // Dealerns lås före filernas rader. Annars kan en annan som har dealern vänta på en rad här, medan vi väntar på dealern.
  // Dealern är Scouts egen utan person, så det finns inget personlås att ta före.
  await taDealerlas(tx, DOCKAN.id, 'ensamt');
  const { rad, kallhojdMm } = uppgifter;
  const rader = [
    await sparaMedRad('Dockan', async () => {
      for (const { fil } of [docka, ...bakade.map((bakad) => bakad.fil)]) await registreraFil(tx, fil);
      return sparaDockversion(tx, {
        dealerId: DOCKAN.id, version: DOCKAN.version, riggId: RIGG.id, kalla: null, dator: docka.fil.id, telefon: docka.fil.id, kallhojdMm, rad,
      });
    }),
    await sparaMedRad('Dockans rörelser', () => sparaBakning(tx, {
      ...KLAR, rorelser: bakade.map(({ id, fil }) => ({ id, version: 1, filId: fil.fil.id, rad })),
    }), 'inlagda'),
  ];
  return [...rader, `Dockans godkännande: ${await godkannandet(tx, av)}`];
}

async function godkannandet(tx: Tx, av: string | null): Promise<string> {
  if (await dockanKlar(tx, KLAR)) return 'fanns redan';
  if (av === null) return 'väntar, kommandot kördes utan --godkann-dockan';
  try {
    await godkannDockversion(tx, { dealerId: DOCKAN.id, version: DOCKAN.version, av });
  } catch (fel) {
    if (fel instanceof SakertFel && fel.kod === 'inaktuell') throw new Stopp('Dockan är underkänd eller tagen ur bruk. Den godkändes inte.');
    throw fel;
  }
  return 'inlagt';
}
