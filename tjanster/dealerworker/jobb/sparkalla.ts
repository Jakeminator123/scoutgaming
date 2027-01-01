// Var jobben som bakar rörelser hämtar spåren: ur mappen med det uppackade paketet på den egna datorn, annars ur det privata lagret.
import { KVITTO } from '@scout/innehall-rorelser/paket/kvitto';
import { lasSparUrLagret } from '@scout/innehall-rorelser/paket/lagret';
import { LISTA } from '@scout/innehall-rorelser/paket/lista';
import { lasSpar, type Paketspar } from '@scout/innehall-rorelser/paket/spar';
import type { Schemarad } from '@scout/innehall-rorelsescheman/format';
import { rorelsemapp } from '../miljo.ts';
import type { Val } from './filer.ts';

/** Spåren som räcker för en rad. Andra klipp kan saknas i svaret. */
export type Sparkalla = (rad: Schemarad, avbryt: AbortSignal) => Promise<Paketspar>;

/** Ur mappen läses hela paketet en gång. Ur lagret läses bara en rads klipp i taget, så att minnet räcker. */
export async function oppnaSparkalla({ db, privat }: Val): Promise<Sparkalla> {
  const mapp = rorelsemapp();
  if (mapp !== null) {
    const hela = await lasSpar(mapp, LISTA, KVITTO);
    return async () => hela;
  }
  return ({ kedja }, avbryt) => lasSparUrLagret({ db, lager: privat }, LISTA, KVITTO, { klipp: kedja.map(({ avtryck }) => avtryck), avbryt });
}

/** Paketet eller ett av dess klipp har fel form, eller är ett annat än listans. Klassen lämnar aldrig innehall/rorelser, bara namnet. */
export const arPaketfel = (fel: unknown): boolean => fel instanceof Error && fel.name === 'Paketfel';
