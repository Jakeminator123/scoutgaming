// Orden för valen på ett klipp: Förval, Variant, Välj bort, Ångra, Godkänn och Underkänn. Steg 3 och 4 delar dem.
import type { Besked, Klippval } from '@scout/innehall-rorelsescheman/format';
import type { Klipplage, Valfel, Valhandelse } from '../delar/klippforsok.ts';

/** Det som gäller nu. Läget står alltid i ord, aldrig bara i färg. */
const lagen: Readonly<Record<Klipplage, string>> = {
  forval: 'Förval: spelas',
  variant: 'Variant: turas om med förvalet',
  bortvald: 'Bortvalt: spelas aldrig',
  nytt: 'Nytt: inte granskat',
  'nytt-med': 'Nytt: inte granskat, men spelas redan',
  underkant: 'Underkänt: spelas aldrig',
  'inte-valt': 'Godkänt, inte valt än',
};

const val: Readonly<Record<Klippval, string>> = { forval: 'Förval', variant: 'Variant', bortvald: 'Välj bort' };

const fel: Readonly<Record<Valfel, string>> = {
  krock: 'Något av klippen ändrades på ett annat ställe, så inget sparades. Här står det som gäller nu.',
  borta: 'Klippet finns inte längre. Inget är ändrat.',
  raderas: 'Personen bakom dealern raderas, så klippen går inte att ändra.',
  utloggad: 'Du är utloggad, och inget är ändrat. Ladda om sidan och logga in igen.',
  nekad: 'Ditt konto får inte ändra klippen.',
  oklart: 'Vi vet inte om valet sparades. Här står det som är sparat. Stämmer det inte, välj igen.',
  utan_svar: 'Vi fick inget svar, så raden här kan vara gammal. Välj igen, eller ladda om sidan när nätet är tillbaka.',
  gick_inte: 'Det gick inte att spara. Inget är ändrat.',
  valj_stamning: 'Stämningen som är sparad här finns inte längre. Välj en annan först.',
};

/** Varför klippet inte går att välja på kortet. */
const passarInte: Readonly<Record<Besked, string>> = {
  fel_handling: 'det visar något annat',
  fel_mal: 'det hör till en annan plats eller ett annat kort',
  fel_ankare: 'det börjar eller slutar på ett annat ställe',
  fel_ankarversion: 'handen börjar eller slutar inte likadant som i de andra klippen',
  for_langt: 'det är för långt',
  fel_bordsform: 'det är gjort för ett annat bord',
  fel_kamera: 'det är filmat från ett annat håll',
  sparrad: 'det får inte användas',
};

/** Skälen i en mening, till exempel "det är för långt och det får inte användas". Tom när inget besked har ett ord. */
const skalen = (besked: readonly Besked[]): string =>
  new Intl.ListFormat('sv').format(besked.flatMap((ett) => (Object.hasOwn(passarInte, ett) ? [passarInte[ett]] : [])));

export const klippval = {
  lagen,
  skalen,
  val,
  /** Gruppen med de tre knapparna, för den som lyssnar på sidan. */
  valj: (namn: string): string => `Välj för ${namn}`,
  granska: (namn: string): string => `Granska ${namn}`,
  forklaring: 'Förvalet spelas. En variant spelas ibland i stället. Ett bortvalt klipp spelas aldrig.',
  iStegTre: 'Godkänn klippet på kartan i steg 3 innan du väljer.',
  // Ett eget klipp utan rörelse, när det är förval eller variant. Ett nytt förval gör det till variant, så bara Välj bort hjälper.
  ofardigt: 'Rörelsen är inte färdig. Scenen går inte att lägga ut förrän klippet är bortvalt.',
  godkann: 'Godkänn',
  underkann: 'Underkänn',
  /** Under Mer, där det inte syns vilket klipp knappen hör till. */
  underkannIgen: (namn: string): string => `Underkänn ${namn}`,
  underkannRad: 'Ett underkänt klipp spelas aldrig. Det går att godkänna igen.',
  angra: 'Ångra',
  sparar: 'Sparar …',
  /** Det som hände med försöket, när raden inte själv säger det. */
  hande: (hande: Valhandelse): string => {
    switch (hande.slag) {
      case 'angrat': return 'Det senaste valet är ångrat.';
      case 'fel': return fel[hande.fel];
      case 'flyttat': return 'Klippet ligger nu på det här kortet.';
      case 'passar_inte': {
        const skal = skalen(hande.besked);
        return `Klippet passar inte ${hande.pa === undefined ? 'här' : `på ${hande.pa}`}${skal === '' ? '' : `, för ${skal}`}. Inget är ändrat.`;
      }
    }
  },
  /** Leder till filmen som klippet är gjort av. */
  gorOm: 'Gör om',
  gorOmIgen: (namn: string): string => `Gör om ${namn}`,
  gorOmRad: 'Du kommer till filmen som klippet är gjort av. Flytta strecken och gör klippen igen. Det här klippet ligger kvar.',
} as const;
