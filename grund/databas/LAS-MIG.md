# Databasen

Grundschemat, rollerna, installationen och transaktionen. Allt som når PostgreSQL går genom den här mappen.

## Dörrarna

| Dörr | Släpper ut | För |
|---|---|---|
| `@scout/grund-databas` | `skapaPool`, `transaktion`, `pagar`, `skapaPooltryck`, `RADTOLKAR`, `SakertFel`, `Lagringsfel`, `saktDatabasfel`, `kravLasbevis`, kanonisk JSON och hash, lösenordets hash, `kravSchema` med summorna `SUMMOR`, `kravRoll`, `databasensTid`, `databasensNamn` och typerna, bland dem `Tx` och `Las` | Tjänsterna och de andra mapparna |
| `@scout/grund-databas/installera` | `lasSchemafiler`, `planera`, `installera`, `skapaForstaScoutkonto`, `Installationsfel` | Kommandot, utrullningen och proven |
| `@scout/grund-databas/roller` | `MATRIS`, `FUNKTIONER`, `MED_AGARENS_RATT`, `ROLLER`, `jamforRattigheter`, `lasRollfil`, `scramVerifierare` | Installationen och proven |
| `@scout/grund-databas/utfarda` | `utfardaLasbevis` | Bara `grund/konton`, `grund/bolag` och prov |

De tre sista dörrarna är bara för dem som står i tabellen. Regeln `dorrar` i [granser.json](../../granser.json) ska vakta det och läggs in i steg 3. Till dess fäller ingen kontroll en import från fel mapp.

## Schemat

- En fil per version i `schema/`: `NNN-namn.sql`. Ledaren delar ut numren, och luckor är tillåtna. Nummer från 900 hör till proven.

| Steg i etapp 4 | Nummer |
|---|---|
| 1 | 001–009 |
| 3 | 010–019 |
| 4 | 020–029 |
| 5 | 030–039 |
| 6 | 040–049 |
| 7 | Inga. 050–059 är lediga |
| Etapp 5, scenytan | 060 |
| Etapp 6, beställningen | 061 |
| Etapp 6, personen | 062 |
| Etapp 6, en justerad rörelse | 063 |
| Etapp 6, klippval | 064 |
| Etapp 6, ankarbilder | 065 |
| Etapp 6, raderingens spärr | 066 |
| Etapp 6, dealerns filslag | 067 |
| Etapp 6, raderingens spel | 068 |
| Etapp 6, tagningar | 069 |
| Etapp 6, dockbyggen | 070 |
| Etapp 6, raderingens utkast | 071 |
| Etapp 6, scenens senaste sparning | 072 |
| Etapp 6, biblioteket | 073 |
| Etapp 6, bibliotekets namn | 074 |
| Etapp 7, bordets senaste insats | 075 |
| Etapp 6, glömskans kö | 076 |
| Etapp 6, källhanden | 077 |

- Belopp är hela ören i `bigint` och kommer ut som `number`. Går talet inte att återge exakt blir det ett fel.
- En fil skriver schemat framför varje namn, eftersom sökvägen bara är `pg_catalog`. Den har ingen egen `BEGIN` eller `COMMIT`, och en funktion skrivs med `$$`, inte med `BEGIN ATOMIC`.
- En spärr nekar med `23514` och regelns namn, som blir `Lagringsfel.regel`. Spärrarna kör med anroparens rätt, så varje roll som skriver behöver läsrätt på det spärren läser.
- Det en scenversion pekar på är fast, också mot nya rader (`003` och `060`). En rad till i `studio.motion_schedule_items`, `studio.motion_bakes` eller `studio.film_dealer_clips` nekas när en scenversion pekar på versionen. Fler rörelser, varianter eller filmklipp skrivs som en ny version av schemat, bakningen eller filmdealern, och en ny scenversion.
- De raderna, filmklippen och scenversionen skrivs i READ COMMITTED, som `transaktion()` gör. I en ögonblicksbild (REPEATABLE READ, SERIALIZABLE) nekas de alltid med `scene_lock_read_committed`, eftersom den inte ser det som sparades efter att den togs.
- Spärrarna tar transaktionslås: klass 5 är rörelseschemats version, klass 6 bakningens och klass 7 filmdealerns. Scenversionen tar dem i den ordningen, och bara för det som scenen har. Klass 9 är en fil. Den tas av ett nytt filmklipp, och av den som knyter en fil till en dealer eller en person (`062`). Klass 8 är kontots, i `grund/konton`. Klass 10 är en person och klass 11 en dealer (`062`). Klass 1 till 4 står i [dörrarna](../../nystart/etapp-4/dorrar.md), avsnitt 3.3.
- En transaktion skriver i låsens ordning: schemats rader, bakningar, filmklippen, filmdealerns rader, sist scenversionen. I en annan ordning kan två transaktioner vänta på varandra. Databasen fäller då den ena med `40P01`, och den försöks om.
- En scen är en docka, en film eller en stillbild (`scene_versions_one_dealer`). Bara en docka kräver en bakning. En stillbild har varken dealer, bakning eller schema.
- En dockversion hör till en dealer av slaget docka, och en filmdealers version till slaget film. Klippen i en version har versionens kamera och bordsform (`film_clip_fits_version`).
- Webben får läsa klippens, tillbehörens och rörelsernas rader också när ingen låst scen använder dem. Den som visar något för en spelare går från scenversionen till raderna, aldrig tvärtom.
- Spärrarna gör innehållet fast, de prövar det inte. Den som låser en scen läser innehållet efter att scenversionen är skriven, i samma transaktion, och rullar tillbaka om något saknas.
- Löftet gäller raderna, inte filerna de pekar på. En fil faller fortfarande ur `studio.scene_files` när den begärs bort eller görs till underlag. Tagningen, referensen och bearbetningen bakom ett filmklipp är underlag. Databasen nekar en fil som är både underlag och något klipps film eller kortspår (`film_clip_files_apart`), också en tagnings filer innan något klipp är kapat (`069`), men inte att en stillbild eller en bakgrund görs till underlag.
- `studio.locked_scene_assets` (`066`) har alla filer som låsta scener pekar på, också dem som `studio.scene_files` döljer. Raderingen söker i den, så en fil som har blivit underlag går ändå inte att begära bort. Får `scene_files` en ny del ska den vyn få samma.
- En beställning är fast (`061`). Bara `note` går att ändra, så att raderingen av en person kan tömma den. Numret kan ha luckor. Samma `request_key` ger aldrig två rader: den som köar skriver `ON CONFLICT` och läser den första.
- Två jobb av samma slag med samma `target_key` är aldrig köade eller igång samtidigt (`jobs_active_target`). Ett jobb utan mål prövas inte.
- `studio.job_workdirs` har en rad per jobb och arbetare. Tar samma arbetare om jobbet töms `cleared_at` igen, och `opened_at` är kvar som första gången.
- Ett köp har alltid en dealer. När köpet skrivs ska det ha dealerns person, också när den saknas (`purchase_person_follows_dealer`), och samma dealer och person som jobbet (`purchase_follows_job`). Ett jobb ur en beställning ska ha dealerns person när det skrivs (`job_person_follows_dealer`). Spärrarna låser dealerns rad med `FOR SHARE`, så rollen som lägger in raden behöver UPDATE på en kolumn där.
- Får dealern sin person efteråt står köpet och jobbet kvar utan. Den som söker en persons köp går därför också genom `purchases.dealer_id`, och den som söker jobben genom beställningens dealer.
- **Personen låses före dealern**, båda med `hashtext(id::text)` och id:t i gemener, och bolagen (klass 1) före dem. Den som sparar något om dem tar låsen delat, och spärrarna gör det av sig själva. En ändring av `persons.status` eller `dealers.person_id` tar sitt lås ensamt. Spärren tar dem först när raden skrivs. En transaktion som skriver flera saker tar dem därför själv allra först, annars kan två vänta på varandra (`40P01`).
- Nya rader gäller bara en aktiv person, radens egen eller dealerns (`only_active_person`). Undantagen är jobbet `radera-person` och en fil som är begärd bort från början.
- Ett jobb prövas också genom målet (`target_only_active_person`, `068`): varje id mellan `/` och `:` som är en person eller en dealer. Då nekas ett jobb som bara har dealern i målet, med samma regel. Undantagen är `radera-person` och `red-ut-kop`: ett oklart köp måste gå att reda ut under raderingen. Ett mål utan ett sådant id prövas inte.
- Beställningen har dealerns person (`order_person_follows_dealer`), och det har också en privat fil som en dealers rad pekar på (`file_person_follows_dealer`). En publik fil bär aldrig ett märke, och en fil i paketets rörelser delas av alla.
- **En fil hör till högst en person** (`file_has_one_person`), också en publik: genom märket, underlaget, samtycket eller dealern, med scenens stillbild. Byter en scen till en annan persons dealer behöver den en ny stillbild. En fil i paketets rörelser hör aldrig till någon.
- Det som är gjort ur en persons rörelse, alltså en bakning, ett klipp eller en ny rörelse, hör till en dealer med samma person (`motion_copy_follows_dealer`). En kopia av en dealers rörelse och en justerad rörelse har alltid en dealer.
- **Knytningen är hel vid commit.** En fil som är en persons, genom märket, underlaget eller samtycket, och varje dealer som den hör till får sin person i samma transaktion, i valfri ordning. Annars tar raderingen filen och lämnar dealerns namn och publika filer. En dealer vars rörelser eller filer andra dealrar använder knyts efter dem, eller i samma transaktion.
- En ny rad hos en dealer utan person får ingen fil som redan är en persons, och personens dealer ingen fil som är en del av en dealer utan person. Dealern knyts först.
- Undantaget är scenens stillbild. En dealer utan person får visa en bild som hör till en annan dealers person, men aldrig någons underlag eller samtycke. Raderingen tömmer då scenen, och dealern är orörd.
- En tom `person_id` går att fylla på en dealer och en fil, men aldrig att byta eller tömma (`dealer_person_is_final`, `asset_person_is_final`).
- I en ögonblicksbild nekas allt som prövar en person eller en dealer, med `scene_lock_read_committed`.
- `studio.dealer_files` har allt som hör till en dealer, och `studio.person_files` allt som ska bort med en person. Där finns också filer som redan är borta: läs `deleted_at` i `studio.assets`. Det delade är aldrig med: repots filer, rigg, bord, tillbehör, bakgrunder och paketets rörelser. En rörelse utan `dealer_id` är paketets.
- En dealer pekar aldrig på en delad fil (`dealer_file_kind`, `067`): en fil i repot, eller en av slaget rigg, bord eller bakgrunder. Vyn väljer bort dem, så raderingen hade svarat klart med filen kvar. Villkoret är detsamma som i `studio.dealer_files`, så ändras det ena ändras det andra. Scenens stillbild är undantagen med flit: är den en delad fil ligger den kvar.
- **En persons dealer har aldrig en fil i paketets rörelser** (`file_has_one_person`, `067`), av samma skäl: vyn väljer bort den. Det nekas när raden skrivs, och när dealern får sin person. En dealer utan person får ha en sådan fil, men går då inte att knyta. Spärren litar på låsen ur `062`, så utlösarens namn ska sorteras efter dess.
- `studio.erase_person` avslutar raderingen av en person, och bara `dealerworker` får köra den. Första anropet pausar spelen. Är en fil, ett tillstånd, ett köp, ett jobb eller en arbetares mapp kvar svarar den med antalen och tömmer inget. Den kastar `40001` när ett nytt bolag har kommit till: ta om hela transaktionen. Jobbet ska pågå, så `klart` i `grund/jobb` anropas efter den i samma transaktion, inte före.
- **Varje spel på en av personens scener byter namn och adress**, hos alla bolag, också ett pausat och ett borttaget. Det gäller alla versioner av en scen som har visat personen, också en senare med en annan dealer: ett nytt spel får scenens namn som förslag, och scenen heter ofta som personen. Där jämförs namnen aldrig, och det jobbet bär läses inte. Ett spel som läggs ut efter beställningen byts också. Spelets versioner är orörda.
- **Nämner bara scenens utkast dealern har spelet aldrig visat personen** (`071`). Då byts det bara när ett ord ur personens eller en av dealrarnas namn står i spelets namn, i en adress eller i journalen. Annars fungerar spelarnas länk som förut.
- De gamla adresserna raderas, också de reserverade. De blir lediga och spärras inte: ett bolag kan skriva in samma adress för hand igen. En spärr hade krävt att adressen, eller ett avtryck som går att gissa, sparades.
- `erase_person` låser varje bolag som har fått en av scenerna, också utan ett sparat spel. Den som lägger ut en stillbild håller bara bolagets lås, så annars hade spelet missats. Raden i `publish.operator_scenes` får därför aldrig raderas, bara återkallas.
- `studio.person_scenes` (`068`) är scenversionerna som visar en person, och ingen roll läser den. `studio.person_games` är spelen som byts, och `shown_now` är de som visar personen nu och pausas. Vyn bär alla bolags spelnamn, så bara `studio` läser den. Ett bolag får aldrig se svaret. Raderingen läser samma vy, så rutan och raderingen säger samma sak.
- Raderna ligger kvar efter en radering, med neutrala namn. **Scenens senaste låsta version avgör** (`071`): visar den personen töms och pensioneras scenen. Det gör också en scen utan låst version vars utkast nämner dealern.
- Visar den låsta versionen någon annan ligger scenen kvar, med sitt läge och sina tilldelningar, och bolagen kan fortfarande välja den. Nämner utkastet dealern töms hela utkastet, och ett tomt utkast är den låsta versionen. `label` är kvar, utom när ett ord ur personens eller en av dealrarnas namn står i den.
- **Så jämförs ett namn:** utan hänsyn till stora bokstäver och skiljetecken. Ett ord på minst tre tecken får inleda ett annat ord, så förnamnet hittas i *Förnamnets bord*. Ett på två tecken ska stå ensamt, med eller utan `s`. Ett vanligt ord i en dealers namn kan träffa fel, och kostar då bara ett namn.
- En scen som inte längre nämner personen kan ha gjort det förut. Den söks genom hela namnet, i `label` och i `namn` i utkastet. Står bara förnamnet där går den inte att skilja från andras scener och ligger kvar. En annan person med exakt samma namn får också sin scen omdöpt, men den är orörd i övrigt.
- En scen som har visat personen i en äldre version byter namn, och `namn` tas bort ur utkastet. Resten av utkastet är kvar om det inte nämner dealern.
- `studio.scenes.saved_at` (`072`) är när scenen senast sparades. En ny scen får tiden då den skrivs, och scenerna som fanns före filen har `created_at`. Databasen flyttar aldrig tiden själv: den som sparar skriver den, och bara `studio` får. Raderingen rör den inte.
- Det tömda är fast (`erased_is_final`): namnet på personen, dealern, rörelsen och scenen, anmärkningarna och dealerns läge. En tömd scen har `erased_at` och ändras aldrig.
- Tre fasta tabeller släpper sin fria text till raderingen: `description`, `mood` och `suffix` får bli tomma i `studio.film_dealer_clips` och `studio.motion_schedule_items` (`frozen_texts_are_fixed`, `064`), och `namn` och `adress` får tas bort ur journalens rader om ett spels namn och adress. Ingen roll har rätten.
- `studio.clip_cards` (`064`) är ägarens direktiv till ett klippkort, och `studio.clip_choices` är valet för ett klipp: en rörelses version eller ett filmklipp. Ett tomt mål är lika med ett annat tomt mål.
- Ett kort har högst ett förval (`clip_choices_one_default`), också bland vilande och tillbakadragna. Den som byter förval ändrar det gamla först.
- Ett raderat klippval är fast och bär ingen fri text. Den som raderar tömmer `description`, `mood` och `suffix` i samma ändring. Raden ligger kvar som minne av avtrycket.
- Texterna i korten, valen och dealerns eget schema töms av utlösaren `person_texts_erased` på `studio.persons`, när `erase_person` sätter läget `erased`. Den tömmer också `mood` och `suffix` i filmdealerns klipp, där `erase_person` själv tömmer `description`. Dealerns eget schema har dealerns id. Ett schema med ett annat id töms aldrig, och schemats `label` är fast: skriv aldrig ett namn där.
- En ny version eller rad i dealerns eget schema kräver en aktiv person, som korten och valen (`only_active_person`, genom `studio.schedule_only_active_person`).
- Ett klippval för en rörelse följer samma regel som en bakning (`motion_copy_follows_dealer`): rörelsen är paketets, eller hör till en dealer med samma person.
- `studio.film_anchor_images` (`065`) är bilder av en filmdealer i ett ankare, bredvid dockans ruta. Raden är fast utom granskningen: en ny bild är en ny rad, och koden avgör vilken som gäller. Bara dealerworkern lägger till, och bara studion granskar.
- Ankarbildens två filer ligger i det privata lagret (`film_anchor_images_private`). När raden skrivs bär de därför dealerns märke, eller inget om dealern saknar person.
- Tabellen har egna spärrar med samma regler som `067` (`dealer_file_kind`, `file_has_one_person`), eftersom `065` körs före `067` i en ny databas och efter den i en äldre. När dealern får sin person prövas ankarbilderna vid commit (`anchor_images_fit_person`).
- En tagning (`studio.film_takes`, `069`) är en hel film av en filmdealer. Raden är fast, utom borttagningen som fylls en gång (`film_take_removal_is_final`). En originalfilm är en enda tagning (`film_takes_original`), men flera får ha samma dockfilm: den som raderar en tagning prövar först att ingen annan använder den.
- Stillbilderna och snitten (`studio.film_take_stills`, `studio.film_take_cuts`) är helt fasta och bär tagningens dealer, eftersom spärrarna läser dealern ur raden. En stillbild kan visa ett ansikte. Nya snitt är en ny version, och nyckeln nekar den andra av två som sparar samma (`film_take_cuts_pkey`).
- Alla tagningens filer ligger i det privata lagret (`film_take_files_private`), och har spärrarna ur `062` och `067`. När dealern får sin person nekas en fil ur paketets rörelser av `shared_take_file_has_no_person`, med regeln `file_has_one_person`.
- Ett klipp ur en tagning säger `take_id`, `cut_version` och `cut_position`, alla tre eller ingen (`film_clips_cut_whole`). Nyckeln har dealern med, så det är aldrig en annan dealers tagning. Databasen prövar inte att klippets original är tagningens. Dealerworkern fyller dem när den sparar klippet, och ingen ändrar dem sedan.
- Ett dockbygge (`studio.doll_builds`, `070`) har dealerns person från starten, också när den saknas (`build_person_follows_dealer`). Ett bygge ur en persons underlag kräver en person. En dealer har högst ett öppet bygge (`doll_builds_one_open`), och ett stängt öppnas aldrig igen.
- Byggets filer (`studio.doll_build_files`) ligger i det privata lagret (`doll_build_files_private`) och har spärrarna ur `062` och `067`. Högst en fil är vald per slag och vy (`doll_build_files_one_chosen`). En fil till ett stängt bygge sparas: den kan vara betald, och utan rad hittar raderingen den inte.
- Inget i de två tabellerna är fri text: slag, vy och handprofil är koder. Skriv aldrig ett namn där. Raderna ligger därför kvar efter en radering, och filerna tas genom `studio.dealer_files`.
- En bakgrund som är en bild får sparas utan licens (`073`), men aldrig utan källa. Licensen fylls i en gång och byts eller töms aldrig (`background_licence_is_final`). Allt annat i raden är fast, och bara `studio` har rätten.
- En scenversion med en bild utan licens nekas (`scene_background_has_licence`), också för en film och en stillbild. En färg och studion behöver ingen.
- `created_by` på `studio.backgrounds` och `studio.table_designs` (`073`) säger vems raden är. Ifylld är en rad i biblioteket, tom är startinnehållet eller en rad som Lägg ut har räknat fram. Webben får läsa kolumnen, som resten av raden: skicka den aldrig till en webbläsare.
- **`erase_person` tvättar personens namn ur biblioteket** (`074`). Står personens eller en av dess dealrars hela namn i radens namn blir det `Raderad bakgrund` eller `Raderat bord`. Ur källan och licensen tas bara namnet bort och resten står kvar. Blir texten tom blir den `Raderad källa` eller `Raderad licens`. En licens som saknas är fortfarande tom.
- Tvätten når raderna med `created_by`, och en bordsrad utan `created_by` som är en kopia av ett eget bord: samma namn, form och färger. Den raden räknade Lägg ut fram. Startinnehållet rörs aldrig, och ingen rad tas bort.
- Namnet och texten sätts samman (NFC) innan de jämförs, så ett namn skrivet med lösa accenttecken hittas. En tvättad text sparas sammansatt. En text utan namnet skrivs aldrig om.
- **Ett annat namn som personens namn står i tas inte** (`studio.other_name_patterns`). Heter den raderade *Förnamn* och en annan person eller dealer *Förnamn Efternamn*, står det längre namnet kvar i texten och tas när den personen raderas. En raderad person skyddar inget, och en dealer utan person raderas aldrig, så dess namn står kvar. Är två namn lika, också med genitivens s, går de inte att skilja åt, och då tas namnet.
- **Känd gräns:** ett namn på ett enda ord som också är ett vanligt ord tas ur varje källa och licens där ordet står. Texten ändras då utan att någon har nämnt personen.
- Spärrarna på `studio.backgrounds` och `studio.table_designs` släpper bara precis den ändringen, bara medan en person har läget `erasing`, och **bara för den som kör med tabellägarens rätt**, som `erase_person`. De räknar själva om tvätten med `studio.person_name_patterns`, `studio.other_name_patterns` och `studio.library_row_without` och jämför hela raden. Allt annat nekas som förut, med samma namn (`append_only`, `background_licence_is_final`). Därför tvättar `erase_person` biblioteket innan dealrarna byter namn.
- `studio` fyller i licensen och får lägga in en person i läget `erasing`. Utan villkoret om ägarens rätt hade den kunnat ta ett ord ur en licens som finns genom att ge en person det namnet. Villkoret står i en egen yttre `IF`, så för en roll prövas de tre funktionerna aldrig, och **ingen roll får köra dem**.
- `studio.person_name_patterns` är den enda platsen där ordgränserna för ett namn står. `erase_person` och spärrarna läser den.
- **`erase_person` låser de två tabellerna före tvätten** (`SHARE ROW EXCLUSIVE`), till transaktionens slut. Den som just då skriver en rad där väntas in, för en osparad rad syns inte och hade burit namnet kvar. En ny skrivning väntar på raderingen. Läsningar och nya scenversioner går som vanligt.
- **Borden låses före bakgrunderna,** i samma ordning som Lägg ut och startinnehållet skriver dem. Det är ordningen som håller raderingen och den som lägger ut en scen utan personen isär: de delar inget annat lås. Den som skriver i båda tabellerna skriver bordet först, annars väntar den och raderingen på varandra (`40P01`). Den som dessutom tar bolagens, personernas eller dealrarnas lås tar dem före sin första rad i biblioteket, som Lägg ut gör. Den som kopierar en rads namn till en ny rad läser namnet igen efter sin skrivning, som `taBordet` i `innehall/scener`: raderingen kan ha bytt det under väntan.
- Ändras en annan persons eller dealers namn i samma ögonblick som tvätten räknas kan spärren räkna annorlunda än raderingen. Då faller anropet med `append_only` och inget är ändrat. Nästa försök går.
- **`074` körs före den första dörren som sparar en rad i biblioteket.** En radering som redan kör `071`:s funktion när filen går in blir klar utan tvätt, och då ska det inte finnas någon rad att tvätta.
- `publish.older_versions_in_use` säger vilka äldre spelversioner som ett bord eller en oavgjord runda använder. Bara `studio` kör den, och svaret är bara spel och version. Ett stilla bord räknas så länge det står kvar i sin gamla version. Det byter först när ett nytt insatsfönster öppnas.
- Beviset för radering hos leverantören skrivs en gång, på ett avslutat köp och aldrig med en tid före köpets slut. Tiden är när vi fick svaret.
- Ingen roll ändrar `studio.purchase_limits`. Studion har UPDATE på `revision` bara för att låsa raden. Kommandot som ändrar taket eller kontot höjer `revision` med ett, annars nekar `purchase_limit_revision`.
- Nycklarna mot `rounds` och `shoes`, `games.current_version`, `tables.open_round_id` och kopplingen mellan konto och spelare prövas vid commit.
- `source_hand` (`077`) på rörelser, schemats rader, filmklipp, klippkort och klippval är handen som en delning tar kortet från. **Tomt betyder handen närmast före**, och den skrivs aldrig ut: databasen nekar den (`…_source_hand_on_split`). Kolumnen räknas i `clip_cards_one_per_card` och `clip_choices_one_default`, så samma delning från två händer är två kort. Ankarbilderna (`065`) har den inte.
- `ledger_table_debits` (`075`) har ledgerns dragningar per bord, i ordning. Bokföringskontrollen läser bordets senaste insats ur det, med en rad.
- `play.forget_requests` (`076`) är kön med spelare som Sprites ska glömma. Raden bär spelarens avtryck hos Sprites och aldrig kontot, och den pekar inte på någon tabell: den som tas bort ska ändå bli glömd. Bara `spelserver` når den, och SQL:en står i `grund/spelbord/glomskeko.ts`.
- Ett index på en tabell i drift byggs i installationens transaktion, alltså utan `CONCURRENTLY`. Tabellen går att läsa men inte att skriva i medan det byggs. Filen sätter därför en kort `lock_timeout` före bygget, som `075`, så att den ger upp i stället för att hålla dem som skriver bakom sig i kön.
- En fil lämnar ingen trigger avstängd, ingen regel oprövad och inget index trasigt, annars sparas den inte. Byter den ut en spärr för pengar byts raden i `PENGASPARRAR` i `installera.ts`.
- Varje fil har sin kontrollsumma i `SUMMOR` i `schemakrav.ts`. Provet faller om en fil ändras, och säger vilken summa en ny fil ska ha.
- En körd fil ändras aldrig. Baslinjen, version 1, är fryst sedan etapp 7 och följer samma regel. En ändring blir en ny fil, och den som ändå skriver om en körd fil stoppas av installationen (`Ändrad fil`) och av tjänsterna (`kravSchema`).

## Lägga till en tabell

1. Skriv den i en ny fil med ett nummer ur stegets serie, och filens kontrollsumma i `SUMMOR`.
2. Skriv rättigheterna i `roller/03-rattigheter.sql` och samma sak i `roller/matris.ts`, under stegets rubrik. En tabell utan rad är stängd för alla. En vy som ingen roll läser får en tom rad i `matris.ts`, som `studio.person_scenes`.
3. Skriv ägaren och läsarna under `tabeller` i [granser.json](../../granser.json).
4. Har tabellen en spärr: lägg till den riktiga skrivningen i `prov/roller-nekas.test.ts`, som den roll som ska göra den.
5. Har tabellen en dealer och en fil: ersätt vyn `studio.dealer_files` med tabellen i, med texten ur den fil med högst nummer som skriver den, och ge den spärrarna `dealer_file_kind` och `shared_file_has_no_person` och en rad i `prov/filslag.test.ts`. Dealern behöver också en egen utlösare för tabellen när den får sin person, som i `069`, eftersom bara `067` skriver sina funktioner. En fil med lägre nummer än `067` körs före den i en ny databas och skriver egna funktioner i stället, som `065`. Pekar den på en person, en dealer eller en fil, eller bär fri text om en person: ersätt `studio.erase_person` om något ska tömmas, med texten ur den fil med högst nummer som skriver den, och skriv kolumnen i `prov/raderingslista.ts`. Fri text kan också tömmas av en utlösare på `studio.persons`, som i `064`. Då behöver funktionen inte ersättas.
6. En främmande nyckel utan index får en rad med ett skäl i `UTAN_INDEX` i `prov/schema-baslinje.test.ts`.

En ny funktion skriver sina roller i `03-rattigheter.sql` och i `FUNKTIONER` i `matris.ts`. Kör den med ägarens rätt får den också en rad i `MED_AGARENS_RATT` i `matris.ts`. Det är ett beslut som först står i målbilden.

## Installera

Adressen står i miljövariabeln `SCOUT_MIGRATOR_ADRESS`. Den är migrators direkta adress, aldrig en pooler: låset hör till anslutningen.

| Kommando | Gör |
|---|---|
| `node grund/databas/installera.ts` | Visar planen och skriver inget |
| `... --kor --vard <v> --databas <d> --roll migrator` | Kör filerna som saknas och lägger rättigheterna. Målet måste stämma exakt |
| `... --forsta-konto <namn> --visningsnamn <namn> --vard <v> --databas <d> --roll migrator` | Skapar det första Scout-kontot, en enda gång. Lösenordet, 8 till 256 tecken som för annan personal, skickas in genom ett rör |

- Slutkod 0 är klart, 1 är att något återstår och 2 är ett nej.
- Faller en fil är filerna före den sparade. Rätta filen och kör igen, så fortsätter körningen där.
- Kör från en ren utcheckning. `--kor` säger nej om något i mappen inte är committat.

## Ögonblicksbilden

Säger vad som finns i databasen, så att den går att jämföra med en annan eller med sig själv senare. Adressen är `SCOUT_MIGRATOR_ADRESS`, som för installationen.

| Kommando | Gör |
|---|---|
| `node grund/databas/ogonblicksbild.ts` | Visar bilden |
| `... --ut <fil>` | Sparar den också som JSON, i en ny fil. En fil som finns skrivs aldrig över |
| `... --jamfor <bilden före> <bilden efter>` | Skriver en rad per skillnad mellan två sparade bilder. Ansluter inte till någon databas |

- Bilden har de körda databasfilerna med summor, vilka av de sex rollerna som finns och får logga in, antalet rader och ett avtryck per tabell, och nummerserierna. Den har aldrig en rad ur en tabell.
- Avtrycket är sha256 över tabellens innehåll. Det visar att något är ändrat när antalet är detsamma, men aldrig vad.
- Allt läses i en skrivskyddad transaktion. En skrivning nekas av databasen (`25006`). Bara nummerserierna kan hinna vidare medan bilden tas.
- Pågår en installation, eller skrivs en tabell om medan bilden tas, blir svaret ett nej. PostgreSQL hade annars visat tabellen som tom. Ta bilden igen. En installation som startar under tiden väntar i högst 60 sekunder.
- Alla tabeller i de fem schemana är med, också en ny. Kör som `migrator`: en roll som inte får läsa allt får ett nej.
- Slutkod 0 är klart eller lika, 1 är att bilderna skiljer sig och 2 är ett nej.
- Spara filen utanför repot. Den säger hur många konton och spelare som finns.

## Säkerhetskopia och återställning

- Leverantören sparar 24 timmars historik, så en återställning når ett dygn bakåt. Driftregistret har ingen annan säkerhetskopia.
- En återställning görs som en gren ur databasen vid en tidpunkt. Databasen själv är orörd tills någon byter.
- Den provades 1 januari 2027. En gren vid en tidpunkt 13 minuter tidigare hade 65 tabeller, 23 körda databasfiler, fem roller och 16 avräkningar. Nuet hade 17, för en hand spelades emellan. Mer står i [driftregistret](../../nystart/drift.md), Neon.
- Längre historik är en inställning som kan kosta. Den är inte ändrad, och ägaren avgör den före riktiga spelare.

Så används ögonblicksbilden:

1. **Före:** ta en bild av databasen som den är, `--ut fore.json`.
2. Gör grenen vid den valda tidpunkten, sätt `SCOUT_MIGRATOR_ADRESS` till grenens direkta adress och ta en bild av den, `--ut gren.json`. Första raden på skärmen säger vilken värd det var. Filen säger det inte.
3. `--jamfor fore.json gren.json` säger vad som skiljer: det som har hänt efter tidpunkten och som återställningen tar bort. Tabeller som inte borde ha ändrats sedan dess ska inte stå där. Filerna och rollerna ska vara lika, om ingen databasfil kördes emellan.
4. Kör `node grund/databas/installera.ts` mot grenen. Den ska svara `Klar: ja`, annars stämmer inte filerna, spärrarna eller rättigheterna.
5. **Efter** bytet, innan tjänsterna skriver igen: ta en bild till och jämför med `gren.json`. Den ska svara `Bilderna är lika.`

Togs en bild vid själva tidpunkten ska grenen vara lik den. Annars finns inget att jämföra exakt med, så ta en bild före varje större ingrepp.

## Ny databas

1. Skapa en tom databas.
2. Kör `roller/01-roller.sql` och `roller/02-overlamning.sql` som rollen som skapade den.
3. Sätt lösenorden, se nedan.
4. Kör installationen som `migrator`.
5. Kör `roller/04-kontroll.sql` och jämför varje svar med det som filen säger är väntat.

- Skapa aldrig rollerna i molnets konsol. Där blir de medlemmar i en roll som läser allt, och `01` nekar en sådan roll.
- Ägare och `CONNECT` följer inte med en kopia av en databas. Kör `02` i varje kopia, men aldrig i två databaser i samma kluster samtidigt.

## Lösenord

- Skriv aldrig ett lösenord i klartext i en SQL-redigerare i webbläsaren: `pg_stat_statements` sparar satsen.
- Slumpa lösenordet lokalt, räkna om det med `scramVerifierare()` och skicka `ALTER ROLE <roll> PASSWORD '<verifieraren>'`.
- Nekar servern en verifierare: sätt det slumpade lösenordet från en lokal klient, töm statistiken och kontrollera att noll rader finns kvar.
- Lösenord sparas bara i lösenordshanteraren och i tjänstens hemligheter.

## Transaktionen

- `Tx` är en öppen transaktion, `Las` är allt som går att fråga: pool, klient eller transaktion. En funktion som skriver eller tar ett lås tar ett `Tx` och öppnar aldrig en egen.
- `tx.lage` säger hur transaktionen öppnades, `'skriv'` eller `'las'`. Nästlat arbete har det yttres läge, också när det bad om `'las'`.
- `transaktion()` inne i en pågående `transaktion()` på samma pool delar klient. Ett nästlat fel rullar tillbaka allt, också om det fångas.
- `pagar(pool)` säger om koden redan står i en öppen transaktion på den poolen. Den är sann också när transaktionen har fått ett fel och bara kan rullas tillbaka. Den frågar aldrig databasen och ändrar inget.
- En annan pool, ett lås som det yttre inte tog och skrivning inuti `'las'` fäller hela transaktionen.
- Använd alltid `tx` i arbetet. `pool.query()` går på en annan anslutning, utanför transaktionen.
- Ett fel i `tx.query()` fäller allt, också om det fångas. Ett nekat steg i koden kan tas tillbaka med `SAVEPOINT` och `ROLLBACK TO` genom `tx`.
- `BEGIN`, `COMMIT` och `ROLLBACK` genom `tx` fäller allt, också som en av flera satser i samma text. En kommentar inuti en kommentar nekas också.
- Det yttre arbetets tidsgränser gäller också det nästlade. En nästlad `'las'` i en skrivande transaktion är ingen ögonblicksbild.
- Efter commit kastar `tx` koden `ogiltig_transaktion`.
- Originalfelet når anroparen, se nästa rubrik.

## Felen

- Ett fel till en användare är alltid ett `SakertFel`. Ytan skickar `kod` och `status` och inget annat.
- Ett annat fel går först genom `saktDatabasfel()`. Fråga först om det redan är ett `SakertFel`, annars blir ett eget fel `otillganglig`.
- `Lagringsfel` är databasens `SakertFel`. `regel` är spärrens namn, för koden. `cause` är databasens felkod, för en logg. Originalfelet loggas aldrig.
- Ett paket skriver sin egen klass med `declare` framför fältet. Annars skriver fältet över koden med `undefined`, och typkontrollen säger ifrån.

```ts
export class KontoFel extends SakertFel {
  override readonly name = 'KontoFel';
  declare readonly kod: KontoFelKod;
}
```

## Läsbeviset

- En funktion som visar pengar eller namn på spelare tar ett `Lasbevis`. Före sin första fråga anropar den `kravLasbevis(tx, bevis, ratter)` och tar bolaget eller spelaren ur svaret, aldrig ur ett eget argument.
- Bara den som just har prövat rätten i samma `tx` anropar `utfardaLasbevis(tx, omfang, ratt)`.
- Beviset gäller i en transaktion, för ett omfång och en rätt. Ett påhittat bevis, ett bevis ur en annan transaktion och fel rätt ger `nekad` med status 403.
- Är `tx` stängd, eller inte den transaktion som koden står i, blir det `ogiltig_transaktion`.

## Poolen

- Adressen har `sslmode=require`, `verify-ca` eller `verify-full`, och certifikatet och värdnamnet prövas alltid. Andra inställningar än `channel_binding` nekas.
- Högst åtta anslutningar per process.
- En fråga direkt på poolen har 15 s för satsen och 5 s för ett lås. Förvalen står på rollerna i `roller/01-roller.sql`, inte i adressen. `migrator` har inga, och en egen gräns sätts med `transaktion()`.
- De gränserna gäller på servern. Försvinner svaret på vägen väntar en fråga för alltid, om inte poolen har `svarMs`. En transaktion kan ta två sådana väntningar: satsen och dess `ROLLBACK`.

## Det mappen aldrig gör

- En tjänst installerar aldrig schemat. Den anropar `kravSchema()` med de versioner den behöver. Den startar inte om en saknas eller kördes från en annan text.
- En tjänst startar inte heller med fel roll. `kravRoll()` prövar både inloggningen och rollen som gäller just nu, så en `SET ROLE` räcker inte.
- Adresser, lösenord och salt skrivs aldrig ut och ligger aldrig i en fil. Det första kontots lösenord läses från standard in.
- Mappen innehåller inga regler för pengar, bord eller konton utöver databasens egna spärrar.
