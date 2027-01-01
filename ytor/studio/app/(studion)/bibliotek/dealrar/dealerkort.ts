// Ett kort i Dina dealrar: var dealern finns, bildens adress och det som hindrar att den raderas. Ren kod.
import type { Dealerpost, Dealerslag } from '@scout/innehall-dockor/format';
import { studioadress } from '../../../../steg.ts';
import { dealrar as ord } from '../../../../texter/dealrar.ts';
import type { Dealerspel, Dealerunderlag } from './dealerunderlag.ts';

/** Varför dealern inte går att radera. Servern prövar det igen vid trycket. */
export type Hinder =
  | { readonly slag: 'person' }
  | { readonly slag: 'scener'; readonly scener: readonly { readonly id: string; readonly namn: string }[]; readonly spel: readonly Dealerspel[] };

export type Dealerkort = {
  readonly id: string;
  readonly namn: string;
  readonly slag: Dealerslag;
  readonly lage: Dealerpost['lage'];
  /** Raden under namnet. */
  readonly rad: string;
  /** Null när dealern inte har någon bild, eller när lagret inte går att nå härifrån. */
  readonly bild: string | null;
  /** En låst scen har dealern, eller så är den `enda`. Då frågar Ta ur listan först. */
  readonly fragarForst: boolean;
  /** Den enda som går att lägga ut. Utan den går ingen ny scen att lägga ut, hur många andra dockor som än är klara. */
  readonly enda: boolean;
  readonly hinder: Hinder | null;
  /** Namnen på scenerna som bara har dealern i sitt utkast. De behöver en ny dealer om den raderas. */
  readonly utkast: readonly string[];
};

/** En privat fil hämtas genom studions egen rutt, som prövar kontot. En publik ligger i lagret, och `lagret` är början på dess adress. */
function bildadress(bild: Dealerpost['bild'], lagret: string | null): string | null {
  if (bild === null) return null;
  if (bild.store === 'blob') return studioadress(`/api/fil/${bild.id}`);
  return lagret === null ? null : `${lagret}/${bild.path}`;
}

/** Alla korten, i dörrens ordning. */
export function dealerkorten({ dealrar }: Pick<Dealerunderlag, 'dealrar'>, lagret: string | null): readonly Dealerkort[] {
  return dealrar.map(({ id, namn, slag, lage, medPerson, bild, scener, spel, laggsUt }) => {
    const lasta = scener.filter(({ versioner }) => versioner.length > 0);
    const enda = laggsUt && lage === 'klar';
    return {
      id,
      namn,
      slag,
      lage,
      rad: [`${ord.slag[slag]}.`, ord.finns(scener.length, spel.length), ...(lage === 'ur-listan' ? [ord.urListanRad] : [])].join(' '),
      bild: bildadress(bild, lagret),
      fragarForst: lasta.length > 0 || enda,
      enda,
      hinder: medPerson
        ? { slag: 'person' }
        : lasta.length > 0 ? { slag: 'scener', scener: lasta.map((scen) => ({ id: scen.id, namn: scen.namn })), spel } : null,
      utkast: scener.filter(({ versioner }) => versioner.length === 0).map((scen) => scen.namn),
    };
  });
}

/** Raderna överst i rutan Radera dealern. Två scener får heta lika, och en rad räcker då för båda. */
export function raderingensFoljder(hinder: Hinder | null, utkast: readonly string[]): readonly string[] {
  if (hinder !== null) return [hinder.slag === 'person' ? ord.radera.medPerson : ord.radera.last];
  return [ord.radera.allt, ...new Set(utkast.map(ord.radera.utkast)), ord.radera.slutgiltigt];
}
