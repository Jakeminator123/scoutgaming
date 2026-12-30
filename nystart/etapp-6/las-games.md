# Games kedja för att göra en dealer, mot det som finns på main

Läst: kopian av games `dbeffa6` (dokumentation och valda delar av koden) och scoutgaming main `7aa5d8329`. Inget är kört. Inga bilder, filmer, dockor eller paketfiler är öppnade. "Läst" nedan betyder läst i games dokumentation eller kod, "antaget" är min slutsats.

## 1. Slutsats

1. **Games tar en person hela vägen till en riggad docka, lokalt utom två köpsteg.** Bild och 3D-yta köps (Meshy). Mätning, skelett, hudvikter, ansikte och händer görs på den egna datorn.
2. **Rörelser skapas inte i den kedjan.** Games har en rörelsebank som är importerad ur casino, och räknar fram nivåerna ur den. Jag har inte sett något verktyg i games som spelar in eller ritar en ny grundrörelse (antaget att inget finns).
3. **Main har det dockan ska mötas med** (figurmodell, ledkontroll, format och härledning för rörelser, bord, bakgrunder, scenläsning, fillager, databastabeller). **Main saknar allt som tillverkar:** ingen `ytor/studio`, ingen `innehall/dockor`, ingen `innehall/personer`, inga jobb för docka, bakning eller film, ingen utläggning.
4. **Handarbetet är godkännanden och ögonkontroll**, inte klick för att tillverka. Det går att lägga i studion som steg med förval.
5. **Plattformsbundet:** kedjan kräver Windows-prov i dag, Blender, FFmpeg och två Python-miljöer (läst). Den blir inte ett jobb i molnet utan eget arbete (antaget).

## 2. Kedjan steg för steg

Sökvägar utan prefix är games. "Hand" = vad en människa gör.

| Nr | Steg | Sida och skript | Hand | Kod | In (typ) | Ut (typ) | Yttre tjänst |
|---:|---|---|---|---|---|---|---|
| 1 | Underlag | `/personer`; `studio/personer/`, `app/api/underlag`, `motor/serie.py`, `motor/video.py`, `motor/kallor.py` | Skapar id, filmar, fotograferar eller skannar | Kopierar källor, avkodar film | Foto JPG/PNG/WebP, film MP4/MOV/WebM/AVI/MKV, kamera PNG; högst 256 MiB | Egna kopior och versionerad mapp | Ingen (FFmpeg lokalt) |
| 2 | Mått | `motor/matning.py`, `mediapipe_matt.py`, `kvalitet.py`, `omtag.py` | Ingen | Mäter ansikte, vinkel, skärpa, ljus per bild | Bildpunkter | En rad per bild (JSONL) och PNG | Ingen (MediaPipe lokalt) |
| 3 | Urval | `motor/urval.py`, *Spara bildval* | Godkänner fem porträttvinklar; väljer kropp och händer; anger ev. längd | Föreslår val och reserver | Mätrader | Fem PNG och kvitton med avtryck | Ingen |
| 4 | Förlagor (helfigur) | `motor/forlagor/flode.py`, `meshy.py`, `granska.py`; `app/api/personflode` | Godkänner kostnad, sedan front, sedan profil och rygg. Kan importera egna PNG | Beställer, journalför, hämtar, varnar för fel armvinkel | Godkända porträtt | Front och tre vyer (PNG) | **Meshy**, bild till bild |
| 5 | 3D-yta | Samma flöde; `optimera.py`, `originalmodell`-vyn, `portratt3d.py` (frivilligt) | Godkänner kostnad, granskar, väljer källa. Kan importera egen GLB | Kontrollerar nät, UV, kartor; förenklar; sparar arbetsyta | Front, profil, rygg | Texturerad GLB utan skelett i A-pose, plus kontroll (JSON) | **Meshy**, flera bilder till 3D |
| 6 | Rigg | `motor/bygg.py` (kö), `motor/bygge/`: kropp, mun, tal, slut | Startar jobbet, väljer handstorlek, granskar i 3D. Frivilliga mimikbilder | Passar leder ur renderade vyer, hudvikter, armkedja, ansiktsformer, talformer, slutprov | GLB-yta (+ ev. mimikbilder) | `grundperson.glb` och delkvitton (JSON) | Ingen (Blender, MediaPipe lokalt) |
| 6b | Handprofil | `motor/handprofil.py` | Väljer profil eller original | Formar om händerna till en ny version | Riggad GLB | Ny riggversion | Ingen |
| 7 | Figurmodell | `rorelser/rigg/` (bl.a. `figure-model.ts`, `individuell.ts`, `sarg.ts`, `bordskontakt.ts`) | Granskar grepp, ärmar, reling | Ställer dockan i pose per bildruta och anpassar till kroppen | GLB, spår, scenhöjd | Poser i minnet | Ingen |
| 8 | Rörelser och spår | `rorelser/bank.ts`, `bank.json`, `kallor.json`; planerna i `spel/blackjack/`; redigering i studion | Väljer in- och utpunkt och fart; ny rörelse kräver kod eller ny import | Räknar kortlägen, returer, tider, ankare | Källspår (JSON) ur banken | Spår per klipp (JSON) | Ingen |
| 9 | Film av dockan | `studio/scen.ts`, `studio/grund/`, `studio/server/film.ts`, `app/api/grundfilm` och `uttag` | Trycker *Spara film* | Renderar i webbläsaren, kodar | GLB, spår, bord, kamera, ljus | MP4, eller MOV med genomskinlighet; ankarbilder PNG; kvitto | Ingen (FFmpeg lokalt) |
| 10 | Nivåer och klipp | `npm run level1` till `level3`, `npm run pipeline`; `produktion/klipp.ts`, `grunddocka.ts` | Ser snitten. Vid film utifrån: anger start- och slutrutor | Bygger helfilm och kapar vid ankarna | Helfilm och klippkarta | Klipp (film), ankarbilder, register (JSON) | Ingen |
| 11 | Animerad docka (export) | `verktyg/dealer.ts`, `produktion/dealerglb.ts` | Trycker *Skapa GLB* | Bakar tre nivåer och vila in i en kopia | Riggad GLB och spår | GLB med animationer och kvitto | Ingen |
| 12 | Film utifrån (frivilligt) | *Film från första kortet*; `studio/server/filmplan.ts`, `verktyg/film/efterarbete.py` | Lämnar film, ev. landningsruta, granskar | Flyttar hand och kort till övriga kortlägen | Genomskinlig MOV eller grön MP4 | MP4 per kortläge | Ingen. Dokumentationen nämner **Runway** för separata beställningar, men jag fann ingen klient i koden |

Antal klipp, id:n och filtyper i steg 8 till 12 är games läge i dag. Planen ska inte låsa dem.

## 3. Handarbete mot kod

| Del | Handarbete i dag | Följd för studion |
|---|---|---|
| Underlag till urval (1–3) | Ett godkännande av fem bilder | Ett steg med förval |
| Köp (4–5) | Ett ja per anrop, två till tre bildgranskningar, val av 3D-källa | Pris och ja före varje köp; förval för källan |
| Rigg (6) | Start och visuell granskning (ögon, hår, tänder, armhålor, handlovar, fingrar) | Jobb plus en granskningsvy. Vem som godkände sparas inte i games (läst i studio-och-kort) |
| Rörelser (7–8) | Ögonkontroll av grepp; nya rörelser är utvecklararbete | Det enda steget där "utan att ändra kod" inte håller för nytt innehåll |
| Film och klipp (9–10, 12) | Se snitt; ange rutor för extern film | 6.4 och 6.5 |

## 4. Det steget lämnar över

**Formen på dockan (läst i dokumentationen, inte mätt av mig):** en GLB med ett nät, ett skelett om 114 leder varav 45 gemensamma lednamn (hals i två stavningar), 51 gemensamma styrsignaler för ansiktet plus sex personliga, två korta testklipp för ansiktet. Riktvärde för ytan: högst 300 000 trianglar. Versionen har kvitto med filavtryck.

**Saknas för en mottagning** (ur studio-och-kort, avsnitt 2): två lätta varianter, godkännare och tidpunkt, samtycke, handprofilens godkännande. Tre referensbilder (porträtt, halvfigur, helfigur) är frivilliga.

**Lämna över steg 6, inte steg 11.** Exporten bär bara en del av klippen, och bakningen hör enligt ägarens ja till studion.

## 5. Kostnad och köpspärr

| Vad | Tal | Märkning |
|---|---:|---|
| Bildanrop, per styck | 12 krediter | skattat av games |
| 3D, standard / hög detalj | 30 / 40 krediter | skattat av games |
| Från början utan omtag, standard / hög detalj | 54 / 64 krediter | skattat av games |
| Tak per köp / per rullande dygn | 100 / 400 krediter | läst i games |
| Dockan i pengar | 1–2 USD | skattat (klippmetoden) |

Hög detalj är förval i games. Köp är avstängda i en ny installation. Varje köp journalförs före sändning, okänt svar spärrar nytt köp, samma underlag köps inte två gånger. **Det skyddet måste med till studion** (`motor/forlagor/flode.py`, `budget.py` är förlagor).

Till Meshy går bara godkända bilder, aldrig film eller sökvägar (läst i `meshy.py`). Det är ändå en överföring av personmaterial: samtycke och full radering måste finnas före (6.3), även radering hos leverantören (antaget att det behöver utredas; jag såg inget sådant anrop).

## 6. Jämfört med main

| Del | Finns på main | Saknas |
|---|---|---|
| Underlag, mått, urval (1–3) | Tabellerna `studio.persons`, `person_consents`, `person_inputs`, `assets`; uppladdning i `grund/filer` | `innehall/personer`, samtyckesflöde, radering, mätningen som jobb |
| Köp (4–5) | Tabellerna `studio.purchases`, `purchase_limits`, `jobs` | Meshyklient, journal, köpspärr i kod, granskningsvy |
| Rigg (6, 6b) | `innehall/rigg`: ledlista, mimik, handprofiler, `kontroll` för leder och hudvikter; tabellen `studio.rigs` | Hela byggkedjan (`motor/`, Python och Blender); handformningen |
| Lätt docka | Tabellen `dealer_versions`; förlaga för lätt bord i `tjanster/dealerworker` | `innehall/dockor` (mappen finns inte; raden finns i `granser.json`), lätta varianter, *Ta emot en färdig docka* |
| Figurmodell (7) | `innehall/rigg/figur`, speglad ur games, med facit | Nytt intag på games `dbeffa6` (F5b enligt rörelsepaketet) |
| Rörelser (8) | `innehall/rorelser`: `format`, `kontroll`, `harled`; tabellerna `motions`, `motion_versions`, `motion_bakes` | Paketintaget och listan (F14), vägar (F15), bakningen (F10) |
| Scheman | `innehall/rorelsescheman`: bara orden | standard-1, lagring, kontroll |
| Bord, bakgrund | `innehall/bord` (mått, platser, filtar, kontroll, intag), `innehall/bakgrunder` | Skrivning från studion, sko- och slaskfiler till en scen |
| Scen och utläggning | `innehall/scener`: format, kontroll, läsningar | Skrivning, `provaScen`, `grund/publicering` (mappen finns inte) |
| Film av dockan (9) | `visning/scen3d`: bord, bakgrund, kortlager | Dockspelare, filmspelare, inspelning, mask |
| Klipp (10, 12) | Tabellerna `film_clips`, `film_dealer_*` | `innehall/filmklipp`, kapning, friläggning, kortlägen ur film |
| Ytan | `ytor/webb` | `ytor/studio` |

Raderna om main bygger på filträd, LAS-MIG-filer, tabellnamn och `granser.json`. Arbete i öppna grenar är inte läst.

## 7. Det planen för etapp 6 ska ta hänsyn till

| Nr | Iakttagelse | Allvar 1–5 | Förslag |
|---:|---|---:|---|
| 1 | 6.7 *Skapa dealer* kommer sist, men hela byggkedjan är Python och Blender utanför repot | 4 | 6.3 tar emot färdig GLB först. 6.7 delas: skelett av färdig 3D-yta som jobb, sedan underlag, sedan köp |
| 2 | Var byggjobbet körs är öppet: egen dator eller moln med grafikkort | 4 | Förval: ett kommando på egna datorn som hämtar jobbet ur kön. Moln kostar varje månad och kräver ägarens ja |
| 3 | Games ändras fortfarande (figurmodell, händer, rörelser) | 4 | Studion tar emot filer med versionsmärke och nekar med skäl. Kopiera inte byggkedjan in i repot förrän den står still (antaget lämpligast) |
| 4 | Rörelsepaketet byggs med kod som inte finns i `dbeffa6` (rörelsepaketet.md, fråga 2) | 3 | Studion läser paketets lista, aldrig games planer eller bank |
| 5 | Games id:n, mappar och kvitton bär förnamn på verkliga personer | 3 | Namnkontroll i mottagningen. Inget id ur games blir nyckel i repot |
| 6 | Talformerna (mun och läppar) skapas i riggsteget | 2 | Följer med dockan. Rör inte GPU-workern eller läppsynkkedjan |
| 7 | Games studio saknar konton och är bara för lokal körning | 3 | Skriv studions rutter nya; ta beräkningar och kontroller, inte servern |
