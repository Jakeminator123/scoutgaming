# Förplan 6.6 och 6.7: finlir, skapa dealer och studions yta

**[dorrar-6.md](dorrar-6.md) går före den här planen där de skiljer sig.** Där står också läget 30 december och ledarens tjugo avgöranden (avsnitt 2), och de gamla PR-namnen.

**Slutsats**

- *Skapa dealer* börjar med en färdig yta i 3D utan leder som får sitt skelett. Först därefter kommer egna bilder och kamera, och sist köp. Första synliga leveransen kostar inga krediter.
- Finlir rättar händer och blick med det som redan finns i koden. Armbågen är osäker: figurmodellen läser armbågens punkt bara som en ledtråd. Den mäts först och har en egen, sen leverans.
- En justering sparas som ett **recept** ovanpå källan, aldrig som en ändring i den. Då kan den räknas om när rörelsen får en ny version.
- Studion är en app med två avdelningar: *Skapa dealer* (steg 1 och 2) och *Studion* (steg 3 till 5). De möts bara i en godkänd dealer.
- Regissörens söm byggs i 5.1 PR 6a. Etapp 6 lägger bara till ett sätt att prova den för hand.
- **Ägaren får säga sitt om utseendet två gånger:** först i en klickbar visning innan något byggs (6.7-0), sedan på riktiga sidor när studions första sida (6.7-8) och kartan (6.2-1) är inne.
- Omfånget är större än målbildens tal: omkring 14 100 rader mot 6 000 (båda skattade). Sist i avsnitt 7 står vad som går att skära bort.

**Så läses talen:** *mätt* är radräknat i koden, *räknat* är hopräknat ur andra tal i planen och *skattat* är en bedömning. *Läst* betyder att jag har öppnat filen. *Antaget* betyder att jag bygger på en plan eller en slutsats.

**Numren 6.1 till 6.8 är målbildens leveranser.** `6.7-1` syns, `6.7-F1` är ett förarbete. Gränserna mot 6.1 till 6.5 är jämkade i [dorrar-6.md](dorrar-6.md).

---

## 1. Vad delen levererar

### Vad ägaren ser och klickar på

| Leverans | Ägaren ser | Ägaren klickar på |
|---|---|---|
| Klickbar visning (6.7-0) | Kartans högerruta i alla lägen och *Skapa dealer* med påhittade uppgifter, på webbens visning (`/visning/studio`, inne) | Allt går att trycka på, inget sparas |
| Dealrarna i biblioteket (6.7-10) | Ett kort per dealer med bild och läge | *Ta ur listan*: spelen fortsätter. *Radera dealern*: låst med spelens namn så länge något använder den |
| Studions första sida | Två stora kort, *Skapa dealer* och *Studion*. Under dem det senaste arbetet med bild | Ett kort, eller *Fortsätt* |
| 6.6 Finlir | Dealern i 3D vid bordet, en tidslinje och tre val: *Hand*, *Blick*, *Armbåge* | Drar handen eller blickpunkten, *Ångra*, *Spela*, *Jämför med förut*, *Spara som ny variant* |
| 6.7 Skelett | En färdig figur utan leder blir en dealer som rör sig. Fyra steg med förlopp | *Välj fil*, *Bygg dealern*, *Avbryt* |
| 6.7 Granska | Tre närbilder i rörelse: ansikte, ögon, händer. Handens storlek i tre val | Bockar av tre saker och trycker *Godkänn dealern* |
| 6.7 Underlag | Bästa bild per vinkel, redan förvald. Rött bara där något saknas | *Välj bilder*, *Välj film*, *Starta kameran*, byter bild |
| 6.7 Köp | Pris i USD, med krediterna i liten text, vad som skickas och till vem, kvar av dagens tak | Kryssar i ja:et och trycker *Beställ för högst 5 USD* |

### Sidkartan för `ytor/studio`

Alla sidor är `skyddadSida` med ytan scout, vyn Utvecklare och rätten `innehall.lasa`. Knapparna kräver sin egen rätt, som rutten prövar igen. Saknas rätten visas ingen knapp. Studion har ingen egen inloggning: webben loggar in.

| Adress | Avdelning | Vad | Byggs i |
|---|---|---|---|
| `/studio` | – | Val av avdelning, senaste arbetet | Stommen i 5.0 PR 4, innehållet här (6.7-8) |
| `/studio/1-input` | Skapa dealer | Personer, dealrarna, *Ny dealer* som en lista av sätt, underlag | 5.0 stomme, 6.3-1 lägger sidan och listan, 6.3-3, 6.3-5, 6.7-1 och 6.7-4 lägger var sin rad |
| `/studio/2-docka` | Skapa dealer | Bygg, förlopp, granska, godkänn | 5.0 stomme, 6.3, sedan 6.7 |
| `/studio/3-rorelser` | Studion | Kartan med korten. *Justera* öppnas i högerspalten | 5.1, 6.2, 6.4, sedan 6.6 |
| `/studio/3-rorelser/tagning` och `/tagning/[id]` | Studion | Tagningar, kapa, fler kort | 6.5 |
| `/studio/3-rorelser/ankarbilder` och `/bestall-film` | Studion | Ankarbilder, tagningsplan och köp av film | 6.8 |
| `/studio/4-gra-studio` | Studion | Bord, bakgrund, *Spela en hel hand* | 5.1. Här läggs bara stämningen till (6.7-9) |
| `/studio/5-lagg-ut` | Studion | Scenens bild, bolagen, kvittot | 5.0 stomme, 6.1-2 |
| `/studio/bestallningar` | Studion | Beställningar och kostnad | 6.4-5 |
| `/studio/bibliotek/[slag]` | – | Scener, bakgrunder, bord, dealrar | Scenerna i 6.1-1, *Lägg till* bakgrund och bord i 6.1-5, dealrarna här (6.7-10) |

| Regel för sidorna | Skäl |
|---|---|
| Sökfrågor: `dealer` på steg 1 och 2, `rorelse` och `dealer` på steg 3. De står i `sidor.ts` och följer med i menyn | Samma sätt som `bakgrund` och `bord` på webbens visning (läst). Id:t syns i adressen men aldrig på sidan |
| Ingen ny adress för *Justera*, *Granska* eller *Köp* | Få sidor. De är lägen på den sida där saken redan ligger |
| `provaSida` prövar varje adress mot varje kontotyp | Provet kommer med 5.0 PR 4. En ny rad i `sidor.ts` räcker |

**Var ytan för att skapa en dealer ligger:** i `ytor/studio/app/(skapa-dealer)/`, i samma app men med egen meny. Skälet är att en egen app ger en tredje utrullning, en ny roll i databasen och en andra väg för filer, utan att ägaren märker skillnad. Två regler gör den lätt att flytta ut senare:

1. Ingen fil i `(skapa-dealer)` läser en fil i `(studion)`, eller tvärtom. Det gemensamma ligger i `ytor/studio/delar`. Ett prov i `ytor/studio/prov` fäller brottet.
2. Avdelningarna möts bara i databasen: *Studion* läser godkända dealerversioner och inget annat ur byggandet.

### Nya rutter i den här delen

| Rutt | Skydd | Rätt | PR |
|---|---|---|---|
| `POST /studio/api/rorelser/justera` | `skyddad` | `innehall.skriva` | 6.6-2 |
| `POST /studio/api/dockbyggen` | `skyddad` | `innehall.skriva` | 6.7-1 |
| `GET /studio/api/dockbyggen/[id]` | `skyddad` | `innehall.lasa` | 6.7-1 |
| `POST /studio/api/dockbyggen/[id]/val` | `skyddad` | `innehall.skriva` | 6.7-4 |
| `POST /studio/api/dockor/[id]/granska` | `skyddad` | `innehall.skriva` | 6.3-4 |
| `POST /studio/api/dealrar/[id]/lage`: ta ur listan, ta tillbaka | `skyddad` | `innehall.skriva` | 6.7-10 |
| `POST /studio/api/dealrar/[id]/radera` | `skyddad` | `person.radera`, samma rätt som för en person | 6.7-10 |
| `POST /studio/api/dockbyggen/[id]/kop` | `skyddad` | `jobb.kopa` | 6.7-6 |

- Ingen ny rutt är `oppen`. *Avbryt* går genom jobbrutten i 6.3-2 och filer genom uppladdningen i 6.3-F5.
- `GET /studio/api/fil/[id]` släpper ut `dockor` och `personer` från 6.3-F5, med prövning av att personen är aktiv.

### Utseendet

| Tas ur `visning/utseende` (läst) | Används till |
|---|---|
| `Sida`, `Stegrad` | Ramen och de fem stegen |
| `Valkort`, `Bildkort`, `Bildval` | Avdelningar, dealrar, bild per vinkel |
| `Segment` | Hand, Blick, Armbåge. Handens storlek |
| `Bekrafta`, `Dialog`, `useKvitto` | Köp, kasta, besked |
| `Knapp`, `Kort`, `Rullista`, `Marke`, `Tomt`, `Fel`, `Vantar` | Resten |

| Saknas | Vad | Förlaga |
|---|---|---|
| `Reglage` | Ett reglage med etikett och värde i ord | casino: `ui/Slider.tsx` |
| `Prisruta` | Pris och tak i USD, räknade ur prislistan med dess datum, krediterna i liten text, vad som skickas, ett kryss, en knapp. Samma ruta för alla köp | games: `studio/personer/Personflode.tsx:469-479` |
| `Jamfor` | Två bilder eller två dockor sida vid sida, samma vinkel | games: `studio/personer/Personprov.tsx` |
| `Filmottagning`, `Jobbrad` | Uppladdning och jobb med förlopp | Byggs av 6.3-F5 och 6.3-2 |

Regler som ägaren märker: en fylld knapp per vy, förval överallt, 44 px tryckyta och lime bara för valt eller nästa steg. Filnamn, nummer och tekniska ord visas aldrig. *Utkast 2* heter *Senaste* och *Förra*. Varje PR med en sida visar två skärmbilder, i dator- och telefonbredd. Förlagan är webbens visning av steg 1 och 2, som ägaren redan har sett.

**Två tittar för ägaren.** Bygget står inte still medan han svarar, och svaret går in i nästa PR med en sida.

| När | Vad han öppnar | Frågan |
|---|---|---|
| Våg 0, efter 6.7-0 | Visningen på webben: kartans högerruta och *Skapa dealer*, klickbara med påhittade uppgifter | Är ordningen rätt? Vad är för mycket? |
| Efter 6.2-1 och 6.7-8 | Studions första sida och den riktiga kartan, på telefon och dator | Snyggt nog? Vad är fulast? |

### Ta bort en dealer (6.7-10)

| Val | Gör | Villkor |
|---|---|---|
| *Ta ur listan* | Dealern går inte att välja i nya spel. Spel som använder den fortsätter. Går att ta tillbaka | Inget. `dealers.status` och studions rätt att ändra den finns (läst) |
| *Radera dealern* | Alla dealerns filer (vyn `dealer_files`, 6.3-F1) begärs bort, och städningen (6.3-F4) tar dem | Inget spel och ingen valbar scen använder den (`lasAnvandning`, 6.2-F3). Annars är knappen låst och säger vilka |

Det gäller också en neutral docka, en påhittad filmdealer och ett misslyckat bygge, som annars aldrig hade gått att ta bort. Vill ägaren få bort en person gäller fortfarande *Radera allt om personen*, som pausar spelen i stället för att vänta på dem.

### Sömmen för en regissör utifrån

Sömmen byggs i 5.1 PR 6a ([plan-5-1](../etapp-5/plan-5-1.md)). Dörren och minnet kommer efter etapp 6.

| Fråga | Svar |
|---|---|
| Var sker valet av variant? | `visning/klippvaljare/valjare.ts` väljer klipp för varje moment. `spel/blackjack/klient/valj-rorelse.ts` ger den momenten, slumpen och vikterna, som räknas ur en frivillig önskan (5.1 PR 6a, inne) |
| Vad skickar en regissör? | En stämning ur `spel/blackjack/kontrakt/onskan.ts`. Aldrig ett klipp, ett id eller en tid |
| Var sätts dörren senare? | Klienten får önskan med bordets presentation och ger den som argument. Väljaren, korten och låsta scener ändras inte |
| Vad fyller etapp 6 i? | `mood`, `steerable`, `frequency` och `description` på varje variant. Kolumnerna finns (läst) |
| Vad provar etapp 6? | *Stämning* i *Spela en hel hand*: *Slump*, *Lugn*, *Glad*, *Spänd*. Studion anropar samma funktion som bordet |
| Vad är låst? | Bara den låsta scenens klipp kan väljas. Saknas önskan gäller slumpen. Väntan på en regissör är alltid noll sekunder |
| Vad får den aldrig se? | Skon och det dolda kortet |

---

## 2. Skärmar, jobb och format

| Slag | Vad | Förlaga | Ny plats |
|---|---|---|---|
| Skärm | Studions första sida | main: `ytor/webb/app/visning/studio/page.tsx` | `ytor/studio/app/page.tsx` |
| Skärm | *Justera* i kartans högerspalt | casino: `dockan/editor/editor.ts:594-690` (drag och ångra) | `ytor/studio/app/(studion)/3-rorelser/justera.tsx` |
| Skärm | Dealrarna och *Ny dealer* | casino: `skapa/SkapaView.tsx` (personkort, nästa steg) | `ytor/studio/app/(skapa-dealer)/1-input/` |
| Skärm | Färdig yta in | games: `studio/personer/Byggko.tsx` | samma mapp, `fardig-yta.tsx` |
| Skärm | Bilder, film och bästa bild per vinkel | games: `studio/personer/Underlag.tsx` | samma mapp, `underlag.tsx` |
| Skärm | Kameran | games: `Underlag.tsx:52-125`, casino: `skanna/SkannaView.tsx` | samma mapp, `kamera.tsx` |
| Skärm | Bygget, steg för steg | casino: `SkapaView.tsx:152-190` | `ytor/studio/app/(skapa-dealer)/2-docka/bygge.tsx` |
| Skärm | Granska | games: `Personprov.tsx`, `Mimikprov.tsx`, `Handstorlek.tsx` | samma mapp, `granska.tsx`. Filen kommer med 6.3-4 och har redan de tre bockarna |
| Skärm | Köp | games: `Personflode.tsx:469-479` | samma mapp, `kop.tsx` |
| Jobb | Dockbygge: kropp, mun, tal, slut | games: `motor/bygg.py`, `motor/bygge/**` | `tjanster/dealerworker/jobb/dockbygge.ts` och `python/bygge/` |
| Jobb | Mätning av bilder och film | games: `motor/{matning,mediapipe_matt,urval}.py` | `tjanster/dealerworker/jobb/matning.ts` och `python/matning/` |
| Jobb | Köpt vy och köpt yta | games: `motor/forlagor/{flode,meshy,budget}.py` | `tjanster/dealerworker/jobb/{vyer,yta}.ts` |
| Format | Receptet för en justering | casino: `dockan/editor/rorelse.ts:96-104` (`Andring`) | `innehall/rorelser/format.ts` |
| Format | Bygget: källa, steg, filer, val | games: `gemensamt/personunderlag.json`, `jobb.json` ur `motor/bygg.py` | `innehall/dockor/byggformat.ts` |
| Format | Vinklar och övningar vid kameran | games: `gemensamt/personunderlag.json` (32 rader, mätt) | `innehall/personer/underlag.ts` (en ny JSON-fil i `innehall` kräver en rad i `granser.json`, läst) |

### Finlir: så räknas en justering

```ts
type Andring = {
  del: 'hand' | 'armbage' | 'blick';
  sida: 'R' | 'L' | null;      // null för blicken
  tid: number;                 // sekunder in i rörelsen
  varar: number;               // mjuk in och mjuk ut
  flytt: [number, number, number];
  huvud: boolean;              // blicken: vrid också huvudet
};
justera(kalla: Rorelse, andringar: readonly Andring[], ny: NyRorelse, matt: Bordsmatt): Rorelse
```

```ts
// innehall/rigg/matjustering.ts: rorelser får inte läsa rigg, men rigg får läsa rorelser (granser.json, läst)
matJustering(figur: Figure, fore: Rorelse, efter: Rorelse): Utfall[]   // begärt mot uppmätt, och handregeln
```

| Avgörande | Skäl |
|---|---|
| Receptet ligger i rörelsens fil, i `gjordUr: { rorelse, version, satt: 'justerad', andringar }` | Då följer det med filens avtryck och behöver ingen egen kolumn |
| En justerad rörelse justeras aldrig en gång till. *Ändra igen* öppnar receptet och räknar om från källan | Inga kedjor och inget som samlar fel |
| `flyttaKort` ska ta en justerad källa. I dag nekar den allt framräknat (läst: `harled.ts`, `inspelad`) | Rättas ett kort följer de kort med som listan säger är framräknade ur det. Antalet läses ur listan. Valet *Gäller också de andra korten* är förvalt |
| Handled, 21 fingerpunkter och kort flyttas ihop | Så gör `flyttad()` i `harled.ts` redan (läst). Den delas ut inom paketet |
| Vikten är noll i första och sista rutan, vid handbytet och från landningen tills handen har släppt | `provaRorelse` kräver att kortet ligger still, och ankaret räknas ur ytterrutorna |
| Blicken flyttar `g`. Med *huvudet följer med* (förval) räknas också `hv` och `hvSen` om | Finns de går de före `g`, och då rör sig bara ögonen (läst: `figure-model.ts`) |
| Skärmen visar det som blev, inte det som begärdes | Armen har gränser. Under hälften av det begärda visas *Armen når inte längre* |
| En justering får aldrig göra en hand eller handled sämre än källan | casino: `kroppens-granser.ts`. Mätningen finns i `figur/hand-rule.ts` |
| Film går inte att finlira. Kortet säger *Flytta snittet* eller *Filma om* | Det finns inga leder i en film |
| Ny version av källan: receptet räknas om och proven körs. Går det inte får valet samma läge som i 6.2-5, *Passar inte längre*, och den gamla varianten ligger kvar | Låsta scener ändras aldrig. Läget finns på valet från 6.2-F1 och skärmen från 6.2-5, så inget byggs två gånger |
| En justerad rörelse sparas med `motions.dealer_id` | Då följer den med när dealern eller personen raderas (6.3-F1) |

**Armbågen.** `figure-model.ts` använder armbågens punkt som startriktning, och för en stående dealer söker `armbagsriktning()` sedan en egen vinkel. En flyttad punkt kan därför ge liten eller ingen effekt (läst, inte mätt). 6.6-F2 mäter det på de rörelser som finns:

- Ger flytten i median minst hälften av det begärda visas armbågen i 6.6-1.
- Annars läggs ett vridtillägg som frivilligt argument till figurmodellen. Den filen är speglad, så ändringen görs i games först och kommer hit genom speglingen. Det är 6.6-3.

---

## 3. Rader ur flyttlistan

Listan *Etapp 6, steg 3* har sju rader (läst). De hör till kön och dealerworkern i 6.4 och till 6.5-F1. **Ingen rad hör till 6.6 eller 6.7.** Två rader används här:

| Rad | Det som gäller här | Ny fil | Sätt | Rader |
|---|---|---|---|---:|
| `services/studio-worker/kinds/snabblage.mjs` | Bara rad 173–233 och 304–359: Pythonsteget får inga hemligheter, dödas i tid och ryms i minnet | `tjanster/dealerworker/steg.ts`, som byggs i 6.5-F1 | används | – |
| `services/studio-worker/lib/runner.mjs` | Livstecken och avbrott mellan stegen | 6.4 äger filen, här bara anrop | 6.4 | – |

Allt annat är nytt i repot. Källorna:

| Källa | Rader (mätt) | Ny fil | Sätt |
|---|---:|---|---|
| games: `motor/**/*.py` | 13 914, varav bygget och mätningen når 8 350 rader i 49 filer (mätt med ett skript som följer importer och filnamn i strängar. Det kan missa en fil som startas på annat sätt) | `tjanster/dealerworker/python/` | ta in det bygget läser med ett kommando som skriver ett kvitto med avtryck, som figurmodellen i 5.1 F5 |
| games: `tester/**/*.py` | 3 001 | samma mapp, `prov/` | flytta de som provar det som tas in |
| games: `motor/forlagor/flode.py` | 815 | `jobb/{vyer,yta}.ts` | skriv om till TypeScript, kön finns där |
| games: `motor/forlagor/{meshy,budget}.py` | 234 + 42 | `tjanster/dealerworker/leverantor/modell.ts` bakom gränssnittet i 6.4-F5. Taken finns i `grund/jobb/kop.ts` | skriv om |
| games: `motor/bygg.py` | 372 | `jobb/dockbygge.ts` | skriv om. Den egna kön och fillåset utgår |
| games: `studio/personer/Personflode.tsx` | 556 | tre skärmar i steg 1 och 2 | skriv om |
| games: `studio/personer/Underlag.tsx` | 472 | `underlag.tsx`, `kamera.tsx` | skriv om |
| games: `Personprov.tsx`, `Mimikprov.tsx`, `Handstorlek.tsx` | 289 + 159 + 77 | `granska.tsx` | skriv om |
| casino: `dockan/editor/rorelse.ts` | 1 392 | `innehall/rorelser/justera.ts` | skriv om fyra funktioner: `vikt`, `medAndringar`, `somDenBlev`, gränserna |
| casino: `dockan/editor/editor.ts` | 1 856 | `justera.tsx` | skriv om draget och ångra. Resten utgår |
| casino: `dockan/editor/kroppens-granser.ts` | 287 | `innehall/rigg/matjustering.ts` | skriv om regeln *inte sämre än förut* |
| casino: `skapa/SkapaView.tsx` | 526 | steg 1 och 2 | bara ordningen och *nästa steg* |
| casino: `lib/skanning/skanning.ts` | 1 923 | – | utgår. Kameran i games är enklare och mäter efteråt |

**Flyttas inte:** grunddockan ur casino, casinos film- och röststeg, och allt som hör till GPU-workern och läppsynken. `motor/bygge/lappsynk/lappformer.py` (486 rader, mätt) flyttas från games: den gör munformer på dockan och använder ingen GPU-kedja (läst).

---

## 4. Databasen

Ledaren delar ut numren på filerna när PR:en är nästa att merga, och på låsklasserna på samma sätt.

| Fil | Vad den gör | PR |
|---|---|---|
| *justerad*, ledaren delar ut numret | Lägger till `justerad` i `motion_versions.derived_by`. Filmklippens kolumn rörs inte | 6.6-F1 |
| *dockbyggen*, ledaren delar ut numret | Skapar `doll_builds` och `doll_build_files`, med rättigheter, och lägger in dem i vyn `dealer_files` och i raderingens lista. Vyn och `erase_person` ersätts i sin helhet, så filen ska ha högst nummer när den mergas ([dorrar-6.md](dorrar-6.md), avsnitt 4) | 6.7-F2 |

| Tabell | Kolumner | `studio` | `dealerworker` |
|---|---|---|---|
| `doll_builds` | id, dealer_id, person_id (får vara tom), source (`surface`, `inputs`), rig_id, hand_profile, created_by, created_at, closed_at | SELECT, INSERT, UPDATE bara `closed_at` | SELECT |
| `doll_build_files` | id, build_id, kind (fri text med formkrav), view, asset_id, job_id, chosen_at, chosen_by | SELECT, INSERT, UPDATE bara `chosen_at` och `chosen_by` | SELECT, INSERT utan valkolumnerna |

- **Varför `doll_builds`:** en köpt vy, en yta och en mätning finns innan dealerversionen finns. `dealer_versions` är fast när den är skriven och kräver rigg, handprofil och mått (läst). I dag har mellanresultaten ingen plats.
- **`dealer_version_checks`** (ansikte, ögon och händer var för sig) är flyttad till databasfilen *person* i 6.3-F1, eftersom godkännandet byggs redan i 6.3-4.
- **Inga fasta listor:** `kind` och `part` prövas mot en lista i koden. En fjärde kontroll kräver ingen ny databasfil.
- **Radering:** privata filer om en verklig person har `person_id` i `assets`. Publika filer hittas genom dealern i `dealer_files`. De nya tabellerna läggs in i raderingens lista ur 6.3, och provet där fäller en tabell som saknas.
- **Köp:** `purchases` får `dealer_id` och frivillig `person_id` i 6.4-F1. Skärmen i 6.7 säljer ändå bara till en person med samtycke. En påhittad figur byggs ur en färdig yta.
- **Inget nytt till webben:** varken `webb` eller `spelserver` får läsa de två tabellerna.
- **`dealers` saknar ägare** (läst). Kolumnen läggs inte till nu, men `skapaDealer()` (en enda, i `innehall/dockor/lagring.ts`, inskriven i 5.1 PR 5a) tar emot en ägare som alltid är Scout. Bolagets egen dealer blir då en ny kolumn och ingen ombyggnad.

| Transaktionslås | Skyddar | Klass |
|---|---|---|
| Per person | Bygge, mätning, köp och radering samtidigt | Personlåset i 6.3 |
| Per bygge | Två val eller två startade byggen | Rad i `doll_builds` med `FOR UPDATE`, ingen ny klass |
| Per dealer | Nästa versionsnummer, och *Lägg ut* | Dealerlåset i 6.1. Ett radlås går inte: dealerworkern får inte ändra i `dealers` (läst) |
| Per rörelse | Nästa versionsnummer på en variant | Dealerlåset. Varianten hör till den dealer som den justerades för |

Ordningen är alltid bolag, person, dealer, bygge, köptak, jobb.

---

## 5. Dörrarna i etapp 4 och 5

| Paket | Funktion | Till | Läge |
|---|---|---|---|
| `grund-konton` | `skyddad(app, { slag, yta, vy, ratt, sok?, indata?, storst? }, gor)`, `provaSida`, `filsvar` | Alla rutter och sidor | Finns |
| `grund-filer` | `bestallTillstand(tx, { slag, personId, sha256, bytes, contentType, skapadAv, nu })`, `slutforUppladdning(tx, { tillstandId, skapadAv, prov, nu })`, `lasFil`, `registreraFil` | Underlag, ytor, resultat | Finns. Arbetet före transaktionen är 6.1-F2, och uppladdningen 6.3-F5 |
| `innehall-rorelser` | `provaRorelse(v)`, `flyttaKort(kalla, mal, matt)`, `baklanges(kalla, ny)` | Finlir | Finns |
| `innehall-rorelser` | `lasSpar`, paketets lista och grafen | Finlir | Finns (5.1 F14 och F15) |
| `innehall-rigg/figur` | `loadFigure`, `poseOfFrame`, `figure.measure()` | Finlir, granska | Finns |
| `innehall-rigg/kontroll` | `kontrolleraLeder(data)`, `kontrolleraHud(data)` | Dockbyggets slutprov | Finns |
| `innehall/rigg/baka.ts` | Bakar en rörelse på en docka | Justerad variant | Finns (5.1 F10) |
| `innehall/dockor/latt.ts` | De två lätta varianterna | Dockbyggets sista steg | Finns (5.1 F10) |
| `visning-scen3d` | `skapaUppspelare(val)`, i dag med bord, bakgrund och kort (läst) | Finlir, granska | Dealern kommer med 5.1 PR 2 |
| `visning-klippvaljare` | `valjKlipp(moment, rader, slump, vikt)`, med en frivillig vikt per rad | Stämningen | Finns (5.1 PR 6a) |
| `grund/jobb` | `bestall`, `koa`, `lasJobb`, `begarAvbrott`, `planera`, `godkannKop` | Alla tre jobben | 6.4-F2 och F5 |
| `innehall/personer` | `kravPerson`, underlag, `taDealerlas` | Underlag, köp, versionsnummer | 6.3-F3 och 5.1 PR 5a |
| `innehall/dockor/lagring` | `sparaDockversion`, `oppenBakning` | Dockbyggets sista steg, ny bakning efter en justering | 6.3-3 och 6.4-1 |

| Saknas | Lösning | PR |
|---|---|---|
| `'justerad'` i `GjordUr.satt`, och ett recept | Ändrat kontrakt, egen PR | 6.6-F1 |
| `handFaults`, `handledensFel` och `HANDLED` släpps inte ut genom `./figur` | Ny dörr `./handprov` som bara läser den speglade filen | 6.6-F2 |
| `flyttaKort` nekar en justerad källa | Tillåt just `justerad` | 6.6-F1 |
| `skapaUppspelare` säger inte var en hand ligger på skärmen och visar inte en ruta som inte är sparad | `visaPose(pose)` och `punkt(del, sida)`. Ändrat kontrakt. **Uppspelaren tar emot en färdig pose.** Studion räknar den med `poseOfFrame` och skickar in den, eftersom spelbordets klient läser samma dörr och aldrig får nå figurmodellen (`nar_aldrig`, läst) | 6.6-F2 |
| Säkerhetsregeln för steg 1 och 2 tillåter inte 3D | `tredimension` för `1-input` och `2-docka`, med ett klickprov med tom konsol | 6.3-3 för båda |
| Ingen sida får använda kameran | `Permissions-Policy: camera=(self)` bara på `/studio/1-input`, `camera=()` på resten | 6.7-5 |
| Dealerworkern får bara läsa personens underlag (läst) | Mätningen skrivs som en fil i `doll_build_files`. Studion sätter `selected` | 6.7-F2 |
| `jobs.payload` och `jobs.progress` rymmer 16 384 tecken och raderas aldrig (läst) | Bara id:n, steg och felkoder. Aldrig namn eller filnamn | 6.7-1 |

---

## 6. Prov

| Utan webbläsare | Vad det visar |
|---|---|
| `justera`: ytterrutor, handbyte och landning är exakt oförändrade | Ankaret håller och klippen går att kedja |
| `justera`: samma recept ger samma avtryck, tom lista ger källan | Går att räkna om |
| `justera` och sedan `provaRorelse` på ett påhittat spår per slag | Ingen variant kan sparas trasig |
| Handen blir aldrig sämre än källan | Gränsen |
| De kort som listan säger är framräknade ur det justerade landar på sina platser. Körs mot de två påhittade smålistorna från plan-6-3 | Härledningen, utan låst antal |
| Slumpade stämningar mot väljaren: bara klipp ur den låsta scenen | Sömmen |
| Varje adress mot varje kontotyp, varje rutt utan inloggning, med fel vy och utan rätt: 401 eller 403 | Behörighet |
| Bygget: omstart mellan varje steg kör om från rätt steg. En ändrad fil stoppar | games: `tester/`, förlagan `motor/bygg.py` |
| Godkännande nekas när en kontroll eller en lätt variant saknas | Ingen halv dealer når kartan |
| Textprovet mot ordlistan för varje fil i `ytor/studio/texter` | Inga tekniska ord |

| Kräver webbläsare | Hur |
|---|---|
| Dra handen, ångra, spela, spara | `prov/klick` med provdocka |
| Bygg, förlopp, granska tre delar, godkänn | `prov/klick` med påhittat jobb |
| Kameran, nekad kamera, flik i bakgrunden stänger kameran | Webbläsarens påhittade kamera |
| Telefonbredd, tangentbord, fokus efter dialog | Samma prov |

| Bara mot en yttre tjänst eller en riktig dator | När |
|---|---|
| Dockbygget i Blender på Linux (oprovat, läst i games) | Containerprovet, före 6.7-1. Filerna ligger i en mapp per jobb som töms (6.4-F3) |
| Ett riktigt köp av en vy och en yta | Efter ägarens ja, en gång var |
| Privat fil till och från lagret med en stor yta | En gång i 6.7-1 |

| Skyddsprov ur gammal kod som följer med | Ursprung |
|---|---|
| Pythonsteget får inga hemligheter, dödas i tid, lämnar inget efter sig | `snabblage` på main |
| Köp utan svar blir *oklart*, köps aldrig om och håller sin reservation | games: `tester/`, och köproven i 6.4 |
| Taken per köp och dygn med två samtidiga beställningar | 6.4, plus ett prov här för vy och yta |
| Bara godkända bilder kan skickas till leverantören | games: `flode.py` |
| Återkallat samtycke eller begärd radering stoppar bygge, mätning och köp, också när jobbet redan står i kön | 6.3, plus ett prov per jobb här |

**Pythonproven i CI.** `ci.test.ts` förbjuder sökvägsfilter och fler `if` i arbetsflödena, och slutjobbet kräver att alla jobb lyckas, så ett överhoppat jobb hade gjort varje annan PR röd (läst). Därför:

- Ett eget jobb som alltid startar. Skriptet `verktyg/pythonprov.ts` jämför med basgrenen och kör proven när något under `tjanster/dealerworker/python` har ändrats, annars säger det varför det inte gör det och slutar grönt. På `main` körs de alltid. Eget prov för båda utfallen.
- Miljön installeras ur den låsta listan i samma jobb. Tiden mäts i 6.7-F4 mot taket på tio minuter per jobb. Räcker det inte delas proven på två jobb.
- Bara 2 av 77 filer i kedjan läser Blenders eget bibliotek, och en av provfilerna nämner Blender (mätt). Det provet körs i containerprovet, inte i CI.
- Ändringen av `ci.yml`, `ci.test.ts` och `verktyg/LAS-MIG.md` går in i 6.7-F4. Ledaren har sagt ja: en PR i taget ändrar de filerna.

Prov med bilder får bara använda påhittade bilder som ritas i provet.

**Namntvätt före första committen (6.7-F4 till F6).** Samma ordning som i förplan 5.1: tvätta kommentarer, prov, filnamn, id:n och JSON först, kör ledarens namnlista, som ligger utanför Git, mot hela ändringen, och låt granskaren köra den mot varje commit i PR:en. Kravet är noll träffar. Historiken skrivs inte om, så ett namn i en enda commit blir kvar.

---

## 7. Leveranser i ordning

Alla radtal är skattade och räknar prov. Flyttad Python räknas för sig.

### Förarbeten som inte syns

| PR | Vad | Väntar på | Samtidigt med | Rader |
|---|---|---|---|---:|
| 6.6-F1 | **Ändrat kontrakt:** `justerad` och receptet i formatet, databasfilen *justerad*, `flyttaKort` tar en justerad källa | Inget. 5.1 F15a (ankaret som fri text) är inne | allt i 6.7 | 300 |
| 6.6-F2 | **Ändrat kontrakt:** dörren `./handprov`, `visaPose` och `punkt` i uppspelaren. Mätningen av armbågen | 5.1 PR 2 och F10 | 6.6-F3 | 350 |
| 6.6-F3 | `innehall/rorelser/justera.ts` och `innehall/rigg/matjustering.ts` | 6.6-F1 | 6.6-F2, 6.7-F1 | 750 |
| 6.7-F1 | `Reglage`, `Prisruta`, `Jamfor` i `visning/utseende`. 6.4-5 och 6.8-3 använder `Prisruta` | Inget. 5.0 PR 6b är inne | allt | 350 |
| 6.7-F2 | **Ändrat kontrakt:** databasfilen *dockbyggen*, `byggformat.ts` och lagringen | 6.3-F1, 6.3-F3, 5.1 PR 5a | Finliret | 600 |
| 6.7-F4 till F6 | Flyttad Python, tre PR:er: kropp och skelett (2 555 rader och omkring 1 000 gemensamma), mun och munformer (3 201), mätning (1 595). F4 har också intagskommandot med kvitto och Pythonjobbet i CI. Granskaren läser kommandot, kvittot och skillnaden mot games, inte varje flyttad rad. Prov följer med | 6.7-F3, 6.5-F1 (`steg.ts`), och att byggkedjan står still i games | Finliret | 300 nya i F4. Flyttat: omkring 8 350 (mätt) och högst 3 001 prov |
| 6.7-F3 | **Nytt beroende:** Blender och två låsta Pythonmiljöer i containern | 6.4-F4 | Finliret | 200 |
| 6.7-F7 | Köp av vyer och yta: två jobb och `leverantor/modell.ts` på köpet i 6.4 | 6.4-F5, 6.7-F2 | 6.7-4, 6.7-5 | 700 |

6.7-F3 går före 6.7-F4. Containern i 6.4-F4 har bara Node och FFmpeg.

### Leveranser som syns

| Ordning | PR | Vad som syns | Väntar på | Samtidigt med | Rader |
|---:|---|---|---|---|---:|
| 0 | 6.7-0 | **Klickbar visning** av kartans högerruta och *Skapa dealer*, i `ytor/webb/app/visning/studio`. Stryks när de riktiga sidorna finns | **Inne (#1391).** Ligger ute under `/visning/studio` | allt | 500 |
| 1 | 6.7-8 | Studions första sida och menyn för de två avdelningarna. Ingen annan leverans skriver första sidan | 6.1-1 | allt | 400 |
| 1b | 6.7-10 | **Dealrarna i biblioteket**, *Ta ur listan* och *Radera dealern* | 6.1-1, 6.2-F3, 6.3-F4, 6.3-3 | allt | 600 |
| 2 | 6.6-1 | **Finlir, titta och prova:** dra hand och blick, ångra, spela med grannarna, jämför. Inget sparas | 5.1 PR 5e, 6.6-F2, 6.6-F3 | 6.7-1 | 950 |
| 3 | 6.6-2 | **Finlir, spara:** ny variant på kortet, bakning som jobb, *Passar inte längre*, de framräknade korten följer med | 6.2-5, 6.4-1 (bakning), 6.6-1 | 6.7-1, 6.7-2 | 850 |
| 4 | 6.7-1 | **Skelett av en färdig yta:** välj fil, bygg, förlopp i fyra steg, avbryt, ta om ett steg | 6.7-F2, 6.7-F4, 6.7-F5, 6.3-3, 6.4-F3 | 6.6-2 | 1 250 |
| 5 | 6.7-2 | **Granska ett bygge:** mimiken i rörelse, jämför med förra bygget, bygg om ett steg. De tre bockarna och *Godkänn* finns från 6.3-4 | 6.7-1, 6.3-4 | 6.6-2, 6.7-4 | 600 |
| 6 | 6.7-3 | Handens storlek i tre val. Ger en ny version och en ny granskning | 6.7-2, 6.4-1 | 6.7-4 | 350 |
| 7 | 6.7-9 | *Stämning* i *Spela en hel hand* | 5.1 PR 6b, 6.2-2 | allt | 250 |
| 8 | 6.7-4 | **Underlag:** bilder och film in, mätning, bästa bild per vinkel förvald, byt bild | 6.7-F2, 6.7-F6, 6.3-3, 6.4-F3 | 6.7-3, 6.7-F7 | 1 400 |
| 9 | 6.7-5 | **Kameran:** guidad skanning, en vinkel i taget | 6.7-4 | 6.7-6 | 850 |
| 10 | 6.7-6 | **Köp vyer:** pris, ja, tak, beställ, godkänn ordningen | 6.7-4, 6.7-F7, 6.4-5, ägarens ja | 6.7-5 | 1 050 |
| 11 | 6.7-7 | **Köp ytan:** välj kvalitet, beställ, granska, vidare till 6.7-1:s bygge | 6.7-6 | 6.6-3 | 650 |
| 12 | 6.6-3 | Armbågen, bara om 6.6-F2 visar att den behöver ett eget tillägg | 6.6-2, ändringen i games | allt | 350 |

| Summa (räknat på skattningar) | Rader |
|---|---:|
| Förarbeten utan flyttad Python | 3 550 |
| Finlir som syns (6.6-1, 6.6-2, 6.6-3) | 2 150 |
| Skapa dealer som syns (6.7-1 till 6.7-7) | 6 150 |
| Studions yta (6.7-0, 6.7-8, 6.7-9, 6.7-10) | 1 750 |
| **Summa** | **13 600** |
| Påslag för rättningar efter granskning | 500 |
| **Med påslag** | **14 100** |

- **Första synliga utan pengar:** 6.7-0, 6.7-8, 6.6-1 och 6.7-1. Ingen av dem köper något.
- **Två spår kan gå samtidigt hela vägen:** finlir (6.6) och skapa dealer (6.7). De rör olika mappar, utom `ytor/studio/sidor.ts`.
- **Granskning:** en granskare per PR. Två på 6.7-F7, 6.7-6 och 6.7-7 (pengar) och på 6.7-F2 (rättigheter och personuppgifter).
- **I hela etappens minsta version (stopp B) ingår 6.7-0, 6.7-8 och 6.7-10.** Att bygga en dealer ingår inte där: det är 6.7-1 och 6.7-2, som byggs direkt efter tillsammans med 6.6-1 och 6.6-2.
- **Skärs först om tiden tryter:** 6.6-3, sedan 6.7-3. 6.7-0, 6.7-1, 6.7-2, 6.7-4, 6.7-5 och 6.7-8 stryks bara av ägaren. Bilder, film och kamera är hans tre sätt att lämna underlag.

**Byggkön medan 6.7-1 väntar på en moln-container:** förvalet är ett kommando på en egen dator som hämtar jobb ur samma kö, med rollen `dealerworker`. Studion märker ingen skillnad. Skälet är att bygget är uppmätt till omkring 189 sekunder på Windows (läst i games) men aldrig kört på Linux, och att en molntjänst kostar varje månad.

---

## 8. Pengar och molnet: kräver ägarens ja

| Vad | När | Skattat belopp |
|---|---|---|
| En egen nyckel hos leverantören av vyer och ytor, med köptak | Begärs vid 6.7-4, behövs i 6.7-6 | 0 för nyckeln |
| Tak: 100 krediter per köp och 400 per dygn hos den leverantören. Filmtjänsten har sin egen rad (6.8) | Samma ja | Högst 400 krediter per dygn |
| Ett provköp av vyer | 6.7-6 | 12 krediter per bildanrop (läst i games), 24 till 36 med omtag |
| Ett provköp av en yta | 6.7-7 | 30 krediter i standard, 40 i hög (läst i games) |
| En hel dealer från bilder | Efter 6.7-7, varje gång | 54 till 64 krediter utan omtag, omkring 1 till 2 USD |
| Dealerworkern i molnet med minne nog för Blender | Efter 6.7-1, om den egna datorn inte räcker | Priset tas fram i 6.4. Fast kostnad varje månad. Inget skapas utan ägarens ja |
| Databasfilerna *justerad* och *dockbyggen* i produktionen | Med 6.6-F1 och 6.7-F2 | 0 |
| Nya miljövärden för dealerworkern | 6.7-1 och 6.7-F7 | 0 |
| Lagring av underlag och ytor | Från 6.7-1 | Under 1 USD i månaden vid tio dealrar |

- Varje köp kräver dessutom ett ja på skärmen, med pris i USD, antal bilder, mottagare och vad som är kvar av dagens tak. Knappen är låst utan aktuellt samtycke och utan fungerande full radering.
- Bara godkända bilder skickas. Filnamn och personens namn skickas aldrig.
- Ett oklart köp köps aldrig om av sig självt och håller sin plats i taket tills det är utrett.
- Genererad film är en annan metod och hör till 6.8.
- **GPU-workern och läppsynkkedjan rörs inte.** Ingen leverans här stänger av, raderar, ändrar eller rullar ut något i dem.

---

## 9. Risker och det som lämnas

| # | Risk | Sannolikhet | Påverkan | Åtgärd |
|---:|---|---:|---:|---|
| 1 | Armbågen går inte att styra med en flyttad punkt | 4 | 2 | Mäts i 6.6-F2. Hand och blick levereras ändå. 6.6-3 står sist |
| 2 | Dockbygget är aldrig kört på Linux | 4 | 4 | Kommando på egen dator först. Containerprov före 6.7-1 |
| 3 | Byggkedjan i games ändras medan den flyttas | 4 | 3 | Flytta när den står still. Lås en version och skriv den på varje dealer |
| 4 | Omfånget är dubbelt mot målbildens tal | 4 | 3 | Minsta versionen i avsnitt 7 är ett helt stopp i sig |
| 5 | Ett recept passar inte den nya rörelsen | 3 | 2 | *Passar inte längre*, och den gamla ligger kvar |
| 6 | Finlir gör skarven mot nästa klipp synlig | 2 | 4 | Vikten är noll i ytterrutorna. Granska spelar alltid med grannarna |
| 7 | Bild på eller namn på en verklig person hamnar i Git, en logg eller ett jobb | 2 | 5 | Bara id:n i jobb och loggar. Påhittade bilder i prov. Slaget personer nekas i publikt lager. Namntvätt före första committen av Pythonkoden |
| 8 | Ett köp dras två gånger | 1 | 5 | Kön, köpnyckeln och taken i 6.4, med prov per köpslag |
| 9 | Personen raderas medan ett bygge pågår | 2 | 5 | Samma lås. Jobbet prövar igen före varje steg och före varje sparad fil |
| 10 | Kopior hos leverantören ligger kvar efter radering | 3 | 4 | Ingen verklig person skickas dit förrän en påhittad figur har raderats hos just den leverantören och svaret är sparat. Går det inte är det ett beslut för ägaren |
| 11 | Ögon och mun ser fel ut trots att alla mått är gröna | 4 | 3 | Ägaren godkänner i rörelse. Bygget godkänner aldrig sig självt |
| 12 | Handens storlek ändrar var fingrarna möter kortet | 3 | 3 | Ny version, ny bakning, ny granskning |
| 13 | Mått ur två filmade förlagor i en publik produkt: rätten är oklar | 3 | 4 | Öppen fråga till ägaren. Förval: måtten används, och handens profiler byts utan ny kod om svaret är nej |
| 14 | Studion blir tung på telefon | 3 | 2 | Granska och spela går på telefon. Finlir säger *Öppna på en dator* under 768 px |

### Lämnas till efter etapp 6

| Vad | Vad som hålls öppet nu |
|---|---|
| Regissören utifrån, dess dörr, minne och chatt | Argumentet i väljaren (5.1 PR 6a) och varianternas fyra fält |
| Bolaget skapar en egen dealer | `skapaDealer()` tar en ägare. Avdelningen går att flytta ut |
| Köpt kropp till en påhittad figur | Databasen tillåter det från 6.4-F1, skärmen gör det inte |
| Enskilda fingrar, axlar och ansiktsuttryck i finlir | `del` i receptet kan få fler ord |
| Att spela in rörelser i studion | Källan `drawn` finns i databasen |
| Röst och läppsynk för en ny dealer | Munformerna byggs på dockan. Kedjan rörs inte |
| Guidning med mätning direkt i kameran | Kräver ett nytt beroende i webbläsaren |
| Rollerna chef och utvecklare delas ut | Rätterna i avsnitt 1 är redan skilda åt |

### Avgjort här, kan ändras av ledaren

| Avgörande | Skäl |
|---|---|
| *Bygg som docka* visas inte förrän 6.7-1 finns | En knapp som leder till ett tomt steg är sämre än ingen |
| En app med två avdelningar, inte två appar | Avsnitt 1 |
| Receptet i filen, inte i en kolumn | Avtrycket täcker det. En databasfil mindre att ändra |
| Tre kontroller sparas i egna rader | Visar vem som godkände vad |
| Mätning efter kameran, inte under | Ingen ny kod i webbläsaren och samma väg för bilder, film och kamera |
