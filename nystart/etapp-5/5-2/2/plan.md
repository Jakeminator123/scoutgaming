# 5.2 PR 2: lobbyn

**Slutsats:** två sidor som läser riktiga uppgifter utan konto: Scouts lobby på `/lobby` och bolagets egen på `/<bolag>`. Allt ritas på servern och valet ligger i adressen, så lobbyn behöver ingen egen kod i webbläsaren. Fyra delar, omkring 1 400 rader med prov (skattat). `grund/` och `granser.json` ändras inte.

**Lobbyn har inga egna regler om vad som hör ihop.** Den visar det som `lasBolagslista` och `lasBolagslobby` svarar. Dealer, bakgrund och bord går inte att välja här.

## 1. Innehåll

| Fil i `ytor/webb/` | Vad | Del |
|---|---|---|
| `app/lobby/katalog.ts` | Läser, prövar med `lobbyform` och skiljer *klar*, *saknas*, *fel* och *stängd*. Spellänken | karna |
| `app/lobby/lobbyval.ts` | Valet ur adressen. Ren | karna |
| `sidor.ts` | `lobbyadress`, `finns`, två sidor och tre rader med `kommer` | karna |
| `texter/spelare/lobby.ts` | Lobbyns ord på två språk | karna |
| `delar/spelare.ts` | Namn och saldo för den som är inloggad | huvud |
| `delar/spelarmeny.ts` | Menyns val: bara sidor som finns. Ren | huvud |
| `delar/spelarhuvud.tsx`, `texter/spelare/huvud.ts` | Huvudet: *Logga in*, eller namn, saldo och meny. Scouts märke i `/lobby`, bolagets namn i `/<bolag>` | huvud |
| `app/page.tsx`, `texter/spelare/entre.ts` | *Spela* leder till `/lobby`. Raden under knapparna på båda språken | huvud |
| `app/lobby/page.tsx`, `app/[bolag]/page.tsx` | Sidorna. De ritar bara | skarmar |
| `app/lobby/lobbyskal.tsx` | Bilden bakom, den stora rubriken, sidfoten med *18+* och *demo utan riktiga pengar*, och de fyra beskeden | skarmar |
| `app/lobby/steg.tsx`, `last-steg.tsx` | Stegen som klart, aktuellt och låst. Det låsta leder till steget före | skarmar |
| `app/lobby/bolagslista.tsx`, `spelbordslista.tsx`, `ditt-val.tsx` | Korten, och *Ditt val* med *Spela* och *Börja om* | skarmar |
| `delar/spelkort.tsx`, `delar/spelbild.tsx`, `delar/bildton.ts` | Spelets kort och bild, som 5.3 återanvänder. Tonen räknas ur adressen | skarmar |
| `LAS-MIG.md` | Lobbyn, `kommer` och hur en sida öppnas | skarmar |

**Så fungerar det**

| Läge | Skärmen |
|---|---|
| Inget valt | *Välj spelbolag*. Steg 2 är låst |
| Ett enda bolag eller bord | Förvalt, aldrig automatisk start. Pekar adressen på något som inte finns väljs inget i stället |
| Tomt | *Här finns inga öppna spelbord just nu*. En riktig skärm med bilden, inte en tom ruta |
| Valet finns inte | *Det valet finns inte längre. Välj ett annat* |
| Kunde inte läsas | *Det gick inte att hämta spelborden* och *Försök igen* |
| Inställningen saknas (produktionen i dag) | *Lobbyn är inte öppen än*, på båda sidorna. Aldrig ett rått fel |
| `/<okänt>` | *Sidan finns inte*, 404. Fel form frågar aldrig databasen |

- Adresserna: `/lobby?bolag=<slug>&bord=<adress>` och `/<bolag>?bord=<adress>`. En dubbel sökfråga räknas som inget val, för `sida.ts` släpper inte in den.
- Läsaren släpper aldrig igenom en halv lista: faller en av läsningarna blir hela svaret *fel*. Ett svar för ett annat bolag än det begärda är också *fel*. Loggen får bara felets kod.
- **Spela är avstängd och märkt *Kommer*** tills bordssidan finns (PR 3). Länken bildas redan med `speladress` och provas.
- Ingen `loading.tsx`: då hade 404 skickats som 200.
- Utseendet: `Bordsbild` stor bakom, toning i `bakgrund`, kort med `bg-bakgrund/70` och `backdrop-blur`, runda knappar och `text-storrubrik`, som slutar på 148 px och inte 168. Casinos bilder, 3D-scen och musrörelser följer inte med. Bara färger och storlekar ur utseendet.

**Lämnas till senare**

| Vad | Till |
|---|---|
| Demospelet, så att lobbyn på egna datorn inte är tom | PR 2b |
| Bordssidan bakom *Spela* | PR 3 |
| Profil, historik, spelarens eget språk | PR 5 |
| Knappen *Logga ut*. Huvudet har platsen `loggaUt` | 5.0 PR 3a |
| Scenens stillbild på kortet. Lagrets värd är inte inställd, så `stillbild` ritas inte | När 5.1 har filer i lagringen |

**Går det mot 1 500 rader** flyttas `delar/spelare.ts` med sitt prov till PR 5. Huvudet visar då *Logga in* för alla.

## 2. Det ägaren ser

`npm ci`, sedan `node prov/klick/start.ts` från repots rot. Öppna adressen som skrivs ut.

1. Tryck *Spela* på startsidan. `/lobby` öppnas utan konto och visar det tomma läget, eftersom inget spel är utlagt.
2. Öppna `/provbolaget`. Bolagets egen lobby, med bolagets namn i huvudet och samma tomma läge.
3. Öppna `/finns-inte`. *Sidan finns inte*.

Den fyllda lobbyn lägger klickprovet ut själv: bolag, spelbord, insatsgräns, språk och *Ditt val*. Ägarens granskare får skärmbilder av det tomma och det fyllda läget i 1366 och 390 px.

## 3. Dörrar

```ts
// ytor/webb/sidor.ts
export type Sidvag = (typeof SIDOR)[number]['vag'];
export function lobbyadress(slug: string): string;            // '/<slug>'. RangeError när bolaget har fel form
export function finns(vag: Sidvag): boolean;                  // false så länge raden har kommer
// Nya rader: '/lobby' ['bolag','bord'] oppen, '/[bolag]' ['bord'] oppen, och med kommer och yta player:
// '/profil', '/historik', '/[bolag]/[spel]/[spelbord]'

// app/lobby/katalog.ts
export type Bolag = Bolagslobby['bolag'];
export type Lobbykalla = { bolagslista(): Promise<unknown>; bolagslobby(slug: string): Promise<unknown> };
export type Nej = { lage: 'stangd' | 'fel' };
export type Bordsval = { bolag: Bolag; spelen: readonly LobbySpel[]; spel: LobbySpel | null };
export type Scoutlobby = Nej | { lage: 'klar'; bolagen: readonly Bolag[]; val: Bordsval | null; trasig: boolean };
export type Egenlobby = Nej | { lage: 'saknas' } | { lage: 'klar'; val: Bordsval; trasig: boolean };
export function lasScoutlobby(sok: URLSearchParams, kalla?: Lobbykalla | null): Promise<Scoutlobby>;
export function lasEgenlobby(slug: string, sok: URLSearchParams, kalla?: Lobbykalla | null): Promise<Egenlobby>;
export function spellank(lobby: Pick<Bordsval, 'bolag' | 'spelen'>, spelId: string): string | null; // null: inte öppet hos bolaget
// kalla är annars webbens egen databas. null: inställningen saknas

// app/lobby/lobbyval.ts
export function valj<T>(rader: readonly T[], begard: string | null, nyckel: (rad: T) => string): { valt: T | null; trasig: boolean };
export function lobbyvag(val?: { bolag?: string; bord?: string }): string;   // Scouts lobby
export function egenvag(bolag: string, bord?: string): string;               // bolagets lobby

// delar/spelare.ts, delar/spelarmeny.ts, delar/spelarhuvud.tsx
export type Huvudlage = { lage: 'utloggad' | 'fel' } | { lage: 'inne'; namn: string; saldo: number | null; valuta: string | null };
export type Spelarprov = (huvuden: Headers) => Promise<{ nej: 'logga_in' | 'nekad' | 'fel' } | { data: { namn: string; saldo: number | null; valuta: string | null } }>;
export function lasSpelaren(huvuden: Headers, prova?: Spelarprov): Promise<Huvudlage>;  // utan kaka frågas aldrig databasen
export function spelarmeny(finns: (vag: '/profil' | '/historik') => boolean): readonly ('/profil' | '/historik')[];
export function Spelarhuvud(p: { sprak: Sprak; spelare: Huvudlage; tillbaka: string; bolag?: Bolag; loggaUt?: ReactNode }): ReactElement;

// delar/spelkort.tsx, delar/spelbild.tsx, delar/bildton.ts
export type Kortspel = Pick<LobbySpel, 'namn' | 'adress' | 'sprak' | 'valuta' | 'minMinor' | 'maxMinor'>;
export function Spelkort(p: { spel: Kortspel; sprak: Sprak; href?: string; vald?: boolean }): ReactElement; // utan href: bara en bild av kortet
export function Spelbild(p: { ton: string }): ReactElement;
export function bildton(nyckel: string): number;              // 0 till 359, alltid samma för samma nyckel
```

`lasSpelaren` går genom `provaSida` med ytan `player` och den fasta vägen `/lobby`, och läser `lasEgenProfil` och `spelarkonto(tx, egetBevis(tx, aktor))`. Ett fel där fäller aldrig lobbyn. Ett saldo som inte går att läsa blir ett streck, aldrig 0.

## 4. Prov

| Prov | Ur | Fall | Prövar |
|---|---|---:|---|
| `prov/lobbykatalog.test.ts` | `catalog.test.mjs`, rad 17, 110, 126, 137, 148, 219, 237 | 7 av 18 | Bolagets egna bord, länk bara för ett öppet spel hos rätt bolag, trasigt och dubbelt svar blir fel, tomt förblir tomt, ett främmande bord väljs aldrig |
| `prov/lobbyval.test.ts` | `player-lobby.mjs`, utan de tre fallen om dealer, bild och bakgrund | 4 av 7 | Tomt, okänt och fel är tre svar. Bara egna val i adressen, aldrig en okänd sökfråga |
| `prov/lobby.test.ts` | `public-lobby.mjs`, rad 41, 131, 158, 176 | 4 av 13 | Valen följer med, inget konto behövs, bolagen hålls isär, trasigt blir stängt |
| samma | nytt | 3 | Utan inställning: *stängd*, och inget kastas. Bolag A:s svar nämner aldrig bolag B. Orden *publicerad*, *katalog* och *rum* finns inte i texterna |
| `prov/spelare.test.ts` | nytt | 4 | Utan kaka ingen fråga, inloggad, fel, och menyn utan sidor som inte finns |
| `prov/sidor.test.ts` | nytt | 2 | `lobbyadress` nekar en upptagen eller trasig adress. `finns` följer `kommer` |
| `delar/prov/bildton.test.ts` | rad 310 i `catalog.test.mjs` | 1 | Samma nyckel ger samma ton, olika ger olika |
| `prov/klick/startat/sidan/start.test.ts` | nytt | 3 | Se nedan |

**Klickprovet** ligger i `start.test.ts`, för en andra start bredvid hade byggt webben samtidigt i samma mapp. Koden ligger i `lobbyn.ts` bredvid, utan egna prov.

1. **Tomt:** `/lobby` och `/provbolaget` visar det tomma läget. `/finns-inte` ger 404.
2. **Fyllt:** fixturen läggs in som `migrator`. Sedan går allt genom dörrarna: `tilldelaScen`, `skapaSpel`, `publiceraVersion` och `sattLage` hos Provbolaget. I Chrome: från `/` till bolag, bord och *Ditt val*, bakåtknappen, och `/provbolaget` utan de andra bolagens namn. 390 och 1280 px utan sidrullning, tryckytor på minst 44 px, tom konsol.
3. **Huvudet:** en av fixturens spelare loggar in, och `/lobby` visar namn och saldo men varken *Profil* eller *Historik*.

De läggs före det sista fallet, som stänger allt. Jobbet `klick-sidan` får ta 4 minuter: mät tiden och skriv den i kvittot.

## 5. Beroenden och gränser

- Inga nya paket utifrån. `ytor/webb` får `@scout/grund-publicering` och `@scout/grund-planbok`, och `@scout/grund-bolag` flyttas från utvecklingsberoende till beroende. `prov/klick` får `@scout/grund-publicering` och `@scout/prov-fixtur` som utvecklingsberoenden. Låsfilen får samma rader.
- `prov/klick` får aldrig `@scout/prov-databas`: då flyttas alla dess prov till databaskörningen. Webbens prov använder av samma skäl en påhittad källa.
- `granser.json` ändras inte: ytorna får redan läsa `grund`.

**Till ledaren**

- Ingen dörr saknas i `grund/`. `spelarkonto` finns.
- **Delade filer** som 5.0 PR 3a också kan röra: `sidor.ts`, `app/page.tsx`, `texter/spelare/entre.ts`, `package.json`, `package-lock.json`, `prov/sidor.test.ts`, `start.test.ts` och båda `LAS-MIG.md`. Varje ändrad rad skrivs i kvittot.
- 5.0 PR 3a lämnar knappen *Logga ut* till `Spelarhuvud` genom `loggaUt`. PR 3 och PR 5 stryker `kommer` på sin rad, och då öppnas *Spela* och menyn av sig själva.
- Webben är fortfarande stängd för sökmotorer (`robots` i `app/layout.tsx`). Att öppna den är ägarens val, när produktionen har en databas.
- Tills produktionen har sin databasadress svarar varje ord som kan vara ett bolag med *Lobbyn är inte öppen än*, inte 404. Utan databas går det inte att veta.
- Ägaren ser den fyllda lobbyn själv först med PR 2b. Vill ni ha den tidigare kan `start.ts` få en flagga som kör klickprovets utläggning.

## 6. Delar

| Del | Skriver | Rader (skattat) |
|---|---|---:|
| `karna` | Läsningen, valet, sidlistan, orden, paketfilerna och deras prov. **Skriver först av allt** paketfilerna, `sidor.ts` och typerna i avsnitt 3 | 520 |
| `huvud` | Huvudet, läsningen av spelaren och startsidans knapp | 250 |
| `skarmar` | De två sidorna, korten och bilden | 440 |
| `klick` | Klickprovet mot orden i `texter/spelare/lobby.ts` | 200 |

De tre andra läser dörrarna i avsnitt 3 och väntar inte på koden bakom dem. `prov/sidor.test.ts` är rött tills `skarmar` har skrivit sina sidor. Klickprovet och bygget körs i hopsättningen. Där provas också den byggda webben helt utan inställningar, på port 4570.
