// Länkarna mellan sidorna under /logga-in. De är vanliga a-länkar: en hel sidladdning släpper det som skrevs ur minnet.

/** En länk i löpande text, minst 44 punkter hög. */
export const LANK = 'inline-flex min-h-11 items-center font-medium text-skrift underline underline-offset-4 hover:text-accent';

// till är återvägen som /logga-in fick, från en lobby, ett spelbord eller en skyddad sida. Den ska följa med fram och tillbaka, annars
// tappar spelaren sitt bord och länken till registreringen. Den skrivs inte ut och prövas inte här: det gör /logga-in varje gång.

/** Med byt visas formuläret också för den som är inne med ett annat konto. Utan hamnar hen på det kontots sida. */
export const inloggningsvag = (till: string | null): string => `/logga-in?${new URLSearchParams({ byt: 'ja', ...(till && { till }) })}`;

/** null där ingen återväg finns: den som öppnar en länk i mejlet kommer inte från någon sida. */
export const glomtvag = (till: string | null): string => (till ? `/logga-in/glomt?${new URLSearchParams({ till })}` : '/logga-in/glomt');
