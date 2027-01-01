// Teamet hos chefen och hos bolaget. Bara inbjudan skiljer: chefen väljer roll, och bolaget bjuder alltid in en läsare.
import type { Bolagsroll, Medlem } from '@scout/grund-bolag';

export const team = {
  rubrik: 'Team',
  /** Hos chefen, som har många bolag. */
  titel: 'Bolagets team',
  ingress: (bolag: string) => `De som arbetar med ${bolag}.`,
  egen: 'Administratören ändrar. Läsaren kan bara titta.',
  avstangt: (bolag: string) => `De som arbetar med ${bolag}. Bolaget är avstängt, så teamet går inte att ändra.`,
  tillbaka: 'Till bolaget',
  olast: 'Kunde inte läsas',

  lista: 'Personer',
  tomt: 'Ingen är med än',
  tomtRad: 'Bjud in den första personen här nedanför.',
  du: 'Du',
  // Ingen kan välja ett eget namn än. Den som får ändra i teamet ser i stället den maskerade adressen, när den går att läsa.
  utanNamn: 'Utan namn',
  /** När två heter likadant. nr är slutet av kontots id, och ändras aldrig. */
  sarskilt: (namn: string, { epost, tillagd, nr }: { epost: string | null; tillagd: string; nr: string }) =>
    `${namn} (${epost === null ? '' : `${epost}, `}tillagd ${tillagd}, nr ${nr})`,
  roll: { admin: 'Administratör', member: 'Läsare' } satisfies Record<Bolagsroll, string>,
  lage: { active: 'Aktiv', invited: 'Inbjuden', suspended: 'Avstängd' } satisfies Record<Medlem['lage'], string>,
} as const;

/** Knappen på raden, frågan efter den och beskedet när det är gjort. */
export const andra = {
  avstang: {
    knapp: 'Stäng av',
    fraga: 'Stänga av personen?',
    foljder: ['Personen når inte bolaget längre.', 'Du kan släppa in personen igen.'],
    klart: 'Personen är avstängd.',
  },
  dra_tillbaka: {
    knapp: 'Dra tillbaka',
    fraga: 'Dra tillbaka inbjudan?',
    foljder: ['Länken i mejlet ger inte längre tillgång till bolaget.', 'Personen står kvar i listan som avstängd.'],
    klart: 'Inbjudan är tillbakadragen.',
  },
  slapp_in: {
    knapp: 'Släpp in',
    fraga: 'Släppa in personen igen?',
    foljder: ['Personen får samma roll som förut.', 'Den som aldrig har valt lösenord behöver också en ny inbjudan.'],
    klart: 'Personen är insläppt igen.',
  },
} as const;

export const bjudIn = {
  rubrik: 'Bjud in',
  rad: 'Personen får ett mejl med en länk och väljer sitt lösenord där.',
  /** Tills en mejltjänst är kopplad. Då finns inte heller Skicka igen: den kan inte lyckas, och varje försök räknas. */
  radUtanMejl: 'Mejl är inte påslaget än. Inbjudan sparas, men personen får ingen länk.',
  /** Hos bolaget, i stället för ett rollval. */
  blirLasare: 'Den du bjuder in blir läsare. Scout lägger till fler administratörer.',
  epost: 'E-post',
  felEpost: 'Skriv en hel e-postadress, till exempel namn@bolaget.example.',
  roll: 'Roll',
  rollrad: { admin: 'Kan ändra', member: 'Kan titta' } satisfies Record<Bolagsroll, string>,
  knapp: 'Bjud in',
  igen: 'Skicka igen',
  // Adressen står med i varje besked: på raden i listan är den maskerad, och fältet kan redan vara tomt.
  skickad: (epost: string) => `Inbjudan till ${epost} är skickad.`,
  utanMejl: (epost: string) => `Inbjudan till ${epost} är sparad, men mejlet gick inte iväg.`,
  mejletAv: (epost: string) => `Inbjudan till ${epost} är sparad. Mejl är inte påslaget än, så personen får ingen länk.`,
  inbjuden: (epost: string) => `${epost} är redan inbjuden.`,
  /** Efter meningen ovan, när knappen finns. */
  nyLank: 'Skicka igen ger en ny länk. Rollen är den som står i listan.',
  finns: (epost: string) =>
    `${epost} står redan i listan. Är personen avstängd: tryck Släpp in där. Den som aldrig har valt lösenord bjuder du sedan in igen.`,
  hannFore: (epost: string) => `Teamet har ändrats sedan du läste det. En ny länk till ${epost} kan redan vara skickad.`,
} as const;

/** Frågan när adressen är skriven men ingen är inbjuden. */
export const osparat = {
  rubrik: 'Lämna utan att bjuda in?',
  foljd: 'Det du har skrivit försvinner.',
  knapp: 'Lämna',
  stanna: 'Stanna kvar',
} as const;

/** Ett svar som inte kom fram. Då är alla knappar låsta tills sidan är läst igen. */
export const oklart = {
  besked: 'Kunde inte bekräftas. Läs in teamet igen och se om det blev gjort.',
  knapp: 'Läs in igen',
} as const;

/** Går före meningarna i fel/bolag.ts, som gäller hela bolaget. */
export const teamfel = {
  inaktuell: 'Någon annan hann ändra i teamet. Titta på listan och försök igen.',
  saknas: 'Personen eller bolaget finns inte längre.',
  nekad: 'Du får inte ändra det här i teamet.',
  // Kommer bara på en inbjudan. De andra nejen till en inbjudan står i bjudIn, med adressen.
  ogiltigt: 'Det går inte att bjuda in den adressen. Kontrollera den eller välj en annan.',
} as const;
