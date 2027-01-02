// Dockan som filmdealer, och den låsta scenen med henne. Filmerna är gjorda av prov/klick/filma-dockan.ts och ligger i en mapp
// utanför repot, som prövas hel innan något skrivs. Saknas dockans rörelser eller schemat väntar allt, och inget läggs in.
import { type Databaspool, SakertFel, transaktion, type Tx } from '@scout/grund-databas';
import { type BlobKlient, FilFel, registreraFil } from '@scout/grund-filer';
import { BORDEN } from '@scout/innehall-bord/filtar';
import type { Dealer } from '@scout/innehall-dockor/format';
import { skapaDealer } from '@scout/innehall-dockor/lagring';
import type { Filmklipp } from '@scout/innehall-filmklipp/format';
import { filmdealernKlar, godkannFilmdealerversion, sparaFilmdealerversion } from '@scout/innehall-filmklipp/lagring';
import { schematFinns } from '@scout/innehall-rorelsescheman/lagring';
import { frysFilm, skapaScen } from '@scout/innehall-scener/lagring';
import { lasFilmmapp } from '../../filma/mapp.ts';
import { SKO, SLASK } from './bord.ts';
import { SCHEMAT } from './dockscener.ts';
import { bakgrundsId, fastId } from './id.ts';
import { avtryck, InteILagret, type Lagerfil, skrivFil, tillLagerfil } from './lagret.ts';
import { sparaMedRad, Stopp } from './rad.ts';

/** Dockan, så ingen verklig person. En egen dealer, för slaget byts aldrig. */
export const FILMDEALERN: Dealer & { id: string } = {
  id: fastId('dealer', 'standard-film'), namn: 'Standarddealern på film', slag: 'film', person: null, agare: 'scout',
};
/** Fasta nummer, som dockans. Andra filmer är en ny version av både dealern och scenen. */
const KLAR = { dealerId: FILMDEALERN.id, version: 1 } as const;
export const FILMSCENEN = { sceneId: fastId('scen', 'standard-film'), version: 1, namn: 'Filmscenen' } as const;

type Klippfil = { readonly klipp: Filmklipp; readonly film: Lagerfil; readonly spar: Lagerfil };
export type Filmfiler = readonly Klippfil[];

/** Läser och prövar hela mappen. Varje fel är ett stopp, och här är inget skrivet än. */
export async function lasFilmfiler(mapp: string): Promise<Filmfiler> {
  const { klipp: alla } = await lasFilmmapp(mapp);
  if (alla.length === 0) throw new Stopp('Mappen med filmen har inga klipp. Filma dockan igen.');
  return alla.map(({ namn, uppgift: { klipp, spar }, film }): Klippfil => {
    if (spar === null) throw new Stopp('Ett klipp i mappen med filmen saknar kortspår. Filma dockan igen.');
    // Spelaren hämtar filen. Den har därför bara spåret, och aldrig resten av uppgifterna om klippet.
    const sparet = Buffer.from(JSON.stringify(spar));
    // Filernas och klippets id kommer ur innehållet, så en film som är gjord om blir nya filer och aldrig en ändrad.
    return {
      klipp: { ...klipp, id: fastId('klipp', `${namn} ${avtryck(film)}`), dealer: FILMDEALERN.id, granskning: 'pending' },
      film: tillLagerfil('filmklipp', 'film', avtryck(film), film, 'video/mp4'),
      spar: tillLagerfil('filmklipp', 'kortspar', avtryck(sparet), sparet, 'application/json'),
    };
  });
}

const vantar = (skal: string): string[] => [`${FILMDEALERN.namn}: väntar, ${skal}`, `Scenen ${FILMSCENEN.namn}: väntar, filmdealern är inte klar`];

/**
 * Raderna som kommandot skriver ut. `godkann` är ägarens ord om att filmerna är sedda, och kontot är den som godkänner. Dealern
 * blir kvar som ett utkast: statusen ägs av `innehall/dockor`.
 */
export async function laggInFilmdealern(val: {
  pool: Databaspool; klient: BlobKlient; filer: Filmfiler; godkann: boolean; skapadAv: string;
}): Promise<string[]> {
  const { pool, klient, filer, godkann, skapadAv } = val;
  if (!(await schematFinns(pool, SCHEMAT))) return vantar('dockans rörelser är inte inlagda');
  const rader: string[] = [];
  try {
    // Filerna först. Avbryts kommandot innan raderna är sparade används de nästa gång.
    for (const { film, spar } of filer) for (const fil of [film, spar]) await skrivFil(klient, fil);
    rader.push(...(await transaktion(pool, (tx) => laggInVersionen(tx, filer, godkann ? skapadAv : null))));
  } catch (fel) {
    if (fel instanceof InteILagret) return vantar('en av filerna finns inte i lagret än');
    if (fel instanceof FilFel && fel.kod === 'saknas') return vantar('en av filerna är borttagen');
    // Schemat finns, så det som saknas är en rörelse som filmen följer.
    if (fel instanceof SakertFel && fel.kod === 'saknas') return vantar('filmen följer andra rörelser än dockans');
    throw fel;
  }
  return [...rader, await laggInFilmscenen(pool, skapadAv)];
}

/** `av` är kontot som godkänner filmerna, eller null när de ska vänta. */
async function laggInVersionen(tx: Tx, filer: Filmfiler, av: string | null): Promise<string[]> {
  const rad = await sparaMedRad(FILMDEALERN.namn, async () => {
    await skapaDealer(tx, FILMDEALERN);
    for (const { film, spar } of filer) for (const { fil } of [film, spar]) await registreraFil(tx, fil);
    return sparaFilmdealerversion(tx, {
      ...KLAR, schema: SCHEMAT, klipp: filer.map(({ klipp, film, spar }) => ({ klipp, film: film.fil.id, spar: spar.fil.id })),
    });
  });
  return [rad, `Filmernas godkännande: ${await godkannandet(tx, av)}`];
}

async function godkannandet(tx: Tx, av: string | null): Promise<string> {
  if (await filmdealernKlar(tx, KLAR)) return 'fanns redan';
  if (av === null) return 'väntar, kommandot kördes utan --godkann-filmen';
  try {
    await godkannFilmdealerversion(tx, { ...KLAR, av });
  } catch (fel) {
    if (fel instanceof SakertFel && fel.kod === 'inaktuell') throw new Stopp('Filmerna är underkända, eller så är filmdealern tagen ur bruk. De godkändes inte.');
    throw fel;
  }
  return 'inlagt';
}

/** Scenen i en egen transaktion, så att en scen som väntar inte lämnar något efter sig. */
async function laggInFilmscenen(pool: Databaspool, skapadAv: string): Promise<string> {
  const { sceneId, version, namn } = FILMSCENEN;
  const vad = `Scenen ${namn}`;
  if (!(await filmdealernKlar(pool, KLAR))) return `${vad}: väntar, filmdealern är inte klar`;
  try {
    return await sparaMedRad(vad, () => transaktion(pool, async (tx) => {
      await skapaScen(tx, { id: sceneId, namn, skapadAv });
      return frysFilm(tx, {
        // Studio är en av de fasta bakgrunderna, utan bild.
        sceneId, version, bord: fastId('bord', BORDEN[0].id), bakgrund: bakgrundsId('studio'), sko: SKO.id, slask: SLASK.id,
        stol: null, stillbild: null, skapadAv, filmdealer: { id: FILMDEALERN.id, version: KLAR.version }, schema: SCHEMAT,
      });
    }));
  } catch (fel) {
    if (fel instanceof SakertFel && (fel.kod === 'saknas' || fel.kod === 'ogiltigt')) return `${vad}: väntar, en film är spärrad eller borta`;
    throw fel;
  }
}
