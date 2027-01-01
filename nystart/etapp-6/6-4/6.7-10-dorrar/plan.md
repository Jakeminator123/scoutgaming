# 6.7-10-dorrar: ta en dealer ur listan, ta tillbaka den och radera den

**Slutsats:** tre dörrar sist i `@scout/innehall-dockor/lagring`, ett skydd i `dealerbevis` och proven. Två delar, omkring 800 rader med prov (skattat; förplanen säger 600 med skärmen). Ingen databasfil, ingen skärm, inget nytt beroende. Leveransen tar bort data och hålls därför för sig.

## 1. Innehåll

| Fil | Vad | Rader | Del |
|---|---|---:|---|
| `innehall/personer/kontroll.ts` | `RADERAD_DEALER`, namnet som raderingen av en person redan sätter | 4 | dorrarna |
| `innehall/dockor/format.ts` | `Dealerpost`, `Dealerscen`, `Dealerradering` | 35 | dorrarna |
| `innehall/dockor/kontroll.ts`, `prov/kontroll.test.ts` | En ny dealer får inte heta som en raderad | 12 | dorrarna |
| `innehall/dockor/lagring.ts` | De tre dörrarna, sist i filen | 190 | dorrarna |
| `innehall/dockor/LAS-MIG.md`, `granser.json` | Reglerna i avsnitt 3, tre läsarrader | 30 | dorrarna |
| `grund/databas/prov/schema-baslinje.test.ts` | Vaktprovet över scenernas läsare följer `granser.json` | 7 | rättningen |
| `tjanster/dealerworker/jobb/dealrarna.test.ts` (ny) | Dörrarna mot databasen. `innehall/dockor` får inte ha databasprov | 300 | dorrarna |
| `innehall/personer/lagring.ts`, `LAS-MIG.md`, `prov/leverantor.test.ts` | `dealerbevis` säger `saknas` för en raderad dealer | 30 | samtidigt |
| `tjanster/dealerworker/jobb/dealrarna-samtidigt.test.ts` (ny) | Två anslutningar mot en riktig PostgreSQL | 200 | samtidigt |

**Lämnas till skärmens leverans:** rutterna, knapparna, journalraderna, spelens namn och prövningen av behörighet och bolagsgräns. **Lämnas helt:** att byta namn på en dealer.

| Avgörande | Skäl |
|---|---|
| **Avvikelse:** en dealer i någon låst scenversion kan aldrig raderas, också när scenen är gammal, undanlagd eller utan spel. *Ta ur listan* är vägen | Förplanen räknar bara spel och valbara scener. En låst version är fast, och `begarRadering` nekar redan dess filer. Standarddealern går alltså aldrig att radera |
| Ett utkast stoppar inte raderingen | Det är ingen version. Scenen visas redan som ofullständig, och ägaren väljer en ny dealer |
| En dealer med en verklig person nekas, med `har_person` | Förplanen går att läsa åt två håll. *Radera allt om personen* hittar spel och scener på dealerns namn och väntar in leverantörernas kopior. Det gör inte den här dörren |
| En raderad dealer är `retired` och heter `RADERAD_DEALER` | Samma märke som `erase_person` sätter. Tabellen har inget eget fält. Raderna ligger kvar, utan namn |
| Också inlämnade filer som aldrig blev en version tas med (`lasInlamnade`) | De syns inte i `dealer_files`. Annars låg ett misslyckat bygges fil kvar för alltid |
| Ett jobb som väntar eller går nekar, med `jobb_pagar` | Jobbet kan spara en ny fil efter raderingen |
| *Ta tillbaka* ger `ready` för en docka med en godkänd version och för en filmdealer i en låst scen, annars `draft` | Vägen ut och in får aldrig godkänna något som inte var godkänt |

## 2. Det ägaren ser

Inget på skärmen än. På den egna datorn, från repots rot: `node verktyg/prov.ts tjanster/dealerworker/jobb/dealrarna.test.ts`.

## 3. Dörrar

Nya typer i `@scout/innehall-dockor/format`:

```ts
/** En scen som har dealern. `versioner` är de låsta med just den dealern, och tom när bara utkastet har den. */
export type Dealerscen = { readonly id: string; readonly namn: string; readonly undanlagd: boolean; readonly versioner: readonly number[] };
export type Dealerpost = {
  readonly id: string; readonly namn: string; readonly slag: Dealerslag; readonly lage: 'utkast' | 'klar' | 'ur-listan';
  readonly medPerson: boolean; readonly skapad: Date;
  /** Scenens senaste stillbild, annars tagningens. Aldrig en fil som är begärd bort. */
  readonly bild: { readonly id: string; readonly store: 'blob' | 'public'; readonly path: string } | null;
  readonly scener: readonly Dealerscen[];
};
export type Dealerradering =
  | { readonly utfall: 'raderad'; readonly filer: number }
  | { readonly utfall: 'redan' }
  | { readonly utfall: 'anvands'; readonly scener: readonly Dealerscen[] };
```

Nya dörrar i `@scout/innehall-dockor/lagring`, bara för rollen `studio`:

```ts
lasDealerposter(db: Las): Promise<readonly Dealerpost[]>;
sattDealerlage(tx: Tx, val: { dealerId: string; urListan: boolean }): Promise<'sparat' | 'oforandrat'>;
raderaDealer(tx: Tx, val: { dealerId: string }): Promise<Dealerradering>;
```

- **`lasDealerposter`:** nyast först. En raderad dealer, och en vars person raderas, är aldrig med.
- **`sattDealerlage`:** personens lås delat om dealern har en, sedan dealerns ensamt, och sedan läses raden om. Bara `status` ändras. Låsta scener och spel rörs inte.
- **`raderaDealer`, i den här ordningen:**
  1. Dealerns lås ensamt, och först därefter läses raden. Redan raderad ger `redan`, och inget ändras.
  2. En person ger `har_person`.
  3. En låst scenversion med dealern ger `anvands` med scenerna.
  4. Ett jobb som väntar eller går ger `jobb_pagar`. Det hittas på målet eller beställningen, som i `lasJobb` för en person.
  5. Filerna ur `dealer_files` och `lasInlamnade` låses i id-ordning. Den som en annan dealer, som inte är raderad, också har hoppas över.
  6. `begarRadering` för resten, och sist märket på dealern. `filer` är antalet som begärdes bort nu.
- **Fel:** `ogiltigt` 422 (fel form, eller personen är inte aktiv), `saknas` 404 (okänd; för `sattDealerlage` också raderad), `har_person`, `jobb_pagar` och `inaktuell` 409 (dealern fick en person under väntan), och `anvands` 409 ur `begarRadering`, som rullar tillbaka allt. Inget fel bär ett namn.

**Ändrad:** `dealerbevis` i `@scout/innehall-personer/lagring` läser märket efter låset och ger `saknas` för en raderad dealer utan person. Inlämningen av en film, köpen och jobben går genom den. I dag prövar filmens rutt listan före låset, så ett jobb kan köas för en dealer som raderas i samma stund. Inlämningen av en docka prövar redan listan efter låset. Signaturen är densamma.

**Låsordningen:** `frysDocka`, `frysFilm` och `sparaScenversion` tar dealerns lås ensamt, och ett utkast tar det delat. Den som kommer sist väntar. Raderingen och `sparaScenversion` nekas då alltid. `frysDocka` och `frysFilm`, som bara startinnehållet och klickprovens startprogram anropar, nekas av att filerna är begärda bort. De prövar inte läget, så när en annan dealer har exakt samma filer går låsningen igenom (till ledaren, punkt 8). Ett spel kan bara läggas ut med en låst version, så en utlagd scen står aldrig utan dealer.

## 4. Prov

**Flyttas:** inga (0 fall). De gamla repona har ingen sådan radering.

**Nya, `dealrarna.test.ts`:**
- Ta ur och ta tillbaka, för båda slagen och alla lägen: listorna att välja ur, utkastets nej, och att den låsta scenen går att läsa som förut. Samma läge igen ger `oforandrat`.
- Radera nekas med scenens namn för den senaste låsta versionen, en äldre och en undanlagd scen. Ett utkast nekar inte.
- En neutral docka, en påhittad filmdealer och ett misslyckat bygge raderas, och varje fil är begärd bort, också den inlämnade. En delad fil och en annan dealers filer ligger kvar.
- En person nekas. Ett jobb som väntar eller går nekas, på målet och på beställningen. Ett klart och ett avbrutet jobb gör det inte.
- Två gånger ger `redan`. En raderad går inte att ta tillbaka och saknas i alla listor.
- Ett fel mitt i rullar tillbaka allt. Rollerna `webb` och `dealerworker` nekas av databasen. Inget fel bär ett namn.

**Nya, `dealrarna-samtidigt.test.ts`,** där väntan läses i databasens låskö: radera mot `frysDocka` och mot `frysFilm`, åt båda håll. Två raderingar. Radera mot att köa ett jobb, åt båda håll. Ta ur listan mot `sparaUtkast`, åt båda håll.

## 5. Beroenden och gränser

- Inget nytt beroende. `package.json` och låsfilen rörs inte.
- `granser.json`: `innehall/dockor` läggs till sist bland läsarna av `studio.scenes`, `studio.scene_versions` och `studio.orders`. Dörrtabellen i `dorrar-6.md` säger att den PR som först läser en tabell lägger till raden.
- `dorrar-6.md` förutser läsaren av `studio.scene_versions`, men inte av `studio.scenes`. Den behövs för scenens namn, för om den är undanlagd och för utkastets dealer, som bara står där. `innehall/scener` läser redan `innehall/dockor`, så en dörr där hade blivit en cirkel. Bara rollen `studio` kör frågorna, och inget skrivs.
- `grund/databas/prov/schema-baslinje.test.ts` håller scenernas läsare till en exakt lista. Den har nu `innehall/dockor` för de två tabellerna. `identity.operators` har kvar bara `grund/publicering`.

**Till ledaren:**
1. **Skärmen använder** `lasDealerposter`, `sattDealerlage` och `raderaDealer`, och `lasAnvandning` ur `grund/publicering` med scenernas versioner för spelens namn. Rutterna är `POST api/dealrar/[id]/lage` (`innehall.skriva`) och `POST api/dealrar/[id]/radera` (`person.radera`). Journalen har `dealer.retired` och `dealer.removed` (`antal`), men inget ord för *Ta tillbaka*. Förslag: `dealer.restored`.
2. `har_person` ska på skärmen bli en mening som pekar på *Radera allt om personen*.
3. Standarddealern är den enda som går att lägga ut i dag. Tas den ur listan går inget nytt spel att lägga ut med den, så skärmen bör säga det först.
4. En mildare regel för gamla scener kräver vyn `studio.files_in_use` ur 6.3-F2. Att radera en dealer med en person här kräver ett eget fält, till exempel `studio.dealers.removed_at`. Båda är databasfiler.
5. **Villkor för 6.7-6:** `raderaDealer` ska neka vid ett köp i `submitted` eller `unknown`, också när köpets jobb är slut, till exempel med `kop_oppet` 409. Den frågar en läsande dörr i `grund/jobb` under dealerns lås. Annars går ett köp som lyckades aldrig att hämta hem eller avsluta, och det räknas i dygnets tak för alltid. Villkoret står som punkt 11 under *Öppna spärren* i `grund/jobb/LAS-MIG.md`.
6. En fil som ett avbrutet jobb registrerade men aldrig hann knyta till dealern hittas inte. Felet finns redan i dag.
7. 6.7-8 önskade fältet `andrad`. Tabellen har bara när dealern skapades, så fältet heter `skapad`.
8. `frysDocka` och `frysFilm` i `innehall/scener/lagring.ts` bör läsa märket (`retired` och `RADERAD_DEALER`) efter låset och ge `saknas`. Filen hör inte till den här leveransen.

## 6. Delar

| Del | Skriver bara i |
|---|---|
| `dorrarna` | `innehall/dockor`, `innehall/personer/kontroll.ts`, `granser.json`, `tjanster/dealerworker/jobb/dealrarna.test.ts` |
| `samtidigt` | `innehall/personer/lagring.ts`, `LAS-MIG.md` och `prov/leverantor.test.ts` där, `tjanster/dealerworker/jobb/dealrarna-samtidigt.test.ts` |

`dorrarna` skriver `RADERAD_DEALER`, typerna och de tre signaturerna först av allt. `samtidigt` läser dem där, börjar med `dealerbevis` och kör sina prov när dörrarna är färdiga.
