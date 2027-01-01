# 6.8-F2: filmtjänstens klient och en påhittad tjänst

**Slutsats:** en klient som tolkar filmtjänstens svar, och en påhittad tjänst som proven styr. Omkring 950 rader med prov i två delar (skattat; förplanen säger 480). Ingen databasfil, inget nytt beroende och ingen ändring i `grund/jobb`. **Köpen är lika stängda som förut:** klienten har ingen väg ut på nätet, och ingen kod utanför proven använder den.

## 1. Innehåll

Allt ligger i `tjanster/dealerworker`.

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `leverantor/typer.ts` | Gränssnittet får `filer`, `leta` och köpets referens. Typen `Underlagsfil` | 25 | A |
| `leverantor/film.ts` (ny) | Klienten: beställer en gång, letar efter ett tappat svar, hämtar läget, raderar. Når tjänsten bara genom en `Ledning` som skickas in | 170 | A |
| `prov/pahittad-filmtjanst.ts` (ny) | Den påhittade tjänsten, i minnet | 110 | A |
| `prov/film.test.ts` (ny) | Klienten mot tjänsten, utan databas | 230 | A |
| `leverantor/skicka.ts` | Prövar också grinden och varje fil, i samma transaktion som personens ja. Skickar med referensen | 35 | B |
| `leverantor/underlag.ts` (ny) | Läser filerna ur det privata lagret innan köpet görs | 45 | B |
| `miljo.ts` | `personfilerOppna`: samma regel som i studion, bara exakt `ja` | 6 | B |
| `prov/hjalp-leverantor.ts` (ny) | Hjälpen `varld` ur `prov/leverantor.test.ts`, flyttad så att två provfiler delar den | 95 | B |
| `prov/film-kop.test.ts` (ny) | Klienten genom hela slingan och den riktiga köpspärren | 200 | B |
| `prov/leverantor.test.ts`, `prov/miljo.test.ts`, `LAS-MIG.md` | Se avsnitt 4. Reglerna under *Köpa hos en leverantör* | 60 | B |

**Avgöranden**

1. **Referensen är köpets id.** Den följer med beställningen, och tjänsten går att fråga på den. Så reds ett tappat svar ut utan ett nytt köp.
2. **Beställningen görs en gång.** Är svaret borta, sent eller oläsligt frågar klienten tjänsten på referensen, inom de 15 s som köpspärren ger. Finns beställningen blir köpet skickat med sitt nummer. Annars kastar klienten, och köpet blir oklart. *Saknas* är aldrig ett bevis för att inget köptes: beställningen kan komma fram sent.
3. **Klienten minns varje referens den har skickat.** Ett andra anrop med samma referens kastar innan något skickas. Det är ett skydd till, utöver köpspärren.
4. **Ett svar på `leta` måste bära vår referens.** Bortser tjänsten från frågan och svarar med alla beställningar får klienten aldrig ta någon annans. Två träffar är ett fel.
5. **Ett säkert nej ges bara när inga filer följde med och tjänsten svarar att den inte har referensen.** Klienten frågar också efter ett nej: finns beställningen blir köpet skickat med sitt nummer, och går det inte att fråga kastar klienten. Har tjänsten fått en fil kan den ha den kvar, och då kastar klienten (punkt 4 under *Öppna spärren* i `grund/jobb/LAS-MIG.md`). Statuskoderna för ett nej är förlagans tio, och svaret får inte bära ett nummer.
6. **Krediter är ett helt tal från 0.** Text, decimaler, minus, tomt eller ett för stort tal kastar. Inget blir 0, och klienten räknar inga belopp.
7. **`radera` läser tillbaka.** Beviset ges först när tjänsten svarar att beställningen inte finns.
8. **Filerna prövas där personens ja prövas**, så att ingen jobbkod kan glömma det:
   - Har köpet en person ska grinden vara öppen. Dealerworkern läser samma variabel som studion. Den sätts inte här.
   - Varje fil ska ligga i det privata lagret, inte vara på väg bort, och ha köpets person eller ingen alls.
   - En fil utan märke som ändå hör till någon (`lasFilensPersonlage`) nekas.
   - Varje fil av slaget `personer` nekas. Där ligger beviset för personens ja, och det får aldrig skickas. Personens egna bilder har samma slag, så de väntar på en dörr, se sist.
9. **Fel är `Jobbstopp` med en kod.** Tjänstens text, numret och referensen följer aldrig med.

**Avvikelser från förplanen:** `skicka.ts` kom med köpspärren och får här bara fler nej. Köpspärren i `grund/jobb` rörs inte. Prislistan och den betalda jobbtypen byggs inte, fast `grund/jobb/LAS-MIG.md` lägger dem här: då hade två av de tre låsen öppnats.

**Lämnas**

| Vad | Till |
|---|---|
| Den riktiga ledningen: adress, nyckel, tjänstens eget format, modell och text till filmen | 6.8-2, efter ägarens ja |
| Prislistan, den betalda jobbtypen, att hämta hem filmen | 6.8-4 |
| Jobbkoden för `red-ut-kop`, och knappen | 6.4-5 |
| Raderingsjobbet anropar `radera` | 6.8-2. Kräver två dörrar, se sist |
| När en ankarbild är för gammal (`innehall/filmklipp/ankarbild.ts`), och att läsa och skriva dess rader | 6.8-2 |

## 2. Det ägaren ser

Inget på skärmen. På den egna datorn visar `node prov/databas/kor.ts tjanster/dealerworker` köpet mot den påhittade tjänsten: tappat svar, sent svar, avbrott, dubbla anrop och oläsliga svar. Varje gång finns högst en beställning.

## 3. Dörrar

`exports` ändras inte. Inom paketet:

```ts
// leverantor/typer.ts
export type Underlagsfil = { readonly id: string; readonly typ: string; readonly innehall: Uint8Array };
export interface Leverantor {
  /** Filerna som skicka tar med. Anropas innan köpet sparas. Kastar Jobbstopp underlag när payloaden eller en fil inte duger. */
  filer(payload: Koder): readonly string[];
  /** Kostar pengar. referens är köpets id. */
  skicka(payload: Koder, signal: AbortSignal, referens: string): Promise<Leverantorssvar>;
  /** Frågar på vår referens. saknas betyder bara att tjänsten inte har den nu. */
  leta(referens: string, signal: AbortSignal): Promise<{ readonly lage: 'finns'; readonly uppgift: string } | { readonly lage: 'saknas' }>;
  hamta(uppgift: string, signal: AbortSignal): /* som i dag */;
  radera(uppgift: string, signal: AbortSignal): Promise<Koder>;
}

// leverantor/film.ts
export const FILMTJANSTEN = 'filmtjansten';
export type Fraga =
  | { readonly vad: 'bestall'; readonly referens: string; readonly recept: Koder; readonly filer: readonly Underlagsfil[] }
  | { readonly vad: 'leta'; readonly referens: string }
  | { readonly vad: 'hamta' | 'radera'; readonly uppgift: string };
/** Svaret som det kom. Kastar när inget kom. Bara proven har en. */
export type Ledning = (fraga: Fraga, signal: AbortSignal) => Promise<{ readonly status: number; readonly kropp: unknown }>;
export type Filmtider = { readonly bestallMs: number; readonly letaForsok: number; readonly vilaMs: number };   // 10 000, 3, 500
export function skapaFilmtjanst(val: { ledning: Ledning; underlag: ReadonlyMap<string, Underlagsfil>; tider?: Filmtider }): Leverantor;

// leverantor/underlag.ts: bara bild och MP4, bara det privata lagret, högst 50 MB tillsammans (skattat)
export function lasUnderlag(val: Pick<Parameters<Jobbkod>[0], 'db' | 'privat' | 'avbryt'>, filer: readonly string[]): Promise<ReadonlyMap<string, Underlagsfil>>;

// leverantor/skicka.ts: grinden läses ur processens miljö, och ingen kan skicka med ett eget svar
export function skickaTillLeverantor(val, leverantorer: Leverantorer, nu?: () => Date): Promise<string>;

// miljo.ts
export const personfilerOppna: (miljo?: NodeJS.ProcessEnv) => boolean;

// prov/pahittad-filmtjanst.ts
export function pahittadFilmtjanst(): {
  ledning: Ledning;
  /** Hur nästa frågor av ett slag besvaras, i ordning. Utan regel svarar tjänsten rätt. */
  styr(vad: Fraga['vad'], ...satt: Satt[]): void;
  bestallningar(): readonly { uppgift: string; referens: string; recept: Koder; filer: readonly string[] }[];
  fragor(vad: Fraga['vad']): number;
  slutfor(uppgift: string, svar: { status: string; krediter: unknown }): void;
};
```

- Payloaden är `{ filer: [id, …], … }`. Resten är tal och koder och går orört till ledningen.
- Svarens form är `{ id }`, `{ bestallningar: [{ id, referens }] }` och `{ id, status, cost: { credits } }`. Orden för läget och `cost.credits` är förlagans. Att det går att leta på en referens är ett krav vi ställer, inte något vi har läst.
- `Satt` är: ta emot och tappa svaret, bryt innan något är mottaget, svara med en viss status och kropp (mottagen eller inte), och håll svaret (mottagen före eller efter väntan).
- **Den påhittade tjänsten slår aldrig ihop två beställningar med samma referens.** Annars hade ett dubbelt köp sett rätt ut.

## 4. Prov

**Skrivs om:** tre fall ur casino `filmen/tester/runway-api.test.ts` (oklart 4xx, ett anrop som kan ha gått skickas aldrig igen, det dragna beloppet). Resten där gäller liggaren, taken och saldot, som köpspärren redan har. **Nya:** 13. **S** ska ses falla en gång, genom att skyddet tas bort för hand.

| Provfil | Fall | Antal |
|---|---|---:|
| `film.test.ts` | **S** Tappat svar ger numret. **S** Varje oklart svar (408, 409, 425, 499, 5xx, omdirigering, 200 utan nummer, fel form, text, tomt), mottaget eller inte. **S** Beställningen kommer fram efter att klienten gav upp, och `leta` hittar den. Avbrott mitt i. **S** Två anrop samtidigt, och ett omförsök. **S** Säkert nej utan filer när tjänsten saknar beställningen, aldrig med filer, och numret när den ändå finns. **S** `leta`: ingen, en, två, fel form, någon annans referens. **S** `hamta`: lägena, och beloppen som inte går att läsa. `radera`: bevis, en gång till, finns kvar. Felen bär ingen text ur svaret. *I alla: högst en beställning* | 10 |
| `film-kop.test.ts` | Tappat svar: köpet är skickat med nummer och jobbet klart. **S** Tjänsten tiger: köpet är oklart, slingan startas om en dag senare, en enda beställning finns, och `leta` och `hamta` med köpets id ger nummer och belopp. Processen försvinner mitt i anropet: samma sak. **S** Personens gräns som tabell: stängd grind, bara det första ja:et, en annan persons fil, en omärkt fil som hör till någon, **S** beviset för personens ja, en publik fil, en fil på väg bort och en persons fil på en dealer utan person ger noll anrop. Grinden sätts i provets egen process, som i studions prov. Med allt på plats går just de filerna. En trasig, för stor eller fel sorts fil stoppar före köpet | 5 |
| `leverantor.test.ts` (ändras) | Mappen har de fyra filerna. **S** Ingen fil utanför `prov/` läser `film.ts`. Koden i `leverantor/` nämner varken `fetch`, `node:http`, `node:https`, `node:net` eller en webbadress. Fallet om personens ja får en öppen grind | – |
| `miljo.test.ts` (ändras) | Bara exakt `ja` öppnar | 1 |

- Båda nya provfilerna spärrar nätet med `sparraNat`.
- `grund/jobb/prov/kop-avstangd.test.ts` ändras inte och ska vara grönt.
- **Kör:** `node prov/databas/kor.ts tjanster/dealerworker`, `node --test grund/jobb/prov/kop-avstangd.test.ts` och `node --test prov/klick/startprogram/dealerworker.test.ts`.
- Påhittade personer heter *Provperson A* och så vidare. Filernas innehåll är några byte skrivna i provet.

## 5. Beroenden och `granser.json`

Inget ändras. `grund-filer`, `grund-jobb` och `innehall-personer` finns redan i paketet, och rollen `dealerworker` får redan läsa vyn `person_files`.

## 6. Delarna

| Del | Skriver bara i | Väntar på |
|---|---|---|
| A `klienten` | `leverantor/typer.ts`, `leverantor/film.ts`, `prov/pahittad-filmtjanst.ts`, `prov/film.test.ts` | Inget. Skriver `typer.ts` och signaturerna i `film.ts` och `pahittad-filmtjanst.ts` **först av allt** |
| B `personens-grans` | `leverantor/skicka.ts`, `leverantor/underlag.ts`, `miljo.ts`, `LAS-MIG.md`, `prov/hjalp-leverantor.ts`, `prov/film-kop.test.ts`, `prov/leverantor.test.ts`, `prov/miljo.test.ts` | A:s typer. Börjar med `skicka.ts` och `hjalp-leverantor.ts`, och skriver `film-kop.test.ts` sist |

## Till ledaren

1. **Villkoret för att öppna köpen är halvt uppfyllt.** Klienten kan reda ut ett tappat svar, men bara om den riktiga tjänsten går att fråga på vår referens. Förlagan visar bara en fråga på tjänstens eget nummer (läst). Det måste läsas och prövas före 6.8-2. Går det inte är det ett beslut för ägaren.
2. **Två dörrar i `grund/jobb` saknas för 6.4-5.** Ingen databasfil behövs, för rollen får redan skriva numret:
   ```ts
   redUt(tx, { kopId, hur: 'leta', kontoId, nu });   // ett tredje val, kräver att numret saknas
   /** Skriver numret som leta gav. Bara för ett red-ut-kop som pågår och gäller just det köpet. */
   sparaHittad(tx: Tx, hamtat: Hamtat, val: { kopId: string; uppgift: string }): Promise<void>;
   ```
   Till dess blir köpet kvar som oklart: det spärrar målet och räknas med högsta priset.
3. **Två dörrar till för raderingen (6.8-2):** `kopAttRadera(db: Las, personId: string): Promise<Kop[]>` och `sparaKopradering(tx: Tx, val: { kopId: string; bevis: Koder; nu: Date }): Promise<void>`. Utan dem väntar raderingen för alltid på ett köp med nummer. Inget sådant kan finnas medan köpen är stängda.
4. **`grund/jobb/LAS-MIG.md`, punkt 5 under *Öppna spärren*,** bör lyda: *Leverantören, dess ledning, prislista och betalda typ är byggda (6.7-F7 och 6.8-4), och den går att fråga på köpets id.*
5. **6.7-F7** ska också ha `filer` och `leta`: de står i det gemensamma gränssnittet.
6. **En dörr i `innehall/personer` krävs innan personens egna bilder kan skickas,** alltså före 6.7-F7 och före 6.8-2 om den ska ta sådana:
   ```ts
   /** Sant när filen är beviset för någons ja, också ett som är återkallat eller gäller ett utkast. Det skickas aldrig till en leverantör. */
   export async function arSamtyckesbevis(db: Las, filId: string): Promise<boolean>;
   // SELECT FROM studio.person_consents WHERE document_asset_id = $1
   ```
   Till dess nekar `skicka.ts` hela slaget `personer`. Med dörren byts raden i `kravFiler` till `await arSamtyckesbevis(tx, id)`. Rollen `dealerworker` läser redan tabellen.
7. **Ett nej till en beställning med filer blir oklart** och kräver en människa. Det går att mjuka upp i 6.8-2, om tjänsten visar att den tar bort filerna.
