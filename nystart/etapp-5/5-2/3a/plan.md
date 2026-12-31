# 5.2 PR 3a: bordets logik

**Slutsats:** fem nya filer i `spel/blackjack/klient/`, en rättad rad i `regler.ts` och prov utan webbläsare. Två delar, omkring 1 450 rader med prov (skattat). Går det över 1 500 flyttas texterna för felkoderna (omkring 100 rader) till 4a, för 3b skickar inget kommando.

**Utfall:** så blev det. Felkodernas texter, `fel` och `feltext` nedan finns inte i 3a. De ligger färdiga i `del-anslutning.json` och går in med 4a.

**Mätt mot det riktiga bordet i minnet:** `behallRundan` gör ingenting i dag. Tills pengarna är bokförda ger `synligtLage` en avgjord runda fasen `dealer`, men `behallRundan` kräver `settled`. Händerna försvinner alltså när rundan är betald. Rättas här, med ett prov som kör en riktig runda.

## 1. Innehåll

| Fil | Vad | Del |
|---|---|---|
| `klient/anslutning.ts` | WebSocket till bordet. Prövar varje läge, går aldrig bakåt, ansluter igen inom en budget | `anslutning` |
| `klient/uppstart.ts` | Kopplar ihop anslutning och bordsläge. Säger till efter 30 s utan läge, men slutar inte försöka | `anslutning` |
| `klient/texter.ts` | Svenska och engelska: bordets faser, utfall, anslutningen, stängningens skäl och varje felkod | `anslutning` |
| `klient/bordsvy.ts` | Ren funktion: läge, klocka och val in, allt som visas ut | `vyn` |
| `klient/bordslage.ts` | Senaste läget, vald ruta, klockan och nästa omritning | `vyn` |
| `klient/regler.ts` | En rad: `behallRundan` godtar också fasen `dealer`. Aldrig `decisions`, för då saknas kort | `vyn` |
| `klient/index.ts`, `klient/package.json`, `klient/LAS-MIG.md`, `spel/blackjack/package.json`, `package-lock.json` | Dörren och beroendena | `vyn` |

**Lämnas:** bordssidan, allt som ritas, rutornas mått (44 och 50 px, två rader på smal telefon) och klickprov till 3b. Kommandon, mark, knapparnas spärr vid bruten anslutning och kön till fullt bord till 4a. Rörelser till PR 6.

## 2. Det ägaren ser

Inget på skärmen. Det går att köra: `node verktyg/prov.ts spel/blackjack/klient`. Bordet syns i 3b.

## 3. Dörrar

Allt nedan exporteras ur `@scout/spel-blackjack-klient`. En avvikelse skrivs i kvittot.

```ts
// anslutning.ts
export const AVBROTTSKODER = [1001, 1006, 1009, 1011, 1012, 1013] as const;       // allt annat utom 1008 räknas som 1006
export type Avbrottskod = (typeof AVBROTTSKODER)[number];
export type Anslutningsstatus =
  | { lage: 'ansluter' } | { lage: 'ansluten' }                                   // ansluten först när ett läge är godkänt
  | { lage: 'ansluter_igen' | 'bruten'; kod: Avbrottskod }                        // bruten: budgeten är slut, visa Återanslut
  | { lage: 'slut'; skal: Stangningsskal };                                       // inget mer försök
/** ny: första gången presentationen syns. forsta: första läget på den här anslutningen. mottaget: lokal tid. */
export type Lagesram = Readonly<{ lage: Bordslage; presentation: Presentation | null; ny: boolean; forsta: boolean; mottaget: number }>;
/** Det av webbläsarens WebSocket som används. Ingen typ ur lib.dom, för rotens typprövning läser filen genom provet. */
export type Kontakt = { readonly readyState: number; close(kod?: number, skal?: string): void;
  addEventListener(slag: string, gor: (handelse: any) => void): void; removeEventListener(slag: string, gor: (handelse: any) => void): void };
type Lyssnad = Pick<Kontakt, 'addEventListener' | 'removeEventListener'>;
export type Vackare = { natet?: Lyssnad; sidan?: Lyssnad & { readonly visibilityState: string } };
export type Anslutningsval = { ursprung: string; bordId: string; spelareId: string; WebSocket: new (adress: string) => Kontakt;
  tid: Tidtagare; lokalt: () => number; vackare?: Vackare };
export function skapaAnslutning(p: Anslutningsval & { vidRam(ram: Lagesram): void; vidStatus(status: Anslutningsstatus): void }):
  { starta(): void; ateranslut(): boolean; stoppa(): void };

// bordsvy.ts
export type Val = Readonly<{ ruta: number | null }>;                              // 4a lägger till mark
export type Underlag = Readonly<{ lage: Bordslage; plan: Presentation | null }>;  // plan: den som rundans kort följer
export type Bordsfas = 'utan_plats' | 'fullt' | 'insats' | 'given' | 'min_tur' | 'annans_tur' | 'forsakring' | 'avgjord';
export type Kortbild = Readonly<{ nyckel: number; kort: Kort | null }>;           // nyckel är shoeDraw. null är baksidan
export type Handbild = Readonly<{ handNr: HandNr; iTur: boolean; kort: readonly Kortbild[]; summa: string; sprucken: boolean;
  dubblad: boolean; insats: number; forsakring: number }>;
export type Rutbild = Readonly<{ ruta: number; agare: 'jag' | 'annan' | null; ledig: boolean; vald: boolean; redo: boolean; borta: boolean;
  insats: Insats; marker: readonly number[]; hander: readonly Handbild[] }>;      // hand 4 till 1, så att hand 1 ligger sist
export type Avgjord = Readonly<{ netto: ReturnType<typeof rundansNetto>; platser: ReturnType<typeof platsutfall>; sido: ReturnType<typeof sidoutfall> }>;
export type Bordsbild = Readonly<{ fas: Bordsfas; rutor: readonly Rutbild[]; dealer: { kort: readonly Kortbild[]; summa: string };
  sekunder: number | null; saldo: number; valuta: string; sprak: Sprak; pausadTill: number | null; knappar: Knappar; avgjord: Avgjord | null }>;
export function bordsvy(underlag: Underlag, nu: number, val: Val): Bordsbild;
export function avgjord(underlag: Underlag, nu: number): Avgjord | null;          // den enda funktion som nästa leverans fyller på
export function nastaAndring(underlag: Underlag, nu: number): number | null;      // nastaTid, och varje hel sekund i nedräkningen

// bordslage.ts
export type Bordsvisning = Readonly<{ bild: Bordsbild | null; anslutning: Anslutningsstatus }>;
export function taEmot(forra: Underlag | null, ram: Lagesram): Underlag;          // genom behallRundan
/** las och lyssna passar Reacts useSyncExternalStore: las ger samma objekt tills något ändras. */
export type Bordsvaljare = { las(): Bordsvisning; lyssna(gor: () => void): () => void; valjRuta(ruta: number | null): void };
export function skapaBordslage(p: { lokalt: () => number; tid: Tidtagare }):
  Bordsvaljare & { nyRam(ram: Lagesram): void; nyStatus(status: Anslutningsstatus): void; stoppa(): void };

// uppstart.ts
export type Bordet = Bordsvaljare & { readonly sen: boolean; ateranslut(): void; stang(): void };   // sen: 30 s utan läge, visa Ladda om
export function oppnaBordet(p: Anslutningsval & { tidsgransMs?: number }): Bordet;                   // lyssnarna hör också när sen ändras

// texter.ts
export type Bordstexter = { /* faser, utfall, rutor, anslutning */ stangt: Record<Stangningsskal, { text: string; vag: 'loggaIn' | 'lobby' }>;
  avbrott: Record<Avbrottskod, string>; fel: Record<Felkod, string> };
export const TEXTER: Readonly<Record<Sprak, Bordstexter>>;
export function feltext(kod: string, sprak: Sprak): string;                       // en okänd kod får en allmän text, aldrig koden
```

**Anslutningens regler**

| Händelse | Följd |
|---|---|
| Adress | `wss:` (eller `ws:` lokalt) till samma värd, `/shared-room/<bord>`. Inget underprotokoll, och klienten skickar aldrig något: servern stänger då med 1008 |
| Känt läge | Genom `synligtLage` och `synligPresentation`, och presentationens nummer ska stämma med läget. Är det trasigt, över 256 kB eller inte JSON kastas det, och en ny anslutning hämtar läget på nytt |
| Okänd `type` | Hoppas över |
| Lägre `version` eller `presentationVer` än den senaste | Hoppas över, också efter en återanslutning. Samma version tas emot: saldo och närvaro kan ha ändrats |
| 1008 | En ny anslutning. Stängs den före sitt första läge, oavsett kod, är det slut med det första skälet. Ett okänt skäl, som kanalens *Transport closed*, blir `nekad` |
| Alla andra stängningar, också 1000 och ett handslag som aldrig svarar (10 s) | Ny anslutning efter 250 ms, dubblat till 5 s, i 20 försök eller 60 s. Sedan `bruten`. Efter 1013 väntar den 5 s direkt, annars turas nio flikar om att stänga varandra |
| Ett godkänt läge | Ny budget. Att anslutningen öppnar räcker inte |
| Nätet kommer tillbaka, eller sidan visas | Ingen väntan, och `bruten` börjar om |

`ping_utan_svar` når aldrig webbläsaren: det är loggens ord. På tråden står 1011 `otillganglig`.

**Avviker från förplanen:** ingen kö på fyra lägen. Kön fanns för att bilden var långsam. Nu tas varje läge emot direkt, så inget kan ligga i kö.

**Vyns regler.** Ett kort i planen syns från sin tid i `korttider`, ett kort utanför planen direkt. Summan räknas bara på kort som syns. Dealerns vända kort och extrakort läses ur planen, för läget bär dem inte. Turen syns från `turnAt`, utfallet från `endAt`. Den som ansluter när rundan redan är betald ser bara nettot.

## 4. Prov

**S** = ses falla en gång. Kvittot säger vilken rad som bröts och vilket prov som föll.

| Provfil | Flyttat | Nytt |
|---|---|---|
| `klient/prov/anslutning.test.ts` | 18 av 42. 6 stryks av förplanen, 18 för att de gäller film och långsam bild | **S** 1008 med varje skäl, budget och *Återanslut*, trasigt läge hämtas på nytt, **S** dolt kort visas aldrig, 1013 väntar, en mottagare som kastar stoppar inte nästa läge |
| `klient/prov/bordsvy.test.ts` | 5 ur `shared-room-app` (rad 57, 1584, 1612, 1684, 1715) | **S** strax före och på varje korts tid, `turnAt` och `endAt`: varken kort, summa eller utfall finns i bilden före sin tid. Sju platser, två grannar med fyra händer, liggande kort byter aldrig hand eller ordning. Hand med kort 8 och senare, dealer med tolv kort |
| `klient/prov/bordslage.test.ts` | 3 ur samma (rad 791, 1789, 1964) | **S** en lyssnare (uppspelaren) som aldrig svarar, kastar, svarar sent eller två gånger: samma bild på samma tid. Omritning på rätt tid, `las` ger samma objekt, senaste läget kvar när anslutningen bryts |
| `klient/prov/uppstart.test.ts` | 2 ur `game-entry-contract` (rad 131, 142) | Ett sent läge öppnar ändå bordet. `stang` två gånger lämnar ingen timer eller lyssnare |
| `klient/prov/texter.test.ts` | – | **S** typen fäller en felkod, ett skäl eller en kod utan text. Provet läser koderna ur källtexten i `tjanster/spelserver/kanal/anslutning.ts` och `tjanster/realtidskanal/brygga.ts`, och faller om en ny saknas eller om inga hittas. Ingen tom text, inget ord ur ordlistan, ingen kod i texten |
| `klient/prov/regler.test.ts` | – | **S** fasen `dealer` behålls, `decisions` inte |
| `spel/blackjack/prov/klientens-bord.test.ts` | – | **S** en hel runda mot den riktiga koordinatorn, med hit, delning och dealerns extrakort. En ny klient ansluter vid varje händelse och visar samma bild som den som satt med från början. Undantaget är den betalda rundan: där skiljer bara händer och dealerns kort, och provet säger det. Händerna är kvar hos den som satt med |

Det sista provet ligger i `spel/blackjack/prov`, för bara den mappen får läsa både spelbordet och klienten.

## 5. Beroenden

Inget nytt yttre beroende och ingen ändring i `granser.json`. Rader sist i listan, och samma rader i låsfilen: `spel/blackjack` får `@scout/spel-blackjack-klient` och klienten får `@scout/visning-utseende` (ordlistan), båda som utvecklingsberoenden.

**Till ledaren**

| Nr | Behov | Varför |
|---:|---|---|
| 1 | Resultat per hand, sidoinsatser och dealerns slutliga kort efter avräkningen, också för den som ansluter då | `avgjord` har bara nettot. `platser` och `sido` är tomma mot den riktiga servern tills fälten i `me.lastSettlement` är inne. Klienten räknar aldrig ut dem själv |
| 2 | `kanAngra: boolean` i `Bordslage['me']`, före 4a | Annars syns *Ångra* när det inte finns något att ångra |
| 3 | Stängningskoderna som en typ i `kontrakt/kommandon` | Då fäller typen en kod utan text, och provet slipper läsa serverns källtext |
| 4 | 3b: *Återanslut* laddar om sidan vid andra trycket | Har inloggningen gått ut under avbrottet nekas handslaget med 401, och webbläsaren ser bara 1006. Omladdningen leder till inloggningen |

## 6. Delar

| Del | Skriver bara i | Rader (skattat) |
|---|---|---:|
| `vyn` | `bordsvy.ts`, `bordslage.ts`, `regler.ts`, `index.ts`, paketfilerna, låsfilen, `LAS-MIG.md`, proven `bordsvy`, `bordslage`, `regler`, `lage.ts` och `klientens-bord` | 720 |
| `anslutning` | `anslutning.ts`, `uppstart.ts`, `texter.ts` och deras prov | 730 |

Båda skriver först av allt typerna i avsnitt 3 i sina egna filer, och läser den andras därifrån. `uppstart.test.ts` körs när `bordslage.ts` finns.
