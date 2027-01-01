import type { Tvasprakig } from '../sprak.ts';

const sv = {
  // Den andra delen står i lime.
  rubrik: ['Logga', 'in'] as readonly [string, string],
  ingress: 'Samma inloggning för spelare, spelbolag och Scout.',
  namn: 'Användarnamn eller e-post',
  losenord: 'Lösenord',
  loggaIn: 'Logga in',
  glomt: 'Glömt lösenordet?',
  utanSkript: 'Slå på JavaScript i webbläsaren för att logga in.',
  stangt: {
    rubrik: ['Inloggningen', 'är stängd'] as readonly [string, string],
    ingress: 'Det går inte att logga in just nu. Försök igen senare.',
    hem: 'Till startsidan',
  },
  // Under formuläret, bara för den som kom från en lobby.
  nySpelare: { fraga: 'Är du ny här?', skapa: 'Skapa konto' },
};

// Sidan för inloggningen: formuläret, och beskedet när inloggningen inte är på.
export const loggaIn: Tvasprakig<typeof sv> = {
  sv,
  en: {
    rubrik: ['Log', 'in'],
    ingress: 'One login for players, casinos and Scout.',
    namn: 'Username or email',
    losenord: 'Password',
    loggaIn: 'Log in',
    glomt: 'Forgot your password?',
    utanSkript: 'Turn on JavaScript in your browser to log in.',
    stangt: {
      rubrik: ['Login', 'is closed'],
      ingress: 'You cannot log in right now. Try again later.',
      hem: 'To the start page',
    },
    nySpelare: { fraga: 'New here?', skapa: 'Create account' },
  },
};
