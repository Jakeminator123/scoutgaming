// Läsningen till Kontrollera kortleken hos bolaget. Sidan ritar bara.
import { type Bolag, minaBolag } from '@scout/grund-bolag';
import { lasSpelbordet, type Spelbordet } from '../../../../../../delar/kortleken.ts';
import type { Bolagslage } from '../../../../../../delar/med-bolag.ts';

/** null för ett okänt spel och för ett annat bolags. Sidan svarar 404. */
export async function lasKortlekssidan({ tx, aktor, bolag, delar }: Bolagslage): Promise<(Spelbordet & { bolag: Bolag; harFlera: boolean }) | null> {
  const bordet = await lasSpelbordet(tx, aktor, bolag.id, delar.spel ?? '');
  return bordet && { ...bordet, bolag, harFlera: (await minaBolag(tx, aktor)).length > 1 };
}
