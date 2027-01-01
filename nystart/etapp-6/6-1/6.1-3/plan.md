# 6.1-3: chefens Lägg till är borta, och spelkortet säger när bordet är bytt

**Slutsats:** en fil och en skrivväg tas bort hos chefen, och bolagets spelkort läser en uppgift som redan finns i spelets version (`ownTableDesignId`, 6.1-F3). Två delar, omkring 400 rader med prov (skattat). Ingen databasfil, inget nytt beroende, ingen ändring i `granser.json` eller i rätterna.

Underlag: [plan-6-1](../../plan-6-1.md) avgörande 11 och rad 6.1-3, och [dorrar-6](../../dorrar-6.md) beställning 11 och 12.

## 1. Innehåll

Sökvägarna under `ytor/webb`, om inget annat står.

| Fil | Vad | Del |
|---|---|---|
| `app/chef/bolag/[bolag]/lagg-till.tsx` | Tas bort | A |
| `app/chef/bolag/[bolag]/page.tsx` | Importen och raden med `LaggTill` bort | A |
| `app/chef/bolag/[bolag]/scenknapp.tsx`, `scener.tsx` | Bara *Ta bort*: `far` och grenen utan fråga bort | A |
| `app/api/chef/bolag/[bolag]/scener/route.ts` | Anropar bara `aterkallaScen`. `tilldelaScen` och prövningen av scenen bort. `rutt.ts` är orörd | A |
| `app/api/bolagskroppar.ts` | `lasScenandring` blir `lasScenborttag`, med bara `scen` | A |
| `texter/chef/bolag.ts`, `texter/chef/oversikt.ts` | Texterna som säger åt chefen att lägga till. `scen_ej_godkand` ur `scenfel` | A |
| `LAS-MIG.md`, `prov/klick/LAS-MIG.md` | Ruttens rad, raden om kortet (avsnitt 3), och raden om *Lägg till en scen* | A |
| `app/spelbolag/[bolag]/spelen.ts` | `bordBytt` på kortet | B |
| `app/spelbolag/bolagsspel.tsx`, `texter/spelbolag/start.ts` | Meningen och länken | B |
| `app/spelbolag/[bolag]/spel/[spel]/spelet.ts`, `[bolag]/nytt/nytt.ts` (bara typen `Valen`) | Ändra spel vet att bordet är bytt | B |
| `app/spelbolag/spelval.ts`, `spelval.tsx`, `texter/spelbolag/andra.ts` | Bara bord som passar, en rad text, och platsen `#bord` | B |

**Lämnas:** dörren `lasAllaScener` i `innehall/scener` blir utan läsare men rörs inte här (se 7). Chefens lista över ett bolags spel säger inget om bordet. Stillbilderna är 6.1-4.

## 2. Det ägaren ser

`node prov/klick/start.ts --port 4890 --med-spel`, och logga in med kontona som skrivs ut.

1. **Scouts konto, `/chef/bolag/<bolag>`:** listan *Scener* med *Ta bort*, och ingen *Lägg till*. Ett bolag utan scen: *Bolaget behöver en scen för att kunna publicera ett spel. Den läggs ut i studion.*
2. **Bolagets konto, *Era spel*:** på ett spel vars bord är bytt står *Bordet är bytt för att passa den nya dealern. Välj bord.* De två sista orden är länken till borden i *Ändra spel*.

Meningen syns inte av sig själv än: en film går inte att lägga ut (5.2 PR 7), och det finns bara en bordsform (läst). Bilden till ledaren tas därför med en spelversion som läggs in på den egna datorn av ett tillfälligt skript utanför repot.

## 3. Beslut

- **Rutten är kvar på samma adress men tar bara bort.** Kroppen är exakt `{ scen }`. Den gamla kroppen med `far` ger 422 `ogiltigt`, också från en sida som stod öppen vid bytet. Rätten `scen.tilldela` är kvar hos chefen, för den bär återkallandet (MALBILD avsnitt 5).
- **Ta bort nekar som förut, alltså bara en okänd scen, ett okänt bolag och ett avstängt.** Den stoppar nya val. Ett spel som redan använder scenen fortsätter, och frågan före säger det (läst: inget nej finns för en använd scen).
- **Alla i bolaget ser att bordet är bytt, men bara administratören ser *Välj bord*.** Knappen *Ändra* är kvar. Är dealern borttagen visas bara *Välj en ny dealer.*
- **Kortet får bara ja eller nej,** aldrig id:t på det sparade bordet.
- **Valet får inte vara en återvändsgränd** (avvikelse: omkring 30 rader i *Ändra spel*). I dag visas bordet som dealern har som redan valt och skickas som null, så spelet ändras inte och meningen går aldrig bort. Bolagets gamla bord står också kvar i raden och ger ett nej. Därför, bara när bordet är bytt:
  - *Dealerns egen* är förvald. Sparas något annat ligger det egna bordet kvar och kommer tillbaka.
  - Väljs ett bord med namn, också dealerns, är det ett nytt val. Då släpps det sparade och meningen försvinner.
  - Bord med en annan form än dealerns visas inte medan den dealern är vald.
  - En rad under rubriken: *Ert bord passar inte den nya dealern, så dealerns eget används tills ert passar igen. Vill ni byta för gott väljer ni ett av de andra borden. Det får vara samma som dealerns.*
  - Rutan *Dealerns egen* visar dealerns bord med bild och namn när sidan vet vilket det är, så att det syns vilket av borden med namn som är samma.
- **Inget låst ändras.** Ett val är en ny spelversion genom `publiceraVersion`, som i dag.

## 4. Dörrar

Inget paket får en ny eller ändrad dörr. Inne i `ytor/webb`:

```ts
// app/api/bolagskroppar.ts
export const lasScenborttag: (ra: unknown) => { scen: string } | null;

// app/spelbolag/[bolag]/spelen.ts
export type Spelkortet = { /* som förut */ bordBytt: boolean };

// app/spelbolag/[bolag]/nytt/nytt.ts. Bara i Ändra spel, och bara när bordet är bytt. form är formen på scenens bord.
export type Valen = { /* som förut */ bytt?: { scen: string; form: string } };

// app/spelbolag/spelval.ts: borden att välja bland med den valda dealern
export function borden(val: Spelval, valen: Valen): Valen['bord'];
```

I `lasSpeletssida`, när `ownTableDesignId` är satt: `nu.bord` är `EGET`, `bytt.form` är `bordsform` ur `scenprovet`, och `sparat.bord` är dealerns bord om sidan vet vilket det är. Då bär det som redan finns i `spelval.ts` resten.

## 5. Prov

Inget flyttas ur de gamla repona: inget av dem har motsvarigheten (0 fall).

| Fil | Vad | Del |
|---|---|---|
| `prov/klick/startat/sidan/bolagsskrivning.test.ts` (databas) | Fallet om samma scen skrivs om: två samtidiga *Ta bort* ger en ändring och en journalrad, en okänd scen ger 404, en spärrad går att ta bort, ett spel med scenen är orört. **Nytt:** kroppen med `far: true` och `far: false` ger 422 och inget är ändrat, också för Scouts administratör. Fallen om konton och bolag får den nya kroppen. Hjälpen `ge` anropar `tilldelaScen` själv, som utvecklaren | A |
| `ytor/webb/prov/scen-bara-ur-studion.test.ts` (ny) | Ingen fil i webben utom proven nämner `tilldelaScen` | A |
| `ytor/webb/prov/bolagskroppar.test.ts`, `app/chef/prov/vantar.test.ts` | Ny kropp och nya ord | A |
| `prov/klick/startat/sidan/bolagen.ts` och anropet i `start.test.ts` | Inget nytt fall. Scenen läggs in genom filens pool i stället för med knappen, *Lägg till* finns inte, och *Ta bort* klickas som förut. Körs av CI | A |
| `app/spelbolag/prov/spelen.test.ts` | `bordBytt` följer versionen, är falskt för ett utkast och när dealern är borttagen | B |
| `app/spelbolag/prov/spelval.test.ts` | Bytt bord: ett nytt namn skickar null, bordet med namn skickar sitt id, fel form visas inte, och en annan dealer visar alla bord | B |
| `prov/klick/startat/sidan/bolagsgrans.test.ts` (databas) | **Nytt:** ett spel hos bolag A med ett sparat bord. Administratören och läsaren får `bordBytt`, och svaret bär inte bordets id. Bolag B och ett okänt bolag ger samma nej, Scoutkontot och den utloggade når inte arbetet. Läsaren når inte *Ändra spel*. Ny gräns behåller det sparade, valt bord släpper det, och den gamla versionen är orörd | B |

Skärmbilder i 1280 och 390 punkter: chefens lista, kortet och raden *Bord* i *Ändra spel*. Pröva länken med tangentbord: nästa Tab går till borden.

## 6. Delar

| Del | Skriver | Läser |
|---|---|---|
| **A: chefen** | Raderna märkta A, båda `LAS-MIG.md`, och `bolagsskrivning.test.ts` | Inget av B |
| **B: spelkortet** | Raderna märkta B, och `bolagsgrans.test.ts` | Inget av A |

De delar ingen fil och inga typer, så båda börjar direkt. Ändrade delade filer: `prov/klick/LAS-MIG.md` och `start.test.ts`, en eller två rader var.

## 7. Till ledaren

1. **Efter den här PR:en är *Lägg ut* enda vägen till en scen för ett nytt bolag.** Pröva den i produktionen mot ett bolag utan scen före merge.
2. **Scouts eget bolag kan inte få tillbaka en borttagen scen** medan Scout har ett spel med den: steg 5 räknar då Scout som *har* (läst i `ytor/studio/lagg-ut/spelen.ts`). Spelet följer ändå med. Det hör till `ytor/studio`.
3. **`lasAllaScener` har ingen läsare kvar utom prov.** Ta bort den i en leverans som äger `innehall/scener`.
4. **En filmscen går inte att spara om i webben förrän 5.2 PR 7 är inne:** `provaScen` nekar varje film. Databasprovet använder därför en stillbild med ett sparat bord.
5. ***Nytt spel* visar också bord med fel form för en filmdealer.** Det blir ett nej först när det finns en bordsform till.
