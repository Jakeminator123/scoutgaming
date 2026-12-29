# Kritik av målbilden: lins koden

Prövat 29 december 2026 mot `09a3002b`. `BJ/` och `ROOM/` som i målbilden. Inget prov är kört; allt är läst.

**Slutsats.** Alla sökvägar i målbilden finns och nästan alla radnummer stämmer. Felen ligger i flyttabellen: sju rader går inte att följa utan att bryta målbildens egna regler eller ge trasig kod. 38 prövade påståenden höll. 14 fynd: 7 fel, 4 luckor, 3 oklara.

## Fel

**1. Skons SQL kan inte flytta till spelet (avsnitt 12, steg 6, Lagringen).**
- Målbilden: "blackjackdelarna på rad 197, 239–252 och 319 går till spelet".
- Koden: rad 239–252 är `INSERT`, `UPDATE` och `SELECT` mot `shared_table_shoes` och `shared_table_audit`.
- Regel 4 säger att SQL bara finns i `grund/` och `innehall/*/lagring.ts`, och avsnitt 7 ger skorna till `grund/spelbord`.
- I stället: SQL:en på 239–252 stannar i `grund/spelbord` bakom porten. Bara urvalet av spelare med insats (rad 197) och kontrollen av speltider (rad 319) går till spelet.

**2. Koordinatorn går sönder om man klipper så som det står (steg 6, Koordinatorn).**
- Målbilden: "klipp rad 11–13 och 147–157, behåll de fasta tiderna på rad 192".
- Koden: det som importeras på rad 11–13 används också på rad 174, 181, 183, 190, 195 och 465, och `assertNativePresentation` anropas på rad 172 och 216.
- I stället: klipp rad 11–13, 147–165, 172–191, 195–200, anropet på 216 och `acknowledgeDealerPlayback` (449 och framåt, även i returen på 968). Behåll `publicPresentation` (143, 171). Rad 192 blir `cfg.leadMs + draws * cfg.cardMs`.

**3. Utkorgens översättning läser spelet från `grund` (steg 6, Utkorg och mottagare).**
- Målbilden lägger `BJ/presentation/outbox-presentation.mjs` i `grund/spelbord`.
- Koden: rad 6 importerar `presentationEvents`, som målbilden lägger i `spel/blackjack/kontrakt/handelser.ts`. Rad 8 importerar `PRESENTATION_CONTRACT` ur koordinatorn. Rad 7 importerar `media-family-resolver.mjs`, som är RADERA. Regel 1 förbjuder `grund` → `spel`.
- `postgres-receiver.mjs:10` importerar i sin tur `presentationForRow` ur samma fil.
- I stället: översättningen till `spel/blackjack/spelbord`; mottagaren till `grund/spelbord` med översättaren som argument; filmfamiljen (rad 7 och 28–31) klipps.

**4. Revisionskedjan går inte att "flytta" (steg 6, Revisionskedjan).**
- Koden: `BJ/table/audit-chain.mjs:5` lånar `digest` ur `shoe-proof.mjs`, som hamnar i `spel/blackjack/karna`. `chainRow` och `verifyChain` använder den på rad 12 och 22. Då läser `grund/spelbord` spelet.
- [forslag-produkten.md](forslag-produkten.md) rad 220 hade lösningen: kedjan får en egen `digest`. Den föll bort.
- I stället: bind om, med egen `digest` (samma `JSON.stringify` och sha256) och ett prov att gamla och nya kedjan ger samma hash. `SHOE_RESERVE_POLICY` (rad 6) följer `shoeClosingEvidence`.

**5. Plånbokens feltyper: ett nekat saldo blir ett internt fel (steg 3 och 6).**
- Målbilden: plånboken får "egna feltyper i stället för bordets", medan `BJ/table/ports.mjs` flyttas oförändrad i steg 6.
- Koden: `WalletDenied` definieras i `ports.mjs`, kastas av plånboken och fångas med `instanceof` i koordinatorn (rad 542, 578, 598, 612, 627, 635, 881). Rad 882 ger full rullning för andra fel. Två klasser med samma namn gör att "för lite saldo" och en blockerad runda inte känns igen.
- I stället: `WalletDenied` och `ledgerKey` flyttas till `grund/planbok` i steg 3. Koordinatorn importerar dem därifrån, och `ports.mjs` blir *bind om*. Ett prov per nekat fall.

**6. Adresskoden kan inte vänta till etapp 5 och inte bo i `ytor/webb` (steg 4, 5 och 7, samt etapp 5 punkt 2).**
- Målbilden: "Adresserna i `packages/navigation/` går till `ytor/webb`".
- Koden: `operator-slug.mjs` läses av `operator-admin-api.mjs:11`, `partner-session.mjs:1`, `public-rooms.mjs:1` och `public-operators.mjs:3`, alla på väg till `grund/` i steg 4 och 5. `operator-entry.mjs` läses av `partner-operator.mjs:6`. `ops/cloud/vercel-ingress.mjs:3-5` läser `game-entry`, `operator-slug` och `platform-routing` i steg 7.
- `grund` och `tjanster` får inte läsa `ytor`.
- I stället: bolagets adressnamn (`operator-slug`, `operator-entry`) till `grund/bolag` i steg 4; bordets (`table-address`, `packages/shared/table-address-name.mjs`) till `grund/publicering` i steg 5; listan över tillåtna vägar (`backendPlatformPath`) och avsändarens huvuden (`platformBackendHeaders`) till `grund/ingress` i steg 7. Bara omdirigeringen till sidor går till `ytor/webb`.

**7. Bordets kanal känner blackjack (steg 7, Bordets kanal).**
- Målbilden: hela `shared-room-channel.mjs` till `tjanster/spelserver/kanal`; ett nytt spel kräver bara en rad i `spellista.ts` (avsnitt 6). Bara rad 1–3 ska bort.
- Koden: `snapshotShape` (rad 52) och `eventShapes` (rad 68) räknar upp sju rutor, händer, sidospel, försäkring och dealerns kort, och rad 94 kräver kontraktet `blackjack-table/1`. Det är också här det dolda kortet stoppas. `shared-room-command.mjs:118` har samma kontraktskrav men står som *flytta*.
- I stället: formen och `projectSharedRoomSnapshot` till `spel/blackjack/kontrakt/lage.ts` och `handelser.ts`; kanalen får spelets urval genom `spellista.ts`. Provet av det dolda kortet följer med till spelet.

## Luckor

**8. Mottagarens tabell saknas i steg 1.**
- Raden Grundschemat räknar upp `006`, `008`, `009` och `014`, men inte `ops/neon-game/010-presentation-receiver.sql` (IN, skriv om). Där skapas `shared_table_presentation_receiver`, som `postgres-receiver.mjs:13` skriver till och som steg 6 flyttar in.
- Avsnitt 7 säger att schemat har "dagens form" på utkorgen till steg 8, men ger inga namn för utkorgens tre tabeller, och de ingår inte i de 45.
- I stället: lägg till `010`, och skriv att grundschemat har tre tillfälliga tabeller (utkorg, leverans, mottagare) fram till steg 8.

**9. Bordets tider har ingen källa.**
- Steg 2 pekar på `room-game-config.mjs:5-10` för `{granser,tider}.ts`. Där finns bara `betMs`, `actionMs` och gränserna, inte `leadMs` och `cardMs`.
- I dag räknas de ur filmklippens längd i `packages/presentation/server/native-room-game-material.mjs:172-183`, som raderas. `room-game-publication.mjs:146` kopierar dem därifrån.
- I stället: ange vem som sätter de första värdena och hur, till exempel ur längsta klippet per handling, och kravet att publiceringen nekar en scen vars klipp inte ryms.

**10. Delar av inloggning och bolag har ingen rad.** Dessa är IN men saknas i avsnitt 12:

| Fil | Vad den bär |
|---|---|
| `apps/admin/lib/studio-admin-accounts.mjs` | Skapa och bjuda in konton |
| `packages/studio-access/server/bo-auth-epoch.mjs`, `account-role.mjs`, `studio-scope.mjs`, `display-name.mjs`, `server/craig-identity.mjs` | Epok, roll och felkoder; importeras av filer som har rader |
| `services/game/public/player-account-rules.mjs` | Regler för namn och lösenord; `async-player-auth.mjs` importerar den |
| `apps/admin/lib/{partner-workspace-access,operator-audit-context}.mjs`, `packages/operators/server/operator-audit-actions.mjs` | Behörighet i bolagets yta och journalens handlingar |
| `packages/presentation/contracts/shared-room-replay.mjs` | Återanslutning; läses av både servern och `shared-room-client.mjs` |
| `services/game/public/{abort-signals,blackjack-entry,presentation-startup}.mjs` | Spelbordets sida och inloggning |
| `ops/neon-studio/roles/*.sql` | Rättigheter; tabellen nämner bara `ops/neon-game/roles/` |

I stället: egna rader i steg 1, 4 och 7.

**11. Bolagets yta och chefens översikt har ingen flyttlista (etapp 5, punkt 3).**
- 146 IN-filer under `apps/admin` och 16 under `apps/web` nämns inte i avsnitt 12, bland dem `components/partner/**`, `lib/partner-data.mjs` och `components/admin/lib/economy-journal.mjs`. Punkten är en mening. Räknat: `domar.json` med slutdom IN, utan prov, jämfört med sökvägarna i avsnitt 12.
- I stället: en rad per grupp med ny plats och sätt, eller en uttrycklig hänvisning till slutdomarnas lista per grupp.

## Oklart

**12. Vem spärrar en spelare?**
- Avsnitt 14 väljer databasfunktionen. Slutdomen behåller det signerade kommandot (`apps/admin/lib/studio-game-authority.mjs`, IN, bind om; `slutdomar/admin-lib-rot.json:462` och `:945` ber ledaren välja). Avsnitt 12 säger att slutdomarna gäller vid skillnad, så där vinner fel väg.
- I stället: skriv att avsnitt 14 går före slutdomarna, och att `studio-game-authority.mjs` och `packages/shared/studio-game-command.mjs` raderas.

**13. En eller två processer i spelserverns container?**
- Avsnitt 9: "Node kör `start.ts` direkt". Steg 7 flyttar `process-group.mjs`, som bara finns för att starta och stoppa ett barn på port 4173 bakom `gateway.mjs` (rad 3, 27, 82–90), och binder om `gateway`, `start` och `container-entry`.
- I stället: välj en process. Då blir signaturkontrollen ett lager i spelservern, `closeGateway` behålls och resten av `process-group.mjs` är facit. *Flytta* passar inte heller annars, eftersom filen importerar `config.mjs`, som skrivs om.

**14. Hur loggar skriptet in när etapp 4 ska vara klar?**
- Klart när "ett skript spelar en hel hand mot den nya spelservern på Render". Spelservern skapar inga sessioner (avgörande D), webbens inloggning kommer i etapp 5, och ingressen släpper bara in signerad trafik (`vercel-ingress.mjs:92, 121-124`).
- I stället: lägg inloggningsrutten i `ytor/webb` och vidarebefordran i etapp 4, eller skriv att skriptet skapar konto och session med rollen `webb` och signerar själv.

## Mindre
- Fyra rader har ett annat sätt än slutdomen: `tools/run-engine-qa.mjs`, `test/fixtures/pglite-pool.mjs` och `room-game-config.mjs` (slutdom bind om, tabellen skriv om) och `apps/speech/server.mjs` (slutdom flytta, tabellen bind om). Målbilden låter slutdomen gälla, men tabellen bör rättas.
- `core.mjs:10` importerar inte slumpen, som redan skickas in, utan `journaledDraw`, `RandomPortError` och `rngReceipt`. Skriv att de hamnar i `kvitto.ts`, och att `process.env` (`secure-random.mjs:42`) tas ur `journaledDraw`; annars läser `karna` miljön.

## Till ledaren
- Inget avgörande är fel i sak. Fynd 3 till 5 kommer av att domarnas gemensamma `kontrakt/` för portar och fel togs bort (avgörande A) utan att feltyperna fick en ny ägare.
