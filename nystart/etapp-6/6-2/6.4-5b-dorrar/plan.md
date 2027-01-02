# 6.4-5b-dorrar: det som skärmen Beställningar och kostnad behöver läsa

Fyra frågor som inte går att svara på i dag: har personen lämnat sitt andra ja, tog *Dra tillbaka* tillbaka något, hur många köp kan leverantören ha kvar något ur, och vad heter kontot som beställde. Dessutom ett ord i journalen för att ett köp reds ut. Ingen skärm, ingen rutt, ingen databasfil. Köpen är avstängda före och efter. Skattat 350 rader med prov.

## Filer

| Fil | Vad |
| --- | --- |
| `innehall/personer/format.ts` | `LEVERANTORSLAGEN` och fältet `leverantor` på `Personkort`. |
| `innehall/personer/lagring.ts` | `LAMNADE` säger också om ett ja är till ett utkast och om det gäller. `lasPersoner` ger det andra ja:ets läge, `draTillbaka` svarar med ett id eller null, och `lasKvarHosLeverantor` är ny. |
| `grund/jobb/las.ts`, `index.ts` | `raknaKvarHosLeverantor`, med samma villkor som `purchases_left` i `studio.erase_person`. |
| `grund/bolag/typer.ts`, `journal.ts` | Ordet `purchase.resolution_started`. |
| `grund/konton/scoutkonton.ts`, `index.ts` | `lasScoutnamn`. |
| `ytor/webb/texter/chef/journal.ts` | En rad: ordets text hos chefen. Utan den är det ett typfel. |
| `LAS-MIG.md` i de fyra mapparna | Dörrarna och reglerna. |

## Dörrar

```ts
// innehall/personer/format.ts
LEVERANTORSLAGEN = ['inte-lamnat', 'raknas-inte', 'galler'];
type Personkort = { id: string; namn: string | null; lage: Kortlage; leverantor: Leverantorslage };
// innehall/personer/lagring.ts
draTillbaka(tx: Tx, val: { personId: string; nu: Date }): Promise<string | null>;
lasKvarHosLeverantor(db: Las, personId: string): Promise<number>;
// grund/jobb
raknaKvarHosLeverantor(db: Las, urval: { personId: string; dealerIds: readonly string[] }): Promise<number>;
// grund/konton
lasScoutnamn(db: Las, aktor: ScoutAktor, ids: readonly string[]): Promise<ReadonlyMap<string, string | null>>;
```

## Avgöranden

1. **`galler` betyder att `kravPerson` ger ett bevis för `leverantor`.** Det kräver också det första ja:et. Faller det första bort säger kortet `raknas-inte`, fast det andra har sitt bevis.
2. **Ett återkallat ja är `inte-lamnat`,** och det är också varje ja hos den som raderas eller är raderad.
3. **Ligger flera ja till leverantören öppna** (utan bevis och sedan med) dras alla tillbaka, och svaret är det senast lämnade. Journalen får en rad per tryck.
4. **Ordet heter `started`,** för raden skrivs när någon trycker. Utfallet kommer senare, i ett jobb som inte får skriva i journalen. Den bär `dealerId`, `personId` och `jobbId`, och inget val: det står i jobbet.
5. **Räkningen heter inte något med *kop*.** `kop-avstangd.test.ts` räknar upp varje namn i dörren med det ledet, och det provet ändras inte. Dörren bara läser.
6. **Också ett stängt Scoutkonto har sitt namn kvar,** för beställningen pekar på det.
7. **Ett Scoutkonto utan eget namn ger `null`, aldrig platshållaren.** Det gäller varje inbjudet konto, för inget konto hos Scout kan byta namn. Skärmen i 6.4-5 visar ett ord för det och slutet av id:t, så att två kolleger går att skilja åt. Ett visningsnamn som är en e-postadress kommer maskerat.

## Prov

- `innehall/personer/prov/andra-jaet.test.ts`: varje läge mot `kravPerson`, två samtidiga tillbakadraganden, och antalet köp mot det som `erase_person` räknar.
- `grund/jobb/prov/kvar-hos-leverantor.test.ts`: varje läge med och utan nummer, raderat där, en annan persons köp och rollerna.
- `grund/bolag/prov/journal.test.ts` (49 ord), `grund/konton/prov/konto.test.ts` och dörrproven.
- `prov/klick/startat/studion/uppladdningen.test.ts` och `1-input/prov/personlage.test.ts` i studion: ett fält till på kortet.

## granser.json

Ingen ändring.

## Lämnas

Skärmen, rutterna, jobbkoden `red-ut-kop` och samtyckets ruta (6.4-5). Att be leverantören radera (6.8-2).
