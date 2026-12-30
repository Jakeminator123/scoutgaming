# Dealerworkern

Jobb som gör filer till scenen. Än så länge finns ett kommando, som körs för hand på den egna datorn. Inget annat paket når något härifrån: `exports` är tom.

| Fil | Gör |
|---|---|
| `jobb/latt-bord.ts` | Gör bordets 3D-fil lätt nog för en telefon och prövar den mot måtten |

## Bordets fil

```
node tjanster/dealerworker/jobb/latt-bord.ts <casinos standardbord_live.glb> <mapp utanför repot>
node prov/klick/provsida.ts --filer <samma mapp>
```

Det första kommandot skriver `bord.glb` i mappen och säger hur tung den blev. Det andra visar bordet.

- Bara delar som heter `bord_` i källan följer med. Kort, sko, slask och markeringar faller bort.
- Delarna flyttas till bordets koordinater och slås ihop till ett nät per material: `filt`, `lader`, `tra` och `massing`. Vad filen ska uppfylla står vid `Bordsmaterial` i `innehall/bord/format.ts`.
- Filten vänds uppåt och tappar sin färgbild. Färgen kommer ur bordet som visas. Lädret blir mörkt och listen lime.
- En fil som inte stämmer med `MATT` skrivs aldrig. Kommandot säger då vad som är fel. Rätta källan eller kommandot, inte kontrollen.
- Högst 1,5 MB, och bilder i WebP på högst 1024 punkter.

3D-filer läggs aldrig i Git. Kommandot vägrar skriva i repot.
