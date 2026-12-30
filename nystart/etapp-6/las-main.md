# Etapp 6: vad main har för studion (commit 7aa5d8329)

## Slutsats

- **Databasen är långt före koden.** Tabeller, spärrar och roller för studion finns. Skrivande dörrar för scener, dockor, rörelser, film, personer, jobb och publicering finns inte.
- **`ytor/studio`, `grund/publicering` och `grund/jobb` finns inte på main** (mätt, 0 filer). 6.1 kan inte börja före publiceringen (etapp 4 steg 5). Att den byggs i en annan arbetsgren är ett antagande.
- **Rörelsepaketets intag (F14) är inte inne** (mätt, 0 filer under `innehall/rorelser/paket/`). Inget på main läser en paketlista än.
- **Åtta luckor i databasen** kräver nya databasfiler eller grants (avsnitt 3).
- GPU-workern och läppsynkkedjan: inget i det jag läst på main rör dem. Ingen leverans nedan behöver göra det.

Allt under "Finns" har jag läst själv. Signaturer för `grund/publicering` är citerade ur `nystart/etapp-4/dorrar.md`, inte ur kod. Det som är märkt *antar* är inte prövat.

## 1. Koden per område

### innehall/

| Paket | Finns (dörr: signatur) | Förberett men tomt | Saknas för 6.x |
|---|---|---|---|
| `scener` | `./format`: `Bordsscen`, `Scendealer` (docka, film, stillbild), `Scenval`, `Bolagsval`, `Placering`. `./kontroll`: `provaBordsscen(v): string[]`. `./lagring`: `lasPublikScen(db,sceneId,version,adress)`, `lasScenval(db,ids,adress)`, `lasAllaScener(db,adress)`, `lasBolagsval(db,operatorId,adress)` | Kolumnerna `scenes.draft` och `revision` har ingen kod | Skapa scen, spara utkast, **låsa version**, `provaScen` (ger `Scenprov`: rättighet, täckning, samtycke), pensionera, stillbild (6.1) |
| `bord` | `./format`: `Bord`, `Tillbehor`, `Bordsmatt`. `./kontroll`: `provaBord`, `provaTillbehor`. `./matt`, `./geometri`, `./platser`, `./filtar` (4 bord) | `lagring.ts` i `vantar` | Rader i `table_designs` och `table_props`. Utan rader går ingen scen att låsa (6.1) |
| `bakgrunder` | `./format`: `Bakgrund` (farg, studio, rum, platt). `./kontroll`: `provaBakgrund`, `provaBakgrundsvisning`, `filadress`. `./fasta`: `FASTA` (2) | `lagring.ts` i `vantar` | Rader i `backgrounds`, också för de fasta (6.1) |
| `rigg` | `./format`: `LEDLISTA`, `MIMIK`, `HANDPROFILER`. `./kontroll`: `kontrolleraLeder(data)`, `kontrolleraHud(data)`. `./figur` (ej i spelarens sidor) | `lagring.ts` i `vantar`; `rigs` utan skrivare | Riggrad, bakning (`baka.ts` nämns i `granser.json`, finns inte), lätt docka (`dockor/latt.ts`, planerad) (6.3, 6.4, 6.6) |
| `rorelser` | `./format`: `Rorelse`, `Spar`. `./kontroll`: `provaRorelse(v): string[]`. `./harled`: `flyttaKort(kalla,mal,matt)`, `baklanges(kalla,ny)` | `lagring.ts` i `vantar` | Paketintag och paketlista (F14), läsning och skrivning av `motions` och `motion_versions`, justering (6.2, 6.6). Kapning av film: inget (6.5) |
| `rorelsescheman` | `./format`: `Ankare`, `Klippmal`, `Moment<H>` | `kontroll.ts`, `lagring.ts`, `prov/`, standard-1 | Hela kartan: läsa, egen kopia, ny version, förval/variant/bortvald, täckning, "används av spel" (6.2, 6.4) |
| `personer`, `dockor`, `filmklipp` | **Mapparna finns inte** | Ägarskap i `granser.json`; `format/kontroll/lagring/prov` i `vantar` | Allt: samtycke, underlag, radering, ta emot docka, granska, filmdealer, klipp, klippformat (6.3, 6.4, 6.5, 6.7, 6.8) |

`vantar` har 19 poster under `innehall/` (räknat).

### grund/

| Område | Finns (dörr: signatur) | Förberett men tomt | Saknas för 6.x |
|---|---|---|---|
| `filer` | `skapaPrivatLager(val)` → `spara`, `provaMetadata`, `provaInnehall`, `medProvadFil`, `lamnaUt`. `skapaPubliktLager(val).spara`. `registreraFil(tx,fil)`, `lasFil(db,id)`. Uppladdning: `bestallTillstand`, `hamtaNyckel`, `lasTillstand`, `provaUppladdning`, `slutforUppladdning`, `sistaTillstand(db,path)`. `./format`: `SLAG`, `FILTYPER`, `filsokvag`, `provaFilpost`, `publikAdress`. `./lokal` | Kolumnerna `delete_requested_at`, `deleted_at` | **Ingen dörr som begär eller utför radering** av en fil, ingen lista per person. Lagren har ingen `ta bort` i dörren (`del` används bara i misslyckad publik uppladdning, vad jag sett) (6.2, 6.3) |
| `bolag` | `lasBolagEnsam`, `lasBolagDelat` (rådgivande lås), `lasBolagen`, `kravBehorighet`, `skrivJournal` | Journalorden `scene.assigned`, `scene.revoked`, `person.erased` | Journalord för lagt ut scen, samtycke, raderat klipp, godkänt köp (6.1 till 6.3, 6.8) |
| `konton` | `skyddad()`, `oppen()`, `provaSida()`, `lasOmAktor`. Rätter för vyn Utvecklare: `innehall.lasa`, `innehall.skriva`, `jobb.kopa`, `person.radera`, `scen.tilldela`, `spel.skapa`, `spel.publicera` | Rätterna har inga anropare i någon studio | Inget för rollfrågan. Hur en andra app (`/studio`) delar sessionen är inte prövat |
| `publicering` | **Finns inte** | Tabellerna `publish.*`. Planerat: `skapaSpel`, `publiceraVersion(tx,aktor,{…,regelprov,scenprov,requestId})`, `tilldelaScen(tx,aktor,{operatorIds,sceneId,requestId})`, `aterkallaScen`, `lasTilldelade` | Allt för 6.1, plus ny spelversion per spel vid nytt *Lägg ut*, och funktionen "vilka spel använder klippet" (6.2). Databasfil `032` (bolagets val) finns inte. `provaRegler` kräver `spel/blackjack/spelbord`, som inte finns |
| `jobb` | **Finns inte** | `studio.jobs`, `purchases`, `purchase_limits`. Flyttlistan "Etapp 6, steg 3" pekar ut facit | Köa, hämta, livstecken, avbryta, köptak (6.4, 6.8). Flyttlistan vill stryka GPU-platser och GPU-jobbtyper i det **nya** trädet men väntar på ägarens ord |

### ytor/, tjanster/, visning/, spel/

| Område | Finns | Förberett men tomt | Saknas för 6.x |
|---|---|---|---|
| `ytor/studio` | **Ingenting** (bara `ytor/webb`) | `granser.json`: `ytor/*` läser aldrig `tjanster`. Inga egna regler för studion. Målbilden: `app/1-input` till `5-lagg-ut`, eget Vercel-projekt, adressen `/studio` | Hela appen, `package.json`, rutter, miljö (6.1 till 6.7) |
| `ytor/webb/app/visning/studio` | Påhittad förhandsvisning av de 5 stegen: karta, grå studio, lägg ut. `summera`, `rutnat`, `klipprad` i `karta.ts` | Ingen data, ingen skrivning | Allt riktigt. Kartan har fasta listor (se avsnitt 4) |
| `visning/utseende` | `Sida`, `Stegrad`, `Segment`, `Valkort`, `Bildkort`, `Bildval`, `Dialog`, `Bekrafta`, `Rullista`, `Knapp`, `Kort`, `useKvitto` | – | Kartan som komponent, uppladdning med förlopp |
| `visning/scen3d` | `skapaUppspelare(val)` → `klar`, `bytBord`, `bytBakgrund`, `lagg`, `vidPlatser`, `rita`, `minne`, `stang`. `vandning`, `insamling` | Scenens `dealer` läses inte. `rum` och `platt` kastar fel | Dockspelare, filmspelare, väljare, bildbakgrunder, sko, slask, stol, stillbildstagning, *Prova GLB* (6.1, 6.4 till 6.6) |
| `tjanster/dealerworker` | `jobb/latt-bord.ts`: `lattaBord(bytes)`, `lasBord`, `provaBordsfil`. Körs för hand. `exports` tom | Rollen `dealerworker` i databasen | Start, kö, behållare, alla jobb: lätt docka, bakning, film, mätning (6.4, 6.7). Får enligt `granser.json` aldrig läsa `grund/{konton,bolag,planbok,publicering,spelbord}` eller `spel` |
| `spel/blackjack` | `kontrakt/handlingar.ts`: `HANDLINGAR` (17 handlingar med stadium, mål, `kravs`) | `kontrakt/onskan.ts` (regissörssömmen) finns inte | Sömmen byggs i etapp 5; etapp 6 behöver bara fälten `steerable`, `mood` (finns) |

## 2. Tabellerna

24 tabeller och vyn `scene_files` i `studio`, 4 tabeller i `publish` (räknat). Databasfiler: 001, 002, 003, 010, 011, 031, 060.

| Tabellgrupp | Studio får | Dealerworkern får | Spärr att planera kring |
|---|---|---|---|
| `persons`, `person_consents`, `person_inputs` | läsa, lägga till, ändra status/tillbakadraget/valt | läsa | Radering går bara `active → erasing → erased`. Ingen DELETE |
| `assets` (+ `upload_permits`) | lägga till, sätta radering | samma (tillstånd: bara läsa) | Persons fil bara i privat lager |
| `rigs`, `dealers`, `dealer_versions` | lägga till; namn/status; granskning | läsa; **lägga till dockversion** utan granskning | Version fast utom granskning |
| `motions`, `motion_versions`, `motion_schedules(_items)` | lägga till; namn, rättighet | läsa | Allt fast. Ändrad karta = ny schemaversion |
| `motion_bakes` | lägga till | **lägga till** | Fast. Låst schema- och bakningsversion nekar nya rader (003) |
| `table_designs`, `table_props`, `backgrounds` | lägga till | läsa | Fasta; ändring är ny rad med `replaces_id` |
| `film_dealer_versions`, `film_clips`, `film_dealer_clips` | lägga till; granska; rättighet | **bara läsa** | Fast. Underlag får aldrig vara film. Samma kamera och bordsform (060) |
| `scenes`, `scene_versions` | lägga till; utkast | 3 kolumner | Versionen fast. Docka kräver bakning. Skrivs i READ COMMITTED |
| `jobs`, `purchases`, `purchase_limits` | köa, avbryta; godkänna köp; tak | föra framåt | `unique(job_id, step)` per köp |
| `publish.operator_scenes`, `games`, `game_addresses`, `game_versions` | lägga till och ändra läge (inte ändra versioner) | ingenting | Spelversion fast |

Webben läser filer bara genom vyn `scene_files`, som döljer underlag, bortvalt och filer som begärts raderade.

**Skrivordning vid låsning** (003, 060): schemats rader, bakningar, filmklipp, filmdealerns rader, sist scenversionen. Därefter läser man innehållet i samma transaktion och rullar tillbaka om något saknas. Spärrarna prövar inte täckningen.

## 3. Luckor i databas och roller

| # | Lucka | Drabbar | Följd för planen |
|---|---|---|---|
| 1 | `jobs` har ingen begärans- eller beställningsnyckel. "Två klick ger ett jobb" saknar spärr | 6.4, 6.8 | Ny kolumn med unikt index före `grund/jobb` |
| 2 | Inget sätt att markera ett klipp eller en rörelse som **tillbakadragen** eller raderad. `film_clips` är fast, `motions` har bara `label`. Bara filens radering finns, och den släcker filen också i låsta scener | 6.2 | Ny kolumn och grant; spärren mot "klippet används" måste skrivas |
| 3 | Dealerworkern får inte skriva `film_clips`, `motion_versions`, scheman eller bakgrunder | 6.4, 6.5, 6.8 | Antingen nya grants eller: workern gör filen, studion skriver raden. Avgör före 6.4 |
| 4 | Inga tabeller för ankarbild och tagning, ingen koppling beställning → klipp | 6.5, 6.8 | Nya tabeller (målbilden lägger dem i 6.8; tagning behövs redan i 6.5, *antar*) |
| 5 | `publish.game_versions` saknar `background_id`, `table_design_id` (032) | 6.1 | Kommer med etapp 4 steg 5 del D |
| 6 | `play.tables` skapas av en trigger som inte finns än (040-serien) | 6.1 | Ett "öppnat spel hos Scout" får inget bord förrän steg 6 |
| 7 | `persons.slug`, `dealers.slug`, `motions.slug` kan inte ändras av någon tjänst | 6.3 | Slug får aldrig bildas ur ett namn, annars överlever det en full radering |
| 8 | `table_designs.measures` är tvingande, men `Bord` har inget sådant fält | 6.1 | `bord/lagring.ts` måste fylla det |

## 4. Fasta listor som redan finns (mot ägarens krav)

Kravet: inget låst antal klipp, ingen lista av id, ingen låst filtyp.

| Var | Låst | Risk vid stora ändringar av rörelserna |
|---|---|---|
| `rorelsescheman/format.ts`, typen `Ankare` | 6 namn (databasen har fri text) | Hög. Planerat att bli fri text (F15a) |
| `kontrakt/handlingar.ts`, `Handling` | 17 handlingar | Medel. Ny slags rörelse kräver kod; antal klipp per handling är fritt |
| `motion_schedule_items.level` | 1 till 4 | Medel |
| `seat`, `hand`, `card` | 1–7, 1–4, ≥1 | Låg (bordets regler) |
| `film_clips.method`, `quality`, `derived_by`; `motion_versions.source` | stängda värdelistor | Låg till medel. Ny metod kräver databasfil |
| `filer/format.ts`, `FILTYPER` | 10 innehållstyper | Låg. Ny typ är en rad |
| `spel/blackjack/prov/klipplista.json` | lista ur games, bara prov | Låg. Ska ersättas av paketets lista (F15a) |
| `visning/studio/karta.ts` | 6 stadier, 4 ankare | Får inte kopieras in i `ytor/studio` |

## 5. Vad varje leverans står på

Andelen är en skattning av hur mycket av leveransens grund (tabeller och dörrar) som finns på main, 1 (inget) till 5 (allt).

| Lev. | Grund 1–5 | Finns att bygga på | Måste före |
|---|---:|---|---|
| 6.1 Spara, låsa, lägga ut | 2 | `scene_versions`, spärrar, läsningar, `filer`, rätter | `grund/publicering`, skrivdörrar för scen, bord, bakgrund; `provaScen`; `ytor/studio` |
| 6.2 Skrivbar karta | 2 | Schematabeller med `choice`, `frequency`, `steerable`; `Rorelse` | F14, `rorelsescheman`-logik, lucka 2 |
| 6.3 Samtycke, radering, ta emot docka | 2 | Persontabeller, uppladdning, `kontrolleraLeder` | `innehall/personer`, `dockor`, raderingsdörr, lucka 7 |
| 6.4 Jobb | 1 | `jobs`, `latt-bord.ts`, `harled.ts` | `grund/jobb`, workerns start, bakning, lätt docka, luckor 1 och 3 |
| 6.5 Tagning och grön film | 2 | Filmtabellerna | `innehall/filmklipp`, filmspelare, lucka 4 |
| 6.6 Finlira | 1 | `Spar`, `rigg/figur` | Dockspelare, justeringslogik (inget finns) |
| 6.7 Skapa dealer | 1 | Persontabeller, uppladdning, köptabeller | Allt i 6.3 och 6.4, mätjobb |
| 6.8 Prov, ankarbilder, köp | 1 | `purchases`, `purchase_limits` | Allt ovan, lucka 4, ägarens ja med skattad kostnad per köp |
