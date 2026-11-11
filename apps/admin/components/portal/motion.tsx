'use client';

// Portalens rörelse med paketet motion: uppräknade siffror, kortlyft, glidningen när Partnerportalen byter vy och
// palettens markering. Diskret och snabbt. Första målningen (sidan och korten som glider in vid en sidladdning) är CSS i
// motion.css, så att servern ritar färdigt innehåll och inget väntar på skriptet. prefers-reduced-motion stänger av allt,
// och en svag enhet (sparat data, eller pekskärm med lite minne eller få kärnor) får den enkla bilden: inga rörelser alls.
// Servern och den första klientrenderingen räknar alltid med den enkla bilden, så att hydreringen ritar samma sak.
import React from 'react';
import { animate, motion, useInView } from 'motion/react';
import './motion.css';

type Navigator = globalThis.Navigator & { deviceMemory?: number; connection?: { saveData?: boolean } };

/** Sant när rörelsen ska vara av: reducerad rörelse, sparat data eller en svag pekskärmsenhet. Ren funktion för proven. */
export function liteMotion(win: (Window & typeof globalThis) | undefined = typeof window === 'undefined' ? undefined : window): boolean {
  if (!win) return true;
  const media = (query: string) => { try { return win.matchMedia(query).matches; } catch { return false; } };
  if (media('(prefers-reduced-motion: reduce)')) return true;
  const nav = win.navigator as Navigator;
  if (nav.connection?.saveData) return true;
  const weak = (nav.deviceMemory !== undefined && nav.deviceMemory <= 4) || (nav.hardwareConcurrency !== undefined && nav.hardwareConcurrency <= 4);
  return media('(pointer: coarse)') && weak;
}

/** liteMotion som hook: sant på servern och i hydreringen, sedan enhetens svar (och nytt svar när rörelseinställningen ändras). */
export function useLiteMotion() {
  const [lite, setLite] = React.useState(true);
  React.useEffect(() => {
    const update = () => setLite(liteMotion());
    update();
    const query = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    query?.addEventListener?.('change', update);
    return () => query?.removeEventListener?.('change', update);
  }, []);
  return lite;
}

const EASE = [0.22, 0.61, 0.36, 1] as const;

/** Heltal med svenskt tusentalsavstånd, samma på servern och i webbläsaren (Intl kan skilja mellan dem). */
export const formatWhole = (value: number) => String(Math.round(value)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/**
 * Ett tal som räknar upp från noll när rutan syns första gången. Servern ritar det färdiga talet; uppräkningen skriver
 * bara textens innehåll (ingen omrendering) och lämnar alltid det färdiga talet kvar. Skärmläsare får talet direkt.
 */
export function CountUp({ value, duration = 0.9 }: { value: number; duration?: number }) {
  const ref = React.useRef<HTMLSpanElement>(null);
  const seen = useInView(ref, { once: true });
  const lite = useLiteMotion();
  const done = React.useRef(false);
  React.useEffect(() => {
    const node = ref.current;
    if (!node || lite || !seen || done.current || !Number.isFinite(value) || value <= 0) return;
    done.current = true;
    const controls = animate(0, value, { duration, ease: EASE, onUpdate: latest => { node.textContent = formatWhole(latest); } });
    return () => { controls.stop(); node.textContent = formatWhole(value); };
  }, [lite, seen, value, duration]);
  return <span className="sg-count"><span ref={ref} aria-hidden="true">{formatWhole(value)}</span><span className="sr-only">{formatWhole(value)}</span></span>;
}

/**
 * Ett kort som lyfts mjukt under pekaren (fjäder) och trycks ned vid klick. På pekskärm, med reducerad rörelse och på
 * svaga enheter står det still; elementet är detsamma i alla lägen, så inget barn monteras om.
 */
export function Lift({ className, children, style }: { className?: string; children: React.ReactNode; style?: React.CSSProperties }) {
  const lite = useLiteMotion();
  return <motion.div className={className} style={style} whileHover={lite ? undefined : { y: -4 }} whileTap={lite ? undefined : { scale: 0.985 }}
    transition={{ type: 'spring', stiffness: 420, damping: 30, mass: 0.6 }}>{children}</motion.div>;
}

/**
 * Glidningen när innehållet byts utan sidladdning (Partnerportalens vyer): `pageKey` byts, elementet tonar och glider in.
 * Inget monteras om (spelbordets utkast ligger kvar), och den första nyckeln animeras inte här: den gör CSS.
 */
export function usePageMotion(pageKey: string | undefined) {
  const ref = React.useRef<HTMLElement>(null);
  const previous = React.useRef(pageKey);
  const lite = useLiteMotion();
  React.useEffect(() => {
    const node = ref.current;
    if (previous.current === pageKey) return;
    previous.current = pageKey;
    if (!node || lite) return;
    const controls = animate(node, { opacity: [0, 1], transform: ['translateY(8px)', 'translateY(0px)'] }, { duration: 0.26, ease: EASE });
    // Ingen kvarvarande transform: den skulle göra elementet till ram för fasta lager inuti.
    void controls.then(() => { node.style.transform = ''; node.style.opacity = ''; });
    return () => { controls.stop(); node.style.transform = ''; node.style.opacity = ''; };
  }, [pageKey, lite]);
  return ref;
}

export { motion };
