# Produktens integrations- och beteendeprov

Den här mappen samlar produktens integrations- och beteendeprov samt deras SQL-hjälpmoduler efter funktion:

- `blackjack/`: regler, sko, sidospel, serverauktoritet, delade bord och pengar.
- `roulette/`: regler, publicerade spelbord, klient och PostgreSQL-avräkning.
- `games/`: delade spelkärnemoduler; `rng/` provar slumppaketet `packages/game-rng` och labbverktyget `tools/rng-sample.mjs`, `rng-integration.mjs` spelens dragningar, kvitton och återspelning och `core-boundary.mjs` kärnans importgräns och `coreSha`. Seedade provportar finns i `fixtures/game-random.mjs`.
- `rooms/`: anslutning, behörighet, kommandon, återanslutning och presentation för delade bord.
- `access/`: konton, autentisering, sessioner, behörighet och spelstart.
- `operators/`: bolag, medlemskap, materialpaket, materialval och publicering.
- `storage/`: PostgreSQL-lagring, schemauppgraderingar, migrering och databasfixturens kontrakt.
- `media/`: medieregister, importer, exporter, bytes och kataloger.
- `presentation/`: `layout/` för placering och komposition, `filmed/` för filmbindningar,
  `runtime/` för uppspelning och händelser, `preview/` för motorns Studio-verktyg (klippanpassning och lobbymedia) och `theme/` för Admins tema.
- `speech/`: `moving/` för rörligt tal och driftstyrning, `generated/` för generering och strömmar,
  `chat/` för chatt, minne och chattpanelens synlighet och `playback/` för bundet tal.
- `delivery/`: Git-/CI-kontroller, hookar, säkerhetsstatus, dokumentation och driftverktyg.
- `system-map/`: Atlas funktion och källankare (Python).
- `fixtures/`: hjälpmoduler som delas mellan grupper. Gruppen `rooms/` har sin egen browserlayoutfixtur i `rooms/fixtures/`.

Komponentnära prov finns även i egna `*.test.mjs`-filer bredvid källmodulen,
exempelvis i `apps/admin/components/` och Admins `client/admin/lib/`.
De är testkod, inte del av komponentens vanliga körning. Båda placeringarna
använder samma krav på upptäckt och relevant beteendetäckning. Vid flytt följer
importer, runner/glob, fixturer och dokumentlänkar med i samma ändring.
Produktens bygg- och kopieringsvägar behöver hålla testfiler utanför levererade
klientresurser; var filen ligger är inte ensamt bevis för vad bygget skickar med.

Endast den här gemensamma guiden ligger i testroten. SQL-hjälpmoduler som körs
av isolerade harness ligger i respektive funktionsgrupp och klassas uttryckligen
i [undantagsregistret](../tools/orphan-tests-exceptions.json).
Grupperna ändrar inte sviternas ansvar: [.githooks/pre-commit-full](../.githooks/pre-commit-full)
är det enda fullständiga svitregistret. Varje prov behåller sin svit och körs en gång.

Kör en vald fil med Node 24 enligt pinnad version i `apps/admin/package.json`:

```text
node --test --test-concurrency=2 test/blackjack/blackjack-core.mjs
node --test --test-concurrency=2 test/roulette/roulette.mjs
node --test --test-concurrency=2 test/rooms/shared-room-access.mjs
node tools/check-orphan-tests.mjs
```

Fullsviter väljs enligt [START-HERE](../START-HERE.md#köra-och-testa).
Motorprovens HTTP-/TLS-fall körs genom `tools/run-engine-qa.mjs` på isolerad PostgreSQL;
en direkt körning utan dess descriptor redovisar dem som överhoppade.
Chromes CI-steg upptäcker browserprov rekursivt; fixturmappar är hjälpmoduler.
Den vanliga hooken följer även nästlade prov med samma basnamn som ändrad källkod
och deras delade eller lokala fixturer,
utan att läsa länkar/junctions eller köra hjälpmoduler som egna prov.
Atlas visar körkedjan i **Leverans och verifiering**. Registrering och statiska
samband är inte i sig bevis för ett godkänt prov eller driftacceptans.

## Datalås

Ett prov låser beteende, inte data. Som datalås räknas en bokstavlig SHA-256 eller
MD5 av innehåll, en fast commit-SHA, en Blob-sökväg, Blob-URL eller ett lagrings-id,
ett räknat antal externt innehåll ("447 poster"), en fast miljö- eller tjänsteidentitet
(`staging_k06_k07`, `croupier-v3.onrender.com`) och en versionsgrind (v38/v39/v41)
som är äldre än `packages/presentation/capability-contract.mjs`. Ett sådant prov
går sönder när data byts, inte när produkten gör fel. `node tools/check-test-locks.mjs`
rapporterar fil, rad och kategori som varningar, blockerar inte och läser
[undantagsregistret](../tools/test-locks-exceptions.json): där står de prov vars hash
eller version är själva kontraktet, med motivering. Syntetiska värden (`fixture.`-värdar,
`aaaa…`) räknas inte. Hela kretsloppet beskrivs i [START-HERE](../START-HERE.md#så-håller-sig-repot-rent).
