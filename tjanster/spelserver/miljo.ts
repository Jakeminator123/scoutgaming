// Prövar varje variabel i miljön och stoppar med dess namn, aldrig värdet.
import { provaAdress } from '@scout/grund-databas';
import { type Ingress, IngressFel, lasIngress } from '@scout/grund-ingress';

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
}>;

type Miljo = Readonly<Record<string, string | undefined>>;

const PORT = /^[1-9]\d{0,4}$/;
const COMMIT = /^[0-9a-f]{40}$/i;
/** Samma former som i verktyg/utrullning.ts, som skriver de två variablerna. */
const VARD = /^[a-z\d][a-z\d.-]{0,252}$/;
const NAMN = /^[a-z_][\w-]{0,62}$/i;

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

function lasIngressen(miljo: Miljo): Ingress {
  try {
    const ingress = lasIngress(miljo);
    if (ingress) return ingress;
  } catch (fel) {
    if (fel instanceof IngressFel) throw new StartFel(fel.kod, fel.variabel);
    throw fel;
  }
  // Webben klarar sig utan ingress. Spelservern gör det aldrig: utan den är varje anrop osignerat.
  throw new StartFel('ingress_saknas', 'PUBLIK_ADRESS');
}

function lasDatabasen(miljo: Miljo, produktion: boolean): Startmiljo['databas'] {
  const variabel = 'SPELSERVER_DATABAS_URL';
  const adress = las(miljo, variabel, /^/, true)!;
  try {
    provaAdress(adress);
  } catch {
    throw new StartFel('miljo_ogiltig', variabel);
  }
  return Object.freeze({
    adress,
    vantadVard: las(miljo, 'SPELSERVER_DATABAS_VARD', VARD, produktion),
    vantatNamn: las(miljo, 'SPELSERVER_DATABAS_NAMN', NAMN, produktion),
  });
}

/** Kastar StartFel. Rollen, värden och namnet jämförs i startkontroll.ts. */
export function lasMiljo(miljo: Miljo): Startmiljo {
  const produktion = las(miljo, 'NODE_ENV', /^production$/) !== null;
  const commit = las(miljo, 'SPELSERVER_COMMIT', COMMIT) ?? las(miljo, 'RENDER_GIT_COMMIT', COMMIT);
  return Object.freeze({
    port: lasPort(miljo),
    vard: produktion ? '0.0.0.0' : '127.0.0.1',
    produktion,
    ingress: lasIngressen(miljo),
    databas: lasDatabasen(miljo, produktion),
    commit: commit?.toLowerCase() ?? null,
  });
}
