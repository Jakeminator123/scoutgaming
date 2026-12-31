# Dockorna

Dealern läggs in här. Dockans 3D-fil görs lätt nog för en telefon, och hela vägen från rörelse till bakad fil provas.

| Fil | Gör |
|---|---|
| `format.ts`, `kontroll.ts` | Dörrarna `./format` och `./kontroll`: typen `Dealer` och `provaDealer`. Får läsas av webbläsaren |
| `lagring.ts` | Dörren `./lagring`: `skapaDealer`, som rollen `studio`. Når aldrig webbläsaren |
| `latt.ts` | Dörren `./latt`. `lattaDocka(fil, { lage })` svarar med den lätta filen och dess mått. Når aldrig webbläsaren |
| `prova-docka.ts` | Kommandot som bakar rörelser på en riktig docka och mäter dem |

## Dealern

- **En ny dealer är ett utkast** (`draft`) utan docka. Den hör till Scout och har ingen person än: `person` är alltid `null` tills samtycket går att pröva.
- **`slug` räknas ur id:t,** aldrig ur namnet. Den går inte att ändra och står kvar när en person raderas.
- **Samma id och slag en gång till ger `fanns`,** också när studion har bytt namnet. Ett annat slag ger felet `inaktuell`, och en brist ger `ogiltigt`.
- Proven mot databasen ligger i `tjanster/dealerworker/jobb/dealern.test.ts`, hos den som anropar. Paketet får inte `@scout/prov-databas`: då flyttar alla proven av 3D-filer till CI:s databasjobb.

## Gränserna

En färdig fil över någon av dem nekas, med en mening om vad som är för stort. De står i `GRANSER`.

| Mått | Högst |
|---|---:|
| Trianglar | 100 000 |
| Bildens längsta sida | 2048 punkter |
| Filens storlek | 3 MB |

## Två lägen

| Läge | För | Kroppen | Bilder |
|---|---|---|---|
| `docka` | Den neutrala dockan | Förenklas inte: den är redan lätt | Har inga. En fil med bilder nekas |
| `person` | En persons docka | 12 % av trianglarna är kvar | WebP: färgen högst 2048 punkter, normalerna hälften och resten en fjärdedel. En bild förstoras aldrig, och en docka utan bilder går igenom |

`kropp` ändrar andelen. Ljusa släta kläder behöver fler trianglar, omkring 0,4. Händer, hals och huvud hålls alltid tätare än kroppen, och hörnen som ansiktet rör ligger kvar.

Kroppen är den största ytan med hudvikter. Händer, hals och huvud hittas på sina leder. Andra ytor, som ögon och hår, förenklas inte.

## Det som följer med

- Alla leder, med samma namn och ordning. En bakad rörelse passar därför också den lätta dockan.
- Ansiktsformerna som står i mimiken i `@scout/innehall-rigg/format`.
- Inget annat: källans rörelser, kort, extra uppgifter och egna namn på bilder och material tas bort.

Hudvikterna sparas med 16 bitar. Med 8 bitar flyttas fingrarna 0,4 mm, och handen ligger 0,05 mm över filten.

Att flytta om bildens delar och ta bort mörka streck på ljusa kläder finns inte än. Det görs innan den första persondockan görs lätt.

## Prova på den riktiga dockan

Från repots rot:

```
node innehall/dockor/prova-docka.ts <basdockans 3D-fil> <mapp med uppackat paket> <mapp för utdata> --namnlista <fil utanför Git>
```

3D-filer, bilder och bakade rörelser läggs aldrig i Git. Mappen för utdata ska ligga utanför repot. Proven bygger sin docka i kod.
