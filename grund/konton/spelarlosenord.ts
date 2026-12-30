// Scout sätter en spelares lösenord. Spelaren loggas ut överallt. Saldot och en pågående runda rörs inte.
import { hashaLosenord, type Tx } from '@scout/grund-databas';
import { kravScoutratt, lasOmAktor } from './aktor.ts';
import { KontoFel } from './fel.ts';
import { lasKontoEnsamt } from './konto.ts';
import { losenordDuger } from './regler.ts';
import { stangSessioner } from './session.ts';
import type { Journalskrivare, ScoutAktor } from './typer.ts';

const LANGSTA_SKAL = 500;

function kravSkal(varde: string): string {
  const skal = varde.trim();
  if (skal === '' || skal.length > LANGSTA_SKAL || /\p{Cc}/u.test(skal)) throw new KontoFel('ogiltigt');
  return skal;
}

export async function sattSpelarlosenord(
  tx: Tx,
  aktor: ScoutAktor,
  u: { kontoId: string; losenord: string; skal: string },
  journal: Journalskrivare,
): Promise<void> {
  const skal = kravSkal(u.skal);
  if (!losenordDuger(u.losenord, 'player')) throw new KontoFel('ogiltigt');
  // Räknas ut före låsen, eftersom det tar en stund.
  const { salt, hash } = await hashaLosenord(u.losenord);

  await lasOmAktor(tx, aktor);
  kravScoutratt(tx, aktor, 'spelare.losenord');
  const konto = await lasKontoEnsamt(tx, u.kontoId);
  if (konto?.roll !== 'player') throw new KontoFel('saknas');
  if (konto.status === 'closed') throw new KontoFel('stangt');
  await tx.query('UPDATE identity.accounts SET password_salt = $2, password_hash = $3 WHERE id = $1', [konto.id, salt, hash]);
  await stangSessioner(tx, { kontoId: konto.id });
  await journal(tx, {
    operatorId: null,
    aktor,
    handling: 'player.password',
    slag: 'account',
    id: konto.id,
    fore: null,
    efter: null,
    detalj: { skal },
    requestId: aktor.begaran,
  });
}
