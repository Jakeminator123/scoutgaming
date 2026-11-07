# Arbetsfördelning

Status: plan, 5 november 2026. Jakob sade samma dag: "Jakob backend, Emil klipplogik och Kevin
frontend, overlays och allt annat". Planen säger vem som samordnar vad. Den låser ingen mapp och ger
ingen ny rätt att merga; ägar- och leveransreglerna i [AGENTS](../../AGENTS.md#leverans-och-merge)
gäller oförändrade.

## Ansvar

| Vem | Område | Börja i |
| --- | --- | --- |
| Jakob | Spelbackend och drift: regler, slump, sko, saldo, sessioner, API:er, databas, lager och deploy | `services/game` (utom spelklientens visning, se Kevin), `packages/game-rng`, `ops/*`, drift i Render, Neon och Vercel, motorkärnan enligt [MOTORKARNA](MOTORKARNA.md) |
| Emil | Klipplogik: vilket klipp som spelas, när och hur det passar i bild | `packages/presentation`, `packages/director`, klippkartan (`packages/presentation/contracts/clip-naming.mjs`, `apps/video-studio/lib/clipmap/`), OpenClaw-lägena (`packages/presentation/server/selection.mjs`), passmätningen (`packages/presentation/contracts/clip-fit-measure.mjs`), vilans körregel (`idlePolicy`, `packages/presentation/contracts/policies/`) och de delar av `apps/studio` som rör klipp (`apps/studio/lib/dealers/dealer-clip-map.mjs`, `apps/studio/client/admin/lib/clip-fit.mjs`, klippkartan i Admin) |
| Kevin | Gränssnitt och allt annat: det användaren ser och klickar på | `apps/studio/client` (Admin och lobbyn), `apps/web`, spelvyns lager för platser, marker och kort i `services/game/public/` (till exempel `action-placement.mjs`, `blackjack-bet-controls.mjs`, `local-card-overlay.mjs`, `card-presentation/`), chattens visning (`shared-room-chat.mjs`, `dealer-chat-controls.mjs`) och `/skapa`-sidan Ny dealer i `apps/video-studio` (`app/`, `scene/`) |

Där områdena möts:

- **Spelklienten** `services/game/public/`: Kevin äger visningen, Jakob serverns sanning (kort, sko,
  saldo och utfall avgörs aldrig i klienten) och Emil presentationsvalet (`local-presentation.mjs`,
  `shared-room-presentation.mjs`).
- **Studios server** `apps/studio/lib`: Jakob äger API, behörighet och lagring; klippens logik är Emils.
- **`/skapa`** `apps/video-studio` (sidan Ny dealer; den manuella videostudion är borttagen): gränssnittet är
  Kevins, klippkartans logik Emils, och lagring och jobb (`lib/storage`, `lib/runway`, `services/studio-worker`) Jakobs.
- **Kontrakt mellan områden** (`packages/presentation/contracts/`, kapabilitetsversionen,
  `engine-signals.json`) ändras i en egen PR före konsumenterna, och ägarna på båda sidor nämns i PR:en.

## Så delar vi arbetet utan krockar

1. **Egen arbetskopia** per uppdrag under `.worktrees/<uppdrag>`, från färsk `origin/main`, enligt
   [START-HERE](../../START-HERE.md#lokala-mappar). Jakobs agenter använder `jakob/<verktyg>-*`; Kevins
   och Emils egna brancher (`kevin*`, `codex/kevin-*`, `emil*`, `codex/emil-*`) skyddas i
   `tools/repository-policy.json`.
2. **En PR per sak.** Läs öppna PR:ers filer före start (`gh pr list --json number,headRefName,files`).
   Ändrar någon annans öppna PR samma fil: samordna i PR:en eller [teaminboxen](../../inbox/README.md)
   i stället för att skriva parallellt. Vid varje ändring har en fil en ensam skrivare.
3. **Samlings-PR när CI-kön är lång.** Jakobs merge-session får samla flera gröna `jakob/*`-PR:er i en
   samlings-PR (som #973 och #976). Bara Jakobs arbete ingår; Kevins och Emils PR:er läggs aldrig i en
   samling.
4. **Ägarregeln** i [AGENTS](../../AGENTS.md#leverans-och-merge): Jakobs agenter mergar bara verifierat
   Jakob-ägt arbete med `node tools/merge-pr.mjs`, och rör eller mergar aldrig Kevins eller Emils
   brancher. Policyns `featureBranches` är i dag bara `jakob/*`, så Kevins och Emils PR:er mot `main`
   kräver Jakobs direkta godkännande för exakt PR och head. Ett annat flöde för dem är ett eget beslut
   för Jakob.
5. **Ansvar är samordning, inte lås.** Den som äger ett område tillfrågas och granskar; ingen mapp är
   fryst ([START-HERE](../../START-HERE.md#systemkarta-vem-äger-vilket-beslut)).

## Förslag till CODEOWNERS

Ett förslag, inte en fil i repot. I dag har `.github/CODEOWNERS` bara `* @Jakeminator123`, och
rulesetet `main: pull requests only` kräver ingen kodägargranskning (läst 2026-11-05). Filen ger
därför bara automatiska granskningsförfrågningar tills Jakob ändrar rulesetet. GitHub hoppar över en
ägare utan skrivrätt, och Emils inbjudan väntar ([ägarregistret](../../inbox/people.json)). Sista
matchande rad vinner, så de smalare raderna står sist. Jakob står med på varje rad så att han alltid
kan godkänna.

```text
# Standard: Jakob
*                                   @Jakeminator123

# Jakob: spelbackend, slump och drift
/services/game/                     @Jakeminator123
/packages/game-rng/                 @Jakeminator123
/ops/                               @Jakeminator123
/.github/                           @Jakeminator123

# Emil: klipplogik
/packages/presentation/             @EmaCodeHero @Jakeminator123
/packages/director/                 @EmaCodeHero @Jakeminator123
/apps/video-studio/lib/clipmap/     @EmaCodeHero @Jakeminator123

# Kevin: gränssnitt
/apps/studio/client/                @invoicesolv @Jakeminator123
/apps/web/                          @invoicesolv @Jakeminator123
/services/game/public/              @invoicesolv @Jakeminator123
/apps/video-studio/app/             @invoicesolv @Jakeminator123
/apps/video-studio/scene/           @invoicesolv @Jakeminator123
```
