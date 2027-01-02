# 6.7-F6: Byggkedjan i Python, tredje delen: mätningen av en persons bilder och film

Rad 6.7-F6 i plan-6-4.md §7. Källa: games vid taggen `scoutgaming-2`, samma commit som kvittot redan säger. Kommandot, kvittot och dörren från 6.7-F4 och F5 byggs vidare, inte om.

## Filer

| Fil i `tjanster/dealerworker/python/` | Vad |
|---|---|
| `regler.ts` | Delarna `matning` (12 Pythonfiler och `personunderlag.json`) och `matprov` (fyra provfiler). Rapportsidan, studions sidor och personregistret stryks med räknade regler |
| `ta-in.ts` | Prövar också importer mellan syskon (`from .filer import`) och från en annan speglad mapp |
| `matning/**`, `prov/matning/**`, `kvitto.ts` | Skrivs av kommandot |
| `mat_person.py` | Vår egen ordning ovanpå metoden: en mätning per fil, urvalet över alla, och de valda bilderna som egna filer |
| `kor.ts` | `matPersonen`, låset på mätmodellerna, och personens egna minbilder till steget mun |
| `prov/ta-in.test.ts`, `prov/kor.test.ts` | Importerna, modellerna, spärren, avbrottet, underlaget, svaret och minbilderna |
| `prov/egna/test_mat_person.py` | En långsam film, och fel på datorn, med en påhittad mätare |
| `prov/pahittade_bilder.py`, `prov/matprov.ts` | Bilder och filmer av den påhittade dockan, och hela mätningen genom dörren |
| `prov/kedjan.ts`, `prov/korprov.py`, `prov/dorrprov.*`, `prov/dockprov.ts` | Nya steg i samma CI-jobb |
| `LAS-MIG.md` i dealerworkern | Delen, dörren, integriteten och talen |

## Dörrar, `python/kor.ts`

```ts
type Matkalla = { fil: string; sha256: string; bilder: number; medAnsikte: number; flerAnsikten: number }
matPersonen(val: { underlag: string; ut: string; mapp: string; avbryt?: AbortSignal; modeller?: string }): Promise<Matning>
type Matning = { fil: string; sha256: string; metod: string; profil: string; kallor: readonly Matkalla[]; olasta: readonly { fil: string; skal: string }[]; vinklar: readonly Vinkelval[]; miner: readonly (Matbild & { min: Min })[] }
type Vinkelval = { vinkel: string; grader: number; bilder: readonly Matbild[] }   // den bästa först, högst tre
type Minbild = { min: Min; fil: string; sha256: string }                          // min är rakt-fram, mimik-leende, blick-upp …
byggMunnen(val: Vidareval & { forval: Forval; minbilder?: readonly Minbild[] }): Promise<Stegfil>
byggDockan(val: … & { minbilder?: readonly Minbild[] }): Promise<Docka>
```

Ingen ny rad i `exports`: bara dealerworkern själv läser dem. Dörren läser ingen databas, laddar inte upp något och skriver bara i mappen den får.

## Prov

1. Mätningen startas genom `korSteg`, med mätningens Python: provet fångar det som startas, och ett riktigt steg i den miljön nekas en socket. Ett avbrutet steg startar inte.
2. En modell som saknas, eller har fel avtryck, nekas innan något startar.
3. En fil i underlaget som inte heter som ett id, en länk och en tom mapp nekas. Ett svar som inte stämmer med sina bilder nekas.
4. Minbilder: okänd min, dubblett, ändrad fil och bilder utan ansiktet i vila nekas innan steget kropp.
5. Förlagans egna prov av mätning, serie och urval, utan de som kräver en film i games eller en sida vi inte har.
6. CI: bilder och två filmer av den påhittade dockan, en av dem vriden och i HLG, en bild utan ansikte och en trasig fil. Rätt vinkel, den skarpaste bilden först, egna miner, och munnen mäter dem. Tid och minne skrivs ut.

`granser.json`, `package.json` och `.github/`: ingen ändring. Mätningen går i jobbet `pythonkedjan`.

## Ändrat efter granskningen

- Förlagans två klockor i `video.py` tas bort med räknade regler. De tappade en lång film som om den var trasig. Stegets 30 minuter är den enda gränsen, och den faller med ett skäl.
- Vilket fel som helst i en fil fäller bara filen. En full disk, slut på minne, ett program som inte svarar och ett fel i mätaren stannar steget.
- `flerAnsikten` skiljer en bild med två ansikten från en utan.
- En jpg med en extra bild i filen läses som sin första bild, med en regel i `filer.py`.

## Lämnas

Jobbet i kön (6.7-4). Kamerans session med sin lista (6.7-5). Handprofilens sex filer, som egen leverans. Sidan med förhandsbilder, frysning och godkännande i games: här väljer studion. Grunddockans byggverktyg, och förlagans kö och fillås.
