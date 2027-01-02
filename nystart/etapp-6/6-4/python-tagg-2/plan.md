# python-tagg-2: byggkedjan i Python på taggen `scoutgaming-2`

Tredje leveransen i intaget av games-taggen `scoutgaming-2`. Spegeln i `tjanster/dealerworker/python` går från den förra taggen till den nya. Kommandot, kvittot och dörrarna från 6.7-F4 och 6.7-F5 är desamma.

## Filer

| Fil i `tjanster/dealerworker/` | Vad |
|---|---|
| `python/regler.ts` | En datafil till i delen `slut`, och en regel som stryker ett av förlagans prov |
| `python/bygge/referenskropp.json` | Ny. Skrivs av kommandot, byte för byte som i games |
| `python/bygge/grundperson/export.py` | Skrivs av kommandot. Bäckenets rot räknas ur referenskroppen, inte ur ett tal i koden |
| `python/bygge/grundperson/rigg/track_render.py` | Skrivs av kommandot. Ett försök till när en hand inte syns i minst två vyer |
| `python/prov/bygge/test_armkedja.py`, `python/kvitto.ts` | Skrivs av kommandot |
| `python/prov/ta-in.test.ts` | Proven nedan |
| `LAS-MIG.md` | Var referenskroppen kommer ifrån, och vad en datafil kräver |

Mun, tal, mätning och de andra filerna är lika mellan taggarna. Kvittot har en enda commit, så de får den nya också.

## Dörrar

Inga ändras. `byggKroppen`, `byggMunnen`, `byggMunformerna`, `gorFardig` och `byggDockan` i `kor.ts` har samma signaturer. `granser.json`, `package.json` och `ci.yml` ändras inte.

## Val

- **Referenskroppen får ligga i Git.** Filen säger att den är syntetisk och har reglagen som den gjordes med. Programmet i games som gör den bygger kroppen ur reglagen. Ingen person är mätt.
- **Hela filen tas in,** fast steget slut bara läser två tal. Då är den samma fil som i games, och ingen regel behövs.
- **Provet av armhålans vikter stryks.** Modulen som det läser hör till händernas form, som inte är intagen. Regeln slutar före nästa funktions dekorator, annars tappar den `@staticmethod` och två andra prov faller.
- **Munnens förval** ligger kvar utanför Git. Avtrycket är detsamma på den nya taggen.

## Prov

1. Varje datafil som Pythonkoden läser när den startar ligger på den plats som koden räknar fram. Faller när referenskroppen saknas eller ligger i fel mapp.
2. Referenskroppen säger att den är syntetisk, har sina reglage och de två talen som steget slut läser.
3. En datafil i listan skrivs utan huvud, och nekas när raden saknas.
4. Förlagans egna prov, och hela dockan i jobbet `pythonkedjan`.

## Lämnas

Händernas form, med handprofilen m1, och förlagans kö. De är en egen leverans efter 6.7-F6.
