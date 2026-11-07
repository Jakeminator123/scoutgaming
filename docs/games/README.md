# Speldokumentation

En ingång per spel. Koden avgör vad spelet gör; bolagets publicerade version avgör vad ett spelbord visar. Gemensamma lagrings- och uppspelningskontrakt står i [runtime-referensen](../media/PRESENTATION-RUNTIME.md), begreppen i [ordlistan](../TERMINOLOGI.md) och läget i [NEXT-AGENT](../NEXT-AGENT.md).

- [Blackjack](blackjack/README.md): regler, kodkarta, delat bord och dealerbankens mått. Produktens spel i drift (Johns Bet, dealer PAOW).
- [Roulette](roulette/README.md): regler, kommandon och spelbild. Spelbart, men utan kopplad dealerbank.
- [Slumpgeneratorn](RNG.md): slumppaketet `packages/game-rng`, skalning, blandning, logg och kvitto, versionslås och hur ett labb kör proven.
- [Klipp och format](KLIPP-OCH-FORMAT.md): lagerroll, handling, pose, filformat, visningsprofil och godkännande för båda spelen.
- [Signaler](SIGNALER.md): hur spelmotorn skickar ut händelser, hur klippfacken heter och väljs per dealer och filmprofil och vad OpenClaw/Director får läsa; maskinläsbart i `packages/presentation/contracts/engine-signals.json`.
- [Partner-API v1](partner-api.md): HTTP-kontraktet för partnerintegrationer.

Redigera respektive spels README och dess ämnesdokument här, och länka hit i stället för att kopiera mått eller regler.
