// Fillagren: en mapp på den egna datorn, eller leverantörens två lager i molnet. program.ts väljer läge. Molnets lager prövas
// innan de lämnar den här filen: bara nyckeln avgör vilket lager en borttagning gäller, och med fel nyckel ser varje fil ut att vara borta.
import { createHash, randomUUID } from 'node:crypto';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { setTimeout as vanta } from 'node:timers/promises';
import { type Las, saktDatabasfel } from '@scout/grund-databas';
import { type Fil, FilFel, filsokvag, type Lagerval, nyastePrivata, type PrivatLager, publikAdress, skapaPrivatLager, skapaPubliktLager } from '@scout/grund-filer';
import { skapaPrivatKlient, skapaPublikKlient } from '@scout/grund-filer/blob';
import { skapaLokalKlient } from '@scout/grund-filer/lokal';
import { Hanger, inom, type Omvarld } from './forsok.ts';
import { type Filval, Startfel } from './miljo.ts';
import type { Offentligt, Stadlager } from './typer.ts';

export type Lagren = { privat: Omvarld['privat']; offentligt: Offentligt; stada: Stadlager };

/** Så länge får prövningen av båda lagren ta. Stegen får tre fjärdedelar, och resten är till för att ta bort filen. */
export const LANGSTA_PROVNING = 60_000;
/** Så länge får den publika adressen dröja med sitt svar. */
const LANGSTA_FRAGA = 15_000;
/** Så många rader ur registret prövas som mest: allt som nyastePrivata ger. */
const FLEST_RADER = 20;
/** Skrivarna sparar raden före filen, så en eller två avbrutna uppladdningar får inte stoppa tjänsten. */
const MINST_SAKNADE = 3;
/** En ny fil kan dröja en stund innan den publika adressen ger den. */
const FLEST_FRAGOR = 5;
const MELLAN_FRAGOR = 1_000;

/**
 * Varje försök får sitt eget privata lager, så att det hämtade töms med jobbets mapp. Städningen har ett eget utanför jobb/, och
 * dess cache är tom: den hämtar inget. Dess publika del skrivs ut fält för fält, så att vägen att spara aldrig följer med dit.
 */
const hopsatta = (val: Lagerval, offentligt: Offentligt, mapp: string): Lagren => {
  const privat = (cacheMapp: string): PrivatLager => skapaPrivatLager({ ...val, cacheMapp });
  const { publikt, adressenNekar } = offentligt;
  return { privat, offentligt, stada: { privat: privat(join(mapp, 'stadcache')), publikt: { taBort: (fil, avbryt) => publikt.taBort(fil, avbryt) }, adressenNekar } };
};

/** Båda lagren i en mapp på den egna datorn. Kastar FilFel nekad i produktionen. */
export async function oppnaLokalaLagren(filmapp: string, mapp: string): Promise<Lagren> {
  await mkdir(filmapp, { recursive: true });
  const klient = skapaLokalKlient(filmapp);
  const val: Lagerval = { klient: async () => klient, nyckel: () => 'lokal' };
  return hopsatta(val, {
    publikt: skapaPubliktLager(val),
    async adressenNekar(sokvag, avbryt = new AbortController().signal) {
      try {
        return (await klient.head(sokvag, { nyckel: 'lokal', abortSignal: avbryt })) === null;
      } catch (orsak) {
        throw new FilFel('lagring', { orsak });
      }
    },
  }, mapp);
}

/** Frågar som vem som helst på nätet: utan nyckel, och utan att följa adressen någon annanstans. */
const fragaAdressen = (vard: string): Offentligt['adressenNekar'] => async (sokvag, avbryt) => {
  let status: number;
  try {
    const tid = AbortSignal.timeout(LANGSTA_FRAGA);
    const svar = await fetch(publikAdress(sokvag, vard), { redirect: 'manual', signal: avbryt ? AbortSignal.any([avbryt, tid]) : tid });
    status = svar.status;
    await svar.body?.cancel();
  } catch (orsak) {
    throw new FilFel('lagring', { orsak });
  }
  if (status === 404 || status === 410) return true;
  if (status === 200) return false;
  // Ett lager som är avstängt eller svarar med ett fel bevisar inte att filen är borta.
  throw new FilFel('lagring');
};

/** Några byte under ett id som aldrig har använts. Slaget får kort livslängd i det publika lagret. */
function provfil<Lager extends 'blob' | 'public'>(store: Lager): { fil: Fil & { store: Lager }; innehall: Buffer } {
  const [id, slag, contentType] = [randomUUID(), 'rorelser', 'application/json'] as const;
  const innehall = Buffer.from(JSON.stringify({ prov: id }));
  const sha256 = createHash('sha256').update(innehall).digest('hex');
  return { fil: { store, id, slag, personId: null, path: filsokvag(slag, id, sha256, contentType), sha256, bytes: innehall.byteLength, contentType }, innehall };
}

/** Filen tas bort också när ett steg faller: ett fel när den sparas säger inte om den ligger där. */
async function medBorttagning(steg: () => Promise<void>, taBort: () => Promise<void>): Promise<void> {
  try {
    await steg();
  } finally {
    await taBort();
  }
}

/** Svarar först när båda lagren är prövade. Annars Startfel med koden lagring, utan nyckel, adress och orsak. */
export async function oppnaMolnlagren(val: Extract<Filval, { slag: 'molnet' }>, mapp: string, langst = LANGSTA_PROVNING): Promise<Lagren> {
  const [privatKlient, publikKlient] = [skapaPrivatKlient(), skapaPublikKlient()];
  const publikt = skapaPubliktLager({ klient: async () => publikKlient, nyckel: () => val.publikNyckel });
  const adressenNekar = fragaAdressen(val.publikVard);
  const lagren = hopsatta({ klient: async () => privatKlient, nyckel: () => val.privatNyckel }, { publikt, adressenNekar }, mapp);

  const avbryt = AbortSignal.timeout(Math.floor(langst * 0.75));
  const provaPrivat = async (): Promise<void> => {
    const { fil, innehall } = provfil('blob');
    const privat = lagren.privat(join(mapp, 'stadcache'));
    await medBorttagning(async () => {
      await privat.spara(fil, innehall, avbryt);
      await privat.provaInnehall(fil, avbryt);
    }, () => privat.taBort(fil));
  };
  const provaPublikt = async (): Promise<void> => {
    const { fil, innehall } = provfil('public');
    await medBorttagning(async () => {
      await publikt.spara(fil, innehall);
      for (let fraga = 1; await adressenNekar(fil.path, avbryt); fraga += 1) {
        if (fraga === FLEST_FRAGOR) throw new FilFel('saknas');
        await vanta(MELLAN_FRAGOR, undefined, { signal: avbryt });
      }
    }, () => publikt.taBort(fil));
  };

  let skal = 'Det privata lagret gick inte att spara, läsa och ta bort en fil i. Se efter att DEALERWORKER_PRIVAT_NYCKEL hör till ett privat lager som svarar.';
  try {
    // Ett i taget, så att texten säger vilket.
    await inom(provaPrivat().then(() => {
      avbryt.throwIfAborted();
      skal = 'Det publika lagret gick inte att spara, visa och ta bort en fil i. Se efter att DEALERWORKER_PUBLIK_NYCKEL hör till ett publikt lager som svarar på DEALERWORKER_PUBLIK_VARD.';
      return provaPublikt();
    }), langst);
  } catch {
    throw new Startfel('lagring', skal);
  }
  return lagren;
}

/**
 * Prövar de nyaste filerna i registret mot det privata lagret. Är både nyckeln och värden hämtade ur fel projekt klarar lagret
 * prövningen ovan, men där är varje fil borta. Laddar aldrig ned en fil.
 *
 * ratt: en av filerna finns. tomt: registret har inga rader. obekraftat: för få rader för att säga något. Saknas alla, eller svarar
 * lagret inte, blir det Startfel med koden lagring, utan sökväg, id och värd.
 */
export async function provaMotRegistret(db: Las, privat: Lagren['privat'], mapp: string, langst = LANGSTA_PROVNING): Promise<'ratt' | 'tomt' | 'obekraftat'> {
  const svararInte = (): Startfel =>
    new Startfel('lagring', 'Det privata lagret svarade inte när registrets filer skulle prövas. Se efter att DEALERWORKER_PRIVAT_NYCKEL hör till ett privat lager som svarar.');
  const lager = privat(join(mapp, 'stadcache'));
  const slut = new AbortController();
  const prova = async (): Promise<'ratt' | 'tomt' | 'obekraftat'> => {
    const filer = await nyastePrivata(db, FLEST_RADER);
    if (filer.length === 0) return 'tomt';
    let saknas = 0;
    for (const fil of filer) {
      // Kastar bara för en rad vars post är ogiltig. Den säger inget om lagret, så nästa rad prövas.
      const svar = await lager.provaMetadata({ ...fil, store: 'blob' }, slut.signal).catch(() => 'ogiltig' as const);
      // 409 är en trasig fil i rätt lager: sökvägen bär filens id och avtryck, och ett annat projekts lager har inget där.
      if (svar === 200 || svar === 409) return 'ratt';
      if (svar === 503) throw svararInte();
      if (svar === 404) saknas += 1;
    }
    if (saknas < MINST_SAKNADE) return 'obekraftat';
    throw new Startfel('lagring', 'Ingen av de senaste filerna i registret finns i det privata lagret. Se efter att DEALERWORKER_PRIVAT_NYCKEL och DEALERWORKER_PRIVAT_VARD hör till lagret som studion laddar upp till, och att DEALERWORKER_DATABAS_URL är studions databas.');
  };
  try {
    return await inom(prova(), langst);
  } catch (fel) {
    if (fel instanceof Startfel) throw fel;
    throw fel instanceof Hanger ? svararInte() : saktDatabasfel(fel);
  } finally {
    slut.abort();
  }
}
