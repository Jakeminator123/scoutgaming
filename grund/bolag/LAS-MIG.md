# Bolagen

Bolagen, deras medlemmar och journalen. Här prövas om en aktör får göra något med ett bolag.

**Just nu finns bara grunden:** paketet, dörrarna, typerna, felen och listorna. Varje funktion kastar tills nästa PR lägger in koden. Skriv gärna mot signaturerna, men kör dem inte.

| Dörr | Släpper ut | Läses av |
|---|---|---|
| `@scout/grund-bolag` | Bolagslåset, bolag, team, journalen, `kravBehorighet` och `bolagBakom` | Publiceringen, spelservern och ytornas server |
| `@scout/grund-bolag/slug` | Adressens form och `UPPTAGNA`. Ren kod | Alla, också webbläsaren |
| `@scout/grund-bolag/behorighet` | Bolagsrollernas rätter och `VYNS_RATT`. Ren kod | Alla, också webbläsaren |
| `@scout/grund-bolag/borttagning` | `taBortBolag` | Bara `grund/publicering` |

## Regler

- **Bolagets lås tas först,** före kontots och sessionens: `pg_advisory_xact_lock(1, hashtext(id))`. Raden läses efter låset.
- `kravBehorighet` och `bolagBakom` läser om aktören och ger ett läsbevis för exakt det bolaget och den rätten. Omfånget alla bolag ges bara åt Scout.
- Ett bolag tas bort genom `taBortBolagMedSpel` i publiceringen, aldrig ensamt. Annars står spelen kvar som öppna.
- `skrivJournal` är den enda som skriver i journalen från koden. En ny handling skrivs i `Handling` i `typer.ts` och i listan i `journal.ts`.
- En ny sida med ett eget första led i adressen får en rad i `UPPTAGNA`.
- Tabellerna är `identity.operators`, `operator_memberships` och `journal`.

## Det mappen aldrig gör

- Den läser eller skriver aldrig kontots tabeller. Konton når den genom `@scout/grund-konton`.
- Den läser aldrig publiceringen eller plånboken.
- Den skriver aldrig en hel e-postadress i journalen.
