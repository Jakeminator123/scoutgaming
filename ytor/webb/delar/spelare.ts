// Vem som tittar, till spelarens huvud. Går det inte att läsa blir läget fel, och sidan ritas ändå.
import { egetBevis, lasEgenProfil, provaSida } from '@scout/grund-konton';
import { spelarkonto } from '@scout/grund-planbok/rapport';
import { harKaka } from '../kakor.ts';
import { app } from '../miljo.ts';

/** saldo är hela ören. null: saldot gick inte att läsa, och visas som ett streck. */
type Spelaren = { namn: string; saldo: number | null; valuta: string | null };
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

// Vägen är alltid /lobby, också i bolagets lobby: huvudet är detsamma, och sidans egen adress avgör inget här.
const provaSpelaren: Spelarprov = (huvuden) =>
  provaSida(app(), { yta: 'player' }, { huvuden, vag: '/lobby' }, async (tx, aktor) => {
    const { visningsnamn } = await lasEgenProfil(tx, aktor);
    const konto = await spelarkonto(tx, egetBevis(tx, aktor));
    return { namn: visningsnamn, saldo: konto?.saldo ?? null, valuta: konto?.valuta ?? null };
  });
