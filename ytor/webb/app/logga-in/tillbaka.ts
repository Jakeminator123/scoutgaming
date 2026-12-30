// Ren kod: vart en inloggad går, och vad /logga-in ska visa. En adress utifrån skickas aldrig vidare som den kom.
import { arBolagsslug } from '@scout/grund-bolag/slug';
import type { Vy, Yta } from '@scout/grund-konton/regler';
import { lasSpeladress, speladress } from '@scout/grund-publicering/adress';
import { hittaSida } from '../../adress.ts';
import { SIDOR, type Sidrad } from '../../sidor.ts';

/** Ett konto på sin yta. vyer är tom för alla utom Scout. */
export type Inloggad = { yta: Yta; vyer: readonly Vy[] };
export type Lage = { slag: 'stangt' } | { slag: 'vidare'; till: string } | { slag: 'formular' };

const RADER: readonly Sidrad[] = SIDOR;
const VYNS_SIDA: Readonly<Record<Vy, string>> = { chef: '/chef', utvecklare: '/studio' };
const LANGST = 1000;

const byggd = (vag: string): boolean => RADER.some((rad) => rad.vag === vag && !rad.kommer);
const under = (vag: string, rot: string): boolean => vag === rot || vag.startsWith(`${rot}/`);

/** Kontots första sida. */
export function start({ yta, vyer }: Inloggad): string {
  if (yta === 'operator') return '/spelbolag';
  if (yta === 'player') return byggd('/lobby') ? '/lobby' : '/';
  const [vy, fler] = vyer;
  return vy !== undefined && fler === undefined && byggd(VYNS_SIDA[vy]) ? VYNS_SIDA[vy] : '/logga-in/roll';
}

/** Återvägen när kontot får se sidan, annars kontots start. */
export function landning(inne: Inloggad, till: string | null): string {
  const mal = lasMal(till);
  return mal && farGa(inne, mal) ? mal.adress : start(inne);
}

/** klar: alla inställningar finns. inne: ytorna där besökarens session gäller, aldrig bara en kaka. */
export function avgorLage({ klar, till, inne }: { klar: boolean; till: string | null; inne: readonly Inloggad[] }): Lage {
  if (!klar) return { slag: 'stangt' };
  const mal = lasMal(till);
  // Sidan hör till en yta: bara en inloggning där räknas. Annars visas formuläret, så att den som har två konton kan byta.
  const skydd = mal?.skydd ?? 'oppen';
  const vem = skydd === 'oppen' ? inne[0] : inne.find(({ yta }) => yta === skydd.yta);
  const vidare = vem && landning(vem, till);
  // Startsidan har varken namn eller Logga ut. Där hade spelaren fastnat, så tills lobbyn finns visas formuläret.
  return vidare && vidare !== '/' ? { slag: 'vidare', till: vidare } : { slag: 'formular' };
}

// Inre -----------------------------------------------------------------------------------------------------------

type Mal = Pick<Sidrad, 'vag' | 'skydd'> & { adress: string };

/**
 * En byggd sida ur listan, eller ett spelbords adress. null för allt annat. Sökvägen jämförs ordagrant, led för led:
 * en annan värd, //, \, %, blanktecken och styrtecken passar ingen sida och inget spelbord.
 */
function lasMal(till: string | null): Mal | null {
  if (till === null || till.length > LANGST || till.includes('#')) return null;
  const delning = till.indexOf('?');
  const stig = delning < 0 ? till : till.slice(0, delning);
  const namn = [...new URLSearchParams(delning < 0 ? '' : till.slice(delning + 1)).keys()];
  if (new Set(namn).size !== namn.length) return null;

  const sida = hittaSida(till);
  if (sida) {
    const { rad, adress } = sida;
    const bolag = rad.vag.split('/').indexOf('[bolag]');
    return rad.kommer || (bolag >= 0 && !arBolagsslug(stig.split('/')[bolag])) ? null : { vag: rad.vag, skydd: rad.skydd, adress };
  }
  const bord = lasSpeladress(stig);
  return bord && { vag: stig, skydd: { yta: 'player' }, adress: speladress(bord) };
}

function farGa({ yta, vyer }: Inloggad, { vag, skydd }: Mal): boolean {
  if (vag === '/' || under(vag, '/logga-in') || under(vag, '/visning')) return false;
  if (skydd === 'oppen') return yta === 'player';
  if (skydd.yta !== yta) return false;
  return skydd.yta !== 'scout' || (skydd.vy === 'valfri' ? vyer.length > 0 : vyer.includes(skydd.vy));
}
