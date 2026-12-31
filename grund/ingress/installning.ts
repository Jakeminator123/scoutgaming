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

/**
 * Tecken på att processen går i molnet. NODE_ENV prövas för sig, eftersom det har andra värden på den egna datorn.
 * De två sista är maskinen under Vercel: VERCEL* syns bara när projektet är inställt så.
 */
const MOLNETS_TECKEN = [
  'VERCEL', 'VERCEL_ENV', 'VERCEL_REGION', 'VERCEL_URL', 'VERCEL_PROJECT_PRODUCTION_URL', 'VERCEL_GIT_COMMIT_SHA',
  'RENDER', 'RENDER_SERVICE_ID', 'RENDER_GIT_COMMIT',
  'AWS_LAMBDA_FUNCTION_NAME', 'LAMBDA_TASK_ROOT',
] as const;

/** Det enda som skiljer lägena: vilka adresser som godtas, och när de två är samma mottagare. */
type Lage = Readonly<{ godtas: (adress: URL) => boolean; krockar: (publik: URL, spelserver: URL) => boolean }>;

const PA_NATET: Lage = {
  godtas: ({ protocol, hostname }) => protocol === 'https:' && !EGEN_DATOR.has(hostname),
  krockar: (publik, spelserver) => publik.origin === spelserver.origin,
};
/** På den egna datorn är alla tre värdnamnen samma maskin, så där skiljer bara porten. */
const LOKALT: Lage = {
  godtas: ({ protocol, hostname, port }) => protocol === 'http:' && EGEN_DATOR.has(hostname) && port !== '',
  krockar: (publik, spelserver) => publik.port === spelserver.port,
};

/** Värdet ska vara exakt adressens origin. Då nekas också sökväg, användarnamn, lösenord och ett avslutande snedstreck. */
function lasAdress(miljo: Miljo, variabel: (typeof VARIABLER)[number], lage: Lage): URL {
  const varde = miljo[variabel] ?? '';
  // URL.parse ger null. new URL kastar ett fel som bär värdet.
  const adress = URL.parse(varde);
  if (adress?.origin !== varde || !lage.godtas(adress)) throw new IngressFel('ingress_ogiltig', variabel);
  return adress;
}

function las(miljo: Miljo, lage: Lage): Ingress | null {
  const osatta = VARIABLER.filter((variabel) => !miljo[variabel]);
  if (osatta.length === VARIABLER.length) return null;
  if (osatta[0]) throw new IngressFel('ingress_saknas', osatta[0]);

  const publik = lasAdress(miljo, 'PUBLIK_ADRESS', lage);
  const spelserver = lasAdress(miljo, 'SPELSERVER_ADRESS', lage);
  if (lage.krockar(publik, spelserver)) throw new IngressFel('ingress_ogiltig', 'SPELSERVER_ADRESS');
  const hemlighet = miljo['INGRESS_HEMLIGHET'] ?? '';
  if (!HEMLIGHET.test(hemlighet)) throw new IngressFel('ingress_ogiltig', 'INGRESS_HEMLIGHET');
  return { publikAdress: publik.origin, spelserverAdress: spelserver.origin, hemlighet };
}

/**
 * null när ingen av de tre är satt. Kastar IngressFel när några men inte alla är satta eller när något är fel.
 * En tom sträng räknas som osatt, eftersom miljön i Vercel kan ge en sådan.
 */
export function lasIngress(miljo: Miljo): Ingress | null {
  return las(miljo, PA_NATET);
}

/**
 * Som lasIngress, men båda adresserna ska vara http på den egna datorn, med var sin port. null när ingen av de tre är satt.
 * Kastar ingress_ogiltig för INGRESS_LAGE när miljön har ett tecken på produktion, före allt annat.
 * Anropas bara när INGRESS_LAGE är exakt lokalt. Läget gissas aldrig ur adresserna.
 */
export function lasLokalIngress(miljo: Miljo): Ingress | null {
  // Namnen läses ett och ett. Miljön räknas aldrig upp.
  if (miljo['NODE_ENV'] === 'production' || MOLNETS_TECKEN.some((namn) => miljo[namn])) {
    throw new IngressFel('ingress_ogiltig', 'INGRESS_LAGE');
  }
  return las(miljo, LOKALT);
}
