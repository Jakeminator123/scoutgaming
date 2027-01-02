# 5.1-5c-dorrar: källhanden i databasen

Fortsätter [5.1-5c](../5.1-5c/plan.md). En delning från en annan hand än den närmast före får en egen plats i databasen, i schemat och på kartan. Servern i spelet, saldo och utfall rörs inte.

## Regeln

- Kolumnen heter `source_hand`. **Tomt betyder handen närmast före,** och den sparas aldrig utskriven. Då finns ingen väg två gånger.
- Källhanden står sist i nycklar och vägar, bara när den finns. Inget gammalt id ändras, och ett låst schema jämförs som förut.

## Filer

| Fil | Vad |
|---|---|
| `grund/databas/schema/077-kallhanden.sql`, `schemakrav.ts`, `roller/03-rattigheter.sql`, `roller/matris.ts`, `LAS-MIG.md` | Kolumnen i fem tabeller, de två unika nycklarna, summan, rättigheterna och numret |
| `innehall/rorelser/paket/delning.ts`, `egna.ts`, `lagring.ts` | De två reglerna, och rörelsen sparas och läses med sin källa |
| `innehall/rorelsescheman/kontroll.ts`, `lagring.ts`, `format.ts`, `lasbar-rad.ts`, `blackjack/standard-1.ts` | Nyckeln, kontrollen, korten, valen, schemats rader, den läsbara raden (`P4H3F1`) och raderna i standardlistan |
| `innehall/filmklipp`: `format`, `kontroll`, `falt`, `uppgift`, `paketet`, `foljdval`, `tagning`, `lagring` | Klippet och snittet bär källan. `klipprad.ts` tas bort |
| `innehall/scener/lagring.ts`, `kontroll.ts` | Spelarens scen får källan ur det låsta schemat |
| `tjanster/dealerworker/jobb/kapa-tagning.ts`, `gor-docka.ts`, `startinnehall/dockan.ts` | Källan följer med till klippet och till namnen |
| `spel/blackjack/klient/filmplanen.ts`, `prov/tackning.ts` | Filmen väljs med källan, och reserven får inte längre ta en delning |
| `ytor/studio`: kartan, leden, steg 4, klippvalet, texterna | Egna rutor under Allt, rätt hand i leden, och `ledklipp.ts` jämför källan |
| `prov/klick/rorelsenamn.ts` | Samma filnamn som studions karta frågar efter |
| Proven bredvid | Nedan |

## Dörrar

`granser.json` och `exports` är oförändrade.

```ts
// innehall/rorelser/paket/delning.ts
export const sparadKallhand: <K extends number>(mal: { hand?: number | null; franHand?: K | null }) => K | null;
export const arRattKallhand: (u: { handling: string; mal: { hand?: number | null; franHand?: number | null } }) => boolean;
// innehall/filmklipp/format.ts och tagning.ts: fältet saknas när källan är handen närmast före
type Filmklipp = { /* … */ readonly franHand?: Kallhand };
type Snittled = { /* … */ readonly franHand?: number | null };
```

## Prov

1. Databasen: filen går in i en databas med rader utan att ändra dem, källhanden nekas på allt annat än en delning från en annan hand, och samma kort med och utan är två rader.
2. Ett gammalt schema och ett gammalt kort läses oförändrat, och vägen är ordagrant som förut utan källhand.
3. En runda där hand 1 delas två gånger spelar rätt delning med de nya raderna, och tar reserven med ett låst schema utan dem.
4. Kartan: rutorna finns under Allt och krävs aldrig. Leden tar kortet ur rätt hand. Delningen är aldrig granne till ett annat klipp, och har själv den vanligas grannar.
5. Två brott: nyckeln utan källhand, och lagringen som inte läser kolumnen.

## Lämnas

- Ankarbilderna (`065`) får ingen källhand, och beställningen av ett klipp kan inte säga den.
- Vid spelbordet väljs fortfarande ingen delning alls (`BYTER_KORT`), se 5.1-5c.
- Källhanden läggs inte i någon tjänsts startkrav.
