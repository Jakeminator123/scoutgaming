# 6.2-2: Direktivet på varje kort i steg 3, också på ett hål

**Slutsats:** Lagringen och rutten finns sedan 6.2-F2. Leveransen är skärmen, regeln för vilket kort ett hål är, och ett försök som sparar när fältet lämnas. Ingen databasfil, ingen ändring under `innehall/` eller i rutten, inget nytt beroende. Skattning: 1 100 rader med prov. Planen sa 600; skillnaden är hålets kort, kön, krocken och variantens fält.

## 1. Innehåll

Sökvägar utan mapp ligger i `ytor/studio/app/(studion)/3-rorelser`.

| Fil | Vad |
|---|---|
| `halets-kort.ts` (ny) | Det fasta kortet för en ruta. Ren kod som får listorna som argument, för bara `underlag.ts` får läsa standard-1 |
| `direktivkort.ts` (ny) | Vilka kort som visas i rutan: vägens, och det som är skrivet på rutan utan att ha ett klipp. Ren kod för webbläsaren |
| `underlag.ts` | Läser korten med `lasKlippval`, sätter `fast` på rutan och `variant` på raden |
| `karta.ts` | Två frivilliga fält i typerna. Räkningen ändras inte |
| `direktiv.tsx` (ny) | Fälten för kortet, och fälten för en variant |
| `hogerruta.ts`, `hogerruta.tsx`, `klippen.tsx`, `kartan.tsx` | Regeln får delen `direktiv`, och delarna ritas |
| `ytor/studio/klippvalsrutter.ts` | Bara typer: `Kortdirektiv`, `Klipprad.variant` |
| `ytor/studio/delar/klippforsok.ts`, `klippval.tsx`, `posta.ts` | Spara ett direktiv och en variants fält, kön, utkasten, ett omförsök, *Ångra* |
| `ytor/studio/texter/direktiv.ts`, `stamningar.ts` (nya), `tagningsplan.ts` | Orden. Stämningarnas ord står bara i `stamningar.ts`, och tagningsplanen använder dem |
| `ytor/studio/LAS-MIG.md`, `prov/klick/LAS-MIG.md` | Kartan och klippvalen; fallets rad |

**Reglerna**

- **Hålets kort,** i ordning: (1) första raden i `FORSTA_RADERNA` med rutans handling och mål, (2) listans första förval på rutan, (3) ankarna hos listans första förval för handlingen, annars dess första rad. *Vänta vid skon* saknar rader och får ankaret där *Till skon* slutar, i båda ändar. Räknat i dag: 325 av rutorna på dockans karta, som har 353, får ett kort. *Försäkring* och *Marker*, 28 rutor, får inget, och då visas inget fält.
- **Det skrivna försvinner aldrig.** Varje sparat kort på rutan som har innehåll, men inte är en av dealerns vägar, visas under vägens fält med raden att det hör till rutan. Det går att ändra och tömma där.
- **Ankare kommer bara från servern:** vägens, det fasta kortets eller ett sparat korts. Ett filmklipp med ankare som listan saknar, och utan sparad rad, får inget fält (`last`).
- **En variant** har *Hur ofta* synligt (tomt är *Ibland*, som spelaren räknar), och under *Fler val* egen text, egen stämning, *Får styras* och slutord. Tom text eller stämning säger *Samma som kortet*. Fälten finns bara på ett klipp som är variant och går att välja.
- **Stämning och Hur ofta är knappar,** inte radioknappar: med piltangenter hade varje steg sparats. *Ingen* är ett eget val. En okänd sparad stämning visas som den är. Rutten nekar den, så en ny text på samma kort väntar som utkast med en mening om att välja stämning först.
- **Sparandet.** En text sparas när fältet lämnas, ett val när det görs. Oförändrat skickar inget. Begäran bär hela direktivet ur den senast kända raden, men revisionen som fältet började på. Allt går i en kö per dealer, och ett val på ett klipp efter en text väntar i stället för att tappas. Egna svar flyttar fram revisionen; en omläsning gör det aldrig för ett öppet utkast.
- **Utkastet hör till kortet,** inte till rutan på skärmen, och ligger i försöket. Byter man ruta, dealer eller laddar om skickas det till sitt eget kort. Begäran får `keepalive`, och `pagehide` skickar det som inte är sparat.
- **Krock:** det skrivna ligger kvar och det sparade står bredvid, med *Behåll min text* och *Ta den sparade*. Ingen är fylld. **Tappat svar:** samma begäran en gång till. `oforandrat` räknas då som sparat. Sedan står det oklart, och texten ligger kvar.
- **Ångra** tar tillbaka det senaste, text eller val. För en variant skickas bara fälten som ändrades. Fanns ingen rad förut skickas ett tomt direktiv.

**Lämnas:** *Beställ* (6.4-2; platsen är `fylld` i läget `hal`, med en kommentar), stämning i *Spela en hel hand* (6.7-9), flytt (6.2-3), radering (6.2-4) och direktiv i steg 4.

**Rättat efter granskningen**

- **Ett förval följer alltid kortet.** När en variant blir förval tas dess egen text, stämning och *Får styras* bort, för de vinner över kortets när scenen läggs ut och syntes inte. *Ångra* ger dem tillbaka. Blir klippet variant igen i samma flik kommer alla fem fälten tillbaka, också efter *Välj bort*.
- **Omladdningen:** det som servern inte har svarat om, text och val, läggs i `sessionStorage` när sidan stängs. Nästa sida visar texten direkt och skickar allt i en begäran per kort. Har bara det som var på väg gått fram frågar den om just det, och skickar sedan resten. Det är ingen krock.
- **Orden:** kryssrutan heter *Passar när någon funderar*, också i tagningsplanen, för *Lugn* är en stämning. *Får styras* säger vem som får be om klippet och att det inte går än. En ruta utan kort säger att det inte går att skriva där än.

## 2. Det ägaren ser

`node prov/klick/start.ts --port 4850`, logga in som utvecklare och öppna steg 3.

1. Välj en dealer och tryck på ett hål. Skriv i *Så här gör dealern*, lämna fältet och välj en stämning. Ladda om: allt står kvar.
2. Gör ett klipp till variant och välj *Hur ofta*. Öppna *Fler val*.
3. Välj en filmdealer, skriv på *Kort 1 till plats 1* och öppna tagningsplanen: samma text står där.
4. En rad säger att texten inte styr något som spelas förrän nästa *Lägg ut*.

Skärmbilder i 1280 och 390 punkter: hålet, en variant med *Fler val* öppet, och krocken.

## 3. Dörrar

Ingen `exports` ändras. Inom studion:

```ts
// klippvalsrutter.ts
export type Kortdirektiv = Omit<Kortrad, 'revision'> & { readonly revision: number | null };
// Klipprad får: readonly variant?: Valfalt   bara på en variant. Null i text och stämning betyder kortets.

// karta.ts:  Ruta får readonly fast?: Pick<Klippkort, 'fran' | 'till'>;  Vag får readonly last?: true
// underlag.ts:  Kartunderlag får readonly skrivna: readonly Kortrad[]
// halets-kort.ts
export function haletsKort(ruta: Uppgift, listor: { forsta: readonly Schemarad[]; listan: readonly Schemarad[] }): Klippkort | null;
// direktivkort.ts
export function direktivkorten(val: { ruta: Ruta; vag: Vag | null; skrivna: readonly Kortrad[] }):
  { readonly kortets: Kortdirektiv | null; readonly rutans: readonly Kortdirektiv[] };

// hogerruta.ts:  Knapp får 'direktiv', sist i bredvid, aldrig i läget justera. Ny indata: harDirektiv: boolean

// delar/klippforsok.ts
export type Kortfalt = Pick<Kortrad, 'beskrivning' | 'stamning' | 'lugn'>;
export type Utkast = { readonly text: string; readonly revision: number | null; readonly lage: 'skrivs' | 'krock' | 'oklart' };
export const kortnyckeln: (kort: Klippkort) => string;
// Forsokslage får: readonly utkast: ReadonlyMap<string, Utkast>   nyckeln är kortnyckeln eller klippnyckeln
// försöket får:
skriv(mal: Kortdirektiv | Klipprad, text: string): void;                      // varje tangent, skickar inget
lamna(nyckel: string): Promise<boolean>;                                      // fältet lämnas
andraKort(kort: Kortdirektiv, andring: Partial<Kortfalt>): Promise<boolean>;
andraVariant(rad: Klipprad, andring: Partial<Valfalt>): Promise<boolean>;
losKrock(mal: Kortdirektiv | Klipprad, val: 'min' | 'sparad'): Promise<boolean>;

// delar/klippval.tsx:  Efterat tar { nyckel: string; hande?: (h: Valhandelse) => string }
// texter/stamningar.ts
export const stamningsord: (stamning: string) => string;                      // okänd: ordet som det är
```

## 4. Prov

0 flyttas: de gamla repona har inget direktiv på ett kort. Nya, omkring 24:

| Var | Fall |
|---|---|
| `prov/halets-kort.test.ts`, 5 | Varje steg i regeln; samma hål ger samma kort; kortet är en uppgift mellan listans ankare; en text på varje första rads ruta står i `planenFor`; handlingar utan kort är precis de två |
| `prov/direktivkort.test.ts`, 4 | Hål, väg, texten på hålet syns när klippet har andra ankare, ett tömt kort syns inte |
| `prov/underlag.test.ts`, 3 | Direktiven och variantens fält följer med; aldrig avtryck eller sökväg |
| `prov/hogerruta.test.ts`, 3 | Varje läge med alla delar; högst en fylld; hålet har direktivet, och inget utan dealer |
| `delar/prov/klippforsok.test.ts`, 15 | En begäran vid dubbla händelser; kön med rätt revision; val efter text; utkastet går till sitt kort; krock behåller texten; omförsök, sedan oklart; *Ångra* på text, på ny rad och på variant; okänd stämning |
| `valen-pa-kartan.ts`, ett steg i `provaValen` | Ett hål med bara tangentbordet: skriv, ladda om mitt i, texten står kvar och blir sparad, skriv mer och lämna fältet. Omkring 3 s: raden 10,5 blir 13,5 och summan 162,2 blir 165,2, av högst 200 |

Planens provrad finns redan: `klippval-lagring.test.ts` (*direktivet står kvar på sitt kort när varje klipp på det har fått ett nytt avtryck*) och `dealerschema.test.ts` (*klippets och kortets texter och lugn låses*). Inget nytt databasprov.

## 5. Beroenden

Inga nya. `granser.json`, `package.json` och låsfilen ändras inte.

## 6. Delar

| Del | Skriver | Beror på |
|---|---|---|
| `forsoket` | Typerna i `klippvalsrutter.ts` och signaturerna i `klippforsok.ts` **först av allt**, sedan `delar/` | |
| `korten` | Hålets kort, vilka kort som visas, underlaget. Typerna i `karta.ts` först | `klippvalsrutter.ts` |
| `skarmen` | Fälten, regeln, orden, klicksteget, LAS-MIG och skärmbilderna | Båda delarnas typer |

## Till ledaren

1. **Inget fält på *Försäkring* och *Marker*** (28 rutor): handlingarna `forsakring` och `marker` har ingen rad i listan, så inget säger var handen börjar och slutar. Ge ett ankarpar per handling, så räcker en rad i `halets-kort.ts`.
2. **En variant som bara står i listan,** utan egen rad hos dealern: `Kartklipp` bär inte listans *Hur ofta*, slutord och *Får styras*. Kartan visar dem som tomma, och första sparade fältet tömmer de andra, som *Variant* gör i dag. Dörren som saknas: `listans` i `Kartklipp` som `Listval | null` i stället för bara valet. Den hör till `innehall/rorelsescheman`, som ett annat led ändrar nu.
