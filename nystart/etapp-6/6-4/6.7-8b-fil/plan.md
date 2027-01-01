# 6.7-8b-fil: när en scen senast sparades

**Slutsats:** `studio.scenes` får kolumnen `saved_at`, så att studions första sida kan visa det senast sparade arbetet. Bara databasfilen och dess prov. Dörren och sidan är de två nästa leveranserna.

## 1. Innehåll

| Fil i `grund/databas/` | Gör |
|---|---|
| `schema/072-scenens-senaste-sparning.sql` (ny) | `saved_at timestamptz NOT NULL DEFAULT now()`. Scenerna som finns får `created_at` |
| `roller/03-rattigheter.sql`, `roller/matris.ts` | `studio` får ändra kolumnen. Ingen annan roll får något nytt |
| `schemakrav.ts`, `LAS-MIG.md` | Summan, numret och en punkt om kolumnen |
| `prov/schema-sparad-scen.test.ts` (ny) | Två fall, se avsnitt 2 |
| `prov/schema-tagning.test.ts`, `prov/schema-dockbygge.test.ts` | Installationsproven håller bara ute filerna de prövar, så att en senare fil inte fäller dem |

**Avgöranden**

- **Värdet sätts med `ALTER TABLE`, inte `UPDATE`.** Spärren `erased_is_final` nekar varje `UPDATE` av en tömd scen, så filen hade fallit i en databas där en person är raderad. 060 använder samma form.
- **Databasen flyttar aldrig tiden själv.** Den som sparar skriver den. Att lägga undan en scen och att radera en person är ingen sparning.
- **Inget index:** det rör sig om några hundra scener.
- **Ingen funktion eller vy ändras.** Ingen av dem bryts av kolumnen.

## 2. Prov

- Filen går in i en databas med scener. Varje scen får `created_at`, också en tömd, och inget annat ändras.
- `studio` skriver tiden och den kan inte bli tom. `webb`, `spelserver`, `dealerworker` och `lasning` når den varken för läsning eller skrivning.

## 3. Till nästa leverans

Dörren i `innehall/scener` skriver `saved_at` när en scen skapas och när den sparas, med samma `nu` som i dag, och ordnar efter den. `skapaUtkast` skickar redan `created_at` själv, så `saved_at` måste skickas med. Annars får den databasens klocka.

072 ska vara körd i molnet, med rättigheterna, innan dörren går in på `main`.
