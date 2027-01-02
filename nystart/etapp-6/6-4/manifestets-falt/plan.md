# manifestets-falt: manifestets egna fält prövas mot det vi härleder

Första leveransen i intaget av games-taggen `scoutgaming-2`. I dag kommer en films handling och mål bara ur dess id, genom tabellen i `paket/tolka.ts`. Nästa paket säger samma sak i egna fält. Fälten blir en kontroll, inte en ny källa: listan skrivs fortfarande ur id:t.

## Filer

| Fil i `innehall/rorelser/` | Vad |
|---|---|
| `paket/las.ts` | Läser `handling`, `plats`, `hand`, `kort`, `riktning` och `variant` på varje film, och `gamesCommit`, `scenCm` och `hallningsversion` överst i manifestet. Alla får saknas, null är detsamma, och fel form nekas |
| `paket/kontroll.ts` | `provaUppgifterna`: varje uppgift som finns ska vara densamma som den härledda. En annan variant än `original` nekas |
| `paket/format.ts` | Tre frivilliga fält i `Kvitto` |
| `paket/tolka.ts` | Bara meningen överst: filen stryks inte, de två är varandras kontroll |
| `ta-in.ts` | Skriver de tre fälten i kvittot när de finns |
| `LAS-MIG.md` | Reglerna ovan |
| `prov/paketkontroll.test.ts`, `prov/ta-in.test.ts` | Proven nedan |

## Dörrar

```ts
// ./paket/format. Dagens kvitto.ts går igenom orört.
type Kvitto = { /* som förut */ readonly gamesCommit?: string; readonly scenCm?: number; readonly hallningsversion?: number };
// Internt i paket/las.ts
type Filmuppgifter = { handling?: string; plats?: number; hand?: number; kort?: number; riktning?: string; variant?: string };
type Ursprung = Pick<Kvitto, 'gamesCommit' | 'scenCm' | 'hallningsversion'>;
```

## Val

- **En otolkad film** nekas inte av vad uppgifterna säger. Den nekas av fel form, och av en annan variant: listan har inget fält för varianten, så den hade annars kommit med som vilken film som helst.
- **Plats, hand och kort** ska vara heltal från 1, och handling, riktning och variant ska följa teckenregeln. Ett tal utanför bordet på en tolkad film fastnar i jämförelsen.
- **Höjden** ska vara 100–250 cm, så att en höjd i meter eller millimeter nekas.
- **Felet** säger fältet, aldrig värdet.

## Prov

1. Uppgifter som stämmer går igenom, med null i resten. Ett paket utan fälten läses som förut (proven som fanns).
2. Ett fält som skiljer nekas, ett fall per fält, också när id:t inte säger något mål.
3. En otolkad film med uppgifter går igenom.
4. En annan variant och fel form nekas.
5. Kvittot får de tre fälten bara när de finns, var för sig, och listan är densamma.

`granser.json`: ingen ändring.

## Lämnas

`lista.json`, `kvitto.ts` och riggen byts i nästa leverans, `intag-2`. Varianter tas inte emot förrän de har en egen förplan.
