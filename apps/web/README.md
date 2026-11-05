# Webbfrontend (`apps/web`)

Tjänsten `web` i Vercel-projektet `scoutgaming`. Den bygger startsidan,
spelarens sidor och ingressen till spelmotorn och Studio-tjänsten på samma
publika origin, [www.scoutgaming.tech](https://www.scoutgaming.tech/). Tjänsten
`studio` (`apps/studio`) serverar `/admin`, `/partner` och `/lobby`; spelmotorn
kör på Render `croupier-v3`. Läget står i [överlämningen](../../docs/NEXT-AGENT.md)
och driften i [CLOUD-DELIVERY](../../docs/operations/CLOUD-DELIVERY.md).

## Adresser

- Spelstarten är `/game?game=blackjack|roulette&operator=…&table=…`.
  Blackjack proxas från spelmotorn efter sessionskontrollen i
  `lib/server-ui.mjs`. Ett roulettrum skickas (307) till spelmotorns dokument
  `/play/roulette?operator=&table=`, eftersom roulettklienten skickar sidans
  query som rumskontext. `/game` utan spelkontext leder till `/lobby`.
- `/play/blackjack`, `/blackjack` och `/roulette` är 308 till `/game` under en
  release. `/player-login` är spelarens inloggning; `/play/profil` och
  `/play/historik` är spelarens sidor.
- På `/player-login` skapar en ny spelare sitt spelarkonto (`POST /api/auth/player/register`, 1 000 USD i demokrediter), loggas in direkt och kommer tillbaka till spelbordet i adressen; motorn tillåter högst 20 nya konton per nät och timme (`services/game/storage/async-player-auth.mjs`).
- `/lab`, `/labb` och äldre Studio-adresser går till `/admin`; `/bo`, `/v2`,
  `/demo` och `/casino.html` är borta.
- Partnerinloggningen är `/partner/login` med separat `partner_session`.

`CROUPIER_BACKEND_ORIGIN` slår på de incheckade route- och ingresskontrakten
(`packages/server-transport/configuration.mjs`), som alltid har en publik origin för
spel och Admin; utan spelmotorns origin finns ingen spelstart.

## Delade kontrakt

- `packages/navigation` äger dokumentadresser, bolagssluggar och
  bolagsentrén; `server/platform-routing.mjs` delas av frontend, Studio och
  Render-ingressen, och `game-entry.mjs` äger speladresserna.
  HTML-delen ligger i `services/game/public/game-entry-contract.mjs`.
- `packages/player-catalog` äger de publika katalogladdarna.
- `packages/server-transport` delas med talservicen `apps/speech` (socketvägar,
  reläkärna och Node-servern med `ws`).

Frontend importerar dessa direkt, utan Studios privata routekod eller
spelmotorns SQL-moduler. HTTP, sessioner och behörighet förblir appägda.

## Startsidans intro

Startsidan och spelknapparna renderas direkt. Datorintrot laddas efter
hydration och spelas en gång per sidladdning; mobil och surfplatta laddar
varken introfilmer eller desktopeffekter. Reduced motion, dold sida, Skip och
Escape, mediefel och watchdog lämnar sidan användbar.

## Bygga och prova

```sh
npm ci --ignore-scripts
npm run typecheck
npm run build
```

`npm test` kör SSR-, routing-, inloggnings- och uppspelningsprov; bygget kör
dem före `next build --webpack`, som också typkontrollerar. Versionerna står i
[versionsmatrisen](../../START-HERE.md#köra-och-testa); `.npmrc` kopierar
`packages/server-transport` in i trädet. Integrationsproven mot talservicen och spelmotorn är
`test/speech/generated/platform-native-websocket.mjs` och `test/speech/moving/platform-moving-speech.mjs` i
reporoten. Talservicen har egen lockfil: kör `npm ci --ignore-scripts` i
[`apps/speech`](../speech/package.json).

Next.js 16 skiljer sig från äldre Next-versioner; läs guiden i
`node_modules/next/dist/docs/` före ändringar i routing, serverkomponenter,
Next-API:er eller `next.config.mjs`. Där är `agentRules: false` satt, så
`next dev` skriver ingen egen `AGENTS.md` i appen.

`node_modules/`, `.next/`, `runtime-ui/` och spelresurserna som
`tools/prepare-platform-ui.mjs` skriver i `public/` genereras och är
Git-ignorerade. Ändra spelkällan i `services/game/public` och den delade
presentationen i `packages/presentation`.

Preview har egna Vercel-, Render-, Neon- och Blob-resurser enligt
[START-HERE: Identiteter](../../START-HERE.md#identiteter). Syntetiska spelprov
körs i preview med egen databas och hostname.
