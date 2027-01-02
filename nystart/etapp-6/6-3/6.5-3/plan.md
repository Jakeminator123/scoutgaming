# 6.5-3: Spelarens film

**Slutsats:** *Gör klippen* på tagningens sida ger ett frilagt klipp per kort, och kartan spelar det framför bordet som *Nytt: inte granskat*. Omkring 3 400 rader med prov (skattat), alltså över riktmärket. Därför **två PR:er, med skarven mellan jobbet och skärmen**: PR 1 är delen `jobbet` (1 420), PR 2 är `tagningssidan` och `kartan` (1 950). Ingen databasfil, inget nytt beroende, ingen ny sida. Planen bygger på läsning och en mätning av friläggningens fart. Inget prov är kört.

## 1. Innehåll

| Fil | Vad | Rader |
|---|---|---:|
| **`jobbet`**: `innehall/filmklipp/generation.ts`, `kapskal.ts` (nya) | Generationen på ett enda ställe. Hindren för en tagning och skälen för ett led, som tal | 85 |
| `innehall/filmklipp/lagring.ts`, `package.json`, `LAS-MIG.md` | `lasGjordaKlipp` ger också filernas id:n. Två rader sist i `exports` | 40 |
| `tjanster/dealerworker/film/kapa.ts` (ny) | Storleken, och en läsning av originalet: skär, frilägg, koda | 150 |
| `tjanster/dealerworker/film/ffmpeg.ts` | Ett valfritt fast antal trådar | 10 |
| `tjanster/dealerworker/jobb/rakna-kort.ts` (ny) | Kortspåret och släpprutan ur ledets knutar | 55 |
| `tjanster/dealerworker/jobb/kapa-tagning.ts` (ny), `index.ts` | Jobbkoden, med filmläsningen som argument | 215 |
| `tjanster/dealerworker/typer.ts`, `forsok.ts`, `lagren.ts`, `LAS-MIG.md` | Den snäva vägen till det publika lagret, och undantaget i regeln om skrivning | 110 |
| Prov i de två mapparna, och `prov/klick/startat/film/kapa-tagning.test.ts` (ny) | Se avsnitt 4 | 755 |
| **`tagningssidan`**: `tagningsrutter.ts`, `api/tagningar/indata.ts`, `api/tagningar/[id]/klipp/` (ny) | Rutten, med snittruttens skydd | 110 |
| `tagningen.ts`, `texter/tagning.ts` | Hindret, jobbet och raderna läses med tagningen | 130 |
| `3-rorelser/tagning/klippen.tsx`, `klippsvar.ts` (nya), `snitt.tsx` | Knappen, förloppet och en rad per kort. Remsan ritar delen, för bara den vet om ett streck är osparat | 255 |
| `ytor/studio/prov`, `ytor/studio/LAS-MIG.md` (också kartans stycke) | Rutten och läsningen | 185 |
| `prov/klick/startprogram/filmdealern.ts`, `fillagret.ts` och dess prov | Tagningen att prova med, och filmerna ut ur det lokala lagret | 170 |
| `prov/klick/startat/studion/klippen-ur-tagningen.ts` (ny), `dealern.test.ts`, `prov/klick/LAS-MIG.md` | Ett klickfall, raden, summan och listan över jobbkoder | 160 |
| **`kartan`**: `3-rorelser/filmscen.ts`, `filmruta.tsx` (nya) | Filmen framför bordet, utan och med React | 260 |
| `hogerruta.ts`, `hogerruta.tsx`, `karta.ts`, `klippen.tsx`, `granska-klipp.tsx` | Platsen för filmen, *Gör om* och *Mer om filen* | 90 |
| `underlag.ts`, `page.tsx`, `klippvalsrutter.ts`, `texter/kartan.ts`, `texter/klippval.ts` | Filmens adress sist i `Klipprad`, och orden | 125 |
| Prov i `3-rorelser/prov`, `4-gra-studio/prov` och `visning/scen3d/prov` | Se avsnitt 4 | 460 |

**Avgöranden**

| Sak | Så blir det | Skäl |
|---|---|---|
| Ordningen | **Ett klipp i taget:** koda, spara filernas och klippets rader i en transaktion med personens ja prövat, ladda upp, nästa. Förslaget var alla rader i en transaktion och uppladdningen sist | Friläggningen tar 0,54 s per ruta i 1280×720 (mätt på den egna datorn med annat igång). 30 minuter räcker till omkring 110 s film. Med allt i ett svep hade en längre tagning aldrig blivit klar: varje försök hade börjat om. Raden är fortfarande alltid före filen |
| Generationen | `kapad-<räknesätt>-<avtryck av tagningen>`. Två tagningar av samma dealer delar den **inte** | Klipp i samma generation spelas i ett svep. Skarven mellan två tagningar är inte mätt, så de får inte mötas av sig själva. Följden: en hand går ännu inte att sätta ihop ur två tagningar. 6.5-6 mäter skarven och avgör |
| Storleken | Högst 1280 bred, aldrig förstorad, jämna mått, och mindre tills `overTaket` säger nej. Utsnittet är kamerans hela bild. Lika för alla klipp i tagningen | 1080p med mask ryms inte i en telefon |
| Samma byte | En tråd i kodningen, och fast antal i läsningen | Ett nytt försök måste passa raden som redan finns. Stämmer det inte hoppas klippet över med ett skäl. Inget skrivs över |
| Nytt räknesätt | Talet höjs när räkningen eller containerns FFmpeg byts | Annars ger samma klipp andra byte |
| Bakgrunden i kartan | `studio`, som kartans docka har i dag, inte steg 4:s förval | Steg 4:s förval är samma gröna som skärmen. Mot den syns inte en dålig kant |
| Steg 4 | `lasDealerkarta` ändras inte. En egen `medFilmerna` lägger på adresserna, och bara steg 3:s `page.tsx` ropar på den | Steg 4 läser samma `lasDealerkarta` och hade annars fått ogranskade filmer |
| Underlaget till filmen | Går genom en kontext runt `Kartan` | `kartan.tsx` får inte ändras, och dess `spelas` är null utan docka |
| Ett led med kort utan spår | Inget klipp, skälet sägs. Det går att trycka igen, för spåret kan komma senare | En plats gissas aldrig |

**Lämnas:** kortet i handen och tagningar där filmens egna kort syns (6.5-4), fler kort (6.5-5), toningen (6.5-6), köpt film (6.8-3), snabbare friläggning och att öppna ett visst kort ur adressen.

## 2. Det ägaren ser

`node prov/klick/start.ts --med-spel --port 4870`, sedan *Studio*, steg 3, *Ladda upp en tagning*, *Provdealer på film*. FFmpeg på datorn ritar en grön tagning vid starten och köar läsningen, så den syns inom omkring 15 sekunder. Utan FFmpeg hoppas den över med en rad i loggen.

1. Tryck *Gör klippen*. Förloppet säger att filmen läses först och att klippen räknas sedan, var 30:e sekund, och det står kvar efter en omladdning. En kort film blir klar innan dess.
2. Sidan har en rad per kort med *Visa på kartan*. Ett kort i provtagningen saknar spår och säger: *Rörelsen till det här kortet är inte färdig, så klippet går inte att göra än.* Trycker du *Försök igen* står det *Inget nytt blev gjort den här gången.*
3. På kartan står klippet som *Nytt: inte granskat*. Varje klipp har sin egen *Spela*, som visar det frilagt framför bordet. Godkänn ett, underkänn ett, och tryck *Gör om* för att komma tillbaka till strecken. Kortet säger att klippen inte går att spela i Grå studio än: de når dit genom en godkänd version av filmdealern, som är ett annat led. Mått, längd och när kortet landar ligger hopfällt under *Mer om filen*.

Knappen finns inte utan grön bakgrund, utan delad film, när filmens egna kort syns eller när bilden har fel form. En mening säger varför. Med osparade streck står det att de ska sparas först. Ingen skärm lovar att klippet syns hos spelarna.

## 3. Dörrar

```ts
// innehall/filmklipp/generation. Bara servern. Jobbet och sidan använder samma.
export const KAPSATT = 1;
export function kapgeneration(tagningId: string): string;
// innehall/filmklipp/kapskal. Ren kod, går i webbläsaren.
export type Kaphinder = 'inte-gron' | 'inget-snitt' | 'kort-syns' | 'fel-form';
export function kaphinder(tagning: Pick<Tagningsuppgift, 'gront' | 'kort' | 'bild'>, harSnitt: boolean): Kaphinder | null;
export const KAPSKAL = { 'utan-handling': 1, 'utan-spar': 2, hal: 3, nekat: 4, 'annan-fil': 5, 'saknar-fil': 6 } as const;
export type Kapskal = keyof typeof KAPSKAL;
export type Kaplage = { readonly satt: number; readonly klara: number; readonly alla: number; readonly skal: Readonly<Record<number, Kapskal>> }; // ledets nummer, från 1
export function tillTal(lage: Kaplage): Record<string, number>; // { satt, klara, alla, led3: 2 }. satt är KAPSATT
export function lasTal(tal: unknown): Kaplage | null;
// innehall/filmklipp/lagring, ändrad: filernas id:n följer med.
export function lasGjordaKlipp(db: Las, sokt: Snittval): Promise<readonly { readonly id: string; readonly led: number; readonly film: string; readonly spar: string | null }[]>;
// tjanster/dealerworker/typer. Bara jobbet kapa-tagning. Nekar varje annat slag, en privat fil och en fil med person. Inget taBort.
export type Klipplager = Jobblager & Pick<Raderingslager, 'adressenNekar'> & {
  sparaFilmklipp(fil: Fil, innehall: Uint8Array, avbryt?: AbortSignal): Promise<void>;
};
// ytor/studio/tagningsrutter: POST /studio/api/tagningar/[id]/klipp
export type Klippfraga = { dealer: string; sedd: number }; // snittversionen på skärmen
export type Klippsvar = { jobb: string } | { klart: true };
// ytor/studio/tagningen, nytt fält i Oppnad
export type Kapning = { readonly hinder: Kaphinder | null; readonly jobb: Jobbuppgift | null; readonly klart: boolean;
  readonly rader: readonly { readonly led: number; readonly granskning: Granskning | null; readonly skal: Kapskal | null }[] };
// ytor/studio/klippvalsrutter, sist i Klipprad. Null för dockan, i steg 4 och när filmen inte får visas.
export type Klippfilm = Omit<Dealerklipp, 'dealer'> & { readonly tagning: string | null };
readonly film: Klippfilm | null;
```

**Rutten:** 404 `saknas` för en okänd, borttagen eller en annan dealers tagning. 409 `inaktuell` när `sedd` inte är den senaste versionen, och `pagar_redan` när en äldre version görs just nu. 422 `ogiltig_data` vid ett hinder. Två tryck ger samma jobb. `klart` svaras bara när det senaste jobbet lyckades för samma version och räknesätt, inget led väntar på sitt spår och inget klipp saknar sin fil (`saknar-fil`). Har en annan hunnit före och klippet finns (`annan-fil`) är det klart.

**Jobbet, i ordning:** uppgiften, tagningen och hindren. Originalet och personens ja, som i `las-tagning`. Skälen per led. Det som redan är gjort: en rad vars film saknas i lagret är **inte** gjord. Inget kvar: klart utan att läsa filmen. Annars läses filmen en gång, från första till sista ledet som återstår, och en skarvruta går till båda leden. Före varje uppladdning prövas ja:et och att filen inte är begärd bort. Har en annan hunnit före och filerna ligger i lagret är det gjort. Annars står det som `saknar-fil`.

`sparaFilmklipp` finns i `bind` bara för `kapa-tagning`. Städningens lager skrivs ut fält för fält, så att vägen inte följer med dit.

## 4. Prov

Inga prov flyttas: friläggningens och kortspårets kom med 6.5-F4 och 6.5-F5. **S** ska ses falla en gång.

| Prov | Vad |
|---|---|
| `jobb/kapa-tagning` (nytt, databas) | **S** Avbrott efter raderna men före filen, och före, mellan och efter varje fil, tre försök i rad och ett dött jobb: till sist ett klipp per led, en film per klipp och **ingen publik fil utan rad**. **S** Ja:et dras tillbaka mitt i: inget nytt klipp. **S** Personen raderas mitt i, också under en uppladdning: raderingen tar varje publik film. Tagningen raderas före första klippet: inget sparas. Ett led med hål, utan handling eller utan spår: de andra blir klara och skälet står som tal. Slut på försök och ett nytt jobb: bara det som saknas laddas upp. Andra byte än raden: inget skrivs över. Två påhittade listor med andra handlingar, platser och ankarnamn |
| `rakna-kort`, `kapskal`, `generation` (nya), `kapade-klipp` (ändrat) | Släpprutan är knuten där kortet landar. Två tagningar får olika generation. Talen fram och tillbaka |
| `forsok`, `lagren` (ändrade) | **S** Inget annat jobb har `sparaFilmklipp`, och inte städningen. Annat slag, privat fil och fil med person nekas |
| `startat/film/kapa-tagning` (nytt, riktig FFmpeg, liten ritad film) | **S** Exakta rutor, också skarvrutan i båda klippen. Masken under bilden. **S** Två kodningar ger samma byte |
| `ytor/studio/prov/rutter`, läsningen (ändrade) | **S** Ett konto utan rätten och ett bolag nekas, och de tre saknade ger samma 404. Gammal version ger `inaktuell`. Två tryck ger ett jobb, och ett tryck efter klart inget nytt |
| `filmscen` (nytt), `hogerruta`, `underlag` | Inget hämtas före trycket. 404, trasig och hängande film får var sin mening, och knapparna går att använda. En film går aldrig att justera. **S** Steg 4:s karta har aldrig en films adress |
| `4-gra-studio/prov`, `visning/scen3d/prov` (nya filer) | **S** Samma hand och nummer ger samma kort, platser, utfall och frågor till servern när klippets film finns, saknas, är trasig, hänger eller kommer efter vakten. **S** Ogranskat och underkänt når aldrig steg 4, en scen eller en spelare |
| `fillagret` (ändrat) | **S** Bara publika filmklipp lämnas ut, aldrig ett privat original |
| Klick, ett nytt fall i `dealern.test.ts`, högst 8 s | Bara tangentbord, utan FFmpeg, i 1280 och 390 punkter: *Gör klippen* köar, klippet är nytt på kartan, *Spela* svarar, *Gör om* leder tillbaka. Summan för `klick-studion-3` går från 162,1 till 170,1 av 200, före de två andra PR:erna |

Rättningen efter granskningen lade till `startprogram/filmdealern.test.ts` (den ritade figuren täcker aldrig ett kort i provtagningen) och `tagning/prov/ladda-upp.test.ts` (kraven står vid uppladdningen).

## 5. Beroenden och `granser.json`

Inga nya beroenden, ingen ändring i låsfilen och ingen i `granser.json`: paketen läser redan varandra.

## 6. Delarna

| Del | Väntar på |
|---|---|
| `jobbet` (PR 1) | Inget. Skriver `generation.ts`, `kapskal.ts` och raderna i `exports` **först av allt** |
| `tagningssidan` (PR 2) | Dörrarna ovan. Klickfallet skrivs sist, när kartan är färdig |
| `kartan` (PR 2) | Inget av jobbet. Skriver fältet i `klippvalsrutter.ts` först |

I `prov/klick/LAS-MIG.md` hör jobbkoden och filmprovets tid till PR 1. `tagningssidan` äger filen, och slutkontrollen delar raderna.

## Till ledaren

- **Ordningen i molnet:** rättigheten ur 6.5-3-dorrar läggs först, sedan dealerworkern ur PR 1, sist PR 2. Annars köas jobb som ingen hämtar, eller så nekas varje sparning.
- **Långa tagningar:** över omkring 110 s film behöver jobbet flera försök, och containern är troligen långsammare (inte mätt). Klippen som är gjorda ligger kvar. Flera trådar i friläggningen är en egen uppföljning.
- **Startkommandot** lämnar i dag inte ut det som dealerworkern lägger i det publika lagret. PR 2 rättar det, bara för filmklipp.
- **Två fynd hör till andra led:** ett nytt klipp syns inte på kartans rutor (rutan är kartans), och räknaren kommer var 30:e sekund (`livsteckenMs` i `forsok.ts`). Skärmen säger båda i ord så länge.
- **Ett klipp utan film går att godkänna,** för rutten är inte vår. Steg 4 väljer då bort det, och handen går som vanligt.
