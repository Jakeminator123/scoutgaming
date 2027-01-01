// Orden om något som görs i bakgrunden. Samma ord på varje sida som visar en Jobbrad. Vad som görs säger sidan själv.
import type { Felkod, Jobblage } from '@scout/grund-jobb/typer';
import type { Kontakt } from '../delar/jobblage.ts';

const lagen: Readonly<Record<Jobblage, string>> = {
  queued: 'Väntar',
  running: 'Pågår',
  succeeded: 'Klart',
  failed: 'Gick inte',
  cancelled: 'Avbrutet',
};

/** Varför det inte gick, och vad man kan göra. */
const fel: Readonly<Record<Felkod, string>> = {
  avbruten: 'Någon avbröt det här.',
  forlorad: 'Arbetet stannade på vägen. Försök igen.',
  foregaende: 'Steget före gick inte. Gör om det först.',
  tidsgrans: 'Det tog för lång tid. Försök igen.',
  stoppad: 'Arbetet stoppades på vägen. Försök igen.',
  lagring: 'Filerna gick inte att nå. Vänta en stund och försök igen.',
  databas: 'Resultatet gick inte att spara. Vänta en stund och försök igen.',
  underlag: 'Filen eller valet går inte att använda. Välj något annat.',
  samtycke: 'Personens ja saknas eller gäller inte längre.',
  leverantor: 'Leverantören tog inte emot det, eller så är det oklart om det gick fram.',
  okant: 'Något gick fel. Försök igen.',
};

const kontakt: Readonly<Record<Exclude<Kontakt, 'finns'>, string>> = {
  tappad: 'Vi får inget svar just nu. Vi frågar igen av oss själva.',
  utloggad: 'Du är utloggad. Ladda om sidan och logga in igen. Arbetet fortsätter ändå.',
  borta: 'Vi kan inte visa hur det går längre. Ladda om sidan.',
};

export const jobb = {
  lagen,
  avbryts: 'Avbryts',
  forsokTill: 'Ett försök gick inte. Vi försöker igen av oss själva.',
  borjar: 'Det börjar strax.',
  /** Har stått i kö ett tag. Då sägs aldrig strax: ingen vet när det blir. */
  iKo: 'Det har inte börjat än. Det väntar på sin tur, och du kan stänga sidan så länge.',
  fel,
  kontakt,
  /** Mätarens namn, och det som läses upp när den har passerat en, två och tre fjärdedelar. */
  matare: 'Så mycket är klart',
  fjardedelar: ['En fjärdedel är klar.', 'Hälften är klart.', 'Tre fjärdedelar är klara.'],
  avbryt: 'Avbryt',
  igen: 'Försök igen',
} as const;
