// De egna filmklippen i steg 4: tar emot filerna, håller gränserna och säger vad varje klipp är. Utan React.
//
// Filerna stannar i fliken. Ett filnamn kan bära ett personnamn: det står bara i raden, aldrig i en adress, i konsolen eller i
// ett fel. Därför har varje klipp ett eget id, och ett fel är en av koderna i Klippfel.
import type { HandNr, Plats } from '@scout/innehall-bord/format';
import { MATT } from '@scout/innehall-bord/matt';
import { kortplats } from '@scout/innehall-bord/platser';
import { type Filmfakta, Filmfel, lasFilmfil } from '@scout/innehall-filmklipp/filmfil';
import type { Motesklipp } from '@scout/innehall-filmklipp/foljd';
import type { Genomskinlighet, Uppgiftsfil } from '@scout/innehall-filmklipp/format';
import { overTaket, provaUppgiftsfil } from '@scout/innehall-filmklipp/kontroll';
import type { Paketklipp } from '@scout/innehall-filmklipp/paketet';
import type { Filmklipp } from '@scout/visning-scen3d';
import { kortfoljderna, type Planklipp } from './spelplan.ts';

const MB = 1024 * 1024;
export const GRANSER = { klipp: 24, perFilm: 60 * MB, allt: 300 * MB } as const;
/** En uppgiftsfil är text. Större än så är den något annat. */
const STORSTA_UPPGIFT = 4 * MB;
/** Så många kort får ett kortspår ha. En hel runda i ett svep har färre. */
const FLEST_DRAG = 100;
/** Så mycket får takten skilja från uppgiftsfilens hela tal, så att 29,97 är 30. */
const SAMMA_TAKT = 0.05;
/** Så mycket får filmens proportioner skilja från kamerans och ändå fylla hela bilden. */
const NARA = 0.01;
/** `lasPunkter` ger alltid så många punkter i varje rad. */
const PUNKTER_PER_RAD = 160;

/** Varför en fil inte går att använda. Orden står i texter/film.ts. */
export type Klippfel = 'ingen-film' | 'for-stor' | 'for-mycket' | 'ojamn' | 'gar-inte' | 'ingen-bakgrund' | 'trasig-uppgift' | 'fel-uppgift' | 'annat-bord';

export type Egetklipp = Planklipp & {
  /** Vad klippets uppgifter kommer ur. Null är ett okänt klipp. */
  readonly kalla: 'uppgift' | 'lista' | 'namn' | null;
  readonly hand: HandNr | null;
  readonly kort: number | null;
  /** Det scenen spelar. Adressen är klippets id. */
  readonly film: Filmklipp;
  /** Det som avgör vilka klipp det möter. Null när ingen har sagt det, och då spelas det för sig. */
  readonly mote: Motesklipp | null;
  readonly gissadPlats: boolean;
  /** Större än en telefon klarar. */
  readonly overTaket: boolean;
};

export type Klipprad = { readonly id: string; readonly filnamn: string } & (
  | { readonly lage: 'laser' }
  /** `mening` säger mer om en film som inte går att läsa. Den går att visa som den är. */
  | { readonly lage: 'fel'; readonly fel: Klippfel; readonly mening: string | null }
  | { readonly lage: 'klar'; readonly klipp: Egetklipp }
);

export type Klipplage = {
  readonly rader: readonly Klipprad[];
  /** Filmer i det senaste valet som inte fick plats bland de 24. */
  readonly overtaliga: number;
  /** Uppgiftsfiler i det senaste valet som ingen film har namnet till. */
  readonly ensamma: number;
};

/** Det som läses med webbläsaren, så att ett prov kan svara i stället. */
export type Lasare = {
  fakta(fil: Blob): Promise<Filmfakta>;
  /** Läser filmens första bild. Null när bakgrunden varken är grön eller har en mask. Nekas när filmen inte går att visa. */
  genomskinlighet(film: Filmklipp, hamta: (adress: string) => Promise<Blob>): Promise<Genomskinlighet | null>;
  /** Letar i listan över kända filmer. */
  lista(avtryck: string): Promise<Paketklipp | null>;
};

const webbens: Lasare = {
  fakta: (fil) => lasFilmfil(fil.size, async (fran, langd) => new Uint8Array(await fil.slice(fran, fran + langd).arrayBuffer())),
  async genomskinlighet(film, hamta) {
    const { lasPunkter, matGront, matMask, videohuvud } = await import('@scout/visning-scen3d');
    const huvud = videohuvud(hamta);
    try {
      await huvud.ladda(film, 0);
      const punkter = lasPunkter(huvud.bild);
      if (matMask(punkter, PUNKTER_PER_RAD)) return 'mask';
      return matGront(punkter) ? 'gron' : null;
    } finally {
      huvud.slapp();
    }
  },
  // Listan är stor och hämtas först när någon har valt en fil.
  lista: async (avtryck) => (await import('@scout/innehall-filmklipp/paketet')).klippUrPaketet(avtryck),
};

/** Kastas i läsningen, och blir radens fel. */
class Nekad extends Error {
  readonly kod: Klippfel;
  readonly mening: string | null;
  constructor(kod: Klippfel, mening: string | null = null) {
    super(kod);
    this.kod = kod;
    this.mening = mening;
  }
}

const arUppgift = (namn: string): boolean => /\.json$/i.test(namn);
/** Filens namn utan ändelse. Samma namn är samma klipp. */
const stammen = (namn: string): string => namn.replace(/\.[^.]*$/, '').normalize('NFC').toLowerCase();

const KORT = /(?<![\p{L}\p{N}])(?:P([1-7])(?:H([1-4]))?|D)C([1-9]|1[0-2])(?![\p{L}\p{N}])/giu;
/** Kortet i filnamnet: P4H1C1, P4C1 eller DC2. Två olika kort säger inte vilket det är. */
export function kortINamnet(namn: string): { plats: Plats | null; hand: HandNr | null; kort: number } | null {
  const alla = [...stammen(namn).matchAll(KORT)].map(([, plats, hand, kort]) => ({
    plats: plats === undefined ? null : (Number(plats) as Plats),
    hand: plats === undefined ? null : (Number(hand ?? 1) as HandNr),
    kort: Number(kort),
  }));
  const [forsta, ...fler] = alla;
  return forsta && fler.every(({ plats, hand, kort }) => plats === forsta.plats && hand === forsta.hand && kort === forsta.kort) ? forsta : null;
}

/** Var filmen ligger när ingen har sagt det: hela bilden när den har kamerans proportioner, annars full höjd i mitten. */
export function gissaPlatsen({ bredd, hojd }: Filmklipp['bild']): { utsnitt: Filmklipp['utsnitt']; gissad: boolean } {
  const kameran = MATT.kamera.bild;
  if (Math.abs((bredd * kameran.hojd) / (hojd * kameran.bredd) - 1) <= NARA) return { utsnitt: { x: 0, y: 0, ...kameran }, gissad: false };
  const bred = (kameran.hojd * bredd) / hojd;
  return { utsnitt: { x: (kameran.bredd - bred) / 2, y: 0, bredd: bred, hojd: kameran.hojd }, gissad: true };
}

async function avtrycket(fil: Blob): Promise<string> {
  const summa = new Uint8Array(await crypto.subtle.digest('SHA-256', await fil.arrayBuffer()));
  return Array.from(summa, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function lasUppgiften(fil: Blob): Promise<Uppgiftsfil> {
  if (fil.size > STORSTA_UPPGIFT) throw new Nekad('trasig-uppgift');
  try {
    const innehall: unknown = JSON.parse(await fil.text());
    if (provaUppgiftsfil(innehall).length === 0) {
      const { klipp, spar } = innehall as Uppgiftsfil;
      // Bordet har plats för ett visst antal kort, och kortplats kastar för ett kort som inte finns.
      for (const { lagger } of kortfoljderna(klipp)) if (lagger) kortplats(lagger);
      if ((spar?.drag.length ?? 0) <= FLEST_DRAG) return { klipp, spar };
    }
  } catch {}
  throw new Nekad('trasig-uppgift');
}

async function lasKlippet(id: string, fil: File, uppgiften: Blob | null, lasare: Lasare): Promise<Egetklipp> {
  const uppgift = uppgiften && (await lasUppgiften(uppgiften));
  if (uppgift && uppgift.klipp.bordsform !== MATT.form) throw new Nekad('annat-bord');
  const fakta = await lasare.fakta(fil).catch((fel: unknown) => {
    throw new Nekad('ingen-film', fel instanceof Filmfel ? fel.message : null);
  });
  if (!fakta.jamnTakt) throw new Nekad('ojamn');
  const { rutor, bilderPerSekund } = fakta;

  const hela = { bredd: fakta.bredd, hojd: fakta.hojd };
  const fore: Filmklipp = { adress: id, bilderPerSekund, bild: hela, utsnitt: { x: 0, y: 0, ...MATT.kamera.bild }, genomskinlighet: 'gron' };
  const genomskinlighet = await lasare.genomskinlighet(fore, () => Promise.resolve(fil)).catch(() => {
    throw new Nekad('gar-inte');
  });
  if (genomskinlighet === null) throw new Nekad('ingen-bakgrund');
  const bild = genomskinlighet === 'mask' ? { ...hela, hojd: hela.hojd / 2 } : hela;

  if (uppgift) {
    const { klipp } = uppgift;
    const stammer =
      klipp.rutor === rutor && Math.abs(klipp.bilderPerSekund - bilderPerSekund) <= SAMMA_TAKT && klipp.genomskinlighet === genomskinlighet
      && klipp.bild.bredd === bild.bredd && klipp.bild.hojd === bild.hojd;
    if (!stammer) throw new Nekad('fel-uppgift');
  }
  const gemensamt = { rutor, overTaket: overTaket({ bild, genomskinlighet }) };
  const med = (utsnitt: Filmklipp['utsnitt']): Filmklipp => ({ adress: id, bilderPerSekund, bild, utsnitt, genomskinlighet });

  // Går listan inte att hämta är filmen bara okänd.
  const kant = uppgift ? null : await lasare.lista(await avtrycket(fil)).catch(() => null);
  const kand = uppgift?.klipp ?? kant;
  if (kand) {
    const { handling, plats, hand, kort } = kand;
    return {
      ...gemensamt, kalla: uppgift ? 'uppgift' : 'lista', handling, plats, hand, kort, slutar: kand.till.namn, mote: kand, film: med(kand.utsnitt), gissadPlats: false,
      kortfoljder: uppgift ? kortfoljderna(uppgift.klipp, uppgift.spar) : kant!.kortfoljder,
      spar: uppgift?.spar ?? null,
    };
  }
  const { utsnitt, gissad } = gissaPlatsen(bild);
  const kortet = kortINamnet(fil.name);
  const handling = kortet ? 'ge-kort' : null;
  return {
    ...gemensamt, kalla: kortet ? 'namn' : null, handling, plats: null, hand: null, kort: null, ...kortet, slutar: null, mote: null, film: med(utsnitt), gissadPlats: gissad,
    kortfoljder: kortet ? kortfoljderna({ handling: 'ge-kort', ...kortet, slappruta: null, rutor }) : [],
    spar: null,
  };
}

export type EgnaKlipp = {
  /** Samma objekt så länge inget har ändrats. */
  lage(): Klipplage;
  /** Körs efter varje ändring. Svaret avslutar. */
  vidAndring(cb: () => void): () => void;
  /** Filmer och uppgiftsfiler i samma val. En film med samma namn som en tidigare byter ut den. Klart när allt är läst. */
  lagg(filer: readonly File[]): Promise<void>;
  taBort(id: string): void;
  /** Släpper allt. Det går att välja nya filer efteråt. */
  tom(): void;
  /** Filmen bakom en adress i `Egetklipp.film`. Nekas när klippet är borta. Alltid samma funktion. */
  hamta(adress: string): Promise<Blob>;
};

export function skapaEgnaKlipp(lasare: Lasare = webbens): EgnaKlipp {
  /** Filmerna i minnet. En rad med fel har ingen. */
  const filmer = new Map<string, File>();
  const lyssnare = new Set<() => void>();
  let nu: Klipplage = { rader: [], overtaliga: 0, ensamma: 0 };
  let nasta = 1;

  const satt = (nytt: Partial<Klipplage>): void => {
    nu = { ...nu, ...nytt };
    for (const cb of lyssnare) cb();
  };
  const slapp = (id: string): void => void filmer.delete(id);
  /** En rad som är borttagen eller utbytt finns inte, och då händer inget. */
  const svara = (rad: Klipprad): void => {
    if (rad.lage === 'fel') slapp(rad.id);
    satt({ rader: nu.rader.map((forra) => (forra.id === rad.id ? rad : forra)) });
  };

  /** Lägger raden i listan, på den förras plats om namnet är detsamma. Null när listan är full eller filen inte får tas med. */
  const taEmot = (fil: File): { id: string } | 'full' | null => {
    const forra = nu.rader.find(({ filnamn }) => stammen(filnamn) === stammen(fil.name));
    if (!forra && nu.rader.length >= GRANSER.klipp) return 'full';
    if (forra) slapp(forra.id);
    const id = `klipp-${nasta++}`;
    const iMinnet = [...filmer.values()].reduce((summa, { size }) => summa + size, 0);
    let fel: Klippfel | null = null;
    if (fil.size > GRANSER.perFilm) fel = 'for-stor';
    else if (iMinnet + fil.size > GRANSER.allt) fel = 'for-mycket';
    const rad: Klipprad = { id, filnamn: fil.name, ...(fel ? { lage: 'fel', fel, mening: null } : { lage: 'laser' }) };
    if (!fel) filmer.set(id, fil);
    satt({ rader: forra ? nu.rader.map((ett) => (ett === forra ? rad : ett)) : [...nu.rader, rad] });
    return fel ? null : { id };
  };

  return {
    lage: () => nu,
    vidAndring(cb) {
      lyssnare.add(cb);
      return () => lyssnare.delete(cb);
    },
    async lagg(filer) {
      const uppgifter = new Map(filer.filter(({ name }) => arUppgift(name)).map((fil) => [stammen(fil.name), fil]));
      const nya = filer.filter(({ name }) => !arUppgift(name));
      // En uppgiftsfil som kommer efter sin film: filmen läses en gång till.
      const iListan = nu.rader.flatMap(({ id, filnamn }) => {
        const fil = filmer.get(id);
        const stam = stammen(filnamn);
        return fil && uppgifter.has(stam) && !nya.some(({ name }) => stammen(name) === stam) ? [fil] : [];
      });
      const alla = [...iListan, ...nya];
      satt({ overtaliga: 0, ensamma: [...uppgifter.keys()].filter((stam) => !alla.some(({ name }) => stammen(name) === stam)).length });

      const vantar: { id: string; fil: File }[] = [];
      let overtaliga = 0;
      for (const fil of alla) {
        const svar = taEmot(fil);
        if (svar === 'full') overtaliga++;
        else if (svar) vantar.push({ id: svar.id, fil });
      }
      if (overtaliga > 0) satt({ overtaliga });
      // En i taget: varje film läses hel in i minnet när avtrycket räknas.
      for (const { id, fil } of vantar) {
        if (!filmer.has(id)) continue;
        try {
          const klipp = await lasKlippet(id, fil, uppgifter.get(stammen(fil.name)) ?? null, lasare);
          svara({ id, filnamn: fil.name, lage: 'klar', klipp });
        } catch (fel) {
          const { kod, mening } = fel instanceof Nekad ? fel : new Nekad('gar-inte');
          svara({ id, filnamn: fil.name, lage: 'fel', fel: kod, mening });
        }
      }
    },
    taBort(id) {
      slapp(id);
      satt({ rader: nu.rader.filter((rad) => rad.id !== id) });
    },
    tom() {
      filmer.clear();
      satt({ rader: [], overtaliga: 0, ensamma: 0 });
    },
    async hamta(adress) {
      const fil = filmer.get(adress);
      if (!fil) throw new Error('Klippet är borttaget.');
      return fil;
    },
  };
}
