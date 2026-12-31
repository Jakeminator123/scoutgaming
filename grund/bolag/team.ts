// Bolagets team: lista, bjud in, byt roll, stäng av och släpp in.
//
// Varje skrivning tar bolagets lås ensamt, prövar rätten och läser sedan. Så räknas medlemmarna aldrig på gamla rader.
import type { Tx } from '@scout/grund-databas';
import {
  type Aktor, type Brev, fornyaInbjudan, hittaKonto, KontoFel, kontonamn, type Ratt, skapaInbjudet,
} from '@scout/grund-konton';
import { maskeraEpost, normaliseraEpost, scoutHarRatt } from '@scout/grund-konton/regler';
import { type Bolagsroll, bolagsrollHarRatt, farAndraMedlem, type Teamhandling } from './behorighet.ts';
import { kravScout, lasBolagEnsam } from './bolag.ts';
import { BolagsFel } from './fel.ts';
import { skrivJournal } from './journal.ts';
import { provaBolag } from './krav.ts';
import { andraMedlem, laggTillMedlem, lasMedlem, lasMedlemmar } from './medlemmar.ts';
import type { Bolag, Handling, Kannetecken, Medlem, Medlemsrad, Medlemsval, Vem } from './typer.ts';

/**
 * Namnet kommer ur kontot. far är tom i ett avstängt bolag och för den som bara får läsa. epost och tillagd är null för den
 * som inte får läsa journalen.
 */
export async function lasTeam(tx: Tx, aktor: Aktor, operatorId: string): Promise<readonly Medlem[]> {
  const { bolag, vem, bevis } = await provaBolag(tx, aktor, operatorId, 'team.lasa');
  const rader = await lasMedlemmar(tx, bolag.id);
  const ids = rader.map(({ kontoId }) => kontoId);
  const namn = await kontonamn(tx, bevis, ids);
  const kannetecken = await lasKannetecken(tx, ids, { aktor, bolag, vem });
  return rader.map((rad) => somMedlem(rad, namn.get(rad.kontoId)!.visningsnamn, { aktor, bolag, vem, kannetecken }));
}

/**
 * null: kontot har redan ett lösenord och blev medlem direkt. En öppen inbjudan får en ny länk. Ytan svarar likadant för
 * båda och skickar brevet efter commit. Den sjätte på en timme ger for_manga. Varje fall står i prov/team.test.ts.
 */
export async function bjudIn(
  tx: Tx,
  aktor: Aktor,
  u: { operatorId: string; epost: string; roll: Bolagsroll; requestId: string },
): Promise<Brev | null> {
  const epost = normaliseraEpost(u.epost);
  if (epost === null || !arRoll(u.roll)) throw new BolagsFel('ogiltigt');
  const { roll, requestId } = u;
  await lasBolagEnsam(tx, u.operatorId);
  const { bolag, vem } = await provaBolag(tx, aktor, u.operatorId, 'team.bjud_in');
  if (!farAndraMedlem(vem, { roll, sigSjalv: false }, 'bjud_in')) throw new BolagsFel('nekad');
  if (roll === 'admin') kravScout(tx, aktor, 'team.administrator');
  await kravUnderTaket(tx, bolag.id, aktor.kontoId);

  // Länkens tid räknas från databasens klocka, som i Scouts egna inbjudningar.
  const { nu } = (await tx.query<{ nu: Date }>('SELECT clock_timestamp() AS nu')).rows[0]!;
  const operatorId = bolag.id;
  const gemensamt = { operatorId, aktor, requestId };
  const detalj = { roll, epost: maskeraEpost(epost) };
  const brev = (lank: string): Brev => ({ till: epost, slag: 'invite', lank, mottagare: 'operator', bolag: bolag.namn, roll });
  const laggTill = async (kontoId: string, lage: 'invited' | 'active'): Promise<void> => {
    const ny = await laggTillMedlem(tx, { operatorId, kontoId, roll, lage });
    const handling: Handling = lage === 'invited' ? 'member.invited' : 'member.added';
    await skrivJournal(tx, { ...gemensamt, handling, slag: 'member', id: kontoId, fore: null, efter: ny.revision, detalj });
  };

  const konto = await hittaKonto(tx, { namn: epost });
  if (!konto) {
    const ny = await skapaInbjudet(tx, { epost, roll: 'operator', skapadAv: aktor.kontoId, nu });
    await laggTill(ny.konto.id, 'invited');
    return brev(ny.lank);
  }
  if (konto.roll !== 'operator' || konto.status !== 'active') throw new BolagsFel('ogiltigt');
  if (konto.id === aktor.kontoId) throw new BolagsFel('nekad');
  // Bara ett konto utan lösenord låses. Två administratörer som bjuder in varandra väntar då aldrig på varandra.
  // null: personen hann välja sitt lösenord medan vi väntade på låset, och kontot är klart.
  const lank = konto.klart ? null : await fornyaInbjudan(tx, { kontoId: konto.id, skapadAv: aktor.kontoId, nu });
  // Läses efter kontots lås. Före det kan raden just vara på väg att bli aktiv.
  const medlem = await lasMedlem(tx, operatorId, konto.id);
  if (!medlem) {
    await laggTill(konto.id, lank === null ? 'active' : 'invited');
    return lank === null ? null : brev(lank);
  }
  // Ett nej rullar tillbaka transaktionen, så den gamla länken gäller då fortfarande. En återkallad inbjudan som är
  // insläppt igen står som active utan lösenord, och behöver också en ny länk.
  const oppen = medlem.lage === 'invited' || (lank !== null && medlem.lage === 'active');
  if (!oppen || medlem.roll !== roll) throw new BolagsFel('finns');
  if (lank === null) {
    // Inbjudan hann gå ut innan personen valde lösenord med ett annat bolags länk. Nu blir hon medlem direkt.
    const efter = await andraMedlem(tx, { ...medlem, operatorId }, { lage: 'active' });
    await skrivJournal(tx, {
      ...gemensamt, handling: 'member.added', slag: 'member', id: konto.id, fore: medlem.revision, efter: efter.revision, detalj,
    });
    return null;
  }
  await skrivJournal(tx, {
    ...gemensamt, handling: 'account.link_sent', slag: 'account', id: konto.id, fore: null, efter: null,
    detalj: { slag: 'invite', epost: detalj.epost },
  });
  return brev(lank);
}

const HOGST_I_TIMMEN = 5;
/** Allt som bjudIn skriver. En ny medlem utan brev räknas också. */
const INBJUDNINGAR: readonly Handling[] = ['member.invited', 'member.added', 'account.link_sent'];

/**
 * Högst fem inbjudningar i timmen per person och bolag, räknade i journalen under bolagets lås. Ruttens tak: 'inbjudan'
 * räknar personen över alla bolag, men en rutt kan glömma det. Det som rullas tillbaka har ingen rad och räknas inte.
 */
async function kravUnderTaket(tx: Tx, operatorId: string, kontoId: string): Promise<void> {
  // Den femte raden bakifrån. När den är en timme gammal finns det plats för en till.
  const { rows: [femte] } = await tx.query<{ vanta: number }>(
    `SELECT ceil(extract(epoch FROM at + interval '1 hour' - clock_timestamp()))::int AS vanta FROM identity.journal
     WHERE operator_id = $1 AND actor_id = $2 AND action = ANY($3::text[]) AND at > clock_timestamp() - interval '1 hour'
     ORDER BY at DESC OFFSET $4 LIMIT 1`,
    [operatorId, kontoId, INBJUDNINGAR, HOGST_I_TIMMEN - 1],
  );
  // KontoFel, så att svaret blir detsamma som från ruttens tak, med Retry-After.
  if (femte) throw new KontoFel('for_manga', { vanta: femte.vanta });
}

/** Bara Scout. Rollen byts bara på en aktiv medlem. */
export async function bytMedlemsroll(tx: Tx, aktor: Aktor, u: Medlemsval & { roll: Bolagsroll }): Promise<Medlem> {
  const { roll } = u;
  if (!arRoll(roll)) throw new BolagsFel('ogiltigt');
  return andra(tx, aktor, u, {
    ratt: 'team.roll', handling: 'roll', nyRoll: roll, fran: ['active'], till: { roll }, journal: 'member.role',
    detalj: (fore) => ({ roll: { fran: fore.roll, till: roll } }),
  });
}

/** En aktiv eller inbjuden medlem stängs av, så att en inbjudan går att dra tillbaka. Bara en avstängd släpps in. */
export async function sattMedlemslage(tx: Tx, aktor: Aktor, u: Medlemsval & { lage: 'active' | 'suspended' }): Promise<Medlem> {
  const { lage } = u;
  if (lage !== 'active' && lage !== 'suspended') throw new BolagsFel('ogiltigt');
  return andra(tx, aktor, u, {
    ratt: 'team.lage', till: { lage }, detalj: ({ roll }) => ({ roll }),
    ...(lage === 'suspended'
      ? { handling: 'avstang', fran: ['active', 'invited'], journal: 'member.suspended' }
      : { handling: 'slapp_in', fran: ['suspended'], journal: 'member.reactivated' }),
  });
}

type Andring = {
  ratt: Ratt;
  handling: Teamhandling;
  nyRoll?: Bolagsroll;
  /** Lägena som medlemmen får ha. */
  fran: readonly Medlem['lage'][];
  till: Parameters<typeof andraMedlem>[2];
  journal: Handling;
  detalj(fore: Medlemsrad): object;
};

/** Nejen kommer alltid i samma ordning: rätten, saknas, nekad, inaktuell, läget och sist den sista administratören. */
async function andra(tx: Tx, aktor: Aktor, u: Medlemsval, a: Andring): Promise<Medlem> {
  await lasBolagEnsam(tx, u.operatorId);
  const { bolag, vem } = await provaBolag(tx, aktor, u.operatorId, a.ratt);
  const fore = await lasMedlem(tx, bolag.id, u.kontoId);
  if (!fore) throw new BolagsFel('saknas');
  if (!farAndraMedlem(vem, { roll: fore.roll, sigSjalv: fore.kontoId === aktor.kontoId }, a.handling, a.nyRoll)) {
    throw new BolagsFel('nekad');
  }
  if (fore.revision !== u.expectedRevision) throw new BolagsFel('inaktuell');
  if (!a.fran.includes(fore.lage)) throw new BolagsFel('nekad');
  const efter = await andraMedlem(tx, { ...fore, operatorId: bolag.id }, a.till);
  await skrivJournal(tx, {
    operatorId: bolag.id, aktor, handling: a.journal, slag: 'member', id: fore.kontoId, fore: fore.revision, efter: efter.revision,
    detalj: a.detalj(fore), requestId: u.requestId,
  });
  const konto = await hittaKonto(tx, { id: fore.kontoId });
  const kannetecken = await lasKannetecken(tx, [fore.kontoId], { aktor, bolag, vem });
  return somMedlem(efter, konto!.visningsnamn, { aktor, bolag, vem, kannetecken });
}

const arRoll = (varde: unknown): varde is Bolagsroll => varde === 'admin' || varde === 'member';

type Lasare = { aktor: Aktor; bolag: Bolag; vem: Vem };

/**
 * Adressen står i bolagets egna rader om inbjudningar, hur gamla de än är. Raderna läses därför bara åt den som får läsa
 * journalen, och aldrig ur ett annat bolag. bolag och vem kommer ur provaBolag.
 */
async function lasKannetecken(tx: Tx, ids: readonly string[], { aktor, bolag, vem }: Lasare): Promise<ReadonlyMap<string, Kannetecken>> {
  const farLasa = aktor.slag === 'scout'
    ? scoutHarRatt(aktor.roll, aktor.vy, 'journal.lasa')
    : vem !== 'scout' && bolagsrollHarRatt(vem.roll, 'journal.lasa');
  if (!farLasa) return new Map();
  const { rows } = await tx.query<{ id: string; tillagd: Date; epost: string | null }>(
    `SELECT m.account_id AS id, m.created_at AS tillagd, (
       SELECT j.detail->>'epost' FROM identity.journal j
       WHERE j.subject_kind IN ('member', 'account') AND j.subject_id = m.account_id::text AND j.operator_id = m.operator_id
         AND j.action = ANY($3::text[]) AND jsonb_typeof(j.detail->'epost') = 'string'
       ORDER BY j.id DESC LIMIT 1
     ) AS epost
     FROM identity.operator_memberships m WHERE m.operator_id = $1 AND m.account_id = ANY($2::uuid[])`,
    [bolag.id, ids, INBJUDNINGAR],
  );
  // En maskerad adress maskas till sig själv. Skulle en hel stå i journalen stannar den här.
  return new Map(rows.map(({ id, tillagd, epost }) => [id, { tillagd, epost: epost === null ? null : maskeraEpost(epost) }]));
}

function somMedlem(rad: Medlemsrad, visningsnamn: string, las: Lasare & { kannetecken: ReadonlyMap<string, Kannetecken> }): Medlem {
  const mal = { roll: rad.roll, sigSjalv: rad.kontoId === las.aktor.kontoId };
  const annanRoll = rad.roll === 'admin' ? 'member' : 'admin';
  const mojliga: Readonly<Record<Medlem['lage'], readonly Teamhandling[]>> = {
    invited: ['avstang'], active: ['roll', 'avstang'], suspended: ['slapp_in'],
  };
  const far = las.bolag.lage === 'active'
    ? mojliga[rad.lage].filter((handling) => farAndraMedlem(las.vem, mal, handling, handling === 'roll' ? annanRoll : undefined))
    : [];
  const { epost, tillagd } = las.kannetecken.get(rad.kontoId) ?? { epost: null, tillagd: null };
  return { kontoId: rad.kontoId, visningsnamn, roll: rad.roll, lage: rad.lage, revision: rad.revision, far, epost, tillagd };
}
