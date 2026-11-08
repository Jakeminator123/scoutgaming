# Ärende: rundgränsens fasnamn i svarta bordet (PR #1208, 8 nov 2026)

PR #1208 (svarta bordet) byter till standardbordet vid rundgräns och räknar på delat bord `snapshot.phase === 'round'` som pågående runda.

- Fasnamnet kommer från `sharedIdlePhase` i `services/game/public/shared-room-presentation.mjs:60`. Där är det bara viloval (`decide` eller `bets`), inte en kontrollerad rundgräns.
- Det är inte kontrollerat mot serverns faser. `services/game/games/blackjack/table/coordinator.mjs` sätter `bets` (:227), `round` (:344) och `settled` (:387), och den publika vyns `phase` ska jämföras med samma lista.
- Kontrollera vilket värde som betyder "pågående runda" i både koordinatorn och den publika vyn, och om `settled` ska räknas som rundgräns.
- Bytet vid rundgräns saknar prov i appen.

Ingen kod i det här ärendet.
