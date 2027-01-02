// Prövar varje variabel i miljön och stoppar med dess namn, aldrig värdet.
import { provaAdress } from '@scout/grund-databas';
import { type Ingress, IngressFel, lasIngress, lasLokalIngress } from '@scout/grund-ingress';
import type { Spritesval } from './typer.ts';

/** variabel är namnet på det som saknas eller är fel. orsak är en fast kod eller text som går att skriva ut. */
export class StartFel extends Error {
  override readonly name = 'StartFel';
  readonly kod: string;
  readonly variabel?: string;

  constructor(kod: string, variabel?: string, orsak?: string) {
    super([kod, variabel, orsak].filter((del) => del !== undefined).join(': '));
    this.kod = kod;
    if (variabel !== undefined) this.variabel = variabel;
  }
}

export type Startmiljo = Readonly<{
  port: number;
  /** 0.0.0.0 bara när NODE_ENV är production. */
  vard: '0.0.0.0' | '127.0.0.1';
  produktion: boolean;
  ingress: Ingress;
  databas: Readonly<{
    /** Bär lösenordet. Skrivs aldrig ut. */
    adress: string;
    /** Det som databasen ska vara, eller null när variabeln saknas utanför production. */
    vantadVard: string | null;
    vantatNamn: string | null;
  }>;
  commit: string | null;
  /** Saknas när inga bordsbilder ska skickas. */
  sprites?: Spritesval;
}>;

type Miljo = Readonly<Record<string, string | undefined>>;

const PORT = /^[1-9]\d{0,4}$/;
const COMMIT = /^[0-9a-f]{40}$/i;
/** Det enda värdet: då ska båda adresserna i ingressen och databasen ligga på den egna datorn. */
const LOKALT = /^lokalt$/;
/** Databasens värd så som provaAdress ger den, alltså ::1 utan hakar. */
const EGEN_DATOR = new Set(['localhost', '127.0.0.1', '::1']);
/** Samma former som i verktyg/utrullning.ts, som skriver de två variablerna. */
const VARD = /^[a-z\d][a-z\d.-]{0,252}$/;
const NAMN = /^[a-z_][\w-]{0,62}$/i;
/** Synliga tecken utan blanksteg, så att värdet ryms i ett huvud. Minst 32, som Sprites kräver av nyckeln. */
const HEMLIGHET = /^[\x21-\x7e]{32,}$/;

/** null när variabeln saknas. En tom text räknas som osatt, för värdens inställningar kan ge en sådan. */
function las(miljo: Miljo, variabel: string, monster: RegExp, kravs = false): string | null {
  const varde = miljo[variabel];
  if (varde === undefined || varde === '') {
    if (kravs) throw new StartFel('miljo_saknas', variabel);
    return null;
  }
  if (!monster.test(varde)) throw new StartFel('miljo_ogiltig', variabel);
  return varde;
}

function lasPort(miljo: Miljo): number {
  const port = Number(las(miljo, 'PORT', PORT, true));
  if (port > 65_535) throw new StartFel('miljo_ogiltig', 'PORT');
  return port;
}

function lasIngressen(miljo: Miljo, lokalt: boolean): Ingress {
  try {
    // Det lokala läget nekas av NODE_ENV=production, så med det lyssnar servern alltid på 127.0.0.1.
    const ingress = lokalt ? lasLokalIngress(miljo) : lasIngress(miljo);
    if (ingress) return ingress;
  } catch (fel) {
    if (fel instanceof IngressFel) throw new StartFel(fel.kod, fel.variabel);
    throw fel;
  }
  // Webben klarar sig utan ingress. Spelservern gör det aldrig: utan den är varje anrop osignerat.
  throw new StartFel('ingress_saknas', 'PUBLIK_ADRESS');
}

function lasDatabasen(miljo: Miljo, produktion: boolean, lokalt: boolean): Startmiljo['databas'] {
  const variabel = 'SPELSERVER_DATABAS_URL';
  const adress = las(miljo, variabel, /^/, true)!;
  let vard: string;
  try {
    vard = provaAdress(adress).vard;
  } catch {
    throw new StartFel('miljo_ogiltig', variabel);
  }
  // En server på den egna datorn, med kod som inte är utrullad, ändrar aldrig saldon i en databas på nätet.
  if (lokalt && !EGEN_DATOR.has(vard)) throw new StartFel('miljo_ogiltig', variabel);
  return Object.freeze({
    adress,
    vantadVard: las(miljo, 'SPELSERVER_DATABAS_VARD', VARD, produktion),
    vantatNamn: las(miljo, 'SPELSERVER_DATABAS_NAMN', NAMN, produktion),
  });
}

/**
 * Utan adress är bordsbilden avstängd, och de andra två läses inte. Med den krävs båda. Adressen är https, utom på den egna
 * datorn utanför production: nyckeln, namn och saldon går aldrig i klartext över nätet.
 */
function lasSprites(miljo: Miljo, produktion: boolean): Pick<Startmiljo, 'sprites'> {
  const variabel = 'SPRITES_ADRESS';
  const text = las(miljo, variabel, /^https?:\/\/[^/?#@\\\s]+\/?$/);
  if (text === null) return {};
  const adress = URL.parse(text);
  const egen = !produktion && EGEN_DATOR.has(adress?.hostname.replace(/^\[|\]$/g, '') ?? '');
  if (!adress || (adress.protocol !== 'https:' && !egen)) throw new StartFel('miljo_ogiltig', variabel);
  const nyckel = las(miljo, 'SPRITES_NYCKEL', HEMLIGHET, true)!;
  const referenshemlighet = las(miljo, 'SPRITES_REFERENSHEMLIGHET', HEMLIGHET, true)!;
  // Den som har nyckeln, eller ingressens hemlighet, ska inte kunna räkna fram vilket konto en referens hör till.
  if ([nyckel, miljo['INGRESS_HEMLIGHET']].includes(referenshemlighet)) throw new StartFel('miljo_ogiltig', 'SPRITES_REFERENSHEMLIGHET');
  return { sprites: Object.freeze({ adress: adress.origin, nyckel, referenshemlighet }) };
}

/** Kastar StartFel. Rollen, värden och namnet jämförs i startkontroll.ts. */
export function lasMiljo(miljo: Miljo): Startmiljo {
  const produktion = las(miljo, 'NODE_ENV', /^production$/) !== null;
  const lokalt = las(miljo, 'INGRESS_LAGE', LOKALT) !== null;
  const commit = las(miljo, 'SPELSERVER_COMMIT', COMMIT) ?? las(miljo, 'RENDER_GIT_COMMIT', COMMIT);
  return Object.freeze({
    port: lasPort(miljo),
    vard: produktion ? '0.0.0.0' : '127.0.0.1',
    produktion,
    ingress: lasIngressen(miljo, lokalt),
    databas: lasDatabasen(miljo, produktion, lokalt),
    commit: commit?.toLowerCase() ?? null,
    ...lasSprites(miljo, produktion),
  });
}
