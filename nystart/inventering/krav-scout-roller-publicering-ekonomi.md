# Krav: Scout, roller, publicering och ekonomi

Underlag: main `09a3002b0`, läst 29 december 2026. Bara kod och SQL är lästa: inga tester är körda och molnets databas är inte kontrollerad. Rader märkta **Bedömning** är förslag; övrigt är läst i koden.

Inloggning, bolagsmodell och blackjackens pengaflöde är stabila nog att bära den nya strukturen. Rollerna chef och utvecklare finns inte: hela Scout har en enda roll, `admin`. Publiceringen fungerar men är tyngst i repot, eftersom samma spelbord beskrivs på flera ställen och ändras via åtta olika åtgärder. Ett spelbolag kan i dag justera sina bord men inte skapa eller publicera ett nytt. Ekonomi per bolag finns bara som en 30-dagarsrapport för delad blackjack i partnerportalen; chefens översikt saknas helt. Alla belopp i systemet är demokrediter.

Förkortade sökvägar i tabellerna: `admin/` = `apps/admin/`, `spel/` = `services/game/`.

## 1. Inloggning
### Vägar i dag
| Vem | Sida → API | Kaka | Krav | Belägg |
|---|---|---|---|---|
| Scout | `/admin/login` → `/admin-app/api/auth/login` | `bo_jwt`, 7 dagar | `users.role` = `admin` | `admin/lib/studio-native-auth-actions.mjs:151-175` |
| Spelbolag | `/partner/login` → `/admin-app/api/partner/login` | `partner_session`, 7 dagar | `users.role` = `partner` och medlemskap | `admin/lib/partner-session.mjs:219-252` |
| Spelare | `/player-login` → `/api/auth/login` eller `/api/auth/player/*` | `player_session`, 24 h | Scout- eller spelarkonto | `spel/storage/async-player-auth.mjs:167-173, 190-315` |
| Spelare från bolagets egen sajt | `?launch=<jwt>` | `player_session`, 6 h | signerad partnernyckel | `spel/server.mjs:651-675`, `async-player-auth.mjs:175-189` |
| Gäst | förhandsvisning | `preview_session`, 7 dagar | inget konto | `spel/access/preview-session.mjs:4-16` |

En femte kaka, `lab_session`, är ett äldre alternativ till `bo_jwt` (`packages/studio-access/studio-native-auth.mjs:52-95`).

### Roller och behörighet
- `packages/studio-access/account-role.mjs:1-6`: `admin`/`superadmin` blir `admin`; `reader`/`staff`/`player` blir `player`; allt annat blir ingen roll.
- `packages/studio-access/studio-access-policy.mjs:8-10`: `STUDIO_ROLES = ['admin']`. Raderna 12-53 ger varje sektion och åtgärd ett `minimumRole`, men alla har värdet `admin`. Jämförelsen sker på ett ställe, rad 62-64.
- Rollen avgörs på servern vid varje anrop. Tokenens roll måste vara lika med kontots (`studio-native-auth.mjs:68`).
- Admin och Studio delar session: `admin/app/admin/layout.tsx:11-14` och `apps/studio/lib/auth/admin-session.mjs:48-77`.
- Admin kan bara dela ut rollen `admin` (`admin/lib/studio-admin-data.mjs:170`). Sista administratören kan inte tas bort (rad 175-180).
- Bolagets behörigheter är 13 stycken per medlemsroll (`packages/studio-access/server/partner-access-policy.mjs:19-26`).

### Sessioner
- Byte av roll eller lösenord höjer kontots epok via databastriggrar och gör gamla sessioner ogiltiga (`ops/neon-game/product-schema.sql:44-58`).
- En administratör som loggar in via spelet får även `bo_jwt` (`async-player-auth.mjs:226-241`).
- Ett inloggningsnamn måste vara unikt över Scout- och spelarkonton (`packages/studio-access/server/account-credentials.mjs:8-28`).

### Minsta ändring för chef och utvecklare
**Bedömning: ett konto med två vyer, inte två konton.**

1. Behåll `users.role = 'admin'` och samma inloggning.
2. Visa valet Chef eller Utvecklare efter inloggningen. Låt valet vara en adress, till exempel `/chef` och `/studio`, och kom ihåg det senaste valet.
3. Lägg inte valet i `users.role`: tokenens roll måste stämma med kontots, så varje byte skulle logga ut användaren.

| Alternativ | För | Emot |
|---|---|---|
| Ett konto, två vyer | Ingen ny behörighetsmodell; Jakob växlar fritt | Ingen spärr: chefen kan öppna Studio |
| Ett konto, två behörigheter | Verklig spärr; `minimumRole` finns redan som krok | Ny kolumn eller tabell, och tre filer ändras: `studio-access-policy.mjs`, `account-role.mjs`, `studio-admin-data.mjs:170` |
| Två konton | Tydlig uppdelning | Unika namn tvingar fram två inloggningar och två lösenord för samma person |

Börja med det första. Gå till det andra när någon annan än Jakob ska vara enbart chef eller enbart utvecklare.

## 2. Spelbolag
### Datamodell
| Sak | Tabell | Viktiga kolumner | Belägg |
|---|---|---|---|
| Bolag | `croupier_studio.operators` | `operator_id`, `slug`, `name`, `status` | `ops/neon-studio/005-operators.sql:5-15` |
| Bolagsroll | `operator_roles` | `role_id`, `permissions`, `delegable` | `005:16-27` |
| Medlem | `operator_memberships` | `user_id`, `role_id`, `status`, `revision` | `005:28-42` |
| Publicerat innehåll | `operator_packages` | `package_revision`, `lanes`, `games`, `tables`, `branding`, `rooms` | `005:43-56`, `023` |
| Bordets adress | `operator_table_addresses` | `/{bolag}/{spel}/{spelbord}` | `028` |
| Portalens utseende | `operator_portal_settings` | accent, logotyp, tillåtna inbäddningar | `028` |
| Journal | `operator_audit_events` | åtgärd, före, efter | `006`, `022`, `028` |
| API-nyckel | `croupier_auth.api_keys` | `operator_id`, obligatorisk och oföränderlig | `ops/neon-game/012-api-key-operator.sql:66-79` |
| Spelare | `croupier_game.players` | `operator_id`, **får vara tom** | `ops/neon-game/014-player-operator.sql:123-125` |

- Alla Studio-tabeller har dessutom `environment_id` och `workspace_id`.
- Ett bord har ingen egen tabell. Det är en post i administrationsdokumentet som kopieras till paketets `rooms` (`packages/presentation/server/package-rooms.mjs:33-71`).
- Spelartillhörigheten är halvfärdig. Kolumnen läses tolerant och nekar ingen (`packages/storage/server/player-operator.mjs:1-16`). Spelare som motorn själv skapar får inget bolag (`spel/server.mjs:245-254`).

### Isolering
- Isoleringen ligger i koden. Databasen har främmande nycklar med bolag men ingen radbaserad åtkomst (RLS).
- Partnerportalen läser bolag och medlemskap på nytt vid varje anrop (`admin/lib/partner-session.mjs:392-417`). Inför en skrivning kontrolleras de igen under lås (`admin/lib/partner-table-api.mjs:157-168`).
- En spelare från en partnerlansering släpps bara in i sitt bolags rum (`spel/access/partner-operator.mjs:44-60`, `spel/shared-room/shared-room-access.mjs:29-46`).
- En vanlig spelare kan gå in i alla bolags rum. Det passar en gemensam lobby men inte ett bolag som vill ha egna spelare.

### Vad partnerportalen gör
Vyer: overview, rooms, dealers, players, reports, team, integration, help (`packages/navigation/workspace-surfaces.mjs:7`).

| Bolaget kan | Väg | Belägg |
|---|---|---|
| Byta dealer eller utseende i ett befintligt bord | `dealer`, `branding` (utkast, publicera, återställ) | `admin/lib/partner-branding-api.mjs:308-345` |
| Ändra språk och gräns inom det tilldelade | `room-settings` | `admin/lib/partner-table-api.mjs:215-229` |
| Pausa och öppna ett bord | `room-state` | `partner-table-api.mjs:127, 185-191` |
| Hantera sitt team | `team` | `admin/lib/partner-team-api.mjs` |
| Be Scout om material | `request`, en journalrad och inget mer | `packages/operators/server/operator-store.mjs:756-779` |

**Glapp mot målbilden:** listan över skrivande åtgärder (`partner-session.mjs:278-280, 345`) saknar "skapa bord". Bara Scout kan skapa ett rum.

## 3. Publicering
### Kedjan i dag
| Steg | Vad som händer | Lagras i | Belägg |
|---|---|---|---|
| 1. Spara scen | Dealer, bord och bakgrund per scen (`lanes`) | `croupier_studio.documents`, `kind='project'`, revision | `ops/neon-studio/001-studio-metadata.sql:13-22`, `admin/lib/studio-document-api.mjs:74-111` |
| 2. Skapa bord | Guide i tre steg: material, klipp, spelbord | Administrationsdokumentet | `admin/components/admin/lib/room-quick-create.mjs:12, 146` |
| 3. Slå ihop | Scenen kopieras in i bolagets innehåll | Paketets `branding` | `admin/lib/rooms/presentation-room-api.mjs:165-209, 391-447` |
| 4. Publicera | Ny rad N+1 under bolagslås, med journal | `operator_packages` | `packages/operators/server/operator-store.mjs:659-749` |
| 5. Spelinställningar | Gränser, språk och tider som ny version | `shared_table_configs`, `shared_table_config_heads` | `packages/presentation/server/room-game-publication.mjs:153-238` |
| 6. Motorn läser | Hämtar paketet, cache högst 30 s | minne | `spel/storage/operator-package-reader.mjs:10-73` |
| 7. Motorn kontrollerar | Paketets bindning = aktuell version, samma presentationshash | – | `spel/shared-room/shared-room-access.mjs:71-130` |
| 8. Klienten | Får färdigt val av dealer, bord och bakgrund | HTML och socket | `packages/presentation/server/game-entry-selector.mjs:42-127`, `spel/server.mjs:1037-1059` |

### Versionsbegrepp
| Begrepp | Betyder | Behövs i nya? |
|---|---|---|
| Dokumentrevision | Skydd mot samtidiga ändringar i utkast | Ja, för sparade konfigurationer |
| `package_revision` | Hela bolagets innehåll, alla bord samtidigt | Nej, versionera per spel |
| `configVersion` (`room-config-<uuid>`) | Bordets spelinställningar, låses för rundan | Ja, det är spelets skydd |
| `presentationHash` | Binder inställningarna till utseendet | Nej, om båda ligger i samma version |
| `branding.roomGameConfigVersions` | Pekare från paket till `configVersion` | Nej, ersätts av en främmande nyckel |
| `branding.roomOverrides` | Bolagets dealer eller utseende i ett enskilt rum; vinner över bolagets val och scenens förval (`presentation-package.mjs:207-217`) | Nej, ersätts av fält på spelet |
| Kapabilitetsversioner | Vad en viss motorversion klarar | Nej, i en ren stomme |

- Ny `configVersion` hämtas när rundan nollställs (`spel/games/blackjack/table/coordinator.mjs:277-294`). En pågående runda byter alltså aldrig regler. Behåll den egenskapen.
- Publiceringen har åtta åtgärder i en API-väg: `publish-room` plus sju till (`admin/lib/operator-package-api.mjs:31-35, 88, 97, 327-330`).
- Ett bord utan publicerade inställningar visas som "förbereds" i lobbyn (`packages/operators/server/public-rooms.mjs:60-62, 182`).

### Minsta kedja som måste finnas kvar
**Bedömning.** Tre tabeller räcker:

| Tabell | Innehåll |
|---|---|
| `scene_versions` | `scene_id`, `version`, `dealer_id`, `table_id`, `background_id`, placering, `created_by`. Ändras aldrig efter att den sparats |
| `games` | `game_id`, `operator_id`, namn, adress, status (utkast, live, pausad), aktuell version |
| `game_versions` | `game_id`, `version`, scenversion, språk, gräns, tider. Ändras aldrig; motorn låser den per runda |

| | Utvecklaren | Spelbolaget |
|---|---|---|
| 1 | Väljer dealer, bord och bakgrund | Väljer en färdig scen ur sin tillåtna lista |
| 2 | Sparar scenen (ny version) | Anger namn, språk och gräns |
| 3 | Lägger ut den: väljer bolag, namn, språk och gräns | Publicerar till egna spelare |
| 4 | Kan tillåta scenen för fler bolag | Kan pausa eller byta scen |

- Båda använder samma publiceringsfunktion på servern. Skillnaden är behörigheten och listan med tillåtna scener (`operator_id` + `scene_id`).
- Publiceringen sker i en transaktion: ny `game_versions`-rad, ny pekare i `games` och en journalrad.
- Tre egenskaper ska följa med från dagens kod: bolagslås, konfliktkontroll på förväntad version och journal i samma transaktion (`operator-store.mjs:659-749`).

## 4. Ekonomi
### Data som finns
| Källa | Innehåll | Räcker den per bolag? |
|---|---|---|
| `croupier_game.transactions` (`ops/neon-game/product-schema.sql:11-15`) | spelare, typ, belopp, valuta, tid | **Nej**, varken bolag eller rum har kolumn |
| `source_key` på samma tabell (`008-shared-wallet.sql:5-7`) | delat bord: rum och spelare inbakade i text | Bara indirekt (`table/postgres-wallet.mjs:46-68`) |
| `shared_table_audit`, posten `wallet.settlement` (`coordinator.mjs:365-381`) | runda, spelare, insats, utbetalning, netto, valuta, tid | **Bästa källan**; bolaget nås via rummets konfiguration |
| `players` | saldo och en valuta per spelare | Bara om `operator_id` är ifyllt |

- Allt är demokrediter: 1 000 i startsaldo, valutor USD, EUR och SEK med fasta kurser (`spel/server.mjs:239-250`).
- Journalens innehåll är JSON-text i en tabell utan index på rum eller tid (`ops/neon-game/009-shared-blackjack.sql:24`). En rapport måste därför läsa bakåt genom raderna.

### Vyer och API i dag
| Vy | Visar | Begränsning | Belägg |
|---|---|---|---|
| Partner › reports | Insats, utbetalning, resultat per bord, dag och valuta | 30 dagar, högst 100 000 rader, bara delad blackjack | `admin/lib/partner-game-readout.mjs:13-17, 43-69, 114-137` |
| Admin › Översikt | Antal bolag, bord, dealers och spelare | Inga pengar | `admin/app/admin/page.tsx:55-60` |
| `GET overview` | Dagens summa per transaktionstyp | Alla bolag ihop, och valutor summeras i samma tal | `admin/lib/studio-admin-data.mjs:103-109` |
| `GET transactions` | Senaste 100 raderna | Ingen period, inget bolag | `studio-admin-data.mjs:125-131` |

- Partnerrapporten tar bara med bord i bolagets nuvarande paket (`admin/lib/partner-data.mjs:246-247`). När ett bord tas bort försvinner dess historik ur rapporten.
- Admins journalkod slår fast att den inte räknar ut spelintäkt (`admin/components/admin/lib/economy-journal.mjs:20-37`).

### Vad som saknas för chefens översikt
1. **En avräkningstabell**, en rad per spelare och runda: `operator_id`, `game_id`, `round_id`, `player_id`, `currency`, `staked`, `returned`, `settled_at`. Den skrivs i samma transaktion som `settle`.
2. Index på bolag och tid, och dagssummor när mängden kräver det.
3. Valfri period och jämförelse med föregående period.
4. Resultat (insats minus utbetalning) per bolag **och valuta**. Valutor ska inte summeras utan en bestämd kurs.
5. Aktiva spelare och antal rundor per bolag.
6. Obligatoriskt bolag på spelaren, eller ett uttalat "Scouts egna spelare".
7. Roulette i samma källa, om roulette ska finnas kvar.

**Bedömning, snabbväg:** en första chefsvy kan köra `readPartnerReports` för varje bolag och summera. Då följer dagens begränsningar med. Avräkningstabellen är liten och bör byggas direkt i den nya stommen.

## 5. Spelaren
| Steg | Adress | Bärande filer |
|---|---|---|
| 1. Entré | `/` | `apps/web/app/page.tsx` (knappen leder till `/lobby`, rad 40) |
| 2. Lobby | `/lobby` | `admin/app/lobby/[[...path]]/route.ts`, `admin/client/lobby/*` (cirka 3 200 rader) |
| 3. Bolag och bord | `/api/operators`, `/api/operators/{bolag}/rooms` | `spel/operators/public-operators.mjs`, `packages/operators/server/public-rooms.mjs:92-193` |
| 4. Val till länk | `/game?game=&operator=&table=&dealer=` | `admin/client/lobby/lib/catalog.mjs:132-139`, `packages/navigation/game-entry.mjs:61-70` |
| 5. Inloggning vid behov | `/player-login` | `apps/web/lib/server-ui.mjs:81-89`, `spel/storage/async-player-auth.mjs` |
| 6. Speldokument | `/blackjack` i motorn | `server-ui.mjs:19-46`, `spel/server.mjs:1019-1059`, `spel/public/index.html` |
| 7. Bordet | socket `/shared-room/…` | `spel/public/{shared-room-app,shared-room-client,shared-room-view}.mjs`, `spel/shared-room/{shared-room-upgrade,shared-room-channel,shared-room-service}.mjs` |
| 8. Rundan | kommandon till servern | `spel/games/blackjack/{core,round}.mjs`, `spel/games/blackjack/table/*` |

- Vägen går genom tre appar och motorn: web, admin (där lobbyn ligger), web igen och sedan Render. Adresserna fördelas i `vercel.json:69-85` och `packages/navigation/server/platform-routing.mjs`.
- Lobbyns lista är offentlig. Inloggning krävs först vid `/game`.
- Bolagslistan läser alla rum för varje bolag i tur och ordning, utan cache (`public-operators.mjs:35-60`). Den blir långsammare för varje nytt bolag.
- Servern äger kort, sko, slump, regler och utfall. Klienten skickar kommandon och ritar resultatet.

**Bedömning:** lägg entré, lobby och spelsida i samma webbapp. Då försvinner lobbyns egna klientpaket i Admin, omskrivningarna av HTML i `server-ui.mjs` och de flesta gamla adresserna.

## 6. Förslag
### Minsta uppsättning sidor: 12
| Roll | Sida | Bärs av dagens filer |
|---|---|---|
| Alla på Scout | Logga in, med val av Chef eller Utvecklare | `admin/components/studio-login.tsx`, `studio-native-auth-actions.mjs`, `studio-native-auth.mjs` |
| Chef | Översikt: resultat, insats, rundor och aktiva spelare per bolag | Ny sida; `partner/views/report-figures.mjs`, `components/portal/charts.tsx`, frågorna i `partner-game-readout.mjs` |
| Chef | Bolag: ett bolags siffror, spel, team och status | `admin/app/admin/companies/*`, `operator-store.mjs` (bolag, roller, medlemmar) |
| Utvecklare | Studio: dealer + bord + bakgrund, spara | Ny vy för GLB-dockan; idén ur `admin/app/admin/scenes/[id]` |
| Utvecklare | Bibliotek: dealers, bord, bakgrunder och scener | `admin/app/admin/{dealers,material,scenes}`, kraftigt förenklat |
| Utvecklare | Spel: lägg ut, pausa, byt version | Ersätter `new-table-flow.mjs` och `room-release.mjs`; behåll `room-game-config.mjs` |
| Spelbolag | Logga in | `partner-login.tsx`, `partner-session.mjs:219-252` |
| Spelbolag | Mina spel: skapa, publicera, pausa | `partner/views/rooms.jsx`, `partner-table-api.mjs`; att skapa är nytt |
| Spelbolag | Rapport och team | `partner/views/{reports,team}.jsx`, `partner-team-api.mjs` |
| Spelare | Lobby, som också är entrén | `admin/client/lobby/*`, `public-rooms.mjs` (förenklad) |
| Spelare | Logga in eller skapa konto | `spel/public/blackjack-entry.html`, `async-player-auth.mjs` |
| Spelare | Bordet, med saldo och historik | `spel/public/shared-room-*.mjs`, `spel/shared-room/*`, `async-player-results.mjs` |

### Vad som blir över
- Admin: 23 sidor under `/admin` blir fem till sex. Över blir klippkarta, röst, agenter, integration, personliga konton och separata underinställningar.
- Partner: vyerna overview, dealers, players, integration och help. Behåll integration bara om bolag ska starta spel från sin egen sajt.
- Studio: `/snabb` och `/scen`, om klippbaserade dealers ersätts av GLB-dockan.
- Webben: `/about`, egna sidor för profil och historik samt de gamla speladresserna.

### Mest värdefullt att ta med
| Del | Värde 1–5 (skattning) | Varför |
|---|---|---|
| Blackjackkärnan och delat bord: `spel/games/blackjack/**`, `packages/game-rng` (cirka 2 800 rader) | 5 | Regler, sko, pengar, tidsgränser och journal på servern |
| Plånbok och bord i SQL: `008-shared-wallet.sql`, `009` | 5 | Unik nyckel hindrar dubbel in- och utbetalning |
| Socketlagret: `shared-room-{upgrade,channel,service}.mjs` | 4 | Återanslutning och flera spelare; rensa bort tal och klipp |
| Sessioner med epok och källstämpel | 4 | Gamla sessioner dör direkt vid roll- eller lösenordsbyte |
| Bolag, roller, medlemskap, `partner-access-policy.mjs` | 4 | Fungerande modell som passar målbilden |
| Gränsprofiler: `packages/presentation/contracts/room-game-config.mjs:5-10` | 4 | Enkelt val för utvecklare och bolag |
| Rapportberäkningarna och journalfrågan | 3 | Grund för chefens vy, men ny källa behövs |

### Största lasten
1. **Paketkedjan:** fryst och komprimerad presentation, storleksgränser och kapabilitetsförhandling (`presentation-package.mjs:95-133`, `presentation-runtime-readiness.mjs` 638 rader, `room-release.mjs` 847, `operator-package-api.mjs` 522, `operator-store.mjs` 1 024).
2. **Samma bord på flera ställen:** administrationsdokumentet, paketets `rooms`, paketets `branding` och spelets konfigurationstabell.
3. **Klipp, tal och agenter** som är invävda i rum, publicering och klient. De bör inte följa med via bordets kod.
4. **Gamla adresser:** `admin-workspace-routes.mjs` (131 rader), stora delar av `platform-routing.mjs` och omdirigeringarna i webben.
5. **Tre inloggningssidor och fem kakor.** Tre kakor räcker: Scout, bolag och spelare. `lab_session` och gästkakan kan utgå.

### Beslut som är öppna
| Fråga | Förslag |
|---|---|
| Ska chefen vara spärrad från Studio? | Nej till att börja med; två vyer på samma konto |
| Får vanliga spelare spela hos alla bolag? | Ja i Scouts lobby; bolagets lanserade spelare bara hos bolaget |
| Ska bolaget skapa egna spel direkt? | Ja, ur tillåtna scener och utan Scouts godkännande per spel |
| Ska roulette och soloblackjack följa med? | Nej i första etappen; då räcker en ekonomikälla |
| Ska historiken flyttas? | Går för delad blackjack via journalen; allt är demokrediter, så att börja om är rimligt |
