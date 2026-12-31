// Journalen hos chefen: 25 rader åt gången, nyast först. Bara chefen når den.
//
// Fältet detalj lämnar aldrig servern: där finns orsaker och maskerad e-post. Undantaget är adressen till den som gjorde
// något och inte har ett eget namn. En rad om en person säger vad som hände, men aldrig vem det gällde.
import { type Bolag, type Handling, type Journalpost, kravBehorighet, lasBolag, lasJournal, type ScoutAktor } from '@scout/grund-bolag';
import { SakertFel, type Tx } from '@scout/grund-databas';
import { kontonamn } from '@scout/grund-konton';
import { lasSpelnamn } from '@scout/grund-publicering';
import { journal as ord } from '../../../texter/chef/journal.ts';
import { lasPersonalen } from '../konton/personal/personalen.ts';
import { utanEpost } from '../konton/spelare.ts';

/**
 * vem är null när kontot inte gick att läsa. om är spelets namn, eller bolagets på en rad om bolaget självt. bolag är bolaget
 * som raden hör till, och null på Scouts egna rader och i ett enda bolags journal.
 */
export type Handelse = { nr: number; vid: Date; vem: string | null; vad: string; om: string | null; bolag: string | null };
/** nasta är sidmärket till de äldre raderna, eller null när de är slut. */
export type Journalsida = { rader: readonly Handelse[]; nasta: number | null };

const RADER_PER_SIDA = 25;
/** Så långt bakåt letas adresserna: tio läsningar med hundra rader. */
const LETA = { sidor: 10, rader: 100 };

/** Sidmärket ur adressen, ?fore=. Ett trasigt värde ger första sidan. */
export function lasFore(sok: URLSearchParams): number | undefined {
  const varde = sok.get('fore') ?? '';
  const nr = /^[1-9]\d{0,15}$/.test(varde) ? Number(varde) : Number.NaN;
  return Number.isSafeInteger(nr) ? nr : undefined;
}

/** bolagId null: alla bolag, också de borttagna. Ett borttaget bolags egen journal går inte att läsa, och kastar. */
export async function lasHandelser(tx: Tx, aktor: ScoutAktor, { bolagId, fore }: { bolagId: string | null; fore?: number | undefined }): Promise<Journalsida> {
  // Beviset för alla bolag ges bara till chefen. Bolagets administratör får läsa sitt eget bolags rader, men inte här.
  const bevis = await kravBehorighet(tx, aktor, null, 'journal.lasa');
  const { rader, nasta } = await lasJournal(tx, aktor, {
    operatorId: bolagId, urval: 'allt', antal: RADER_PER_SIDA, ...(fore === undefined ? {} : { fore }),
  });
  const spelbevis = await kravBehorighet(tx, aktor, bolagId, bolagId === null ? 'rapport.lasa_alla' : 'rapport.lasa');
  const konton = await kontonamn(tx, bevis, rader.flatMap(({ aktorId }) => aktorId ?? []));
  const namnlosa = new Set([...konton].flatMap(([id, { visningsnamn }]) => (visningsnamn === NAMNLOS ? [id] : [])));
  return {
    nasta,
    rader: somHandelser(rader, {
      bolagId,
      konton,
      namnlosa: await lasNamnlosa(tx, aktor, namnlosa, rader[0]?.nr),
      spelen: await lasSpelnamn(tx, spelbevis, rader.flatMap(({ slag, id }) => (slag === 'game' ? id : []))),
      // Ger också de borttagna. Raden om ett bolag bär alltid bolagets eget id.
      bolagen: await lasBolag(tx, rader.flatMap(({ operatorId }) => operatorId ?? [])),
    }),
  };
}

type Namnen = {
  bolagId: string | null;
  konton: ReadonlyMap<string, { visningsnamn: string }>;
  /** Det som står i stället för ett namn som saknas, med kontots id som nyckel. Tom när ingen behöver det. */
  namnlosa: ReadonlyMap<string, string>;
  spelen: ReadonlyMap<string, string>;
  bolagen: ReadonlyMap<string, Pick<Bolag, 'namn'>>;
};

/** Bara fälten i Handelse följer med. En rad ur ett annat bolag än det som frågan gällde stoppar hela sidan. */
export function somHandelser(rader: readonly Journalpost[], { bolagId, konton, namnlosa, spelen, bolagen }: Namnen): readonly Handelse[] {
  if (bolagId !== null && rader.some(({ operatorId }) => operatorId !== bolagId)) throw new SakertFel('lagring', 503);
  const vem = (aktorId: string | null): string | null => {
    const namn = konton.get(aktorId ?? '')?.visningsnamn;
    if (namn === undefined) return null;
    return namn === NAMNLOS ? (namnlosa.get(aktorId ?? '') ?? ord.utanNamn) : utanEpost(namn);
  };
  return rader.map(({ nr, vid, aktorId, operatorId, handling, slag, id }) => {
    const bolaget = bolagen.get(operatorId ?? '')?.namn ?? null;
    return {
      nr,
      vid,
      // Den som registrerade sig eller tog emot en inbjudan är både den som gjorde det och den som det gällde.
      vem: aktorId === id ? ord.sjalv : vem(aktorId),
      vad: Object.hasOwn(ord.handling, handling) ? ord.handling[handling] : ord.annan,
      om: slag === 'game' ? (spelen.get(id) ?? null) : slag === 'operator' ? bolaget : null,
      bolag: bolagId === null ? bolaget : null,
    };
  });
}

/** Handlingarna som skriver kontots maskerade adress i detalj. De två första är Scouts, och resten bolagets. */
const MED_ADRESS: ReadonlySet<Handling> = new Set<Handling>(['account.invited', 'account.removed', 'member.invited', 'member.added']);

/**
 * Adressen till kontot som raden gäller, maskerad, eller null. En kollega som är borttagen hos Scout får ett ord till: en
 * annan kollega kan ha samma mask.
 */
export function adressUr({ handling, detalj }: Pick<Journalpost, 'handling' | 'detalj'>): string | null {
  if (!MED_ADRESS.has(handling) || !('epost' in detalj) || typeof detalj.epost !== 'string') return null;
  const mask = utanEpost(detalj.epost);
  return handling.startsWith('account.') ? ord.borttagen(mask) : mask;
}

/** Det som står i stället för listan. null: listan har rader. Att den är tom sägs bara när den är läst. */
export function journalbesked(las: Journalsida | null): { fel: boolean; rubrik: string; rad: string | null } | null {
  if (las === null) return { fel: true, ...ord.olast };
  return las.rader.length === 0 ? { fel: false, rubrik: ord.tomt, rad: null } : null;
}

/** De äldre raderna, som en vanlig länk rakt till listan. vag är sidan som listan står på. */
export const aldrelank = (vag: string, nasta: number): string => `${vag}?fore=${nasta}#${JOURNALENS_PLATS}`;
export const JOURNALENS_PLATS = 'journal';

// Inre -----------------------------------------------------------------------------------------------------------

/** Namnet som grund/konton ger ett inbjudet konto. Ingen i personalen kan välja ett eget än. */
const NAMNLOS = 'Inbjuden';

/**
 * Den maskerade adressen för varje konto utan eget namn. Personalen läses som på sidan Personal. Bolagets folk och de som är
 * borttagna hos Scout letas upp i journalen, bakåt från raden nyast: inbjudan är alltid äldre än det som kontot har gjort.
 * Ett konto vars inbjudan ligger längre bak än LETA saknas i svaret.
 */
async function lasNamnlosa(tx: Tx, aktor: ScoutAktor, konton: ReadonlySet<string>, nyast: number | undefined): Promise<ReadonlyMap<string, string>> {
  if (konton.size === 0) return new Map();
  const svaret = new Map((await lasPersonalen(tx, aktor)).map(({ id, namn }) => [id, namn]));
  const kvar = new Set([...konton].filter((id) => !svaret.has(id)));
  let fore = nyast ?? null;
  for (let sida = 0; sida < LETA.sidor && kvar.size > 0 && fore !== null; sida += 1) {
    // Alla bolag: en kollega hos Scout är inbjuden utan bolag, och bolagets folk kan vara med i flera.
    const last = await lasJournal(tx, aktor, { operatorId: null, urval: 'allt', antal: LETA.rader, fore });
    for (const post of last.rader) {
      const adress = kvar.has(post.id) ? adressUr(post) : null;
      if (adress === null) continue;
      svaret.set(post.id, adress);
      kvar.delete(post.id);
    }
    fore = last.nasta;
  }
  return svaret;
}
