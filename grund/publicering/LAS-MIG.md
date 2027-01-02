# Publiceringen

Bolagens spel: skapa, publicera, öppna, pausa, byta namn, följa scenen och ta bort. Här står vilka scener ett bolag har, vad lobbyn visar och vart en adress leder.

| Dörr | Släpper ut | Läses av |
|---|---|---|
| `@scout/grund-publicering` | Skrivningarna, läsningarna, `PubliceringsFel` och allt i de två andra dörrarna | Spelbordet, spelservern och ytornas server |
| `@scout/grund-publicering/adress` | Speltyperna och spelbordets adress `/{bolag}/{spel}/{spelbord}`. Ren kod | Alla, också webbläsaren |
| `@scout/grund-publicering/lobbyform` | Lobbyns form och prövningen av ett svar. Ren kod | Alla, också webbläsaren |

## En skrivning

**Ordningen är alltid:** formen, bolagets lås, omläst behörighet, spelet i samma bolag, nyckeln, revisionen, raden, journalen.

- `oppnaBolag` i `lagring/gemensamt.ts` tar låset och prövar rätten. Den som skriver för flera bolag tar först alla lås i id-ordning, med `lasBolagEnsam` eller `oppnaAlla`.
- `oppnaAlla` tar alla lås och prövar sedan rätten en gång, för alla bolag. Den går bara för Scout och räcker också för ett avstängt bolag. Har transaktionen redan ett bolags eller ett kontos lås ska den ha alla i listan, annars `inaktuell`.
- **Låsen tas i en ordning:** bolagen i id-ordning, sedan dealern, sist aktörens konto (`grund/databas/LAS-MIG.md`).
- **Dealerlåset finns inte än** (etapp 5, 5.1 PR 5a). När det finns tar *Lägg ut* det ensamt efter bolagens lås, före scenversionen och alltså före `foljScenen`. Till dess kan ett bolag som väljer scenen för första gången i samma stund bli kvar på den förra versionen.
- `sparaSpel` är den enda som ändrar en rad i `publish.games`. Den höjer revisionen med ett och skriver en rad i journalen. Utan `oppnaBolag` eller `oppnaAlla` i samma transaktion kastar den `lagring`.
- En ändring till samma värde ger varken ny revision eller journalrad.
- Ett fel i `tx.query()` fäller hela transaktionen. Läs därför först, eller skriv `ON CONFLICT ON CONSTRAINT … DO NOTHING`. Fånga aldrig `23505`.
- Råa databasfel går igenom de funktioner som tar `Tx`, och `skyddad()` gör dem säkra. Läsningarna som tar `Las` går genom `medLagringsfel`.

Ytan öppnar transaktionen:

```ts
await transaktion(pool, async (tx) => {
  const regelprov = provaRegler({ sprak, forval });          // spel/<typ>/spelbord
  const { spel } = await publiceraVersion(tx, aktor, {
    operatorId, gameId, expectedRevision, regelprov, scenprov, // scenprov byggs av ytans prövning av scenen
    backgroundId: null, tableDesignId: null,                   // null visar scenens egen
    requestId,
  });
  await sattLage(tx, aktor, { operatorId, gameId, lage: 'live', expectedRevision: spel.revision, requestId });
});
```

## Reglerna

- **Spelbart är ett enda villkor,** `SPELBART` i `lagring/spelbart.ts`. Lobbyn, uppslaget, spelstarten, `oppet` och chefens lista läser samma text.
- **Versionen går bara framåt.** Databasfil `030` nekar pekaren bakåt, och en version ändras aldrig.
- **Bolaget väljer bakgrund och bord för sig** (`032`). Tomt betyder scenens egen.
- **En publicering öppnar bara ett nytt spel.** Med `oppna: true` öppnas ett utkast (`draft`), och ingen väg leder tillbaka dit. Ett pausat, öppet eller borttaget spel får samma svar som utan `oppna`: det läget ändrar bara `sattLage`. Det blir två revisioner och två rader i journalen. Samma nyckel igen öppnar aldrig något.
- **Raderingens paus (`erasure`) går inte att öppna med samma dealer.** När `publiceraVersion` ger spelet en annan dealer blir pausen den som gällde före raderingen, och raden `game.published` bär bytet i `pausadAv`. Raderingen skriver över vem som pausade, så det läses ur journalen: hade Scout pausat spelet blir den `scout`, annars `operator`. Vyn Utvecklare får inte läsa journalen, så när Scout publicerar blir den alltid `scout`. Sedan öppnar `sattLage` spelet som vanligt. Samma dealer eller samma stillbild, också i en annan scen, behåller raderingens paus. En ny version av samma scen räknas som ett byte när den visar en annan. Andra pauser är orörda. `foljScenen` ändrar aldrig en paus.
- **Scout öppnar så bara i Scouts eget bolag.** Vyn Utvecklare får publicera i alla bolag men får `nekad` med `oppna` i ett annat, innan spelet läses. Svaret är detsamma vilket läge spelet än har.
- **Det sparade bordet** (`033`, `ownTableDesignId`) är bolagets eget bord när scenens används i stället, för att filmen kräver en annan form. Bara `foljScenen` sparar det. Det följer med när bolaget publicerar samma scen med `tableDesignId: null`: null visar scenens bord men släpper inte bolagets. Ett bord som väljs med id, också scenens eget, eller en annan scen tömmer det.
- **Spelen följer scenen.** `foljScenen` skriver en ny version per spel vars nuvarande version visar scenen, med bolagets val kvar. Tilldelningen prövas inte: ett spel följer med också när scenen är återkallad. Läget ändras aldrig. Formerna kommer in som `bordsformer`, för mappen läser inte bordens tabell.
- **Nyckeln i `foljScenen` räknas om per spel.** Samma begäran igen ger samma svar. En begäran som inte gav något spel en ny version lämnar inget spår och prövas som ny. Samma nyckel med en annan scen ger `nyckel_anvand` bara när något av spelen har haft båda scenerna.
- **Den som anropar `foljScenen` har låst alla bolagen, eller inget alls.** *Lägg ut* låser dem, tar dealerlåset, läser om `lasSpelMedScen` och börjar om i en ny transaktion om ett bolag har tillkommit. Annars svarar `foljScenen` `inaktuell`.
- **Listorna i `folj.ts` står i svensk namnordning,** bolagen först och sedan spelen, med tal som tal. Ordningen görs i koden, i `lagring/namnordning.ts`.
- **`lasSpelMedScen` tar inga bolagslås.** Läs den i en läsande transaktion, eller efter bolagens lås. Den läser om aktören, och i en skrivande transaktion låser det kontot, som ska låsas sist.
- **`lasAnvandning` säger vilka spel som använder en eller flera scenversioner,** före en radering. `visas` är sant när spelet visar versionen nu, också pausat eller som utkast. Är det falskt spelar ett bord eller en oavgjord runda den klart, och ett stilla bord räknas tills någon sätter sig. Ett borttaget spel är med bara medan en runda är oavgjord.
- **Den går bara som rollen `studio`,** och bara för Scout. Webbens roll nekas av databasen. Svaret säger aldrig något om bord, spelare eller pengar. En scenversion som inte finns ger `saknas`, så ett tomt svar betyder alltid att inget spel använder den. Den tar inga bolagslås: i en skrivande transaktion gäller samma ordning som för `lasSpelMedScen`.
- **Den säger inte om ett bolag kan välja scenen.** Det prövar den som raderar för sig.
- **`lasVersionensDealer` säger vem som är dealer i en viss spelversion,** också när scenen sedan har fått en ny. `null` är en stillbild. Spelservern läser den till bordsbilden.
- **En återkallad eller avvecklad scen stoppar bara nya val.** Ett spel som redan använder den fortsätter, men en ny version av scenen får inte ge spelet en ny dealer, bakgrund eller ett nytt bord. En stillbild har ingen dealer, så där räknas scenen själv som den.
- **Dealerns slag i `Scenprov` prövas mot scenens rad.** Säger de olika blir svaret `ogiltigt`.
- **Bara en dealer med status `ready` är ett nytt val** (`studio.dealers`). En `draft` eller `retired` ger `scen_ej_tilldelad`, som en scen bolaget inte har. Ett spel som redan visar dealern får nya versioner, scenens bakgrund och bord går att välja, och en stillbild har ingen dealer och går alltid. `lasBolagsval` i `innehall/scener` har samma villkor: ändra dem tillsammans. `foljScenen` prövar inte status.
- **Ett gammalt namn är upptaget för alltid,** också ett borttaget spels.
- **Ett bolag vars adress en sida har tagit över** (`UPPTAGNA`) är inte med i den publika listan.
- **Taken står i `tak.ts`:** 1000 bolag, 128 spel per bolag, 256 KB till lobbyn, 2 MB för chefens lista och tio gamla namn. För mycket är ett fel.
- **Spelen och lobbyns bolag står i svensk namnordning, med tal som tal:** Bord 2 före Bord 10, och å, ä, ö sist. Ordningen görs i koden, i `lagring/namnordning.ts`, aldrig i frågan. Bolagen i chefens lista står som `lasBolagen` ger dem.
- **Historiken och rapporten bär bara spelets id.** `lasSpelnamn` ger namnen med samma läsbevis som listan lästes med, i samma transaktion, också för borttagna spel. Ett bolags bevis ger bolagets egna spel, Scouts bevis för alla ger alla, och spelarens eget ger de som har en utlagd version och inte är utkast. Ett id som saknas i svaret visas som *Borttaget spel*: det går inte att se om det är okänt eller någon annans. En ny rätt läggs i `RATTER` i `lagring/spelnamn.ts`.
- Inga versioner, id:n eller filnamn är till för skärmen. Felen bär bara en kod.

## Det mappen aldrig gör

- Den öppnar aldrig en egen transaktion och tar själv inget annat lås än bolagets. Kontots tas när aktören läses om.
- Den ändrar aldrig en publicerad version.
- Den öppnar aldrig ett spel som har varit öppet eller pausat, utom genom `sattLage`.
- Den räknar aldrig ut en gräns eller en tid själv, och läser aldrig `spel` eller `innehall`.
- Den säger aldrig att ett annat bolags spel finns.
- Den kapar aldrig en lista.
- Den raderar aldrig en rad.

## Proven

`prov/hjalp.ts` har världen, bevisen (`regelprov`, `scenprov`), `egenScen` och behörighetsraderna. Varje del har sina rader i `prov/rader/` och kör dem med `provaRader` och `provaJournalfel`. De går som `webb`. `prov/anvandning.test.ts` byter till `studio` med `studions`.

En ny funktion i dörren kräver en rad i `prov/rader/` eller ett skäl i `prov/behorighet.test.ts`, och namnet i `prov/dorr.test.ts`. `prov/hela-vagen.test.ts` går från tilldelad scen till borttaget spel, bara genom dörren. En kapplöpning skrivs med `iFoljd`: den faller om den andra aldrig väntar på ett lås.

Kör `node verktyg/prov.ts grund/publicering`. Lås och samtidighet provas mot PostgreSQL med `varld(t, { riktig: true })`.
