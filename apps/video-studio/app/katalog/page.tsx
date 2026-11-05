// /katalog: dealers och miljöpaket ur koordinatfilerna (Catalog.dc.html). Bara det som finns visas:
// inga filter, ingen inloggning och inga köpknappar (R3). Priser är [PRIS] tills de är bestämda.
import type { Metadata } from 'next';
import { listAll } from '../../lib/coordinates/store.mjs';
import { skapaUrl } from '../../lib/base-path.mjs';
import { runsOnVercel } from '../../lib/platform.mjs';
import { readMediaIndex } from '../../lib/coordinates/media.mjs';
import type { BackgroundDoc, ChairDoc, DealerDoc, MediaIndex, TableDoc } from '../../lib/coordinates/types.mjs';
import { slotById, slotForFilename } from '../../lib/clipmap/slots.mjs';
import { activeDealerFit } from '../../scene/geometry.mjs';
import { docsOf, find, mediaStatus, type StudioSceneDoc } from '../../scene/model';
import { LobbyImage } from './lobby-image';
import styles from './katalog.module.css';

export const metadata: Metadata = { title: 'Katalog · Dealer Studio' };
export const dynamic = 'force-dynamic';

const LANGUAGE = { sv: 'svenska', en: 'engelska', es: 'spanska', no: 'norska', da: 'danska', fi: 'finska', de: 'tyska', fr: 'franska', ko: 'koreanska', pt: 'portugisiska' } as const;
const mediaUrl = (path: string) => skapaUrl(`/api/media/${path.split('/').map(encodeURIComponent).join('/')}`);

function dealerFacts(dealer: DealerDoc) {
  const clips = dealer.clips;
  const speech = clips.filter(clip => slotById(clip.slot)?.kind === 'speech');
  const spoken = speech.filter(clip => clip.hasAudio !== false);
  const languages = [...new Set(spoken.map(clip => slotForFilename(clip.path.split('/').pop() ?? '', { path: clip.path }).language).filter(Boolean))] as (keyof typeof LANGUAGE)[];
  const slots = new Set(clips.map(clip => clip.slot));
  const variants = new Set(clips.map(clip => clip.variant).filter(variant => typeof variant === 'string' && variant !== 'base'));
  const meta = [`${clips.length} klipp`, `${slots.size} fack`, spoken.length ? `${spoken.length} repliker med tal` : speech.length ? 'tyst gest i talfacken' : null,
    languages.length ? languages.map(code => LANGUAGE[code] ?? code).join(', ') : null].filter(Boolean).join(' · ');
  const tags = [
    clips.some(clip => clip.slot.startsWith('transition.scene/')) ? 'Entré och utgång' : null,
    variants.size ? `Varianter ${['i', 'v', 'iv'].filter(variant => variants.has(variant)).join('/')}` : null,
    clips.some(clip => clip.sourceFit) ? 'Klippassning' : null,
    (dealer as DealerDoc & { redoReference?: unknown }).redoReference ? 'VILA- och REDO-bild' : dealer.reference ? 'VILA-bild' : 'Referensbild saknas',
  ].filter(Boolean) as string[];
  return { meta, tags };
}

function backgroundKind(background: BackgroundDoc | null) {
  if (!background) return 'saknas';
  if (background.renderer === 'three') return '3D-rum';
  return Object.keys(background.anchors ?? {}).length ? '2,5D med klickytor' : 'foto';
}

function packageItems(scene: StudioSceneDoc, parts: { background: BackgroundDoc | null; table: TableDoc | null; chair: ChairDoc | null; dealer: DealerDoc | null }) {
  const { background, table, chair, dealer } = parts;
  const fitted = (['desktop', 'mobile'] as const).filter(layout => activeDealerFit(scene.dealerFit, layout, scene.table, scene.dealer ?? null));
  const seats = table ? `${table.layouts.desktop.anchors.seats.length} på dator, ${table.layouts.mobile.anchors.seats.length} på mobil` : 'inga';
  return [
    `Dealer: ${dealer?.label ?? scene.dealer ?? 'ingen'}${fitted.length ? ` · passad mot bordet (${fitted.map(l => (l === 'desktop' ? 'dator' : 'mobil')).join(', ')})` : ''}`,
    `Bakgrund: ${background?.label ?? scene.background} · ${backgroundKind(background)}`,
    `Bord: ${table?.label ?? scene.table}${table?.filmTemplate ? ' · bordsmall' : ''}`,
    `Stol: ${chair?.label ?? scene.chair ?? 'ingen'}`,
    `Kortplatser: ${seats}${table ? (table.filmTemplate ? ' · ur filmplanet' : ` · ${table.calibration?.status === 'uncalibrated' ? 'ej kalibrerade' : table.calibration?.status ?? ''}`) : ''}`,
    `Sekvens: ${scene.sequence?.length ?? 0} steg${scene.events?.auto && scene.events.ids.length ? ` · ${scene.events.ids.length} bakgrundshändelser` : ''}`,
  ];
}

const okImage = (index: MediaIndex | null, path: string | undefined) => (path && mediaStatus(index, path) === 'ok' ? mediaUrl(path) : null);

export default async function CatalogPage() {
  const [lists, index] = await Promise.all([listAll(), readMediaIndex()]);
  const dealers = docsOf(lists, 'dealer'), scenes = docsOf(lists, 'scene') as StudioSceneDoc[];
  const parts = (scene: StudioSceneDoc) => ({
    background: find(docsOf(lists, 'background'), scene.background), table: find(docsOf(lists, 'table'), scene.table),
    chair: find(docsOf(lists, 'chair'), scene.chair), dealer: find(dealers, scene.dealer),
  });
  const broken = (['dealer', 'scene'] as const).reduce((sum, kind) => sum + lists[kind].filter(item => !item.doc).length, 0);
  // Export och lobbybilder finns bara i den lokala studion (R3); på webben visas inga sådana länkar.
  const web = runsOnVercel(), canExport = !web;
  return <div className={styles.page}>
    <header className={styles.header}>
      <div className={styles.headerInner}>
        <a className={styles.logo} href={skapaUrl('/')}>Dealer Studio</a>
        <nav aria-label="Katalogen" className={styles.nav}>
          <a href="#dealers">Dealers</a><a href="#paket">Miljöpaket</a><a href="#sa-fungerar-det">Så fungerar det</a>
        </nav>
        <span className={styles.grow} />
        <a className={styles.secondary} href={skapaUrl('/scen')}>Öppna studion</a>
      </div>
    </header>

    <main>
      <section className={styles.hero} aria-labelledby="katalog-titel">
        <div className={styles.heroText}>
          <h1 id="katalog-titel">Dealers till ditt spelbord</h1>
          <p>Live-dealers med klipp, tal och bord, byggda i studion. Välj en dealer och en miljö och spela in bordet som video.</p>
          <div className={styles.heroActions}>
            <a className={styles.primary} href="#dealers">Se dealers</a>
            <a className={styles.secondary} href={skapaUrl('/scen')}>Bygg ett eget paket</a>
          </div>
        </div>
      </section>

      <section id="dealers" aria-label="Dealers" className={styles.section}>
        {dealers.length ? <ul className={styles.dealerGrid}>
          {dealers.map(dealer => {
            const name = dealer.label ?? dealer.id, facts = dealerFacts(dealer), scene = scenes.find(s => s.dealer === dealer.id);
            return <li key={dealer.id} className={styles.card}>
              <div className={styles.portraitBox}>
                <LobbyImage dealerId={dealer.id} name={name} available={!web} />
                <span className={styles.v3}>V3</span>
              </div>
              <div className={styles.cardBody}>
                <div className={styles.cardHead}><h2>{name}</h2><span className={styles.price}>[PRIS]</span></div>
                <p className={styles.meta}>{facts.meta}</p>
                <ul className={styles.tags} aria-label="Innehåll">{facts.tags.map(tag => <li key={tag}>{tag}</li>)}</ul>
                <p className={styles.small}><code>coordinates/dealers/{dealer.id}.json</code></p>
                {scene ? <a className={styles.secondary} href={skapaUrl(`/scen?scene=${encodeURIComponent(scene.id)}`)}>Öppna i studion</a>
                  : <p className={styles.small}>Ingen scen använder dealern än.</p>}
              </div>
            </li>;
          })}
        </ul> : <p className={styles.empty}>Inga dealers i coordinates/dealers.</p>}
      </section>

      <section id="paket" aria-labelledby="paket-titel" className={styles.band}>
        <div className={styles.section}>
          <h2 id="paket-titel" className={styles.sectionTitle}>Miljöpaket</h2>
          <p className={styles.lead}>Ett paket är en scen: dealer, bakgrund, bord, stol och kortplatser, ur coordinates/scenes.</p>
          {scenes.length ? <ul className={styles.packageGrid}>
            {scenes.map(scene => {
              const p = parts(scene), thumb = okImage(index, p.background?.renderer === 'image' ? p.background.media?.path : undefined);
              return <li key={scene.id} className={styles.package}>
                <div className={styles.packageThumb} aria-hidden="true">{thumb
                  // eslint-disable-next-line @next/next/no-img-element
                  ? <img src={thumb} alt="" loading="lazy" decoding="async" />
                  : <span>{p.background?.renderer === 'three' ? '3D-rum' : 'Ingen importerad bild'}</span>}</div>
                <div className={styles.cardHead}><h3>{scene.label ?? scene.id}</h3><span className={styles.price}>[PRIS]</span></div>
                <ul className={styles.items}>{packageItems(scene, p).map(item => <li key={item}>{item}</li>)}</ul>
                <div className={styles.packageActions}>
                  <a className={styles.secondary} href={skapaUrl(`/scen?scene=${encodeURIComponent(scene.id)}`)}>Öppna i studion</a>
                  {canExport && <a className={styles.secondary} href={skapaUrl(`/export?scene=${encodeURIComponent(scene.id)}`)}>Exportera video</a>}
                </div>
              </li>;
            })}
          </ul> : <p className={styles.empty}>Inga scener i coordinates/scenes.</p>}
          {broken > 0 && <p className={styles.small}>{broken} koordinatfiler kunde inte läsas och visas inte; se Översikten.</p>}
        </div>
      </section>

      <section id="sa-fungerar-det" aria-labelledby="sa-titel" className={styles.section}>
        <h2 id="sa-titel" className={styles.sectionTitle}>Så fungerar det</h2>
        <ol className={styles.steps}>
          <li><span className={styles.stepNo}>1</span><span className={styles.stepTitle}>Välj dealer</span><span>Se klippen, varianterna och poskedjan i studions tidslinje.</span></li>
          <li><span className={styles.stepNo}>2</span><span className={styles.stepTitle}>Välj miljö</span><span>Bakgrund, bord och stol. Kortplatserna följer med bordet.</span></li>
          <li><span className={styles.stepNo}>3</span><span className={styles.stepTitle}>Spela in</span><span>{web ? 'Den lokala studion spelar in scenen till video; på webben sparas koordinaterna. Publicering sker i Admin, inte här.' : 'Studion spelar in scenen till video i workspace/exports. Publicering sker i Admin, inte här.'}</span></li>
        </ol>
        <p className={styles.small}>Priser och villkor: [VILLKOR]</p>
      </section>
    </main>
  </div>;
}
