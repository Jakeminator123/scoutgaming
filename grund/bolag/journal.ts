// Journalen: den slutna listan över handlingar, och att skriva en rad. Läsningen ligger i journallasning.ts.
import { kanoniskJson } from '@scout/grund-databas';
import { type Journalrad, type Journalskrivare, kravOmlast } from '@scout/grund-konton';
import { BolagsFel } from './fel.ts';
import type { Handling } from './typer.ts';

/** En ny handling utan rad är ett typfel. account.create skrivs av 002-forsta-konto.sql. */
const HANDLINGAR: Readonly<Record<Handling, true>> = {
  'operator.created': true,
  'operator.updated': true,
  'operator.suspended': true,
  'operator.activated': true,
  'operator.removed': true,
  'member.invited': true,
  'member.added': true,
  'member.role': true,
  'member.suspended': true,
  'member.reactivated': true,
  'member.activated': true,
  'account.create': true,
  'account.invited': true,
  'account.link_sent': true,
  'account.role': true,
  'account.removed': true,
  'player.created': true,
  'player.blocked': true,
  'player.unblocked': true,
  'player.closed': true,
  'player.password': true,
  'game.created': true,
  'game.published': true,
  'game.opened': true,
  'game.paused': true,
  'game.address': true,
  'game.renamed': true,
  'game.removed': true,
  'scene.assigned': true,
  'scene.revoked': true,
  'person.erased': true,
};

export const JOURNALHANDLINGAR: readonly Handling[] = Object.freeze(Object.keys(HANDLINGAR) as Handling[]);

/** Vem som handlade. Tabellen har ingen kolumn för det, så det står i detaljerna. */
function avsandare({ aktor }: Journalrad): object {
  return aktor.slag === 'scout' ? { slag: aktor.slag, roll: aktor.roll, vy: aktor.vy } : { slag: aktor.slag };
}

/**
 * Den enda som skriver i journalen från koden. En okänd handling, ett trasigt requestId och en aktör som inte är omläst
 * i transaktionen är fel i koden och kastar. Den som väljer lösenord med en länk kan bara aktivera medlemskap.
 */
export const skrivJournal: Journalskrivare = async (tx, rad) => {
  const { aktor, handling } = rad;
  if (!Object.hasOwn(HANDLINGAR, handling) || !UUID.test(rad.requestId)) throw new BolagsFel('lagring');
  if (aktor.slag !== 'lank') kravOmlast(tx, aktor);
  else if (handling !== 'member.activated') throw new BolagsFel('lagring');
  // av läggs sist, så att anroparen aldrig kan skriva över den.
  const detalj = kanoniskJson({ ...rad.detalj, av: avsandare(rad) });
  // Utan RETURNING: rollen studio får lägga till rader men inte läsa dem.
  await tx.query(
    `INSERT INTO identity.journal
       (operator_id, actor_id, action, subject_kind, subject_id, revision_before, revision_after, detail, request_id)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [rad.operatorId, aktor.kontoId, handling, rad.slag, rad.id, rad.fore, rad.efter, detalj, rad.requestId],
  );
};

// Inre -----------------------------------------------------------------------------------------------------------

/** Ett annat värde hade gett ett databasfel, och det fäller hela transaktionen. */
export const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
