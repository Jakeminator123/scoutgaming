// Journalen: den slutna listan över handlingar, och att skriva en rad. Läsningen ligger i journallasning.ts.
import { kanoniskJson } from '@scout/grund-databas';
import { type Journalrad, type Journalskrivare, kravOmlast } from '@scout/grund-konton';
import { BolagsFel } from './fel.ts';
import type { Handling } from './typer.ts';

/** Allt som får stå i detaljerna till orden med ett krav: ett id eller ett avtryck, ett tal, eller en kod ur en fast lista. */
const FALT = {
  dealerId: 'id', personId: 'id', sceneId: 'id', samtyckeId: 'id', jobbId: 'id', filId: 'id', avtryck: 'id',
  version: 'tal', sceneVersion: 'tal', antal: 'tal', krediter: 'tal',
  filslag: ['docka', 'film', 'bild'],
} as const satisfies Readonly<Record<string, 'id' | 'tal' | readonly string[]>>;

/** bolag är sant när raden bär ett bolags id. Då ser det bolagets administratör den, med detaljerna. */
type Krav = { bolag: boolean; falt: readonly (keyof typeof FALT)[] };
const scouts = (...falt: Krav['falt']): Krav => ({ bolag: false, falt });

/**
 * En ny handling utan rad är ett typfel. account.create skrivs av 002-forsta-konto.sql. Orden med ett krav bär aldrig
 * text: journalen går inte att rensa, så ett namn där hade överlevt personens radering.
 */
const HANDLINGAR: Readonly<Record<Handling, true | Krav>> = {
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
  'person.erased': scouts('jobbId'),
  'scene.released': scouts('dealerId', 'version', 'antal'),
  'game.followed': { bolag: true, falt: ['sceneId', 'sceneVersion', 'version'] },
  'clip.withdrawn': scouts('dealerId', 'version'),
  'clip.removed': scouts('dealerId', 'version'),
  'person.created': scouts(),
  'person.consented': scouts('samtyckeId'),
  'person.withdrawn': scouts('samtyckeId'),
  'person.erasure_started': scouts('jobbId'),
  'dealer.received': scouts('personId', 'jobbId', 'filId', 'avtryck', 'filslag', 'version'),
  'dealer.approved': scouts('avtryck', 'version'),
  'purchase.approved': scouts('dealerId', 'personId', 'jobbId', 'krediter'),
  'dealer.person_denied': scouts('filId', 'avtryck', 'filslag'),
  'dealer.person_linked': scouts('personId'),
  'dealer.retired': scouts(),
  'dealer.removed': scouts('antal'),
  'take.removed': scouts('dealerId', 'version'),
  'dealer.created': scouts(),
  'purchase.resolution_started': scouts('dealerId', 'personId', 'jobbId'),
};

export const JOURNALHANDLINGAR: readonly Handling[] = Object.freeze(Object.keys(HANDLINGAR) as Handling[]);

/** Vem som handlade. Tabellen har ingen kolumn för det, så det står i detaljerna. */
function avsandare({ aktor }: Journalrad): object {
  return aktor.slag === 'scout' ? { slag: aktor.slag, roll: aktor.roll, vy: aktor.vy } : { slag: aktor.slag };
}

/**
 * Den enda som skriver i journalen från koden. En okänd handling, ett trasigt requestId och en aktör som inte är omläst
 * i transaktionen är fel i koden och kastar, liksom en rad som bryter mot ordets krav. Den som väljer lösenord med en
 * länk kan bara aktivera medlemskap.
 */
export const skrivJournal: Journalskrivare = async (tx, rad) => {
  const { aktor, handling } = rad;
  if (!Object.hasOwn(HANDLINGAR, handling) || !UUID.test(rad.requestId)) throw new BolagsFel('lagring');
  const krav = HANDLINGAR[handling as Handling];
  if (krav !== true && !foljer(krav, rad)) throw new BolagsFel('lagring');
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
const AVTRYCK = /^[0-9a-f]{64}$/;

const arId = (varde: unknown): boolean => typeof varde === 'string' && (UUID.test(varde) || AVTRYCK.test(varde));

/** Fältet finns för ordet, och värdet är av fältets slag, null eller en lista av sådana. */
function arFalt({ falt }: Krav, namn: string, varde: unknown): boolean {
  const kant = falt.find((en) => en === namn);
  if (kant === undefined) return false;
  const slag: 'id' | 'tal' | readonly string[] = FALT[kant];
  const passar = (en: unknown): boolean => {
    if (en === null) return true;
    if (slag === 'id') return arId(en);
    return slag === 'tal' ? Number.isFinite(en) : slag.includes(en as string);
  };
  return Array.isArray(varde) ? varde.every(passar) : passar(varde);
}

/** Radens slag är ordets första led, så att inte heller det kan bära text. */
function foljer(krav: Krav, { operatorId, handling, slag, id, detalj }: Journalrad): boolean {
  return krav.bolag === (operatorId !== null) && slag === handling.split('.', 1)[0] && arId(id)
    && Object.entries(detalj).every(([namn, varde]) => arFalt(krav, namn, varde));
}
