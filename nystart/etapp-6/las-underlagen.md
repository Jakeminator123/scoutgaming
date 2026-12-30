# Etapp 6: vad underlagen säger

Läst 30 december: `malbild/studio-och-kort.md` (SK), `malbild/klippmetoden.md` (KM), `malbild/scenytan.md` (SY), `etapp-5/rorelsepaketet.md` (RP) och MALBILD.md avsnitt 8 och 12 samt, som stöd, avsnitt 5–7 och 13–14 (MB). Inte läst: `scen-och-bolag`, `datamodell`, `studio-kontrakt`, koden. "Antar" är min tolkning.

## Slutsats

- Skärmar och regler för 6.1, 6.2 och 6.5 är i stort beskrivna. Dörrar är nästan inte namngivna alls, och 6.4, 6.6 och 6.7 är tunna.
- Största luckan: underlagen säger inte hur ägarens val i studion (förval, bortvalt, raderat, justerat, beställt) överlever ett nytt rörelsepaket. RP byter listan i sin helhet och nycklar på filens avtryck.
- Ordningen 6.1–6.8 har tre beroenden bakåt (M1–M3).
- RP gör antalen, 13 ankarbilder, "vägen hem saknas", standard-1 ur games schema och filmformatet 24 bilder/s inaktuella.

| Nr | Innehåll | Rader / nya (skattat, SK) | Hur väl beskrivet, 1–5 (skattat) |
|---|---|---:|---:|
| 6.1 | Spara, låsa, lägga ut | 2 000 / 0 | 4 |
| 6.2 | Skrivbar karta | 2 000 / 1 400 | 4 |
| 6.3 | Samtycke, radering, ta emot docka | 1 700 / 900 | 3 |
| 6.4 | Jobb | 2 200 / 700 | 2 |
| 6.5 | Ladda upp och kapa tagning | 3 100 / 2 900 | 3 |
| 6.6 | Finlira | 1 000 / 0 | 2 |
| 6.7 | Skapa dealer | 5 000 / 0 | 1 |
| 6.8 | Ankarbilder och köpt film | 1 500 / 1 500 | 4 |

Summan av raderna är 18 500 / 7 400 (räknat). Med klippmetodens 350 ofördelade i 6.3 och 6.8 blir det 18 850 / 7 750, samma som SK. MB:s 17 900 + 950 går ihop med det (räknat).

## Per leverans

### 6.1 Spara, låsa och lägga ut
| | |
|---|---|
| Skärmar | Steg 4 (grå studio): dealer som förval, bord, bakgrund; sko, slask och stol under *Fler val*; rutnät för kort, högerspalt med klipp per moment, Ångra, Spara utkast. Steg 5: ett tryck *Lägg ut*, ett eller flera bolag, Scout förvalt. Namn och stillbild |
| Tabeller | `scenes` (`draft`, revision), `scene_versions`, `operator_scenes`, `publish.games`, `game_versions` |
| Dörrar, jobb | Lägg ut via `grund/publicering`, kontroll via `innehall/scener/kontroll.ts`, allt i en transaktion. Provhand på studions server (`skyddad()`, utan databas). Inget jobb |
| Avgjort | Låsning och tilldelning sker av sig självt. Ny version ger ny spelversion för varje spel, bolagets val kvar, följer vid nästa runda (cirka 80 rader, skattat). Återkallad scen stoppar bara nya val. Det låsta är fast (databasfil `003`, och krav på `060`). Chefens *Lägg till* tas bort. En scen har ett dealerslag. Under 100 % av det som krävs går den inte att lägga ut. Sex regler för scen och bolag |
| Öppet | Vem skriver scenens stillbild. Om en scen kan läggas ut när reservtrappan behövs (hand 3–4, marker): "krävs" täcker inte dem |

### 6.2 Kartan blir skrivbar
| | |
|---|---|
| Skärmar | `/studio/3-rorelser`: stadier överst, GIV som plats gånger kort, hål synliga, högerruta med *Förval*, *Välj bort*, *Radera*, dra klipp till klippkort, sex besked när ett klipp nekas |
| Tabeller | `motions`, `motion_versions`, `motion_schedules`, `motion_schedule_items`, `film_dealer_clips`, `film_clips`; fälten kommer i `060` (5.1 F6) |
| Dörrar, jobb | Gemensam spärr i `grund/publicering` mot radering under utläggning. Antar: en dörr per skrivning |
| Avgjort | Radera går inte att ångra; ett klipp i en låst version dras tillbaka. Delade rörelser raderas aldrig härifrån. Originaltagning går sist. Egen kopia av standardlistan vid första variantvalet. Utkast med raderat klipp blir *ofullständigt*. Varianter bara inom samma väg. Raden (`GIV A2.3-P2H1C1-A2.3`) är ett namn, aldrig nyckel |
| Öppet | Var osparade val ligger (SK "förslagsvis" `scenes.draft`, SY säger `scenes.draft`). Var slutordet bor. Hur riktning skrivs. TILLBAKA (fråga 7). Radering av ett segment som flera kort delar (RP). Varianter vid händelse ligger efter etappen enligt SK:s slutrad men i etapp 6 enligt SK avsnitt 5 |

### 6.3 Samtycke, full radering, ta emot docka
| | |
|---|---|
| Skärmar | *Ta emot en färdig docka* med besked om vad som saknas; skapa filmdealer (namn, person, samtycke); godkännande av ansikte, händer, ögon; radera person |
| Tabeller | `persons`, `person_consents`, `person_inputs`, `assets`, `dealers` (`kind`), `dealer_versions`, `film_dealer_versions`, `upload_permits` |
| Dörrar, jobb | Dörren *Ta emot* med kontroll; samtyckesprov i `innehall/personer`; databasfunktionen *radera en person*, körd av dealerworkern; radering hos leverantörer |
| Avgjort | Ingen uppladdning av en person före detta. Filen ur games steg 1, inte exporten ur steg 2. Lätta varianter före raden skrivs. Tre referensbilder ingår (frivilliga, krävs för ankarbilder). Radering går före låsta versioner och pausar spelen. Studion ändrar aldrig person eller samtycke. Utan handprofil: visas stilla, delar inte, går inte att låsa |
| Öppet | Vem som godkänner och i vilken avdelning (games har ingen granskare). Handprofilens godkännande. Samtyckets text och form. Hur radering hos en leverantör bevisas. Basdockans avtryck för en mottagen docka (RP: F10 nekar en annan basdocka) |

### 6.4 Jobb
| | |
|---|---|
| Skärmar | *Beställ* och *Beställ variant*: dealer, vad, metod, kvalitet, plan med pris, högsta pris, dagens tak och kryss |
| Tabeller | `studio.jobs`, `studio.purchases`, köptak, `motion_bakes`, `film_clips` (nytt: beställningsnummer), `dealer_versions` |
| Jobb | Lätta varianter, bakning, film av dockan med mask, punktbeställning, variant; ankarbilder som eget jobb (SK) |
| Avgjort | Ett jobb per tagning, gemensamt nummer; högst 16 384 tecken; betalt jobb startas en gång; ändrad plan godkänns om; omtagning är nytt köp; arbetaren kan inte köpa själv. Nytt klipp är *Ny, inte granskad*. Bakningen körs från Studion |
| Öppet | Dealerworkern kostar varje månad och kräver ägarens ja när den skapas. Tid per jobb (inte mätt). Blender och MediaPipe i Linux (inte provat). Jobbet "intaget" av rörelsepaket (RP) står inte i MB eller SK |

### 6.5 Ladda upp en tagning och kapa
| | |
|---|---|
| Skärmar | Ladda upp, föreslagna snitt, flytta en ruta i taget, spara i klippkort; *Prova filmklipp* från 5.1 byggs på |
| Tabeller | `film_clips`, `assets`, tagning (ny), kortspår som fil |
| Jobb | Friläggning, mask, kortspår, härledning av kort 2–7 (casinos `filmen/efterarbete/`, `filmen/giv/`, `kortfoljd.ts`, cirka 600 rader, skattat) |
| Avgjort | Snitt vid ankare. Hopp i första eller sista bilden nekas. Bild överst och mask under i MP4, högst 8 704 makroblock. *Gjord ur* och *handbytets ruta* sparas. Aldrig personnamn i fil eller id |
| Öppet | Friläggningen (det tyngsta, ingen kod följer med; casinos `lagg-pa-bord.ts` tas inte). Fingertoppar i varje ruta krävs av `kortfoljd.ts`: hur de märks sägs inte. Formatet provas först i telefonprov A |

### 6.6 Finlira
| | |
|---|---|
| Skärmar | Justera händer, armbågar, blick; spela med grannarna; spara som variant |
| Tabeller, jobb | Ny `motion_versions`, ny `motion_bakes` (bakningsjobb från 6.4) |
| Avgjort | Originalet ligger kvar. Film kan inte justeras. Utlagd scen ändras bara av ett nytt *Lägg ut* |
| Öppet | Reglage, gränser och förhandsvisning är inte beskrivna. RP: intaget släpper fält som formatet saknar; om justering klarar paketets spår är inte prövat. Hur en justering följer med till ett nytt paket |

### 6.7 Skapa dealer
| | |
|---|---|
| Skärmar | Steg 1 (skanning, film eller bilder) och steg 2 (bygg, rörelseprov, godkänn ansikte, händer, ögon) |
| Tabeller, jobb | `person_inputs`, `assets`, `dealer_versions`, `jobs`, `purchases`; mätning, kropp (Meshy, köp), rigg, händer, lätt docka i dealerworkern |
| Avgjort | Skelett av en färdig 3D-yta först, sedan underlag och köp. Bara Scouts utvecklare. Ingen bakning här. Cirka 14 000 rader Python i dealerworkern (MB, skattat). Bolagets egen dealer kommer efter 6.8 |
| Öppet | Skärmarna i detalj, mätningen som jobb, köpspärr och pris per steg (dockan 1–2 USD, skattat) |

### 6.8 Prov, ankarbilder och köpt film
| | |
|---|---|
| Skärmar | Lokalt prov gammal/ny games bredvid varandra; granskning där ankarbild och dockruta växlar; köpplan med ja per köp |
| Tabeller | Ankarbild (ny), tagning (ny), `purchases` (`person_id` tom bara utan person) |
| Jobb | Ankarbilder, köp av hela sekvenser, kapning |
| Avgjort | Gratis prov först. Sedan T1 och T2 som skarvprov, cirka 508 krediter (skattat). 1080p. Hela sekvenser mellan stilla ankare. Kommer efter 6.3. Kan vänta utan att annat stannar |
| Öppet | Antal och val av ankarbilder efter RP. Tagningsplanen (T1–T18 gäller games vid frysningen). Snittet vid skon. Rörelserna görs om: ingen film köps på nuvarande paket (RP) |

GPU-kedjan: ingen leverans i underlagen behöver ändra, stänga eller radera den (MB 12 etapp 7 och 14 behåller den).

## Motsägelser och luckor

| Nr | Vad | Allvar 1–5 (skattat) | Mitt förslag (antar) |
|---|---|---:|---|
| M1 | 6.3 behöver dealerworkern (radera person) och lätta varianter. Jobben är 6.4, och MB:s ordning lägger dealerworkern efter rörelserna | 4 | Dealerworkerns skal och raderingen in i 6.3 |
| M2 | 6.5 laddar upp och kapar tagningar, men tabellen för tagning skapas i 6.8 (MB, KM: "etapp 6") | 4 | Tagningstabellen i 6.5 |
| M3 | SY: *Bygg som docka* leder till steg 2, och egen GLB måste genom steg 2 före *Lägg ut*. Steg 2 är 6.7 | 3 | Knappen dold till 6.7 |
| M4 | SK: förval för en filmdealer är *Docka filmad med mask*. En filmdealer har ingen docka | 4 | Förval efter vad dealern har: docka ger Ren 3D, film ger uppladdning |
| M5 | RP: fråga 7 (TILLBAKA, A3) är "besvarad i praktiken". MB, SK och KM har den öppen | 2 | Står kvar; be ägaren bekräfta |
| M6 | MB 6: ny rörelse laddas upp som spår i games format och bakas. Ingen av 6.1–6.8 nämner det, och RP:s väg är ett kommando för ett helt paket | 4 | Lägg i 6.2 eller 6.4, och bestäm om enstaka spår ska finnas |
| M7 | RP: nytt paket ersätter hela listan och nyckeln är filens avtryck. SK: val, radering, varianter och egna klipp per dealer. Ingen koppling är beskriven; ett raderat klipp kan komma tillbaka (antar) | 5 | Egna val och egna klipp i ett lager i databasen ovanpå paketet, med regel för det som inte längre matchar |
| M8 | Ägaren vill kunna radera ett klipp. RP: ett kort är upp till tre segment och samma rutor delas. "Klipp" betyder alltså fil, segment eller klippkortets väg | 4 | Radera verkar på vägen; segment tas bort först när ingen väg använder det |
| M9 | Antal, filformat och tagningar står utskrivna (87, 13, T1–T18, "en MP4", "krävs 87 av 87") fast ägaren inte vill ha fasta antal | 3 | Planen och proven räknar ur listan; filtypen läses per klipp |
| M10 | "Spara, låsa och lägga ut" (MB 6.1) och *lås* som knapp i SY:s skiss, mot SK och MB 8: ett tryck, låsning sker själv | 1 | Ingen låsknapp |
| M11 | MB 6: filmdealer kräver person och samtycke. SY och SK har neutral filmdealer utan person | 2 | Person krävs bara när dealern föreställer en |

## Vad rörelsepaketet ersätter

| Äldre uppgift | Var | Nu (RP, mätt på paketet om inget annat) |
|---|---|---|
| standard-1 byggs ur games schema | SY, plan-5-1 | Ur intagets lista |
| 5 ankare och 8 landningar, 13 bilder | KM 4–5, SK 3, MB 8 | 96 skarvposer. Antalet ankarbilder för köpt film är därmed öppet (antar) |
| Vägen hem till skon saknas och är ny kod | KM 1, 3, 7 | Tre vägar hem finns för 91 kort. Härledningen behövs för hand 3–4 |
| Ett kort är ett klipp; två vägar i en ruta | SK 4, KM 3 | En kedja av upp till tre segment; tre slutankare ur landningen |
| Antalen 175/189/87/72, T1–T18, kostnadstabellen | KM, SK 3 | Räknas om; kostnadstalen är inte längre underlag för ett köp (antar) |
| Minsta dealer: nivå 1 och 15 ur nivå 2 | MB 8 | 69 filmer och en viloslinga (räknat). Den gamla regeln håller bara om nivå 1 är hela nivåmappen |
| Film: 24 bilder/s, utsnitt, mask | SY 5, plan-5-1 | Paketet har 30 bilder/s, hel bild, grönt, ingen mask. Läses per klipp. Spelarens format är fortfarande öppet (fråga 14) |
| Tomt *gjord ur* betyder inspelat | SY 5, KM 8 | Gäller inte paketrader |
| Kod läses ur `4819a13` | KM, MB | Figurmodellen tas in på `dbeffa6`, paketets ursprung |
| Marker och försäkring som rörelser i nivå 3 | KM 3, SK | Saknas i paketet, liksom hand 3–4: reservtrappan (frågor 11–13 rör nästa pakets form) |

Kvar oförändrat: kortplatser och kamera (105 av 105 kort inom 0,07 mm), ankarregeln, det låsta, samtycke före uppladdning, ja per köp.
