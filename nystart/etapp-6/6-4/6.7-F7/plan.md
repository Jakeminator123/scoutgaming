# 6.7-F7: köp av vyer och yta

**Slutsats:** två betalda jobb, `kopa-vyer` och `kopa-yta`, och modelltjänstens klient, prövade mot en påhittad tjänst. Omkring 1 900 rader utan den här planen, varav 1 150 prov (förplanen säger 700 i allt). Ingen databasfil, inget nytt beroende, ingen sida. **Inget går att köpa:** prislistan är tom, taket saknar rad, och ingen kod har en koppling till en riktig tjänst.

## 1. Innehåll

`tjanster/dealerworker`:

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `leverantor/klient.ts` (ny) | Det gemensamma ur `film.ts`, flyttat: beställ en gång, leta, tidsgränsen, säkert nej, radera med bevis, minnet av skickade referenser | 140 | klienten |
| `leverantor/film.ts` | Blir tunn. Samma dörrar, samma beteende, och i dess prov ändras bara svaren när tjänsten är upptagen | −110 | klienten |
| `leverantor/modell.ts` (ny) | Klienten: receptet per steg, läget, krediterna, filerna | 130 | klienten |
| `prov/pahittad-modelltjanst.ts` (ny) | Tjänsten i minnet, som proven styr | 110 | klienten |
| `prov/modell.test.ts` (ny) | Klienten utan databas | 160 | klienten |
| `jobb/modellkop.ts` (ny) | Köpets väg: pröva, köp, vänta, hämta hem, pröva filerna, spara, avsluta | 220 | jobben |
| `jobb/vyer.ts`, `jobb/yta.ts` (nya) | Vilka filer som går, vad som kommer tillbaka och hur det prövas | 130 | jobben |
| `jobb/index.ts`, `program.ts`, `typer.ts` | Två rader, `70` i schemakravet, och undantaget för filernas rader i kommentaren | 6 | jobben |
| `leverantor/skicka.ts` | En persons bild går bara när den är en vald vy i köpets bygge | 20 | jobben |
| `miljo.ts` | `modellatkomst`: adress och nyckel, valfria | 12 | jobben |
| `LAS-MIG.md` | Köpen, miljövärdena, krediterna, koderna | 50 | jobben |
| `prov/modell-kop.test.ts` (ny), `prov/hjalp-leverantor.ts` | Jobben genom slingan och den riktiga köpspärren | 480 | proven |
| `prov/leverantor.test.ts`, `prov/miljo.test.ts` | Se avsnitt 4 | 50 | proven |

`grund/jobb` (jobben): de två typerna i `typer.ts` och `jobbtyper.ts`, facit i `prov/jobbtyper.test.ts`, andra låset i `prov/kop-avstangd.test.ts`, `LAS-MIG.md`. 50 rader.

**Ett köp per jobb.** Kedjan ur förlagan är tre köp:

| Steg | Skickas, i ordning | Kommer tillbaka | Krediter (läst i games) |
|---|---|---|---:|
| `front` | `rakt-fram`, `hoger-25`, `hoger-45`, `vanster-25`, `vanster-45` | En bild, vinkeln `front` | 12 |
| `vyer` | `front`, `hoger-45`, `vanster-45` | Tre bilder, `vy-1` till `vy-3` | 12 |
| `yta` | `front` och två av `vy-1` till `vy-3`: sidan, sedan ryggen | En GLB, slaget `yta` | 30, med `detalj` 40 |

**Avgöranden**

1. **Godkänd betyder vald.** Payloadens filer ska vara exakt byggets valda vyer i tabellens ordning, i ett öppet bygge hos köpets dealer och person. Är valet ändrat sedan köpet godkändes blir det `underlag`, och inget skickas.
2. **Ordningen på de köpta vyerna är en människas.** Tjänsten levererar dem i valfri ordning. Därför heter de `vy-1` till `vy-3`, och ordningen står i ytans payload, som ingår i det godkända avtrycket.
3. **Samma prövning som filmen:** grinden, personens andra ja, filerna och taket i transaktionen som sparar köpet, i `skicka.ts`. Inget nytt sätt att köpa.
4. **Beställ aldrig igen.** Tappat, sent eller oläsligt svar: fråga på köpets id. Finns inget blir köpet oklart.
5. **Jobbet väntar själv,** var femte sekund, för ett betalt jobb går inte att lämna tillbaka. Tar tiden slut (30 och 60 minuter, skattat), eller stoppas jobbet, står köpet kvar som skickat med sitt nummer. `hamtaKopet` hämtar det sedan utan att köpa, och `red-ut-kop` ska anropa samma funktion.
6. **Filerna prövas före sparandet,** alla eller ingen. Bild: går att avkoda som PNG, JPEG eller WebP, 32 punkter till 40 megapixel, högst 20 MB, aldrig två lika. Yta: läsbar GLB med trianglar och textur, utan skelett och klipp, högst 250 MB (skattat).
7. **Duger de inte, eller misslyckades tjänsten, blir jobbet klart med ett besked** i framsteget (`duger-inte`, `misslyckades`). Köpet avslutas som misslyckat med det dragna beloppet. Inget köps om.
8. **Filens rad skrivs före filen,** med personens märke, som i `las-tagning`. Id:t räknas ur köpet och innehållet, så en hämtning till ger samma filer. `sparaByggfil` och `avslutaKop` går i samma transaktion.
9. **Raderas personen medan tjänsten arbetar** sparas inget. Köpet avslutas med sitt belopp (`sparas-inte`), vilket krävs för att raderingsbeviset ska få sparas. Raderingen av personen väntar ändå tills tjänsten har raderat sitt och svaret står på köpet, och den koden kommer i 6.8-2. Ett återkallat andra ja stoppar nya köp, men det redan köpta får hämtas hem, och `radera` går alltid.
10. **Ett belopp som inte går att läsa är ett fel,** aldrig 0. Köpet står då öppet och räknas med högsta priset.
11. **Miljön:** `DEALERWORKER_MODELLTJANST_ADRESS` och `DEALERWORKER_MODELLTJANST_NYCKEL`. Saknas någon av dem, eller kopplingen, blir det `leverantor` före allt annat. De läses först när jobbet körs, ges bara till kopplingen och står aldrig i ett fel.

**Efter granskningen**

12. **Bilderna tvättas.** `lasUnderlag` vrider varje bild rätt och skriver om den utan uppgifter, så att ett namn eller en plats ur kameran aldrig går iväg. Det gäller också filmklienten, som läser samma funktion. En film tvättas inte än.
13. **Koden håller villkoret om beviset.** Den som ger en koppling måste också ge `arBevis`, annars skickas ingen bild av en person.
14. **Grinden gäller också vägen hem.** Är den stängd läses och hämtas inget om personen, och köpet står kvar med sitt nummer.
15. **Upptagen är inte oläsligt.** Svaren 408, 425, 429 och 5xx på frågan om läget eller en fil ger en ny fråga så länge jobbet har tid.
16. **Dras mer än det godkända** sparas det verkliga beloppet och filerna, och framsteget säger hur mycket det blev över (`over-priset`, `tal.over`). Förlagan stannar för granskning. Här är det ledarens val om nästa köp ska stoppas, för det hör till `grund/jobb`.

**Avvikelser**

- **Andra låset ändras.** Ledaren vill ha typerna som betalda, och då kan provet inte längre säga att ingen typ är betald. Det säger i stället exakt vilka två som är det, och att de nekas också med ett tak. Som nytt lås kommer att ingen koppling finns, prövat i `leverantor.test.ts`. Köpspärrens kod, `PRISLISTOR` och `purchase_limits` rörs inte.
- **`skicka.ts` får ett undantag.** I dag nekas varje fil av slaget `personer`, eftersom beviset för personens ja har samma slag. En vy är alltid av det slaget, så utan undantag går inget av stegen att pröva. Undantaget gäller bara en vald vy i köpets eget bygge, och bara när `arBevis` har svarat att den inte är ett bevis. Dörren till den saknas än, se sist.
- **Bara en modellfil.** Förlagan hämtar också råytan, upp till 1 GB. Bygget använder den förenklade i första hand.
- **Filmklienten** delas i två filer, så att skyddet mot dubbla köp står på ett ställe.

**Lämnas**

| Vad | Till |
|---|---|
| Kopplingen: nätanrop, tjänstens fältnamn och modellnamn, tillåtna filvärdar. Prislistan, taken 100 och 400, knappen, målet | 6.7-6, efter ägarens ja |
| Jobbkoden för `red-ut-kop` och sidan för oklara köp | 6.4-5 |
| Raderingen av personen ber tjänsten radera | 6.8-2 |
| Att göra personens bilder till valda vyer | 6.7-4 |

## 2. Det ägaren ser

Inget på skärmen. På den egna datorn visar `node verktyg/prov.ts tjanster/dealerworker` och `node verktyg/prov.ts grund/jobb` köpen mot den påhittade tjänsten.

## 3. Dörrar

`exports` ändras inte. `Jobbtyp` i `@scout/grund-jobb/typer` får `kopa-vyer` och `kopa-yta`: betalda, ett försök, ändamålet `leverantor`, lease 300 s. Inom paketet:

```ts
// leverantor/klient.ts. film.ts släpper ut Fraga, Ledning och Filmtider som förut.
export type Klienttider = { readonly bestallMs: number; readonly letaForsok: number; readonly vilaMs: number };

// leverantor/modell.ts
export const MODELLTJANSTEN = 'modelltjansten';
export type Modellsteg = 'front' | 'vyer' | 'yta';
/** kopa-vyer har front eller vyer, kopa-yta har yta. detalj finns bara på ytan. */
export type Modellpayload = { readonly bygge: string; readonly steg: Modellsteg; readonly detalj?: boolean; readonly filer: readonly string[] };
/** nr räknas från 0. storst är taket i byte, så att kopplingen kan sluta läsa. */
export type Modellfraga = Fraga | { readonly vad: 'fil'; readonly uppgift: string; readonly nr: number; readonly storst: number };
export type Modelledning = (fraga: Modellfraga, signal: AbortSignal) => Promise<{ readonly status: number; readonly kropp: unknown }>;
export type Modelltjanst = Leverantor & {
  /** null när antalet eller storleken är fel. Kastar med omtag när inget svar kom. Köper inget och får göras om. */
  hamtaFiler(uppgift: string, val: { antal: number; storst: number }, signal: AbortSignal): Promise<readonly Uint8Array[] | null>;
};
/** null när formen är fel. */
export function lasModellpayload(payload: Koder): Modellpayload | null;
export function skapaModelltjanst(val: { ledning: Modelledning; underlag: ReadonlyMap<string, Underlagsfil>; tider?: Klienttider }): Modelltjanst;

// miljo.ts
export type Modellatkomst = { readonly adress: string; readonly nyckel: string };
export function modellatkomst(miljo?: NodeJS.ProcessEnv): Modellatkomst | null;

// jobb/modellkop.ts
export type Koppling = (atkomst: Modellatkomst) => Modelledning;
export type Kopval = { readonly koppling?: Koppling; readonly arBevis?: Bevisprov; readonly tider?: Klienttider; readonly fragaMs?: number };   // utan koppling och arBevis: inget köp
/** Det som skiljer vyer och yta: filerna som går, vad som kommer tillbaka och hur en fil prövas. */
export type Stegregel = {
  filer(payload: Modellpayload, bygge: Bygge): readonly string[];
  leverans(payload: Modellpayload): readonly { readonly slag: 'vy' | 'yta'; readonly vy: string | null }[];
  readonly storst: number;
  /** Filtypen ur innehållet, eller null när filen inte duger. */
  prova(innehall: Uint8Array): Promise<string | null>;
};
/** Hämtar hem ett skickat köp och avslutar det. Köper aldrig. payload är köpets egen. */
export function hamtaKopet(
  val: Parameters<Jobbkod>[0], regel: Stegregel, kop: { kop: Kop; payload: Modellpayload; tjanst: Modelltjanst; fragaMs?: number },
): Promise<Resultat>;

// jobb/vyer.ts och jobb/yta.ts. De släpper också ut sina regler, VYER och YTA.
export const skapaKopaVyer: (val?: Kopval) => Jobbkod;
export const skapaKopaYta: (val?: Kopval) => Jobbkod;
```

- Svaret på `hamta` är `{ id, status, consumed_credits, filer }`. Orden för läget och krediterna är förlagans (`PENDING`, `IN_PROGRESS`, `SUCCEEDED`, `FAILED`, `CANCELED`). `filer` är ett antal: adresserna stannar i kopplingen.
- Till tjänsten går köpets id, receptet och filerna. Receptet är en fast text och fasta tal i koden. Inget i det kommer ur underlaget.

## 4. Prov

**Tjugo fall.** I dem ingår åtta som skrivs om ur games `tester/test_flode.py`: inställningar per kvalitet, dygnets tak, färre än tre vyer, entydigt val av vyer, okänd status, tappat svar, ofullständigt svar och utbytt bild. Resten är nya. **S** ska ses falla en gång, genom att skyddet tas bort för hand.

| Provfil | Fall | Antal |
|---|---|---:|
| `modell.test.ts` | Receptet per steg bär inget ur payloaden. Fel antal filer, fel steg och samma fil två gånger. **S** Lägena, och beloppen som inte går att läsa. Filerna: för få, för stor, tom, inget svar. **S** Minnet av skickade referenser delas med filmklienten. `radera` ger bevis | 6 |
| `modell-kop.test.ts` | För alla tre stegen, *och varje gång högst en beställning per köp*: allt på plats ger rätt slag, vinkel och märke, rätt belopp och bara de valda filerna. **S** Tappat svar, 5xx som ändå togs emot och svar med fel form. **S** Tjänsten tiger, och svaret kommer när jobbet har gett upp: oklart, en omstart ett dygn senare köper inget, och köpets id ger nummer, belopp och filer. **S** Två samtidiga anrop för samma jobb. **S** Stopp medan tjänsten arbetar: `redUt` och `hamtaKopet` avslutar köpet. **S** Taken 100 och 400 med skickade, oklara och avslutade köp, och ett äldre än ett dygn. **S** Personens gräns: stängd grind, inget andra ja, återkallat ja, beviset för ja:et, en vy som inte är vald, ett annat bygge, ett stängt, fel ordning. **S** Filer som inte duger. Återkallat ja och radering medan tjänsten arbetar. Utan miljövärden, koppling eller `arBevis` skickas inget. Efter granskningen: **S** bilderna utan uppgifter, **S** en upptagen tjänst, **S** grinden som stängs medan tjänsten arbetar, **S** ett belopp över det godkända | 14 |
| `leverantor.test.ts` (ändras) | Mappen har sex filer, och ingen når nätet. **S** Betalda typer med en kod är exakt de två, och ingen fil utanför `prov/` ger en koppling | – |
| `miljo.test.ts`, `kop-avstangd.test.ts`, `jobbtyper.test.ts` (ändras) | Båda värdena eller inget, och aldrig ett värde i ett fel. Andra låset enligt ovan. Facit | – |

- `film.test.ts` och `film-kop.test.ts` visar att `klient.ts` gör som förut. Efter granskningen ändras svaren när tjänsten är upptagen, och provfilerna är riktiga bilder.
- Båda nya provfilerna spärrar nätet. Bilder och modellfiler ritas i provet. Personer heter *Provperson A* och så vidare.

## 5. Beroenden och `granser.json`

Inget ändras, inte heller i låsfilen eller Dockerfilen. Paketet har redan `innehall-dockor`, `innehall-personer`, `sharp` och glTF-biblioteket.

## 6. Delarna

| Del | Väntar på |
|---|---|
| `klienten` | Inget. Skriver `klient.ts` och signaturerna i `modell.ts` och `pahittad-modelltjanst.ts` **först av allt** |
| `jobben` | Signaturerna. Skriver jobbtyperna, `miljo.ts` och signaturerna i `jobb/` **först av allt** |
| `proven` | Båda delarnas signaturer. Börjar med `hjalp-leverantor.ts` |

## Till ledaren

1. **Andra låset** ändras på ditt ord, före punkt 1 under *Öppna spärren* (ägarens ja). Vill du vänta stryks raderna i `grund/jobb` och `jobb/index.ts`, och resten står kvar.
2. **Dörr i `innehall/personer`, före 6.7-6.** Den ges som `arBevis` bredvid kopplingen. Utan den slutar varje köp med `leverantor`:
   ```ts
   /** Sant när filen är beviset för någons ja, också ett återkallat. Det skickas aldrig till en leverantör. */
   export async function arSamtyckesbevis(db: Las, filId: string): Promise<boolean>;
   ```
3. **Dörrar i `grund/jobb`, till 6.4-5.** Utan dem kan ett oklart köp utan nummer bara redas ut i prov (K05 och K06 i granskningen 31 december):
   ```ts
   redUt(tx, { kopId, hur: 'leta', kontoId, nu });
   sparaHittad(tx: Tx, hamtat: Hamtat, val: { kopId: string; uppgift: string }): Promise<void>;
   /** Jobbtypen och payloaden som köpet gjordes med. red-ut-kop behöver dem för att veta vart filerna ska. */
   lasKopetsUppgift(db: Las, kopId: string): Promise<{ typ: string; payload: Koder } | null>;
   ```
4. **Den riktiga tjänsten måste gå att fråga på vår referens.** Förlagan frågar bara på tjänstens eget nummer (läst). Pröva det före 6.7-6. Går det inte är det ägarens beslut.
5. **6.7-6:** ett mål per bygge, `dealer/<id>/bygge/<id>`, för båda typerna. Då spärrar ett oavslutat köp nästa. Ordet `bygge` saknas i `MALORD`. Krediterna i tabellen läses om hos tjänsten innan prislistan skrivs.
6. **6.7-4** ska använda samma vinkelnamn som tabellen ovan. De bör då flytta till `innehall/personer/underlag.ts`.
7. **Dörr i `grund/jobb`, före köpen.** Ett köp som tjänsten säger är misslyckat utan ett läsbart belopp går inte att avsluta i dag. Sedan kan klientens `hamta` skilja det från ett oläsligt svar:
   ```ts
   export type Koputfall =
     | { readonly lage: 'lyckat'; readonly krediter: number }
     /** null: leverantören säger inte vad det kostade. Köpet räknas då med högsta priset. */
     | { readonly lage: 'misslyckat'; readonly krediter: number | null }
     | { readonly lage: 'aldrig_skickat' };
   ```
8. **Ditt val:** ska nästa köp stoppas när tjänsten har dragit mer än det godkända? I dag säger bara jobbet det.
9. **6.8:** en film skickas med sina uppgifter. Den ska tvättas innan filmköpen öppnas.
