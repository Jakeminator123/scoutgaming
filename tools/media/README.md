# Medieverktyg och bevarade byggrecept

`tools/media/` innehåller manuella medieverktyg och prov för den gemensamma
spelaren. Mappen är ingen produkt, spelmotor eller OpenClaw-tjänst. Den äldre
indexerade dealerbanken är avvecklad; att ett byggrecept finns kvar betyder
inte att dess indata finns kvar eller att det är rätt väg för nya klipp.

`/admin` är backofficeytan och `apps/studio/` är Studios källmapp.
Den lokala bankens omskanning är borttagen; nya klipp läggs in i klippbiblioteket.

| Verktyg | Uppgift och begränsning |
| --- | --- |
| `build-lab-video-manifest.mjs` | Bygger en syntetisk banks manifest i Lab-proven för manifest och uppladdning. Repot har ingen bank sedan 2026-10-28; eventuell avveckling följer dess faktiska testkonsumenter och [lagringskontrakt](../../docs/storage/BLOB-NEON.md#avveckling-av-produktdata-och-original). |
| `build-index.mjs` | Indexerar Annex-B H.264 via AUD-markörer. Bevarar tidigare metadata vid oförändrade bytes och vägrar ersätta en kalibrerad tagning med nya bytes. |
| `encode.sh` | Äldre export till 1440 × 1440, 24 fps, rå H.264. Beskär bilden kvadratiskt och tar bort ljud. Är inget allmänt exportrecept för dagens stående klipp eller lager. |
| `test-*.mjs` | Prov för bland annat talpar, idle, kortkontakt och komposition. Filnamn med en gammal teknik innebär inte att provet saknar en nuvarande spelarkonsument. |

Det gamla kommandot `build-dealer-v2-release.mjs` är pensionerat. Det byggde
en separat statisk jämförelsespelare vars switcher-API och CSS redan saknas.
Sparade kommandon för denna export ska inte köras. Aktuell spelare,
mediematerial och den aktiva `dealerVersionPath`-adaptern behålls.

## Före användning

- Läs [den tekniska referensen](../../docs/media/PRESENTATION-RUNTIME.md),
  [överlämningen](../../docs/NEXT-AGENT.md) och
  [återställningsreglerna](../../docs/operations/ENVIRONMENT-RESTORATION.md) för mediearbete.
  Spelformat och låsta lager beskrivs i [spelguiden](../../docs/games/README.md).
- Shellrecepten kräver FFmpeg/FFprobe; `encode.sh`
  använder dessutom macOS/BSD `stat`.
  Detta är inte Windows-installationsskript.
- Kontrollera varje recepts indata och mål. Kör ersättningstagningar i
  separat staging och bevara källmedia, kalibrering och publicerad historik.
  Kör inte gamla byggare för att försöka återregistrera den borttagna banken.
- Kör riktade prov för det beteende som ändras; full regression finns i CI
  och `.githooks/pre-commit --full`. Granska uppspelning vid konkret mediefel
  eller begärd visuell kontroll. Upprepade spelningar behövs när beteendet
  beror på upprepning. Filhash och provresultat godkänner inte läppsynk eller kortkontakt.

Kvarvarande audit av `runtime/hands` och äldre byggare följs i
[körplanens återstående områden](../../docs/plans/organisation/KORPLAN-v2.md#återstående-områden-och-tydliga-gränser)
och [aktuellt restarbete](../../docs/NEXT-AGENT.md#verkligt-restarbete).
Verktygens existens betyder inte att granskningen är klar.
