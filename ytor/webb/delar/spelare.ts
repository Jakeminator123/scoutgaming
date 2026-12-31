// Vem som tittar, till spelarens huvud. Går det inte att läsa blir läget fel, och sidan ritas ändå.
import type { Tx } from '@scout/grund-databas';
import { egetBevis, lasEgenProfil, provaSida, type SpelarAktor } from '@scout/grund-konton';
import { spelarkonto } from '@scout/grund-planbok/rapport';
import { headers } from 'next/headers.js';
import { cache } from 'react';
import { harKaka } from '../kakor.ts';
import { app } from '../miljo.ts';
import { type Sprak, valjSprak } from '../texter/sprak.ts';

/** sprak är profilens. saldo är hela ören. null: saldot gick inte att läsa, och visas som ett streck. */
export type Spelaren = { namn: string; sprak: Sprak; saldo: number | null; valuta: string | null };
export type Huvudlage = { lage: 'utloggad' | 'fel' } | ({ lage: 'inne' } & Spelaren);
export type Spelarprov = (huvuden: Headers) => Promise<{ nej: 'logga_in' | 'nekad' | 'fel' } | { data: Spelaren }>;

/** Utan spelarens kaka frågas aldrig databasen. Kastar aldrig. */
export async function lasSpelaren(huvuden: Headers, prova: Spelarprov = provaSpelaren): Promise<Huvudlage> {
  if (!harKaka(huvuden, 'player')) return { lage: 'utloggad' };
  try {
    const utfall = await prova(huvuden);
    if ('data' in utfall) return { lage: 'inne', ...utfall.data };
    return { lage: utfall.nej === 'logga_in' ? 'utloggad' : 'fel' };
  } catch (fel) {
    // Bara slaget: felets egen text kan bära uppgifter om spelaren.
    console.error(`Spelarens huvud kunde inte läsas: ${fel instanceof Error ? fel.name : 'okänt fel'}`);
    return { lage: 'fel' };
  }
}

/** Spelarens egna uppgifter i sidans öppna läsning. bolagId är null när kontot saknas i plånboken. */
export async function lasHuvudet(tx: Tx, aktor: SpelarAktor): Promise<Spelaren & { bolagId: string | null }> {
  const { visningsnamn, sprak } = await lasEgenProfil(tx, aktor);
  const konto = await spelarkonto(tx, egetBevis(tx, aktor));
  return { namn: visningsnamn, sprak, saldo: konto?.saldo ?? null, valuta: konto?.valuta ?? null, bolagId: konto?.bolagId ?? null };
}

/** Sidans språk: profilens för den som är inne, annars webbläsarens. */
export function sprakHos(spelare: Huvudlage, huvuden: Headers): Sprak {
  return valjSprak(huvuden, spelare.lage === 'inne' ? spelare.sprak : undefined);
}

/** Vem som tittar, och sidans språk. Fliken och sidan delar en läsning. */
export const lasVem = cache(async (): Promise<{ spelare: Huvudlage; sprak: Sprak }> => {
  const huvuden = await headers();
  const spelare = await lasSpelaren(huvuden);
  return { spelare, sprak: sprakHos(spelare, huvuden) };
});

// Inre -----------------------------------------------------------------------------------------------------------

// Vägen är alltid /lobby, också i bolagets lobby: huvudet är detsamma, och sidans egen adress avgör inget här.
const provaSpelaren: Spelarprov = (huvuden) =>
  provaSida(app(), { yta: 'player' }, { huvuden, vag: '/lobby' }, async (tx, aktor) => {
    const { bolagId: _, ...spelaren } = await lasHuvudet(tx, aktor);
    return spelaren;
  });
