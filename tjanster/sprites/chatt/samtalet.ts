// Samtalet: bordsbilden in, frågan och svaret, och glömskan. Det binder ihop borden, minnet och de sparade svaren.
//
// Orden skrivs av en Samtalsdealer, i dag lokalaSvar. Den får en signal som säger när arbetet ska avbrytas: talfönstret stängde,
// den som frågade lade på, eller spelaren glömdes. En ny bordsbild avbryter aldrig.
import { createHash, randomUUID } from 'node:crypto';
import type { Disk } from '../disk.ts';
import {
  provaSamtalssvar, TYSTNAD, type Avslag, type Bordsbild, type Fas, type GlomHosDealer, type Hand, type Historik, type Klart, type Kort,
  type Samtalsfraga, type Samtalssvar, type Sprak, type Stamning, type Tystnad, type Tystnadsorsak,
} from '../kontrakt.ts';
import { rundanVid, skapaBorden, type Bordslage } from '../minne/borden.ts';
import { felkod, logga } from '../minne/fil.ts';
import { nyckelAv, skapaGlomskan, traffar, type Glomd } from '../minne/glomskan.ts';
import { skapaSpelarna, type Spelarminne } from '../minne/spelarna.ts';
import { skapaSvaren, type Post } from '../minne/svaren.ts';

/** Det dealern får veta när den svarar. Saldot och de andra spelarna är inte med, så orden kan inte nämna dem. */
export type Underlag = {
  /** Frågans id. Det gör att samma fråga väljer samma replik. */
  readonly id: string;
  readonly text: string;
  readonly sprak: Sprak;
  readonly fas: Fas;
  /** Tiden som är kvar av fasen, i ms. Null när den inte har någon nedräkning. */
  readonly kvarMs: number | null;
  readonly minTur: boolean;
  readonly dealerkort: readonly Kort[];
  readonly namn: string;
  readonly hander: readonly Hand[];
  readonly historik: Historik;
  /** Null när tjänsten inte har något minne av spelaren. Då går det inte heller att anteckna något. */
  readonly minne: Spelarminne | null;
};

export type Replik = {
  readonly text: string;
  readonly stamning: Stamning;
  /** Kortare än talfönstret när orden handlar om något som snart är över. */
  readonly gallerMs?: number;
  /** Det dealern ska minnas om spelaren. Svaret lämnas bara om det gick att spara. */
  readonly anteckna?: string;
  readonly rakna?: 'berom' | 'pahopp';
};

export type Samtalsdealer = (underlag: Underlag, avbrott: AbortSignal) => Promise<Replik | Tystnad>;

/** En fråga som dealern skriver på. `vantar` är anslutningarna som väntar på den: den första, och samma fråga igen. */
type Arbete = { readonly id: string; readonly vem: GlomHosDealer; readonly avbrott: AbortController; readonly klart: Promise<Samtalssvar | Tystnad>; vantar: number };

export type Samtalet = ReturnType<typeof skapaSamtalet>;

export function skapaSamtalet({ disk, svara, nu }: { disk: Disk | null; svara: Samtalsdealer; nu: () => number }) {
  const glomskan = skapaGlomskan(nu);
  const borden = skapaBorden(disk, nu);
  const spelarna = skapaSpelarna(disk, nu);
  const svaren = skapaSvaren(disk, nu);
  /** Frågorna som skrivs just nu, en per spelare hos en dealer i ett bolag. */
  const pagar = new Map<string, Arbete>();

  /** Tystnaden. Skälet står bara i loggen. */
  function tyst(orsak: Tystnadsorsak, skal: string): Tystnad {
    logga({ handelse: 'tyst', orsak, skal });
    return { tyst: orsak };
  }

  function taBild(bild: Bordsbild): Klart | Avslag {
    const { bolag, dealer, skickad } = bild;
    const platser = bild.platser.flatMap((plats) => glomskan.rensa({ bolag, dealer, spelare: plats.spelare }, plats, skickad));
    const orsak = borden.taEmot({ ...bild, platser });
    if (orsak) return { orsak };
    // Den som har flera platser har samma uppgifter på var och en.
    for (const [spelare, plats] of new Map(platser.map((en) => [en.spelare, en]))) {
      const vem = { bolag, dealer, spelare };
      if (glomskan.farMinnas(vem, skickad)) spelarna.sett(vem, plats, skickad);
    }
    return { klart: true };
  }

  async function fraga(fragan: Samtalsfraga, stangd: AbortSignal): Promise<Samtalssvar | Tystnad | Avslag> {
    const { id, bolag, dealer, spelare } = fragan;
    const vem = { bolag, dealer, spelare };
    const summa = createHash('sha256').update(JSON.stringify(fragan)).digest('hex');
    const forra = svaren.hamta(id);
    if (forra && forra.summa !== summa) return tyst('fel', 'id_anvant');
    if (forra?.besked) return forra.besked;
    const arbete = pagar.get(nyckelAv(vem));
    if (arbete) return arbete.id === id ? foljMed(arbete, stangd) : tyst('inte_nu', 'en_fraga_i_taget');

    const bordet = borden.hamta(fragan);
    if (!bordet) return { orsak: 'okant_bord' };
    const runda = rundanVid(bordet, fragan.version);
    if (runda === undefined) return { orsak: 'gammal_version' };

    const post = forra ?? svaren.borja(id, summa, vem);
    const avbrott = new AbortController();
    const klart = arbeta(fragan, vem, post, bordet, runda, avbrott).finally(() => pagar.delete(nyckelAv(vem)));
    const nytt: Arbete = { id, vem, avbrott, klart, vantar: 0 };
    pagar.set(nyckelAv(vem), nytt);
    return foljMed(nytt, stangd);
  }

  /** Väntar in svaret. När den sista som väntar har lagt på avbryts arbetet. */
  function foljMed(arbete: Arbete, stangd: AbortSignal): Promise<Samtalssvar | Tystnad> {
    arbete.vantar += 1;
    const lagtPa = (): void => {
      arbete.vantar -= 1;
      if (arbete.vantar === 0) arbete.avbrott.abort('inte_nu');
    };
    if (stangd.aborted) lagtPa();
    else stangd.addEventListener('abort', lagtPa, { once: true });
    return arbete.klart;
  }

  async function arbeta(fragan: Samtalsfraga, vem: GlomHosDealer, post: Post, bordet: Bordslage & { bild: Bordsbild }, runda: string | null, avbrott: AbortController): Promise<Samtalssvar | Tystnad> {
    const revision = glomskan.revision(vem);
    const slut = post.kom + fragan.talaInomMs;
    const replik = await skriv(fragan, vem, bordet, slut, avbrott);
    // Härifrån är allt synkront, så en glömska kommer antingen före kontrollen eller efter att svaret är sparat.
    if (glomskan.revision(vem) !== revision) return tyst('fel', 'glomd');
    const besked = 'tyst' in replik ? replik : bygg(fragan, vem, bordet, runda, slut, replik);
    // En tystnad som får frågas igen sparas inte.
    if (!('tyst' in besked) || TYSTNAD[besked.tyst] !== 'samma_fraga') svaren.spara(fragan.id, { ...post, besked });
    return besked;
  }

  /** Dealerns ord, eller tystnaden när det gick sönder eller avbröts. Ett arbete som inte lyssnar på signalen väntas inte in. */
  async function skriv(fragan: Samtalsfraga, vem: GlomHosDealer, bordet: Bordslage & { bild: Bordsbild }, slut: number, avbrott: AbortController): Promise<Replik | Tystnad> {
    const { bild, kom } = bordet;
    const platser = bild.platser.filter(({ spelare }) => spelare === vem.spelare);
    const [plats] = platser;
    if (!plats) return tyst('fel', 'sitter_inte_vid_bordet');
    const klocka = setTimeout(() => avbrott.abort('for_sent'), Math.max(0, slut - nu()));
    const avbrutet = new Promise<never>((_, kasta) => avbrott.signal.addEventListener('abort', () => kasta(new Error('avbrutet')), { once: true }));
    // Kastar svara direkt når koden aldrig race. Utan en egen mottagare hade avbrottet då stoppat hela processen.
    avbrutet.catch(() => undefined);
    try {
      return await Promise.race([
        svara({
          id: fragan.id, text: fragan.text, sprak: bild.sprak, fas: bild.fas, kvarMs: bild.slut === null ? null : bild.slut - bild.skickad - (nu() - kom),
          minTur: platser.some((en) => en.plats === bild.tur), dealerkort: bild.dealerkort, namn: plats.namn, hander: platser.flatMap(({ hander }) => hander),
          historik: plats.historik, minne: spelarna.las(vem),
        }, avbrott.signal),
        avbrutet,
      ]);
    } catch {
      return avbrott.signal.aborted ? tyst(avbrott.signal.reason as Tystnadsorsak, 'avbrutet') : tyst('fel', 'svaret_gick_sonder');
    } finally {
      clearTimeout(klocka);
    }
  }

  /** Svaret enligt kontraktet. Det som ska minnas skrivs först när allt annat stämmer. */
  function bygg(fragan: Samtalsfraga, vem: GlomHosDealer, { bild }: { bild: Bordsbild }, runda: string | null, slut: number, replik: Replik): Samtalssvar | Tystnad {
    if (nu() > slut) return tyst('for_sent', 'fonstret_stangt');
    const provat = provaSamtalssvar({
      id: randomUUID(), fraga: fragan.id, text: replik.text, stamning: replik.stamning,
      gallerMs: Math.min(fragan.talaInomMs, Math.max(1, Math.floor(replik.gallerMs ?? fragan.talaInomMs))), version: bild.version, runda,
    });
    if (!provat.ok) return tyst('fel', provat.fel);
    if (replik.anteckna !== undefined && !spelarna.anteckna(vem, replik.anteckna)) return tyst('fel', 'anteckningen_sparades_inte');
    if (replik.rakna) spelarna.rakna(vem, replik.rakna);
    return provat.varde;
  }

  /** Glömmer spelaren. Kastar när disken säger nej, och då ska glömskan skickas igen. Allt som går att glömma är då redan glömt. */
  function glom(vem: Glomd): Klart {
    glomskan.hoj(vem);
    borden.glom(vem);
    for (const arbete of pagar.values()) if (traffar(vem, arbete.vem)) arbete.avbrott.abort('fel');
    const fel: unknown[] = [];
    for (const del of [svaren, spelarna]) {
      try {
        del.glom(vem);
      } catch (ett) {
        fel.push(ett);
      }
    }
    if (fel.length > 0) throw fel[0];
    return { klart: true };
  }

  /** Den återkommande genomgången: det som är för gammalt tas bort. */
  async function stada(): Promise<void> {
    glomskan.stada();
    for (const del of [borden, spelarna]) {
      await del.stada().catch((fel: unknown) => logga({ handelse: 'stadningen_gick_sonder', kod: felkod(fel) }));
    }
  }

  return { taBild, fraga, glom, stada };
}
