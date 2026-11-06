// /katalog: dealers och miljöpaket ur koordinatfilerna. Bara det som finns visas: inga filter, ingen
// inloggning, inga köpknappar och inga priser förrän de är bestämda (R3). Dealerna står nycklade och
// paketen visas som färdiga scener.
import type { Metadata } from 'next';
import { listAll } from '../../lib/coordinates/store.mjs';
import { skapaUrl } from '../../lib/base-path.mjs';
import { runsOnVercel } from '../../lib/platform.mjs';
import { readMediaIndex } from '../../lib/coordinates/media.mjs';
import type { BackgroundDoc, ChairDoc, DealerDoc, TableDoc } from '../../lib/coordinates/types.mjs';
import { slotById, slotForFilename } from '../../lib/clipmap/slots.mjs';
import { activeDealerFit } from '../../scene/geometry.mjs';
import { dealerStill, docsOf, find, type StudioSceneDoc } from '../../scene/model';
import { Ambient, SiteBar } from '../../scene/chrome';
import { DealerCutout } from '../../scene/Cutout';
import { ScenePoster } from '../../scene/ScenePoster';
import styles from './katalog.module.css';

export const metadata: Metadata = { title: 'Katalog · Dealer Studio' };
export const dynamic = 'force-dynamic';

const LANGUAGE = { sv: 'svenska', en: 'engelska', es: 'spanska', no: 'norska', da: 'danska', fi: 'finska', de: 'tyska', fr: 'franska', ko: 'koreanska', pt: 'portugisiska' } as const;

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
    (dealer as DealerDoc & { redoReference?: unknown }).redoReference ? 'VILA- och REDO-bild' : dealer.reference ? 'VILA-bild' : null,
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

export default async function CatalogPage() {
  const [lists, index] = await Promise.all([listAll(), readMediaIndex()]);
  const dealers = docsOf(lists, 'dealer'), scenes = docsOf(lists, 'scene') as StudioSceneDoc[];
  const parts = (scene: StudioSceneDoc) => ({
    background: find(docsOf(lists, 'background'), scene.background), table: find(docsOf(lists, 'table'), scene.table),
    chair: find(docsOf(lists, 'chair'), scene.chair), dealer: find(dealers, scene.dealer),
  });
  const broken = (['dealer', 'scene'] as const).reduce((sum, kind) => sum + lists[kind].filter(item => !item.doc).length, 0);
  // Serverexporten finns bara i den lokala studion (R3); på webben spelas scenen in i webbläsaren.
  const web = runsOnVercel();
  return <div className={styles.page}>
    <Ambient />
    <SiteBar current="katalog" web={web}><a className="vs-btn vs-btn-primary" href={skapaUrl('/scen')}>Öppna studion</a></SiteBar>

    <main>
      <section className={`${styles.wrap} ${styles.hero}`} aria-labelledby="katalog-titel">
        <h1 id="katalog-titel">Dealers till ditt spelbord</h1>
        <div>
          <p>Live-dealers med klipp, tal och bord, byggda i studion. Välj en dealer och en miljö och spela in bordet som video.</p>
          <nav aria-label="Katalogen" className={styles.anchors}><a href="#dealers">Dealers</a><a href="#paket">Miljöpaket</a><a href="#sa-fungerar-det">Så fungerar det</a></nav>
        </div>
      </section>

      <section id="dealers" aria-label="Dealers" className={`${styles.wrap} ${styles.section}`}>
        {dealers.length ? <ul className={styles.dealerGrid}>
          {dealers.map(dealer => {
            const [name, ...rest] = (dealer.label ?? dealer.id).split(' · '), facts = dealerFacts(dealer), scene = scenes.find(s => s.dealer === dealer.id);
            return <li key={dealer.id} className={styles.card}>
              <div className={styles.portraitBox}><DealerCutout name={name} still={dealerStill(dealer, index)} chroma={dealer.chroma} body={dealer.body} plane={dealer.plane} /></div>
              <div className={styles.cardBody}>
                <div><h2 className={styles.name}>{name}</h2>{rest.length > 0 && <span className={styles.sub}>{rest.join(' · ')}</span>}</div>
                <p className={styles.meta}>{facts.meta}</p>
                <ul className={styles.tags} aria-label="Innehåll">{facts.tags.map(tag => <li key={tag}>{tag}</li>)}</ul>
                {scene ? <a className={styles.open} href={skapaUrl(`/scen?scene=${encodeURIComponent(scene.id)}`)}>Öppna i studion<span aria-hidden="true">→</span></a>
                  : <p className={styles.small}>Ingen scen använder dealern än.</p>}
              </div>
            </li>;
          })}
        </ul> : <p className={styles.empty}>Inga dealers i coordinates/dealers.</p>}
      </section>

      <section id="paket" aria-labelledby="paket-titel" className={`${styles.wrap} ${styles.section}`}>
        <h2 id="paket-titel" className={styles.sectionTitle}>Miljöpaket</h2>
        <p className={styles.lead}>Ett paket är en scen: dealer, bakgrund, bord, stol och kortplatser.</p>
        {scenes.length ? <ul className={styles.packageGrid}>
          {scenes.map(scene => {
            const p = parts(scene);
            return <li key={scene.id} className={styles.package}>
              <div className={styles.packageThumb} aria-hidden="true"><ScenePoster scene={scene} parts={p} index={index} /></div>
              <h3>{(scene.label ?? scene.id).split(' (')[0]}</h3>
              <ul className={styles.items}>{packageItems(scene, p).map(item => <li key={item}>{item}</li>)}</ul>
              <div className={styles.packageActions}>
                <a className={styles.open} href={skapaUrl(`/scen?scene=${encodeURIComponent(scene.id)}`)}>Öppna i studion<span aria-hidden="true">→</span></a>
                <a className={styles.open} href={skapaUrl(`/export?scene=${encodeURIComponent(scene.id)}`)}>Exportera video<span aria-hidden="true">→</span></a>
              </div>
            </li>;
          })}
        </ul> : <p className={styles.empty}>Inga scener i coordinates/scenes.</p>}
        {broken > 0 && <p className={styles.small}>{broken} koordinatfiler kunde inte läsas och visas inte; se startsidan.</p>}
      </section>

      <section id="sa-fungerar-det" aria-labelledby="sa-titel" className={`${styles.wrap} ${styles.section}`}>
        <h2 id="sa-titel" className={styles.sectionTitle}>Så fungerar det</h2>
        <ol className={styles.steps}>
          <li><span className={styles.stepNo}>1</span><span className={styles.stepTitle}>Välj dealer</span><span>Se klippen, varianterna och poskedjan i studions tidslinje.</span></li>
          <li><span className={styles.stepNo}>2</span><span className={styles.stepTitle}>Välj miljö</span><span>Bakgrund, bord och stol. Kortplatserna följer med bordet.</span></li>
          <li><span className={styles.stepNo}>3</span><span className={styles.stepTitle}>Spela in</span><span>{web ? 'Studion spelar in scenen till video i webbläsaren. Publicering sker i Admin, inte här.' : 'Studion spelar in scenen till video i workspace/exports. Publicering sker i Admin, inte här.'}</span></li>
        </ol>
      </section>
    </main>
  </div>;
}
