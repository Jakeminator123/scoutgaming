# Förplan 6.3 och 6.4: samtycke, radering, mottagning och jobb

**[dorrar-6.md](dorrar-6.md) går före den här planen där de skiljer sig.** Där står också läget 30 december och ledarens tjugo avgöranden (avsnitt 2), och de gamla PR-namnen.

**Slutsats**

- **Ordningen är låst av en regel:** ingen fil om en verklig person tas emot förrän en påhittad person har raderats helt, i molnet, av dealerworkern. Därför kommer kön och dealerworkern före radering, och radering före den första uppladdningen. Regeln sitter i koden: servern nekar varje tillstånd för en persons fil tills grinden är öppnad (6.3-F5).
- **Ingen leverans här köper något.** Lätta varianter, bakning, film av dockan och beställning av ett klipp kostar 0 hos yttre tjänster. Köpspärren byggs och provas mot en påhittad leverantör och står avstängd tills 6.7 och 6.8.
- **En ny rörelse till en docka kommer ur en fil, ur ett annat kort eller ur finliret.** Studion kan inte hitta på den ur en text. Därför visar ett hål bara de vägar som ger något, och har aldrig en knapp som inte leder någonstans.
- **Två klick ger ett jobb** genom två spärrar i databasen: en nyckel per beställning och högst ett öppet jobb per mål. Den gamla kön hade ingen av dem för sin allmänna väg (läst).
- **Det enda som kostar är dealerworkern på Render:** omkring 25 till 85 USD i månaden (skattat). Ägaren sa ja 1 januari, och tjänsten körs sedan samma dag. Grinden är stängd tills en påhittad person är raderad i molnet.
- **Omfånget är 15 750 rader med prov i 20 PR:er** (skattat), tio som syns och tio förarbeten. Målbildens tal är 3 900 för 6.3 och 6.4 tillsammans. Mest syns i kön, köpspärren och raderingens prov. Minsta version står sist i avsnitt 7.

**Så läses talen:** *mätt* är räknat i filerna, *räknat* är uträknat ur andra tal i planen och *skattat* är en bedömning. *Läst* betyder att jag har öppnat filen. *Antaget* är inte prövat. Inget är kört. "Gamla koden" är commit 09a3002b, "main" är 7aa5d8329.

PR-namnen: `6.3-1` syns, `6.3-F1` är ett förarbete som inte syns. Förarbetet i `skyddad`, journalens ord och `jobb.kopa` bara för `admin` byggs i 6.1-F1 och 6.1-F2.

---

## 1. Vad delen levererar

### Vad ägaren ser och klickar på

| Leverans | Ägaren ser | Ägaren klickar på |
|---|---|---|
| Person och samtycke (6.3-1) | *Skapa dealer*, steg 1: ett kort per person med ett enda läge: *Samtycke saknas*, *Bevis saknas*, *Klar att använda*, *Raderas*, *Raderad* | *Ny person*, läser texten, *Samtycket är lämnat*. Kortet säger *Bevis saknas* tills filen med beviset finns (6.3-3) |
| Radera (6.3-2) | En ruta som säger vad som försvinner: antal filer, dealrar och spel som pausas, och namnen på alla spel som byter namn, per bolag. Sedan förloppet, rad för rad, med det som väntas in | *Radera allt om personen*, skriver personens namn, *Radera för gott* |
| Hos bolaget (6.3-2) | *Pausat: dealern är borttagen. Välj en ny dealer.* | *Välj dealer* |
| Ta emot en docka (6.3-3) | En ruta att släppa filen i. Kontrollen svarar i fliken på några sekunder: grönt, eller en mening per brist som säger följden och nästa steg | *Välj fil*, svarar på *Syns en verklig person?* (förval *Ja*), *Ta emot*. Handens storlek bara när ingen passar av sig själv. Tre bilder kan läggas till |
| Rörelseprov och godkänn (6.3-4) | Dockan vilar, ger ett kort och går hem, i närbild på ansikte, ögon och händer | *Spela igen*, tre bockar, *Godkänn dealern* eller *Godkänn inte* |
| Filmdealer utan docka (6.3-5) | En dealer med namn och tom karta | *Ny filmdealer*. Frågan om en verklig person ställs när filmen släpps, inte här |
| Gör klar rörelserna (6.4-1) | *Rörelserna görs klara*, med förlopp på dealerns kort | *Gör om*, *Avbryt* |
| Beställ ett klipp (6.4-2) | Finns rörelsen men är inte klar för dockan: *Gör klar*. Finns den inte: *Beställ*, med bara de vägar som ger något: *Räkna fram ur ett annat kort*, *Ladda upp en rörelse*, för en filmdealer *Ladda upp film*, och senare köp. Rutan är ifylld: dealer, plats, hand, kort, sätt och kortets direktiv | *Gör klar* eller *Beställ*. Klippet kommer in som *Ny, inte granskad* |
| Filma dockan (6.4-3) | Samma ruta med sättet *Docka filmad* | Samma knapp |
| Beställ variant (6.4-4) | Samma ruta med ett fält: *Vad ska skilja?* Det är ifyllt med kortets direktiv, och texten blir klippets beskrivning. En docka utan köp ger ingen ny rörelse av en text, så rutan visar vägarna som finns: *Ladda upp en rörelse*, *Justera* och senare köpt film | *Beställ variant*, *Välj fil* |
| Beställningar och kostnad (6.4-5) | En lista: nummer, vad, sätt, läge, kostnad och vem som sa ja. Överst: *Köp är avstängt* | Inget att köpa i den här delen |

### Vad som gäller hela vägen

| Regel | Skäl |
|---|---|
| Sätt väljs efter vad dealern har: en docka ger *Dockan i 3D*, en filmdealer ger *Ladda upp film* | En filmdealer har ingen docka att filma. Underlaget [studio-och-kort](../malbild/studio-och-kort.md) föreslår *Docka filmad* också för den (läst) |
| Inget tal, ingen lista av id:n och ingen filtyp för rörelser står i kod, databas eller prov | Ägaren gör om rörelsefilerna. Allt läses ur formatet i paketets lista |
| En person krävs bara när dealern föreställer en | Den neutrala dockan och en påhittad filmdealer behöver inget samtycke |
| **Frågan *Syns en verklig person?* ställs där filen släpps**, vid varje docka, film och bild till en dealer som saknar person, med *Ja* som förval. *Ja* kräver en vald person med samtycke. Journalen säger vem som svarade *Nej* | Ett enda felaktigt nej långt före filen hade gett filer som raderingen aldrig hittar |
| **Ett fel svar går att rätta:** *Knyt till en person* på dealerns kort märker dealern och dess filer och kräver samtycke. Annars finns *Radera dealern* (6.7-10) | Utan rättning blir filerna osynliga för raderingen för alltid |
| *Bygg som docka* visas inte här | Den öppnas i 6.7 |
| GPU-workern, dess kö, platser, nycklar och jobbtyper, och allt i läppsynkkedjan, rörs inte | Ägarens ord. Nya `grund/jobb` får bara inte typerna |

---

## 2. Skärmar, jobb och format

### Skärmar

| Vad | Förlaga | Ny plats | PR |
|---|---|---|---|
| Personer och samtycke | casino: `studion/sidor/components/skapa/SkapaView.tsx` (personkort). Casino har ett ja per skanning (`studion/docker/moln/skanning.mjs`, rad 101–140) och per röst (`personen/tal/rost/egen_rost.py`, rad 75–83), men inget per person. Gamla koden har inget, och i games gäller ja:et bara köpet (sökt) | `ytor/studio/app/(skapa-dealer)/1-input/personer.tsx` | 6.3-1 |
| Radera, med följd och bekräftelse | casino: `lagret/radera-person.ts` (`fragaPerson`, `raderaPerson`), 231 rader (mätt) | samma mapp, `radera.tsx` | 6.3-2 |
| Bolagets text om borttagen dealer | plan 5.3 | bolagets yta i `ytor/webb` | 6.3-2 |
| Ta emot en docka | 5.1 PR 7, casino: `dockan/editor/glbprov.ts` (39, mätt) | samma mapp, `ta-emot.tsx` | 6.3-3 |
| `Filmottagning`: välj, dra, frågan om en verklig person, förlopp, avbryt | Ny. Används också av 6.1-5, 6.4-2, 6.5 och 6.7 | `ytor/studio/delar/filmottagning.tsx` | 6.3-F5 |
| Rörelseprov och godkänn | games: `studio/personer/Personprov.tsx` (289, mätt) | `ytor/studio/app/(skapa-dealer)/2-docka/granska.tsx`. 6.7-2 bygger vidare i samma fil | 6.3-4 |
| Ny filmdealer | Ny | `1-input/filmdealer.tsx` | 6.3-5 |
| `Jobbrad`: läge, förlopp, avbryt, försök igen | gamla koden: `apps/admin/lib/studio-jobs-store.mjs` (lägena) | `ytor/studio/delar/jobbrad.tsx`, och rutterna `GET jobb/[id]` och `POST jobb/[id]/avbryt` | 6.3-2 |
| Beställ och Beställ variant | `malbild/studio-och-kort.md`, avsnitt 3 och 4 | `ytor/studio/app/(studion)/3-rorelser/bestall.tsx` | 6.4-2, 6.4-4 |
| Beställningar och kostnad | casino: `studion/sidor/components/calls/` (348, mätt av läsaren), bara läsvyn | `ytor/studio/app/(studion)/bestallningar/page.tsx`. `Prisruta` kommer ur 6.7-F1 | 6.4-5 |

**Steg 1 är en lista.** 6.3-1 skriver `1-input/page.tsx` med en plats för personer och en lista över sätt att få en *Ny dealer*. 6.3-3, 6.3-5, 6.7-1 och 6.7-4 lägger var sin fil och var sin rad i listan, och skriver inget annat i sidan.

### Jobbtyper

Typerna är en tabell i `grund/jobb/jobbtyper.ts`: försök, tidsgräns, lease och om typen är betald. En ny typ är en rad.

| Jobbtyp | Gör | Yttre tjänst | Kostnad | Försök | Ägarens ja | PR |
|---|---|---|---:|---:|---|---|
| `radera-person` | Tar bort allt om en person | Fillagret. Senare också leverantörerna | 0 | 20, väntan räknas inte | Nej, men bekräftelse på skärmen | 6.3-2 |
| `ta-emot-docka` | Prövar hela filen, tvättar namn ur den, gör de två lätta varianterna och bakar de rörelser som rörelseprovet i 6.3-4 spelar | Nej | 0 | 3 | Nej | 6.3-3 |
| `tvatta-bild` | Tar bort plats och kameradata ur en bild | Nej | 0 | 3 | Nej | 6.3-3 |
| `latta-varianter` | Gör om de två lätta filerna, till exempel när gränsen ändras | Nej | 0 | 3 | Nej | 6.3-3 |
| `baka-rorelser` | Räknar ut rörelser för en docka: en, flera eller alla i listan | Nej | 0 | 3 | Nej | 6.4-1 |
| `filma-docka` | Filmar dockan med mask, en hel tagning, kapad vid ankarna | Nej | 0 | 3 | Nej | 6.4-3 |
| Köpt kropp eller vy | – | Ja | 54 till 64 krediter per dealer, 1 till 2 USD (skattat i games och planerna) | **1** | **Ja, per köp** | 6.7 |
| Köpt film | – | Ja | 28,2 krediter per sekund i 1080p (läst). Skarvprovet omkring 508 krediter, 5 USD (skattat) | **1** | **Ja, per köp** | 6.8 |

**Städningen är ingen jobbtyp.** Dealerworkerns egen slinga kör den i vila, högst en gång per dygn, och tar bort filer som är begärda bort (6.2-4) och filer som ingen rad pekar på. En rad i `studio.jobs` hade krävt ett konto som beställare (`created_by` får inte vara tom) och en rätt att lägga till jobb, som dealerworkern saknar (läst). Två arbetare samtidigt krockar inte: raden i registret låses och hoppas över av den andra.

*Punktbeställning* och *variant* är inga egna jobbtyper. De är en **beställning** som startar det jobb som sättet kräver:

| Sätt | Jobb | Kostnad | I den här delen |
|---|---|---:|---|
| Gör klar: rörelsen finns i listan men är inte bakad för dockan | `baka-rorelser` för en rörelse | 0 | Ja, 6.4-2 |
| Räkna fram ur ett annat kort | `flyttaKort` eller `baklanges` (finns, läst), sedan `baka-rorelser` | 0 | Ja, 6.4-2, bara när härledningen når målet. För hand 3 och 4 gäller målbildens förval tills ägaren svarar (fråga 13 i [målbildens](../MALBILD.md) avsnitt 14): dealern står kvar och visningen gör resten |
| Docka filmad | `filma-docka` | 0 | Ja, 6.4-3 |
| Ladda upp film | Inget jobb. Går till 6.5 | 0 | Knappen kommer med 6.5 |
| Köpt film | Köpt film | krediter | Syns som *Kommer senare* tills 6.8 |
| Ladda upp en rörelse | `baka-rorelser` för den nya rörelsen | 0 | Ja, 6.4-2 |

**Ett hål startar aldrig en bakning av något som inte finns.** Det prövas på servern också. Ger ingen väg något säger kortet *Rörelsen saknas. Lämna den i nästa rörelsepaket eller ladda upp den här.*

**Tid per jobb**

| Jobb | Tid | Märkning |
|---|---|---|
| Baka hela banken | 220 s på en stationär dator, omkring 11 min i molnet | Räknat: 13 754 rutor vid frysningen gånger 16 ms. Tre gånger långsammare i molnet är skattat |
| Filma en tagning på 36 s | 5 till 18 min utan grafikkort | Räknat: 1 080 rutor vid 1 till 4 bilder/s (skattat). Mäts i 5.1 PR 8 |
| Filma ett klipp med grafikkort | omkring 20 s | Räknat ur casino i målbilden |

**`filma-docka` körs först på en egen dator med grafikkort.** Samma program startas där med `--typer filma-docka` och hämtar jobbet ur samma kö. Studion märker ingen skillnad, och det kostar inget. Molnet tar över bara om 5.1 PR 8 visar att det går fort nog. **Personens filer får inte bli kvar där:** varje jobb har en egen mapp som töms när jobbet slutar och vid varje start, och tabellen `job_workdirs` säger vilken arbetare som har haft vad (avsnitt 4). Dockans film sparas som en tagning i 6.5:s form (`film_takes` och snitten), så att det finns ett snittformat och inte två. 6.4-3 väntar därför på 6.5-F3.

### Format

| Format | Vad det bär | Ny plats |
|---|---|---|
| Samtycke | Ändamål, textens version, hur det lämnades, när, bevis | `innehall/personer/format.ts` och `samtyckestext.ts` |
| Mottagning | Brister som koder, triangelantal, bildstorlek, passande handprofil | `innehall/dockor/kontroll.ts` |
| Recept | Mål, sätt och versioner av rörelse, docka, ankare och kamera. Aldrig ett namn | `grund/jobb/typer.ts`, tolkat av `innehall/*` |

**Samtycket har tre ändamål:** *ta emot och bygga*, *visa i spel* och *skicka till en leverantör*. De två första lämnas tillsammans, det tredje för sig, och det byggs i 6.4-5, som är porten till alla köp. Dras det tredje tillbaka stoppas nya köp, och det som ligger hos leverantören raderas där med samma jobb och samma bevis som vid en full radering. Det som redan är hemma ligger kvar. Rutan säger det före trycket. Dras de två första tillbaka är det en radering, med samma knapp och samma ruta. Ett mellanläge där en person har ångrat sig men ändå syns finns inte.

**Ett samtycke utan bevisfil räknas inte.** `kravPerson` nekar det, för tillstånd, jobb och köp. I 6.3-1 sparas bara att texten är läst, när och av vem. **Beviset är den enda fil som tas emot före samtycket**, eftersom det är samtycket: ett undertecknat papper som foto, eller en fil med personens eget ja. Slutanropet skriver fil och samtycke i samma transaktion. Alla andra uppladdningar prövar samtycket två gånger: när tillståndet begärs och när filen registreras.

### Ta emot en docka: vad kontrollen säger

Varje besked säger följden och nästa steg, utan tekniska ord. Textprovet mot ordlistan läser också de här.

| Prov | Besked | Följd |
|---|---|---|
| Hel GLB version 2, allt inbäddat, högst 256 MiB | *Filen går inte att läsa. Hämta den på nytt ur games och försök igen.* | Nekas |
| En skinnad figur, hel ledkedja, unika lednamn, vikter som summerar till 1, högst fyra leder per hörn | *Dockan kan inte röra sig som den är. Gör om den i games, eller välj Bygg som docka när den finns.* | Nekas |
| Lederna som riggen kräver, styrsignaler för blick och mun | *Ögonen eller munnen rör sig inte. Dockan går att titta på men inte att använda.* | Tas emot, går inte att godkänna |
| En handprofil passar | *Händerna känns inte igen, så dealern kan inte dela kort än. Välj handstorlek.* Den närmaste är förvald | Filen sparas och visas stilla. Dealerversionen skrivs när storleken är vald, och händerna prövas i 6.3-4 |
| Lätta varianter: högst 100 000 trianglar, bilder 2048, 3 MB | *Dockan är för tung för en telefon. Gör en lättare i games.* | Nekas av jobbet |
| Texter i filen mot personens namn | *Ett namn togs bort ur filen* | Tvättas, tas emot |

Kontrollen och sparningen är en funktion, `sparaDockversion` i `innehall/dockor/lagring.ts` med prövningen i `kontroll.ts`. `dockbygge` i 6.7 avslutar med samma funktion. Versionsnumret tas under dealerlåset.

- **Ingen version utan vald handprofil** löser en krock: planerna vill visa dockan stilla, men `dealer_versions.hand_profile` får inte vara tom (läst). Filen ligger i registret och beskedet i jobbets svar.
- Filen ska vara den tunga dockan ur steg 1 i games, inte uttaget ur steg 2. Kontrollen räknar om allt själv och litar inte på medföljande uppgifter.
- Dockans avtryck jämförs inte med basdockans. Basdockans avtryck prövas i bakningen (5.1 F10) och gäller källan till rörelserna.

---

## 3. Rader ur flyttlistan

*Etapp 6, steg 3* har sju rader (räknat). Alla hör hit. "Skriv om" gäller en ny fil: de gamla är redan borta ur `main` (läst), och inget som kör rörs. Listan säger att strykningen av GPU-typerna väntar på ägarens ord. Planen stryker inget: de nya filerna tar bara inte med typerna.

| Dagens fil | Rader (mätt) | Ny fil | Sätt | Nya rader utan prov (skattat) | PR |
|---|---:|---|---|---:|---|
| `apps/admin/lib/studio-jobs-store.mjs` | 221 | `grund/jobb/koa.ts` | skriv om. Två klick ger ett jobb på **alla** vägar | 220 | 6.4-F2 |
| `packages/studio-registry/server/studio-jobs-contract.mjs` | 436 | `grund/jobb/{typer,jobbtyper}.ts` | skriv om. De sju gamla typerna följer inte med | 150 | 6.4-F2 |
| `services/studio-worker/lib/queue.mjs` | 206 | `grund/jobb/ko.ts` | skriv om | 230 | 6.4-F2 |
| `test/fixtures/studio-job-queue-sql-checks.mjs` | 214 | `grund/jobb/prov/ko.test.ts` | skriv om till vanliga prov | – | 6.4-F2 |
| `services/studio-worker/lib/config.mjs` | 106 | `tjanster/dealerworker/miljo.ts` | skriv om. Rollkontrollen (rad 101–106) till `grund/databas` | 90 | 6.4-F3 |
| `services/studio-worker/lib/runner.mjs` | 190 | `tjanster/dealerworker/slinga.ts` | skriv om | 230 | 6.4-F3 |
| `services/studio-worker/kinds/snabblage.mjs` | 389, varav 117 används (räknat) | `tjanster/dealerworker/steg.ts` | skriv om bara starten av en underprocess (rad 173–233, 304–359) | 120 | 6.5-F1 |

Tre rader ur etapp 5, steg 1, hör till samma sak och är redan tagna av förplan 5.1 (läst). Här byggs bara det som saknas:

| Dagens fil | Rader (mätt) | Ny fil, byggs av 5.1 | Det som läggs till här | PR |
|---|---:|---|---|---|
| `packages/shared/image-signature.mjs` | 99 | `grund/filer/bildform.ts` (5.1 PR 3a) | JPEG och bilder över 4 096 punkter, som den gamla nekar | 6.3-3 |
| `packages/studio-registry/server/runtime-object-lifecycle.mjs` | 30 | `grund/filer/pekare.ts` (5.1 PR 3a). Den hindrar att en raderad fil används igen | Själva raderingen, i en ny fil: `grund/filer/radering.ts` | 6.3-F2 |
| `packages/presentation/contracts/dealer-identity.mjs` | 39 | `innehall/dockor/kontroll.ts` (5.1 PR 5a) | Mottagningens prov, i samma fil | 6.3-3 |

Från casino och games:

| Källa | Rader (mätt) | Ny fil | Sätt |
|---|---:|---|---|
| casino: `studion/entre/verktyg/dealer.mjs` | 167 | Finns då som `innehall/dockor/latt.ts` (5.1 F10) | inget nytt |
| casino: `lagret/radera-person.ts` och prov | 231 + 182 | `innehall/personer/lagring.ts` (SQL får bara ligga där i `innehall`, läst) | skriv om. Bara frågan, bekräftelsen som gäller en viss plan, och fallen i proven |
| games: `motor/forlagor/budget.py` | 42 | `grund/jobb/kop.ts` | skriv om regeln |
| games: `motor/forlagor/meshy.py` | 234 | – | 6.7. Den har inget anrop som raderar hos leverantören (läst) |

`steg.ts` används också av Pythonstegen i 6.7 och av FFmpeg i 6.5. Det är en fil, och den byggs i 6.5-F1, som inte väntar på något.

---

## 4. Databasen

Två filer, *beställning* och *person*. Ledaren delar ut numret på båda när PR:en är nästa att merga, och på låsklasserna på samma sätt. Klass 1 till 9 är upptagna. Rättigheterna och `matris.ts` ändras i samma commit.

### Filen *beställning*: jobb, beställning och köp (6.4-F1)

| Tabell | Ändring | Skäl |
|---|---|---|
| `studio.orders` (ny) | `id`, `number` (räknas av databasen), `request_key` UNIQUE, `dealer_id`, `person_id` null, `method`, `recipe` jsonb högst 16 384 tecken, `note` null, `plan_hash`, `created_by`, `created_at` | Det gemensamma beställningsnumret, och svaret på två klick |
| `studio.jobs` | `order_id` null, `person_id` null, `target_key` null. UNIQUE (`kind`, `target_key`) där jobbet är köat eller pågår | Raderingen hittar personens jobb. Två flikar kan inte beställa samma mål |
| `studio.film_clips` | `order_id` null | Klippet vet vilken beställning det kom ur. Fältet är lovat i databasfil `060` (läst) |
| `studio.purchases` | `provider_erased_at` null, `provider_erasure` null | Beviset för radering hos leverantören |
| `studio.purchases` | `dealer_id` NOT NULL. `person_id` får vara tom, men bara när dealern saknar person. En spärr prövar det | Skarvprovet i 6.8 görs på en dealer utan verklig person. 6.8-F1 behöver då inte ändra tabellen |
| `studio.purchase_limits` | `approver_id` NOT NULL till `identity.accounts` | Kontot som får säga ja till ett köp |
| `studio.job_workdirs` (ny) | `job_id`, `worker_id`, `opened_at`, `cleared_at` null. En rad per jobb och arbetare | Raderingen vet vilken dator som har haft personens filer och väntar tills den har svarat att mappen är tom. `jobs.worker_id` räcker inte: den skrivs över när en annan arbetare tar om jobbet |

- `person_id` på `purchases` är obligatorisk i dag (läst). `godkannKop` tar dealerns id och ett personbevis eller `null`. Har dealern en person och beviset saknas nekas köpet, både i koden och av spärren.
- 6.7 säljer ändå bara till en person med samtycke: en påhittad figur byggs där ur en färdig yta.
- `note` är texten *Vad ska skilja?*. Den står i en egen kolumn så att raderingen kan tömma den. Jobbens `payload`, `progress` och `last_error` bär bara id:n, tal och koder.

### Filen *person* (6.3-F1)

| Vad | Ändring | Skäl |
|---|---|---|
| `person_consents` | `text_version` och `how`, båda NOT NULL. Tabellen är tom | Studio-kontraktet kräver textens version och hur det lämnades. Schemat saknar båda (läst) |
| `motions.dealer_id` (ny kolumn, får vara tom) | Tomt betyder paketets rörelse, som alla dockor delar. En uppladdad (6.4-2) eller justerad (6.6-2) rörelse har alltid en ägande dealer | I dag bär rörelsen varken dealer eller person (läst), så en persons egna rörelser hade blivit kvar. *Radera* tar nu filen när rörelsen har en ägande dealer och inget annat använder den |
| Spärren *person följer dealer* | En trigger på `dealer_versions`, `motion_bakes`, `motion_versions` (genom `motions.dealer_id`), `film_clips` och `orders`: **privata** filer och beställningen ska ha samma person som dealern | En fil utan person hittas aldrig av raderingen. Det är delens farligaste lucka |
| Vyerna `studio.dealer_files` och `studio.person_files` | `dealer_files`: allt som hör till en dealer: dockor, lätta varianter, bakningar, egna rörelser, film, kortspår och stillbilder. `person_files`: de som bär `person_id`, och `dealer_files` för personens dealrar. *Radera dealern* (6.7-10) använder den första, full radering den andra | En fil i det publika lagret kan aldrig bära en person (`assets_person_private`, läst). `grund/filer` får inte läsa innehållets tabeller, men en vy, som `scene_files` i dag (läst). Varje senare databasfil med dealer och fil lägger till sina tabeller i vyn |
| `person_inputs` | Dealerworkern får lägga till rader (inte sätta `selected`) | Bara den tvättade bilden får en rad. Originalet finns i registret med personens märke tills det är raderat |
| `dealers.person_id` och `assets.person_id` | Studion får fylla ett tomt värde. En trigger nekar varje annan ändring och en publik fil | *Knyt till en person* (6.3-3) |
| `dealer_version_checks` (ny) | `dealer_id`, `version`, `part` (fri text med formkrav), `checked_by`, `checked_at`. Studion får SELECT och INSERT, dealerworkern inget | Ansikte, ögon och händer godkänns var för sig redan i 6.3-4. Flyttad hit från 6.7 |
| Spärren *bara aktiv person* | En trigger på nya rader i `upload_permits`, `assets`, `jobs`, `purchases` och `orders`, och genom dealern på `dealer_versions`, `motion_bakes` och `film_clips`: personen ska vara `active`. Undantag: jobbet `radera-person` | Inget nytt läggs till under en radering. `publish.game_versions` får ingen sådan spärr: triggrar kör med anroparens rätt, och `webb` får inte läsa `persons` (läst) |
| `film_dealer_clips.description` | Spärren på tabellen byts, så att just det fältet får bli tomt och inget annat. Ingen roll får rätten, bara funktionen | Raden är helt fast i dag (läst), och fältet är fri text. En spärr gäller också ägaren |
| `studio.erase_person(person_id, job_id)` | Funktionen *radera en person*, som målbilden avsnitt 7 redan räknar upp bland dem med ägarens rätt. Bara `dealerworker` får köra den | Workern når varken spel, konton eller `persons` (läst) |

**Hela raderingen, i ordning:**

| Steg | Vem | Vad |
|---:|---|---|
| 1 | Studion, en transaktion med personens och dealrarnas lås ensamt | Sätter `erasing`, drar tillbaka samtycket, begär avbrott för personens jobb, köar `radera-person`. Rutten skriver journalen: `innehall/personer` når inte `grund/bolag`, eftersom dealerworkern läser samma fil |
| 2 | Dealerworkern | Anropar `erase_person` genom `korRadering`, som pausar spelen. Först därefter döljs filerna |
| 3 | Dealerworkern | Väntar in jobb som pågår, köp som inte är utredda, det sista tillståndet (högst 15 minuter) och varje arbetare som har haft personens filer och inte har svarat att mappen är tom |
| 4 | Dealerworkern | Begär alla filer i `person_files` bort. Raderar hos leverantörerna, sedan i fillagret, också sökvägar som har ett tillstånd men ingen rad. Läser tillbaka att filen är borta. För en publik fil hämtas också den publika adressen, och steget väntar tills den nekar. Sätter sedan `deleted_at` |
| 5 | Dealerworkern | Anropar `erase_person` igen, som avslutar |

Varje steg går att ta om. Står raderingen still i mer än en timme visar kortet vad den väntar på, till exempel *En dator som har byggt dockan är avstängd. Starta den, så töms den.* Finns datorn inte längre stänger ett kommando raden, med ägarens konto i journalen.

**Kopior på vägen:** en publik fil som hör till en dealer med person sparas med kort livslängd, en timme (ledarens avgörande 30 december, inte mätt). Talet står i samtyckets text. Hur lagret anger livslängden läses i 5.1 F11 (antaget att det går).

**Vad funktionen gör, varje gång den anropas:**

1. Vägrar om personen inte är `erasing` eller om jobbet inte är ett pågående `radera-person` för just den personen.
2. Tar låsen i samma ordning som *Lägg ut*: bolagen i id-ordning, personen, dealrarna. Läser spelen igen efteråt och börjar om om ett nytt bolag har kommit till. Pausar sedan alla spel som visar personens dealer med `paused_by = 'erasure'`, också de som redan är pausade av någon annan.
3. Räknar filer utan `deleted_at` och köp utan `provider_erased_at`. Finns något kvar svarar den med antalen och slutar där.
4. Ger varje spel som visar eller har visat personen, hos alla bolag, ett neutralt namn och en ny adress, och tar bort de gamla adresserna. *Lägg ut* ger spelet scenens namn, och adressen bildas ur namnet, så båda kan bära personens. Det gör den utan att jämföra namn: ett bytt namn kostar lite, ett missat kostar mycket. Spelen läses ur databasen när raderingen körs, och jobbet bär varken deras id:n eller namn (databasfil `068`).
5. Tömmer sedan namn och fri text: `persons.label`, `dealers.label`, `scenes.label` och `scenes.draft` för scener med dealern, de egna rörelsernas `label` och `remarks`, anmärkningar, `note` och beskrivningar, också klippkortens och klippvalens (6.2-F1). Den drar tillbaka dealern och scenen, skriver `person.erased` i journalen med kontot som startade jobbet, och sätter `erased`.

- **Raderna ligger kvar, filerna är borta.** Versionerna är fasta och spelhistoriken pekar på dem. Så är det avgjort i datamodellens fråga 3 (läst), och målbildens rad om raderingen säger samma sak.
- **Samma funktion anropas två gånger, minst en minut isär.** Ett spel som hann läggas ut medan raderingen började pausas då av det andra anropet. När filerna är begärda bort nekar dessutom scenens egen kontroll en ny utläggning, och *Lägg ut* prövar själv att personen är aktiv.
- **Namn hör bara hemma i `label`.** `slug` på personer, dealrar och rörelser går inte att ändra av någon tjänst (läst). Den görs därför av slumpade tecken, aldrig av ett namn.
- **Bolagens spelnamn:** rutan i 6.3-2 visar dem, och alla byts, utan kryssruta. Så är det avgjort 31 december (se [protokollet](../PROTOKOLL.md), Beslut, nummer 17 från den kvällen). Bolaget kan döpa om spelet efteråt. Att vänta på att bolaget gör det själv går inte: då kan ett bolag hålla kvar ett namn hur länge som helst, och den gamla adressen ligger kvar som reserverad (läst). Efter raderingen är den gamla adressen ledig och spärras inte: en spärr hade krävt att den sparades.
- **Varning i förväg:** heter scenen som personen säger steg 4 *Namnet syns för spelare och finns kvar i spelens adresser. Välj ett annat.* Byggs i 6.1-1, vid namnfältet i *Spara scenen*. Steg 4 har inget namnfält än.

### Rättigheter

| Tabell eller funktion | `studio` | `dealerworker` | `webb`, `spelserver` |
|---|---|---|---|
| `orders` | SELECT, INSERT | SELECT | ingen |
| `jobs`, nya kolumner | SELECT, INSERT | SELECT | ingen |
| `job_workdirs` | SELECT | SELECT, INSERT, UPDATE på `cleared_at` | ingen |
| `person_inputs` | som i dag | SELECT, och **ny:** INSERT utan `selected` | ingen |
| `dealers.person_id`, `assets.person_id` | **ny:** UPDATE, bara från tomt | som i dag | ingen |
| `film_clips` | som i dag, och `order_id` vid INSERT | **ny:** INSERT utan granskningens och rättighetens kolumner | som i dag |
| `film_dealer_versions`, `film_dealer_clips` | som i dag | SELECT, som i dag | som i dag |
| `purchases`, nya kolumner | SELECT, UPDATE | SELECT, UPDATE | ingen |
| `purchase_limits` | **smalnar:** SELECT, UPDATE bara på `revision` (behövs för att låsa raden) | SELECT | ingen |
| `person_files`, `dealer_files` | SELECT | SELECT | ingen |
| Klippkorten och klippvalen (6.2-F1) | se 6.2 | ingen | ingen |
| `erase_person` | ingen | EXECUTE | ingen |

- **Dealerworkern skriver klippets rad själv.** Raden, filen och jobbets slut ska ligga i samma transaktion, annars kan ett avbrutet jobb lämna en fil utan rad. Så är det redan för `dealer_versions` och `motion_bakes` (läst). Att klippet blir valt på kartan skriver bara studion. Till dess syns det som *Ny, inte granskad*.
- **Bara ett kommando sätter taket och kontot som får köpa.** I dag får studion ändra taket (läst). Då hade ett fel i studion kunnat höja det.

### Transaktionslås

| Lås | Tas av | Klass |
|---|---|---|
| En person, delat | Alla som sparar något om personen: tillstånd, slutanrop, beställning, workerns sparning | ledaren delar ut numret |
| En person, ensamt | Start av radering och `erase_person` | samma |
| En dealer, ensamt | Den som skriver nästa nummer på dockversionen eller bakningen, *Lägg ut*, klippvalen och `erase_person`. Samma lås som i 6.1 | ledaren delar ut numret |
| Köptaket | Raden i `purchase_limits`, `FOR UPDATE` | ingen klass |

Ordning: bolag, person, dealer, bygge (6.7), köptak, jobb. Båda låsen tas med `taPersonlas` och `taDealerlas` i `innehall/personer/lagring.ts`. Personlåset är ett transaktionslås och inte ett radlås, eftersom PostgreSQL kräver rätten UPDATE för att låsa en rad och `dealerworker` bara får läsa `persons`.

---

## 5. Dörrarna i etapp 4 och 5

### Finns eller är beställt

| Paket | Funktion | Används till | Läge |
|---|---|---|---|
| `grund-konton` | `skyddad(app, { slag, yta, vy, ratt, sok?, indata?, storst? }, gor)`, `provaSida`, `filsvar` | Varje rutt och sida | Finns |
| `grund-filer` | `bestallTillstand`, `hamtaNyckel`, `lasTillstand`, `provaUppladdning`, `slutforUppladdning`, `sistaTillstand`, `lasFil`, `registreraFil`, `skapaPrivatLager` | Uppladdning och utlämning | Finns |
| `grund-bolag` | `skrivJournal(tx, rad)`, `person.erased` | Journalen | Finns. De nya orden kommer med 6.1-F1 |
| `grund-konton` | `skyddad` med `forarbete` | Uppladdningen | 6.1-F2 |
| `innehall-personer/lagring` | `taDealerlas`, `taPersonlas` | Versionsnummer, radering | `taDealerlas` är inskriven i 5.1 PR 5a. `taPersonlas` kommer med 6.3-F3 |
| `grund-databas` | `transaktion`, `Tx`, `Las`, `Lasbevis` | Allt | Finns |
| `innehall-rigg/kontroll` | `kontrolleraLeder(data)`, `kontrolleraHud(data)` | Mottagningen | Finns |
| `innehall/rigg/baka.ts`, `innehall/dockor/latt.ts` | Bakning och lätta varianter | 6.3-3, 6.4-1 | Finns (5.1 F10) |
| `@vercel/blob` | De två fillagren i molnet | 6.3-3 och grinden | 5.1 F11 |
| `innehall-rorelser` | `lasSpar`, paketets lista och spåren i fillagret | 6.3-4, 6.4-1 | F14 är inne. 5.1 F16 |
| `visning-scen3d` | `skapaUppspelare(val)`, i dag med bord, bakgrund och kort (läst) | Rörelseprovet i 6.3-4 | Dealern kommer med 5.1 PR 2 |
| `ytor/studio` | Beskeden i *Prova egen docka*, och rutten `fil/[id]`, som då bara släpper ut rörelser | 6.3-F5, 6.3-3 | 5.1 PR 7 |
| `tjanster/dealerworker` | Kommandot som filmar dockan med mask | 6.4-3 | 5.1 PR 8 |
| `ytor/studio` | Appen, inloggningen, `sida.ts`, `sidor.ts` | Alla skärmar | 5.0 PR 3a, som byggs, sedan PR 4 |
| `grund-publicering` | `lasAnvandning` | Spelen i raderingens ruta | 6.2-F3, före grinden |
| `grund-publicering` | `lasTilldelade`, felkoden `radering_paus`, `pausadAv: 'erasure'` | Bolagets text i 6.3-2 | Finns (#1383) |

### Rutter

Alla är `skyddad` med ytan scout, vyn Utvecklare och en `rutt.ts` bredvid. `person.radera` finns redan i rätterna och hör till vyn Utvecklare (läst). Provet av varje rutt läser den här tabellen, plan-6-1:s och plan-6-4:s.

| Rutt under `/studio/api` | Rätt | PR |
|---|---|---|
| `POST personer` | `innehall.skriva` | 6.3-1 |
| `POST personer/[id]/samtycke`: lämna eller dra tillbaka ett ändamål | `innehall.skriva` | 6.3-1, 6.4-5 |
| `GET personer/[id]/foljd`, `POST personer/[id]/radera` | **`person.radera`** | 6.3-2 |
| `GET jobb/[id]` | `innehall.lasa` | 6.3-2 |
| `POST jobb/[id]/avbryt`. Ett köp som redan är skickat går inte att avbryta | `innehall.skriva` | 6.3-2 |
| `POST filer/tillstand`, `POST filer/[tillstand]/klar` | `innehall.skriva` | 6.3-F5 |
| `GET fil/[id]` | `innehall.lasa` | 6.3-F5 |
| `POST dealrar` | `innehall.skriva` | 6.3-3, 6.3-5 |
| `POST dealrar/[id]/person`: knyt till en person | `innehall.skriva` | 6.3-3 |
| `POST dockor`, `POST dockor/[id]/granska` | `innehall.skriva` | 6.3-3, 6.3-4 |
| `POST dealrar/[id]/gor-klara` | `innehall.skriva` | 6.4-1 |
| `POST bestallningar/plan`, `POST bestallningar` | `innehall.skriva` | 6.4-2 |
| `GET bestallningar` | `innehall.lasa` | 6.4-5 |
| `POST kop/[id]/red-ut`: *Hämta resultatet* eller *Det skickades aldrig* | `jobb.kopa` | 6.4-5 |

### Saknas och byggs här

```ts
// @scout/grund-jobb (6.4-F2)
bestall(tx, { nyckel, dealerId, metod, recept, notering, person, skapadAv, nu }): Promise<{ bestallning; ny: boolean }>
koa(tx, { typ, payload, bestallning, mal, person, efter, skapadAv, nu }): Promise<{ jobb; ny: boolean }>
// Personbevis definieras här med en egen dörr för den som utfärdar det, som bara innehall/personer får läsa
begarAvbrott(tx, { jobbId, kontoId, nu }): Promise<'begart' | 'redan_klart'>
hamta(db, { typer, arbetare, nu }): Promise<Hamtat | null>
livstecken(db, hamtat, progress): Promise<'kvar' | 'avbryt' | 'forlorat'>
vanta(db, hamtat, till: Date): Promise<void>                 // lämnar tillbaka försöket
klart(tx, hamtat, utfall): Promise<void>                     // i samma transaktion som resultatets rad
lasJobb(db, urval), lasBestallningar(db, urval)
farRullasUt(db): Promise<{ ja: boolean; skal: string | null }>

// @scout/grund-jobb, köp (6.4-F5)
planera({ leverantor, recept }): Plan                        // väntat pris, högsta pris, avtryck
godkannKop(tx, { bestallning, plan, dealerId, person: Personbevis | null, kontoId, nu }): Promise<Kop>
markeraSkickat(db, hamtat, kopId), sparaUppgift(db, hamtat, kopId, uppgiftsId), avslutaKop(tx, hamtat, kopId, utfall)
kopLage(db, { leverantor, nu }): Promise<{ avstangt: boolean; anvant; kvar }>
// Leverantörerna ligger i tjanster/dealerworker/leverantor/{film,modell}.ts bakom ett gränssnitt:
// skicka, hamta, radera. Raderingen anropar radera för varje köp

// @scout/innehall-personer/lagring (6.3-F3)
kravPerson(tx, { personId, andamal, nu }): Promise<Personbevis>   // delat lås, aktiv person, giltigt samtycke med bevisfil
skapaPerson, lamnaSamtycke, draTillbaka, raderingsfoljd(db, personId), borjaRadera(tx, { personId, namn, kvitto, kontoId, nu })
korRadering(tx, { personId, jobbId }): Promise<Raderingslage>       // enda anropet av studio.erase_person. SQL får bara ligga i lagring.ts
knytPerson(tx, { dealerIds, personId, nu }, skrivDealer): Promise<void>  // rättar ett fel svar, kräver samtycke. skrivDealer skriver dealerns person
taPersonlas(tx, personId, 'ensamt' | 'delat')

// @scout/innehall-dockor/lagring (6.3-3 och 6.4-1)
skapaDealer(tx, { namn, slag, person, agare: 'scout' })           // en enda, också för film och för 6.7. Inskriven i 5.1 PR 5a
sparaDockversion(tx, ...)                                         // tar dealerlåset, prövar och ger numret
oppenBakning(tx, { dealerId, version }): Promise<number>          // högsta bakningen som ingen scen pekar på, annars en ny

// @scout/grund-filer (6.3-F2)
lager.taBort(path)
begarRadering(tx, { ids }), kvarAttRadera(db, { personId })            // läser vyn person_files, markeraRaderad(tx, id, nu)
sistaTillstandForPerson(db, personId): Promise<Date | null>, foraldralosa(db, { fore })
```

| Avgörande | Skäl |
|---|---|
| `person` i `bestall`, `koa` och `godkannKop` är ett **bevis**, inte ett id. Bara `innehall/personer` kan ge det, och det gäller bara den transaktionen | `grund/jobb` får inte läsa personer (läst i `granser.json`). Ett glömt samtyckesprov blir då ett typfel. Samma mönster som `Lasbevis` |
| Förarbetet i `skyddad`, journalens nya ord och `jobb.kopa` bara för `admin` byggs i 6.1-F1 och 6.1-F2 | De behövs av flera delar och skrivs en gång. Journalens detaljer bär aldrig ett namn |
| `GET /studio/api/fil/[id]` släpper ut `dockor`, `personer` och `filmklipp`, bara till Scouts vy Utvecklare och bara för en aktiv person. Byggs i 6.3-F5 | 6.5 och 6.7 behöver samma sak |
| Ett samtycke eller en radering skrivs i journalen av rutten, inte av `innehall/personer` | Dealerworkern läser samma fil och får aldrig nå `grund/bolag` (`granser.json`, läst) |
| `granser.json`: rader för `studio.orders`, `studio.job_workdirs`, vyerna och dörren som ger bevis. `innehall/personer` stryks ur `vantar` | `vantar` ska vara tom efter etapp 6 |
| Nya läsare av tabeller som redan finns: `innehall/personer` av `studio.dealers` (6.3-F3) och `innehall/dockor` av `studio.scene_versions` (6.3-3) | Mapparna får inte läsa dem i dag (läst), och `npm run granser` blir röd. Regel: den PR som först läser en tabell lägger till läsaren |
| `grund/jobb` läggs i `aldrig_i_webblasaren` fil för fil i 6.4-F2, som `grund/filer`. Bara `typer.ts` och prisrutans rena räkning får nå skärmen | Kontrollen följer inte importer av bara typer (läst), så en fil med bara `Tx` hade annars gått igenom |
| Värdet som öppnar grinden är en miljövariabel i studion, `PERSONFILER_OPPNA`. Saknas den nekar `POST filer/tillstand` varje fil med person, också beviset. Lokalt mot provdatabasen är den satt | Studion rullas ut av sig själv vid merge. Utan spärren hade 6.3-F5 öppnat en väg för en verklig persons film innan raderingen är provad i molnet |

### Så startas ett betalt jobb en gång

Byggs i 6.4-F5 och provas mot en påhittad leverantör.

| Steg | Vad | Skydd |
|---:|---|---|
| 1 | Sidan får en nyckel när rutan öppnas och skickar den med | Andra klicket ger samma beställning tillbaka |
| 2 | Servern räknar planen igen. Skiljer den sig från det visade blir det ett nytt ja | Ingen köper till ett annat pris |
| 3 | Beställning, jobb och köp (`approved`) skrivs i en transaktion, under köptakets lås. **Har samma mål ett köp i `submitted` eller `unknown` nekas det nya:** *Ett tidigare köp är inte utrett. Hämta resultatet eller säg att det aldrig skickades.* | Två köp kan inte tillsammans gå över taket, och samma sak betalas inte två gånger medan den första är oklar |
| 4 | Dealerworkern byter `approved` till `submitted` och **sparar det före anropet** | Den gamla koden väntade inte på att det var sparat (läsarens underlag) |
| 5 | Leverantörens nummer sparas direkt efter svaret | Efter en omstart hämtas resultatet, utan nytt köp |
| 6 | `submitted` utan nummer efter en omstart blir `unknown` | Skickas aldrig om av sig självt och räknas med högsta priset mot taket |
| 7 | En människa reder ut: *Hämta resultatet* eller *Det skickades aldrig* | En omtagning är ett nytt köp med ett nytt ja |

### Så hämtas ägarens ja före det första köpet

| Ordning | Vad | Vad som händer utan det |
|---:|---|---|
| 1 | Ledaren frågar med belopp: nyckel, tak per köp och tak per dygn | Inget byggs färdigt för köp |
| 2 | Nyckeln läggs i dealerworkerns miljö | Jobbtypen startar inte |
| 3 | Ett kommando skriver taket och vilket konto som får säga ja | Saknad rad nekar varje köp. Studion visar *Köp är avstängt* |
| 4 | Personen har lämnat samtycke till *skicka till en leverantör*, och en påhittad figur har raderats hos just den leverantören med svaret sparat som bevis | Knappen är låst och säger varför. Går det inte att radera där är det ett beslut för ägaren, inte en rad i samtycket |
| 5 | På skärmen: väntat pris, högsta pris, kvar i dag, vad som skickas och till vem, och ett tomt kryss. **Beloppen står i USD**, med krediterna i liten text | Knappen *Beställ för högst 5 USD* är låst |

---

## 6. Prov

### Utan webbläsare

| Prov | Var | KRAV |
|---|---|---|
| Två arbetare får aldrig samma jobb. En sen arbetare ändrar inget. Ett betalt jobb köas aldrig om | `grund/jobb/prov/ko` | 6 |
| Samma nyckel två gånger samtidigt: en beställning, ett jobb. Två nycklar för samma mål: en nekas | `grund/jobb/prov/koa` | – |
| Processen dör före, under och efter anropet, i varje steg: högst ett anrop. En påhittad leverantör räknar | `grund/jobb/prov/kop` | 8 |
| Två köp som ryms var för sig men inte ihop: ett nekas. Saknad takrad nekar. `unknown` räknas med högsta pris | samma | 7, 8 |
| Köp av ett konto som inte är det utpekade, eller med ändrad plan, nekas | samma | – |
| Samma mål i två flikar, och leverantören svarar för sent: det andra köpet nekas tills det första är utrett | samma | 8 |
| Ett hål utan rörelse startar aldrig en bakning, inte heller när rutten anropas direkt | `grund/jobb/prov/koa`, `ytor/studio/prov` | – |
| Utan samtycke, eller med samtycke utan bevisfil: inget tillstånd, inget jobb, inget köp. Återkallat medan jobbet står i kön: startar inte | `innehall/personer/prov` | – |
| Grinden stängd: varje tillstånd med person nekas, också beviset | `ytor/studio/prov` | – |
| *Knyt till en person*: dealerns gamla filer hittas av raderingen, och ett ifyllt värde går inte att ändra | `innehall/personer/prov` | – |
| **En hel person raderas:** underlag, docka, lätta filer, bakningar, egna rörelser, film, originaltagning, rutorna runt snitten, stillbild, samtycke och bevis. Grannens filer ligger kvar | `tjanster/dealerworker/prov/radera` | 1, 9 |
| Raderingen avbryts efter varje steg och tas om. Slutet är detsamma | samma | 9 |
| Arbetaren dödas mitt i ett jobb: mappen töms vid nästa start, och raderingen blir inte klar förrän den har svarat | `tjanster/dealerworker/prov` | 9 |
| Raderingen väntar tills det sista tillståndet har gått ut, också för filer som aldrig registrerades | samma | 1 |
| Ett jobb som sparar medan raderingen startar: antingen är filen med i raderingen eller så sparas den inte | samma, två anslutningar | 9, 13 |
| **Raderingens lista:** varje kolumn i databasen som pekar på en person, en dealer eller en fil står i listan med ett sätt. En ny tabell utan rad är rött | `grund/databas/prov` | – |
| Efter raderingen: personens namn finns inte i någon kolumn i databasen. Provet söker i alla textkolumner, också spelens namn och adresser, gamla som nya, för ett Scoutspel som *Lägg ut* döpte efter scenen | samma | – |
| Dealerworkern når inte spel, konton eller pengar. Bara den kör `erase_person`. Studion kan inte ändra taket | `roller-matris`, `roller-nekas` | – |
| Städningen rör aldrig en fil med rad, eller en fil vars tillstånd gäller | `grund/filer/prov` | 13 |
| Mottagningen: en påhittad GLB per brist. Namn i filen tvättas. SVG nekas. Bildens platsdata är borta | `innehall/dockor/prov`, `grund/filer/prov` | 3, 4 |
| Bakningen läser en påhittad lista med en okänd rörelse, ett annat antal och en annan längd | `tjanster/dealerworker/prov` | – |
| Stoppbudgeten: klart, avbrutet, sparat och borta ur kön före tjänstens egen gräns | samma | – |
| Utrullningen nekas när ett betalt jobb är köat eller pågår, och när kön inte går att läsa | `verktyg/utrullning.test.ts` | 15, 16 |
| Varje rutt: utan session, fel vy, utan rätt och fel ursprung. Provet läser tabellerna över rutter, så en rutt utan rad fälls | `ytor/studio/prov` | – |

### Kräver webbläsare

| Prov | PR |
|---|---|
| Ny person, läs texten, lämna samtycke. Utan det är *Ta emot* låst och säger varför | 6.3-1 |
| Radera: rutan visar följden, fel namn låser knappen, förloppet går klart, kortet blir *Raderad* | 6.3-2 |
| Bolaget ser *Pausat: dealern är borttagen* och kan inte öppna spelet | 6.3-2 |
| Ta emot en påhittad GLB: grönt, varje brist, avbruten uppladdning, omladdad sida | 6.3-3 |
| Rörelseprovet spelar och *Godkänn* låser upp dealern i *Studion* | 6.3-4 |
| Dubbelklick på *Beställ*, och samma beställning i två flikar | 6.4-2 |
| *Gör klar* på en rörelse som inte är bakad. Ett hål visar bara vägar som ger något, och direktivet är ifyllt | 6.4-2 |
| Telefonbredd, tangentbord och fokus efter en ruta | alla |

### Bara mot en yttre tjänst

| Prov | Mot | När | Kostnad |
|---|---|---|---:|
| Ladda upp, läs, radera, läs igen: borta | Fillagret | Före 6.3-3 | under 1 USD |
| **En påhittad person raderas helt i molnet.** Den publika adressen ska neka innan raderingen räknas som klar | Fillagret, databasen, Render | Efter 6.3-2, före den första riktiga filen | 0 |
| Minne och tid för lätta varianter av en tung docka, 56,5 till 76,5 MB (mätt) | Render | I 6.4-F4, först i en container med begränsat minne | ingår |
| Radering hos leverantören av kroppar och av film, med en påhittad figur | Leverantörerna | Innan en verklig person skickas dit | Ett litet köp av en påhittad figur, inte läst |

### Skyddsprov ur den gamla koden som följer med

Fallen skrivs om. Filerna flyttas inte.

| Ursprung | Rader (mätt) | Fall som ska överleva |
|---|---:|---|
| `services/studio-worker/test/worker.test.mjs` | 333 | Avbryt vid livstecken, tre missade livstecken, död process, stopp med och utan nåd, loggen bär bara säkra värden |
| `…/shutdown-and-storage.test.mjs`, `…/shutdown-budget.test.mjs` | 173 + 112 | Lagringsfel stoppar steget, stopp under hämtning lämnar tillbaka jobbet, tidsbudgeten går ihop |
| `…/contract.test.mjs` | 86 | Varje typ har gränser för försök, lease och tid |
| `test/fixtures/studio-job-queue-sql-checks.mjs` | 214 | Hela kön mot riktig PostgreSQL |
| `apps/admin/test/jobs/studio-jobs-api.test.mjs` | 118 | 401, 403, avbryt en gång, 409 på avslutat jobb |
| `apps/admin/test/dealers/dealer-lifecycle.test.mjs` | 767 | Fem fall: tillståndet håller filen i 15 minuter, raderingen är sparad före anropet, leverantörsfel tas om, gammalt tillstånd väcker inget, två raderingar ger en |
| `apps/admin/test/dealers/dealer-forge.test.mjs` | 793 | Sex fall: dubbelklick betalar en gång, ett fel i varje steg betalar högst en gång, okänt utfall skickas inte om, bara ett säkert nej är ett avslag, sen sparning nekas vid radering, död arbetare blir okänt |
| `apps/admin/test/admin/studio-admin-api.test.mjs` | 326 | Tre fall om förarbete, rad 285, 302 och 316. Följer med 6.1-F2 |
| casino: `lagret/tester/radera-person.test.ts` | 182 | Allt om personen försvinner, namngrannen och kostnaderna ligger kvar, en ändrad plan tar ingenting |

`studioJobErrorText` i den gamla koden tar inte bort hemligheter ur feltexten, fast kommentaren säger det (läst). Den nya kön sparar bara en kod ur en fast lista.

---

## 7. Leveranser i ordning

Alla radtal är skattade och räknar prov.

### Förarbeten som inte syns

| PR | Vad | Väntar på | Samtidigt med | Rader |
|---|---|---|---|---:|
| 6.4-F1 | **Ändrat kontrakt:** databasfilen *beställning* med rättigheter, också köp per dealer och `job_workdirs` | Inget. Nummer vid merge | 6.3-F2 | 600 |
| 6.4-F2 | `grund/jobb`: kön, köandet, beställningen, avbryt | 6.4-F1 | 6.3-F1, 6.3-F2 | 1 000 |
| 6.4-F3 | Dealerworkerns skal: start, miljö, slinga, stopp, logg, och en mapp per jobb som töms. Kör på egen dator, och läggs in i startprogrammet med den lokala filklienten | 6.4-F2 | 6.3-F1 till 6.3-F3 | 950 |
| 6.4-F4 | Container med Node och FFmpeg, `farRullasUt` i utrullningen, minnesprov. Inget skapas i molnet. **Inte med i köns led:** datorn saknar ett containerprogram, så jobbet `dealerworker` i CI provar den (ledarens avgörande 21 i [dorrar-6.md](dorrar-6.md)). Inne (#1547) | 6.4-F3 | 6.3-F3, 6.3-1 | 350 |
| 6.3-F1 | **Ändrat kontrakt:** databasfilen *person* med `erase_person`, spärrarna, vyerna, `motions.dealer_id`, spelens namn, `dealer_version_checks` och raderingens lista | 6.4-F1 | 6.4-F2, 6.3-F2 | 1 100 |
| 6.3-F2 | Radering i `grund/filer`: ta bort, begär, lista per person och dealer, föräldralösa, livslängden på publika filer | inget | 6.4-F1, 6.4-F2 | 600 |
| 6.3-F3 | `innehall/personer`: format, kontroll, lagring, beviset, `korRadering` och `knytPerson` | 6.3-F1, 6.4-F2 (typen för beviset) | 6.4-F3, 6.4-F4 | 650 |
| 6.4-F5 | Köpspärren mot en påhittad leverantör, också ett oklart köp av samma mål | 6.4-F2, 6.3-F3 | 6.3-2 till 6.3-5 | 800 |
| 6.3-F4 | Städningen i dealerworkerns slinga, en gång per dygn: begärda bort och föräldralösa | 6.4-F3, 6.3-F2 | 6.3-3 till 6.4-5 | 350 |
| 6.3-F5 | **Uppladdningen:** `Filmottagning` med frågan om en verklig person, rutterna för tillstånd och slutanrop, spärren tills grinden är öppen, och `fil/[id]` för dockor, personer och filmklipp | 6.1-F2, 6.3-F3, 5.0 PR 4. Är rutten `fil/[id]` ur 5.1 PR 7 inte inne skapas den här | 6.3-1, 6.3-2 | 550 |

### Leveranser som syns

| Ordning | PR | Vad som syns | Väntar på | Samtidigt med | Rader |
|---:|---|---|---|---|---:|
| 1 | 6.3-1 | **Personer och samtycke.** Inga filer än | 6.3-F3, 6.1-F1, 5.0 PR 4 | 6.4-F4, 6.3-F2 | 650 |
| 2 | 6.3-2 | **Radera allt om en person**, förloppet, bolagets text | 6.3-1, 6.2-F3 (`lasAnvandning`), 6.4-F3, 6.3-F2, 5.3 PR 1. Etapp 4 steg 5 är inne | 6.4-F5, 6.3-5 | 1 350 |
| – | *Grind* | *Dealerworkern står på Render, och en påhittad person är raderad i molnet. Först då sätts värdet som öppnar för personers filer* | 6.3-2, 6.4-F4, 5.1 F11, ägarens ja. Allt är inne, hans ja kom 1 januari och tjänsten körs. Kvar: raderingen av en påhittad person | – | – |
| 3 | 6.3-5 (inne) | **Ny filmdealer utan docka** | 6.3-1, 5.1 PR 4b och 5a | 6.3-2, 6.3-3 | 450 |
| 4 | 6.3-3 | **Ta emot en färdig docka**, med bevis, tre bilder, handstorlek och *Knyt till en person* | Grinden, 6.3-F5, 5.1 F10 och PR 5a | 6.3-5, 6.4-F5 | 950 |
| 5 | 6.3-4 | **Rörelseprov och godkänn**, med tre bockar | 6.3-3, 5.1 PR 2 och F16 | 6.4-1 | 950 |
| 6 | 6.4-1 | **Rörelserna görs klara** från studion, med förlopp och avbryt | 6.3-3, 5.1 F16 och PR 5a | 6.3-4 | 700 |
| 7 | 6.4-2 | **Beställ ett klipp** från kartan: *Gör klar*, *Räkna fram*, *Ladda upp en rörelse*. Ifyllt med kortets direktiv | 6.4-1, 6.2-2, 6.3-F5. 5.1 F14 är inne | 6.4-3 | 1 450 |
| 8 | 6.4-3 | **Docka filmad** som sätt | 6.3-5, 6.4-2, 6.5-F3, 5.1 PR 8 | 6.4-4 | 850 |
| 9 | 6.4-4 | **Beställ variant**, med vägarna som ger något | 6.4-2 | 6.4-5 | 650 |
| 10 | 6.4-5 | **Beställningar och kostnad**, köprutan låst, *Red ut* ett oklart köp, och samtycket till *skicka till en leverantör*, som raderar där när det dras tillbaka | 6.4-2, 6.4-F5, 6.7-F1 | 6.4-4 | 800 |

| Summa (räknat på skattningar) | Rader |
|---|---:|
| Förarbeten, 6.3-F1 till F5 | 3 250 |
| Förarbeten, 6.4-F1 till F5 | 3 700 |
| Samtycke, radering och mottagning, 6.3-1 till 6.3-5 | 4 350 |
| Jobb och beställning, 6.4-1 till 6.4-5 | 4 450 |
| **Summa** | **15 750** |

- **Den neutrala dockan får gå före grinden.** Den har ingen person. 6.3-3 går därför att prova hela vägen med den medan grinden väntar.
- **Inget nytt beroende behövs.** `@vercel/blob` kommer med 5.1 F11, och `sharp` och `gltf-transform` finns i `tjanster/dealerworker` (läst).
- **Förarbetena, utom 6.3-F5, får börja nu**, medan etapp 5, 6.1 och 6.2 pågår. De rör `grund`, `innehall/personer` och `tjanster/dealerworker`, inte ytan.
- **Två spår samtidigt:** kön (6.4-F1, 6.4-F2, 6.4-F3, 6.4-F4) och personen (6.3-F2, 6.3-F1, 6.3-F3, 6.3-1). De möts i 6.3-2.
- **Granskning:** en granskare per PR. Två på 6.3-F1 (de nya rättigheterna är godkända av ledaren med det villkoret) och 6.3-2 (personuppgifter och ägarens rätt) och på 6.4-F5 (pengar).
- **Minsta version:** 6.4-F1 till F4, 6.3-F1 till F5, 6.3-1 till 6.3-4 och 6.4-1, 10 750 rader (räknat på skattningarna). Då går det att ta emot, använda och radera en dealer. 6.3-F4 hör dit: utan den blir raderade klipp kvar i lagret.
- **6.4-2 är nära gränsen 1 500 rader.** Går den över delas den, och *Ladda upp en rörelse* går för sig direkt efter. *(Ersatt 31 december: se [protokollet](../PROTOKOLL.md), Beslut, nummer 13 från den kvällen.)*
- **FFmpeg i containern (6.4-F4)** följer ledarens svar på samma fråga som 6.5-F1 ([plan-6-3](plan-6-3.md), avsnitt 7): programmet är inget nytt beroende i `AGENTS.md`:s mening, så det går in med 6.4-F4, med låst version och en rad i PR-texten.
- **Skärs först:** 6.4-3 och sedan 6.4-5. **6.4-2 och 6.4-4 stryks bara av ägaren**, som har bett om dem. 6.4-5 och 6.4-F5 måste vara inne före det första köpet i 6.7.

### Vad de andra delarna får härifrån

| Del | Får | Ur |
|---|---|---|
| 6.2 | `bestall.tsx` att öppna från kartan, `order_id` på klippet | 6.4-2 |
| 6.5 | `Filmottagning`, `kravPerson`, rätten att skriva klippets rad som worker | 6.3-F5, 6.3-F3, 6.4-F1 |
| 6.6 | `baka-rorelser` för en enda rörelse, och den ägande dealern på en egen rörelse | 6.4-1, 6.3-F1 |
| 6.7 | Kön, köpspärren, filrutten, `granska.tsx` och raderingens lista | 6.4-F2, 6.4-F5, 6.3-F5, 6.3-4, 6.3-F1 |
| 6.8 | Köpspärren och beställningen med flera tagningar | 6.4-F5, 6.4-2 |

6.3-4 godkänner med tre bockar från början, ansikte, ögon och händer. 6.7-2 lägger bara till det som ett bygge behöver.

---

## 8. Pengar och molnet: kräver ägarens ja

| När | Vad | Belopp | Märkning |
|---|---|---|---|
| Före 6.3-1 | Samtyckets text. Ägaren läser och godkänner den. *(Ändrat 31 december: 6.3-1 byggs med texten som utkast, se [protokollet](../PROTOKOLL.md), Beslut, nummer 14 från den kvällen.)* Den säger hur länge en kopia kan leva i nätet (en timme, inte mätt) och i databasens historik | 0 | – |
| Före 6.3-1 och 6.3-2 | Databasfilerna *beställning* och *person* i produktionen | 0 | – |
| Efter 6.3-2 (grinden) | **Dealerworkern skapas på Render**, som en tjänst utan öppen port | 2 GB: omkring 25 USD i månaden. 4 GB: omkring 85 USD | Skattat ur minnet. Priset läses hos Render innan frågan ställs, och minnet mäts i 6.4-F4 |
| Samma ja | Dealerworkerns miljö: databasadress och nyckel till det privata lagret. Efter provet: värdet i studion som öppnar för personers filer | 0 | – |
| Före 6.3-3 | Studions nyckel till det privata lagret | 0. Lagren har redan ägarens ja | Läst |
| Från 6.3-3 | Lagring av dockor och bilder | Under 1 USD i månaden vid tio dealrar | Skattat |
| Varje utrullning av dealerworkern | För hand, låst till en commit | 0 | – |
| **Inte här** | Köp av kropp (6.7) och film (6.8) | 1 till 2 USD per dealer. Skarvprovet omkring 5 USD | Skattat |

- **Börja med 2 GB.** En färgbild på 8 192 gånger 8 192 punkter tar 268 MB uppackad (räknat), och en docka har flera. Räcker det inte är 4 GB nästa steg, och det säger ledaren till om särskilt eftersom det går över 50 USD i månaden.
- **Alternativ utan kostnad:** dealerworkern på en egen dator. Det duger för allt utom raderingen. En radering får inte vänta på att en dator är på, så tjänsten måste finnas innan den första riktiga personen tas emot.
- **GPU-workern och läppsynkkedjan:** inget här startar, stoppar, ändrar eller raderar något i dem.

---

## 9. Risker och det som lämnas

| # | Risk | Sannolikhet | Påverkan | Åtgärd |
|---:|---|---:|---:|---|
| 1 | En fil om en person saknar personens märke och blir kvar efter raderingen | 3 | 5 | Spärren *person följer dealer*, raderingens lista och provet som söker i allt |
| 2 | En kopia ligger kvar hos en leverantör | 3 | 4 | Raderingen blir inte klar utan bevis per köp. Ingen verklig person skickas till en leverantör förrän en påhittad figur har raderats där |
| 3 | Namnet finns kvar i databasens historik efter raderingen | 4 | 3 | Historiken tar slut efter en viss tid (antaget, läses hos Neon). Samtyckets text säger den tiden |
| 4 | En privat fil ligger kvar på en disk: webbfunktionens en stund, den egna datorns tills den startas igen | 3 | 4 | Registret prövas före varje utlämning. Den egna datorn har en mapp per jobb, och raderingen väntar på dess svar |
| 5 | Ett namn hamnar i fri text: spelnamn, scennamn, anmärkning | 4 | 3 | Funktionen tömmer det studion äger, och byter namn och adress på varje spel som visar eller har visat personen, hos alla bolag |
| 6 | Två klick ger två köp | 1 | 5 | Nyckel, mål och tak i databasen, provat med två anslutningar |
| 7 | Dealerworkern får slut på minne | 3 | 3 | Mäts i 6.4-F4. Ett jobb i taget. Betalda jobb köas aldrig om |
| 8 | `erase_person` har ägarens rätt och pausar fel spel | 2 | 5 | Kräver ett pågående jobb för personen, två granskare, prov med grannens spel |
| 9 | Ägaren gör om rörelserna medan 6.4-1 till 6.4-4 byggs | 5 | 2 | Allt läser listan. *Gör om* räknar ut alla rörelser igen |
| 10 | Filmning av dockan går för långsamt utan grafikkort | 4 | 2 | Egen dator med samma kö |
| 11 | Handprofilen passar inte en mottagen docka | 4 | 3 | Den närmaste är förvald och går att byta. Händerna granskas i 6.3-4. Fler val i 6.7-3 |
| 12 | Leveranser i etapp 5 blir sena: 5.1 F10, F11, F16, PR 7 och 8 | 3 | 3 | Förarbetena utom 6.3-F5, och 6.3-1, väntar inte på dem |
| 13 | Arbetarens frågor håller databasen vaken dygnet runt | 4 | 2 | Glesare frågor i vila. Spelservern håller den troligen vaken ändå (antaget) |
| 14 | Omfånget är fyra gånger målbildens tal | 4 | 3 | Minsta versionen i avsnitt 7 är ett helt stopp i sig |

### Avgjort här, kan ändras av ledaren

| Avgörande | Skäl |
|---|---|
| Kön och dealerworkerns skal flyttas från 6.4 till före 6.3 | Raderingen körs av dealerworkern |
| *Dra tillbaka samtycket* och *radera* är samma knapp | Ett val i stället för två, och inget mellanläge |
| Beställningen är en tabell, inte ett nummer räknat ur nyckeln | En beställning har flera jobb, ett nummer att visa och en text som ska gå att tömma |
| Intaget av rörelsepaketet förblir ett kommando | Listan ligger i Git och går genom en PR. Det som blir jobb är bakningen efteråt |
| Den som tar emot en docka får också godkänna den | Få personer. Journalen visar vem |
| Tvättade bilder ersätter originalet, som raderas | Platsdata ska inte ligga kvar någonstans |

### Öppet för ägaren

| Fråga | Förval tills svaret kommer |
|---|---|
| Räcker en text på skärmen som samtycke, eller ska det finnas en fil som bevis? | En fil krävs, till exempel ett undertecknat papper som foto. Utan den tas inga andra filer emot |
| Vilket konto får säga ja till köp? | Ägarens eget, och bara det |

### Lämnas till efter etapp 6

| Vad | Vad som hålls öppet nu |
|---|---|
| Bolaget skapar en egen dealer | Personen och samtycket hör till Scout. En ägare på dealern är en kolumn senare |
| Köpt kropp till en påhittad figur | Databasen tillåter det från 6.4-F1. Skärmen i 6.7 säljer bara till en person med samtycke |
| Regissören utifrån | Sömmen byggs i 5.1 PR 6a, inte här. Klippet bär sin beställning, och inget här väljer klipp åt spelet |
| Personen själv lämnar samtycke genom en egen länk | `how` är fri text med formkrav |
| Fler arbetare samtidigt | Kön klarar det. Tjänsten körs med en |
