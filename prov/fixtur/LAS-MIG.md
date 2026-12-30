# Fixturen

Samma neutrala bolag, konton, spelare, scener och spel för alla prov, med fasta id:n och en fast klocka. Här ligger också slumpportar som går att upprepa.

Paketet har fyra dörrar. Bara prov läser dem.

| Dörr | Släpper ut |
|---|---|
| `@scout/prov-fixtur` | Fixturens innehåll: id:n, klockan och det som läggs in i databasen |
| `@scout/prov-fixtur/aktor` | `provaktor`: loggar in en av fixturens personer på riktigt och ger aktören och kakan |
| `@scout/prov-fixtur/bordslager` | `skapaMinneslager`: spelbordets lager i minnet, och `provversion`, en spelversion som går att spela |
| `@scout/prov-fixtur/slump` | Förutsägbara slumpportar: samma frö ger samma dragningar |

## Innehållet

| Namn | Gör |
|---|---|
| `ID` | Fasta id:n för allt i fixturen |
| `NU`, `fastKlocka()` | En fast tid, och en klocka som bara går när provet stegar den |
| `laggInFixtur(pool)` | Lägger in allt i en transaktion. Kräver en databas från `@scout/prov-databas` med grundschemat, och `admin` eller `migrator`. Alla andra databaser nekas |
| `laggInRunda(fragare, val)` | En runda vid ett bord |
| `sparraNat(t)` | Fäller varje anslutning som inte går till 127.0.0.1. Skriv adressen så i provet, inte `localhost` |
| `PROVLOSENORD` | Lösenordet till alla konton |
| `INLOGGNING` | Inloggningsnamnet för varje konto och spelare, med samma nycklar som i `ID` |

Innehållet är Scout, Bolag A, Bolag B och ett avstängt bolag, två spelare per bolag och valutorna SEK och EUR. Bolag A har ett öppet, ett pausat och ett borttaget spel och Bolag B har ett öppet. Varje spel har ett bord som ingen har öppnat, och dess `state` är JSON-värdet `null`. Belopp är hela ören. Bordet, skon, slasken, stolen och bakgrunderna går genom formatet i `innehall/bord` och `innehall/bakgrunder`, och `format.test.ts` prövar det. Scenversionerna bär versionen av måtten och av kortens platser, lästa ur `innehall/bord`, så att de följer med när ett nytt bord tas in. En ny beteckning skrivs också in i listan i `innehall.test.ts`, så att någon ser att den är neutral.

## Slumpportarna

Alla har samma form som `secureRandom()` i `grund/slump`: `rng`, `nonce` och `uuid`.

| Port | Välj den när |
|---|---|
| `seededRandom(frö)` | Provet behöver en slump som går att upprepa. Förvalet |
| `replayRandom(nästa)` | Provet bestämmer orden själv, eller spelar upp en inspelad sko |
| `deterministicRandom(frö)` | Provet jämför med gamla utfall. Ord, nonce och id tas ur en och samma ström, så anropens ordning avgör utfallet |
| `streamRng(peek, consume)` | Provet har en egen ström av ord. Varje dragning förbrukar exakt sina ord. Ger bara `rng` |

- Varje kvitto säger `seeded` eller `replay`, aldrig `secure`.
- De tre färdiga portarna bär `allowDeterministic: true`. Utan den nekar `journaledDraw` dem i alla miljöer. Bygger ett prov en egen port, till exempel av `streamRng`, sätter det den själv.
- Med `NODE_ENV=production` kastar portarna `RandomPortError`, eftersom de bygger på `createRng`.
- Ändra aldrig ordningen i `deterministicRandom`. Facit i `spel/blackjack/prov` bygger på den.

## Minneslagret

`skapaMinneslager()` har samma portar som lagret mot PostgreSQL i `grund/spelbord`, så att speltypens koordinator går att prova utan databas. Utan val finns det öppna bordet och fyra spelare med 100 000 ören var.

- **Det är med flit lika strängt som databasen.** Ett id är ett uuid med små bokstäver, ett lås utanför planen ger `LockSetExceeded`, och en rad som pekar på en runda som inte finns nekas när enheten sparas. Mjuka aldrig upp en regel för att få ett prov grönt.
- **Ett fel som databasen hade gett fäller hela enheten**, också efter en sparpunkt och också när koden fångar det. Ett nej från plånboken gör det inte.
- `provkontroll` ordnar och läser vid sidan av portarna: `failOnce` fäller ett anrop, `publish` lägger till en version och `mutateRoom` ändrar bordets tillstånd. Ändringar av det sparade nekas medan en enhet är öppen.
- `fund` lägger till pengar utan rad i ledgern.
- Ändras en port ändras den i båda lagren.

## Det mappen aldrig gör

- Den innehåller inga personnamn, riktiga bolag eller mediefiler. Beteckningarna är neutrala, till exempel "Spelare A1".
- Den läser inte datorns klocka och slumpar inga id:n. Slumpportarna räknar fram allt ur ett frö.
- Den startar ingen databas. Det gör `@scout/prov-databas`.
