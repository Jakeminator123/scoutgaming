import { LOSENORD } from '@scout/grund-konton/regler';
import type { Tvasprakig } from '../sprak.ts';

const { min, max } = LOSENORD.player;

const sv = {
  // Den andra delen står i lime.
  rubrik: ['Skapa', 'konto'] as readonly [string, string],
  // Var kontot gäller står alltid på sidan. Det går inte att byta efteråt.
  hosBolaget: (bolag: string) => `Kontot gäller hos ${bolag}. Du spelar med demokrediter, inga riktiga pengar.`,
  hosAlla: 'Kontot gäller hos alla spelbolag. Du spelar med demokrediter, inga riktiga pengar.',
  namn: 'Användarnamn',
  losenord: 'Lösenord',
  upprepat: 'Upprepa lösenordet',
  hjalp: {
    namn: '3 till 32 tecken: a till z, siffror, punkt, bindestreck och understreck.',
    losenord: `Minst ${min} tecken.`,
  },
  brist: {
    namn: 'Användarnamnet ska ha 3 till 32 tecken: a till z, siffror, punkt, bindestreck och understreck. Det ska börja med en bokstav eller en siffra.',
    losenord: `Lösenordet ska ha ${min} till ${max} tecken.`,
    upprepat: 'Lösenorden är inte likadana. Skriv samma lösenord två gånger.',
  },
  skapa: 'Skapa konto',
  harKonto: 'Har du redan ett konto?',
  loggaIn: 'Logga in',
  utanSkript: 'Slå på JavaScript i webbläsaren för att skapa konto.',
  hem: 'Till startsidan',
  stangt: { rubrik: ['Nya konton', 'är stängda'] as readonly [string, string], ingress: 'Det går inte att skapa konto just nu. Försök igen senare.' },
  // Samma besked för ett okänt och ett stängt spelbolag, och aldrig dess namn.
  nej: { rubrik: ['Det går inte', 'att skapa konto här'] as readonly [string, string], ingress: 'Länken stämmer inte, eller så tar spelbolaget inte emot nya spelare.' },
};

// Sidan där en ny spelare skapar sitt konto: formuläret, och beskeden när det inte går.
export const registrera: Tvasprakig<typeof sv> = {
  sv,
  en: {
    rubrik: ['Create', 'account'],
    hosBolaget: (bolag) => `Your account works at ${bolag}. You play with demo credits, no real money.`,
    hosAlla: 'Your account works at every casino. You play with demo credits, no real money.',
    namn: 'Username',
    losenord: 'Password',
    upprepat: 'Repeat the password',
    hjalp: {
      namn: '3 to 32 characters: a to z, numbers, dots, hyphens and underscores.',
      losenord: `At least ${min} characters.`,
    },
    brist: {
      namn: 'The username needs 3 to 32 characters: a to z, numbers, dots, hyphens and underscores. It must start with a letter or a number.',
      losenord: `The password needs ${min} to ${max} characters.`,
      upprepat: 'The passwords do not match. Write the same password twice.',
    },
    skapa: 'Create account',
    harKonto: 'Already have an account?',
    loggaIn: 'Log in',
    utanSkript: 'Turn on JavaScript in your browser to create an account.',
    hem: 'To the start page',
    stangt: { rubrik: ['New accounts', 'are closed'], ingress: 'You cannot create an account right now. Try again later.' },
    nej: { rubrik: ['You cannot', 'create an account here'], ingress: 'The link is wrong, or the casino is not taking new players.' },
  },
};
