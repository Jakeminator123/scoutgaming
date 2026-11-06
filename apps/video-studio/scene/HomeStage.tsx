'use client';
// Startsidans hjälte: en riktig scen i helbild, med dealern levande i live-läge, och en rad affischer som byter
// scen. Hela sidans ljus följer scenen. Bara bildscener här: 3D-rummet är för tungt för en startsida.
import { useEffect, useMemo, useState } from 'react';
import type { MediaIndex } from '../lib/coordinates/types.mjs';
import { skapaUrl } from '../lib/base-path.mjs';
import { interactiveState } from './clock.mjs';
import { activeDealerFit } from './geometry.mjs';
import { Ambient, Logo, SiteNav } from './chrome';
import { backgroundImage, ScenePoster } from './ScenePoster';
import { StudioScene } from './StudioScene';
import type { Parts, StudioSceneDoc } from './model';
import styles from '../app/home.module.css';

export type HomeScene = { scene: StudioSceneDoc; parts: Parts };
/** Scenens namn utan tekniska parenteser. */
const title = (scene: StudioSceneDoc) => (scene.label ?? scene.id).split(' (')[0];
const NO_EVENTS: never[] = [];

export function HomeStage({ scenes, index, web }: { scenes: HomeScene[]; index: MediaIndex | null; web: boolean }) {
  const [active, setActive] = useState(0);
  const [reduced, setReduced] = useState(false);
  useEffect(() => { const q = window.matchMedia('(prefers-reduced-motion: reduce)'); const sync = () => setReduced(q.matches); sync(); q.addEventListener('change', sync); return () => q.removeEventListener('change', sync); }, []);
  const current = scenes[active] ?? null, scene = current?.scene ?? null;
  const interactive = useMemo(() => interactiveState(scene?.interactive), [scene]);
  const fit = scene ? activeDealerFit(scene.dealerFit, 'desktop', scene.table, scene.dealer ?? null) : null;
  const open = scene ? skapaUrl(`/scen?scene=${encodeURIComponent(scene.id)}`) : skapaUrl('/scen');
  return <section className={styles.hero} aria-labelledby="start-titel">
    <Ambient src={current ? backgroundImage(current.parts.background, index) : null} />
    {current && scene && <div className={styles.stage} aria-hidden="true" inert>
      <div className={styles.frame}>
        <StudioScene {...current.parts} layout="desktop" tableFront={scene.tableFront ?? false} mode="live" timeMs={0} schedule={NO_EVENTS} interactive={interactive} dealerFit={fit} paused={reduced} />
      </div>
    </div>}
    <div className={styles.shade} aria-hidden="true" />
    <header className={styles.top}><Logo /><SiteNav web={web} /></header>
    <div className={styles.copy}>
      {scene && <p className={styles.kicker}><span className="vs-tally" aria-hidden="true" />Live i scenen · {title(scene)}</p>}
      <h1 id="start-titel" className={styles.title}>Dealer<br />Studio</h1>
      <p className={styles.lead}>Sätt dealern vid bordet, klipp sekvensen och spela in hela scenen som video.</p>
      <div className={styles.actions}>
        <a className={styles.primary} href={open}>{scene ? 'Öppna scenen' : 'Öppna studion'}<span aria-hidden="true">→</span></a>
        <a className={styles.ghost} href={skapaUrl('/katalog')}>Katalogen</a>
      </div>
    </div>
    {scenes.length > 1 && <ul className={styles.reel} aria-label="Scener">
      {scenes.map((item, i) => <li key={item.scene.id}>
        <button type="button" className={styles.poster} aria-pressed={i === active} aria-label={`Visa ${title(item.scene)}`} onClick={() => setActive(i)}>
          <span className={styles.posterImage}><ScenePoster scene={item.scene} parts={item.parts} index={index} /></span>
          <span className={styles.posterTitle}>{title(item.scene)}</span>
        </button>
      </li>)}
    </ul>}
  </section>;
}
