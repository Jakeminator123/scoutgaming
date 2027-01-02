# 6.4-2 Beställ ett klipp från kartan

Gör klar och Räkna fram, ifyllt med kortets direktiv. Ladda upp står som *Kommer senare*, och köpt film likaså. Ingen databasfil.

## Filer

| Fil | Vad |
| --- | --- |
| `innehall/dockor/lagring.ts` | Ny dörr sist: `lasDockansPerson`. |
| `ytor/studio/bestallningsrutter.ts` | Kontraktet för de två rutterna. Bara typer. |
| `ytor/studio/bestall-klipp.ts` | Serverns räkning: kortets läge, planen och beställningen. Bara servern. |
| `ytor/studio/app/api/bestallningar/plan/{route,rutt}.ts` | `POST`, vad som skulle hända. Skriver inget. |
| `ytor/studio/app/api/bestallningar/{route,rutt,indata}.ts` | `POST`, beställningen. |
| `ytor/studio/app/api/klippval/route.ts` | En egen rörelse som inte är färdig går inte att välja som förval eller variant. |
| `ytor/studio/app/(studion)/3-rorelser/bestall.tsx`, `bestallning.ts` | Rutan, och försöket utan React: nyckeln, minnet och svaren. |
| `…/3-rorelser/{page.tsx,underlag.ts,karta.ts,hogerruta.ts,hogerruta.tsx,klippen.tsx,dockscen.ts}` | En egen docka går att välja, hennes klipp bär sin färdiga fil, och hålet får Beställ. |
| `ytor/studio/klippvalsrutter.ts`, `texter/bestall.ts`, `LAS-MIG.md` | Fältet `ofardig` på raden, orden och rutt-tabellen. |
| `prov/klick/startat/studion/{bestallningen.ts,bestall-pa-kartan.ts}` | Hjälpfiler till databasprovet och klickprovet. |
| `prov/klick/startprogram/kartdocka.ts`, `prov/klick/start.ts` | Tillagt under bygget: flaggan `--egen-docka` lägger in en egen docka utan filer, så att rutan går att se utan en ny docka. |

## Dörrar

```ts
// innehall/dockor/lagring.ts
lasDockansPerson(db: Las, dealerId: string): Promise<{ personId: string | null } | null>;
// ytor/studio/bestallningsrutter.ts
type Bestallsatt = 'gor-klar' | 'rakna-fram';
type Planfraga = { dealerId: string; kort: Klippkort };
type Plansvar = { version: number | null; vagar: { satt: Bestallsatt; ur: { id: string; version: number } }[]; stangda: { vag: Vag; skal: Skal }[]; gors: boolean };
type Bestallfraga = { nyckel: string; dealerId: string; kort: Klippkort; satt: Bestallsatt; version: number; ur: { id: string; version: number } };
type Bestallsvar = { utfall: 'bestalld'; nummer: number; jobb: { id: string } } | { utfall: 'klar' };
```

Direktivet skickas aldrig av skärmen. Servern läser det ur kortet och sparar det bara som beställningens notering.

## Prov

- Utan Chrome, i `3-rorelser/prov`: regeln i högerrutan, kartan för en egen docka, rutan och försökets minne.
- Mot databasen, i `uppladdningen.test.ts` med `bestallningen.ts`: konton, två tryck och två samtidiga anrop, samma nyckel med annat innehåll, två nycklar på samma kort, ett klipp som redan görs, personens ja och grinden, okänd och raderad dealer, en annan dealers rörelse, ett hål som aldrig startar något, Räkna fram med påhittade spår och utan spår, och valet av ett klipp som inte är färdigt.
- Klick, ett fall i `egna-filer.test.ts` (jobbet `klick-studion-4`, där det ryms) med `bestall-pa-kartan.ts`: Gör klar med bara tangentbord, två Enter ger ett jobb, och ett hål utan väg säger varför.

## granser.json

Ingen ändring: `innehall/dockor` läser redan `studio.dealers`, och studion läser redan alla mappar som behövs.

## Lämnas

Ladda upp en rörelse, Beställ variant (6.4-4), Docka filmad (6.4-3) och listan över beställningar (6.4-5). En egen docka går inte att lägga ut än.

## Efter granskningen

- Kortet ska finnas i spelet: `lasKortlage` prövar det med samma regel som valen och direktiven, och ger annars saknas.
- Ett klipp som är tillbakadraget eller raderat hos dealern räknas inte som kortets rörelse. Kortet är då ett hål igen.
- En nyckel vars jobb är slut utan att rörelsen blev färdig ger inaktuell. Skärmen skickar då samma tryck en gång till med en ny nyckel, men bara för en nyckel som fliken mindes. Avvikelse från granskarens förslag, som lät nästa tryck göra det: annars hade det första nya försöket bara gett ett nej.
- Ett jobb för hela listan visas aldrig vid dealerns egna klipp på kartan.
- Rutan visar det som står på kortet just nu, och det som just skrevs sparas klart före beställningen. Går texten inte att spara beställs inget.
- Databasproven går att köra om och i vilken ordning som helst efter att listan är inlagd. *Räkna fram* lämnar en giv till plats 4 i provlistan och spår i lagret.
