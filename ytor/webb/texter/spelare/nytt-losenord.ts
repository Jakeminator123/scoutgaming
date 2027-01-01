import { LOSENORD } from '@scout/grund-konton/regler';
import type { Tvasprakig } from '../sprak.ts';

// Ett spelarkonto har ingen e-post, så länken går alltid till någon hos ett spelbolag eller Scout.
const { min, max } = LOSENORD.personal;

const sv = {
  // Den andra delen står i lime.
  rubrik: ['Glömt', 'lösenordet?'] as readonly [string, string],
  ingress: 'Vi skickar en länk till din e-post. Med den väljer du ett nytt lösenord.',
  namn: 'Användarnamn eller e-post',
  skicka: 'Skicka länk',
  // Står alltid på sidan, före och efter.
  spelare: 'Ett spelarkonto har ingen e-post och kan inte få en länk.',
  // Samma ord vem man än skriver. Sidan vet inte om kontot finns.
  skickat: {
    rubrik: 'Titta i din e-post',
    text: 'Har kontot en e-postadress skickar vi en länk dit. Den går att använda en gång, och bara en kort tid. Ser du inget mejl? Titta i skräpposten.',
    igen: 'Skriv ett annat namn',
  },
  tillbaka: 'Till inloggningen',
  utanSkript: 'Slå på JavaScript i webbläsaren för att få en länk.',
};

// Sidan där man ber om en länk till ett nytt lösenord.
export const glomt: Tvasprakig<typeof sv> = {
  sv,
  en: {
    rubrik: ['Forgot', 'password?'],
    ingress: 'We send a link to your email. Use it to choose a new password.',
    namn: 'Username or email',
    skicka: 'Send link',
    spelare: 'A player account has no email and cannot get a link.',
    skickat: {
      rubrik: 'Check your email',
      text: 'If the account has an email address, we send a link there. It works once, and only for a short time. No email? Check your spam folder.',
      igen: 'Write another name',
    },
    tillbaka: 'To the login',
    utanSkript: 'Turn on JavaScript in your browser to get a link.',
  },
};

const valjSv = {
  rubrik: ['Välj', 'lösenord'] as readonly [string, string],
  ingress: 'Med länken i mejlet väljer du lösenordet till ditt konto.',
  losenord: 'Nytt lösenord',
  upprepat: 'Upprepa lösenordet',
  hjalp: `Minst ${min} tecken.`,
  brist: {
    losenord: `Lösenordet ska ha ${min} till ${max} tecken.`,
    upprepat: 'Lösenorden är inte likadana. Skriv samma lösenord två gånger.',
  },
  valj: 'Välj lösenord',
  klart: {
    rubrik: 'Lösenordet är valt',
    text: 'Logga in med ditt nya lösenord. Var du inloggad någon annanstans är du utloggad där.',
  },
  // Samma ord för en använd, en för gammal och en påhittad länk, och när sidan öppnas utan länk.
  slut: {
    rubrik: 'Länken gäller inte längre',
    text: 'En länk går att använda en gång, och bara en kort tid. Laddade du om sidan? Öppna länken i mejlet igen.',
    ny: 'Be om en ny länk',
    inbjudan: 'Är du inbjuden? Be den som bjöd in dig att skicka en ny.',
  },
  loggaIn: 'Logga in',
  utanSkript: 'Slå på JavaScript i webbläsaren för att välja lösenord.',
};

// Sidan dit länken i mejlet går, för ett glömt lösenord och för en inbjudan.
export const valj: Tvasprakig<typeof valjSv> = {
  sv: valjSv,
  en: {
    rubrik: ['Choose', 'password'],
    ingress: 'Use the link in the email to choose the password for your account.',
    losenord: 'New password',
    upprepat: 'Repeat the password',
    hjalp: `At least ${min} characters.`,
    brist: {
      losenord: `The password needs ${min} to ${max} characters.`,
      upprepat: 'The passwords do not match. Write the same password twice.',
    },
    valj: 'Choose password',
    klart: {
      rubrik: 'Your password is set',
      text: 'Log in with your new password. If you were logged in somewhere else, you are logged out there.',
    },
    slut: {
      rubrik: 'The link no longer works',
      text: 'A link works once, and only for a short time. Did you reload the page? Open the link in the email again.',
      ny: 'Ask for a new link',
      inbjudan: 'Were you invited? Ask the person who invited you to send a new one.',
    },
    loggaIn: 'Log in',
    utanSkript: 'Turn on JavaScript in your browser to choose a password.',
  },
};
