// Bolagets team på servern: läsningen till sidan, och inbjudan från chefens och bolagets rutt. Brevet skickas efter commit, och
// länken står bara i brevet.
import {
  type Aktor, bjudIn, type Bolag, BolagsFel, type Bolagsroll, type Handling, type Journalpost, lasJournal, lasTeam, type Medlem,
} from '@scout/grund-bolag';
import { SakertFel, type Tx } from '@scout/grund-databas';
import { type Brev, type Mejl, type Svar, svar } from '@scout/grund-konton';
import { mejl } from '../miljo.ts';

/** Det bjudIn skriver i journalen: en rad för varje inbjudan, med kontots id. */
const INBJUDAN: ReadonlySet<Handling> = new Set<Handling>(['member.invited', 'member.added', 'account.link_sent']);
/** Så många rader läses, de nyaste först. */
const ANTAL = 100;

/** sedd är journalens nyaste rad när sidan lästes. Skicka igen skickar den tillbaka. Den är 0 för den som inte får läsa journalen. */
export type Teamet = { team: readonly Medlem[]; sedd: number };

export async function lasTeamet(tx: Tx, aktor: Aktor, bolagId: string, farLasaJournalen: boolean): Promise<Teamet> {
  // Journalen före teamet. Hinner någon bjuda in emellan är sedd för gammal, och det ger ett nej och aldrig ett brev för mycket.
  const rader = farLasaJournalen ? await lasRader(tx, aktor, bolagId) : [];
  return { team: await lasTeam(tx, aktor, bolagId), sedd: rader[0]?.nr ?? 0 };
}

/** igen: null är en ny inbjudan. Annars sidans sedd, och då får en öppen inbjudan en ny länk. Den förra slutar gälla. */
export type Inbjudan = { epost: string; roll: Bolagsroll; igen: number | null };

/**
 * Bolaget ska vara låst, som i medBolag och medBolagHosChefen: då bjuder ingen annan in medan det här körs. Ett nej rullar
 * tillbaka den nya länken, så att den förra gäller:
 *
 * - inbjuden: inbjudan är öppen, och Skicka igen ger en ny länk.
 * - finns: personen är redan med eller avstängd, eller har en inbjudan som bara Scout får röra. Skicka igen hjälper inte.
 * - inaktuell: någon annan hann skicka en länk sedan sidan lästes. Två tryck ger annars två brev, och länken i det första är död.
 *
 * Svaret är detsamma när kontot redan är klart och inget brev behövs. Annars syns det vilka adresser som har ett konto.
 */
export async function bjudInEnGang(
  { tx, aktor, bolag, begaran }: { tx: Tx; aktor: Aktor; bolag: Bolag; begaran: string },
  { epost, roll, igen }: Inbjudan,
  brevet: Mejl | null = mejl(),
): Promise<() => Promise<Svar>> {
  const fore = (await lasRader(tx, aktor, bolag.id))[0]?.nr ?? 0;
  const bjud = (vald: Bolagsroll): Promise<Brev | null> => bjudIn(tx, aktor, { operatorId: bolag.id, epost, roll: vald, requestId: begaran });
  let brev: Brev | null;
  let annanRoll = false;
  try {
    brev = await bjud(roll);
  } catch (fel) {
    // Den öppna inbjudan kan ha den andra rollen. Den behåller sin roll: bara chefen når båda, och hennes val gäller en ny.
    if (!(fel instanceof BolagsFel) || fel.kod !== 'finns' || aktor.slag !== 'scout') throw fel;
    brev = await bjud(roll === 'admin' ? 'member' : 'admin');
    annanRoll = true;
  }

  const rader = await lasRader(tx, aktor, bolag.id);
  const skriven = rader.find((rad) => rad.nr > fore && rad.aktorId === aktor.kontoId && INBJUDAN.has(rad.handling));
  if (!skriven) throw new BolagsFel('lagring');
  if (igen === null) {
    if (annanRoll || skriven.handling === 'account.link_sent') throw new SakertFel('inbjuden', 409);
  } else if (skickadEfter(igen, rader, skriven)) {
    throw new BolagsFel('inaktuell');
  }
  return async () => svar(200, { skickat: brevet !== null && (brev === null || (await brevet.skicka(brev)).skickat) });
}

// Inre -----------------------------------------------------------------------------------------------------------

const lasRader = async (tx: Tx, aktor: Aktor, operatorId: string): Promise<readonly Journalpost[]> =>
  (await lasJournal(tx, aktor, { operatorId, urval: 'allt', antal: ANTAL })).rader;

/** Fick personen en länk efter sedd? Når raderna inte tillbaka dit är svaret ja: sidan är för gammal för att veta. */
function skickadEfter(sedd: number, rader: readonly Journalpost[], skriven: Journalpost): boolean {
  if (rader.length === ANTAL && rader.at(-1)!.nr > sedd) return true;
  return rader.some((rad) => rad !== skriven && rad.nr > sedd && rad.id === skriven.id && INBJUDAN.has(rad.handling));
}
