# Glömskan: kommandot, kön och sändaren

**Slutsats:** En inloggad spelare ber att bli glömd med `op: 'glom'` i bordets befintliga kanal. Raden skrivs i `play.forget_requests` (`076`) innan svaret går, och en sändare i spelservern skickar den tills Sprites säger `Klart`. Allt är avstängt tills `SPRITES_ADRESS` är satt. Sprites kontrakt ändras inte.

## 1. Innehåll

| Fil | Vad |
|---|---|
| `grund/databas/schema/076-glomskans-ko.sql`, `schemakrav.ts`, `roller/`, prov | Tabellen, kontrollsumman och rätten för bara `spelserver` |
| `grund/spelbord/glomskeko.ts` (ny), `index.ts`, prov | Köns SQL. Den ligger här för att `tjanster/` inte får bära SQL |
| `tjanster/spelserver/glomska/kommandot.ts` (ny) | Formen på begäran och svaret |
| `tjanster/spelserver/glomska/glomskan.ts` (ny) | Tar emot begäran: tiden mellan två, platsen vid bordet, raden |
| `tjanster/spelserver/glomska/sandaren.ts` (ny) | Varvet, anropet, utfallen och stoppet |
| `tjanster/spelserver/bordsbild/anrop.ts` (ny, ur `sandning.ts`) | Ett anrop till Sprites, delat av bilden och glömskan |
| `bordsbild/bordsbilder.ts`, `spelarna.ts`, `sandning.ts` | Historiken börjar om, en väntande bild kastas, `skickad` är tiden då bordet lästes |
| `kanal/tjanst.ts`, `kanal/kommando.ts`, `typer.ts`, `logg.ts`, `startkontroll.ts` | Vägen in, loggraderna och kravet på `076` när Sprites är på |

## 2. Dörrar

```ts
// @scout/grund-spelbord, ny
type Glomska = Readonly<{ spelare: string; hos: Readonly<{ bolag: string; dealer: string }> | null }>;
type Glomskerad = Glomska & Readonly<{ skriven: number }>;
type TagenGlomska = Glomskerad & Readonly<{ forsok: number }>;
skapaGlomskeko(pool: Databaspool): Readonly<{
  lagg(glomska: Glomska): Promise<Glomskerad>; ta(): Promise<TagenGlomska | null>; klar(tagen: TagenGlomska): Promise<void>;
  vanta(tagen: TagenGlomska, ms: number): Promise<void>; nya(): Promise<readonly Glomskerad[]>;
  gjorda(): Promise<readonly Glomskerad[]>; stada(): Promise<void>;
}>;
// POST /api/shared-room/<bord>/command
{ op: 'glom', vad: 'dealern' | 'helt' }
→ { op: 'glom', utfall: 'tagen' | 'avstangd' } | { op: 'glom', utfall: 'nyss', igenOmMs: number }
```

`granser.json`: `"play.forget_requests": { "agare": "grund/spelbord", "lasare": [] }`.

## 3. Val

| Val | Skäl |
|---|---|
| Väntan till nästa försök skrivs när raden tas | En krasch mitt i anropet behöver ingen städning, och en annan server får inte raden under tiden |
| En klar rad ligger kvar i tio minuter | En annan server ser den då och börjar om sin egen historik |
| Bilden läser kön sist, och läses om när något nytt stod där | Annars kan en hand från före glömskan räknas in efter den |
| När Sprites har glömt skickas bordets bild en gång till, 4,5 s senare | Sprites tar bort spelaren ur varje bild som inte är skickad mer än 2 s efter glömskan |
| Varje server beställer den nya bilden själv, en gång per klar rad som `gjorda()` visar. En bild som läses eller är på väg när den ska gå räknas inte | Beställningen ligger bara i minnet, och Sprites kan ha tagit bort spelaren ur den tidigare bilden |
| `076` krävs vid starten bara när `SPRITES_ADRESS` är satt | Produktionen startar också innan filen är körd |

## 4. Proven

| Prov | Visar |
|---|---|
| `grund/spelbord/prov/glomskeko.test.ts` | Raden, omförsöken, två som tar samtidigt, en ny begäran under ett anrop, städningen, rollerna som nekas |
| `glomskan.test.ts` | Formen, behörigheten, hundra tryck, raden före svaret, avstängt, varje svar från Sprites, historiken, rundan och saldot |
| `glomskan-databas.test.ts` | Riktig databas: omstart mellan raden och sändningen, två servrar, och den riktiga tjänsten Sprites som glömmer |

## 5. Lämnas medvetet

- Knappen, chatten och frågorna till Sprites. Kontoraderingen anropar den hela glömskan när den byggs.
- Den som ber om glömska medan adressen är borttagen får `avstangd`, och ingen rad skrivs. Ett minne som redan ligger hos Sprites gallras då efter 30 dagar.
