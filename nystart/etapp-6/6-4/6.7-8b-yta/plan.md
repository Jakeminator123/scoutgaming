# 6.7-8b-yta: Senaste arbetet, i den ordning scenerna sparades

**Slutsats:** studions första sida visar de tre senast sparade scenerna i stället för de nyast skapade, och varje kort säger när scenen sparades. Bygger på databasfil `072` och på dörren i `innehall/scener`. Ingen ny adress, ingen rutt och inget beroende.

## 1. Innehåll

| Fil | Gör |
|---|---|
| `ytor/studio/senaste.ts` | De tre första ur dörren som inte är undanlagda, nu med `sparad` på kortet |
| `ytor/studio/texter/studio.ts` | Rubriken *Senaste arbetet*, raden under den, och `sparad`: *i dag*, *i går* eller datumet |
| `ytor/studio/app/page.tsx` | Kortets rad börjar med när scenen sparades. Det som saknas i scenen står efter |
| `ytor/studio/texter/scener.ts` | Ingressen på *Dina scener* sade att den nyaste ligger först. Dörren har den senast sparade först |
| `ytor/studio/prov/senaste.test.ts` | Se avsnitt 2 |
| `ytor/studio/LAS-MIG.md`, `prov/klick/LAS-MIG.md` | Den nya ordningen |

**Avgöranden**

- **Sidan sorterar inte.** Dörren ordnar, och *Dina scener* läser samma dörr, så de två kan inte säga olika.
- **Dagen räknas efter svensk tid,** på kalenderdagen och inte på timmar. Går databasens klocka före appens är det ändå *i dag*.
- **Ingen hjälpare fanns för *i dag* och *i går*.** Den ligger därför bland orden för sidan, den enda som använder den.
- **Orden säger inte *du*.** Scenerna delas av alla hos Scout, och dörren vet inte vem som sparade.
- **Ingen *Fortsätt* är fylld,** som förut. Den senaste ligger först och bär sin dag.

## 2. Prov

- En undanlagd scen tar ingen plats av de tre.
- Kort med tider som går emot ordningen står kvar i dörrens ordning.
- *I dag*, *i går* och datumet: runt svensk midnatt, när databasens klocka går före, och över dygnet med 25 timmar.

Klickfallet *från rollvalet genom studions fem steg* läser inte rubriken och ändras inte.

## 3. Det ägaren kan se

`node prov/klick/start.ts --port 4870`, logga in med Scouts konto, välj *Utvecklare*. Spara tre scener i *Grå studio*, öppna den äldsta, ändra bordet och spara. På första sidan ligger den nu först, med *Sparad i dag*.
