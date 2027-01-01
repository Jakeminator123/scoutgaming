// Den enda listan över webbens sidor. En ny sida är en ny rad här, och prov/sidor.test.ts jämför listan med filerna.
import { arBolagsslug } from '@scout/grund-bolag/slug';
import type { Ratt, Vy, Yta } from '@scout/grund-konton/regler';

/** Scouts sidor säger också vyn och rätten. valfri är kontots första vy. */
export type Skydd = 'oppen' | { yta: 'scout'; vy: Vy | 'valfri'; ratt: Ratt } | { yta: Exclude<Yta, 'scout'> };
export type Sidrad = {
  /** En platshållare är ett helt led: /spelbolag/[bolag] */
  vag: string;
  /** Sökfrågorna som sidan läser. Resten når den aldrig. */
  sok: readonly string[];
  skydd: Skydd;
  /** Filen finns inte än. */
  kommer?: true;
};
/** En rutts egen rad, RUTT i rutt.ts bredvid route.ts. Den säger samma skydd som koden, till provet av varje rutt. */
export type Ruttrad = {
  vag: `/api/${string}`;
  metod: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  skydd: Skydd;
};

/** Sidan dit länken i ett mejl går. */
export const LANKVAG = '/logga-in/valj-losenord';

export const SIDOR = [
  { vag: '/', sok: [], skydd: 'oppen' },
  { vag: '/logga-in', sok: ['till', 'byt'], skydd: 'oppen' },
  { vag: LANKVAG, sok: ['t'], skydd: 'oppen' },
  // Den enda raden med valfri: båda vyerna har rätten bolag.lasa.
  { vag: '/logga-in/roll', sok: [], skydd: { yta: 'scout', vy: 'valfri', ratt: 'bolag.lasa' } },

  { vag: '/chef', sok: ['dagar', 'valuta'], skydd: { yta: 'scout', vy: 'chef', ratt: 'oversikt.lasa' } },
  { vag: '/chef/bolag', sok: [], skydd: { yta: 'scout', vy: 'chef', ratt: 'bolag.lasa' } },
  { vag: '/chef/konton', sok: ['sok'], skydd: { yta: 'scout', vy: 'chef', ratt: 'spelare.lasa' } },
  { vag: '/chef/bolag/[bolag]', sok: ['dagar', 'valuta'], skydd: { yta: 'scout', vy: 'chef', ratt: 'bolag.lasa' } },
  { vag: '/spelbolag', sok: [], skydd: { yta: 'operator' } },
  { vag: '/spelbolag/[bolag]', sok: ['utlagt', 'sparat'], skydd: { yta: 'operator' } },
  { vag: '/spelbolag/[bolag]/rapport', sok: ['dagar', 'valuta'], skydd: { yta: 'operator' } },
  { vag: '/spelbolag/[bolag]/team', sok: [], skydd: { yta: 'operator' } },

  { vag: '/visning', sok: [], skydd: 'oppen' },
  { vag: '/visning/studio', sok: [], skydd: 'oppen' },
  { vag: '/visning/studio/[steg]', sok: ['bakgrund', 'bord'], skydd: 'oppen' },

  { vag: '/lobby', sok: ['bolag', 'bord'], skydd: 'oppen' },
  { vag: '/profil', sok: [], skydd: { yta: 'player' } },
  { vag: '/historik', sok: [], skydd: { yta: 'player' } },
  // Ett bolag är ett eget första led. Next väljer alltid en sida med fast namn före det.
  { vag: '/[bolag]', sok: ['bord'], skydd: 'oppen' },
  { vag: '/[bolag]/[spel]/[spelbord]', sok: [], skydd: { yta: 'player' } },
  { vag: '/logga-in/registrera', sok: ['bolag', 'till'], skydd: 'oppen' },
  { vag: '/chef/bolag/nytt', sok: [], skydd: { yta: 'scout', vy: 'chef', ratt: 'bolag.skapa' } },
  { vag: '/chef/bolag/[bolag]/team', sok: [], skydd: { yta: 'scout', vy: 'chef', ratt: 'team.lasa' } },
  { vag: '/spelbolag/[bolag]/nytt', sok: [], skydd: { yta: 'operator' } },
  { vag: '/spelbolag/[bolag]/spel/[spel]', sok: [], skydd: { yta: 'operator' } },
  { vag: '/chef/konton/personal', sok: [], skydd: { yta: 'scout', vy: 'chef', ratt: 'konto.lasa' } },
  { vag: '/chef/konton/[spelare]', sok: [], skydd: { yta: 'scout', vy: 'chef', ratt: 'spelare.lasa' } },
  { vag: '/chef/bolag/[bolag]/installningar', sok: ['fore'], skydd: { yta: 'scout', vy: 'chef', ratt: 'bolag.lasa' } },
  { vag: '/chef/bolag/journal', sok: ['fore'], skydd: { yta: 'scout', vy: 'chef', ratt: 'journal.lasa' } },
  { vag: '/logga-in/glomt', sok: ['till'], skydd: 'oppen' },
  { vag: '/chef/bolag/[bolag]/spel/[spel]/kortleken', sok: ['sko'], skydd: { yta: 'scout', vy: 'chef', ratt: 'skobevis.lasa' } },
  { vag: '/spelbolag/[bolag]/spel/[spel]/kortleken', sok: ['sko'], skydd: { yta: 'operator' } },
] as const satisfies readonly Sidrad[];

const RADER: readonly Sidrad[] = SIDOR;

type Rad = (typeof SIDOR)[number];
type Ytor = { [R in Exclude<Rad, { skydd: 'oppen' }> as R['vag']]: R['skydd']['yta'] };
export type Sidvag = Rad['vag'];
export type Oppenvag = Extract<Rad, { skydd: 'oppen' }>['vag'];
export type Skyddadvag = keyof Ytor;
/** Ytan som en skyddad sida hör till. */
export type YtaFor<V extends Skyddadvag> = Ytor[V];

/** Bolagets egen lobby. RangeError när bolaget har fel form eller heter som en sida. */
export function lobbyadress(slug: string): string {
  if (!arBolagsslug(slug)) throw new RangeError('Bolagets adress har fel form');
  return `/${slug}`;
}

/** false så länge raden har kommer. Då visas ingen länk dit. */
export function finns(vag: Sidvag): boolean {
  return RADER.some((rad) => rad.vag === vag && !rad.kommer);
}
