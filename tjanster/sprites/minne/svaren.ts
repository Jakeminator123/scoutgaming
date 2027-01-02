// De sparade svaren, under frågans id: minne/svar/<id>.json. Samma fråga igen ger samma svar, också efter en omstart.
// Ett sparat svar är inte ett minne: det lämnas bara ut till samma fråga och ligger kvar i SVARET_SPARAS_MS.
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import type { Disk } from '../disk.ts';
import { provaGlomHosDealer, provaSamtalssvar, provaTystnad, SVARET_SPARAS_MS, type GlomHosDealer, type Samtalssvar, type Tystnad } from '../kontrakt.ts';
import { arAntal, felkod, lasFil, logga, skrivFil, taBort } from './fil.ts';
import { traffar, type Glomd } from './glomskan.ts';

export type Post = {
  /** Då frågan kom fram första gången. */
  readonly kom: number;
  /** Summan av frågan. Den saknas när spelaren har glömts: då är bara id:t kvar. */
  readonly summa?: string | undefined;
  readonly vem?: GlomHosDealer | undefined;
  /** Saknas medan svaret skrivs, och när det avbröts innan något var klart. */
  readonly besked?: Samtalssvar | Tystnad | undefined;
};

function provaPost(varde: unknown): Post | null {
  const { kom, summa, vem, besked } = varde as Post;
  if (!arAntal(kom)) return null;
  if (summa === undefined) return { kom };
  const provad = provaSamtalssvar(besked);
  const tyst = provaTystnad(besked);
  const spelaren = provaGlomHosDealer(vem);
  const hel = provad.ok ? provad.varde : tyst.ok ? tyst.varde : null;
  return typeof summa === 'string' && hel && spelaren.ok ? { kom, summa, vem: spelaren.varde, besked: hel } : null;
}

export type Svaren = ReturnType<typeof skapaSvaren>;

/** Läser det som ligger på disken en gång, vid start. En trasig fil stoppar inte starten: bara dess id står kvar, som använt. */
export function skapaSvaren(disk: Disk | null, nu: () => number) {
  const mapp = disk && join(disk.mapp('minne'), 'svar');
  const poster = new Map<string, Post>();
  const filen = (id: string): string | null => mapp && join(mapp, `${id}.json`);

  function kasta(id: string): void {
    poster.delete(id);
    try {
      const fil = filen(id);
      if (fil) taBort(fil);
    } catch (fel) {
      logga({ handelse: 'gammalt_svar_ligger_kvar', kod: felkod(fel) });
    }
  }

  const slut = (post: Post): boolean => Math.abs(nu() - post.kom) >= SVARET_SPARAS_MS;

  function lagg(id: string, post: Post): void {
    if (!poster.has(id)) setTimeout(kasta, post.kom + SVARET_SPARAS_MS - nu(), id).unref();
    poster.set(id, post);
  }

  function lasIn(namn: string): void {
    if (!mapp) return;
    const id = namn.split('.')[0]!;
    // En halv skrivning blev aldrig ett svar.
    if (namn !== `${id}.json`) return taBort(join(mapp, namn));
    const fil = join(mapp, namn);
    const post = lasFil(fil, provaPost);
    if (post && slut(post)) return kasta(id);
    lagg(id, post ?? { kom: nu() });
    if (post) return;
    // En trasig fil kan ha ord om vem som helst, så bara id:t får stå kvar.
    taBort(fil);
    skrivFil(fil, { kom: nu() });
  }
  const forsok = <T>(gor: () => T): T | undefined => {
    try {
      return gor();
    } catch (fel) {
      if (felkod(fel) !== 'ENOENT') logga({ handelse: 'svaret_gick_inte_att_lasa', kod: felkod(fel) });
      return undefined;
    }
  };
  for (const namn of (mapp && forsok(() => readdirSync(mapp))) || []) forsok(() => lasIn(namn));

  return {
    hamta(id: string): Post | undefined {
      const post = poster.get(id);
      if (!post || !slut(post)) return post;
      kasta(id);
      return undefined;
    },

    /** Frågan har kommit fram. Det står bara i arbetsminnet tills det finns ett svar. */
    borja(id: string, summa: string, vem: GlomHosDealer): Post {
      const post = { kom: nu(), summa, vem };
      lagg(id, post);
      return post;
    },

    spara(id: string, post: Post): void {
      lagg(id, post);
      try {
        const fil = filen(id);
        if (fil) skrivFil(fil, post);
      } catch (fel) {
        logga({ handelse: 'svaret_sparades_inte', kod: felkod(fel) });
      }
    },

    /** Lämnar bara id:t kvar. Kastar när disken säger nej, och då vet posten fortfarande vem den gäller, så att nästa försök hittar den. */
    glom(glomd: Glomd): void {
      let felet: unknown;
      for (const [id, { kom, vem }] of poster) {
        if (!vem || !traffar(glomd, vem)) continue;
        poster.set(id, { kom, vem });
        try {
          const fil = filen(id);
          if (fil) skrivFil(fil, { kom });
          poster.set(id, { kom });
        } catch (fel) {
          felet = fel;
        }
      }
      if (felet) throw felet;
    },
  };
}
