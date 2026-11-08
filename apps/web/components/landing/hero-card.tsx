"use client"

import { useEffect, useRef } from "react"
import { useFantasyMode } from "./fantasy-mode"
import { CasinoCardFace } from "./casino-card"

const FANTASY_VIDEO = "/videos/fantasy-card.mp4"
const FACE = "absolute inset-0 overflow-hidden rounded-[2rem] ring-1 ring-off/15 [backface-visibility:hidden] [-webkit-backface-visibility:hidden]"
const TILT = {
  transform: "translate3d(calc(var(--mx, 0) * 6px), calc(var(--my, 0) * 6px), 0) rotateX(calc(var(--my, 0) * -2.5deg)) rotateY(calc(var(--mx, 0) * 3.5deg))",
}
const SHINE = {
  background: "radial-gradient(circle at calc(50% + var(--mx, 0) * 40%) calc(50% + var(--my, 0) * 40%), rgba(255,255,255,0.14), transparent 55%)",
}

// The card stays on the dealer. Pointing at "Scout Gaming" in the menu turns it to Scout Fantasy for as long as the
// pointer or focus is there, so that face is a silent preview: it has no controls of its own and no link. The card
// itself links to the lobby, so assistive technology always reads the dealer face and the fantasy face stays hidden.
export function HeroCard() {
  const { fantasy } = useFantasyMode()
  const fantasyRef = useRef<HTMLVideoElement>(null)

  useEffect(() => {
    const video = fantasyRef.current
    if (video && !video.hasAttribute("src")) video.src = FANTASY_VIDEO
    return () => {
      if (!video) return
      video.pause()
      video.removeAttribute("src")
      video.load()
    }
  }, [])

  // Only the visible face plays, from the start each time it is turned up.
  useEffect(() => {
    const video = fantasyRef.current
    if (!video) return
    if (fantasy) video.play().catch(() => {})
    else {
      video.pause()
      video.currentTime = 0
    }
  }, [fantasy])

  return (
    <div className="relative shrink-0 [perspective:1600px]">
      <div aria-hidden="true" className="hero-glow absolute -inset-16 rounded-full" />
      <div className="relative [transform-style:preserve-3d] will-change-transform" style={TILT}>
        <a href="/lobby" aria-label="Möt din dealer. Öppna lobbyn"
          className="block rounded-[2rem] [transform-style:preserve-3d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-lime">
          <div className={`relative aspect-[33/52] w-[min(330px,calc(100vw-3rem))] transition-transform duration-[900ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] [transform-style:preserve-3d] md:h-[720px] md:w-[440px] ${fantasy ? "[transform:rotateY(180deg)]" : "[transform:rotateY(0deg)]"}`}>
            <div className={FACE}>
              <CasinoCardFace />
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 mix-blend-soft-light" style={SHINE} />
            </div>
            <div className={`${FACE} [transform:rotateY(180deg)]`} aria-hidden="true">
              <video ref={fantasyRef} src={FANTASY_VIDEO} poster="/images/fantasy-card-poster.jpg"
                muted playsInline preload="metadata"
                className="absolute inset-0 h-full w-full object-cover" />
              <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-ink via-ink/70 to-transparent" />
              <div className="absolute inset-x-0 top-0 flex justify-end p-6">
                <span className="rounded-sm bg-lime px-2 py-1 font-mono text-[10px] font-bold tracking-widest text-ink uppercase">Scout Fantasy</span>
              </div>
              <div className="absolute inset-x-0 bottom-0 p-6">
                <p className="font-mono text-[10px] tracking-[0.25em] text-lime uppercase">{"// Fantasy sports"}</p>
                <p className="text-3xl leading-tight font-semibold text-off">Daily fantasy<br />för din sportsbook.</p>
              </div>
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 mix-blend-soft-light" style={SHINE} />
            </div>
          </div>
        </a>
      </div>
    </div>
  )
}
