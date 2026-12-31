# Förplan 5.0: sidkarta, rollval och utseende

**Slutsats:** en inloggning för alla, ett rollval för Scouts personal, en lista över sidor per app och ett gemensamt utseende i `visning/utseende`. Utseendet kommer från casino, flödena från scoutgaming. Nio PR:er och två små förarbeten. **Ägaren ser något först:** entrén och en klickbar visning av rollval, chefens översikt, bolagets *Nytt spel* och studions fem steg i två avdelningar väntar inte på något ur etapp 4. Lobbyn kan börja efter PR 2b, chefens och bolagets sidor efter PR 3a och studions steg 4 efter PR 4.

> **[dorrar-5.md](dorrar-5.md) gäller före den här planen.** Texten är rättad mot de tre andra förplanerna i etapp 5 och mot etapp 4:s `dorrar.md`, som den såg ut 29 december 2026 klockan 21.44.

F1, PR 1, PR 6a, F2, PR 6b, PR 2 och PR 2b ligger på `main` (30 december), också bolagets provkonto. PR 3a och PR 4 byggs, och PR 4 går in efter 3a. Inget annat är byggt eller kört. Tal är märkta **mätt**, **räknat** (ur filerna) eller **skattat**. "Gamla koden" är facit på `09a3002b`. Rättad efter tre granskningar 29 december; `slut-5.json` säger vad som ändrades och varför.

## 1. Vad delen levererar, och vad ägaren kan se och klicka på när den är klar

| Kan klickas på | Vad som händer |
|---|---|
| `/` | Mörk entré i bläck och lime: stor rubrik, ett spelbord i bild och två val, Spela och Logga in |
| `/visning` | **Kommer först.** Rollvalet, chefens översikt, bolagets *Nytt spel* och studions fem steg i två avdelningar, med kartan över klippen som bild. De riktiga komponenterna och påhittade uppgifter. Varje sida är märkt *Exempel* |
| `/logga-in` | Ett formulär för spelare, bolag och Scout. Kontot avgör vart man kommer |
| `/logga-in/roll` | Två stora kort: **Chef** (ekonomi och översikter) och **Utvecklare** (studion i fem steg) |
| `/chef` | Skal med menyn Översikt, Bolag, Konton. Översiktens rutor syns med streck i stället för tal tills chefens del fyller dem |
| `/studio` | Två avdelningar med var sin meny: *Skapa dealer* (steg 1 och 2) och *Studion* (steg 3 till 5). Varje steg har en egen sida: vad man gör, vad man lämnar in och vad som kommer ut. Knapparna är avstängda och säger *Kommer* tills steget är byggt. Förplan 5.1 PR 3b öppnar steg 4, och PR 5d kartan i steg 3 |
| `/spelbolag` | Enklare skal med menyn Spel, Rapport, Team. Innehållet kommer i bolagets del |
| `/logga-in/registrera`, `/logga-in/valj-losenord` | Skapa spelarkonto, och välja lösenord via länk |
| Knappar, fält, kort, dialoger | Samma i alla ytor |

**Vart rollen landar**

| Konto | Landar på | Undantag |
|---|---|---|
| Scout med båda vyerna (`admin`) | `/logga-in/roll`, sedan `/chef` eller `/studio` | Pekar återvägen redan på en vy hoppas rollvalet över |
| Scout med en vy (`chief`, `developer`) | Direkt på sin vy | Delas inte ut ännu, men provas |
| Bolag med ett medlemskap | `/spelbolag/[bolag]` | |
| Bolag med flera | `/spelbolag` (lista) | |
| Spelare | Bordet den kom från, annars `/lobby` | |
| Redan inloggad som öppnar `/logga-in` | Skickas vidare av servern | |

Rollvalet är ingen behörighet. Det sparas inte: en länk i menyn ("Till studion", "Till chefens sidor") byter vy, och varje sida prövar rätten själv.

**Avgöranden**

| # | Avgörande | Skäl |
|---:|---|---|
| 1 | Ett formulär, inte tre | Kontonamn är unika över alla slag. Dagens tre dörrar ger fel dörr och dubbel kod |
| 2 | Sidlistan `sidor.ts` är enda facit i varje app | Samma lista matar `skapaApp`, menyerna, återvägen, provet mot bolagsnamn och provet mot riktiga filer |
| 3 | Varje sida har ordet `skyddadSida` eller `oppenSida`, och grinden kräver det | `verktyg/form.ts` prövar bara `route.ts` i dag. En glömd sida skulle inte synas |
| 4 | Sidskyddet ligger i ytorna, inte i `grund` | Det måste kunna skicka vidare med Next, och `grund` ska inte bero på Next |
| 5 | Gemensamma delar ligger i `visning/utseende`, inte i `ytor/webb/delar` | Syskon får inte läsa varandra. Studion behöver samma knappar. **Avvikelse från flyttlistan** |
| 6 | Sökpaletten stryks | Menyerna har tre val var |
| 7 | Bara mörkt läge, en accent (lime) i alla ytor | Få val. Casinos fyra stilar blir en |
| 8 | Bolagets namn i adressen, inte id | Går att läsa och stämmer med spelets adress |
| 9 | Bolaget nås av Scout under `/chef/bolag/[bolag]`, inte under `/spelbolag` | En kaka, en yta. Annars måste varje bolagssida pröva två slags konton. Ett konto kan däremot vara medlem i flera bolag, också i Scouts eget (förplan 5.3) |
| 10 | Scenen kräver inloggning, lobbyn gör det inte | Man ska kunna titta innan man skapar konto. Pengar kräver ett konto |
| 11 | Inga sidor för AI-agenter, chatt eller tal | De bar bara tal och chatt, som inte ingår i första versionen. Kommer talet tillbaka blir det en modul i `tjanster/`, och sidkartan ändras inte |
| 12 | En klickbar visning före inloggningen | Ägaren ska kunna säga till om flödet medan det är billigt att ändra. Sidorna är samma filer som sedan flyttas till sin riktiga plats, så inget ritas två gånger |
| 13 | Studion är ett eget projekt hos Vercel, inte en tjänst till i webbens | Tjänster i samma projekt delar projektets miljövariabler, och ingen inställning per tjänst finns (Vercels dokumentation, läst 29 december). Då hade studion haft webbens databasadress och ingressens hemlighet i sin process. Målbilden säger detsamma: studion har ett eget projekt som skapas när PR 4 behöver det (avsnitt 9), och då kan studion aldrig läsa webbens nycklar till pengar och konton (avsnitt 11). Ägaren har sagt ja (29 december), och ledaren säger till när projektet skapas |
| 14 | Appen startar även om mejlet, filernas värd eller spelservern saknas. **Undantag från 5.2 PR 4a:** webbens produktionsbygge stannar när spelserverns inställningar saknas | `main` byggs av sig själv. En nyckel som saknas får aldrig släcka den publika sidan. När bordet tar insatser är ett bygge utan spelserver ett trasigt bord, och ett bygge som stannar lämnar den förra utläggningen kvar (kvittot från etapp 4 steg 7 a) |
| 15 | Varje PR med en sida har två skärmbilder bredvid varandra i beskrivningen: casinos förlaga och den nya sidan, i dator- och telefonbredd | Annars märker ingen att utseendet glider från casino till en vanlig mörk adminsida. Bilderna ligger i PR:en, aldrig i Git |
| 16 | Utvecklarens app har två avdelningar: *Skapa dealer* (steg 1 och 2) och *Studion* (steg 3 till 5). Det är två mappar i `ytor/studio/app/`, `(skapa-dealer)/` och `(studion)/`, med var sin meny. Adresserna ändras inte | Ägaren har sagt ja till en app med två avdelningar (30 december). *Skapa dealer* svarar på hur dealern ser ut, *Studion* på vad dealern kan göra och var. Avdelningarna går att dela till två projekt senare. Underlag: [studio-och-kort](../malbild/studio-och-kort.md) |
| 17 | Ordlistan tar ytan som argument | Studion får säga *ankare*, *stadium*, *överlapp* och *tagning*, för kartan går inte att läsa utan dem. För spelaren, bolaget och chefen är orden fortsatt förbjudna |

## 2. Skärmar eller format

### `ytor/webb`: sidor

Den här delen skapar sidorna märkta *Här* och skal för `/chef` och `/spelbolag`. Spelarens fem sidor skapas av den PR i förplan 5.2 som fyller dem, så att lobbyn inte väntar på registreringen. Adress och skydd står här för att listan ska vara hel.

| Adress | Vad | Skydd | Vem når den | Förlaga | Ny plats under `ytor/webb/app/` | Innehåll |
|---|---|---|---|---|---|---|
| `/` | Entré | `oppen` | Alla | gamla `apps/web/app/page.tsx`; utseende casino `studion/webb/publik.css` | `page.tsx` | Här |
| `/logga-in` | Inloggning | `oppen` | Alla | gamla `studio-login.tsx`, `partner-login.tsx`, `blackjack-entry.mjs` | `logga-in/page.tsx` | Här |
| `/logga-in/roll` | Rollval | `skyddad` scout | Scout | casino `publik.css:36-46` (`.vagval`), `questionnaire.tsx:54-67` | `logga-in/roll/page.tsx` | Här |
| `/logga-in/registrera` (`?bolag=`) | Nytt spelarkonto | `oppen` | Alla | gamla `blackjack-entry.html` | `logga-in/registrera/page.tsx` | Här |
| `/logga-in/glomt` | Be om länk | `oppen` | Personal och bolag | gamla `studio-login.tsx` | `logga-in/glomt/page.tsx` | Här |
| `/logga-in/valj-losenord` | Välj lösenord med länk | `oppen` | Den som har länken | gamla `admin/set-password`, `partner/set-password` | `logga-in/valj-losenord/page.tsx` | Här |
| Saknad sida och fel | "Sidan finns inte", "Något gick fel" | Läser inga uppgifter alls | Alla | casino `ui/States.tsx`; gamla `error.tsx` | `not-found.tsx`, `error.tsx` | Här |
| `/visning`, `/visning/roll`, `/visning/chef`, `/visning/nytt-spel`, `/visning/studio/[steg]` | Exempel med påhittade uppgifter | `oppen`, läser inget | Alla | samma som de riktiga sidorna | `visning/…` | Här, i PR 6a. Varje sida stryks av den PR som bygger den riktiga; mappen är borta när 5.3 PR 3a och 4 är inne |
| `/lobby` (`?bolag=`) | Scouts lobby | `oppen` | Alla | casino `visningen/`; gamla lobbyn | `lobby/page.tsx` | Spelaren |
| `/[bolag]` | Bolagets lobby | `oppen` | Alla | samma | `[bolag]/page.tsx` | Spelaren |
| `/[bolag]/[spel]/[spelbord]` | Bordet | `skyddad` player | Spelare hos det bolaget | gamla `/game` | `[bolag]/[spel]/[spelbord]/page.tsx` | Spelaren |
| `/profil` | Profil, språk, logga ut | `skyddad` player | Spelare | gamla profilen | `profil/page.tsx` | Spelaren |
| `/historik` | Spelade händer | `skyddad` player | Spelare | gamla historiken | `historik/page.tsx` | Spelaren |
| `/chef` | Översikt | `skyddad` scout, chef | Chef | gamla Admins start | `chef/page.tsx` | Chefen |
| `/chef/bolag`, `/chef/bolag/nytt` | Alla bolag, nytt bolag | samma | Chef | gamla Admin | `chef/bolag/…` | Chefen |
| `/chef/bolag/[bolag]`, `…/team`, `…/installningar` | Ett bolag | samma | Chef | gamla Admin och portalen | `chef/bolag/[bolag]/…` | Chefen |
| `/chef/konton`, `/chef/konton/personal` | Spelare och personal | samma | Chef | gamla Admin | `chef/konton/…` | Chefen |
| `/chef/spelintegritet` | Skobevis; nås från bolagets spel, inte menyn | samma | Chef | gamla spelintegriteten | `chef/spelintegritet/page.tsx` | Chefen |
| `/spelbolag` | Bolagslista, eller vidare om det är ett | `skyddad` operator | Bolagets folk | gamla portalen | `spelbolag/page.tsx` | Bolaget |
| `/spelbolag/[bolag]` | Spel (startsida) | samma | Medlem i bolaget | gamla portalen | `spelbolag/[bolag]/page.tsx` | Bolaget |
| `…/nytt`, `…/spel/[spel]` | Skapa och ändra spel | samma | Medlem enligt rätt | gamla portalen | `spelbolag/[bolag]/…` | Bolaget |
| `…/rapport`, `…/team` | Rapport, team | samma | Medlem enligt rätt | gamla portalen | `spelbolag/[bolag]/…` | Bolaget |

### `ytor/webb`: rutter

En fil per handling. Då syns skyddet i filen, och `[action]` med egen förgrening försvinner.

| Väg | Skydd | Dörr i `grund/` |
|---|---|---|
| `GET /api/halsa` | `oppen`, läs | ingen (svarar utan databasen). Ger version, commit och `klar: true` eller `false`. Vilken inställning som saknas står bara i loggen, med namnet och aldrig värdet |
| `POST /api/konto/logga-in` | `oppen`, skriv | `loggaIn` |
| `POST /api/konto/logga-ut` | `oppen`, skriv | `loggaUt` |
| `POST /api/konto/registrera` | `oppen`, skriv | `registreraSpelare` med `skapaSpelare` |
| `POST /api/konto/nytt-losenord` | `oppen`, skriv | `begarNyttLosenord` |
| `POST /api/konto/valj-losenord` | `oppen`, skriv | `valjLosenord` |
| `PUT /api/spelare/profil` | `skyddad` player | `sparaProfil` |
| `GET /api/spelare/scen` (förplan 5.2 PR 7) | `skyddad` player | Som bordssidan: spelet ur `lasAktuellVersion`, bolagen ur `lasBolag`, spelaren ur `spelarkonto` med spelarens eget läsbevis, `provaSpelartilltrade`, sedan `lasSpelversion`. En version högre än den aktuella nekas. Sist `lasPublikScen` i en egen läsning, där ett fel ger `scen: null` |
| `/api/chef/…` | `skyddad` scout, vy chef | `grund-bolag`, `grund-konton`, `grund-planbok/konto`, `grund-publicering` |
| `/api/spelbolag/…` | `skyddad` operator | `bolagBakom` först, som ger bolaget och läsbeviset. Sedan `grund-publicering` och `grund-bolag` |
| `/api/shared-room/<bord>/command` och `/skobevis` | Proxyn signerar, **spelservern** prövar | `signera`, `signeradVag` |
| `/shared-room/<bord>` (kanalen) | Egen tjänst signerar, spelservern prövar | samma |

- Logga ut är öppen med flit: en utgången session ska kunna avslutas utan fel. Egen begäran från samma ursprung krävs ändå.
- Ingen rutt för "vem är jag" och ingen för lobbyn. Sidorna läser på servern.

### `ytor/studio`: sidor (egen app, `basePath: /studio`)

| Adress | Det man ser i etapp 5 | Skydd | Byggs klar i etapp | Förlaga | Ny plats under `ytor/studio/app/` |
|---|---|---|---|---|---|
| `/studio` | De fem stegen i ordning, under två avdelningar | `skyddad` scout, utvecklare | 5 | casino `studion/sidor/components/shell/Page.tsx` | `page.tsx` |
| `/studio/1-input` | De tre sätten: skanna, film, bilder. Vad som lämnas in | samma | 6 | casino studion | `(skapa-dealer)/1-input/page.tsx` |
| `/studio/2-docka` | Från underlag till docka, och vad som kontrolleras | samma | 6 | casino studion | `(skapa-dealer)/2-docka/page.tsx` |
| `/studio/3-rorelser` | Till 5.1 PR 5d: rörelserna en runda behöver, och var de kommer ifrån. Sedan kartan över klippen, bara läsning, och från PR 5e går klippen att spela | samma | 5 för läsning, 6 för att beställa och ändra | förplan 5.1 | `(studion)/3-rorelser/page.tsx`. PR 4 lägger den enkla sidan, 5.1 PR 5d byter den |
| `/studio/4-gra-studio` | Till 5.1 PR 3b: vad steget gör. Sedan scenytan, utan att spara | samma | 5 | förplan 5.1 | `(studion)/4-gra-studio/page.tsx`. PR 4 lägger den enkla sidan, 5.1 PR 3b byter den |
| `/studio/5-lagg-ut` | Ett val: vilka bolag scenen läggs ut hos, ett eller flera, med Scout förvalt. Namn, språk och gräns är ifyllda. Knappen *Lägg ut* trycks en gång. Låsning och tilldelning sker av sig själva: hos Scout öppnas ett spel direkt, hos andra bolag hamnar scenens dealer, bakgrund och bord bland deras val | samma | 6 | casino studion | `(studion)/5-lagg-ut/page.tsx` |
| `/studio/bibliotek/[slag]` | – | samma | 6 | casino studion | – |

- Mapparna inom parentes är avdelningarna. De syns inte i adressen, och varje avdelning har sin egen meny.
- Ingen sida i studion visar en version, ett id eller ett filnamn. Adressen bildas ur namnet (regel 6 om scen och bolag).
- Ett steg som inte är byggt har en riktig sida, ritad som den ska se ut, med avstängda knappar och ordet *Kommer*. Ägaren kan då klicka igenom hela vägen från input till utlagt spel och säga till innan etapp 6.
- Studions rutter står i förplan 5.1, avsnitt 2.
- Studion har ingen egen inloggning. Databasrollen `studio` får läsa sessioner men inte skriva dem, så in- och utloggning sker i webben.
- Bygghjälpare: `studioadress('/4-gra-studio')` är enda stället som skriver `/studio` (KRAV 19).

### `visning/utseende`: färger

| Namn | Värde | Kontrast mot bakgrund / yta / upphöjd yta (räknat) |
|---|---|---|
| Bakgrund, yta, upphöjd yta | `#0a0b0d`, `#121418`, `#1f252e` | – |
| Dämpad yta | `#15181d` | – |
| Text | `#f2f1ed` | 17,4 / 16,3 / 13,6 |
| Svag text | `#a3a59f` | 7,9 / 7,4 / 6,2 |
| Linje (bara prydnad) | `#26292d` | 1,4 / 1,3 / 1,1 |
| **Fältkant (ny)** | `#697380` | 4,1 / 3,8 / 3,2 |
| Accent lime (text på lime: `#0a0b0d`) | `#d6ff3a` | 17,1 / 16,0 / 13,4 |
| Godkänt | `#6ad48f` | 10,7 / 10,0 / 8,4 |
| Varning | `#ffc46b` | 12,5 / 11,7 / 9,8 |
| Fel | `#ffb4ac` | 11,6 / 10,9 / 9,1 |
| Bordsgrön (bara bord och bilder) | `#123a30` | – |

Källa: casino `visningen/app/globals.css`. Fältkanten är ny, eftersom casinos linje inte når kravet 3:1 för ett fält. Alla textfärger når 4,5:1 på alla tre ytorna.

| Övrigt | Val |
|---|---|
| Typsnitt | Space Grotesk för rubriker, Inter för text, JetBrains Mono för tal. De hämtas som npm-paket (`@fontsource-variable/…` 6.0.1, licens OFL-1.1, uppslaget 29 december) i F1, eftersom `verktyg/repo.ts` nekar binära filer i Git. Bara den latinska delen laddas. Vanlig `@font-face`, inget Next-beroende |
| Textstorlekar | 11, 12, 13, 14, 15, 17, 20, 26 px, och två för rubriker: **sidrubrik 40 till 56 px** (rollval, översikt, lobby) och **stor rubrik 50 till 97 px** (entrén). Talen är casinos, lästa i `publik.css`. Lobbyns stora rubrik följer casinos `lobby.css`, 56 till 168 px |
| Hörn och avstånd | 6, 8, 12, 16 och runt; rutnät 4 px; 48 px mellan sektioner; sidbredd högst 1280 px |
| Knappar på entré, lobby och rollval | Runda, som i casino. Personalens sidor har hörn på 8 px |
| Bild | Entrén har ett spelbord i bild. Lobbyn och rollvalet har en bild bakom glaskort. Bilden ritas som SVG med egna färger tills fillagret finns; casinos bilder av personer följer aldrig med |
| Tryckyta | Minst 44 px |
| Fokus | 2 px lime med mellanrum, i alla delar |
| Rörelse och tvingade färger | Båda systemvalen följs |
| Accentens mening | "Valt" eller "nästa steg". En fylld knapp per vy |

### `visning/utseende`: komponenter, i byggordning

Förlagan är casino `studion/sidor/components/ui/` om inget annat står. Rader är räknade i förlagan.

| Ordning | Komponent | Förlaga | Rader |
|---:|---|---|---:|
| 1 | `stil.css`, typsnitt, `klassnamn.ts` | `globals.css`, `cn.ts` | 16 (`cn.ts`) |
| 1 | `belopp.ts`: hela ören, valuta och språk in, text ut. Ett oläsbart tal blir ett streck, aldrig 0. Den enda formateraren: lobbyn, bordet, historiken och rapporten använder den. Det är det enda stället i ytorna och klienten som delar ören med 100 (lämnat hit av etapp 4 steg 2) | gamla `economy-journal.mjs`, `portal/ui.tsx` | – |
| 1 | Knapp, Länkknapp, Ikonknapp | `Button`, `IconButton` | 68 + 48 |
| 1 | Fält med etikett, hjälp och fel | `TextField` | 98 |
| 1 | Kort, Sektion | `Card`, `Section` | 60 + 40 |
| 1 | Valkort (rollval, senare även dealer och bord) | `publik.css:36-46`, `questionnaire.tsx:54-67` | – |
| 1 | Märke, Snurra, Listrad | `Badge`, `Spinner`, `item.tsx` | 53 + 15 + 39 |
| 1 | Lägen: tomt, fel, väntar | `States` | 118 |
| 1 | Skal: huvud, meny, sida | `shell/Page`, `site-header`, `varumarke` | – |
| 2 | Tabell | **ny**; ingen färdig finns i casino | – |
| 2 | Nyckeltal | `borden-vy.tsx:63-70` | – |
| 2 | Av/på, Segment, Flikar | `Switch`, `SegmentedControl`, `Tabs` | 71 + 82 + 77 |
| 2 | Mätare, Stegrad | `Meter`, `questionnaire.tsx:43-45` | 38 |
| 3 | Dialog, Bekräfta | `Dialog`; beteendet ur gamla `portal/form.tsx` | 100 |
| 3 | Kvitto (toast) | `Toast`, utan den fasta vänsterkanten 92 px | 83 |
| 3 | Rullista, Tipstext | `Select`, `Tooltip` | 94 + 54 |

Ordning 1 (PR 1) räcker för inloggning, rollval och alla skal. Ordning 2 (PR 6a) räcker för visningen och för chefens rutor med streck. Ordning 3 (PR 6b) kräver Radix och behövs när en sida kan ändra något.

### Språk och texter

| Yta | Språk | Var texten bor |
|---|---|---|
| Entré, inloggning, lobby, profil, historik | Svenska och engelska | `ytor/webb/texter/spelare/<sida>.ts`, typad `{ sv, en }`, så en text som saknas fäller typprovet |
| Chef, spelbolag | Svenska | `texter/chef/<sida>.ts`, `texter/spelbolag/<sida>.ts` |
| Studion | Svenska | `ytor/studio/texter/<sida>.ts` |
| Bordet | Spelversionens språk | `spel/blackjack/klient` |

- **En fil per sida**, så att två PR:er aldrig skriver i samma. PR 2 skapar mapparna och typen.
- Språket väljs i ordningen profil, webbläsarens språk, svenska. Det byts bara i profilen.
- Felkoder översätts i `ytor/webb/texter/fel/<omrade>.ts` för sidorna och i `klient/texter.ts` för bordet, aldrig någon annanstans. PR 3a skapar `fel/konto.ts` med kontots koder på båda språken; förplan 5.3 PR 1 lägger till bolagets, publiceringens och spelarkontots på svenska i egna filer. Serverns text visas aldrig. Okänt konto och fel lösenord ger samma text.
- Ord: Spel, Scen, Chef, Utvecklare, Resultat, Utbetalning.
- **En enda ordlista**, `visning/utseende/ordlista.ts`, från PR 1. Ett prov läser alla textfiler i båda apparna och i klienten och fäller orden: paket, tilldelning, revision, session, kommando, slug, lane, commit, databas, kanal, åtagande, GLB, rigg, moment, täckning, ankare, ledger. Förplan 5.1 och 5.3 lägger sina ord i samma lista.
- **Ordet *version*** läggs till i PR 2, som skapar de första textmapparna. PR 1 är inne utan det (läst i `ordlista.ts` på `main`). Varken bolaget, chefen eller spelaren ser en version, ett id eller ett filnamn.
- **Ordlistan tar ytan som argument** från PR 4. Studion får säga *ankare*, *stadium*, *överlapp* och *tagning*. För spelaren, bolaget och chefen är de förbjudna.
- Spelaren väljer ett *spelbord*, personal och bolag arbetar med ett *spel*. Det är samma sak i databasen, och skillnaden är avsiktlig: spelaren sätter sig vid ett bord, bolaget lägger ut ett spel.

## 3. Rad för rad ur flyttlistan som hör hit

Sätt: **flytt** (samma beteende, ny form), **skriv om** (bara kravet följer med), **delas** (resten hör till en annan del), **stryks**.

| Flyttlistans rad | Ny fil | Sätt |
|---|---|---|
| **Steg 1** | | |
| `apps/admin/client/lobby/lib/utils.ts` | `visning/utseende/klassnamn.ts` | Skriv om ur casino `cn.ts` |
| **Steg 2, kod** | | |
| `blackjack-entry.mjs`, `blackjack-entry.html` | `ytor/webb/app/logga-in/` | Skriv om. Hör till inloggningen, inte bordets klient |
| `studio-login.tsx`, `studio-login.module.css`, `partner-login.tsx` | `app/logga-in/formular.tsx` | Skriv om till ett formulär |
| `studio-login-client.mjs`, `.d.mts` | `delar/skicka.ts` (ett försök per klick, ett okänt svar är aldrig lyckat) och `app/logga-in/skicka.ts` (tömmer lösenordet, väljer nästa sida). Förplan 5.2 och 5.3 använder den första i alla formulär. PR 3a | Flytt |
| `partner-login-return.mjs`, `next-page-navigation.mjs`, `design-preview-paths.mjs` med typfiler | `app/logga-in/tillbaka.ts` | Skriv om till en ren funktion |
| `packages/navigation/workspace-surfaces.mjs` | `ytor/webb/sidor.ts`, `ytor/studio/sidor.ts` | Skriv om |
| `apps/web/app/player-login/route.ts`, `admin/login/page.tsx` | `app/logga-in/page.tsx` | Skriv om |
| `admin/set-password/page.tsx` | `app/logga-in/valj-losenord/page.tsx` | Skriv om |
| `api/auth/[action]` | `app/api/konto/*/route.ts` | Skriv om, en fil per handling |
| `api/auth/session` | – | Stryks som rutt. Kravet möts av `provaSida` |
| `api/health` | `app/api/halsa/route.ts` | Flytt |
| `apps/admin/proxy.ts`, `apps/web/proxy.ts` | `ytor/webb/proxy.ts` | Skriv om till en |
| `apps/admin/lib/admin-page-security.mjs` | `visning/utseende/csp.ts` | Skriv om, ren funktion för båda apparna |
| `apps/web/lib/server-ui.mjs` | `ytor/webb/sida.ts` | Delas med spelarens sidor |
| `apps/web/app/layout.tsx`, `page.tsx`, `site-nav.tsx`, `apps/admin/app/error.tsx` | `app/layout.tsx`, `page.tsx`, `error.tsx` | Skriv om |
| `apps/web/postcss.config.mjs` | `postcss.config.json` i båda apparna | Skriv om. JSON stöds enligt Nexts dokumentation, så inget undantag för JavaScript behövs |
| **Steg 3, kod** | | |
| `partner-words.mjs` | `texter/spelbolag/`, `texter/chef/` | Görs av förplan 5.3 PR 1, inte här |
| `admin/layout.tsx`, `admin-shell.tsx`, `admin-menu.mjs` | `delar/skal.tsx`, menyn ur `sidor.ts` | Skriv om, i PR 3a. Skalet ritar bara; sidan skickar in namn, roll och meny |
| `admin-pages.ts` | `ytor/webb/sida.ts` | Utgår. Varje sida prövar själv, i PR 2 |
| `ui-server.ts` | `ytor/webb/sida.ts` | Skriv om |
| `partner/login/page.tsx`, `partner/set-password/page.tsx` | `app/logga-in/…` | Uppgår i den gemensamma |
| `partner-session-actions.*` | `ytor/webb/delar/utloggning.tsx` | Skriv om |
| `partner-navigation-guard.mjs`, `leave-guard.tsx`, `use-leave-guard.ts` | `ytor/webb/delar/osparat.ts` | Flytt |
| `portal/ui.tsx`, `form.tsx`, `form.css`, `portal-shell.tsx`, `portal-toaster.tsx`, `portal.css`, `admin-tabs.tsx` | `visning/utseende/` | Beteendet flyttas, utseendet kommer från casino |
| `portal/command-palette.tsx`, `.css`, `palette-items.mjs` | – | Stryks |
| `packages/navigation/partner-navigation.mjs` | Menyn räknas ur `sidor.ts` | Skriv om |
| `workspace-surface-page.tsx` | `ytor/webb/sida.ts` | Skriv om |
| **Rester av etapp 4:s rader** | | |
| `platformRoute` i `platform-routing.mjs` | `ytor/webb/proxy.ts`, `sidor.ts` | Skriv om, i PR 2. Valet av app görs av `/studio` i `proxy.ts` |
| `game-entry.mjs`, rad 99-107 (omdirigeringen) | `ytor/webb/proxy.ts` | Utgår. Den gamla adressen `/game` finns inte i den nya produkten, så inget pekar dit |

**Prov som följer med** (fall är räknade ur källorna)

| Prov | Behåll | Nytt prov |
|---|---|---|
| `studio-login`, `studio-login-client`, `studio-login-form`, `partner-login` | 12 + 10 + 4 + 6 fall. Rad 167 i `partner-login` väntar på bolagets data | `app/logga-in/prov/` |
| `next-page-navigation` | Fallen på rad 41 och 75; nya för 403 och 503 | `prov/sidor.test.ts` |
| `studio-proxy-ingress`, `game-framing` | 2 + 2 | `prov/proxy.test.ts` |
| `operator-slug-reserved` | 2 | `prov/sidor.test.ts` |
| `platform-ui` | Rad 292, 393, 706. Rad 510 hör till `grund/ingress` i etapp 4 steg 7 | Delas ut på proxy och sidor |
| `economy-journal` | 3 av 5 fall: formatet på belopp | `visning/utseende/prov/belopp.test.ts`, i PR 1 |
| `game-entry` | Rad 119 och 148 | `prov/sidor.test.ts`, i PR 3a |
| `workspace-surface-pages`, `admin-pages` | 401, 403, 404; nonce; säker återväg (rad 12–64, 124) | `prov/sidor.test.ts` |
| `partner-navigation-guard`, `partner-session-actions` | Alla | `delar/prov/` |
| `palette-items` | Inget | Stryks |
| Uppskjutet från etapp 4 | `partner-permission-matrix` 200, 214; `partner-set-password` 272; `workspace-surfaces` 6, 57, 70, 103; `partner-admin-workspace` 113, 365; `studio-admin-contract` 9, 81; `studio-native-runtime` 174, 185, 193; `player-registration` 191, 208, 225, 252; `blackjack-entry-http` 79; `table-address-api` 186 | Samma filer som ovan |

**Beteenden som inte får tappas**

| Beteende | Skäl |
|---|---|
| Nyckeln i länken tas ur adressen före första anropet | Den ska inte hamna i historik eller loggar |
| Lösenord töms ur fälten när de skickas och sparas aldrig | Delade datorer |
| Formuläret är POST även innan sidan är levande | Annars kan lösenordet hamna i adressen |
| Dubbelklick ger ett anrop; ett sent svar efter att man lämnat sidan gör inget | Dubbla konton och hopp |
| Återställning svarar alltid "Om ett aktivt konto finns …" | Avslöjar inte konton |
| Misslyckad utloggning visas som fel | Ingen ska tro att den är utloggad |
| Osparat arbete frågar en gång | – |

## 4. Behov av kärnans dörrar och av andra delar

### Dörrar som används

| Paket | Funktion | Används till |
|---|---|---|
| `@scout/grund-konton` | `skapaApp({ ursprung, pool, mejl, lankvag, sidor, klientadress })` | En `App` per yta. `sidor` kommer ur `sidor.ts`. `klientadress` ger plattformens egen adress, aldrig första värdet i en rå `x-forwarded-for` (behörighetsgranskningen av steg 4, 30 december) |
| | `skyddad(app, { yta, vy, ratt, slag, … }, gor)`, `oppen(app, { slag, … }, gor)` | Alla rutter |
| | `provaSida(app, { yta, vy, ratt }, { huvuden, vag }, las?)`, som ger `{ aktor, data }` eller `{ nej: 'logga_in' \| 'nekad' \| 'fel' }`. För Scout ska `vy` och `ratt` alltid skrivas ut (**beställt av steg 4**) | Alla skyddade sidor |
| | `loggaIn(app, { namn, losenord, ytor, begaran })`, som svarar `{ yta, vyer }`, `loggaUt(app, { yta, begaran })`, `begarNyttLosenord`, `registreraSpelare` | Inloggningen |
| `@scout/grund-konton/regler` | `vyerFor(roll)`, `LOSENORD`, `kontobrist`, `Sprak`, `Yta`, `Vy` | Rollval och fältens regler. Ren kod, får nå webbläsaren |
| `@scout/grund-bolag` | `valjLosenord(app, { nyckel, losenord, begaran })`, `minaBolag(db, aktor)`, `hittaBolag(db, { slug })` | Länken, landningen, registreringens bolag |
| `@scout/grund-bolag/slug` | `UPPTAGNA`, `arBolagsslug` | Provet mot sidlistan |
| `@scout/grund-planbok/konto` | `skapaSpelare` | Ges till `registreraSpelare` |
| `@scout/grund-publicering/adress` | `lasSpeladress(sokvag)` | Känner igen ett bord i återvägen. Ren kod |
| `@scout/grund-ingress` | `lasIngress(miljo)`, `signera(huvuden, ingress)`, `signeradVag(metod, rav)` | `proxy.ts` |
| `@scout/grund-databas` | `skapaPool({ adress, ca?, max?, namn? })`, `provaAdress(adress).roll`, `kravSchema(pool, versioner)`. Öppna sidor läser med `transaktion(pool, arbete, { lage: 'las' })` | Bara i `ytor/*/miljo.ts` och `sida.ts` |

### Önskemålen till etapp 4 är inlagda

| # | Önskemål | Så står det i förplanen |
|---:|---|---|
| 1 | Sidan vet vart den ska efter inloggning | Steg 4: `loggaIn` svarar `{ yta, vyer }` |
| 2 | Rätt konto loggas ut | Steg 4: `loggaUt(app, { yta, begaran })` tar bara den ytans kaka |
| 3 | Sidans data läses i samma ögonblicksbild som prövningen | Steg 4: fjärde argumentet `las` i `provaSida` |
| 4 | Rollvalet hör till båda vyerna | Steg 4: `vy: 'valfri'` i `Krav`. **Kvar:** `provaSida` ska ta samma tre värden och kräva dem för Scout. Bara rollvalet skriver `valfri`. En utelämnad vy skulle annars släppa in ett konto med bara Utvecklare till chefens ekonomi, utan att någon grind larmar |
| 5 | Ett bolag får inte ta en sidas adress | Steg 4: `UPPTAGNA` har samma tio ord som sidlistan här (jämfört) |
| 6 | Två olika fel hade samma namn | Steg 3: `SpelarkontoFel` |

**Kvar att lägga till, i steg 4:**
- `sidor` i `skapaApp` ska ta sökvägar med platshållare (`/spelbolag/[bolag]/spel/[spel]`), eftersom 10 av webbens 26 riktiga sidor har en (räknat). Typen säger bara `vag: string`.
- `vy` och `ratt` ska vara obligatoriska för Scout i `provaSida`, som i `Krav`.
- `visning` ska in i `UPPTAGNA`, så att inget bolag kan ta adressen. Görs det inte flyttar visningen till `/logga-in/visning`.

### Regler som ytorna äger själva

| Fil | Innehåll |
|---|---|
| `ytor/webb/miljo.ts` | **Krävs:** `WEBB_DATABAS_URL`, `PUBLIK_ADRESS`. **Tillval:** `SPELSERVER_ADRESS` och `INGRESS_HEMLIGHET`, `STUDIO_ADRESS`, mejlets nyckel och avsändare, filernas värd. Värdena läses i en funktion när de används, aldrig vid import, så `next build` går utan dem. **Från 5.2 PR 4a** stannar bygget när `VERCEL_ENV` är `production` och `SPELSERVER_ADRESS` eller `INGRESS_HEMLIGHET` saknas. Förhandsbyggen och lokala byggen går som förut |
| `ytor/studio/miljo.ts` | **Krävs:** `STUDIO_DATABAS_URL`, `PUBLIK_ADRESS`. **Tillval:** filernas värd. Aldrig ingressens hemlighet |
| När något saknas | Entrén, 404 och hälsan läser inget av det och fungerar alltid. Saknas ett krav visar sidor med uppgifter *Något gick fel*, och hälsan säger `klar: false`. Saknas ett tillval säger bara den funktionen till: *Mejlet är inte påslaget än*, *Spelet svarar inte just nu*. Från 5.2 PR 4a kan spelserverns inställningar inte saknas i produktionen, för då stannar bygget och den förra utläggningen ligger kvar |
| `ytor/*/proxy.ts` | CSP med ny nonce per svar, `frame-ancestors 'self'`, inkommande interna huvuden tas bort, inloggade sidor sparas aldrig i delad cache. Webben signerar bara `command` och `skobevis`, och väljer ut sina egna kakor före `signera`, för hela kakan skickas annars vidare till spelservern (kvittot från etapp 4 steg 7 a). Den skickar `/studio` och allt under till `STUDIO_ADRESS` utan att röra svaret. Den svarar aldrig själv; `form.ts` prövar det (beslutat i protokollet) |
| `ytor/*/sida.ts` | **Regel för läsning:** det som måste stämma ihop läses i argumentet `las`. Det som får saknas läses i en egen transaktion per källa **efter** prövningen, och varje sådan läsning hämtar sitt eget läsbevis (`kravBehorighet`, `bolagBakom` eller `egetBevis`), eftersom beviset dör med sin transaktion. Ett databasfel förgiftar hela sin transaktion även när det fångas (läst i `transaktion.ts`), så en scen eller en ruta i chefens översikt som läses i `las` skulle fälla hela sidan |
| `visning/utseende/csp.ts` | De andra planernas behov på ett ställe, som val per sida. I studion är 3D en rad per sida, så att etapp 6 slår på den i steg 1, 2 och 5 och på sina egna sidor utan att skriva om regeln (beställt av etapp 6). **Steg 3 och 4 i studion och bordssidan:** `'wasm-unsafe-eval'` för 3D-filens avkodare, `blob:` för bild, media, hämtning och arbetare, det publika lagrets värd för bild, media och hämtning. **Bara bordssidan:** `wss:` till egen värd. **Lobbyn, bolagets och chefens sidor:** det publika lagrets värd för bild |
| `app/logga-in/tillbaka.ts` | Bara sidor ur `sidor.ts`, aldrig ett annat ursprung. Under `/studio` prövas formen här och sidan i studion. Okänt ger rollens egen start |
| `ytor/studio/vercel.json` | Studions eget projekt, byggt av sig själv från `main` som webben. Adressen står i webbens inställningar, inte i Git. Webbens `vercel.json` ändras inte |
| `verktyg/form.ts` | Tre nya regler, med ett prov per fall. 1) Varje `page.tsx` har `skyddadSida` eller `oppenSida`. 2) `layout`, `template`, `loading`, `error`, `not-found` och `default` får inte importera `sida.ts` eller en dörr i `grund` som läser databasen. Next kör inte om en layout vid varje byte av sida, så ett skydd där räcker inte. 3) Filer som svarar själva (`sitemap`, `manifest`, `opengraph-image` och liknande) nekas tills någon behövs |
| `granser.json` | `ytor/*` läser `visning/utseende`. `ytor/studio` läser aldrig `grund/planbok` eller `grund/ingress`, och förbudet följer hela kedjan av importer, som det gör för spelservern. `spel/blackjack/klient` får redan läsa `visning/utseende`, eftersom lagren går nedåt |

### Andra delar i etapp 5

| Del | Behöver härifrån | Ger hit |
|---|---|---|
| Lobbyn (5.2 PR 2) | PR 1, 2 och 2b | `/lobby`, `/[bolag]` |
| Bordet (5.2 PR 3, 4a och 4b) | PR 3a, sedan dialogen ur PR 6b | Bordssidan och klienten |
| Profil och historik (5.2 PR 5) | PR 3a, 6a och 6b | `/profil`, `/historik` |
| Chefens sidor | PR 3a, 6a och 6b | Innehåll under `/chef` |
| Bolagets sidor | PR 3a, 6a och 6b | Innehåll under `/spelbolag` |
| Scenytan (5.1 PR 3b) | PR 4 | `/studio/4-gra-studio` och bordets scen |
| Kartan (5.1 PR 5d och 5e) | PR 4: avdelningarna, den enkla sidan för steg 3 och ordlistans argument | `/studio/3-rorelser` |

Valutaväxel, diagram och rapporternas tal byggs av chefens och bolagets delar. Beloppens format byggs här, i PR 1, eftersom tre delar visar belopp.

## 5. Prov

| Utan webbläsare | Vad det fäller |
|---|---|
| `sidor.ts` mot riktiga filer, åt båda håll | Sida utan rad, eller rad utan sida. Ett menyval som inte är byggt har `kommer: true` och får sakna sida |
| `sidor.ts` mot `UPPTAGNA` | Bolag som kan ta en sidas adress |
| `form.ts` på `page.tsx`, layouter och filer som svarar själva | Sida utan skydd, eller uppgifter som läses förbi det |
| Beslutet i `sida.ts` som en ren funktion: varje rad i `sidor.ts` mot varje kontotyp (ingen, spelare, bolag, `chief`, `developer`, `admin`) | Fel dörr. En `developer` nekas på varje `/chef`-adress |
| En tabell med stubbade läsningar räcker inte: rollen `webb` förlorar läsrätten på en tabell i provdatabasen | Ett fel i en källa som får saknas fäller hela sidan |
| `tillbaka()` med främmande ursprung, dubbla snedstreck, `..`, kodade tecken, okänd sida | Öppen vidarebefordran |
| Landning per roll, med och utan återväg | Fel start |
| Texter: båda språken fyllda, inga förbjudna ord. Från PR 4 prövas varje textfil mot sin egen ytas lista | Tekniska ord på skärmen, också *version*. *Ankare* i en text för spelaren, bolaget eller chefen |
| Kontrast räknad ur färgerna i `stil.css` | Under 4,5:1 för text eller 3:1 för fält och fokus |
| `proxy.ts`: huvuden borttagna, bara två vägar signerade, ny nonce per svar, och bara webbens egna kakor följer med det signerade anropet | Förfalskade huvuden, och en främmande kaka som når spelservern |
| Byggd CSS innehåller en känd klass från varje delad mapp | `@source` som saknas |
| `studioadress` är enda stället med `/studio` i studion | Trasig adress |
| Utan ett krav svarar entrén ändå och hälsan säger `klar: false`. Utan ett tillval säger bara den funktionen till | Den publika sidan slocknar när en nyckel saknas |
| Från 5.2 PR 4a: bygget stannar med `VERCEL_ENV=production` utan spelserverns inställningar, och går i alla andra lägen | Ett bord i produktionen som inte når spelservern |

Node hittar inte `next/navigation`, `next/headers` eller `next/server` utan filslut (mätt: `ERR_MODULE_NOT_FOUND`, 24.22.3). De importeras därför med `.js` på slutet, och det går (mätt).

| Mot startade appar, över nätet utan webbläsare (`prov/klick`) | Vad det visar | PR |
|---|---|---:|
| Varje adress och varje rutt mot varje kontotyp: inloggning, 403 eller svaret | Att sidan verkligen använder beslutet | 3a för webben, 4 för studion. Varje senare PR får sin rad med genom att lägga en rad i `sidor.ts` och en fil `rutt.ts` bredvid rutten |
| Samma ordning av regler som hos Vercel | Startprogrammets fördelare läser `vercel.json`, och `/studio` går genom webbens `proxy.ts` | 2b, 4 |

| Med webbläsare | Vad det visar |
|---|---|
| Logga in som varje roll, rollval, byta vy, logga ut | Hela flödet |
| `/studio` utan session: till inloggning och tillbaka till samma sida | Två appar, en kaka, rätt adress |
| Skicka formuläret innan sidan är levande | Inget lösenord i adressen |
| Öppna länken för lösenord | Nyckeln är borta ur adress och historik |
| Bara tangentbord genom inloggning, dialog och meny | Fokus syns och kommer tillbaka |
| Tvingade färger, mindre rörelse, 200 % text, 320 px bredd | Inget försvinner |
| Osparat arbete | Frågar en gång |
| Konsolen är tom under CSP på alla sidor | Inget blockerat |

| Riktig telefon (iPhone och Android) | Vad det visar |
|---|---|
| Lösenordshanteraren fyller i och sparar | Rätt fältnamn |
| Tangentbordet täcker inte knappen | – |
| Tumme på 44 px, huvudet som ligger kvar | – |
| Typsnitt på mobilnät | Texten syns direkt och hoppar lite |

## 6. Leveranser i ordning

I den ordning de går in. Ingen PR får vara större än 1 500 rader med prov. *(Ersatt 31 december: se [protokollet](../PROTOKOLL.md), Beslut, nummer 13 från den kvällen.)*

| PR | Innehåll | Det man ser | Kräver | Rader (skattat) |
|---:|---|---|---|---:|
| F1 (inne) | Beroenden: `tailwindcss` och `@tailwindcss/postcss` 4.3.3, `clsx`, `tailwind-merge`, `lucide-react`, tre typsnittspaket | – | – | 60 |
| 1 (inne) | `visning/utseende` ordning 1 med `belopp.ts` och `ordlista.ts`, Tailwind i webben, entrén | `/` i bläck och lime, med stor rubrik och bord i bild | F1 | 1 150 |
| 6a (inne) | Komponenter i ordning 2, och **visningen**, med studions två avdelningar och kartan som bild. Kartans tal läses ur listan från games (183 klipp och 124 kortplatser vid frysningen, räknat) och skrivs aldrig in för hand | `/visning` på webben: rollvalet, chefens översikt, *Nytt spel* och studions fem steg i två avdelningar. Går att öppna på telefonen. *Nytt spel* byggs här med en scen att välja, och en liten uppföljning efter 6b gör de tre raderna dealer, bakgrund och bord (förplan 5.3, avsnitt 6) | 1 | 1 300 |
| F2 (inne) | Beroenden: `@radix-ui/react-dialog`, `react-select`, `react-tooltip` | – | – | 40 |
| 6b (inne) | Komponenter i ordning 3, `delar/osparat.ts`, prov av kontrast, fokus och tvingade färger | Dialog, rullista och kvitto i visningen | 6a, F2 | 800 |
| 2 (inne) | `sidor.ts`, `sida.ts`, `miljo.ts`, `proxy.ts`, CSP, reglerna i `form.ts`, hälsa, 404 och fel, mapparna för texter och språkvalet. Ordet *version* i ordlistan. `proxy.ts` väljer ut webbens egna kakor före `signera` | "Sidan finns inte" i rätt utseende; skyddade adresser skickar till inloggning | 1, etapp 4 steg 4, och bara `grund/ingress` ur steg 7 (dess del B, som är inne på `main`) | 1 200 |
| 2b (inne) | Startprogrammet i `prov/klick`: webb, databas och fördelaren. **Provkonton:** Scout med båda vyerna, och en administratör som är medlem i både Scout och ett provbolag | Ett kommando startar allt på den egna datorn | 2, 5.1 F3 | 450 |
| 3a (byggs) | Inloggning, rollval, återväg, utloggning, skal för `/chef` och `/spelbolag`, `delar/skicka.ts`, `texter/fel/konto.ts` | Logga in med provkontona. Rätt meny per roll. Chefen ser översiktens rutor med streck. Kortet *Utvecklare* säger *Kommer* till PR 4 | 2b, och `grund/publicering/adress` ur etapp 4 steg 5, som är inne | 1 050 |
| 4 (byggs, efter 3a) | `ytor/studio` som eget projekt, proxy, `studioadress`, de fem stegen med en sida var, i två avdelningar med egna mappar och menyer. Ordlistan får ett argument för ytan. Raden i startprogrammet som startar studion. **Beställt av etapp 6:** säkerhetsregeln för 3D är en rad per sida. Prövas av ledaren vid intaget; det som saknas tas i en liten uppföljning | Välja Utvecklare, landa i studion och klicka igenom alla fem stegen, under *Skapa dealer* och *Studion* | 3a, 6a. **Går in direkt efter 3a, före allt annat** | 950 |
| 3b | Glömt och välj lösenord | Välja lösenord med en länk. Mejlet går troligen genom Resend (enligt ägaren 30 december, inte läst mot tjänsten), och kontot läses innan den här PR:en byggs. Nyckel och avsändare läggs i webbens inställningar | 3a | 400 |
| 5 | Registrering | Skapa konto från ett bolags lobby och komma tillbaka dit, på svenska eller engelska | 3a, etapp 4 steg 3 | 400 |

Summa omkring 7 700 rader inklusive prov, utöver F1 och F2 (**skattat**). *Inne* betyder att leveransen ligger på `main` (30 december 2026).

Paket med React får egna typinställningar, `tsconfig.json` och skriptet `typer`, och står i rotens `exclude`. `visning/utseende` är mönstret, och `ytor/studio` följer det i PR 4.

| Samtidigt | Skäl |
|---|---|
| 6a och 6b med hela etapp 4 | De behöver bara PR 1 |
| 2 efter 1, aldrig samtidigt | `csp.ts` ligger i paketet som PR 1 skapar, 404-sidan har dess utseende och `form.ts` kräver ordet `oppenSida` på entrén |
| 3b, 5 och 4 | Olika mappar, men 4 går först |
| Chefens och bolagets sidor | Från PR 3a |
| Spelarens sidor | Lobbyn från PR 2b, bordet från PR 3a. PR 5 behövs bara för klickprovet med ett nytt konto |
| Scenytan och kartan i studion | Från PR 4 |

**Provkontona.** Kommandot `node prov/klick/start.ts` skapar dem genom de vanliga dörrarna och aldrig med egen SQL: `skapaBolag`, `bjudIn` och `valjLosenord`, där länken tas ur brevet i stället för ur ett mejl. Lösenorden slumpas vid varje start och skrivs ut en gång i terminalen, aldrig i en fil eller ett argument. Spelaren och det utlagda demospelet läggs till av 5.2 PR 2b. Ägaren har sagt ja till provkonton och två demospel i molnets databas (29 december). Ledaren säger till när det körs.

## 7. Risker, och det som lämnas till etapp 6

Sannolikhet (S) och påverkan (P) 1–5, **skattat**.

| Risk | S | P | Åtgärd |
|---|---:|---:|---|
| Etapp 4 är byggd till 79 % (steg 1 till 5 och delar av steg 7 ligger på `main`, 30 december), och en dörr i resten kan få annan form | 3 | 3 | Önskemålen i avsnitt 4 står i förplanerna. Dörrarna nås bara genom `sida.ts` och ruttfilerna |
| Två Next-appar på samma domän: fel adress vid vidareskick eller sidor som krockar | 3 | 4 | Vidareskick till inloggningen använder full adress ur `PUBLIK_ADRESS`. Webbläsarprov i PR 4 |
| Realtidskanalen ligger i webbens projekt och har också webbens databasadress i sin miljö | 2 | 4 | Kanalen läser den aldrig, och den behöver ingressens hemlighet ändå. Ledaren avgör om den ska flyttas |
| CSP stoppar film, 3D eller scenytans motor | 4 | 3 | Regeln bor i en funktion, behoven står samlade i avsnitt 4, och varje PR som använder ett av dem provar det |
| En sida glöms utan skydd | 2 | 5 | Grinden och provet per kontotyp |
| Återvägen kan lura någon till en annan plats | 2 | 4 | Bara kända sidor |
| Mejlet går troligen genom Resend (enligt ägaren 30 december), men kontot är inte läst mot tjänsten, och nyckel och avsändare är inte satta i webbens inställningar. Då går inbjudan och nytt lösenord inte att använda | 3 | 4 | Risken är 3 tills kontot är läst, och det läses före PR 3b. Inget nytt konto behövs. Inloggningen fungerar utan, och provkontona skapas utan mejl |
| GitGuardian fäller kod utan hemligheter: två tilldelningar till användarnamn och lösenord i rad, eller en nyckel som heter lösenord med en variabel som värde | 3 | 1 | Ingen obligatorisk check, och den stoppar ingen merge (ägaren 30 december). Ledaren läser raden och mergar om det inte är en riktig hemlighet. Bygg ändå adresser ur delar och använd kortformen |
| Produktionsbygget stannar för att spelserverns inställningar saknas när 5.2 PR 4a går in | 2 | 3 | Ledaren ser att de är satta i webbens projekt före mergen. Den förra utläggningen ligger kvar till dess |
| Visningen tas för den färdiga produkten, eller blir kvar | 2 | 3 | Ordet *Exempel* på varje sida. Den PR som bygger den riktiga sidan stryker exemplet, och `sidor.ts` visar vad som är kvar |
| Tailwind missar klasser i delade mappar | 3 | 3 | Provet på byggd CSS |
| Utseendet glider till flera stilar när tre delar bygger samtidigt | 3 | 3 | Färger och storlekar bara i `stil.css`; nya komponenter i `visning/utseende` |
| Två språk fördröjer spelarens sidor | 3 | 2 | Typen fäller en text som saknas; chef, bolag och studio är bara på svenska |
| Rollvalet känns som ett onödigt klick | 3 | 1 | Hoppas över när återvägen säger vyn |

**Inte kontrollerat:** att vidareskick i Next 16.4.6 lägger till `/studio` själv (bara en kommentar i gamla koden säger det), att bygget läser `postcss.config.json` (dokumentationen säger det), att `proxy.ts` kan skicka `/studio` till ett annat projekt med kakor och filer i behåll, och hur stort typsnittet Inter blir på nätet. Allt provas i den PR som använder det.

**Lämnas till etapp 6**

| Vad | Skäl |
|---|---|
| Det som händer bakom knapparna i studions steg 1, 2 och 5, att beställa och ändra klipp i steg 3, och biblioteket | Studions egen etapp. Sidorna finns från PR 4, och kartan i steg 3 går att läsa från 5.1 PR 5d |
| Spara, låsa och lösa krockar i steg 4 (KRAV 20) | Scenytan i etapp 5 sparar inget |
| Dela ut rollerna `chief` och `developer` | Vyerna provas nu, men bara `admin` behövs. Före utdelningen rättas att `chief` har rätten `konto.bjud_in` fast bara `admin` går att bjuda in |

**Senare, utan etapp**

| Vad | Skäl |
|---|---|
| Engelska för spelbolaget | Ingen har bett om det |
| Ljust läge och bolagets egna färger | Få val |
| Glömt lösenord för spelare | Spelaren har ingen e-post. Chefen sätter ett nytt |
| Agenter, chatt och tal | Egen modul om det kommer tillbaka |
