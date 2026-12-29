# Etapp 5: läsning av flyttlistan

## Slutsats

- Etapp 5 har **200 filer** i listan, varav **41 provfiler**. Steg 1 är nästan tomt: scenytans kod finns inte i listan utan kommer ur casino och games eller skrivs ny.
- Steg 3 går inte att ta in mapp för mapp som listan står: 89 av 93 kodfiler hänger ihop i en enda importgrupp. Fem kopplingar måste klippas först.
- Spelbordets klient (11 filer) är en PR och väntar enligt scenytan på leverans B. Resten av steg 2 kan börja före.
- Scenytans studioskal behöver inloggning i etapp 5, men listan lägger all inloggning i `ytor/webb`, som studion inte får läsa.

Källor: `flyttlista/LISTA.md` och `NOTER.md`, koden på `09a3002b`, `malbild/scenytan.md` och stommens `granser.json`. Alla tal är **räknade** ur dem om inget annat står. Inget är byggt eller kört.

## 1. Filer per steg och sätt

| Steg | Flytta | Bind om | Skriv om | Summa | Varav prov |
|---|---:|---:|---:|---:|---:|
| 1, format och innehåll | 2 | 0 | 2 | 4 | 0 |
| 2, spelarens webb | 14 | 39 | 33 | 86 | 24 |
| 3, bolag och chef | 12 | 75 | 23 | 110 | 17 |
| **Summa** | **28** | **114** | **58** | **200** | **41** |

17 av de 28 "flytta" är JavaScript (13 i steg 2, 4 i steg 3). Ny kod ska vara TypeScript, så räkna dem som "bind om" (bedömning).

## 2. Var filerna hamnar

Räknat på radens första plats.

| Steg | Mapp | Filer |
|---|---|---:|
| 1 | `grund/filer` | 2 |
| 1 | `innehall/dockor` | 1 |
| 1 | `visning/utseende` | 1 |
| 2 | `ytor/webb/prov` | 17 |
| 2 | `ytor/webb/app/(spelare)/lobby` | 15 |
| 2 | `spel/blackjack/klient` | 13 |
| 2 | `ytor/webb` (lib och proxy) | 12 |
| 2 | `ytor/webb/app/(spelare)`, utom lobbyn | 10 |
| 2 | `ytor/webb/app/logga-in` | 7 |
| 2 | `spel/blackjack/prov` | 6 |
| 2 | `ytor/webb/app` (api 3, layout och fel 2) | 5 |
| 2 | `prov/hand` | 1 |
| 3 | `ytor/webb/app/spelbolag` | 25 |
| 3 | `ytor/webb/app/chef/bolag` | 22 |
| 3 | `ytor/webb/delar` | 17 |
| 3 | `ytor/webb/prov` | 16 |
| 3 | `ytor/webb/app/chef`, övrigt (därav `konton` 6) | 21 |
| 3 | `grund/planbok` (därav 1 prov) | 3 |
| 3 | `ytor/webb` (lib), `app/api`, `app/logga-in` | 6 |

12 rader har två platser: 7 i steg 2 (`server-ui`, `index.html` och 5 prov) och 5 i steg 3 (`economy-journal` 3 filer, `partner-copy`, `overview.jsx`).

## 3. Rader som måste gå i samma PR

Grupperna bygger på importer mellan kodfiler i samma steg, plus rader med samma målfil. Uppdelningen i PR:er är en bedömning.

### Steg 1
Inga kopplingar mellan de 4 filerna. `dealer-identity.mjs` måste dock klippas ur sina läsare i `grund/` och `packages/navigation/game-entry.mjs` när den tas in.

### Steg 2

| PR | Innehåll | Kodfiler | Måste före |
|---|---|---:|---|
| Bordet | `shared-room-{app,view,client,controller,layout,command-client,shortcuts,waiting}`, `abort-signals`, `presentation-startup`, `game-overlay-layout` | 11 | leverans B |
| Lobbyn | alla `client/lobby/*`, `public-lobby-catalog`, `player-catalog` | 14 | `player-lobby` före eller med |
| Inloggningen | `design-preview-paths`, `next-page-navigation`, `partner-login-return`, `studio-login-client` (med `.d.mts`), `workspace-surfaces`, `partner-login.tsx`, `studio-login.tsx` med css, sidorna `login` och `set-password` | 13 | – |
| Spelarsidorna | `game/route.ts`, `player-area*`, `player-profile-form`, historik, profil, `server-ui`, `player-login/route.ts`, `player-lobby` | 9 | före lobbyn (`player-lobby`) |
| Ingången | båda `proxy.ts` (samma målfil) och `admin-page-security` | 3 | – |
| Entrén | `page.tsx` och `site-nav.tsx` | 2 | `visning/utseende` |

- `server-ui.mjs` binder ihop Spelarsidorna och `logga-in` (`player-login/route.ts` läser den). Dela filen eller håll dem i samma PR.
- Fyra filer utan kopplingar (`shortcuts`, `waiting`, `abort-signals`, `command-client`) kan brytas ut före bordet. Prov från etapp 4 väntar på dem.
- `blackjack-entry.{mjs,html}` hör i praktiken ihop med inloggningen, fast listan lägger `.mjs` i klienten (`NOTER.md`). `index.html` delas mellan sida och klient.

### Steg 3, i denna ordning

| PR | Innehåll | Klipp som krävs |
|---|---|---|
| 1 | `economy-journal`: summeringen till `grund/planbok`, format till chefen | chefen läser bara format och namn |
| 2 | `ytor/webb/delar` och `partner-words` | se tabellen nedan |
| 3 och framåt | chefens yta: skal, bolag, konton, drift | `table-card-controls.tsx` slutar läsa `table-card.tsx` |
| parallellt med 3 | bolagets yta | – |

| Koppling som går fel håll | Lösning |
|---|---|
| `delar/palette-items` läser `chef/admin-menu` | adresserna skickas in (står i raden) |
| `delar/palette-items` läser `spelbolag/partner-room-selection` | skicka in eller flytta till `delar` |
| `delar/partner-session-actions.tsx` läser `partner-copy` | orden delas ut till `delar` (står i raden) |
| `delar/partner-session-actions.tsx` läser `partner-session-actions.mjs` | den raden flyttas till `delar` |
| `chef/table-card-controls` läser `spelbolag/table-card` | bara `TableState` och `TableRemove` skrivs, hos chefen |

Par som alltid går ihop: `.mjs` med `.d.mts` (typfilen försvinner), `.tsx` med sin `.css`, `leave-guard.tsx` med `use-leave-guard.ts`, och `portal-toaster.tsx` med `command-palette.css` (rad 67-74).

## 4. Provfiler och fall

Fallen är anrop av `test()` och `it()` i den gamla koden. Det är inte antalet som blir kvar: många rader säger att fall stryks. Fall som skapas i slingor räknas en gång.

| Steg och grupp | Provfiler | Fall |
|---|---:|---:|
| 2, bordet (`spel/blackjack/prov`): app 123, client 42, layout 33, waiting 7, shortcuts 4, abort 4 | 6 | 213 |
| 2, hand (`shared-room-command-client`) | 1 | 17 |
| 2, inloggning | 5 | 51 |
| 2, proxy, ramning, plattform och adresser | 5 | 48 |
| 2, lobby | 3 | 38 |
| 2, spelingång | 2 | 32 |
| 2, spelarsidor | 2 | 13 |
| 3, bolagets yta och delat | 10 | 90 |
| 3, chefens yta | 6 | 82 |
| 3, `grund/planbok` | 1 | 5 |
| **Summa** | **41** | **589** |

- **Fel ordning:** `partner-login.test.mjs` (steg 2) läser tre filer i steg 3 (`partner-data`, `workspace-surface-page`, `partner/login/page`). De fallen väntar till steg 3.
- **Hjälpfiler som inte följer med:** prov i steg 3 läser `jsx-require`, `cloud-presentation` och `operator-memory-pool`, som inte står i listan. De proven får nya hjälpmedel.
- **Raderad kod:** `shared-room-app` och `-layout` läser mycket som raderas (film, chatt, kalibrering). Räkna dem som omskrivningar, inte ombindningar (bedömning).

## 5. Rader som krockar med scenytan.md

| Rad eller grupp i listan | Scenytan säger | Förslag |
|---|---|---|
| Proven `shared-room-{app,client,layout}`: "stryk film" | filmklipp spelas från första versionen (avsnitt 1 och 3) | Stryk den gamla filmkedjans fall. Nya filmfall skrivs ur avsnitt 6 (nekat `play()`, saknat klipp, komma ikapp). |
| `presentation-startup`: "väntan på klick för film klipps" | två videoelement och `play()` kan nekas; klockan lägger kortet (regel 15) | Ingen väntan före bordet. Telefonprovet (leverans A) avgör om ett tryck behövs för filmen. |
| `shared-room-view` till `Spelbord.tsx` och `shared-room-app` | planen räknas i `klient/valj-rorelse.ts`, uppspelarna bor i `visning/scen3d` (regel 7, avsnitt 6) | Skriv raderna efter leverans B:s gränssnitt. Listan nämner det inte. |
| `proxy.ts` (båda) | film, kortspår och klipp hämtas från Blob; spåren genom en skyddad rutt | CSP och proxy måste släppa in film från Blob. Raden klipper bara gamla grenar. |
| `partner-views.css`, `portal.css`, `rooms.jsx`, `table-card.*`, `partner-workspace-visual` (dealerkort och film stryks) | bolaget ser stillbild, namn, märket *3D* eller *Film* och rättighetsmärkning | Nytt litet dealerkort med stillbild och märke, utan uppspelning. Inget i listan ger det. |
| `studio-login*`, `ui-server.ts`, `next-page-navigation*` till `ytor/webb` | leverans B har ett skal av `ytor/studio` med inloggning (steg 1) | Sessionsprövningen läggs i `grund/konton` (`skyddad()`) före B. Listan har inloggningen i steg 2 och 3. |
| Hela steg 2 efter steg 1 | klienten får börja först efter leverans B | Bara bordets PR väntar. |

Inga rader i listan motsvarar `innehall/filmklipp`, de 4 nya tabellerna, intaget av 83 rörelser eller förbudet mot `innehall/rigg/figur` i klient och webb. De är ny kod och behöver egna uppgifter i planen.
