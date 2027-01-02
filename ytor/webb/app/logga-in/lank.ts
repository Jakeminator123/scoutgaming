// Länkarna mellan sidorna under /logga-in.

/** En länk i löpande text, minst 44 punkter hög. */
export const LANK =
  'inline-flex min-h-11 items-center font-medium text-skrift underline decoration-skrift/45 underline-offset-4 transition-colors duration-200 hover:decoration-skrift';

// till är återvägen som /logga-in fick, från en lobby, ett spelbord eller en skyddad sida. Den ska följa med fram och tillbaka, annars
// tappar spelaren sitt bord och länken till registreringen. Den skrivs inte ut och prövas inte här: det gör /logga-in varje gång.

/** Med byt visas formuläret också för den som är inne med ett annat konto. Utan hamnar hen på det kontots sida. */
export const inloggningsvag = (till: string | null): string => `/logga-in?${new URLSearchParams({ byt: 'ja', ...(till && { till }) })}`;

/** null där ingen återväg finns: den som öppnar en länk i mejlet kommer inte från någon sida. */
export const glomtvag = (till: string | null): string => (till ? `/logga-in/glomt?${new URLSearchParams({ till })}` : '/logga-in/glomt');
