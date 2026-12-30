# F12: CI-jobbet för webbläsarproven

**Slutsats:** ett nytt jobb, `klick`, kör `node verktyg/prov.ts prov/klick` i Chrome på GitHubs maskin, med taket 5 minuter. Slutjobbet `CI` kräver det. En del, omkring 100 nya rader och 90 flyttade (skattat). Inget nytt beroende, ingen ny action och ingen ändring i `granser.json`, `package.json` eller `package-lock.json`.

## 1. Innehåll

| Fil | Gör |
|---|---|
| `.github/workflows/ci.yml` | Jobbet `klick`: samma `checkout`, `setup-node` och `npm ci` som `bygg`, med samma låsta versioner, och sedan kommandot. `needs: [kod, bygg, databas, klick]` |
| `verktyg/ci.test.ts` | Ett prov för jobbet, se avsnitt 4 |
| `prov/klick/webblasare.ts` | `chromiumSandbox: false` skrivs ut, med skälet |
| `prov/klick/startat/webblasare.test.ts` (ny) | Rätt webbläsare är startad. Skriver Chromes version i loggen |
| `prov/klick/startat/scenlistan.test.ts` (ny) | Två prov flyttas hit oförändrade ur `provsida.test.ts` |
| `prov/klick/startat/provsida.test.ts` | De två proven är borta |
| `prov/klick/LAS-MIG.md`, `verktyg/LAS-MIG.md` | Vad jobbet kör, att `npm run kontroll` inte gör det, och vad man gör när det är rött |

**Avgöranden**

1. **Ett kommando.** `prov/klick` har `startat/` i sig, också startprovet, som bygger webben och startar databasen självt. Resten av paketet körs redan i `kod` och tar några sekunder till. Två kommandon hade kört `startat/` två gånger.
2. **Chrome hittas utan ändring.** `playwright-core` letar på `/opt/google/chrome/chrome`, dit Googles paket installerar (läst i koden). GitHubs maskin `ubuntu-24.04` har Google Chrome 158 (läst i GitHubs lista 30 december). Jobbet installerar ingen webbläsare. Saknas Chrome blir proven röda.
3. **Sandlådan är av.** `playwright-core` startar redan Chrome med `--no-sandbox` om ingen säger annat (läst i koden). AppArmor och användarnamnrymder kan därför inte stoppa starten. Värdet skrivs ut, så att en ny version inte ändrar det utan att det syns. Det är godtagbart eftersom proven bara öppnar våra egna sidor på `127.0.0.1`. Att i stället öppna maskinens spärr hade krävt `sudo` i jobbet.
4. **Litet delat minne** är inget problem: `--disable-dev-shm-usage` är också förval (läst).
5. **Flytten:** varje fil är en egen process, och `provsida.test.ts` ensam avgör hur lång tid allt tar. *Varje scen lämnar tillbaka allt* och *Varje scen och val* tog 131 av dess omkring 360 sekunder (mätt) och växer med varje nytt val på provsidan. I en egen fil går de bredvid resten.

**Lämnas:** egen tidsgräns i `verktyg/prov.ts` (till ledaren, punkt 1), delning av jobbet `databas`, prov mot spelserver och kanal (5.2 PR 1), prov av film (PR 4).

## 2. Det ägaren ser

Inget nytt på webben. I en PR på GitHub står en rad till bland checkarna: `klick`. På den egna datorn: `npm ci`, sedan `node verktyg/prov.ts prov/klick`. Kräver Chrome.

## 3. Dörrar

Inga nya eller ändrade. `oppnaSida(adress, val)` behåller sin signatur. Provet läser versionen med `sida.context().browser()?.version()`.

## 4. Prov

Inget flyttas ur de gamla repona. Tre nya fall och två flyttade inom paketet. Antalet fall i `prov/klick` går från 59 till 61.

| Prov | Kräver |
|---|---|
| `ci.test.ts`: jobbet `klick` kör webbläsarproven, med taket 5 minuter | Jobbets huvud är exakt `runs-on: ubuntu-24.04`, `timeout-minutes: 5` och `steps`, inget mer. Stegen är exakt checkout, setup-node, `npm ci` och `node verktyg/prov.ts prov/klick` |
| `webblasare.test.ts`: webbläsaren kan spela H.264 | `canPlayType` säger `probably` för `avc1.42E01E` och tom text för ett påhittat format. Den fria varianten klarar inte det första. Versionen skrivs med `t.diagnostic` |
| `webblasare.test.ts`: grafiken räknas av processorn | Ritarens namn innehåller `SwiftShader`, annars blir färgerna olika på olika maskiner |

Reglerna som redan finns gäller också jobbet: `needs` har alla jobb, inget `if`, inget `continue-on-error`, låsta versioner.

**Visa att provet kan falla.** Byggaren gör varje ändring för hand, ser att `node verktyg/prov.ts verktyg` blir rött och återställer den: jobbet borttaget, borttaget ur `needs`, `if: false` på jobbet och på steget, taket 10, `continue-on-error: true`, ett annat kommando. För webbläsaren: utan flaggorna för grafik, och med ett format som inte finns.

## 5. Beroenden

Inga. `granser.json` ändras inte.

**Tid, mätt 30 december på den egna datorn, som var fullt belastad av andra byggen**

| Körning | Utfall |
|---|---|
| Hela `prov/klick`, 16 trådar | 364 s, 59 av 59 gröna |
| Samma, låst till 4 trådar som GitHubs maskin, med `CI` satt | Avbruten av gränsen på 480 s i `provsida.test.ts`. Inget enskilt prov var rött |
| 24 scenstarter i följd, 4 trådar | 91 s på klockan men omkring 17 s processortid. Resten är väntan på andra program |
| Tidigare kvitto (PR 2b), hela mappen | 160 till 360 s |

På GitHub kör inget annat på maskinen. Där tar `npm ci` 6 till 12 s och `npm run bygg` 5 till 9 s (läst i sex körningar). Hela jobbet är **skattat till 1,5 till 3 minuter**. Det är inte bevisat förrän PR:ens egen körning är läst. Taket höjs inte.

**Till ledaren** (tas in i kvittot)

1. **`verktyg/prov.ts` avbryter först efter 480 s i CI.** Jobbet dör då först, efter 300 s, och loggen säger inte vilken fil som hängde. Checken blir röd ändå. Förslag, en rad i anropet sist i filen: `korProv(attKora, process.env.CI && start !== undefined ? 240_000 : LANGSTA_TID)`. I CI är det bara `klick` som anger en mapp. Filen ligger utanför leveransen.
2. **Läs i första körningen:** att `klick` står i listan i slutjobbet, Chromes version, att 61 fall är gröna och 0 överhoppade, tiden för steget och den längsta filen. Över 3,5 minuter: gör punkt 4 innan fler scener läggs till.
3. **Troliga fel och rättning**

| Fel i loggen | Rättning |
|---|---|
| *Webbläsarproven behöver Google Chrome* | GitHub har flyttat den. Se maskinens lista och ge sökvägen i `webblasare.ts`. Byt inte till den fria varianten |
| *No usable sandbox* | `chromiumSandbox: false` når inte fram |
| En färg utanför gränsen | Jämför värdet i felet med loggen härifrån. Skiljer Linux några steg: ändra punkten som läses eller scenen. Höj gränsen bara med ett uppmätt skäl |
| Element utanför 390 punkter | Ett annat teckensnitt är bredare. Rätta stilen i `sida/mall.ts` |
| En okänd rad *Konsolen: …* | Kommer den ur Chrome själv läggs exakt den raden bredvid `PUNKTLASNING`, med skäl. Annars är det ett fel på sidan |
| *Timeout 60000ms exceeded* | Maskinen hinner inte. Se punkt 4 |
| *Webben gick inte att bygga* eller *blev inte klar i tid* | Byggets utdata står i felet. Jämför med jobbet `bygg` |

4. **Blir det för långsamt, i den här ordningen:** bygg sidans kod en gång per provfil i stället för vid varje start (omkring 40 % av processortiden, mätt). Starta inte förvalet en gång till per val (7 av 24 starter). Lägg sedan startprovet i en egen mapp och ett eget jobb.
5. `databas` tog 189 till 268 s i de sex senaste körningarna, av 600. Det bör delas i en egen leverans.

## 6. Delar

En del, `cijobb`, som äger alla filer i avsnitt 1. Två delar hade väntat på samma långa provkörning.

Ordning: 1) `ci.test.ts`, se rött. 2) `ci.yml`, se grönt. 3) `webblasare.ts` och dess prov. 4) Flytten. 5) LAS-MIG. Kör `node verktyg/prov.ts verktyg` och `node verktyg/prov.ts prov/klick`, och skriv tiden per fil i kvittot.
