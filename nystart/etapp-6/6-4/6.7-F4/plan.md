# 6.7-F4: Byggkedjan i Python, första delen: kropp och skelett

Rad 6.7-F4 i plan-6-4.md §7 och första tredjedelen av steg 9 i `nystart/inforandet/PLAN.md`. Källa: games vid taggen `scoutgaming`. Games äger metoden. Här ligger en spegel som ett kommando skriver.

## Filer

| Fil i `tjanster/dealerworker/python/` | Vad |
|---|---|
| `ta-in.ts` | Kommandot: läser läskopian av games, skriver filerna och kvittot, eller visar vad som skiljer |
| `regler.ts` | Listan över filer, i delar, och reglerna med antal träffar. F5 och F6 lägger till rader här |
| `rensa.ts` | Tar bort kommentarer och dokumenttexter ur Python |
| `kvitto.ts` | Skrivs av kommandot: taggens commit, och avtryck före och efter per fil |
| `bygge/**` | De speglade filerna: 26 för steget kropp, och `export.py` och `hals.py` som proven av skelettet läser |
| `utan_nat.py` | Stänger nätet för ett program och allt det startar, och kör det sedan |
| `kor.ts` | Dörren: startar ett Pythonsteg i rätt miljö, utan nät |
| `prov/` | Proven nedan, den påhittade dockan `pahittad_docka.py` och CI-jobbet `kedjan.ts` |

Utanför mappen: `Dockerfile` och `prov/avbild.test.ts` (de tre mätmodellerna hämtas med avtryck), `LAS-MIG.md`, `.github/workflows/ci.yml`, `verktyg/ciplan.ts`, `verktyg/ci.test.ts`, `verktyg/ciplan.test.ts`, `verktyg/LAS-MIG.md`.

## Dörrar

```ts
// python/ta-in.ts
taIn(mapp: string, fran: string, val?: { skriv?: boolean; mal?: string; intag?: Intag; namnlista?: string }): { rader: string[]; skiljer: boolean }
// python/kor.ts
korSteg(val: { skript: string; argument: readonly string[]; mapp: string; tid?: number; avbryt?: AbortSignal }): Promise<string>
byggKroppen(val: { yta: string; ut: string; beteckning: string; mapp: string; avbryt?: AbortSignal }): Promise<Kropp>
```

Ingen ny rad i `exports`: bara dealerworkern själv läser dem.

## Prov

1. Ingen speglad fil är ändrad för hand: varje fil har kvittots avtryck, och inget annat ligger i `bygge/`.
2. Kommandot: träffar en regel fel antal gånger, saknas en fil, läser en fil ett syskon som inte står i listan eller träffar namnlistan, så skrivs inget.
3. `rensa.ts`: texter, f-texter och trippeltexter rörs inte.
4. Nätet: varje väg ut ur ett program nekas, också för barnen, och går det inte att stänga startar inget. Ett steg genom `korSteg` nekas också nätet, och samma steg utan den gör det inte.
5. Förlagans egna prov av leder och vikter, ur samma tagg.
6. CI: kroppssteget på en docka som provet gör själv, utan nät, med tid och minne.

`granser.json`: ingen ändring.

## Lämnas

Mun och munformer (F5), mätningen av bilder (F6), jobbet i kön (6.7-9). `export.py` följer med men körs inte hela vägen förrän F5 har gett munnen.
