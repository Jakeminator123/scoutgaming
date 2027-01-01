# 5.2 leverans 7: filmen delar

**Slutsats:** en filmdealer delar vid spelarens bord, i samma hand som dockan. Servern säger när varje kort ligger, och filmen är bara bilden av handen. Har bolaget bytt scen hämtar bordet den nya och byter när nästa insatsfönster är öppet. Omkring 2 400 rader med prov (skattat, förplanen sa 700), i tre delar. Ingen databasfil, inget yttre beroende och ingen ändring i spelservern eller plånboken. **Att lägga ut en filmscen nekas fortfarande:** regeln går inte att göra hel här, se avsnitt 5.

## 1. Innehåll

| Fil | Ändring |
|---|---|
| `innehall/filmklipp/format.ts`, `kontroll.ts` | `Scenklipp`, klippet som spelaren får det, och `provaKortspar` |
| `innehall/filmklipp/lagring.ts` | `lasScenklipp`, sist i filen: klippen i en låst scen, genom vyn `studio.scene_files` |
| `spel/blackjack/klient/scenpaket.ts` | Ny, bara typen: scenen, klippen och utseendelistan för en version av spelet |
| `ytor/webb/app/api/spelare/scen/` | Ny rutt, `route.ts` och `rutt.ts` |
| `ytor/webb/…/[spelbord]/bordsstart.ts` | Prövningen bryts ut och delas med rutten. Spelets version följer med |
| `…/scenpaket.ts` (ny), `bordsscen.ts`, `bordsval.ts` | Sidan och rutten läser paketet på samma sätt. Listan under *Mer* gäller också film |
| `…/bordet.tsx`, `page.tsx` | `hamtaScen` läser rutten |
| `visning/scen3d/filmspelare.ts`, `typer.ts` | Ett led kan ha en tidigaste start. Skarvrutan står kvar till dess |
| `visning/scen3d/filmdealer.ts`, `index.ts` | Läget `paTid`, och `visa` för den första bilden. Den förra filmen syns tills den nya har en bild |
| `spel/blackjack/klient/filmplanen.ts` | Ny, ren. Klippen som rader för valet, och leden från och med nu |
| `spel/blackjack/klient/scenbytet.ts` | Ny, ren. När en ny scen hämtas och när den visas |
| `scenspelaren.ts`, `Dealerbild.tsx`, `Spelbord.tsx` | Spelar docka eller film, och byter paket |
| `prov/klick/startprogram/filmbordet.ts` | Ny. *Filmbordet*: en låst filmscen vid bordet med 3D-fil, och ett spel med den |
| `prov/klick/start.ts`, `startat/sidan/filmen.ts`, `spelaren.test.ts` | `--film` lägger också ut *Filmbordet*. Stegen i klickfallet |

**Så fungerar det**
- **Korten följer serverns tid, aldrig filmen.** Varje led börjar så att kortet i filmen är framme när summan ändras. Däremellan står skarvrutan kvar: klippen är omkring 2,1 sekunder och korten kommer var 2,5. I studion går filmerna som förut, i ett svep.
- **Kortet läggs utan film** när klippet saknas, är trasigt, inte har kommit eller inte hinner. Har det landat syns det aldrig samtidigt i handen. Är nästa leds tid inne tar det över, och ett led som är helt förbi hoppas över.
- **Mitt i en giv,** och när fliken visas igen: korten vars tid har gått ligger, och nästa hela klipp spelas. Till dess står hon på sista bilden i klippet som gick.
- **Första bilden** är vilan om hon har en, annars början på det första klipp som går att läsa. Till dess är bordet platt och spelbart. Kommer den inte på 30 sekunder förblir det platt, som med dockan.
- **Knapparna och raden läser aldrig scenen.** Det gäller redan, och `spela.ts`, `tryck.ts` och `bordsvy.ts` rörs inte.
- **Bytet:** servern byter version bara i ett nytt insatsfönster. Är lägets `configVersion` högre än paketets hämtas det nya. Är den lägre, för att sidan öppnades mitt i rundan efter bytet, hämtas rundans egen scen och visas genast. Det visas bara när fasen är `bets`. Har rundan hunnit börja väntar det till nästa fönster. Ett nej, ett fel eller tio sekunder utan svar behåller den gamla scenen, och nästa fönster frågar igen. Är bilden densamma, till exempel när bara gränserna är ändrade, startas den inte om.
- **Spelarens val** av bakgrund och bord läggs ovanpå den nya scenen, ur dess egen lista.

**Avviker från förplanen**
- Klippen ligger bredvid `Spelscen` och inte i den. `format.ts` och `lagring.ts` i `innehall/scener` ändras nu av ett annat led.
- `spel/blackjack/klient` ändras: där bor bordets scen. Likaså `prov/hand/rorelsen.test.ts`, provet att bilden aldrig ändrar pengar.

**Lämnas:** utläggningen av en filmscen (avsnitt 5). Fler klipp än de fyra som dockan är filmad med: kort 1 till plats 1–4. Vändning, titt och delning på film, som för dockan. Minnet på en telefon med en hel dealers klipp.

## 2. Det ägaren ser

1. `node prov/klick/filma-dockan.ts --ut <ny mapp utanför repot>`, och sedan `node prov/klick/start.ts --med-spel --film <mappen> --port 4860`.
2. Öppna adressen till *Filmbordet* som skrivs ut, skapa ett konto hos Provbolaget och ta plats 1–4. Det första kortet delas på film och de andra läggs utan. Saldot stämmer med *Historik*.
3. Ladda om mitt i given: korten ligger, och knapparna kommer när servern säger det.
4. Samma sak i 390 punkter: inget ljud krävs, och sidan blir inte bredare.
5. Byt dealer på spelet till Standarddealern på bolagets sida. Handen spelas klart med filmen, och nästa runda delar dockan. **Gör det här sist:** filmen går inte att välja tillbaka förrän du startar om.

## 3. Dörrar

```ts
// @scout/innehall-filmklipp/format. Skrivs först av allt, med scenpaket.ts.
/** Utan id, dealer, person, rättighet och metod. Ankarnas versioner är små nummer som bara gäller i scenen. */
export type Scenklipp = Pick<Filmklipp, 'handling' | 'plats' | 'hand' | 'kort' | 'riktning' | 'fran' | 'till' | 'rutor'
  | 'bilderPerSekund' | 'bild' | 'utsnitt' | 'genomskinlighet' | 'slappruta'> & {
  readonly val: 'forval' | 'variant'; readonly hurOfta: 'sallan' | 'ibland' | 'ofta' | null;
  readonly slutord: string | null; readonly stamning: string | null; readonly styrs: boolean;
  readonly film: string; readonly spar: string | null };   // adresser i det publika lagret
// @scout/innehall-filmklipp/kontroll
export function provaKortspar(v: unknown, klipp: Pick<Scenklipp, 'rutor' | 'bilderPerSekund'>): readonly string[];
// @scout/innehall-filmklipp/lagring. Bortvalda, raderade och privata är aldrig med.
export function lasScenklipp(db: Las, scen: { sceneId: string; version: number; filmdealer: string; filmversion: number },
  adress: (fil: { store: 'repo' | 'blob' | 'public'; path: string }) => string | null): Promise<readonly Scenklipp[]>;

// @scout/spel-blackjack-klient/scenpaket (ny export). version är spelets, samma som lägets configVersion.
export type Scenpaket = { readonly version: number; readonly scen: Spelscen | null; readonly klipp: readonly Scenklipp[];
  readonly utseende: Utseendelista | null };
// Spelbordsval: `paket: Scenpaket` ersätter `scen` och `utseende`.
hamtaScen(configVersion: number, avbryt: AbortSignal): Promise<Scenpaket | null>;

// @scout/visning-scen3d
export type Filmled = { /* som förut */ readonly tidigast?: number };      // ms från spela(). Skarvrutan står kvar till dess
export type Filmdealer = { /* som förut */
  spela(led: readonly Filmdealerled[], val?: { bord?: Bordsbild; klar?(): void; paTid?: boolean }): void;
  visa(film: Filmrorelse): Promise<void> };                                // första bilden, stilla. Nekas när den inte går att visa
```

**`GET /api/spelare/scen?bord=<id>&version=<nr>`** är `skyddad()` för `player` och svarar `200` med ett `Scenpaket`.
- **Prövningen är bordssidans:** `lasBord`, `lasAktuellVersion`, `lasBolag`, spelarens eget konto och `provaSpelartilltrade`. Sist läses `lasSpelversion`.
- **Samma `404`** för ett okänt bord, ett annat bolags bord, ett pausat eller borttaget spel, ett stängt konto och en version högre än den aktuella. Svaret säger alltså aldrig att bordet finns. Utloggad får `401`. En fråga utan `bord` eller `version` är `422`, innan något bord läses.
- **Scenen läses sedan för sig.** Ett fel där, också i listan under *Mer*, ger `200` med `null` och aldrig ett fel i svaret: bordet behåller det som det visar och frågar igen i nästa fönster. `scen: null` är ett platt bord.

## 4. Prov

Inga prov flyttas: de gamla repona har ingen film vid ett bord med servern. Alla är nya. **S** ska ses falla.

| Prov | Fall |
|---|---:|
| `innehall/filmklipp/prov/scenklipp.test.ts`: som rollen `webb`, scenens låsta version och inte dealerns senaste **S**. Bortvalt, raderat och privat är borta. Inget id och ingen person i svaret. Trasiga kortspår | 5 |
| `ytor/webb/prov/scenrutten.test.ts`: samma tabell av nej som bordssidan, med samma svar **S**. Högre version, äldre version, och en scen eller en lista som inte går att läsa | 6 |
| `bordssida`, `bordsscen`, `bordsval`, `rutter`: raderna som ändras, och listan för en film | 2 |
| `uppgifterna.test.ts`: rutten mot riktiga konton: utloggad, eget bolag, annat bolag **S** och pausat spel | 1 |
| `filmspelare.test.ts`: väntan i skarven, en tid som är exakt på skarvrutan, och ett led vars tid är förbi | 3 |
| `filmdealer.test.ts`: `paTid`: korten ligger i tid med hel film, utan första bild och med en film som hänger **S**. Studions svep är orört | 3 |
| `filmplanen.test.ts`: rätt klipp till rätt led, inget klipp, och början mitt i given | 4 |
| `scenspelaren.test.ts`: samma händelser med platt bord, docka och film ger samma kort på samma tider **S**. Hämtningen hänger. Fliken i bakgrunden mitt i given | 4 |
| `scenbytet.test.ts`: aldrig mitt i en giv **S**, nästa fönster, sent svar, nej, samma bild, och en sida som öppnas mitt i given efter bytet **S** | 6 |
| `prov/hand/rorelsen.test.ts`: samma sko med hel och med trasig film ger samma rader i plånboken **S** | 1 |
| `spelaren.test.ts`: en hel hand vid *Filmbordet* i 390 punkter med en film borta, och bytet till dockan vid nästa runda. Saldot mot databasen, konsolen tom och sidan inte bredare | 1 |

- **Filmen i klickprovet** gör Chrome med `MediaRecorder`, med bilden överst och masken under. Prövat för planen på en egen dator: en MP4 på 2,1 sekunder som går att söka i. Ingen FFmpeg och ingen fil i Git.
- **Tiden:** fallet läggs i `spelaren.test.ts`, före det som stänger. `klick-sidan-3` tog 70 sekunder, och fallet tar omkring 55 (skattat), alltså 125 mot siktet 150. En ny provfil hade flyttat de andra mellan jobben.
- **Skärmbilder** i 1280 och 390: filmdealern mitt i en giv, ett kort utan film, och bordet efter bytet.
- **Bara en riktig telefon visar** om den klarar två filmer med mask i full storlek, strömsparläget som stoppar film, och minnet.

## 5. Beroenden

- `package.json`: `@scout/innehall-filmklipp` till `spel/blackjack/klient` och `ytor/webb`, och låsfilen med `npm install --ignore-scripts --no-audit --no-fund`.
- `granser.json`: `innehall/filmklipp` som läsare av `studio.scene_files`. Rollen `webb` får redan läsa kolumnerna.

**Till ledaren: därför står stoppet i `provaScen` och undantaget i `lasAllaScener` kvar.** Planerna kräver att varje klipp finns, och filmdealern har 4 av omkring 86. Det som saknas:
1. `innehall/scener`: `Scenunderlag.film: { godkand: boolean; klipp: readonly (Uppgift & { lage: 'klar' | 'borta' | 'privat' })[]; uppgifter: readonly Uppgift[] } | null`, läst av `lasScenunderlag` och prövat i `provaScen` som dockans. Sedan tas raden om film i `provaScen` och `s.dealer_kind <> 'film'` i `lasLista` bort, i samma PR.
2. `innehall/dockor/lagring.ts`: `gorFilmdealerKlar(tx: Tx, val: { dealerId: string; av: string }): Promise<void>`, från `draft` till `ready` när en version är godkänd. Utan den nekar `publiceraVersion` dealern.
3. Filmerna i molnets publika lager.
4. `ytor/studio/…/filmhanden.ts` har en egen prövning av kortspåret. Den kan byta till `provaKortspar`.

Startprogrammet går runt 1 och 2 bara i sin egen databas. Det godtar exakt en brist, den om film, och stannar vid varje annan.

## 6. Delar

| Del | Skriver i | Rader, skattat |
|---|---|---:|
| `scenen-och-rutten` | `innehall/filmklipp`, `ytor/webb`, `scenpaket.ts` och `package.json` i `spel/blackjack/klient`, `granser.json`, låsfilen, `uppgifterna.test.ts` | 850 |
| `filmen-vid-bordet` | `visning/scen3d`, resten av `spel/blackjack/klient`, `prov/hand/rorelsen.test.ts` | 1 050 |
| `filmbordet-och-klickprovet` | resten av `prov/klick` | 500 |

`scenen-och-rutten` skriver typerna först av allt: `Scenklipp`, `scenpaket.ts` och beroendena. De andra läser dem där. Den bär behörigheten och hålls under 1 500 rader. Klickfallet körs när de två första är inne.
