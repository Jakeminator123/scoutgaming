# PR 5a-3: rörelserna i databasen och tre scener som går att låsa

**Slutsats:** omkring 1 390 rader med prov (skattat), i tre delar. Efter leveransen låser startinnehållet tre scener med samma docka men olika rum och filt, mot en riktig databas, och en andra körning lägger till noll rader. Proven gör det med en påhittad docka och ritade rum. Den riktiga dockan görs av ett kommando som ledaren kör. Ingen databasfil och inget nytt yttre beroende.

## 1. Innehåll

| Fil | Gör | Rader | Del |
|---|---|---:|---|
| `innehall/rorelser/lagring.ts` | `sparaRorelse`, `sparaPaketlistan` | 115 | rorelserna |
| `innehall/rorelsescheman/blackjack/{krav,standard-1}.ts` | `BORDETS_TIDER`, `FORSTA_RADERNA` | 30 | rorelserna |
| `innehall/rorelsescheman/kontroll.ts` | `ospelbara` prövar vägen hem också för det som inte krävs | 15 | rorelserna |
| `grund/filer/format.ts` | En rad: `application/gzip` | 1 | rorelserna |
| `tjanster/dealerworker/jobb/startinnehall/{dockan,lagret}.ts`, `id.ts`, `startinnehall.ts` | `--docka`, `--godkann-dockan`, `--lager` | 260 | startinnehallet |
| `innehall/scener/lagring.ts` | `lasStudioval` | 45 | dockmappen |
| `innehall/dockor/{mapp,prova-docka}.ts` | Dockmappens fil `docka.json` | 45 | dockmappen |
| `tjanster/dealerworker/jobb/gor-docka.ts` | Gör dockmappen ur paketet, på ledarens dator | 70 | dockmappen |
| `granser.json`, `package.json`, låsfilen, `LAS-MIG.md` | Avsnitt 5 | 90 | alla |
| Prov | Avsnitt 4 | 720 | alla |

**Avgöranden**

1. **Rörelsens fil är listan i repot.** Databasen kräver en fil per rörelse. Alla paketets rörelser delar en rad med `store: 'repo'`, som riggens ledlista. Då lämnar inget spår ur paketet datorn. Spår per klipp kommer med F16.
2. **Id och slug** räknas ur vägen och kedjans avtryck, aldrig ur paketets egna id:n. Version 1. Rättigheten är `unclear`: den går att låsa, bolaget ser märket, och studion kan ändra den senare.
3. **Dockans första rader:** varje korts hela giv från skon till skon för hand 1 och dealern, allt annat som krävs, och `fran-skon`. Utprovat mot listan: inget är ospelbart, inget saknas, allt ryms i bordets tider och varje grundrunda går. Utan `fran-skon` går inget kort att spela. Delning, försäkring, svep och pek får ingen film än. Servern avgör ändå utfallet.
4. **Det som inte krävs** ska ha en väg hem till vilan, för alla händer. Att det inte går att nå är ingen brist, för då spelas det aldrig. Hela standard-1 klarar regeln.
5. **Tiderna** får dealerworkern inte läsa ur `spel`. De står bredvid `KRAVDA`, och samma prov i `spel/blackjack/prov` faller när de skiljer sig.
6. **Dockan kommer ur en mapp utanför repot:** en lätt `.glb`, en `.bakad` per rad och `docka.json`. Samma mapp går att titta på med provsidan. Varje fil paras med sin rad på handling, mål, ankare med version och rutor. Hela mappen prövas innan första raden skrivs. Utan `--docka` läggs varken rörelser, schema eller docka in, så att schemat aldrig låses före en docka som klarar det.
7. **Godkännandet** kräver `--godkann-dockan` och görs i kontots namn. Utan flaggan väntar scenerna.
8. **Rummens väg till molnet:** kör lokalt, ladda upp filträdet, kör mot databasen. Med `--lager` läser kommandot varje fil på dess publika adress och prövar avtrycket innan raden skrivs. Det laddar aldrig upp och behöver ingen nyckel. Därför krävs inget nytt beroende nu. När F11 är inne byts bara klienten.
9. **Den lilla bilden** är telefonens bild (2 048 px). De tre rummens original är 0,2–0,4 MB, så tidsgränsen på 30 s räcker. En ännu mindre bild kräver en kolumn.
10. **Transaktioner i låsens ordning:** rörelser och schema, sedan docka, bakning och godkännande, sist scenerna. Filer läses och skrivs utanför dem.

**Lämnas:** hand 2, delning, försäkring och delarna av en giv blir schemats version 2, med bakning 2 (6.2). Uppladdning ur kommandot (F11). Spår per klipp (F16). **Utfall:** 1 632 rader (räknat, utan låsfilen och planen), över riktmärket på 1 500. `gor-docka.ts` med prov (161 rader) är kvar ändå, för vägen till molnet börjar med den.

## 2. Det ägaren kan se

Inget nytt på webben förrän ledaren har kört stegen i avsnitt 5. På den egna datorn, från repots rot:

```
node prov/databas/kor.ts tjanster/dealerworker/jobb          # tre scener låses, och en gång till ger noll rader
node prov/klick/provsida.ts --docka <dockmappen>             # dockan med de rörelser som scenerna får
```

## 3. Dörrar

```ts
// @scout/innehall-rorelser/lagring (ny). Rollen studio. 'ogiltigt' 422, 'saknas' 404, 'inaktuell' 409 vid annat innehåll
export function sparaPaketlistan(tx: Tx, val: { filId: string }): Promise<void>;
export function sparaRorelse(tx: Tx, rorelse: {
  id: string; slug: string; namn: string; version: number; filId: string;
  handling: string; mal: { plats?: number; hand?: number; kort?: number; riktning?: 'ut' | 'in' };
  fran: Ankare; till: Ankare; bilderPerSekund: number; rutor: number; handbyte: number | null; bordsform: string;
  kalla: 'film' | 'editor' | 'drawn'; rattighet: 'unclear' | 'cleared' | 'blocked';
}): Promise<'ny' | 'fanns'>;   // dealer_id är null: rörelsen är paketets

// @scout/innehall-rorelsescheman/blackjack/standard-1 (nya)
export const BORDETS_TIDER: Klipptider;
export const FORSTA_RADERNA: readonly Schemarad[];
// @scout/innehall-rorelsescheman/kontroll (samma signatur, strängare): också det som inte krävs och inte har någon väg hem
export function ospelbara(rader: readonly Schemarad[]): readonly Uppgift[];

// @scout/innehall-dockor/mapp (ny). Rörelsens egna uppgifter står i den bakade filens huvud
export const MAPPFIL = 'docka.json';
export type Dockmapp = { readonly form: 1; readonly basdocka: string; readonly kallhojdMm: number; readonly rad: Bakrad };
export function lasMappfil(text: string): Dockmapp | null;

// @scout/innehall-scener/lagring (ny). Rollen studio. Det som har en fil utan adress får null
export function lasStudioval(db: Las, adress: Filadress): Promise<{
  bakgrunder: readonly Bakgrundsval[]; bord: readonly { bord: Bord; fil: string | null }[];
  skor: readonly Tillbehor[]; slaskar: readonly Tillbehor[];
}>;
```

`laggInStartinnehall` och `laggInIDatabasen` tar också `docka: string | null` och `godkann: boolean`, och den andra `lager: BlobKlient | null` och `bilder`.

## 4. Prov

Flyttade ur de gamla repona: 0 fall. Inget prov läser paketet eller nämner ett antal ur det.

| Fil | Nytt | Fall |
|---|---|---:|
| `dealerworker/jobb/startdocka.test.ts` | **Kärnan:** ny databas, tre ritade rum och en påhittad bakad docka. Tre scener med samma docka, olika rum och filt, som får läggas ut. En gång till: samma svar, noll rader, inga nya filer. **Varje kort** i de låsta raderna går från vilan till skon, ut, till skon och hem, med samma ankarversioner. Utan flaggan väntar scenerna. En rad utan fil, en fil för mycket, fel rutor, fel docka och en trasig fil: inget skrivs. `--lager`: en fil som saknas eller är en annan ger ingen rad | 9 |
| `dealerworker/jobb/rorelser.test.ts` | Ny, fanns, annat innehåll per fält, fel form, okänd och borttagen fil. **`webb` och `dealerworker` nekas.** Inget låst ändras | 6 |
| `dealerworker/jobb/{dockscener,startinnehall}.test.ts` | Superanvändarens SQL byts mot `sparaRorelse`. Nya flaggor och utskrifter | 3 |
| `rorelsescheman/prov/{kontroll,standard-1}.test.ts` | Ett förval som inte krävs och saknar väg hem fälls. De första raderna: spelbara, inget saknas, i tid, och fälls utan `fran-skon` | 5 |
| `spel/blackjack/prov/standard-1.test.ts` | Tiderna är kontraktets, och grundrundorna går med de första raderna | 1 |
| `scener/prov/studioval.test.ts` | Alla rum, bord, skor och slaskar. Telefonens bild, ingen bild, borttagen och privat fil. **`webb` nekas** | 4 |
| `dealerworker/jobb/gor-docka.test.ts`, `dockor/prov/*` | Påhittad källa: en fil per rad och en mapp som startinnehållet godtar. Mapp i repot och namnlistans träff nekas. Det påhittade paketet ger kort och landning ur listan, som det riktiga: filmen som vänder dealerns kort får ingen landning | 5 |

## 5. Beroenden och gränser

- `granser.json`: ur `vantar` stryks `innehall/rorelser/lagring.ts`. Inga nya läsare. Inget nytt yttre beroende.
- `innehall/rorelser`: `@scout/grund-databas`, `@scout/grund-filer` och `./lagring`. `innehall/dockor`: `./mapp` och `./prova-docka`. `tjanster/dealerworker`: `@scout/innehall-rorelser`.
- Utanför ledets mappar: en rad sist i `FILTYPER` (`grund/filer/format.ts`) och ett fall i `spel/blackjack/prov/standard-1.test.ts`. Utan filtypen hade de låsta raderna fått en osann typ för alltid.

**Till ledaren: en ny körning, i ordning**

1. Gör dockmappen: `node tjanster/dealerworker/jobb/gor-docka.ts <basdockans 3D-fil> <uppackat paket> <dockmapp> --namnlista <fil utanför Git>`. Nekar bakningen ett klipp skrivs inget, och felet säger vilken väg. Varje rads väg till en rörelse prövas mot listan i repot. Själva bakningen går inte att pröva här, för paketet öppnas inte av ledet.
2. Titta på den med provsidan (avsnitt 2).
3. Kör lokalt: `node tjanster/dealerworker/jobb/startinnehall.ts --filer <mapp> --konto <id> --bilder <rummens bilder> --docka <dockmapp> --godkann-dockan`.
4. Ladda upp allt under `<mapp>/public/` till det publika lagret, med samma sökvägar och rätt filtyp. Kräver ägarens ja.
5. `… --vard <värd> --databas <namn> --konto <id> --lager <publika lagrets värd> --bilder <mapp> --docka <dockmapp> --godkann-dockan`.

- **Det lägger till:** rummen med bild och telefonbild, listans filrad, de första rörelserna, schemat, den lätta dockan och de bakade filerna, dockans version 1 med bakning 1, och tre scener. Därtill 5a-1:s tre rader om de saknas. Filer som behövs: rummens bilder och dockmappen.
- **`ytor/studio`** byter `RUMSBILDER` mot `lasStudioval`.
- **`vand-kort` har ingen landning i den bakade filen,** för filmens mål har inget kortnummer. Dockan vid bordet (5.2 PR 6) tar rutan ur listans kortföljd. Annars läggs kortet först i filmens sista ruta.
- **Rättigheten** till paketets rörelser avgörs före skarp publicering.

## 6. Delarna

| Del | Skriver i | Först av allt |
|---|---|---|
| `rorelserna` | `innehall/rorelser`, `innehall/rorelsescheman`, alla `package.json`, låsfilen, `granser.json`, raden i `grund/filer/format.ts`, `jobb/rorelser.test.ts`, provet i `spel/blackjack/prov` | Avsnitt 5, sedan signaturerna i `lagring.ts`, `BORDETS_TIDER` och `FORSTA_RADERNA`. De andra läser dem |
| `startinnehallet` | `jobb/startinnehall.ts`, `jobb/startinnehall/`, `jobb/{startdocka,startinnehall,dockscener}.test.ts`, `tjanster/dealerworker/LAS-MIG.md` | Läsningen av dockmappen mot de första raderna. Databasproven sist |
| `dockmappen` | `innehall/dockor`, `innehall/scener`, `jobb/gor-docka.ts` och dess prov, utom `package.json` | `innehall/dockor/mapp.ts`, som `startinnehallet` läser |
