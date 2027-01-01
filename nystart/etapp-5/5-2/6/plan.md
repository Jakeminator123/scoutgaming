# 5.2 leverans 6: dockan vid spelarens bord

**Slutsats:** scenen ritas bakom bordets rutor, och dealern delar ut i takt med handen. Summor, utfall och knappar är samma HTML som i dag, och inget i bilden når tillbaka till bordet. Saknas något blir bordet platt. Omkring 1 900 rader med prov (skattat, förplanen sa 900), i tre delar. Inget i pengar, spelutfall eller behörighet ändras. Det som blev annorlunda står i avsnitt 7.

## 1. Innehåll

| Fil | Ändring |
|---|---|
| `spel/blackjack/klient/scenplanen.ts` | Ny, ren. Ur läget, planen och tiden: korten som redan ligger, leden, och rutan där dealern ska stå nu |
| `spel/blackjack/klient/scenspelaren.ts` | Ny. Lyssnar på `Scenkalla`, hämtar rörelser och styr uppspelaren. Kastar aldrig |
| `spel/blackjack/klient/Dealerbild.tsx` | Ny. Ritytan, och den enda inläsningen av 3D-koden, lat |
| `Spelbord.tsx`, `PlattBord.tsx`, `matt.ts` | Scenen i stället för den ritade filten. HTML-korten göms bara för ögat, och bara medan scenen syns |
| `ytor/webb/delar/lager.ts` | `lasLager`: det publika lagrets värd ur `FILVARD`, som i studion. På den egna datorn en väg ur `FILVAG` |
| `ytor/webb/proxy.ts` | 3D och lagrets värd i regeln, bara för ett bords adress och bara med ett lager |
| `…/[spelbord]/bordsscen.ts` | Ny. Läser scenen i en egen läsning, med tidsgräns. Annars null |
| `…/[spelbord]/bordsstart.ts`, `page.tsx`, `bordet.tsx` | Bär scenens id, version och bolagets val på servern, och skickar `scen` till klienten |
| `prov/klick/startprogram/dealerbordet.ts`, `dockmapp.ts` | Nya. Ett tredje spelbord hos Provbolaget med docka, och en påhittad dockmapp gjord i kod |
| `start.ts`, `startprogram/{flaggor,filerna,webben}.ts`, `demo/startinnehall.ts` i `prov/klick` | Flaggan `--docka`, och startinnehållets publika filer under `/lokala-filer/publikt/` |
| `verktyg/ci.test.ts` | Se avsnitt 4 |

**Så fungerar det**
- **Bordet väntar aldrig på bilden.** Det platta bordet syns från början. Scenen tar över i ett steg när både bordet och dealern är framme. Bytet spärrar pektryck på rutorna i 400 ms, så att ett tryck inte hamnar på fel ruta. Knapparna under bordet spärras inte.
- **Platt resten av besöket** vid en saknad eller trasig fil för bordet eller dealern, ett fel ur 3D-koden, tappad grafik eller 30 sekunder utan bild. Då rivs scenen. En rörelse som saknas, är trasig eller dröjer fäller inget: kortet glider dit utan henne.
- **Korten kommer i tid.** Valet görs ur scenens alla rader, inte ur dem som har hunnit fram. Vid varje korts tid ställs dealern på rätt ruta om hon är mer än 10 rutor efter. Vid `turnAt` och `endAt` läggs allt som planen har kvar. Det drivs av timrar, aldrig av bildens egen takt.
- **Komma ikapp.** Vid första läget, en återanslutning, en flik som syns igen eller en scen som blir klar mitt i handen: kort vars tid har gått ligger direkt. Dealern ställs på rutan för nu (`spela`, `stall`, `fortsatt`). En ny plan avslutar den gamla. I en dold flik spelas inget, korten läggs direkt.
- **Vilan** väljs ur scenens rader med `vilosignal` och `viloslump`. Med mindre rörelse står hon still och korten läggs direkt.
- **Utseendet.** På dator ligger scenen i samma yta, två gånger så bred som hög, och ringarna följer `vidPlatser`. Summornas platser räknas ur `innehall/bord`. På telefon ligger scenen i en ruta med fast höjd där dealerns kort är i dag. Rutorna, den stora handen och konsolen ligger under som förut. Höjden är samma i alla lägen, så att konsolen inte flyttar sig.

**Avviker från förplanen**
- Hon ställs mitt i rörelsen i stället för att börja nästa från vilan. Uppspelaren kan det redan.
- `Dealerbild.tsx` fanns inte, så `Spelbord.tsx` och `PlattBord.tsx` ändras.

**Lämnas:** nytt scenbyte mitt i besöket och film (7), så `hamtaScen` svarar null och scenen från öppningen gäller. Spelarens egen bakgrund och eget bord (6b): `Dealerbild` tar dem som egna värden redan nu. Bilder ur lagret i bolagets val, så `lageradress` och `bildadress` ändras inte.

## 2. Det ägaren ser

1. `node prov/klick/start.ts --med-spel --docka <mapp med dealern> --filer <mapp med bord.glb>`. Utan mapparna syns den grå provdockan vid provbordet.
2. Öppna adressen som skrivs ut, skapa ett spelarkonto hos Provbolaget och välj *Dealerbordet* (`/provbolaget/blackjack/dealerbordet`).
3. Ta en ruta, satsa och tryck *Redo*. Hon delar ut korten i samma ordning som de hamnar på bordet.
4. Ladda om mitt i given. Rätt kort ligger direkt, och hon fortsätter därifrån.
5. Spela klart. Saldot stämmer med *Historik*.

*Kvällsbordet* och *Nattbordet* är platta som i dag. Det gäller också webben i molnet tills ett lager är inställt.

## 3. Dörrar

```ts
// @scout/spel-blackjack-klient/scenspelaren (ny export). Typerna skrivs först av allt.
export type Scenlage = 'platt' | 'hamtar' | 'dealer';
export type Scenyta = Pick<Uppspelare, 'klar' | 'lagg' | 'docka' | 'bytTillbehor' | 'vidPlatser' | 'stang'>;
export type Scenspelarval = {
  kalla: Scenkalla; scen: Spelscen; telefon: boolean; lugn: boolean; tid: Tidtagare;
  oppna(fel: (orsak: string) => void): Promise<Scenyta>;            // den lata inläsningen
  hamta(adress: string, avbryt: AbortSignal): Promise<Uint8Array>;
  synlig(): boolean; vidLage(lage: Scenlage): void;
};
export function skapaScenspelare(val: Scenspelarval): { lage(): Scenlage; ligger(): readonly KortId[]; synsIgen(): void; stang(): void };

// Bordets <section> skriver ut data-scen (Scenlage) och data-scenkort (korten i scenen), i samma stund. Proven väntar på dem.

// ytor/webb/delar/lager.ts. null: inget lager, ingen scen läses och regeln är som i dag. FILVAG gäller bara när INGRESS_LAGE är lokalt.
export type Lager = { readonly vard: string | null; readonly adress: Filadress };
export function lasLager(miljo?: Miljo): Lager | null;

// ytor/webb …/[spelbord]
type Oppen = { lage: 'oppen'; /* som i dag */ scen: { sceneId: string; version: number; val: Scenbyte } };  // stannar på servern
export function lasBordsscen(scen: Oppen['scen'], val?: { lager?: Lager | null; las?: typeof lasKalla; gransMs?: number }): Promise<Spelscen | null>;

// prov/klick/startprogram/dealerbordet.ts
export const DEALERBORDET: { namn: string; adress: string };
export function laggUtDealerbordet(igang: Pick<Startat, 'adress' | 'konton' | 'databas' | 'filer'>, val?: { docka?: string }): Promise<void>;
```

## 4. Prov

Flyttade från gamla repon: 0. **S** = ska ses falla en gång. Antalen är skattade.

| Var | Prov | Fall |
|---|---|---|
| `klient/prov/scenplanen` | **S** Vid varje tid i en hel hand är korten i scenen de som `bordsvy` visar. Skarvarna för sig: exakt på ett korts tid, `startAt`, `turnAt` och `endAt` | 4 |
| | Rutan för nu, delade händer, vändningen och insamlingen | 4 |
| `klient/prov/scenspelaren` | **S** Samma inspelade hand mot nio scener: ingen, filer saknas, ingen första bild, en hämtning som hänger, trasig fil, dold flik, exakt skarvruta, tappad grafik, en uppspelare som alltid kastar. Kort, utfall, saldo och öppna knappar är desamma vid varje tid, och bordet går att lämna | 9 |
| | **S** Alla kort ligger vid `turnAt` utan en enda ritad bild. Ny plan mitt i en gammal. Allt är stängt efter `stang` | 4 |
| `klient/prov` | **S** 3D-koden läses bara som typ, och en gång med lat `import()` | 1 |
| | Summornas platser mot bordets geometri | 1 |
| `ytor/webb` | **S** Regeln: 3D och värden bara på ett bords adress och bara med ett lager. Utan lager är den tecken för tecken som i dag. En trasig värd räknas som ingen | 3 |
| | **S** En läsning som faller eller hänger ger null och ett bord som öppnar. Bolagets val följer med. Scenens id når inte webbläsaren utanför `scen` | 4 |
| `prov/hand` | **S** *En rörelse ändrar aldrig pengar*: samma sko tre gånger, utan scen, med en hel och med en som kastar och hänger. Saldo, journal, avräkning och kvitto rad för rad. Ses falla genom att kommandot får vänta på scenen | 1 |
| `prov/klick`, sist i `spelaren.test.ts` | Ett fall med hjälpen `dealern.ts`, i 390 punkter: vänta på `data-scen="dealer"`, jämför `data-scenkort` med HTML-korten mitt i en giv, ladda om, stoppa dealerns fil och se det platta bordet med en ruta som går att trycka på. Konsolen är tom fram till att filen stoppas | 1 |
| `prov/klick/startprogram` | Flaggan, miljön och filerna under `/lokala-filer/publikt/` | 3 |

**`verktyg/ci.test.ts`, raden om 3D.** Provet skyddar urvalet av jobb i CI, inte bordets första laddning. `prov/hand` läser klienten, så en ändring i `visning/scen3d` ska nu ge databasjobb. `visning/scen3d/index.ts` flyttas ur listan över det som bara syns, och provet kräver i stället att den ger jobben för `prov/hand`. Studions rad står kvar. Den första laddningen får sitt eget prov i klienten.

## 5. Beroenden och `granser.json`

Inga nya yttre beroenden. Klienten får `@scout/visning-scen3d` och `@scout/innehall-rigg`. `prov/klick` får `@scout/innehall-dockor` och `@scout/innehall-rorelsescheman`, och `prov/hand` får `@scout/innehall-scener`. Alla ligger i lägre lager eller läses av prov, så ingen ny rad väntas i `granser.json`. Det prövas med `npm run granser`.

**Till ledaren**
- Kör rättigheterna från 6-kontrakt i produktens databas före mergen. Utan dem blir bordet platt.
- Webben i molnet får scenen först när `FILVARD` är satt, filerna ligger i det publika lagret, och borden finns i nya versioner med 3D-fil. Allt kräver ägarens ja.
- En ändring i `visning/scen3d` kostar nu också databasjobb i CI.

## 6. Delar

| Del | Skriver i | Rader (skattat) |
|---|---|---|
| `klienten` | `spel/blackjack/klient/`, `verktyg/ci.test.ts`, låsfilen, `package.json` i `prov/klick` och `prov/hand` | 1 000 |
| `webben` | `ytor/webb/` | 300 |
| `startet` | resten av `prov/klick/`, `prov/hand/` | 600 |

`klienten` skriver beroendena, låsfilen och typerna i `scenspelaren.ts` först av allt. `webben` behöver inget av de andra. `startet` börjar med dockmappen och bordet, och skriver proven mot dörren.

Blir det mycket större: variationerna i vilan flyttas först, så att hon står i en enda vila. Sedan går `klienten` in som en egen PR före de andra två.

## 7. Efter granskningen

Det här blev annorlunda än planen:

- **Korten landar när summan ändras**, aldrig vid rörelsens slut. Ett kort som ges i samma stund som dealerns vända kort visas ligger upp till en sekund före summan.
- **Dealern gör ingen rörelse när ett kort byts.** Den bakade filen säger inte i vilken ruta kortet byts, och då hade det varit borta hela rörelsen. Kortet ligger kvar och byts på sin tid. Undantaget tas bort när filen bär rutan.
- **Dealerns kort ligger också läsbara i scenens övre vänstra hörn**, i alla bredder. På dator ligger spelarens hand i tur i det högra.
- **Summorna på delade händer** flyttas isär mot dealern när de hade mötts.
- **Inte prövat:** en hand med den riktiga dealern och det riktiga bordet (`--docka` och `--filer`). Ledaren gör det innan ägaren får adressen.
