# Provdatabasen

Startar en riktig PostgreSQL 18 med TLS och riktiga roller, lokalt på Windows och i CI på Linux. Här finns också en snabb databas i processen. Båda byggs av samma schemafiler genom `installera()`.

Dörren är `@scout/prov-databas`. Bara prov läser den.

| Funktion | Ger | Använd när |
|---|---|---|
| `nyPglite(t)` | PGlite, en enda session | Provet gäller tabeller, spärrar, triggrar eller vanlig SQL |
| `nyProvdatabas(t)` | En egen databas i en riktig PostgreSQL | Provet gäller lås, två anslutningar, TLS, inloggning eller anslutningstak |
| `egetKluster(t)` | Ett kluster som bara det här provet använder | Provet startar om databasen |
| `startaBarn(t, fil)` | En process som kan dödas | Provet dödar något mitt i en transaktion |
| `provadress()` | En adress utan riktig inloggning | Provet behöver en adress men ingen databas |

- `som(roll)` ger en pool som är inloggad som rollen. `admin` ordnar data och läser facit, men bevisar aldrig en rättighet.
- `{ tom: true }` ger roller och ägare men inget schema, för proven av installationen.
- Databasen stängs av sig själv när provet är slut. En klient som inte har lämnats tillbaka med `release()` fäller då provet, både i PGlite och i en riktig databas. Ett prov som håller en klient med flit lämnar den själv.
- I `nyPglite()` är `pool` superanvändaren, som `admin` i en riktig databas.
- Ett barn får adressen och certifikatet genom `env`: `{ ADRESS: databas.adress(roll), CA: databas.ca }`.

## Köra proven

| Kommando | Gör |
|---|---|
| `node prov/databas/kor.ts` | Kör alla databasprov mot ett gemensamt kluster, som databasjobben i CI gör tillsammans. Paketen hittas på att de har `@scout/prov-databas` bland sina beroenden |
| `node prov/databas/kor.ts <mapp ...>` | Samma sak för några mappar |
| `node prov/databas/kor.ts --del 2/4` | Var fjärde provfil, från den andra. CI kör delarna i var sitt jobb, och tillsammans tar de varje fil en gång |
| `node verktyg/prov.ts <mapp>` | Kör en mapp utan köraren. Då startar varje provfil med riktig PostgreSQL ett eget kluster, vilket är långsammare |

- `npm run kontroll` kör köraren sist. `npm run prov` utan mapp kör inte databasproven.
- Köraren godtar bara en hel körning. Ett överhoppat, avbrutet eller `todo`-märkt prov, noll filer och en fil utan prov är fel.
- En provfil avslutar aldrig sig själv med `process.exit()`. Då saknas Nodes summering av filen, och den räknas som röd.
- Utfallet läses ur Nodes händelser i `utfall.ts`, aldrig ur det som proven skriver ut.
- Ett prov får ta 5 minuter och hela körningen 9 i CI och 25 på en egen dator. Felet säger vilka filer som inte blev klara.
- Dödas en körning städar nästa start klustret som blev kvar.

## Databasen för ett annat program

`starta.ts` är ett program, ingen dörr. Startprogrammet i `prov/klick` startar det med `fork()` och får ett enda meddelande: `{ migrator, spelserver, webb, studio, dealerworker, ca }`, adresserna för de fem rollerna och certifikatet. Med `--tom` har databasen roller och ägare men inget schema: så startar `verktyg/avbild.ts` den, och installerar sedan schemat med `grund/databas/installera.ts`. Adresserna skrivs aldrig i utdata. Bryts kanalen, eller kommer Ctrl+C, stoppas klustret och mappen tas bort. Sker det under starten blir den klar först, vilket tar omkring tio sekunder (mätt på Windows).

Det är en egen process för att `prov/klick` inte ska bero på `@scout/prov-databas`. Med det beroendet hade alla paketets prov flyttat till `kor.ts`, också de som kräver Chrome.

## Det mappen aldrig gör

- Den hoppar aldrig över ett prov. Startar inte databasen blir provet rött.
- Den ansluter aldrig till en databas på nätet och läser aldrig en adress ur miljön.
- Den letar aldrig upp en installerad PostgreSQL. Binärerna kommer ur npm-paketen `@embedded-postgres/*` och ligger bara i `node_modules`.
- Nycklar och lösenord skapas för varje kluster i en tillfällig mapp, aldrig i repot.

PGlite ska vara samma huvudversion som servern. 0.5-serien är PostgreSQL 18, 0.6-serien är 19.
