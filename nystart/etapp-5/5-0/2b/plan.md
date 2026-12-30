# 5.0 PR 2b: startprogrammet

**Slutsats:** `node prov/klick/start.ts` bygger webben, startar en egen databas, skapar ett provkonto för Scout och öppnar allt bakom en fördelare som följer `vercel.json`. Tre delar, omkring 860 rader med prov (skattat). Inget nytt paket utifrån. **Bolagets provkonto följer inte med:** `skapaBolag`, `bjudIn` och `valjLosenord` kastar fortfarande.

**Kedjan är provad 30 december** med ett tillfälligt skript utanför repot, mot det byggda programmet: databas, konto, `next start` med databasens certifikat, `klar: true`, inloggning genom `loggaIn` och `/chef` med svar 200. Det tog 20 sekunder utan bygget (mätt).

## 1. Innehåll

| Fil | Vad | Rader (skattat) |
|---|---|---:|
| `prov/klick/start.ts` | `startaAllt()` och kommandot: ordning, utskrift, stängning | 130 |
| `prov/klick/startprogram/typer.ts` | Typerna i avsnitt 3 | 35 |
| `prov/klick/startprogram/databasen.ts` | Startar `prov/databas/starta.ts` som egen process, prövar beskedet och nekar en adress utanför datorn | 70 |
| `prov/klick/startprogram/webben.ts` | Webbens miljö, `next build` och `next start` | 95 |
| `prov/klick/startprogram/konton.ts` | Provkontona med slumpade lösenord | 35 |
| `prov/klick/startprogram/fordelare.ts` | Läser `services` och `rewrites` ur `vercel.json` och skickar vidare | 130 |
| `prov/databas/starta.ts` | Ett kluster och en databas med grundschemat, för en annan process | 45 |
| `prov/klick/package.json`, `package-lock.json` (posten `prov/klick`) | Två av repots egna paket | 5 |
| `prov/klick/LAS-MIG.md`, `prov/databas/LAS-MIG.md`, en rad i `ytor/webb/LAS-MIG.md` | Kommandot, kontona, ny tjänst i fördelaren | 45 |
| Prov, avsnitt 4 | | 270 |

**Regler för byggarna**

- **Databasen är en egen process.** Får `prov/klick` beroendet `@scout/prov-databas` flyttar `verktyg/prov.ts` alla paketets prov till databaskörningen, också de som kräver Chrome. Importera det därför inte, varken som paket eller med sökväg. Adresserna går över processens meddelandekanal, aldrig i utdata eller argument. Bryts kanalen avslutar databasen sig själv och städar sin mapp, också när startprogrammet dödas.
- **Aldrig molnet.** Programmet läser ingen databasadress ur miljön och har ingen flagga för en. `kravEgenDator` prövar varje adress med `provaAdress` innan något ansluter: bara `127.0.0.1`, `::1` och `localhost`. Felet säger aldrig adressen.
- **Webben ärver inget.** Miljön är en lista över tillåtna namn, som `rensadMiljo` i `prov/databas`, plus `PUBLIK_ADRESS`, `WEBB_DATABAS_URL` och `NODE_EXTRA_CA_CERTS`. `SPELSERVER_ADRESS`, `INGRESS_HEMLIGHET` och `VERCEL` sätts till tom text i både bygget och starten, så att en lokal miljöfil inte fyller i dem. Certifikatet skrivs i en tillfällig mapp som tas bort vid stängning.
- **Ordning:** bygg, databas, konto, fördelare, webb, vänta på `klar: true` genom fördelaren i högst 60 sekunder, skriv ut. Går ett steg fel stängs det som är startat, i omvänd ordning, och slutkoden är 1. Detsamma om webben eller databasen dör senare.
- Next startas med Node direkt, inte genom `npm`: på Windows blir processen annars kvar. Efter `stang()` finns ingen process och ingen upptagen port.
- **Portar:** fördelaren tar den första lediga av 4440–4444 och webben av 4445–4449, båda på `127.0.0.1`, med `taPort` ur `provsida.ts`. `PUBLIK_ADRESS` är `http://localhost:<fördelarens port>`.
- **Fördelaren** prövar reglerna i filens ordning. Den kan de två former som finns, `/namn/:path*` och `/(.*)`. En tredje form eller en okänd tjänst kastar vid start, så att den som ändrar `vercel.json` får veta det. En tjänst som inte är startad ger 503 och går aldrig vidare till nästa regel. `host` står kvar. Inkommande `forwarded`, `x-real-ip`, `x-forwarded-*` och `x-vercel-*` kastas, och de tre `x-forwarded-for`, `-host` och `-proto` skrivs på nytt. Svaret strömmas och ändras inte, så flera kakor och CSP står kvar.
- Lösenordet är 18 slumpade byte, nytt vid varje start, och skrivs ut en gång. Skriv inga exempel på det i dokumentet.

**Lämnas till senare**

| Vad | Till |
|---|---|
| Provbolaget och dess administratör, som är medlem i både Scout och provbolaget | En liten uppföljning när bolagens kod ligger på `main`, före provet av bolagets landning i PR 3a |
| Logga in på sidan | PR 3a. Ingen genväg byggs här |
| Studion | PR 4 |
| Spelserver, realtidskanal och `Upgrade` genom fördelaren | 5.2 PR 1 |
| Spelare och demospel | 5.2 PR 2b |
| Öppna på telefon | Kakorna kräver https eller `localhost`. Telefonen provas på webben |

## 2. Det ägaren ser

`npm ci` en gång, sedan `node prov/klick/start.ts`. Efter någon minut (skattat) skrivs adressen, användarnamnet `scout-prov` och lösenordet ut. Stäng med Ctrl+C. Allt i databasen försvinner då. `--utan-bygge` startar det som redan är byggt.

| Adress | Då händer |
|---|---|
| `http://localhost:4440` | Entrén. `/visning` fungerar som förut |
| `/api/halsa` | `klar: true` för första gången |
| `/chef` | *Inloggningen öppnar snart*. Kontot går att använda när PR 3a är inne |
| `/shared-room/halsa` | Säger att bordets anslutning inte är startad |

Leveransen är ett förarbete: inget nytt syns på webben.

## 3. Dörrar

`exports` i de två paketen ändras inte. Inom `prov/klick`:

```ts
// startprogram/typer.ts
export type Provkonto = { namn: string; losenord: string; vad: string }; // vad: "Scout, chef och utvecklare"
export type Databas = { migrator: string; webb: string; ca: string; stang(): Promise<void> };
export type Webb = { port: number; slut: Promise<void>; stang(): Promise<void> }; // slut: processen har avslutats
export type Startat = {
  adress: string; konton: readonly Provkonto[]; databas: Omit<Databas, 'stang'>; slut: Promise<void>; stang(): Promise<void>;
};
// start.ts
export function startaAllt(val?: { bygg?: boolean }): Promise<Startat>; // bygg: true om inget sägs
// startprogram/databasen.ts
export function kravEgenDator(adress: string): string;                  // samma adress tillbaka, annars kastar den
export function lasBesked(ra: unknown): Omit<Databas, 'stang'>;          // prövar form, roller och kravEgenDator
export function startaDatabas(): Promise<Databas>;
// startprogram/webben.ts
export function webbmiljo(val?: { adress: string; databas: string; cafil: string }, fran?: NodeJS.ProcessEnv): Record<string, string>;
export function byggWebben(): Promise<void>;
export function startaWebben(val: { adress: string; databas: string; ca: string }): Promise<Webb>;
// startprogram/konton.ts
export function skapaProvkonton(db: Pick<Databas, 'migrator' | 'ca'>): Promise<readonly Provkonto[]>;
// startprogram/fordelare.ts
export type Regel = { tjanst: string; passar(vag: string): boolean };
export function lasRegler(vercelJson: unknown): readonly Regel[];
export function skapaFordelare(regler: readonly Regel[], portar: ReadonlyMap<string, number>): RequestListener; // portar fylls på efter hand
```

`prov/databas/starta.ts` är ett program, ingen dörr. Det skickar ett meddelande, `{ migrator, webb, ca }`, och väntar tills kanalen bryts.

Kontot skapas av `skapaForstaScoutkonto` ur `@scout/grund-databas/installera`, som rollen `migrator`. Rollen blir `admin`, och den har båda vyerna.

## 4. Prov

Inget flyttas ur de gamla repona (0 fall): de hade inget sådant startprogram.

| Nytt prov | Körs av | Fall | Fäller |
|---|---|---:|---|
| `prov/klick/startprogram/fordelare.test.ts` | `npm run prov` | 6 | Fel ordning mot repots riktiga `vercel.json`. `/shared-rooms` som går till kanalen. En okänd form som godtas. En förfalskad `x-forwarded-for` eller `x-vercel-forwarded-for` som når fram. En kropp eller två kakor som tappas. En tjänst som är nere och hänger i stället för 502 eller 503 |
| `prov/klick/startprogram/webben.test.ts` | `npm run prov` | 2 | En ärvd databasadress eller `VERCEL=1` hos webben. En av de tre som ska vara tomma saknas |
| `prov/klick/startprogram/databasen.test.ts` | `npm run prov` | 3 | En adress på en annan dator, också `localhost.example.test` och `127.0.0.1.example.test`. Fel roll. En adress i feltexten |
| `prov/databas/starta.test.ts` | `node prov/databas/kor.ts` | 2 | Besked utan grundschema. Kluster eller mapp som blir kvar när kanalen bryts |
| `prov/klick/startat/start.test.ts` | `node verktyg/prov.ts prov/klick/startat` | 5 | Se nedan |

`start.test.ts` bygger och startar allt en gång, utan webbläsare: hälsan säger `klar: true`; `/chef` utan kaka ger 307 till inloggningen; med kontots kaka ger den 200 och *Översikt*; fel lösenord ger 401; och efter `stang()` svarar ingen av portarna. Kakan fås genom `loggaIn` i en egen `skapaApp` mot samma databas, eftersom webben saknar inloggning till PR 3a.

**I slutkontrollen:** kommandot körs för hand i Windows, stängs med Ctrl+C, och varken process, port eller tillfällig mapp är kvar. Samma sak när startprogrammet dödas: databasen ska vara borta, och blir webben kvar skrivs det i kvittot. `/` och `/visning` öppnas genom fördelaren med tom konsol, med skärmbild utanför Git. `npm run kontroll` och `npm run bygg` är gröna.

## 5. Beroenden, gränser och till ledaren

`prov/klick/package.json` får `@scout/grund-databas` och `@scout/grund-konton` som `devDependencies`. **`granser.json`, `verktyg/` och rotens `package.json` ändras inte.**

**Till ledaren**

1. **Avvikelse från förplanen:** den lovar två provkonton, här finns ett. Uppföljningen är omkring 150 rader (skattat) i `konton.ts` och `start.test.ts`: logga in som `scout-prov`, anropa `skapaBolag` och `bjudIn` i en `skyddad()` rutt i processen, och `valjLosenord` med länken ur brevet. 5.3 PR 1 väntar också på den.
2. Förplanen säger att lösenordet skrivs in vid körningen. Här slumpas det, enligt ditt avgörande.
3. Provkontona i molnets databas (ägarens ja 29 december) kan aldrig skapas av det här programmet. De behöver ett eget uppdrag.
4. `prov/klick/package.json`, dess `LAS-MIG.md` och `package-lock.json` har ändrats på `main` av 5.1 PR 1. Behåll båda sidornas rader, och kör `npm install --ignore-scripts` efteråt.
5. `startat/` körs inte i CI förrän 5.1 F12. Jobbet behöver då också bygga webben, vilket provet gör själv.

## 6. Delar

| Del | Skriver i | Beror på |
|---|---|---|
| `start` | `prov/klick/start.ts`, `prov/klick/startat/start.test.ts`, allt i `prov/klick/startprogram/` utom fördelarens två filer, `prov/klick/package.json`, `prov/klick/LAS-MIG.md`, raden i `ytor/webb/LAS-MIG.md`, `package-lock.json` | **Skriver först av allt** `startprogram/typer.ts` och `package.json`. Provet i `startat/` blir grönt när de två andra är klara |
| `fordelaren` | `prov/klick/startprogram/fordelare.ts`, `fordelare.test.ts` | Signaturerna i avsnitt 3 |
| `databasen` | `prov/databas/starta.ts`, `starta.test.ts`, `prov/databas/LAS-MIG.md` | Meddelandets form i avsnitt 3 |

Bara `start` kör `npm install --ignore-scripts`. Ändras en signatur skriver delen det i sitt kvitto.
