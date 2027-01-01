// Texten som personen läser och säger ja till, med sin version. Ren kod, också för skärmen.
//
// En ändrad text får alltid en ny version, för samtyckets rad i databasen bär bara versionen.

/**
 * Så börjar versionen på en text som ägaren inte har godkänt. Ett ja till ett utkast sparas, men räknas aldrig: det ger inget
 * bevis, och kortet säger samtycke-saknas. Regeln prövas i ./lagring.
 */
export const UTKAST = 'utkast-';

/**
 * Dit personen skriver för att ta tillbaka sitt ja: en roll hos Scout, aldrig någons egen adress. Den här är en platshållare, för
 * brevlådan finns inte än. Den riktiga adressen skrivs här, med en ny version av texten, innan texten godkänns.
 */
export const KONTAKTADRESS = 'integritet@scout.example';

export type Samtyckestext = { readonly version: string; readonly stycken: readonly string[] };

export const SAMTYCKESTEXT: Samtyckestext = {
  version: `${UTKAST}2`,
  stycken: [
    'Scout vill göra en dealer till kortspel som ser ut som du. Det gör vi bara om du säger ja.',
    'Det här sparar vi om dig: ditt namn, bilder och filmer av dig, en 3D-docka som liknar dig, det som vi gör med dockan och beviset för ditt ja.',
    'Ditt första ja gäller två saker som hör ihop. Vi får ta emot bilderna och filmerna och bygga dealern. Vi får också visa dealern i spel, både våra egna och andra bolags.',
    'Ditt andra ja är frivilligt och lämnas för sig. Det betyder att vi får skicka bilder, filmer och dockan till en leverantör, alltså ett annat företag som hjälper oss att göra film och 3D-dockor. Utan det skickar vi inget dit.',
    'Ett ja räknas först när det finns ett bevis: ett papper som du har skrivit under, eller en inspelning där du själv säger ja. Innan dess tar vi inte emot något annat av dig.',
    `Du kan när som helst ta tillbaka ditt ja, och du behöver inte säga varför. Skriv till ${KONTAKTADRESS}. Då pausar vi spelen där du syns och raderar allt om dig, också det som finns hos en leverantör. Det går inte att ångra.`,
    'Du kan också ta tillbaka bara ditt andra ja. Då skickar vi inget mer till leverantören, och det som finns där raderas. Det som vi redan har fått tillbaka har vi kvar.',
    'Raderingen börjar direkt men kan ta en stund. Det som har visats i ett spel, till exempel dockan eller en film, kan ligga kvar som kopia på nätet i upp till en timme efteråt. Ditt namn kan finnas kvar i upp till ett dygn i äldre kopior av vårt register.',
    'Varje spel där du syns eller har synts får ett nytt namn och en ny adress på nätet, också hos andra bolag. Till sist har vi bara noteringar utan ditt namn och din bild, till exempel att en radering är gjord.',
  ],
};
