// Två exakta adresser och hemligheten, ur en miljö som skickas in.

export type Ingress = Readonly<{ publikAdress: string; spelserverAdress: string; hemlighet: string }>;

/** variabel är namnet på det som saknas eller är fel, aldrig värdet. */
export class IngressFel extends Error {
  readonly kod: 'ingress_saknas' | 'ingress_ogiltig';
  readonly variabel: string;

  constructor(kod: IngressFel['kod'], variabel: string) {
    super(`${variabel} ${kod === 'ingress_saknas' ? 'saknas' : 'är ogiltig'}.`);
    this.name = 'IngressFel';
    this.kod = kod;
    this.variabel = variabel;
  }
}

type Miljo = Readonly<Record<string, string | undefined>>;

const VARIABLER = ['PUBLIK_ADRESS', 'SPELSERVER_ADRESS', 'INGRESS_HEMLIGHET'] as const;
const EGEN_DATOR = new Set(['localhost', '127.0.0.1', '[::1]']);
/** Synlig ASCII utan blanksteg, så att ett tecken är en byte och värdet går oförändrat genom ett huvud. */
const HEMLIGHET = /^[\x21-\x7e]{32,}$/;

/** Värdet ska vara exakt adressens origin. Då nekas också sökväg, användarnamn, lösenord och ett avslutande snedstreck. */
function lasAdress(miljo: Miljo, variabel: (typeof VARIABLER)[number]): string {
  const varde = miljo[variabel] ?? '';
  // URL.parse ger null. new URL kastar ett fel som bär värdet.
  const adress = URL.parse(varde);
  if (adress?.protocol !== 'https:' || adress.origin !== varde || EGEN_DATOR.has(adress.hostname)) {
    throw new IngressFel('ingress_ogiltig', variabel);
  }
  return varde;
}

/**
 * null när ingen av de tre är satt. Kastar IngressFel när några men inte alla är satta eller när något är fel.
 * En tom sträng räknas som osatt, eftersom miljön i Vercel kan ge en sådan.
 */
export function lasIngress(miljo: Miljo): Ingress | null {
  const osatta = VARIABLER.filter((variabel) => !miljo[variabel]);
  if (osatta.length === VARIABLER.length) return null;
  if (osatta[0]) throw new IngressFel('ingress_saknas', osatta[0]);

  const publikAdress = lasAdress(miljo, 'PUBLIK_ADRESS');
  const spelserverAdress = lasAdress(miljo, 'SPELSERVER_ADRESS');
  if (spelserverAdress === publikAdress) throw new IngressFel('ingress_ogiltig', 'SPELSERVER_ADRESS');
  const hemlighet = miljo['INGRESS_HEMLIGHET'] ?? '';
  if (!HEMLIGHET.test(hemlighet)) throw new IngressFel('ingress_ogiltig', 'INGRESS_HEMLIGHET');
  return { publikAdress, spelserverAdress, hemlighet };
}
