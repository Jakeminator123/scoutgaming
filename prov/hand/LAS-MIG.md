# En hel hand

Prov som spelar en hel hand genom hela kedjan: webbens signering, realtidskanalen, spelservern och en riktig databas. Paketet ligger utanför lagren, läses av ingen och släpper inte ut något.

Mappen har inga prov än. Tills de finns:

- **Lägg inte till `@scout/prov-databas` som beroende.** `prov/databas/kor.ts` kör varje paket som har det, och faller på ett paket utan provfil. Beroendet och det första provet går in tillsammans.
- **Skapa ingen `prov/` här.** Proven ligger direkt i mappen, som i `prov/databas`.

| Prov som ska hit | Visar |
|---|---|
| `genom-kanalen.test.ts` | Ett kommando i den ena anslutningen syns i den andra, genom alla tre lyssnarna |
| `delat-bord.test.ts` | Två spelare vid samma bord, från plats till saldo efter avräkningen |

## Det mappen aldrig gör

- Den når aldrig molnet. Varje server startas på `127.0.0.1`.
- Den prövar inte reglerna eller pengarna för sig: det gör `spel/blackjack`, `grund/planbok` och `grund/spelbord`.
