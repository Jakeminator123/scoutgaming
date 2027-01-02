# 6.7-F5: Byggkedjan i Python, andra delen: mun, munformer och steget slut

Rad 6.7-F5 i plan-6-4.md §7. Källa: games vid taggen `scoutgaming`, samma commit som 6.7-F4. Kommandot, kvittot och dörren från 6.7-F4 byggs vidare, inte om.

## Filer

| Fil i `tjanster/dealerworker/python/` | Vad |
|---|---|
| `regler.ts` | Delarna `mun` (10 Pythonfiler) och `tal` (`lappformer.py`). De tre märkta reglerna stryks, och proven av näsans skugga och käken är tillbaka |
| `ta-in.ts` | En datafil som koden namnger måste stå i listan. Munnens förval läses och låses med sitt avtryck, men skrivs aldrig i repot. `--utanfor` skriver dem i en mapp utanför Git |
| `bygge/miner/**`, `bygge/lappsynk/**`, `kvitto.ts`, `prov/bygge/test_armkedja.py` | Skrivs av kommandot |
| `kor.ts` | Stegen mun, tal och slut, hela vägen från yta till docka, och låset på förvalen |
| `prov/ta-in.test.ts`, `prov/kor.test.ts` | Filen utanför Git, förvalens lås, kvitton, avbrott och ordningen mot `BYGGSTEG` |
| `prov/pahittade-forval.ts` | Förval som proven gör själva: samma form, tal ur en enkel formel |
| `prov/dockprov.ts`, `prov/kroppsprov.ts`, `prov/kedjan.ts` | CI bygger hela dockan genom dörren och mäter tid och minne per steg |
| `LAS-MIG.md` i dealerworkern | Delarna, stegen och talen från CI |

## Dörrar, `python/kor.ts`

```ts
type Stegfil = { readonly modell: string; readonly sha256: string };
type Docka = Stegfil & { readonly leder: number; readonly ansiktsformer: number };
type Vidareval = { readonly fran: Stegfil; readonly ut: string; readonly mapp: string; readonly avbryt?: AbortSignal };
type Forval = string | { readonly pahittade: string };
byggMunnen(val: Vidareval & { forval: Forval }): Promise<Stegfil>
byggMunformerna(val: Vidareval): Promise<Stegfil>
gorFardig(val: Vidareval): Promise<Docka>
byggDockan(val: Kroppsval & { forval: Forval; efter?: Stegfil & { steg: Exclude<Byggsteg, 'slut'> }; klart?: (steg: Byggsteg, fil: Stegfil) => void | Promise<void> }): Promise<Docka>
```

Ingen ny rad i `exports`: bara dealerworkern själv läser dem.

## Munnens förval

Förvalen bygger på mätningar av verkliga personer, så filen läggs aldrig i Git. Den som kör steget mun ger sökvägen, och bara filen med kvittots avtryck duger. Steget går inte att köra i produktionen förrän ledaren har lagt filen i det privata lagret, med ägarens ja, och jobbet i 6.7-1 hämtar den.

## Prov

1. Varje steg startas genom `korSteg`, så nätet är stängt: provet fångar det som verkligen startas och faller om ett steg går förbi. Ett avbrutet steg startar inte.
2. Ett kvitto som hör till en annan fil, en ändrad fil eller en fallen kontroll nekas.
3. Omtag efter ett klart steg börjar på nästa, och en ändrad fil stoppar.
4. Kommandot: filen utanför Git skrivs aldrig i repot, och trasig data och ett namn i data nekas.
5. Förlagans egna prov, nu också de två som läser munnens fält.
6. Förval som saknas eller har fel avtryck nekas innan något steg startar. Påhittade förval nekas i produktionen.
7. CI: hela vägen på den påhittade dockan, med påhittade förval. Leder, föräldrar och formernas ordning är standardens, ytans bild är orörd, och munnen öppnas.

`granser.json` och `package.json`: ingen ändring. `ci.yml`: bara kommentaren ovanför jobbet.

## Lämnas

Personens egna minbilder till munnen, som kommer ur mätningen (6.7-F6). Jobbet i kön och förloppet (6.7-1). Grunddockans byggverktyg, förlagans kö och fillås, och köpet av förlagor tas inte in.
