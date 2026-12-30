// Ren kod: vart en inloggad går, och vad /logga-in ska visa. En adress utifrån skickas aldrig vidare som den kom.
import { arBolagsslug } from '@scout/grund-bolag/slug';
import type { Vy, Yta } from '@scout/grund-konton/regler';
import { lasSpeladress, speladress } from '@scout/grund-publicering/adress';
import { arStudions, hittaSida } from '../../adress.ts';
import { SIDOR, type Sidrad, type Sidvag } from '../../sidor.ts';

/** Ett konto på sin yta. vyer är tom för alla utom Scout. */
export type Inloggad = { yta: Yta; vyer: readonly Vy[] };
/** Om studion går att nå. Filen når webbläsaren, så servern skickar bara ett ja eller nej, aldrig adressen. */
export type Oppet = { studion: boolean };
export type Lage = { slag: 'stangt' } | { slag: 'vidare'; till: string } | { slag: 'formular' };

const RADER: readonly Sidrad[] = SIDOR;
const VYNS_SIDA: Readonly<Record<Vy, string>> = { chef: '/chef', utvecklare: '/studio' };
const LANGST = 1000;
const SPELBORDET: Sidvag = '/[bolag]/[spel]/[spelbord]';
/** Studion prövar själv om sidan finns. Här prövas bara formen: små bokstäver, siffror och bindestreck, utan sökfråga. */
const STUDIOVAG = /^\/studio(?:\/[a-z0-9-]+)*$/;
const STUDIONS_SKYDD: Sidrad['skydd'] = { yta: 'scout', vy: 'utvecklare', ratt: 'innehall.lasa' };

const byggd = (vag: string): boolean => RADER.some((rad) => rad.vag === vag && !rad.kommer);
const under = (vag: string, rot: string): boolean => vag === rot || vag.startsWith(`${rot}/`);

/** Kontots första sida. */
export function start({ yta, vyer }: Inloggad, { studion }: Oppet): string {
  if (yta === 'operator') return '/spelbolag';
  if (yta === 'player') return byggd('/lobby') ? '/lobby' : '/';
  const [vy, fler] = vyer;
  if (vy === undefined || fler !== undefined) return '/logga-in/roll';
  const oppen = vy === 'utvecklare' ? studion : byggd(VYNS_SIDA[vy]);
  return oppen ? VYNS_SIDA[vy] : '/logga-in/roll';
}

/** Återvägen när kontot får se sidan, annars kontots start. */
export function landning(inne: Inloggad, till: string | null, oppet: Oppet): string {
  const mal = lasMal(till, oppet);
  return mal && farGa(inne, mal) ? mal.adress : start(inne, oppet);
}

/** klar: alla inställningar finns. inne: ytorna där besökarens session gäller, aldrig bara en kaka. */
export function avgorLage({ klar, till, inne, studion }: { klar: boolean; till: string | null; inne: readonly Inloggad[]; studion: boolean }): Lage {
  if (!klar) return { slag: 'stangt' };
  const mal = lasMal(till, { studion });
  // Sidan hör till en yta: bara en inloggning där räknas. Annars visas formuläret, så att den som har två konton kan byta.
  const sidans = mal && ytanFor(mal);
  const vem = sidans ? inne.find(({ yta }) => yta === sidans) : inne[0];
  const vidare = vem && landning(vem, till, { studion });
  // Startsidan har varken namn eller Logga ut. Där hade den inloggade fastnat, så ingen skickas dit.
  return vidare && vidare !== '/' ? { slag: 'vidare', till: vidare } : { slag: 'formular' };
}

// Inre -----------------------------------------------------------------------------------------------------------

type Mal = Pick<Sidrad, 'vag' | 'skydd'> & { adress: string };

/**
 * En byggd sida ur listan, en sida i studion eller ett spelbords adress. null för allt annat. Sökvägen jämförs ordagrant, led för led:
 * en annan värd, //, \, %, blanktecken och styrtecken passar inget av dem.
 */
function lasMal(till: string | null, { studion }: Oppet): Mal | null {
  if (till === null || till.length > LANGST || till.includes('#')) return null;
  const delning = till.indexOf('?');
  const stig = delning < 0 ? till : till.slice(0, delning);
  const namn = [...new URLSearchParams(delning < 0 ? '' : till.slice(delning + 1)).keys()];
  if (new Set(namn).size !== namn.length) return null;

  if (arStudions(stig)) return studion && STUDIOVAG.test(till) ? { vag: '/studio', skydd: STUDIONS_SKYDD, adress: till } : null;
  // Spelbordet prövas av publiceringen, som också känner spelen. Raden i listan räcker inte, varken före eller efter att sidan finns.
  const bord = lasSpeladress(stig);
  if (bord) return { vag: SPELBORDET, skydd: { yta: 'player' }, adress: speladress(bord) };
  const sida = hittaSida(till);
  if (!sida || sida.rad.kommer || sida.rad.vag === SPELBORDET) return null;
  const { rad, adress } = sida;
  const bolag = rad.vag.split('/').indexOf('[bolag]');
  return bolag >= 0 && !arBolagsslug(stig.split('/')[bolag]) ? null : { vag: rad.vag, skydd: rad.skydd, adress };
}

/** Ytan som återvägen hör till. En öppen sida dit farGa släpper en spelare, som lobbyerna, är spelarens. null: ingen ytas. */
function ytanFor(mal: Mal): Yta | null {
  if (mal.skydd !== 'oppen') return mal.skydd.yta;
  return farGa({ yta: 'player', vyer: [] }, mal) ? 'player' : null;
}

function farGa({ yta, vyer }: Inloggad, { vag, skydd }: Mal): boolean {
  if (vag === '/' || under(vag, '/logga-in') || under(vag, '/visning')) return false;
  if (skydd === 'oppen') return yta === 'player';
  if (skydd.yta !== yta) return false;
  return skydd.yta !== 'scout' || (skydd.vy === 'valfri' ? vyer.length > 0 : vyer.includes(skydd.vy));
}
