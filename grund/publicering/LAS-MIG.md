# Publiceringen

Bolagens spel: skapa, publicera, öppna, pausa, byta namn och ta bort. Här står vilka scener ett bolag har, vad lobbyn visar och vart en adress leder.

| Dörr | Släpper ut | Läses av |
|---|---|---|
| `@scout/grund-publicering` | Skrivningarna, läsningarna, `PubliceringsFel` och allt i de två andra dörrarna | Spelbordet, spelservern och ytornas server |
| `@scout/grund-publicering/adress` | Speltyperna och spelbordets adress `/{bolag}/{spel}/{spelbord}`. Ren kod | Alla, också webbläsaren |
| `@scout/grund-publicering/lobbyform` | Lobbyns form och prövningen av ett svar. Ren kod | Alla, också webbläsaren |

## En skrivning

**Ordningen är alltid:** formen, bolagets lås, omläst behörighet, spelet i samma bolag, nyckeln, revisionen, raden, journalen.

- `oppnaBolag` i `lagring/gemensamt.ts` tar låset och prövar rätten. Den som skriver för flera bolag tar först alla lås i id-ordning med `lasBolagEnsam`.
- `sparaSpel` är den enda som ändrar en rad i `publish.games`. Den höjer revisionen med ett och skriver en rad i journalen. Utan `oppnaBolag` i samma transaktion kastar den `lagring`.
- En ändring till samma värde ger varken ny revision eller journalrad.
- Ett fel i `tx.query()` fäller hela transaktionen. Läs därför först, eller skriv `ON CONFLICT ON CONSTRAINT … DO NOTHING`. Fånga aldrig `23505`.
- Råa databasfel går igenom de funktioner som tar `Tx`, och `skyddad()` gör dem säkra. Läsningarna som tar `Las` går genom `medLagringsfel`.

Ytan öppnar transaktionen:

```ts
await transaktion(pool, async (tx) => {
  const regelprov = provaRegler({ sprak, forval });          // spel/<typ>/spelbord
  const { spel } = await publiceraVersion(tx, aktor, {
    operatorId, gameId, expectedRevision, regelprov, scenprov, // scenprov byggs av ytans prövning av scenen
    backgroundId: null, tableDesignId: null,                   // null är scenens egen
    requestId,
  });
  await sattLage(tx, aktor, { operatorId, gameId, lage: 'live', expectedRevision: spel.revision, requestId });
});
```

## Reglerna

- **Spelbart är ett enda villkor,** `SPELBART` i `lagring/spelbart.ts`. Lobbyn, uppslaget, spelstarten, `oppet` och chefens lista läser samma text.
- **Versionen går bara framåt.** Databasfil `030` nekar pekaren bakåt, och en version ändras aldrig.
- **Bolaget väljer bakgrund och bord för sig** (`032`). Tomt betyder scenens egen.
- **En återkallad eller avvecklad scen stoppar bara nya val.** Ett spel som redan använder den fortsätter, men en ny version av scenen får inte ge spelet en ny dealer, bakgrund eller ett nytt bord. En stillbild har ingen dealer, så där räknas scenen själv som den.
- **Dealerns slag i `Scenprov` prövas mot scenens rad.** Säger de olika blir svaret `ogiltigt`.
- **Dealerns status prövas inte** (`draft`, `ready` eller `retired` i `studio.dealers`). Villkoret att bara en dealer med status `ready` är ett nytt val läggs i `lasBolagsval` och i dörren i samma leverans (5.3 PR 3a).
- **Ett gammalt namn är upptaget för alltid,** också ett borttaget spels.
- **Ett bolag vars adress en sida har tagit över** (`UPPTAGNA`) är inte med i den publika listan.
- **Taken står i `tak.ts`:** 1000 bolag, 128 spel per bolag, 256 KB till lobbyn, 2 MB för chefens lista och tio gamla namn. För mycket är ett fel.
- **Spelen och lobbyns bolag står i svensk namnordning, med tal som tal:** Bord 2 före Bord 10, och å, ä, ö sist. Ordningen görs i koden, i `lagring/namnordning.ts`, aldrig i frågan. Bolagen i chefens lista står som `lasBolagen` ger dem.
- Inga versioner, id:n eller filnamn är till för skärmen. Felen bär bara en kod.

## Det mappen aldrig gör

- Den öppnar aldrig en egen transaktion och tar inget annat lås än bolagets.
- Den ändrar aldrig en publicerad version.
- Den räknar aldrig ut en gräns eller en tid själv, och läser aldrig `spel` eller `innehall`.
- Den säger aldrig att ett annat bolags spel finns.
- Den kapar aldrig en lista.
- Den raderar aldrig en rad.

## Proven

`prov/hjalp.ts` har världen, bevisen (`regelprov`, `scenprov`), `egenScen` och behörighetsraderna. Varje del har sina rader i `prov/rader/` och kör dem med `provaRader` och `provaJournalfel`.

En ny funktion i dörren kräver en rad i `prov/rader/` eller ett skäl i `prov/behorighet.test.ts`, och namnet i `prov/dorr.test.ts`. `prov/hela-vagen.test.ts` går från tilldelad scen till borttaget spel, bara genom dörren. En kapplöpning skrivs med `iFoljd`: den faller om den andra aldrig väntar på ett lås.

Kör `node verktyg/prov.ts grund/publicering`. Lås och samtidighet provas mot PostgreSQL med `varld(t, { riktig: true })`.
