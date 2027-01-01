# PR 6b: en hel hand i den grå studion

**Slutsats:** omkring 1 400 rader med prov (skattat; förplanen sa 700), i tre delar. Utvecklaren trycker *Spela en hel hand*, och dockan från 5b delar en av serverns tolv provhänder till slutet. Servern avgör utfallet. Saknas rörelser, dockan eller ljudet går handen ändå klart med samma kort på samma plats. Inga pengar, ingen databasfil, inget nytt yttre beroende, ingen ändring i `granser.json`.

Förplanen räknade inte med hämtningen som kan hänga, vakten mot en stillastående bild, ljudet och proven av dem. Blir det trångt stryks ljudet först.

## 1. Innehåll

Allt utan mapp ligger i `ytor/studio/app/(studion)/4-gra-studio/`.

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `handtyper.ts` | Bara typer: det som delarna delar | 50 | rutten |
| `ytor/studio/provrundsrutter.ts` | Bara typer: kroppen och svaret | 15 | rutten |
| `ytor/studio/app/api/provrunda/route.ts`, `rutt.ts`, `indata.ts` | Rutten, en rad per metod, och prövningen av kroppen | 45 | rutten |
| `handrader.ts` | Ren kod: klippraderna som valet behöver, ur kartans rutor | 40 | rutten |
| `ytor/studio/package.json`, låsfilen | Två paket i repot, avsnitt 5 | 6 | rutten |
| `handen.ts` | Utan React: hämtar steg, väljer, hämtar rörelser, spelar, vaktar | 230 | handen |
| `ljud.ts` | Ljudet av ett kort, räknat fram i webbläsaren | 70 | handen |
| `dockan.ts`, `dockhallaren.ts` | Handen får samma docka som korten, och sidan får handens läge | 80 | handen |
| `spela.tsx` | Knappen och raden om läget. Under *Visa mer*: handen, stega, halv fart, ljud | 110 | ytan |
| `rundan.tsx` | Steget led för led, välj bort en rörelse, utfallet per plats | 110 | ytan |
| `gra-studio.tsx`, `page.tsx`, `kortval.ts` | Kopplar ihop. `vagnamn` tar lösare typer | 25 | ytan |
| `ytor/studio/texter/gra-studio.ts`, `texter/studio.ts`, `ytor/studio/LAS-MIG.md` | Orden och avsnittet | 85 | ytan |
| Prov, avsnitt 4 | | 560 | alla |

**Avgöranden**

1. **Rutten minns inget.** `{ hand, steg }` ger alltid samma kort och samma utfall, med ny starttid. `provhand` avgör, och svaret har redan gått genom `synligtLage` och `synligPresentation`. Sidan hämtar ett steg i taget och aldrig nästa i förväg, så det dolda kortet finns inte i webbläsaren före vändningen.
2. **Rutten når aldrig pengar.** Den läser bara `provhand`, kontraktet och kontot. `granser.json` stänger redan `grund/planbok` för studion, och det är orört.
3. **Valet är spelets.** `valjRorelser` avgör film, variant, kast eller direkt. Raderna räknas på servern ur kartans rutor, utan listans versioner och avtryck. Prövat: samma val, tider och farter som hela listan i alla steg av alla tolv händer.
4. **En rörelse som inte kommer** inom fyra sekunder väljs bort i den handen, och valet räknas om. Högst sex sekunder och tre val per steg. Sedan läggs korten som de är.
5. **Vakten:** rör sig inte dockans `ruta()` på fyra sekunder (utebliven första bild, dold flik) ställs stegets slut och handen går vidare. Ingenting väntar på en film utan gräns.
6. **Samma docka.** Det senaste trycket gäller: ett kort avbryter handen, och handen avbryter ett kort. *Film*, ny nivå och lämnad sida stoppar.
7. **Stega** är ett serversteg i taget. *Nästa steg* hoppar också till slutet av det som spelas. **Halv fart** ändrar bara visningen och gäller från nästa steg.
8. **Välj bort** under *Rundan* gäller nästa gång, bara i fliken. Inget sparas.
9. **Ljudet är av från start.** Det räknas fram med WebAudio, så ingen ljudfil saknas eller läggs i Git. Går det inte är det tyst, utan fel.
10. **Utfallet** står per plats: vinst, lika eller förlust, ur serverns kvitto. Aldrig ett belopp.

| Det här går fel | Det här händer |
|---|---|
| Rörelser saknas, är trasiga eller hänger | Kortet glider själv eller läggs direkt. Raden under *Rundan* säger vilket |
| Dockan går inte att hämta, eller `DOCKFILER` saknas | Korten läggs i stegets tid, och raden säger att dockan inte visas |
| Rutten svarar inte eller nekar | Handen stannar med en mening. Korten ligger kvar, och knappen börjar om |
| Scenen är inte klar | Knappen är avstängd och säger varför |

**Lämnas:** hel hand med film och filmdealer (PR 8). Förval och bortval som sparas (6.2-1). Hand 3 och 4 med egna rörelser (5c): deras kort glider själva. `hand` och `moment` i adressen. Egen docka (PR 7). Marker som rör sig.

## 2. Det ägaren kan se

```
node prov/klick/start.ts --port 4840 --docka <mapp med den lätta dockan och de bakade filerna> --filer <mapp med bord.glb>
```

Logga in på `http://localhost:4840/logga-in` med Scoutkontot, välj *Utvecklare* och öppna steg 4, *Grå studio*.

1. Tryck *Spela en hel hand*. Dockan delar, vänder, samlar in och blir klar. Den kortaste handen tar omkring 15 s, en vanlig omkring 27 s.
2. Läs under *Rundan* vad varje led blev, och utfallet per plats.
3. *Visa mer*: välj en annan hand, slå på *Stega* och tryck *Nästa steg*. Slå på *Halv fart*, och *Ljud*.
4. Välj bort en rörelse under *Rundan* och spela igen: en annan rörelse används, eller kortet glider själv.
5. Samma sak på 390 punkter och med tangentbordet.

Utan mapparna visas provdockan. Hon har rörelser för hand 1 och för sig själv, och resten läggs utan film. Det visar också att handen går klart ändå.

## 3. Dörrar

Inget pakets `exports` ändras. Nytt mellan delarna:

```ts
// ytor/studio/provrundsrutter.ts. POST /studio/api/provrunda
export type Provrundsbegaran = { readonly hand: string; readonly steg: number };
export type Provrundssvar = { readonly lage: Bordslage; readonly presentation: Presentation };

// rutt.ts: skyddad(app, { slag: 'skriv', yta: 'scout', vy: 'utvecklare', ratt: 'innehall.lasa', indata: provrundan }, gor)
// indata.ts: exakt två fält, `hand` ur PROVHANDER och `steg` ett heltal inom handen. Annars null
export function provrundan(ra: unknown): Provrundsbegaran | null;

// handtyper.ts
export type Handrad = Klipprad & { readonly fil: string };
export type Provhandval = { readonly id: string; readonly namn: string; readonly antalSteg: number };
export type Handval = { readonly stega: boolean; readonly halvFart: boolean; readonly ljud: boolean; /** Filnamn. */ readonly bort: ReadonlySet<string> };
export type Handled = { readonly handling: Handling; readonly mal: Handrad['mal']; readonly satt: Trappsteg; readonly fil: string | null };
export type Handlage = {
  readonly slag: 'tom' | 'hamtar' | 'spelar' | 'vantar' | 'klar' | 'stannade';
  readonly hand: string | null; /** Steg som ligger färdiga på bordet. */ readonly steg: number; readonly kort: number;
  readonly led: readonly Handled[]; readonly utanDocka: boolean;
  readonly utfall: readonly { readonly plats: number; readonly utfall: 'vinst' | 'lika' | 'forlust' }[];
};
/** `spela` är null utan scen och under Film. */
export type Handhallare = { readonly lage: Handlage; readonly spela: ((hand: Provhandval) => void) | null; readonly nasta: () => void; readonly stoppa: () => void };

// handrader.ts
export function handrader(rutor: readonly Ruta[]): readonly Handrad[];

// handen.ts. Klockan, hämtningen och dockan skickas in, så att provet styr dem
export type Handscen = { spela(hand: Provhandval, val: Handval): void; nasta(): void; stoppa(): void };
export function skapaHanden(p: {
  docka: () => Promise<Docka | null>; lagg: Uppspelare['lagg']; steg: (b: Provrundsbegaran, avbrott: AbortSignal) => Promise<Provrundssvar | null>;
  rorelse: (fil: string, avbrott: AbortSignal) => Promise<Bakning | null>; rader: readonly Handrad[];
  efter: (ms: number, gor: () => void) => () => void; ljud: Ljud; vidLage: (lage: Handlage) => void;
}): Handscen;

// ljud.ts. Kastar aldrig
export type Ljud = { kort(): void; vand(): void; stang(): void };
export function skapaLjud(skapa?: () => AudioContext): Ljud;

// dockan.ts, dockhallaren.ts
export type Dockan = Dockscen & { tillHanden(): Promise<Docka | null> };
export type Dockhallare = { /* som i 5b */ readonly hand: Handhallare };
export function useDockan(uppspelare: Uppspelare | null, dockfiler: string | null, vald: boolean, rader: readonly Handrad[], val: Handval): Dockhallare;
```

**Till klickprovet** har `Spela` `data-hand` (`slag`), `data-steg` och `data-kort`, skrivna i samma rendering.

## 4. Prov

Flyttade ur de gamla repona: 0 fall. **S** = ska ses falla en gång.

| Fil | Nytt | Fall |
|---|---|---:|
| `prov/klick/startat/sidan/uppladdningen.test.ts` (riktig databas, ingen webbläsare) | **S** Utloggad, spelare och bolagskonto 401, Scoutkonto utan utvecklarens vy 403, utvecklaren 200. Trasig kropp 400 eller 422. Inget skrivet i spelets och bokföringens tabeller. **S** Det dolda kortet finns inte i svaret före vändningen | 2 |
| `ytor/studio/prov/rutter.test.ts` | Okänd hand, steg utanför handen, decimaltal och extra fält ger null | 1 |
| `4-gra-studio/prov/handrader.test.ts` | **S** Samma val som med hela listan i alla tolv händer. Inget avtryck och ingen listversion följer med | 2 |
| `4-gra-studio/prov/handen.test.ts` | **S** Alla klipp borta: alla tolv går klart, med samma kort på samma plats och samma utfall som med klipp. En hämtning som hänger. En docka vars ruta aldrig rör sig. Ingen docka alls. Serverfel stannar och går att börja om. Stega och *Nästa steg*. Halv fart ändrar inte korten. Senaste trycket gäller. En bortvald rörelse används inte | 9 |
| `4-gra-studio/prov/dockan.test.ts` | Kort och hand delar en docka. **S** Ett kort som hämtas när handen börjar ritar inte över den. 5b:s tre fall står orörda | 2 |
| `4-gra-studio/prov/ljud.test.ts` | Utan `AudioContext`, och med en som kastar: tyst | 1 |
| `prov/klick/startat/sidan/hel-hand.ts`, i samma öppna sida som 5b:s fall i `studion.test.ts` | *Stega* på, handen *dealerns-blackjack*: *Nästa steg* till `data-hand="klar"`. Korten på bordet syns i bilden. `brister` är tom på 390 och 320 punkter. Konsolen har bara dockans 404 | 0 |

- Klickprovet lägger inget nytt fall och ingen ny sidladdning. Det väntar på `data-steg` och `data-hand`, aldrig på en tid, och läser dem och bilden i samma anrop. Mål: under tio sekunder.
- Ruttens fall ligger i en fil som redan finns. En ny fil hade flyttat de andra mellan CI-jobben.

## 5. Beroenden och gränser

- `ytor/studio/package.json` får `@scout/spel-blackjack-klient` (valet och utfallet) och `@scout/visning-klippvaljare` (typerna). Båda ligger i repot, och `ytor/webb` läser redan klienten. Låsfilen blir som `npm install --ignore-scripts --no-audit --no-fund` lämnar den.
- `granser.json`: ingen rad. Provhändernas namn går från `page.tsx` som egenskaper, för `spelbord` får aldrig nå webbläsaren.
- Kör `npm run granser` och `node --test verktyg/ci.test.ts` när beroendena är inne.

**Till ledaren**

- **Tiden för hela `studion.test.ts`** mäts i CI och skrivs i kvittot: i dag 17 fall på 2 min 27 s, tak 240 s. Passerar den 3 min flyttas den grå studions fall till en egen fil.
- **En dörr som vore bättre i `3-rorelser/dockscen.ts`:** hämtningen av en bakad fil med tidsgräns. Nu skrivs den en gång till för handen.
- **Ljudet hör hemma i `visning/scen3d`** när spelarens bord behöver det. En händelse när kortet landar i `docka.spela` vore bättre än att läsa av rutan.
- **I molnet** läggs korten utan docka tills `DOCKFILER` finns.
- **Delade filer som ändras:** `package.json` och låsfilen, `rutter.test.ts`, `uppladdningen.test.ts`, `studion.test.ts`, `texter/studio.ts` och de två `LAS-MIG.md`. Nya rader sist där det går, och varje ändrad rad i kvittot.

## 6. Delarna

| Del | Skriver i | Först av allt |
|---|---|---|
| `rutten` | `provrundsrutter.ts`, `app/api/provrunda`, `handtyper.ts`, `handrader.ts` med prov, `package.json` och låsfilen, `rutter.test.ts`, `uppladdningen.test.ts` | Typerna i avsnitt 3 och beroendena. De andra läser dem |
| `handen` | `handen.ts`, `ljud.ts`, `dockan.ts`, `dockhallaren.ts` med prov | `handen.ts` mot en påhittad docka och klocka |
| `ytan` | `spela.tsx`, `rundan.tsx`, `gra-studio.tsx`, `page.tsx`, `kortval.ts`, texterna, `hel-hand.ts`, raden i `studion.test.ts`, de två `LAS-MIG.md` | Orden och `spela.tsx` mot `Handhallare`. Klickprovet körs när de andra är klara |

Spelutfall och behörighet ligger i `rutten`, omkring 300 rader med prov, och granskas för sig.
