# Fixturen

Samma neutrala bolag, konton, spelare, scener och spel för alla prov, med fasta id:n och en fast klocka.

Dörren är `@scout/prov-fixtur`. Bara prov läser den.

| Namn | Gör |
|---|---|
| `ID` | Fasta id:n för allt i fixturen |
| `NU`, `fastKlocka()` | En fast tid, och en klocka som bara går när provet stegar den |
| `laggInFixtur(pool)` | Lägger in allt i en transaktion. Kräver en databas från `@scout/prov-databas` med grundschemat, och `admin` eller `migrator`. Alla andra databaser nekas |
| `laggInRunda(fragare, val)` | En runda vid ett bord |
| `sparraNat(t)` | Fäller varje anslutning som inte går till 127.0.0.1. Skriv adressen så i provet, inte `localhost` |
| `PROVLOSENORD` | Lösenordet till alla konton |
| `INLOGGNING` | Inloggningsnamnet för varje konto och spelare, med samma nycklar som i `ID` |

Innehållet är Scout, Bolag A, Bolag B och ett avstängt bolag, två spelare per bolag och valutorna SEK och EUR. Bolag A har ett öppet, ett pausat och ett borttaget spel och Bolag B har ett öppet. Varje spel har ett bord som ingen har öppnat, och dess `state` är JSON-värdet `null`. Belopp är hela ören. En ny beteckning skrivs också in i listan i `innehall.test.ts`, så att någon ser att den är neutral.

## Det mappen aldrig gör

- Den innehåller inga personnamn, riktiga bolag eller mediefiler. Beteckningarna är neutrala, till exempel "Spelare A1".
- Den läser inte datorns klocka och slumpar inga id:n.
- Den startar ingen databas. Det gör `@scout/prov-databas`.
