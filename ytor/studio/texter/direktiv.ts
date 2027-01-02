// Orden för det ägaren skriver på ett kort i steg 3: hur dealern gör, stämningen, och det som bara en variant har. Stämningarnas ord
// står i stamningar.ts.
import type { Valfel, Valhandelse } from '../delar/klippforsok.ts';
import { klippval } from './klippval.ts';

const KVAR = 'Den ligger kvar här.';
/** När en text inte kom fram. Fältet har den kvar. */
const TEXTFEL: Partial<Record<Valfel, string>> = {
  krock: 'Texten ändrades på ett annat ställe, så din är inte sparad. Välj vilken som ska gälla.',
  borta: `Rutan finns inte längre, så texten är inte sparad. ${KVAR}`,
  utloggad: 'Du är utloggad, och texten är inte sparad. Kopiera den, ladda om sidan och logga in igen.',
  oklart: `Vi vet inte om texten sparades. ${KVAR}`,
  utan_svar: `Vi fick inget svar, så texten är kanske inte sparad. ${KVAR}`,
  gick_inte: `Det gick inte att spara texten. ${KVAR}`,
};
/** När ett val på kortet inte kom fram. */
const VALFEL: Partial<Record<Valfel, string>> = {
  krock: 'Det här ändrades på ett annat ställe, så inget sparades. Här står det som gäller nu.',
  borta: 'Rutan finns inte längre. Inget är ändrat.',
};
const ALLTID: Partial<Record<Valfel, string>> = {
  valj_stamning: 'Stämningen som är sparad här finns inte längre. Välj en annan först, så går resten att spara.',
  raderas: 'Personen bakom dealern raderas, så det går inte att ändra något här.',
  nekad: 'Ditt konto får inte ändra det här.',
};

export const direktiv = {
  rubrik: 'Direktiv',
  galler: 'Det du skriver styr inget som spelas förrän nästa Lägg ut.',
  text: 'Så här gör dealern',
  exempel: 'Till exempel: ser på spelaren och ler.',
  stamning: 'Stämning',
  ingen: 'Ingen',
  /** Under en sparad stämning som inte går att välja längre. */
  okandStamning: 'Den som är vald finns inte längre. Byter du går den inte att få tillbaka.',
  flerVal: 'Fler val',
  /** Ett annat ord än stämningen Lugn, som står i samma ruta. Tagningsplanen har samma. */
  lugn: 'Passar när någon funderar',
  lugnRad: 'Då får dealern göra det här medan en spelare väljer.',
  /** I stället för fälten, på en ruta som inte har något kort att skriva på. */
  gickInteHar: 'Här går det inte att skriva hur dealern ska göra än.',
  sparat: 'Sparat.',
  sparaIgen: 'Spara texten igen',
  kvar: (antal: number): string => (antal === 0 ? 'Fältet är fullt.' : `${antal} tecken kvar`),
  /** Det som läses upp. Bara vid några få steg, så att varje tangent inte avbryter. */
  kvarUpplast: (hogst: number): string => (hogst === 0 ? 'Fältet är fullt.' : `Högst ${hogst} tecken kvar.`),

  // Ett kort på rutan som inget av dealerns klipp ligger på.
  rutans: 'Skrivet på rutan',
  rutansRad: 'Det här hör till rutan och inte till klippet som visas ovanför.',

  // En variant. Tomt betyder kortets.
  hurOfta: 'Hur ofta',
  /** Läses upp efter etiketten, för flera klipp kan ha samma fält. */
  forKlippet: (namn: string): string => ` för ${namn}`,
  egenText: 'Så här gör dealern i det här klippet',
  somKortet: 'Samma som kortet',
  textSomKortet: 'Tomt: samma text som kortet. Blir klippet förval gäller alltid kortets text och stämning.',
  styrs: 'Får styras',
  styrsRad: 'Den som leder spelet får be om klippet när stämningen passar. Det går inte att använda än.',
  slutord: 'Slutord',
  slutordRad: 'Skiljer klippet från de andra, till exempel tappa-kort.',
  slutordFel: 'Skriv högst 40 tecken: a till z, siffror och bindestreck.',

  // När någon annan har sparat en annan text.
  krocken: 'Två texter',
  sparadNu: 'En annan text är redan sparad',
  ingenText: 'Ingen text',
  behallMin: 'Behåll min text',
  taSparade: 'Ta den sparade',

  /** Det som hände. `medText` är sant när en text ligger kvar osparad i fältet. */
  hande: (medText: boolean) => (hande: Valhandelse): string => {
    if (hande.slag === 'angrat') return 'Det senaste är ångrat.';
    const orden = hande.slag === 'fel' ? (medText ? TEXTFEL[hande.fel] : VALFEL[hande.fel]) ?? ALLTID[hande.fel] : undefined;
    return orden ?? klippval.hande(hande);
  },
} as const;
