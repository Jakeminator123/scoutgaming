# Tömning av Neon och Blob, 29 december 2026

Ägaren sa samma kväll: "Du får tömma neon och blob. ingen spelar i alla fall." Det här är kvittot: vad som fanns, vad som raderades och vad som står kvar. Den gamla produkten går inte att starta igen efter detta. Koden finns kvar i historiken på commit `09a3002b` och i säkerhetskopian.

## Före

| Var | Vad som fanns |
|---|---|
| Neon `croupier-production` | Grenen `main` med databaserna `scoutgaming_main` (75 MB: 81 tabeller i tre scheman, cirka 15 000 rader) och gamla `croupier_game` (28 MB). Sex säkerhetskopior som grenar och en ögonblicksbild. |
| Neon `scoutgaming-preview` | Grenen `main` med databaserna `croupier_staging`, `croupier_staging_restore`, `croupier_staging_restore_o02` och `neondb`. En säkerhetskopia som gren. |
| Blob `scoutgaming-main-media` | 2 307 objekt, 5,57 GB |
| Blob `scoutgaming-preview-blob` | 266 objekt, 464 MB |
| Blob `croupier-media-private` | 1 129 objekt, 1,2 GB |
| Render `croupier-v3` | Körde `09a3002b`, hälsan svarade 200 |
| GPU hos RunPod | Alla scoutgamings platser hade 0 varma arbetare och 0 som högsta antal. Inga poddar körde. |

## Gjort, i den här ordningen

1. **Spelmotorn `croupier-v3` pausad på Render.** Annars hade den stått och frågat en tom databas och startat om i en slinga. Den går att starta igen med ett klick, men har ingen databas att läsa.
2. **Neon `croupier-production`:** de tre schemana i `scoutgaming_main` raderade (`croupier_auth`, `croupier_game`, `croupier_studio`), databasen `croupier_game` raderad, de sex säkerhetskopiorna och ögonblicksbilden raderade.
3. **Neon `scoutgaming-preview`:** de tre staging-databaserna och säkerhetskopian raderade.
4. **Blob:** alla objekt raderade i de tre lagren, 3 702 stycken.

## Efter

| Var | Kvar |
|---|---|
| Neon `croupier-production` | Grenen `main`, databasen `scoutgaming_main` utan tabeller, vyer och funktioner. Rollerna finns kvar. |
| Neon `scoutgaming-preview` | Grenen `main`, databasen `neondb`. Dess innehåll är inte läst; ingen adress till den finns lokalt. |
| Blob | De tre lagren finns kvar, tomma. |
| www.scoutgaming.tech | Sidan svarar, men inloggning och spel fungerar inte. |

## Inte rört

- Andra projekts data på samma konton: ett Blob-lager och fyra Neon-projekt som inte hör till scoutgaming. De namnges inte här, eftersom repot är publikt. Driftregistret i etapp 3 listar scoutgamings egna resurser, och allt annat på kontona lämnas orört.
- Render-tjänsterna `croupier-lab-director` och `croupier-lab-openclaw` kör fortfarande. De kostar 32 USD i månaden i plan enligt repots prislista och har inget att göra utan spelmotorn.
- GPU-platserna hos RunPod finns kvar men kostar inget i vila.
- Själva Neon-projekten, Blob-lagren och Render-tjänsterna raderas i etapp 7, när den nya driften står.

Neon sparar historik i 6 timmar för `croupier-production` och 24 timmar för `scoutgaming-preview`. Så länge går databasen att återställa till läget före tömningen. Blob går inte att återställa.
