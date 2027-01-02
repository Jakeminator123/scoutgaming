# 6.5-5-dorrar: dörrarna för att räkna fram fler kort

**Slutsats:** en ren funktion som säger vilka kort som går, jobbtypen `rakna-kort` med sin uppgift, en dörr som sparar klippet och en som läser dem. Ingen databasfil, ingen rättighet, inget beroende, ingen skärm, ingen rutt och ingen jobbkod.

## 1. Filer

| Fil | Vad |
|---|---|
| `innehall/filmklipp/framrakning.ts` (ny) | Korten i listan som går ur ett klipp, och gränsen |
| `innehall/filmklipp/raknajobb.ts` (ny) | Jobbets uppgift och mål |
| `innehall/filmklipp/klippid.ts` | Id:t för ett framräknat klipp |
| `innehall/filmklipp/lagring.ts` | Sparningen och läsningen, sist. Insättningen och filprövningen ur `sparaTagningensKlipp` bryts ut och delas |
| `innehall/filmklipp/package.json`, `LAS-MIG.md` | Två rader sist i `exports`, och reglerna |
| `innehall/filmklipp/prov/` | `framrakning`, `raknajobb` och `framraknade-klipp` (nya), `klippid` |
| `grund/jobb/typer.ts`, `jobbtyper.ts`, `koder.ts`, två prov, `LAS-MIG.md` | Typen `rakna-kort` och målordet `klipp` |
| `tjanster/dealerworker/prov/leverantor.test.ts` | Typen är fri från köp |

`granser.json` ändras inte: varje läsning finns redan.

## 2. Dörrar

```ts
// ./framrakning
export type Spelarkort = { readonly plats: Plats; readonly hand: HandNr; readonly kort: number };
export type Kortbord = { readonly matt: Bordsmatt; readonly lage: (kort: Spelarkort) => Kortlage | null };
export type Framrakning = { mal: Spelarkort; langst: number; utfall: 'mojligt' | 'for-langt'; fran: Ankare; till: Ankare };
export const LANGSTA_FLYTT = 70;
export function framraknade(klipp: Pick<Filmklipp, …>, lista: readonly Listrad[], bord?: Kortbord): readonly Framrakning[];
// ./raknajobb
export type Raknajobb = { readonly dealer: string; readonly klipp: string; readonly mal: readonly Spelarkort[] };
export function lasRaknajobb(payload: unknown, lista: readonly Pick<Listrad, 'mal'>[]): Raknajobb | null;
export const raknamal: (val: Pick<Raknajobb, 'dealer' | 'klipp'>) => string; // dealer/<dealer>/klipp/<klipp>
// ./klippid
export function framraknatId(val: { klipp: string; mal: Spelarkort; generation: string }): string;
// ./lagring
export function sparaFramraknatKlipp(tx: Tx, ny: { dealerId; kalla; mal: Spelarkort; film; spar }): Promise<{ utfall: 'ny' | 'fanns'; klipp: string }>;
export function lasFramraknadeKlipp(db: Las, sokt: { kalla; dealerId }): Promise<readonly { id; mal; generation; granskning; film; spar }[]>;
```

## 3. Avgöranden

| Sak | Så blir det | Skäl |
|---|---|---|
| Gränsen | 70 av kamerans punkter mellan kortens mitt | Kort 2 till 7 ligger högst 67 från kort 1 i samma hand, den andra handen minst 78. Längre är inte prövat på riktig film |
| Rörelsens fält | Tomma | Filmen följer inte källans rörelse till det nya kortet. Källan hittas genom `derived_clip_id` |
| Snittets kolumner | Tomma | Klippet är inte kapat, så läsningarna av kapade klipp ändras inte. Originalet låser tagningen |
| Ankarna | Källans när korten delar ställningen, annars målets ur listan | Handen vid ett lagt kort har en egen ställning för varje kort |

## 4. Prov

Gränsen och vridningen på båda sidor, påhittade bord, riktiga listan, uppgiftens fält, raden kolumn för kolumn, godkänd källa ger ogranskat klipp, varje nej, återkallat ja, låst tagning, fel roller, och med två anslutningar: samma kort två gånger, källan underkänns och tagningen tas bort åt båda hållen.

## 5. Lämnas

Skärmen, rutten med prövningen i `clip_choices`, jobbkoden och dess publika sparväg (6.5-5), och baklänges.
