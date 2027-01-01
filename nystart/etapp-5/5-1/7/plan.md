# PR 7: prova egen docka i den grå studion

**Slutsats:** omkring 1 600 rader med prov (skattat), i tre delar. Utvecklaren väljer en GLB på sin dator och ser dockan vid bordet med ett av fem besked. Filen läses bara i fliken. Ingen rutt, ingen databasfil, inga pengar, inget nytt beroende, ingen ändring i `granser.json` eller i CSP. Eget bord, sko och slask är nästa leverans.

## 1. Innehåll

Filer utan mapp ligger i `ytor/studio/app/(studion)/4-gra-studio/`.

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `innehall/dockor/format.ts` | Sist: typerna i avsnitt 3 | 40 | regler-och-scen |
| `innehall/dockor/kontroll.ts` | Sist: `provaEgenDocka` och `rorelsernaPassar`. Kör `provaDockfil` och lägger bara till det som den inte säger | 170 | regler-och-scen |
| `innehall/rigg/kontroll.ts` | En rad: släpper också ut `forScen`, som stryker prefixet framför ledernas namn | 2 | regler-och-scen |
| `visning/scen3d/egen-modell.ts` | Läser en GLB ur minnet, ställer den bakom bordet och spelar dess egna rörelser. Hämtas först när den behövs | 150 | regler-och-scen |
| `visning/scen3d/typer.ts`, `index.ts` | Sist i `Uppspelare`: `modell` | 45 | regler-och-scen |
| `arbetaren.ts`, `filprovet.ts` | En webbarbetare läser och prövar filen. Den andra filen startar den, håller tiden och stoppar den | 80 | laget |
| `egen-docka.ts` | Utan React: storleken, provet, scenen, beskedet, avbrott och ett nytt val | 210 | laget |
| `takt.ts` | Bilder per sekund, mätt medan något rör sig | 30 | laget |
| `dockan.ts`, `dockhallaren.ts` | Korten och handen får den egna dockan i stället för den vanliga | 35 | laget |
| `prova-docka.tsx` | Knappen, beskedet, det som saknas, *Mer om filen*, *Avbryt* och *Ta bort* | 130 | sidan |
| `gra-studio.tsx`, `valj.tsx`, `korten.tsx` | Kopplar ihop. Rutan står under *Dealer* när *Docka* är vald. *Korten* säger varför de är avstängda | 50 | sidan |
| `ytor/studio/texter/gra-studio.ts` | Orden. `kommande.tsx` och dess ord tas bort: ingen annan använder dem | 50 | sidan |
| Prov och `LAS-MIG.md` i fem mappar | Avsnitt 4 | 620 | alla |

**Så avgörs beskedet.** Serverns kontroll (`provaDockfil`) svarar först, och beskedet följer den. Samma fil kan därför inte få ja här och nej i steg 2.

| `provaDockfil` svarar | Besked | Det händer |
|---|---|---|
| Mottagen utan brister | *Klar att dela kort* | Dockan kommer fram och den valda handen börjar |
| Mottagen, `handstorlek` | *Handprofil saknas* | Står stilla. Raden säger att storleken väljs i steg 2, och att scenen inte går att låsa med dockan innan dess |
| `ror-sig-inte`, eller bara bristen `ogon-mun`, och filen har egna rörelser | *Kan röra sig, men inte dela kort* | Spelar sina egna rörelser |
| Samma, utan egna rörelser | *Kan bara stå här* | Står stilla. Listar det som saknas |
| `olaslig`, över 96 MB, för långsam, eller något som scenen inte kan rita | *Filen går inte att öppna*, och skälet | Den förra dealern står kvar |

**Avgöranden**

1. **Dagens rörelser går att spela på en annan docka,** prövat på provdockor. En bakad fil bär varje leds läge, så dockan får standardens längder: handleden hamnar på samma punkt (0,00 mm) med mindre händer och med 15 % längre armar. Det kräver tre saker: dockan har alla leder i filen, lederna pekar åt samma håll, och måtten är i meter. `rorelsernaPassar` jämför varje leds läge i dockan med vilan, högst 15 grader och 0,75–1,33 gånger längden (skattade gränser). Höften räknas inte. När dockan står vid bordet prövas också att huvudet är minst 0,35 m över höften.
2. **Passar de inte** står dockan stilla. Beskedet är fortfarande *Klar att dela kort*, som på servern, med raden att rörelserna görs klara i steg 2. Detsamma när rörelserna inte finns på datorn. Ingen bakning i fliken.
3. **`ogon-mun` ger inte *Klar att dela kort*.** Servern säger då att dockan går att titta på men inte att använda. Bristen står i listan.
4. **Filen prövas i en webbarbetare.** En räkning på sidans egen tråd går inte att avbryta. Efter 20 sekunder, vid *Avbryt* eller ett nytt val stängs arbetaren, och minnet släpps. Storleken prövas före läsningen. Scenen får 15 sekunder till. Går arbetaren inte att starta säger sidan att filen inte gick att kontrollera. Sidans tråd tar aldrig över räkningen. Det gäller också `rorelsernaPassar`: arbetaren ber om vilan när dockan delar, och svarar först när båda delarna är klara.
5. **Innan något ritas** prövar arbetaren också att inga adresser pekar ut ur filen, att noderna inte går runt, att varje lista ryms i filen och att ingen PNG är bredare eller högre än 8192 punkter.
6. **Den förra dealern står kvar** tills den nya är färdig i scenen. En ny nivå (*Dator*, *Telefon*, *Enkel*) ställer fram samma fil igen. *Film*, *Ta bort* och en lämnad sida släpper den.
7. **Bara en docka som kan dela får dela.** Står en annan egen docka framme är *Spela en hel hand* och *Korten* avstängda, med en mening om varför.
8. **Aldrig ett värde i scenen.** Filen står inte i adressen, i minnet eller i en sparad scen. Sidan säger: *Filen stannar på din dator. Den laddas inte upp, och den följer inte med när du sparar.* Filnamnet visas bara i rutan, aldrig i ett fel eller i konsolen.
9. **Platsen (avvikelse):** rutan flyttar från *Visa mer* till *Dealer*, som *Prova egna filmklipp*. Där syns den utan att leta.
10. **Ovanlig storlek:** är modellen lägre än 1,0 m eller högre än 2,3 m visas den som 1,73 m. Höjden i filen står under *Mer om filen*.

**Lämnas:** eget bord, sko och slask (nästa leverans i ledet). Att spara dockan (steg 1 och 2). Rörelser gjorda för just den dockan (6.4-1). Om dockan är för tung för en telefon: det vet bara jobbet som gör den lätt, och *Mer om filen* säger det.

## 2. Det ägaren kan se

```
node prov/klick/start.ts --port 4890 --docka <mapp med den lätta dockan och de bakade filerna> --filer <mapp med bord.glb>
```

Logga in på `http://localhost:4890/logga-in` med Scoutkontot, välj *Utvecklare* och öppna steg 4, *Grå studio*.

1. Tryck *Prova egen docka* under *Dealer* och välj en GLB. Beskedet kommer, och dockan står vid bordet. Duger den delar den en hel hand.
2. Öppna *Mer om filen*: storlek, trianglar, höjd, leder, egna rörelser och bilder per sekund.
3. Välj en trasig fil: skälet står där, och den förra dockan är kvar. *Ta bort* ger den vanliga dockan.
4. Samma sak på 390 punkter och med tangentbordet. Skärmbilder av alla fem beskeden i 1280 och 390.

Utan mapparna visas provdockan och provbordet.

## 3. Dörrar

```ts
// innehall/dockor/format.ts
export type Egenbesked = 'delar' | 'handprofil' | 'ror-sig' | 'star' | 'oppnas-inte';
export type Oppningsskal = 'trasig' | 'packad' | 'annan-adress';
export type Egenbrist = 'skelett' | 'overkropp' | 'armar' | 'hander' | 'ben' | 'hud' | 'hojd' | 'ogon-mun' | 'handstorlek';
export type Filmatt = { readonly byte: number; readonly trianglar: number; readonly leder: number; readonly rorelser: number };
export type Egenprov =
  | { readonly besked: 'oppnas-inte'; readonly skal: Oppningsskal }
  | { readonly besked: Exclude<Egenbesked, 'oppnas-inte'>; readonly saknas: readonly Egenbrist[]; readonly matt: Filmatt };

// innehall/dockor/kontroll.ts. Ren kod, kastar aldrig
export function provaEgenDocka(fil: Uint8Array): Egenprov;
export function rorelsernaPassar(fil: Uint8Array, vila: Stallning): boolean;
// innehall/rigg/kontroll.ts: också forScen ur glb.ts

// visning/scen3d. Den förra dealern står kvar tills löftet är klart. Nekas med en mening som går att visa
export type Modell = { /** Som i filen, i meter. */ readonly hojd: number; readonly rorelser: number; stang(): void };
// i Uppspelare: modell(val: { readonly fil: string; readonly spela: boolean }): Promise<Modell>;   fil är en blob-adress. spela är sant bara för beskedet ror-sig

// 4-gra-studio/egen-docka.ts, det som sidan läser
export type Egetsvar = {
  readonly filnamn: string; readonly besked: Egenbesked; readonly saknas: readonly Egenbrist[]; readonly matt: Filmatt | null; readonly hojd: number | null;
  readonly skal: Oppningsskal | 'for-stor' | 'for-lange' | 'ingen-kontroll' | 'gar-inte-att-visa' | null;
  /** Besked delar, men dockan står stilla. */ readonly still: 'passar-inte' | 'finns-inte' | null;
};
/** `docka` delar kort. `framme` är sant när en egen docka står vid bordet, också när det senaste svaret är ett nej. */
export type Egenlage = { readonly laser: boolean; readonly svar: Egetsvar | null; readonly framme: boolean; readonly docka: Docka | null };
export type Egendocka = {
  lage(): Egenlage; vidAndring(cb: () => void): () => void;
  valj(fil: File): Promise<void>; avbryt(): void; taBort(): void;
  /** Scenen när den är klar, och null när den stängs. */ vidScen(uppspelare: Uppspelare | null): void;
};
export function skapaEgenDocka(val: { readonly dockfiler: string | null; /* och för provet: prova, hamta, efter */ }): Egendocka;
// dockhallaren.ts: useDockan får fältet egen: Docka | null. Den äger aldrig den egna dockan och stänger den inte
```

## 4. Prov

Inget flyttas: förlagan i casino (39 rader) har inga egna prov, och kontrollen har redan sina. Nya, omkring 22 fall:

| Fil | Prövar | Fall |
|---|---|---:|
| `innehall/dockor/prov/egen.test.ts` | Varje besked mot GLB-filer gjorda i kod. **Samma filer mot `taEmotDocka`:** tabellen i avsnitt 1 håller åt båda hållen. Yttre adress, noder i ring, en lista utanför filen, en för stor PNG. `rorelsernaPassar` med mindre händer, längre armar, vriden underarm, centimeter och en led som saknas | 7 |
| `visning/scen3d/prov/egen-modell.test.ts` | Läget bakom bordet, storleken, egna rörelser, den förra kvar vid ett fel, allt släppt efteråt | 4 |
| `4-gra-studio/prov/egen-docka.test.ts` | 96 MB prövas före läsningen, tiden tar slut, *Avbryt*, två val i följd där det senaste gäller, den förra dockan kvar, ny nivå, rörelser som inte passar, filnamnet i inget fel | 7 |
| `4-gra-studio/prov/dockan.test.ts` | Den egna dockan delar, och stängs inte av handen | 1 |
| `4-gra-studio/prov/prova-docka.test.ts` | Ritat med `prov/rita.ts`: varje besked, *Mer om filen* hopfällt, `aria-live`, och raden om den förra dealern | 2 |
| `prov/klick/startat/studion/egen-docka.ts`, ett fall i `dealern.test.ts` | Med tangentbordet i 390: en fil som duger, beskedet, handen klar, en trasig fil och dockan kvar. Ingen uppladdning, tom konsol. Väntar på `data-egen`, `data-framme` och `data-hand`, aldrig på en tid | 1 |

Klickfallet hamnar i `klick-studion-3`: 146,1 s i dag, omkring 14 s till (skattat), taket 200. Det läggs före handen med filmdealern, som ska ligga sist.

## 5. Beroenden

Inga nya, varken yttre eller i repot, och ingen rad i `granser.json`. Delade filer som ändras: `visning/scen3d/index.ts` och `typer.ts` (sist), `innehall/rigg/kontroll.ts` (en rad), `ytor/studio/prov/rita.ts` (`rita` blir `export`), `prov/klick/LAS-MIG.md` (en rad i tabellen och en summa).

**Till ledaren**

- **Inte prövat på en riktig docka.** Saknar en egen docka en enda led som standarddockans bakade filer har, till exempel en ögonled, står den stilla. Då behövs 6.4-1, som gör rörelserna för just den dockan. Inget annat saknas.
- En vridning runt armens egen längd märks inte av `rorelsernaPassar`. Ägarens första prov med en riktig docka visar om det spelar roll.
- Steg 1 tar emot 256 MB, den här rutan 96 MB (förplanen). En fil däremellan får alltså ett nej bara här, och skälet säger gränsen.

## 6. Delarna

| Del | Skriver i | Väntar på |
|---|---|---|
| `regler-och-scen` | `innehall/dockor`, `innehall/rigg/kontroll.ts`, `visning/scen3d` | Inget. Skriver typerna och signaturerna i avsnitt 3 först av allt |
| `laget` | `egen-docka.ts`, `filprovet.ts`, `arbetaren.ts`, `takt.ts`, `dockan.ts`, `dockhallaren.ts` och deras prov | Typerna ovan. Skriver sina egna ur avsnitt 3 först av allt |
| `sidan` | `prova-docka.tsx`, `gra-studio.tsx`, `valj.tsx`, `korten.tsx`, `kommande.tsx`, orden, `LAS-MIG.md` i studion, `prov/klick` | Typerna ur de två andra. Klickfallet och skärmbilderna sist, när delarna är inne |
