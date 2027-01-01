# 6.7-8b-dorr: dörren säger när en scen senast sparades

**Slutsats:** `skapaUtkast` och `sparaUtkast` skriver `saved_at`, `Scenpost` bär `sparad`, och `lasScenposter` har den senast sparade scenen först. Bygger på databasfil `072`. Sidans ord är nästa leverans.

## 1. Innehåll

| Fil | Gör |
|---|---|
| `innehall/scener/lagring.ts` | Skriver `saved_at = now()` i samma sats som innehållet. Listan ordnas efter `saved_at`, nyast först, och sedan id:t |
| `innehall/scener/format.ts`, `ur-rad.ts` | `Scenpost` får `sparad: Date` |
| `innehall/scener/prov/utkast.test.ts` | Ett nytt fall, och listans fall har tiderna i facit |
| `innehall/scener/LAS-MIG.md` | Ordningen, och vad som räknas som en sparning |
| Två provfiler i `ytor/studio` | Bara det nya fältet i fixturen |

**Avgöranden**

- **Databasens klocka, inte appens `nu`.** Planen för 6.7-8b-fil sade samma `nu` som `created_at`. Kolumnens förval är `now()`, så med den har alla scener samma klocka.
- **Ingen sparning:** `oforandrat`, `krock`, *Lägg undan*, *Ta tillbaka* och låsningen av en version rör inte tiden.
- **Dina scener** följer dörrens ordning och visar därför också den senast sparade först.

## 2. Prov

- En sparning flyttar scenen överst. Samma innehåll igen, en krock och *Lägg undan* gör det inte.
- Två scener sparade i samma transaktion ordnas efter id:t.

## 3. Till nästa leverans

Dörrens ordning räcker, så sidan behöver ingen egen sortering. Det här beskriver den gamla ordningen och rättas där:

- Första sidans rubrik och raden under den, och provet som kräver ordet *skapade*.
- Ingressen på *Dina scener*, `ytor/studio/texter/scener.ts` rad 32: *Den nyaste ligger först.* Förslag: *Den du sparade senast ligger först.* Filen stod inte i listan för nästa leverans och läggs till där.
- `ytor/studio/LAS-MIG.md` rad 26, 50, 52 och 272, och kommentarerna i `senaste.ts` och `app/page.tsx`.
