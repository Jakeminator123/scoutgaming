'use client';
// Scenen som stillbild: bakgrund, stol, bord och dealerns utsnitt i scenens egen geometri och lagerordning
// (StudioScene), utan video och WebGL, så att många får plats på samma sida. 3D-rum har ingen bild här.
// Bilderna hämtas först när affischen närmar sig skärmen, så att scenen på sidan får nätet först.
import { useEffect, useId, useRef, useState } from 'react';
import type { BackgroundDoc, ChairDoc, DealerDoc, MediaIndex, TableDoc } from '../lib/coordinates/types.mjs';
import { activeDealerFit, backgroundLayout, chairRect, dealerPlacement, getTableGeometry, sceneDims, tableStripRect } from './geometry.mjs';
import { dealerStill, mediaStatus, type Parts, type StudioSceneDoc } from './model';
import { mediaUrl } from './barrier';
import { useCutout } from './Cutout';

const none = { body: { crownY: 0, handY: 1, waistY: 1, cropHeight: 1 }, plane: { width: 1, height: 1, fps: 24 }, chroma: { color: '', threshold: 0, softness: 1 } } as Pick<DealerDoc, 'body' | 'plane' | 'chroma'>;

function media(index: MediaIndex | null, ref?: { path?: string; sha256?: string } | null) {
  return ref?.path && mediaStatus(index, ref.path, ref.sha256) === 'ok' ? mediaUrl(ref.path, ref.sha256) : null;
}

/** Bakgrundens adress för scenens ljus, när den är en bild som finns. */
export const backgroundImage = (background: BackgroundDoc | null, index: MediaIndex | null) => (background?.renderer === 'image' ? media(index, background.media) : null);

function useSeen() {
  const ref = useRef<SVGSVGElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    if (seen || !ref.current) return;
    const observer = new IntersectionObserver(entries => { if (entries.some(entry => entry.isIntersecting)) setSeen(true); }, { rootMargin: '300px' });
    observer.observe(ref.current);
    return () => observer.disconnect();
  }, [seen]);
  return [ref, seen] as const;
}

export function ScenePoster({ scene, parts, index }: { scene: StudioSceneDoc; parts: Parts; index: MediaIndex | null }) {
  const id = useId().replaceAll(':', '');
  const [ref, seen] = useSeen();
  const { background, table, chair, dealer }: { background: BackgroundDoc | null; table: TableDoc | null; chair: ChairDoc | null; dealer: DealerDoc | null } = parts;
  const [W, H] = sceneDims('desktop');
  const geometry = table ? getTableGeometry(table, 'desktop') : null;
  const fit = activeDealerFit(scene.dealerFit, 'desktop', scene.table, scene.dealer ?? null);
  const place = dealer && table && geometry ? dealerPlacement(dealer, table, geometry, 'desktop', fit) : null;
  const { url: cutout } = useCutout({ still: seen && dealer ? dealerStill(dealer, index) : null, ...(dealer ?? none) }, 'plane');
  const bgUrl = seen ? backgroundImage(background, index) : null, bgRect = background ? backgroundLayout(background.frame, 'desktop') : null;
  const tableUrl = seen ? media(index, table?.media) : null, chairUrl = seen ? media(index, chair?.media) : null, chairBox = chair ? chairRect(chair, 'desktop') : null;
  const tableImage = (clip?: string) => tableUrl && geometry && <image href={tableUrl} x={geometry.rect[0]} y={geometry.rect[1]} width={geometry.rect[2]} height={geometry.rect[3]} preserveAspectRatio="none" clipPath={clip} />;
  const dealerImage = cutout && dealer && place && <image href={cutout} x={place.x} y={place.y} width={place.width} height={Math.min(dealer.body.cropHeight, dealer.plane.height) * place.s} preserveAspectRatio="none" />;
  const strip = dealer && place ? tableStripRect(place, dealer) : null;
  return <svg ref={ref} viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
    {bgUrl && bgRect && <image href={bgUrl} x={bgRect[0]} y={bgRect[1]} width={bgRect[2]} height={bgRect[3]} preserveAspectRatio="none" />}
    {chairUrl && chairBox && <image href={chairUrl} x={chairBox[0]} y={chairBox[1]} width={chairBox[2]} height={chairBox[3]} preserveAspectRatio="none" />}
    {scene.tableFront && dealerImage}
    {tableImage()}
    {!scene.tableFront && dealerImage}
    {!scene.tableFront && strip && dealerImage && <><defs><clipPath id={`${id}-waist`}><rect x={strip[0]} y={strip[1]} width={strip[2]} height={strip[3]} /></clipPath></defs>{tableImage(`url(#${id}-waist)`)}</>}
  </svg>;
}
