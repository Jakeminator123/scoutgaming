// Orden på Dina dealrar. Menyn läser rubriken.
import type { Dealerpost, Dealerslag } from '@scout/innehall-dockor/format';
import type { Lagesfel, Raderingsfel } from '../app/(studion)/bibliotek/dealrar/dealertryck.ts';

const slag: Readonly<Record<Dealerslag, string>> = { docka: 'Docka', film: 'Filmdealer' };

const lagen: Readonly<Record<Dealerpost['lage'], string>> = { utkast: 'Inte klar', klar: 'Klar', 'ur-listan': 'Ur listan' };

const medTal = (antal: number, en: string, flera: string): string => `${antal} ${antal === 1 ? en : flera}`;

const lagesfel: Readonly<Record<Lagesfel, string>> = {
  utloggad: 'Du är utloggad. Ladda om sidan och logga in igen.',
  nekad: 'Ditt konto får inte göra det här.',
  borta: 'Dealern finns inte längre. Ladda om sidan.',
  oklart: 'Vi vet inte om det gick. Försök igen.',
  gick_inte: 'Det gick inte. Ladda om sidan och försök igen.',
};

/** Namnet står aldrig i ett fel. Bara de tre första vet att dealern finns kvar. */
const raderingsfel: Readonly<Record<Raderingsfel, string>> = {
  anvands: 'Dealern används nu i en utlagd scen, och inget är raderat.',
  arbete: 'Ett arbete med dealern pågår, och inget är raderat. Försök igen när det är klart.',
  person: 'Dealern hör till en person, och inget är raderat.',
  utloggad: 'Du är utloggad. Ladda om sidan och logga in igen.',
  nekad: 'Ditt konto får inte radera en dealer.',
  borta: 'Dealern finns inte längre. Ladda om sidan.',
  oklart: 'Vi vet inte om dealern raderades. Tryck en gång till. Det görs aldrig två gånger.',
  gick_inte: 'Det gick inte. Ladda om sidan och försök igen.',
};

export const dealrar = {
  rubrik: 'Dina dealrar',
  ingress: 'Alla dealrar, den nyaste först.',
  framme: 'Dealrar',
  tomt: 'Inga dealrar',
  slag,
  lagen,
  /** Var dealern finns. Bara scenerna för den som inte får se spelen. */
  finns: (scener: number, spel: number): string => {
    const delar = [...(scener > 0 ? [medTal(scener, 'scen', 'scener')] : []), ...(spel > 0 ? [medTal(spel, 'spel', 'spel')] : [])];
    return delar.length === 0 ? 'Används inte.' : `Finns i ${delar.join(' och ')}.`;
  },

  urListan: 'Ur listan',
  urListanRad: 'Går inte att välja i nya spel. Spel som har den fortsätter.',
  taUr: 'Ta ur listan',
  taTillbaka: 'Ta tillbaka',
  /** Bara för en dealer som en utlagd scen har, och för den enda som går att lägga ut. */
  taUrFraga: (namn: string): string => `Ta ${namn} ur listan?`,
  taUrFoljder: ['Den går inte att välja i nya spel.', 'Spel som har den fortsätter som förut.', 'Du kan ta tillbaka den när som helst.'],
  endaDealern: 'Det är den enda dealern som går att lägga ut. Ingen ny scen går att lägga ut förrän den är tillbaka.',
  urListanNu: (namn: string): string => `${namn} är ur listan.`,
  tillbaka: (namn: string): string => `${namn} är tillbaka.`,
  lagesfel,

  radera: {
    knapp: 'Radera dealern',
    rubrik: (namn: string): string => `Radera ${namn}?`,
    allt: 'Dealern, namnet och alla dess filer tas bort.',
    utkast: (scen: string): string => `Scenen ${scen} behöver en ny dealer.`,
    slutgiltigt: 'Det går inte att ångra.',
    ja: 'Radera för gott',

    last: 'Dealern går inte att radera, för den finns i utlagda scener.',
    spel: 'Spel',
    scener: 'Scener',
    iStallet: 'Ta den ur listan i stället.',
    medPerson: 'Dealern hör till en person. Den raderas med Radera allt om personen, på steg 1.',

    /** Antalet filer kommer ur serverns svar. Var dealern redan raderad är det noll. */
    raderad: (namn: string, filer: number): string =>
      `${namn} är raderad.${filer > 0 ? ` ${medTal(filer, 'fil', 'filer')} tas bort inom ett par dygn.` : ''}`,
    fel: raderingsfel,
  },

  raderas: {
    rubrik: 'Raderas',
    rad: 'Filerna tas bort av sig själva inom ett par dygn.',
    slag: { docka: 'Raderad docka', film: 'Raderad filmdealer' } satisfies Readonly<Record<Dealerslag, string>>,
    filer: (borta: number, totalt: number): string => `${borta} av ${medTal(totalt, 'fil', 'filer')} är borta.`,
  },
} as const;
