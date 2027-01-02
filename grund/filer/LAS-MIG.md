# Filerna

Lagret för dockor, bilder, film och andra filer, registret över dem och tillstånden att ladda upp. En fil finns i lagret, och raden om den i `studio.assets`.

## Dörrarna

| Dörr | Släpper ut | För |
|---|---|---|
| `@scout/grund-filer` | `skapaPrivatLager`, `skapaPubliktLager`, `aterprova`, `registreraFil`, `lasFil`, `nyastePrivata`, uppladdningens steg, `sistaTillstand`, raderingens steg, `FilFel`, typerna och allt i `./format` | Servern |
| `@scout/grund-filer/format` | `SLAG`, `FILTYPER`, `STORSTA_FIL`, `filsokvag`, `lasFilsokvag`, `provaFilpost`, `sammaFiltyp`, `publikAdress`, `UPPLADDNINGSADRESS`. Ren kod | Alla, också webbläsaren |
| `@scout/grund-filer/lokal` | `skapaLokalKlient`, en filklient som lagrar i en mapp på den egna datorn. Kastar i `production` | Lokal körning och prov |
| `@scout/grund-filer/blob` | `skapaPrivatKlient` och `skapaPublikKlient`, filklienterna mot leverantören i molnet. `skapaUtfardare` och `beskrivUppladdning`, nyckeln som webbläsaren laddar upp en fil med och hur den skickas. Bara den här dörren laddar paketet `@vercel/blob` | Tjänsterna i molnet, aldrig webbläsaren |
| `@scout/grund-filer/bildform` | `lasBildform` och `STORSTA_SIDA`: en stillbilds slag och mått, lästa ur innehållet. Ren kod | Alla, också webbläsaren |
| `@scout/grund-filer/pekare` | `lasFilerForPekare`: låser filernas rader innan en ny rad pekar på dem. `lasScenensFiler`: låser filerna i en ny låst scen | `lagring.ts` i `innehall/*`, bara på servern |

`nyastePrivata(db, antal)` ger de senast registrerade filerna i det privata lagret, nyast först och högst 20, utan dem som är begärda bort. Av filer som registrerades i samma transaktion kommer bara en med. Den läser bara registret, och finns för att en tjänst vid start ska kunna pröva att lagret är det som registret pekar på.

Jobben och kommandona sparar raden före filen, så efter ett avbrott kan en rad sakna sin fil. Ett 404 på en enskild rad visar därför inte att lagret är fel. I ett litet register kan till och med varje rad vara ett avbrutet försök, så den som nekar när alla svarar 404 behöver en väg vidare.

## En bakgrund hör aldrig till ett bolag

- En bakgrund är en fil och en rad. Samma bild kan ligga i hur många scener som helst utan att kopieras.
- Bakgrunden väljs på ett ställe: i scenen.
- Det enda som kopplar något här till ett bolag är att scenen tilldelas bolaget. Det gör `grund/publicering`.

## Sökvägen

`<slag>/<id>/<sha256>.<filslut>`, där `id` är filens id i registret. Inget annat ryms i den, så varken bolag, person eller dealer syns. Slaget `rigg` ligger i repot och har ingen sökväg här.

En ny filtyp är en rad i `FILTYPER`. SVG läggs aldrig till, eftersom den kan bära skript.

## Ladda upp

Fem steg, med korta transaktioner. Filen läses mellan dem, eftersom det kan ta minuter.

```ts
// 1. Raden sparas innan leverantören ger en nyckel.
const rad = await transaktion(pool, (tx) => bestallTillstand(tx, { slag, personId, sha256, bytes, contentType, skapadAv, nu }));
// 2. Efter commit. adress, metod och huvuden går till webbläsaren, som skickar filen som kropp och inget annat.
const { token } = await hamtaNyckel(skapaUtfardare(() => privatNyckel), rad);
const { adress, metod, huvuden } = beskrivUppladdning({ path: rad.path, contentType: rad.contentType, nyckel: token });

// 3. När filen är uppe. nu är klockslaget då det här anropet kom in, samma i steg 3 och 5.
const sparad = await lasTillstand(pool, { tillstandId, skapadAv, nu });
// 4. Läser hela filen och räknar avtrycket, utan transaktion.
const prov = await provaUppladdning(lager, sparad);
// 5. Låser tillståndet, jämför med provet och registrerar filen.
const fil = await transaktion(pool, (tx) => slutforUppladdning(tx, { tillstandId, skapadAv, prov, nu }));
```

- Ett tillstånd gäller i 15 minuter, för en enda sökväg i det privata lagret. Dess id blir filens id.
- Slutanropet går att göra om. Det ger samma fil.
- En borttagen fil kommer aldrig tillbaka: både `registreraFil` och ett omförsök av slutanropet ger då `saknas`.
- Raderna i `studio.upload_permits` stryks aldrig av en tjänst. Raderingen väntar tills ingen nyckel längre kan lägga upp filen.

## Bildens form

- `lasBildform(bytes)` ger slag och mått för en hel PNG, WebP eller JPEG, vanlig eller progressiv. Allt annat ger `null`: SVG, en rörlig bild, en avkortad fil, byte efter bildens slut och en sida över 4 096 punkter.
- Filnamnet och den uppgivna typen räknas aldrig. Jämför svarets `contentType` med det som filen sägs vara.
- Den prövar hur filen är uppbyggd men avkodar den inte. Den som tar emot en bild från någon annan avkodar den också.
- En del telefoner lägger en liten bild till efter den första. En sådan JPEG nekas, och får sparas om först.

## Peka på en fil

Den som skriver en rad med ett filid anropar `lasFilerForPekare(tx, [{ id, slag }])` först, i samma transaktion.

- Raderna låses med `FOR SHARE` i id-ordning. `begarRadering` låser samma rad och väntar tills den nya raden är sparad. Två som sparar väntar inte på varandra.
- En okänd eller raderad fil, och en fil av fel slag, ger `saknas`. En läsande transaktion ger `ogiltigt`.

Den som låser en scen anropar dessutom `lasScenensFiler(tx, { sceneId, version })` när scenversionen är skriven, i samma transaktion, och prövar sedan att scenen har alla sina filer. `frysStillbild` i `innehall/scener` gör det, och varje ny väg som låser en scen ska göra det. Bakgrunden, bordet och rörelserna kan ha registrerats långt tidigare, så deras rader är inte låsta än. En fil som just begärs bort ger `saknas`. Var den redan begärd hoppas den över, och då är det prövningen efteråt som fäller scenen.

## Ta bort en fil

Det går inte att ångra. Varje steg är sparat innan nästa börjar, och vart och ett går att göra om.

```ts
// 0. Pröva först att kontot får ta bort varje fil i ids. Det gör ingen annan.
// 1. Rollen studio, sist i transaktionen. Nekar om någon låst scen pekar på filen, utom versionerna i friaVersioner.
await transaktion(pool, (tx) => begarRadering(tx, { ids }));

// Städningen, som rollen studio eller dealerworker. nu är klockslaget då rundan började.
for (const fil of await kvarAttRadera(pool)) {
  if (fil.vantarTill && fil.vantarTill > nu) continue;
  // 2. Utan transaktion. Fel lager ger ogiltigt.
  await (fil.store === 'public' ? publikt : privat).taBort(fil);
  // 3. Svaret false betyder att någon annan hann före.
  await transaktion(pool, (tx) => markeraRaderad(tx, fil.id, nu));
}
```

- **Steg 2 och 3 görs av städningen i [dealerworkern](../../tjanster/dealerworker/LAS-MIG.md#städningen),** en gång per dygn, tillsammans med de föräldralösa filerna. Den som begär bort en fil gör inget mer.
- **Används** betyder att en låst scenversion pekar på filen, hos vilket bolag som helst, också i en gammal version och i en återkallad eller pensionerad scen. Svaret kommer ur vyn `studio.locked_scene_assets` (databasfil `066`), som bara rollen `studio` läser.
- **Fria versioner.** `begarRadering(tx, { ids, friaVersioner })` tar emot låsta scenversioner som får mista filen, som `{ sceneId, sceneVersion }`. Pekar en enda låst version utanför listan på någon av filerna blir svaret `anvands`. Utan listan nekar varje låst version, och så gör raderingen av en dealer. Fel form ger `ogiltigt`.
- **Listan prövas inte här.** Den som anropar har i samma transaktion läst med `lasAnvandning` i [grund/publicering](../publicering/LAS-MIG.md) att inget spel och inget bord har versionerna, och sett att inget bolag kan välja dem. En låst version ändras aldrig: den pekar kvar på filen, som är borta.
- Ett utkast räknas inte, inte heller en bakgrund som ingen låst scen har eller en rörelse eller ett klipp som är bortvalt. Underlag, som dockans original, räknas inte för sin egen skull.
- **En fil som är både underlag och del av en låst scen används.** Sök aldrig i `studio.scene_files` efter det: den säger vad en spelare får se, och döljer en sådan fil. Återanvänd ändå aldrig en scens fil som underlag, för då försvinner den ur scenen. Behövs den läggs den in som en egen fil.
- Är en fil i anropet använd nekas hela anropet med `anvands`, och ingen fil får en tid. En okänd fil ger `saknas` och en fil i repot `ogiltigt`.
- **Ordningen i `begarRadering` är lås, sök, sätt tiden.** Sökningen är en egen fråga efter låset, annars syns inte det som sparades under väntan.
- Vänta alltid ut `vantarTill` innan filen tas bort i steg 2. Så länge tillståndet gäller kan samma nyckel lägga upp filen igen, och `markeraRaderad` nekar med `anvands`.
- **Ingen funktion här prövar vems filen är.** `begarRadering` prövar bara att filen inte används, och tar vilka id:n som helst. Den som anropar prövar kontots rätt till varje fil först. `taBort` prövar varken behörighet eller användning.
- `taBort` tar raden, inte bara sökvägen. Hör filens `store` till det andra lagret blir det `ogiltigt` utan anrop. Annars hade fel lager svarat att filen är borta, fast den ligger kvar.
- Bara rollen `studio` kan begära bort enskilda filer. `dealerworker` nekas (42501), eftersom den inte får läsa `studio.locked_scene_assets`. Den tar bort och markerar det som redan är begärt, och begär själv bara när en hel person raderas.
- `taBort` tömmer bara den egna processens cache. En kopia som en annan process har laddat ned ligger kvar på dess disk tills den rensas. Den lämnas inte ut, eftersom `lasFil` nekar filen.
- Raden i `studio.assets` stryks aldrig. Den är beviset på att filen är borta, och hindrar att den kommer tillbaka.
- `kvarAttRadera(db, { personId })` ger allt som är begärt och hör till personen, också dealerns publika filer, som aldrig kan bära ett märke. En tom lista är ändå inget bevis för att filerna är borta: en fil som ingen har begärt syns inte. Beviset ger `studio.erase_person`.
- `sistaTillstandForPerson` säger när ingen ny fil med personens märke kan komma upp.

### En persons filer

Vilka filer som hör till en person säger vyn `studio.person_files`: de som bär märket, underlaget, samtyckets dokument och allt som hör till personens dealrar. De här två kör `innehall/personer`, i sin egen transaktion och efter låsen på personen och dealrarna.

| Funktion | Roll | Gör |
|---|---|---|
| `begarPersonensRadering(tx, { personId })` | `dealerworker` | Begär bort allt på en gång, **också filer i låsta scener**: raderingen går före. Personen ska vara `erasing`, annars `ogiltigt`. En person utan filer ger 0 |
| `markeraDealerfiler(tx, { dealerIds, personId })` | `studio` | Märker dealrarnas privata filer som saknar person. Anropas efter att dealrarna har fått personen, i samma transaktion |

- Båda svarar med antalet ändrade filer, och en gång till ger 0.
- En fil som bara är en scens stillbild lämnas omärkt av `markeraDealerfiler`. Raderingen hittar den ändå, genom dealern.
- Stämmer märkningen inte med dealerns person nekar databasen med `file_person_follows_dealer`, ibland först vid commit. Då sparas inget.

### Föräldralösa filer

En föräldralös fil är en uppladdning som aldrig fick en rad i registret och vars tillstånd har gått ut. En fil som har en rad är aldrig föräldralös, inte ens när inget innehåll pekar på den.

`foraldralosa(db, { fore })` listar dem, och `skrivGravsten` ger var och en en rad som är begärd bort från början. Sedan går den genom samma steg som andra. Ge marginal i `fore`, till exempel ett dygn: ett slutanrop som kom in i tid kan fortfarande läsa filen, och får `saknas` om gravstenen hinner före.

### Låset

Raden hör till låstabellen i [nystart/etapp-4/dorrar.md](../../nystart/etapp-4/dorrar.md), avsnitt 3.3.

| Lås | Hur | Tas av |
|---|---|---|
| Filernas rader i `studio.assets`, i id-ordning. Efter bolag, person och dealer | Radlås: `FOR SHARE` av den som sparar en pekare eller låser en scen, `FOR UPDATE` av den som begär bort | `lasFilerForPekare`, `lasScenensFiler`, `begarRadering`, `begarPersonensRadering`, `markeraDealerfiler` |

- **Hela ordningen när ett klipp raderas:** bolagen i id-ordning, personen, dealern, filernas rader i id-ordning och sist kontot, som `lasAnvandning` låser. `begarRadering` kommer efter det och låser bara rader som anroparen redan håller.
- Den som begär bort gör det sist i sin transaktion. `markeraRaderad` tar `FOR UPDATE` på en enda rad.
- `lasScenensFiler` kommer efter `lasFilerForPekare`, så den som låser en scen tar sina rader i två omgångar. Möter den en begäran om flera av scenens filer kan de fastna i varandra. Databasen avbryter då en av dem (`40P01`, som blir `konflikt`), inget blir halvt gjort, och anropet går att göra om.

## Publika filer

Andra kan spara en kopia av en publik fil. För slagen `dockor`, `rorelser`, `scener` och `filmklipp` ber `spara` därför leverantören om en livslängd på en timme. Vet den som sparar att dealern saknar person skickas `{ dealerUtanPerson: true }`, och då gäller leverantörens förval, som för andra slag.

## Felen

Varje fel är ett `FilFel` med en fast kod och en status, se `fel.ts`. `lamnaUt` kastar aldrig: felet blir ett svar med `{"kod": "…"}`. Koderna `fel_metod` (405) och `fel_intervall` (416) finns bara där.

`provaMetadata` svarar med en status, men kastar när posten är ogiltig eller den som frågade gav upp.

## Lagret inuti

| Fil | Gör |
|---|---|
| `lager.ts` | Sparar, och läser en fil hos leverantören medan byte och avtryck räknas |
| `cache.ts` | Nedladdade filer på disk, högst 400 MB. En fil som används rensas aldrig |
| `utlamning.ts` | Svaret: delar av filen, 304, CSP med sandbox, och bilaga för allt utom bild, film och GLB |
| `leverantor.ts` | Tidsgränserna, prövningen av leverantörens svar och felens diagnos |
| `blob.ts` | Översätter `BlobKlient` till `@vercel/blob` och gör webbläsarens nyckel. Prövar sökvägen, lagret och nyckeln före varje anrop |

- En fil som inte ryms i cachen läses tillbaka utan att skrivas på disk när den sparas. `lamnaUt` och `medProvadFil` skriver alltid filen på disk, så en stor fil kräver en tjänst med egen disk.
- Lokalt räcker `{ klient: async () => skapaLokalKlient(mapp), nyckel: () => 'lokal' }`. Nyckeln får inte vara tom.

### Lagret i molnet

Studion är inkopplad, se *Lagret* i [studion](../../ytor/studio/LAS-MIG.md), och [dealerworkern](../../tjanster/dealerworker/LAS-MIG.md#molnets-lager) likaså. En tjänst skapar lagren så här, med en nyckel per lager ur sin egen miljö:

```ts
const privat = skapaPrivatLager({ klient: async () => skapaPrivatKlient(), nyckel: () => privatNyckel });
const publikt = skapaPubliktLager({ klient: async () => skapaPublikKlient(), nyckel: () => publikNyckel });
```

- När en fil sparas eller läses sitter åtkomsten i funktionen. Den privata klienten ber alltid om privat åtkomst och den publika alltid om publik. Ber anroparen om det andra lagret blir det `nekad`, utan anrop.
- **När en fil prövas eller tas bort avgör bara nyckeln vilket lager det gäller.** Leverantörens `head` och `del` har ingen åtkomst att ange. Med det andra lagrets nyckel svarar `taBort` att filen är borta fast den ligger kvar, och `markeraRaderad` skriver det för alltid. En tjänst som tar bort filer ska därför vid varje start spara, läsa och ta bort en påhittad fil i varje lager, innan städningen och `radera-person` slås på. Inkopplingen bygger det, med ett prov där nycklarna är förväxlade.
- Använd klienten bara genom lagren. Ett fel direkt ur klienten bär paketets text och ibland en adress, så det loggas aldrig. Lagren gör om det till ett `FilFel`, och `vidFel` får en diagnos utan text.
- **Webbläsarens nyckel** gäller en sökväg, en innehållstyp, högst så många byte och till `gallerTill`. Den skriver aldrig över och lägger aldrig till i namnet. `skapaUtfardare` tar det privata lagrets nyckel, och det finns ingen för det publika: dit laddar webbläsaren aldrig upp.
- Två villkor ryms inte i den. **Exakt antal byte:** `provaUppladdning` läser hela filen och jämför storlek och avtryck innan den registreras. **Privat åtkomst:** den står i ett huvud som webbläsaren skickar. En fil som hamnar publikt registreras aldrig, för servern läser bara från den privata värden.
- Är lagrens nycklar förväxlade hamnar uppladdade filer i fel lager. Startprovet ovan ska därför gå igenom innan en tjänst ger ut en enda nyckel.
- Webbläsaren skickar till `UPPLADDNINGSADRESS`, inte till lagrets egen värd. Sidans säkerhetsregel (`connect-src`) måste släppa fram den, annars stoppas varje uppladdning.
- En publik fil kan ligga kvar hos andra efter `taBort`, tills livslängden har gått ut.
- Paketet gör själv om ett anrop som leverantören inte kunde svara på, men aldrig en läsning av filen. En hel fil skickas då igen, en ström aldrig.
- **Ett fel ur `spara` säger inte om filen sparades.** Tappas svaret, eller kommer avbrottet eller tidsgränsen när filen redan ligger hos leverantören, blir det `lagring` eller `avbruten` och filen ligger kvar. Den går då inte att spara igen på samma id. Den som sparar en privat fil från en tjänst skriver därför en rad med sökvägen före `spara`, som uppladdningen gör med sitt tillstånd. Annars hittar varken städningen eller raderingen av en person filen.
- Paketet läser själv `BLOB_READ_WRITE_TOKEN`, `VERCEL_BLOB_API_URL`, `VERCEL_BLOB_RETRIES` och `DEBUG` ur miljön. **De två första sätts aldrig i en tjänst:** den första är en nyckel som paketet tar till på egen hand, och den andra skickar nyckeln och filerna till en annan värd. Samma sak gör `NEXT_PUBLIC_VERCEL_BLOB_API_URL`.

## Det mappen aldrig gör

- Lägger aldrig en persons fil i det publika lagret. Det stoppas före anropet till leverantören, i `registreraFil` och av spärren `assets_person_private`.
- Anropar aldrig leverantören inne i en transaktion.
- Tar aldrig bort en fil som en låst scen pekar på, inte heller när filen också är underlag. Undantagen är raderingen av en person, och versionerna i `friaVersioner`.
- Tar aldrig emot eller lämnar ut SVG.
- Prövar aldrig behörighet vid radering. Den som anropar `begarRadering` gör det först, för varje fil.
- Prövar aldrig behörighet vid utlämning. Den som anropar gör det först och läser posten ur registret, aldrig ur adressen.
- Skriver aldrig ett bolag i en sökväg eller en rad.
- Läser aldrig miljön, utom i `lokal.ts`. Nyckel, värd och cachens storlek skickas in av tjänsten.

## Prov

`node prov/databas/kor.ts grund/filer` kör allt. Proven av lagret behöver ingen databas och går att köra en fil i taget med `node --test`.
