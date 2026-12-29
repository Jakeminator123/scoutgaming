# Spelarens flöden i gamla koden (commit 09a3002b)

## Slutsats

- Spelaren väljer **bolag, bord, dealer** utan konto. Inloggningen kommer först när bordet öppnas, och sedan går spelaren tillbaka till samma bord.
- Det finns ingen separat väntskärm eller entrésida vid bordet. Entrén är startsidan. Väntan är en rad text över bordet.
- Felen är många och mest rimliga, men flera säger bara "ladda om" eller "finns inte".
- Sex saker ska inte ärvas, se sist.

Källorna är läsning av kod (inget kört, ingen skärmbild). Sökvägar är relativa till repot. Förkortningar: `W/` = `apps/web/`, `L/` = `apps/admin/client/lobby/`, `G/` = `services/game/`, `N/` = `packages/navigation/`.

## Vägen

| Steg | Adress | Kräver konto |
|---|---|---|
| 1. Entré | `/` | nej |
| 2. Lobby | `/lobby?operator=&room=&dealer=` | nej |
| 3. Spelstart | `/game?game=&operator=&table=&dealer=` | ja |
| 4. Inloggning (vid behov) | `/player-login` med samma val | - |
| 5. Bordet | samma `/game` | ja |
| Sidovägar | `/{bolag}/{spel}/{bordsnamn}`, `/play/profil`, `/play/historik`, partnerstart med engångsnyckel | varierar |

Omdirigeringar (`N/game-entry.mjs`, `W/lib/server-ui.mjs`):
- `/game` utan val går till `/lobby`. `/game` utan bolag går också till lobbyn ("inget bolag, inget spel"). Ett okänt spel ger 404.
- `/play`, `/blackjack`, `/play/blackjack` och `/roulette` är gamla adresser som skickas vidare.

## 1. Entré `/`

Källa: `W/app/page.tsx`, `W/components/landing/site-nav.tsx`.

| Visar | Text |
|---|---|
| Överrad | "Live-dealer blackjack för spelbolag" |
| Rubrik | "Live blackjack med din egen dealer." |
| Ingress | "Sätt dig vid ett bord och spela mot en dealer som delar korten och svarar i chatten. ... Du spelar med demokrediter, inga riktiga pengar." |
| Fot | "18+ · Demo utan riktiga pengar" |

- **Gör:** "Spela blackjack" (primär, till lobbyn), "Skapa din egen dealer" (`/snabb`), meny med "Blackjack", "Skapa dealer", "Om oss", "Logga in", "Spela".
- **Lägen:** inga. Sidan vet inte om man är inloggad.

## 2. Lobbyn `/lobby` (en lång sida)

Källa: `L/app/page.tsx`, `L/components/`, `L/lib/catalog.mjs`, `apps/admin/client/runtime/public-lobby-catalog.mjs`. Spelaren får en publik byggvariant: inga administratörstexter, och länken hem går till `/` (`apps/admin/client/surface-bundle.mjs`).

### 2a. Hero och sidhuvud

| Visar | Gör |
|---|---|
| "Ditt bolag. / Ditt bord." och "Börja med ditt spelbolag. Då öppnas bolagets spelbord – och vid spelbordet väljer du dealer och miljö." | "Välj bolag" (rullar ner) |
| "Scrolla för att öppna dörrarna" (film och dörranimation före steg 1) | rulla |
| Räknare: "N publicerade dealers", "N bolag med spelbord · N spelbord" | - |
| Sidhuvud: stegpiller 01 Bolag, 02 Spelbord, 03 Dealer (klart, pågår, låst), "Min profil", "Historik", "18+ · Demo" | hoppa mellan steg, byta bolag i meny, "Spela" när tre val finns |

Källa: `sections/hero-section.tsx`, `header.tsx`. Mobil: hamburgarmeny med samma tre steg.

### 2b. Steg 01, bolag (`sections/operators-section.tsx`)

- **Rubrik:** "Vilket bolag spelar du hos?"
- **Visar:** kort per bolag (bild eller bokstav, "Publicerat"/"Inga spelbord", "N spelbord · N dealers"). Efter val: "Du har valt" med bordsnamn och "Fortsätt till spelbord".

| Läge | Text |
|---|---|
| Hämtar | "Hämtar spelbolag och publicerade spelbord…" |
| Fel | "Spelkatalogen kunde inte hämtas. Inga spelval är tillgängliga." + "Försök igen" |
| Tomt | "Inga spelbolag är tillgängliga i den publicerade katalogen ännu." |
| Bolag utan bord | "Bolaget har inga publicerade spelbord tillgängliga just nu." |
| Trasig länk (överst) | "Det länkade valet är inte tillgängligt. Välj bolag och spelbord igen." |

### 2c. Steg 02, spelbord (`sections/rooms-section.tsx`)

- **Rubrik:** "Hitta ditt spelbord." eller "{Bolag}s spelbord."
- **Visar:** kort med "Bord 01", bild, namn, "Dealer: X" eller "N dealers", miljö, "Blackjack"/"Roulette" och märke "Publicerat"/"Förbereds"/"Valt".
- **Gör:** välja bord, "Fortsätt till dealer".
- **Låst före bolag:** alla bord syns suddiga bakom "Välj bolag för att öppna spelborden".
- **Lägen:** "Hämtar publicerade spelbord…", "Spelborden kan inte visas just nu.", "Inga publicerade spelbord är tillgängliga hos {bolag}."
- "Förbereds" betyder att spelinställningar saknas. Kortet går att välja men inte spela.

### 2d. Steg 03, dealer (`sections/dealers-section.tsx`, `room-choices.tsx`)

- **Rubrik:** "Möt din nästa dealer." (låst: "Välj spelbord först"), sedan "Välj din dealer".
- **Visar:** porträtt med namn och "Tillgänglig vid ditt spelbord"; namnplatta om bild saknas.
- **Gör:** klick väljer och öppnar en ruta med "Ditt val", spel, ev. listorna "Bord" och "Bakgrund" (bara om bordet tillåter), "Du kan behöva logga in som spelare när bordet öppnas." och knappen "Spela med {namn}". "Byt spelbord".
- **Fel:** "Dina miljöval kunde inte sparas. Tillåt lokal lagring och försök igen." (spelstarten stoppas).

### 2e. Flytande kvitto och resten

- Kvittot längst ner (`selection-ticket.tsx`): Bolag, Spelbord, Dealer, "Börja om", och "Välj spelbord"/"Välj dealer"/"Förbereds"/"Spela".
- "Tre steg. Sedan sitter du." och sidfot med "18+ · Demo utan riktiga pengar" och "Spelansvar" (`how-it-works-section.tsx`, `footer-section.tsx`).
- Val ligger i adressen och sparas per bolag i webbläsaren (`lobby-provider.tsx`).

## 3. Inloggning och registrering `/player-login`

Källa: `G/public/blackjack-entry.html`, `blackjack-entry.mjs`, `player-account-rules.mjs`.

**Visar:** "Välkommen till bordet." och "Logga in för att spela. Spelet använder demokrediter."

| Vy | Fält | Knappar |
|---|---|---|
| Logga in | "Användarnamn eller e-post", "Lösenord" | "Logga in", "Skapa spelarkonto" (bara om servern har spelarkonton) |
| Skapa konto | användarnamn (3-32 tecken), lösenord (12-128), bekräfta | "Skapa konto och spela", "Jag har redan ett konto" |

- Nytt konto får 1 000 USD i demokrediter och loggas in direkt. Skärmen har ingen e-post, ålderskontroll eller glömt lösenord.
- Redan inloggad skickas direkt vidare. Mål: bordet man kom från, annars lobbyn.
- Hjälptexten beror på servern. Med gemensam inloggning står det "Administratörer använder samma konto och lösenord i spelet och Admin." (även för spelare).

| Läge | Text |
|---|---|
| Kontroll | "Kontrollerar inloggning…" |
| Kontrollen fallerar | "Inloggningen är inte tillgänglig. Ladda om för att försöka igen." |
| Skickar | "Loggar in…", "Skapar kontot…", "Kontot är skapat. Öppnar spelet…" |
| Fel uppgifter | "Inloggningen kunde inte verifieras. Kontrollera användarnamn och lösenord." |
| Ingen åtkomst | "Kontot har inte tillgång till spelet." |
| Spärr | "För många försök. Vänta och försök igen." |
| Annat fel | "Inloggningen är tillfälligt otillgänglig. Försök igen senare." |
| Namn upptaget | "Användarnamnet är upptaget. Välj ett annat, eller logga in om kontot är ditt." |
| Registrering stängd | "Det går inte att skapa spelarkonton här just nu. Logga in med ett befintligt konto." |
| För många konton | "För många nya konton har skapats från det här nätverket. Försök igen om cirka N min..." |
| Fältfel | regeln för namn, lösenord eller "Lösenorden är inte likadana..." |

Det finns också en engelsk inloggningsruta ovanpå det gamla solobordet ("Sign in", "Demo credits only. Your table stays here.", `G/public/auth-modal.mjs`).

## 4. Väg in till bordet och väntan

Källa: `G/public/index.html`, `presentation-startup.mjs`, `shared-room-app.mjs`, `shared-room-controller.mjs`, `shared-room-view.mjs`.

Koden har två bord: **delat bord** (7 rutor, när bordet har ett rum och delade rum är påslagna, `G/server.mjs`) och **solobord** (`app.mjs`). Nedan gäller delat bord. Vilket som är påslaget i drift är inte läst.

| Läge | Vad spelaren ser | Gör |
|---|---|---|
| Laddar | "Förbereder spelbordet…" | väntar, högst 30 s (mätt i koden) |
| Video kräver tryck | "Tryck på Starta videon för att visa spelbordet." | "Starta videon" |
| Ansluter | "Ansluter till bordet…" | - |
| Ljud av | knapp "Slå på ljud" | slå på |
| Utan plats | "Tryck på en ruta för att ta plats"; rutor "Ledig"/"Upptagen"/"Stängd" | tryck på ruta |
| Plats tagen | "Ruta N är din. Fler rutor: tryck på bordet." | marker, "Ångra", "Rensa", "Dubbla", "Upprepa", "Alla egna", sidoinsatser, "Redo" |
| Redo | "Du är redo. Rundan börjar strax." | väntar |
| Fullt bord | "Väntar på ledig satsningsruta" | titta; anspråket förnyas var 10:e s (mätt i koden), ingen köplats visas |
| Runda | "Din tur" (+ "N s kvar") eller "Rundan pågår" | "Stanna", "Dubbla", "Dela", "Ta kort", "Försäkring?" Ja/Nej |
| Avslutad | "Rundan är avslutad", "Vinst"/"Lika"/"Förlust" | "Nästa runda" |

Alltid tillgängligt: "Sluta spela" ("Dina händer står; du lämnar efter rundan."), "Ta paus i 24 timmar" med frågan "Pausa spelet i 24 timmar?" ("Avbryt"/"Ja, pausa"), "Fyll på demosaldo", lobbylänk (behåller bolag och bord), Utseende, Musik. På mobil ligger det mesta under "Mer".

**Chatt** (`shared-room-chat.mjs`): fältet "Fråga dealern…", utan plats "Ta plats för att prata med dealern".

**Solobordet** har dessutom "Demokassa" med förifyllt testkort och kortfält, en engelsk entréruta ("This is an AI dealer... ENTER TABLE"), "Minne" för chatten med radering och en dealerväljare (`index.html`, `app.mjs`).

**Roulette** (`/play/roulette`, `G/public/roulette/`): saldo, marker, "SPELA", "Mer" (helskärm, regler, historik över 20 rundor), "Hämtar ditt saldo och sparade rundor…", "Kontrollera rundan igen", "Logga in".

## 5. När något går fel

### Före bordet

| Orsak | Spelaren ser | Källa |
|---|---|---|
| Okänt bolag, fel bordsnamn, pausat eller ej publicerat bord, lagringsfel på bordsadress | sidan "Bolaget finns inte" / "Adressen pekar på ett spelbolag som inte finns." utan länk (404) | `N/operator-entry.mjs`, `G/operators/table-address-api.mjs` |
| Servern nås inte vid spelstart | ren text "Spelet kunde inte öppnas. Försök igen om en stund." (503) | `W/lib/server-ui.mjs` |
| Partnernyckel för annat bolag, utan bolag eller bolag pausat | "Nyckeln gäller ett annat bolag", "Nyckeln saknar bolag", "Bolaget är inte tillgängligt" | `G/access/partner-operator.mjs` |
| Utgången startlänk | "Launch token invalid or expired" (engelska) | `G/server.mjs` |

### Vid bordet

| Orsak | Text | Väg vidare |
|---|---|---|
| Filmen kommer inte | "Spelbordet kunde inte visas. Ladda om sidan för att försöka igen." | "Ladda om" |
| Starten kraschar | "Spelbordet kunde inte starta. Ladda om sidan för att försöka igen." | ladda om |
| Inställningar saknas | "Spelbordet är inte klart än (saknar spelinställningar)." | ingen |
| Anslutning bryts | "Återansluter till bordet…" | automatiskt |
| Återanslutning ger upp | "Anslutningen till bordet bröts. Bordet visar senaste läget." | "Återanslut" |
| Session slut | "Din session har gått ut. Logga in igen." | "Logga in", tillbaka till bordet |
| Svar saknas | "Svaret saknas. Försök igen för att kontrollera samma kommando." | "Försök igen" |
| Kommando nekas | t.ex. "Ditt tillgängliga demosaldo räcker inte.", "Insatsfönstret är stängt.", "Satsningsrutan är redan upptagen.", "Din paus är aktiv." | ny handling |
| Annat | "Bordet kunde inte uppdateras. Ladda om sidan för att fortsätta." | ladda om |
| Film fel mitt i spel | "Presentationen är inte tillgänglig. Bordets spelstatus är oförändrad." | ingen |
| Chattfel | "Dealern kunde inte svara just nu. Spelet fortsätter.", "Vänta några sekunder innan nästa fråga." | fråga igen |
| Roulette | "Rummet är inte längre tillgängligt. Välj ett publicerat rum i lobbyn." m.fl. | lobbyn |

## 6. Profil och historik

Källa: `W/lib/player-area.mjs`, `W/components/player/`.

| Skärm | Visar | Gör | Lägen |
|---|---|---|---|
| `/play/profil` | "Egen profil": kontotyp (gäst, konto, partner-start), saldo, valuta | spara visningsnamn (2-40 tecken) och språk (svenska/engelska); "Spelhistorik"; "Till spellobbyn" | "Profilen är sparad.", "Inte tillgängligt än", "Spelkontot kan inte läsas just nu. Försök igen om en stund." |
| `/play/historik` | "Egen historik": rundor och netto per valuta, senaste runda | "Min profil"; "Till spellobbyn" | "Inga avslutade rundor ännu. Historiken fylls på när du spelat klart en runda." |

Utloggning syns bara på solobordet ("Sign out"). Profilsidan och delade bordet har ingen.

## 7. Ärv inte detta

| Brist | Belägg | Förslag |
|---|---|---|
| Efter inloggning från profil eller historik hamnar man i lobbyn. `returnTo` godtas bara för bordsadresser | `blackjack-entry.mjs` (`rouletteReturnPath`), `player-area.mjs`; läst, inte kört | en enda regel för återvändo |
| Ingen utloggning för spelaren utanför solobordet | `app.mjs`, `shared-room-view.mjs` | "Logga ut" i profilen |
| "Bolaget finns inte" även för fel bord | `table-address-api.mjs` (samma svar med flit, för att inte röja vad som finns) | behåll skyddet, byt till "Sidan finns inte" med länk till lobbyn |
| Engelska mitt i svenskan (inloggningsruta, entréruta, utloggning, startlänksfel) | `auth-modal.mjs`, `index.html`, `server.mjs` | en ordlista per språk |
| Administratörs- och teknikord för spelaren ("Admin", "kommando", "rumsbehörighet", "publicerade") | `blackjack-entry.mjs`, `shared-room-controller.mjs`, lobbyn | vardagsord |
| Kortfält i demokassan | `index.html` | en knapp "Fyll på", inga kortfält |

Att behålla (bedömning): val före konto, återgång till samma bord efter inloggning, senaste läget kvar på skärmen vid avbrott, kvittot med de tre valen och "Börja om".
