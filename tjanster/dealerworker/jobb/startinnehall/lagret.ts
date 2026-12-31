// Filerna i det publika lagret: en skrivning som tål att köras om, och klienten som bara läser molnets lager.
import { createHash } from 'node:crypto';
import { type BlobKlient, type Fil, filsokvag, publikAdress, type Slag, skapaPubliktLager } from '@scout/grund-filer';
import { fastId, type Startslag } from './id.ts';
import { Stopp } from './rad.ts';

/** Varken den lokala klienten eller den som bara läser har någon nyckel, men gränssnittet frågar efter en. */
const NYCKEL = 'ingen';
const TID = 60_000;

export type Lagerfil = { readonly fil: Fil; readonly innehall: Uint8Array };

/** Filen saknas i molnets lager, eller är en annan. Blir en rad, aldrig ett stopp: den laddas upp för hand. */
export class InteILagret extends Error {}

export const avtryck = (innehall: Uint8Array | string): string => createHash('sha256').update(innehall).digest('hex');

/** `namn` är det som id:t räknas ur, ihop med startslaget. */
export function tillLagerfil(slag: Slag, startslag: Startslag, namn: string, innehall: Uint8Array, contentType: string): Lagerfil {
  const [id, sha256] = [fastId(startslag, namn), avtryck(innehall)];
  const path = filsokvag(slag, id, sha256, contentType);
  // Det publika lagret, annars når filen aldrig spelaren.
  return { fil: { id, slag, store: 'public', path, sha256, bytes: innehall.byteLength, contentType, personId: null }, innehall };
}

export async function finnsHel(klient: BlobKlient, fil: Fil): Promise<boolean> {
  const svar = await klient.get(fil.path, { access: 'public', nyckel: NYCKEL, abortSignal: AbortSignal.timeout(TID) });
  return svar !== null && avtryck(await new Response(svar.stream).bytes()) === fil.sha256;
}

/** En hel fil får ligga kvar. En trasig tas bort först, eftersom lagret aldrig skriver över. */
export async function skrivFil(klient: BlobKlient, { fil, innehall }: Lagerfil): Promise<void> {
  if (await finnsHel(klient, fil)) return;
  await klient.del(fil.path, { nyckel: NYCKEL, abortSignal: AbortSignal.timeout(TID) });
  // Inget av startinnehållet visar en person, så filerna får ligga kvar hos andra som vanligt.
  await skapaPubliktLager({ klient: async () => klient, nyckel: () => NYCKEL }).spara(fil, innehall, { dealerUtanPerson: true });
}

/**
 * Molnets publika lager, läst på filernas publika adresser utan nyckel. En fil som saknas ger null, och `put` och `del` nekar
 * med `InteILagret`. `hamta` byts i proven. En värd som inte är ett publikt lager är ett stopp.
 */
export function skapaLaslager(vard: string, hamta: typeof fetch = fetch): BlobKlient {
  try {
    publikAdress(filsokvag('bakgrunder', fastId('bild', 'prov'), avtryck(''), 'image/webp'), vard);
  } catch {
    throw new Stopp('Värden efter --lager är inte ett publikt lager.');
  }
  const get: BlobKlient['get'] = async (path, { abortSignal }) => {
    const url = publikAdress(path, vard);
    try {
      const { status, headers, body } = await hamta(url, { signal: abortSignal, redirect: 'error' });
      if (status === 404) {
        await body?.cancel();
        return null;
      }
      if (status !== 200) throw new Error('Svaret är inte filen.');
      // Hela filen här, så att ett avbrott mitt i den också blir meningen nedan. Den största är dockan, på några MB.
      const innehall = await new Response(body).bytes();
      return {
        stream: new Response(innehall).body!, headers,
        blob: { url, pathname: path, contentType: headers.get('content-type') ?? '', size: innehall.byteLength },
      };
    } catch {
      // Felet från nätet kan bära adressen.
      throw new Stopp('Lagret svarar inte som det ska. Kör kommandot igen: det som redan är inlagt läggs inte in en gång till.');
    }
  };
  const neka = async (): Promise<never> => {
    throw new InteILagret('Kommandot laddar aldrig upp till molnet.');
  };
  return { get, head: async (path, val) => (await get(path, { ...val, access: 'public' }))?.blob ?? null, put: neka, del: neka };
}
