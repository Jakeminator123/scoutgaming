# Partnerportalen (nivå 2)

Bolagets egen yta på `/partner/<bolag>`, renderad av Next (inte Admin-SPA:n), så att
servern fattar 403-beslutet innan något skickas. Mappen är redan flyttad från `kevin-bo`; färgerna använder de gemensamma
`--sg-*`-tokensen. Egna vyer och UI-adaptrar finns fortfarande. Samordna dem
med [Admin-klienten](../../client/README.md#ui-tema-och-kontrakt) när ett konkret
beteende förenklas; den äldre konverteringsplanen är ersatt av denna guide och
[aktuell körplan](../../../../docs/plans/organisation/KORPLAN-v2.md).

Kedjan: `app/partner/[[...path]]/page.tsx` → `components/workspace-surface-page.tsx`
→ `packages/navigation/workspace-surfaces.mjs` (`PARTNER_VIEWS`, Kevins gamla
adresser omdirigeras) → `lib/partner-data.mjs` (läser snapshoten och nekar en vy
rollen saknar enligt `PARTNER_VIEW_PERMISSIONS`) → `partner-operator-workspace.jsx`.

Menyn (`packages/navigation/partner-navigation.mjs`) följer Johns nivå 2-skiss: Översikt ·
Spelbord · Dealers · Spelare · Rapporter (id `reports`) · Team · Integration · Hjälp och
kontakt. Varje menyval kräver behörigheten i `PARTNER_VIEW_PERMISSIONS`; Dealers kräver
`presentations.read`, samma rätt som ger snapshoten dess `assignment`. Spelbordets flik med
bakgrund och bordsgrafik heter Materialval (id `utseende` för bokmärken).

Johns regler gäller varje vy: högst en primär lime-knapp (`.btn.primary`, dialoger räknas
för sig), chips, flikar och segment 40 px höga (`.seg`, `.tabs`, även i redigerarens
CSS-modul), klickytor minst 40 px på pekskärm, fokusring i `--sg-mark` (lime i sidomenyn),
inga attrapper och bara ärliga tomlägen. Statusmärken (`Badge`, klassen `.chip`) är inga
kontroller och behåller sin lilla höjd.

- `partner-operator-workspace.jsx`: skalets innehåll (menyval, tilldelning, roll, 403-kort) och
  vyväxlingen; navigering, rumsval och utkastvakt (`partner-navigation-guard.mjs`). En länk till
  Hjälp och kontakt med frågeparametern `?begar=<slag>` (`requestKindOf`; till exempel
  `?begar=dealer` från Begär annan dealer) öppnar vyn med den förfrågan vald.
- `partner-copy.mjs`: orden (TERMINOLOGI), menyn per behörighet, rollorden, preferenser.
- `partner-workspace-context.mjs`: validerar snapshoten mot fel bolag och fixturer.
- `partner-workspace.tsx`: bolagslistan på `/partner`, i samma skal och sidmall som bolagsvyn
  (`PortalShell`, `Page` och `PreferencesMenu` i `components/portal/`).
- `partner-login.tsx` och `partner-session-actions.tsx`: inloggning och sessionsknappar med
  sina lokala CSS-moduler.
- `partner-team-loader.mjs`: kopplar teamvyn till det behörighetskontrollerade
  team-API:t och de delade utseende- och journaladaptrarna.
- `views/`: `overview.jsx`, `rooms.jsx` (spelborden i en lista och det valda spelbordets kort,
  `components/table-card.tsx`, samma kort som i Admin; Bolagets standard öppnar
  `components/partner-appearance.tsx` med bolagets förval, panel och marker och historiken i flikar),
  `dealers.jsx` (läsvy över tilldelade dealers och spelborden de står vid),
  `players.jsx` (tomläge till steg F), `reports.jsx` (Rapporter: aggregat ur `lib/partner-game-readout.mjs`),
  `team.jsx`, `integration.jsx`, `help.jsx` och sifferhjälpare i `report-figures.mjs`.

Layoutdelarna ligger i `components/portal/`, så att nya Admin-sidor kan använda dem:

- `portal-shell.tsx`: `PortalShell` (rot, `.shell`, sidomeny med brand, menyval som vanliga `<a href>`,
  fot och `main`) och `PortalUser` (kontoraden i foten). Bara presentation; historik, lämna-vakt, sök
  och preferenser ligger hos anroparen och kommer in via props.
- `ui.tsx`: primitiverna med samma namn och props som Admins kit (`Card`, `Badge`, `Row`, `Rows`,
  `Empty`, `KV`, `Note`, `Stat`, `ActionMenu`, `ConfirmDialog`, `TechnicalDetails`), sidmallen
  `Page` med `PageEyebrow` (bolagets namn, i listan Partnerportalen) och `PreferencesMenu`.
- `charts.tsx`: diagrammen (`Bars`, `TrendChart`), så att bolagslistan inte laddar recharts.
- `portal.css`: alla stilar, fästa under `.partner-portal`; färgerna är `--sg-*` ur
  `packages/ui/tokens.css`, och de få egna namnen (diagram, mjuk lime, skugga) heter också `--sg-*`.
  Typsnittet är `--sg-font-body` (`--sg-next-body`, annars Inter) och `--sg-font-mono`.

Den gemensamma redigeraren (`components/partner-appearance*`) och journalen
(`components/partner-journal-loader.mjs`) ligger utanför mappen eftersom Admin också använder dem.

Prov: `apps/admin/test/operators/partner-*.test.mjs`, `apps/admin/test/access/partner-*.test.mjs`
och `apps/admin/test/navigation/workspace-surface*.test.mjs` (JSX-vyerna laddas via
`test/fixtures/jsx-require.mjs`); de ligger kvar i `apps/admin/test/`,
där `.githooks/pre-commit-full` och `tools/precommit-checks.mjs` hittar dem.
