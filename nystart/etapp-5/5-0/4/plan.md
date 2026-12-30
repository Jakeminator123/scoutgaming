# 5.0 PR 4: studion som eget projekt

**Slutsats:** `ytor/studio` blir en egen Next-app under `/studio` med start och fem steg. Webben skickar dit när `STUDIO_ADRESS` finns, annars säger kortet *Utvecklare* fortfarande *Kommer*. Fyra delar, omkring 1 250 rader med prov (skattat). Inget nytt paket utifrån, `grund/` ändras inte, och inget rörs i molnet.

## 1. Innehåll

| Fil i `ytor/studio/` | Vad |
|---|---|
| `package.json`, `tsconfig.json`, `next.config.ts`, `postcss.config.json`, `LAS-MIG.md` | Som i webben, med `basePath: '/studio'` och skripten `dev`, `bygg`, `typer` |
| `vercel.json` | Studions eget projekt. Bara `main` byggs. Rotens `vercel.json` ändras inte |
| `steg.ts` | Ren. Stegen, avdelningarna och `studioadress()`, enda stället som skriver `/studio` |
| `sidor.ts` | Sex sidor, alla `scout` med vyn `utvecklare`, och raden för länkvägen som `skapaApp` kräver |
| `miljo.ts` | `STUDIO_DATABAS_URL` (rollen `studio`) och `PUBLIK_ADRESS`. Inget annat läses |
| `sida.ts` | `skyddadSida`, vidareskick med full adress, `publikaHuvuden` |
| `proxy.ts` | Tvättar huvuden, sätter nonce, säkerhetsregel och sidans hela publika väg |
| `app/layout.tsx`, `error.tsx`, `not-found.tsx`, `forbidden.tsx`, `stil.css` | Besked med väg tillbaka. *Logga ut* för den som nekas |
| `app/page.tsx` | De fem stegen under *Skapa dealer* och *Studion* |
| `app/(skapa-dealer)/{1-input,2-docka}/page.tsx`, `app/(studion)/{3-rorelser,4-gra-studio,5-lagg-ut}/page.tsx` | En sida per steg |
| `delar/{skal,stegsida,dockbild,utloggning}.tsx`, `texter/studio.ts` | Skalet med menyn, stegets mall, dockbilden ur visningen, *Logga ut*, orden |

| Annan fil | Vad |
|---|---|
| `ytor/webb/studion.ts` (ny), `proxy.ts`, `kakor.ts` | Läser `STUDIO_ADRESS` och skickar `/studio` dit med bara Scouts kaka |
| `ytor/webb/app/logga-in/{tillbaka,skicka}.ts`, `{page,formular}.tsx`, `roll/page.tsx` | Kortet öppnas, och återvägen godtar `/studio/…` |
| `ytor/webb/app/chef/page.tsx`, `texter/chef/meny.ts` | Länken *Till studion*, bara med vyn och adressen |
| `ytor/webb/app/visning/studio/`, `texter/visning/`, `sidor.ts` | Start, steg 1 och steg 2 stryks (se nedan) |
| `visning/utseende/ordlista.ts` | Argument för ytan |
| `prov/klick/`, `prov/databas/starta.ts` | Startar studion, och proven |

**Avgöranden**

- **Stegets sida** har samma meny, rubrik, ingress och två spalter som visningen, och tre stycken: vad man gör, vad man lämnar in, vad som kommer ut. Under står när det byggs: steg 1, 2 och 5 i etapp 6, steg 3 i 5.1 PR 5d, steg 4 i 5.1 PR 3b. Det enda som går att klicka är menyn, föregående och nästa steg. Stegets egen knapp är `Lankknapp kommer`. Inga kryssrutor, flikar eller fält som inget sparar.
- **Visningen:** start, steg 1 och 2 får sin riktiga sida och stryks. Steg 3 till 5 står kvar tills 5d, 3b och etapp 6 bygger dem: där finns kartan och scenvalet, som den enkla sidan saknar. Kortet på `/visning` leder till steg 3.
- **Värden.** `grund/konton` nekar en begäran vars värd inte är `PUBLIK_ADRESS`, och bakom webbens vidareskick är värden studions egen. `publikaHuvuden` skriver därför om `host`, `x-forwarded-host` och `x-forwarded-proto` innan sidan prövas. **Då skyddar värdkontrollen inte längre i studion.** Kvar är sessionen, prövningen av `sec-fetch-site` och `origin`, som aldrig skrivs om, och att `__Host-`-kakan bara följer med till den publika adressen. Den som öppnar studions egen adress är utloggad och skickas till webben.
- **Webbens proxy** svarar aldrig själv för `/studio`, och sätter ingen egen säkerhetsregel på studions svar. Utan giltig `STUDIO_ADRESS`, eller när den är samma som `PUBLIK_ADRESS`, blir det webbens 404. Klienthuvuden som börjar på `x-scout-` tvättas i båda apparna.
- **Ingen slinga:** tappas kakan på vägen skickar webben och studion besökaren mellan sig. Klickprovet kräver högst ett vidareskick.
- **Utloggning** skickar till webbens `/api/konto/logga-ut`. Studion får en egen liten knapp, för syskon läser inte varandra.
- **Återvägen:** webben prövar formen, studion sidan. Bara `/studio` och små bokstäver, siffror och bindestreck i leden, utan sökfråga, och bara för den som har vyn `utvecklare`.

**Lämnas till senare:** kartan, uppspelningen och scenytan (5.1), allt som sparar och `/studio/bibliotek` (etapp 6), studions rutter (5.1), projektet i molnet (ägarens ja). Blir det över 1 500 rader flyttar *Till studion*, *Till chefens sidor* och proven med tvingade färger och 200 % text till PR 5.

## 2. Det ägaren ser

`node prov/klick/start.ts`. Adressen, två användarnamn och nya lösenord skrivs ut.

1. Logga in med Scouts konto. *Vad ska du göra?* har nu två öppna kort. Välj **Utvecklare**.
2. Studion: fem steg under *Skapa dealer* och *Studion*. Klicka *Börja* och sedan *nästa* genom alla fem.
3. *Till chefens sidor* och *Till studion* byter vy. *Logga ut* leder till startsidan.
4. Öppna `/studio/4-gra-studio` utloggad: logga in, och du hamnar på steg 4 utan rollval.

På webben syns ingen skillnad i rollvalet. I `/visning` är tre av studions sidor borta tills studion är utrullad.

## 3. Dörrar

```ts
// ytor/studio/steg.ts
export type Stegid = '1-input' | '2-docka' | '3-rorelser' | '4-gra-studio' | '5-lagg-ut';
export type Avdelning = 'skapa-dealer' | 'studion';
export const STEG: readonly { id: Stegid; nr: number; avdelning: Avdelning }[];
export const avdelningar: readonly { id: Avdelning; steg: typeof STEG }[];
export function studioadress(vag: '/' | `/${string}`): string;   // '/' ger '/studio'

// ytor/studio/sidor.ts, vag utan /studio
export type Studiovag = '/' | `/${Stegid}`;
export const SIDOR: readonly { vag: Studiovag; sok: readonly string[]; skydd: { yta: 'scout'; vy: 'utvecklare'; ratt: 'innehall.lasa' } }[];

// ytor/studio/miljo.ts
export function saknade(miljo?: Miljo): readonly string[];
export function publikAdress(miljo?: Miljo): string;
export function app(): App;

// ytor/studio/sida.ts
export function skyddadSida<T = undefined>(
  vag: Studiovag,
  rita: (p: { aktor: AktorFor<'scout'>; data: T }) => ReactNode | Promise<ReactNode>,
  las?: (tx: Tx, aktor: AktorFor<'scout'>) => Promise<T>,
): Nextsida;
export function publikaHuvuden(huvuden: Headers, publik: string): Headers;   // ny kopia

// ytor/webb/studion.ts, ren
export function studionsAdress(miljo?: Miljo): string | null;   // https, eller http på localhost. Annars null
// ytor/webb/app/logga-in/tillbaka.ts, oppet säger om studion går att nå
export function start(inne: Inloggad, oppet: { studion: boolean }): string;
export function landning(inne: Inloggad, till: string | null, oppet: { studion: boolean }): string;
export function avgorLage(p: { klar: boolean; till: string | null; inne: readonly Inloggad[]; studion: boolean }): Lage;

// visning/utseende/ordlista.ts
export function hittaForbjudnaOrd(text: string, yta?: 'studio'): string[];   // studio får ankare, stadium, överlapp, tagning

// prov/klick/startprogram
export function byggStudion(): Promise<void>;
export function startaStudion(val: { adress: string; databas: string; ca: string }): Promise<Webb>;
```

`ratt` är `innehall.lasa`, som bara vyn *Utvecklare* har. `skapaApp` får hela vägen, `studioadress(vag)`, för `x-scout-vag` har också `/studio`. `skicka.ts` i inloggningen körs i webbläsaren och får `studion` som ett ja eller nej från sidan, aldrig adressen.

## 4. Prov

| Flyttas ur | Fall | Till |
|---|---:|---|
| `workspace-surfaces`, rad 6 (adress och sida är samma sak i båda apparna) | 1 | `ytor/studio/prov/steg.test.ts` |
| `studio-base-path` (`basePath`, och att inget annat skriver den) | 1 av 2 | `ytor/studio/prov/steg.test.ts` |
| Visningens `steg.test.ts` | 2 | `ytor/studio/prov/steg.test.ts` |

Det andra fallet i `studio-base-path` gäller gamla lobbyns klientpaket och stryks.

| Nytt prov | Visar |
|---|---|
| `ytor/studio/prov/sidor` | Varje `page.tsx` har en rad och tvärtom. Alla kräver Scout och `utvecklare` |
| `ytor/studio/prov/{miljo,sida,proxy}` | Fel databasroll nekas. Vidareskicket är en full adress. Påhittade `x-scout-` tvättas. `publikaHuvuden` rör aldrig `origin` och `sec-fetch-*` |
| `ytor/studio/prov/texter` | Inga förbjudna ord med studions lista. Varje steg säger när det byggs |
| `visning/utseende/prov/ordlista` | De fyra orden går i studion och faller annars. *Mottagning* går överallt |
| `ytor/webb/prov/{studion,proxy}` | Trasig adress ger `null`. Bara Scouts kaka följer med. `/studion` skickas inte |
| `app/logga-in/prov/{tillbaka,skicka}` | `/studio/…` med `//`, `%`, `..`, `?` eller fel vy ger kontots start |
| `prov/klick/startprogram` | Studions process har aldrig `WEBB_DATABAS_URL` eller `INGRESS_HEMLIGHET`, webbens aldrig `STUDIO_DATABAS_URL` |
| `prov/klick/startat/sidan/start.test.ts` | Sex sidor mot sju konton. Klick från rollvalet genom fem steg, i dator- och telefonbredd. **Utan `STUDIO_ADRESS`: *Utvecklare* säger *Kommer* och är ingen länk, `/studio` ger 404.** Studions filer och säkerhetsregel når webbläsaren utan fel i konsolen |

## 5. Beroenden och delade filer

- **Inget nytt beroende utifrån.** `ytor/studio/package.json` har samma versioner som webben och `grund-databas`, `grund-konton`, `visning-utseende`. `package-lock.json` får bara raderna för paketet.
- **`granser.json`:** `"ytor/studio": { "laser_aldrig": ["grund/planbok", "grund/ingress"] }` under `mappar`, och `"ytor/studio": ["grund/planbok", "grund/ingress"]` under `nar_aldrig`, som följer hela importkedjan. Prövas genom att lägga in en sådan import och se att den faller, sedan tas den bort.
- **Rotens tsconfig** behöver ingen ändring: `exclude` har redan `ytor`.

**Till ledaren**

| Fråga | Behövs |
|---|---|
| Studion i produktion | Ägarens ja till ett nytt projekt hos Vercel med roten `ytor/studio`. Namnen är `STUDIO_DATABAS_URL` och `PUBLIK_ADRESS` där, och `STUDIO_ADRESS` i webbens projekt, som sätts sist |
| Ej kontrollerat | Vilka värdhuvuden Vercel sätter vid vidareskick till ett annat projekt, och om projektets åtkomstskydd släpper igenom det. Prövas när projektet finns, före `STUDIO_ADRESS` |
| Studions rutter i 5.1 | `skyddad()` prövar samma värd. De måste också gå genom `publikaHuvuden` |
| Jobbet `klick-sidan` | Två byggen i stället för ett mot gränsen 5 minuter. 3a mätte 104 till 244 sekunder. Kan behöva delas i `.github/` |

## 6. Delarna

| Del | Skriver i | Rader (skattat) |
|---|---|---:|
| `skelett` | Rotfilerna och `prov/` i `ytor/studio`, `package-lock.json`, `granser.json` | 430 |
| `stegen` | `ytor/studio/{app,delar,texter}`, `visning/utseende` | 380 |
| `webben` | `ytor/webb` | 220 |
| `klickprov` | `prov/klick`, `prov/databas` | 220 |

`skelett` skriver `package.json`, `steg.ts`, `sidor.ts` och signaturerna i `sida.ts` och `miljo.ts` först av allt. De andra läser dörrarna där och i avsnitt 3. Hopsättningen kör byggena och klickprovet, och tar skärmbilder av start och ett steg i två bredder bredvid förlagan.
