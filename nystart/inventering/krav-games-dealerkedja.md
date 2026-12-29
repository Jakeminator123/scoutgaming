# Dealerkedjan i games: från person till färdig dealer

Kedjan från bilder till riggad docka med rörelser är byggd och har gett verkliga resultat för fem personer, men den körs bara lokalt på en Windowsdator. Rörelserna är tre levels plus Extramaterial och ligger utanför dockan, så ett extra klipp kräver ingen ny docka eller rigg. Extra klipp läggs i dag till genom kodändringar, och repot har inget sätt att göra en ny rörelse ur en ny film. Val av bord och bakgrund, sparad konfiguration och utläggning som spel finns inte. Rigg, rörelser och mätning kan till stor del flyttas; server, lagring, kö och gränssnitt behöver skrivas om.

- **Läst version:** `ef1210e7b4e256ad465c5b4467e0876b507f4a2f` (main, 2026-12-29 15:41). **Ocommittade ändringar: 0** under läsningen, 7 när filen skrevs klart 16:20 (handstorlek och personkort; de ingår inte här).
- Repot är två dagar gammalt: 63 commits, 406 spårade filer. Privat `material/` (cirka 25 GB) ligger utanför Git.
- Underlag: läsning av kod, dokumentation, jobbkvitton och GLB-huvuden. Inga prov, byggen eller GPU-jobb är körda.
- Sökvägar utan rot gäller `C:/Users/jakem/dev/games`. Bedömningar märkta "skattning" är mina.

## 1. Input: skanna, film, media

| Sätt | Kod | Vad det gör | Läge |
|---|---|---|---|
| Skanna med webbkamera | `studio/personer/Underlag.tsx:52-118` | Guidar fem huvudvinklar, 3 PNG per vinkel, 1920x1080 | Byggt, ej provat med fysisk kamera |
| Film | `app/api/underlag/route.ts:107-134`, `motor/video.py` | Mäter filmens rutor och föreslår de bästa porträtten | Klart |
| Foton | samma rutt, `motor/studio.py:24-50` | Mäter och rangordnar porträtt | Klart |
| Färdig yta (GLB utan rigg, A-pose) | `app/api/personbygge/route.ts:42-57`, `motor/bygg.py:72-77` | Går direkt till riggkön | Klart |
| Färdig riggad GLB | `studio/server/filer.ts:129-158, 212-227` | Blir en dealer i den äldre studion | Klart |

- **"Skanna" är stillbilder av huvudet, inte 3D-skanning.** Kroppen skannas inte.
- **Kropp och händer kommer inte från personen.** De genereras: "uppskattad kropp", "genererade händer", vit långärmad tröja, mörka byxor (`motor/forlagor/flode.py:178, 352-356`). Kropps- och handfoton kan väljas men används inte i receptet (`dokumentation/personer/FORLAGOR.md`).
- **En inskickad film används bara som bildkälla**, aldrig som rörelsekälla.
- Format och gränser (`gemensamt/personunderlag.json`): jpg, png, webp; mp4, mov, webm, avi, mkv; under 256 MiB; fem porträtt vid 0, ±25 och ±45 grader.

Krav för att köra:

| Behov | Vad | Kostnad |
|---|---|---|
| Kamera | Vanlig webbkamera via webbläsaren | Ingen |
| Mätmodeller | MediaPipe ansikte, pose, hand i `motor/modeller`, kontrolleras med SHA-256 | Ingen, körs på CPU |
| Program | Python 3.13 (två miljöer), FFmpeg, Node 24, Blender 5.3 | Ingen licenskostnad känd |
| GPU | Krävs inte för intag eller rigg; används bara i valfria renderingar (`motor/forlagor/originalbilder.py:39-48`) | Ingen |
| Extern tjänst | Meshy: bilder och 3D-yta | 54 eller 64 krediter per person, se fråga 2 |

## 2. Från input till GLB

Stegen är åtta mappar per version (`motor/person.py:12-23`).

| Steg | Verktyg | Resultat |
|---|---|---|
| 01 källor, 02 mätning | MediaPipe, OpenCV | Kvalitet och vinkel per bild |
| 03 urval | Automatiskt förslag, människan kan byta | Fryst urval `val-<uuid>` (`app/api/underlag/route.ts:62-72`) |
| 04 förlagor, front | Meshy bild till bild, 5 porträtt | En helfigur i A-pose |
| 04 förlagor, vyer | Meshy, front + ±45 grader | Tre frilagda vyer |
| 05 form | Meshy flera bilder till 3D (`motor/forlagor/meshy.py:31-61, 82-96`) | `meshy.glb`, mål 300 000 trianglar |
| 05 arbetsyta | meshoptimizer (`motor/forlagor/optimera.py`, `forenkla.mjs`) | `bas.glb`, behållen eller förenklad |
| 06 rigg | Egen motor: kropp, mun, tal, slut (`motor/bygg.py:21-22, 113-132`) | `grundperson.glb` |
| 07 roller | Profil med roll och höjd (`produktion/scenprofil.ts:5-15`) | JSON-kvitto |
| 08 export | `produktion/dealerglb.ts:16-95` | Dealer-GLB med tre animationer |

**Kostnad**
- Standard 12 + 12 + 30 = 54 krediter. Detalj (förval) 12 + 12 + 40 = 64 (`motor/forlagor/meshy.py:19-27, 69-79`).
- Tak: 100 krediter per köp, 400 per dygn (`motor/forlagor/budget.py:7-8, 40-42`).
- Köp är avstängda som standard och varje köp kräver ett aktivt medgivande (`flode.py:359-371`). Dubbelköp spärras (`:186-202, 383-385`).
- Kvitton visar 64 krediter för fyra personer (asgar, hugo, julius, nora). Repot anger inget pris i kronor eller dollar.

**ID och versioner**
- Person-id: gemener, högst 63 tecken (`gemensamt/person.ts:2-10`).
- Versioner: `s-<uuid>` mätning, `val-<uuid>` urval, `rigg-<uuid>` rigg, `hand-<profil>-v2-<hash>` handstorlek.
- Alla filer har SHA-256 i `person.json`. En fryst version ändras aldrig; en ny version pekar på den förra (`motor/person.py:46-105`).
- Byggkedjan sparar kodens avtryck per steg. Har koden ändrats krävs en ny version (`motor/bygg.py:135-152, 228-235`).

**Lagring:** bara filsystemet, under `material/`: `personer/`, `personfloden/`, `byggjobb/`, `personkort/`, `produktion/<id>/roller/`, `uttag/glb/`. Ingen databas.

**Storlek**

| Fil | Storlek | Trianglar |
|---|---|---|
| Grunddockan | 4,1 MB | 28 772 |
| Persons grundrigg | 54–73 MB | cirka 320 000–350 000 |
| Dealer-GLB med rörelser | 64–81 MB | samma |

Personfilerna är för tunga att ladda i spelarens webbläsare (skattning). En lättare spelvariant saknas.

## 3. Riggning

- **Standard:** egna ledlistan `gemensamt/rigg/leder.json` med 45 Mixamo-liknande namn plus hals. Prefixet `mixamorig` tas bort vid inläsning (`rorelser/rigg/glb.ts:88-90`).
- Färdig person har 114 leder: även fingerändar, vridleder och 23 hjälpleder per armbåge.
- **Mimik:** 57 ansiktsformer, 51 gemensamma och 6 personliga (`gemensamt/rigg/mimik.json`).
- **Verktyg:** egen Pythonmotor i `motor/bygge/grundperson/`, inte Meshys eller Mixamos riggning. Den renderar vyer av ytan, hittar leder med MediaPipe (`rigg/track_render.py`), binder ytan (`rigg/bind_mesh.py`) och justerar armbågen i Blender 5.3 (`grundperson.py:96-157`).
- **Krav på ytan:** ett triangelnät utan skelett, A-pose, separerade fingrar, Y upp, Z fram (`avatar_meshy_build.py:34-36`).
- **Tid:** cirka 189 sekunder i ett dokumenterat prov (`dokumentation/drift/GRANSKNING-20261229.md`).

| Automatiskt | Kräver människa |
|---|---|
| Ledplacering och vikter | Bildval om förslaget inte duger |
| Mun, tänder, blink, mimik | Godkänna front, vyordning, yta och varje köp |
| Armbågsleder och slutprov | Välja riggversion och handstorlek (Man eller Kvinna) |
| Kvitton och publicering till steg 06 | Titta på fingrar, ärmar, ögon och tänder |

En publicerad rigg märks `visuell: "granska"` (`motor/bygg.py:206`). Det tekniska slutprovet ersätter alltså inte ögonen.

## 4. Rörelser

**En level är en sammanhängande tagning med många klipp mellan ankare**, inte en svårighetsgrad. Allt går i 30 bilder per sekund.

| Level | Innehåll | Tid | Klipp |
|---|---|---|---|
| 1 | Första given till sju platser, dealerns kort, vila | 17,17 s | 72 (13 i given, 17 vilor, 42 för fler kort) |
| 2 | Vända kortet, sju splittar, fler kort, insamling | 40,47 s | 64 (25 nya, 39 varianter) |
| 3 | Svep, sju pekningar, försäkring, titt, marker | 59,37 s | 39 nya, 1 återanvänd |
| Extra | Sju kortjusteringar och en väntan vid skon | 24,23 s | 8 |

- Totalt 175 ordinarie klipp och 8 extra.
- `dokumentation/rorelser/OVERLAMNING.md:3` säger uttryckligen: "Det finns ingen Level 4." Extramaterial är det närmaste.
- Ordningen är hårdkodad: `spel/blackjack/level-1.ts:48-58`, `inspelning.ts:24-93`, `level-2.ts`, `level-3.ts:10-16, 56-60`.
- Källbanken har 215 spår, varav 22 med anmärkning (`rorelser/bank.json`, `kallor.json`). De kommer från Casinos gren `rorelser-ankare`: rörelser lyfta ur film med Danilo plus egenritade.

**Format**
- Ett spår är `rorelse.json`, cirka 125 kB: höft, armar, 21 punkter per hand, huvud, blick, ansikte, kort och bord per bildruta.
- Punkterna är **lägen i bordets koordinater**, inte ledvridningar och inte GLB-animationer.

**Bindning till dockan**
- `poseOfFrame` och `loadFigure` (`rorelser/rigg/dockan/kropp/figure-model.ts:48, 340`) räknar ut lederna för personens mått vid uppspelning. Samma spår driver därför alla personer.
- Höjd, fotstöd och armbågslyft justeras i `rorelser/rigg/armbagslyft.ts:15-22, 53-65`, bordskontakten i `bordskontakt.ts`.
- Spåren är knutna till det här bordets mått. Ett bord med annan geometri kräver omräkning eller nya spår (skattning).
- GLB-exporten bakar tre animationer, "Level 1", "Level 2" och "Level 3", alltså en hel tagning var. **Enskilda klipp, varianter, Extramaterial, kort och bord följer inte med** (`produktion/dealerglb.ts:39-87`).

**Efterarbete som finns**
- Tempo, gester och mjuka övergångar i kod: `rorelser/gester.ts:18-31, 86-112`, `mellanpose.ts:66-117`, `spel/blackjack/tempo.ts`.
- Trimning och fart 0,25–2 per dealer sparas i den äldre studion (`studio/server/filer.ts:191-207`).
- Nivåfilmer klipps vid ankare (`produktion/klipp.ts:30-42, 67-133`), filmvarianter görs i `verktyg/film/efterarbete.py`.

**Lägga till ett extra klipp i dag** (kodarbete, inget gränssnitt)
1. Lägg `rorelse.json` i banken och för in klippet i `bank.json`, `kallor.json` och `spel/blackjack/rorelseschema.json`.
2. Lägg klippets id i en levels ordning, till exempel listan för Extramaterial (`level-3.ts:58-60`).
3. Start- och slutposen måste vara identiska med ankarna intill, annars stoppar koden (`level-3.ts:31-33`).
4. Spela in nivåfilmen igen om film behövs, och baka om dealer-GLB:erna. Dockan och grundriggen behålls.

**Luckan:** spår kan bara importeras från Casinos arkiv (`motor/importera.py`, `motor/rorelsebank.py:121-158`). Casino har mapparna `dockan/rorelseeditor` och `dockan/tagningar`; jag har bara sett namnen, inte läst dem.

## 5. Gränssnitt

En lokal webbapp på svenska, `127.0.0.1:4351`, byggd i Next 16 och three.js.

| Adress | Skärm | Flöde |
|---|---|---|
| `/` | Arbetsöversikt (`studio/Oversikt.tsx`) | Läge per person och nästa steg |
| `/personer` | Steg 1 (`app/personer/page.tsx:98-167`, `studio/personer/Personflode.tsx`) | Kort, intag, bildval, Meshy-köp, granskning, riggkö, handstorlek, jämförelse, papperskorg |
| `/rorelser` | Steg 2 (`studio/Oversikt.tsx:150-195`) | Välj rigg, öppna Level 1, skapa och hämta GLB |
| `/?level=1`, `2`, `3`, `extra` | Nivåstudion (`studio/grund/Grundstudio.tsx`) | Spela upp och exportera film |
| `/rorelser/karta` | Nodschema | Visar klipp och ankare |
| `/granska/level-2` | Granskning | Titta igenom Level 2 |
| `/?vy=studio` | Äldre studion (`studio/Studio.tsx`, 1 073 rader) | Bank, serier, trimning, uttag |
| `/prov/*` | Fyra provsidor | Tillfälliga experiment |

- 13 API-rutter. Alla nekar anrop som inte är lokala (`studio/server/lokal.ts:1-9`).
- Bordsval: "Referensbord", "Spelbord" eller utan bord (`studio/schema.ts:38`).
- Bakgrundsval: grön, genomskinlig eller enfärgad studiofärg (`studio/schema.ts:68`, `studio/scen.ts:123-124`).
- **Saknas helt:** katalog med bord, katalog med bakgrunder, sparad konfiguration av dealer + bord + bakgrund, utläggning som spel.

## 6. Skick

| Del | Läge | Skattning 1–5 | Bygger på |
|---|---|---|---|
| Foton och film in | Klar | 4 | Kod, prov finns, verkliga personer |
| Kameraskanning | Halvklar | 3 | Granskningen säger att fysisk kamera inte är provad |
| Bildurval | Klar | 4 | Kod, prov, frysta urval |
| Meshy till yta | Klar lokalt | 4 | Fyra köpta personer; ny betald leverans ej provad i granskningen |
| Riggning, tekniskt | Klar | 4 | 10 av 10 byggjobb "klar", 20 grundriggar för fem personer |
| Riggning, utseende | Halvklar | 3 | Personvarianter väntar på visuell granskning |
| Level 1–3, plan och spår | Klar | 4 | Verifierade avtryck och ankare |
| Level 1–3 på nya personer | Halvklar | 3 | Bara stickprov är granskade med ögonen |
| GLB-export | Klar | 4 | 17 exporter finns, flera äldre med bara Level 1–2 |
| Extramaterial | Halvklar | 3 | Spelas upp men följer inte med i GLB |
| Lägga in extra klipp | Skiss | 2 | Går bara via kod |
| Ny rörelse ur egen film | Saknas | 0 | Ingen kod |
| Val av bord och bakgrund | Skiss | 1 | Två bord, enfärgade bakgrunder |
| Spara och lägga ut spel | Saknas | 0 | Ingen kod |
| Konton, databas, drift på nätet | Saknas | 0 | Allt är lokalt |

- Koden har 0 träffar på TODO, FIXME och NotImplemented.
- Prov: 58 filer i `tester/` och 39 i `tester/s010`. Repots egen granskning uppger 249 av 249 godkända (140 Node, 109 Python), på en tidigare commit. **Jag har inte kört dem.** Många Node-prov hoppas över utan det privata materialet.
- Kända rester enligt repot: 22 spår med anmärkning, experimentell porträttanpassning (`motor/portratt3d.py`), ingen GLB med separata lager för smårörelser.

## 7. Förslag för ett ombyggt scoutgaming

**Uppdelning**

| Del | Innehåll | Kommer från |
|---|---|---|
| `apps/studio` | Nytt gränssnitt: input, docka, rörelser, scen, lägg ut | Skrivs om; `app/` och `studio/` är förlaga |
| `services/dealer-worker` | Mätning, Meshy, rigg, export | `motor/`, `produktion/dealerglb.ts` |
| Paket: dealerkontrakt | Id, leder, mimik, handprofiler, underlag, höjd, scenprofil | `gemensamt/`, `produktion/scenprofil.ts` |
| Paket: rörelser | Spårformat, IK, övergångar | `rorelser/` |
| Paket: blackjackplan | Levels, ankare, tempo | `spel/blackjack/` |
| Paket: scen | Kamera, ljus, bord, bakgrund | Kamera och ljus ur `produktion/`; utseende ur casino |
| Objektlager (privat) | Original, GLB, spår, filmer | Ersätter `material/` |
| Databas | Personer, versioner, jobb, köp, konfigurationer | Ny; `person.json` och `flode.json` är förlaga |

Workern klarar sig på CPU. GPU behövs bara om renderad film eller tunga granskningsbilder ska göras där (skattning).

**Vad händer med koden**

| Flytta i stort sett som det är | Skriv om | Lämna i games |
|---|---|---|
| `gemensamt/` | API-rutter och `studio/server/` | `app/prov/`, `studio/prov/` |
| `rorelser/`, efter att `level-3.ts:1-2` slutat läsa från `spel/` | Gränssnittet, särskilt `studio/Studio.tsx` | `dokumentation/arkiv/` |
| `spel/blackjack/` | Jobbkö: i dag processminne och fillås | `verktyg/armbagsprov/` |
| `motor/bygge/` och mätmotorn | Lagring och sökvägar till `material/` | Privata original och `material/historik/` |
| Prov som hör till dessa delar | Köptak: per spelbolag, inte per dator | Äldre studion när bytet är klart |

- `produktion/dealerglb.ts` och `grunddocka.ts` importerar från `studio/` och måste lossas innan de flyttas.
- Behåll principerna: frysta versioner, SHA-256-kvitton, medgivande före köp, ankarkontroll.

**Nytt som måste byggas, i föreslagen ordning**
1. Konfigurationen dealer + bord + bakgrund som ett sparat, versionerat objekt.
2. Export med ett namngivet klipp per handling, inklusive Extramaterial.
3. En lätt spelvariant av dockan, om spelet ska visa 3D direkt.
4. Ett gränssnitt för extra klipp: välj ankare, lägg in, se skarven, spara.
5. Ett intag för nya rörelser.
6. Utläggning som spel.

**Oklart, behöver beslut eller svar**
- Är Jakobs "fjärde level" dagens Extramaterial eller något nytt?
- Räcker huvudporträtt som "skanning", eller ska personens egen kropp och händer med?
- Ska spelet visa dockan i 3D direkt eller som färdigrenderad film? Det avgör filstorlek, worker och GPU-behov.
- Var ska nya rörelser komma ifrån när Casinos arkiv inte räcker?
- Vad kostar en Meshy-kredit i pengar, och finns rätt att använda rörelserna från filmen med Danilo? Inget av detta framgick av det jag läste.
