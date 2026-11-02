"use client"

import { useEffect, useRef, useState } from "react"
import { ArrowRight, RotateCcw, Volume2, VolumeX } from "lucide-react"
import { useFantasyMode } from "./fantasy-mode"
import { CasinoCardFace } from "./casino-card"

const FANTASY_VIDEO = "/videos/fantasy-card.mp4"
const CASINO_HOLD_MS = 12000
const END_CARD_MS = 4000
const FACE = "absolute inset-0 overflow-hidden rounded-[2rem] ring-1 ring-off/15 [backface-visibility:hidden] [-webkit-backface-visibility:hidden]"
const TILT = {
  transform: "translate3d(calc(var(--mx, 0) * 6px), calc(var(--my, 0) * 6px), 0) rotateX(calc(var(--my, 0) * -2.5deg)) rotateY(calc(var(--mx, 0) * 3.5deg))",
}
const SHINE = {
  background: "radial-gradient(circle at calc(50% + var(--mx, 0) * 40%) calc(50% + var(--my, 0) * 40%), rgba(255,255,255,0.14), transparent 55%)",
}
const CONTROL = "flex h-11 w-11 items-center justify-center rounded-full bg-ink/80 text-off ring-1 ring-off/20 backdrop-blur-sm hover:text-lime focus-visible:ring-2 focus-visible:ring-lime focus-visible:outline-none"

export function HeroCard() {
  const { fantasy, hover, auto, setAuto } = useFantasyMode()
  const fantasyRef = useRef<HTMLVideoElement>(null)
  const [muted, setMuted] = useState(true)
  const [ended, setEnded] = useState(false)
  const [pointerInside, setPointerInside] = useState(false)
  const [focusInside, setFocusInside] = useState(false)
  const interacting = pointerInside || focusInside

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

  // The still casino face owns no player or sound controls. Only visible fantasy plays.
  useEffect(() => {
    const video = fantasyRef.current
    if (fantasy && !ended) video?.play().catch(() => {})
    else video?.pause()
  }, [fantasy, ended])

  // Navigation hover/focus takes precedence over the optional desktop cycle.
  useEffect(() => {
    if (interacting || hover !== null || (auto === "fantasy" && !ended)) return
    const timer = setTimeout(() => {
      if (auto === "casino") {
        if (fantasyRef.current) fantasyRef.current.currentTime = 0
        setEnded(false)
      }
      setAuto(auto === "casino" ? "fantasy" : "casino")
    }, auto === "casino" ? CASINO_HOLD_MS : END_CARD_MS)
    return () => clearTimeout(timer)
  }, [interacting, hover, auto, ended, setAuto])

  const toggleSound = () => {
    const video = fantasyRef.current
    if (!video || !fantasy) return
    const nextMuted = !muted
    setMuted(nextMuted)
    video.muted = nextMuted
    if (!nextMuted && !ended) video.play().catch(() => {})
  }
  const replay = () => {
    const video = fantasyRef.current
    if (!video || !fantasy) return
    video.currentTime = 0
    setEnded(false)
    video.play().catch(() => {})
  }

  return (
    <div className="relative shrink-0 [perspective:1600px]"
      onPointerEnter={() => setPointerInside(true)} onPointerLeave={() => setPointerInside(false)}
      onFocusCapture={() => setFocusInside(true)}
      onBlurCapture={event => { if (!event.currentTarget.contains(event.relatedTarget)) setFocusInside(false) }}>
      <div aria-hidden="true" className="hero-glow absolute -inset-16 rounded-full" />
      <div className="relative [transform-style:preserve-3d] will-change-transform" style={TILT}>
        <a href={fantasy ? "https://scoutgaminggroup.com/" : "/lobby"}
          aria-label={fantasy ? "Besök Scout Gaming Group" : "Välj bolag, spelrum och dealer"}
          className="block rounded-[2rem] [transform-style:preserve-3d] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-lime">
          <div className={`relative aspect-[33/52] w-[min(330px,calc(100vw-3rem))] transition-transform duration-[900ms] ease-[cubic-bezier(0.2,0.8,0.2,1)] [transform-style:preserve-3d] md:h-[720px] md:w-[440px] ${fantasy ? "[transform:rotateY(180deg)]" : "[transform:rotateY(0deg)]"}`}>
            <div className={FACE} aria-hidden={fantasy}>
              <CasinoCardFace />
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 mix-blend-soft-light" style={SHINE} />
            </div>
            <div className={`${FACE} [transform:rotateY(180deg)]`} aria-hidden={!fantasy}>
              <video ref={fantasyRef} src={FANTASY_VIDEO} poster="/images/fantasy-card-poster.jpg"
                muted playsInline preload="metadata" onEnded={() => setEnded(true)}
                aria-label="Scout Fantasy: fans på arenan, spelare i realtid och odds i mobilen"
                className="absolute inset-0 h-full w-full object-cover" />
              <div aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-ink via-ink/70 to-transparent" />
              <div className="absolute inset-x-0 top-0 flex justify-end p-6">
                <span className="rounded-sm bg-lime px-2 py-1 font-mono text-[10px] font-bold tracking-widest text-ink uppercase">Scout Fantasy</span>
              </div>
              <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-3 p-6">
                <div>
                  <p className="font-mono text-[10px] tracking-[0.25em] text-lime uppercase">{"// Fantasy sports"}</p>
                  <p className="text-3xl leading-tight font-semibold text-off">Daily fantasy<br />för din sportsbook.</p>
                </div>
                <span className="flex shrink-0 items-center gap-1 rounded-full bg-lime px-4 py-2 text-xs font-bold tracking-wider text-ink uppercase">
                  Läs mer <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </span>
              </div>
              {ended && <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-ink p-6">
                <p className="text-4xl font-semibold tracking-tight text-off">scout<span className="text-lime">/</span>gaming</p>
                <p className="text-center font-mono text-[10px] tracking-[0.25em] text-off/50 uppercase">Spot the play. Power the platform.</p>
              </div>}
              <div aria-hidden="true" className="pointer-events-none absolute inset-0 mix-blend-soft-light" style={SHINE} />
            </div>
          </div>
        </a>
        {fantasy && <div className="absolute top-6 left-6 flex gap-2">
          <button type="button" onClick={toggleSound} aria-label={muted ? "Sätt på ljudet i videon" : "Stäng av ljudet i videon"}
            aria-pressed={!muted} className={CONTROL}>
            {muted ? <VolumeX className="h-4 w-4" aria-hidden="true" /> : <Volume2 className="h-4 w-4" aria-hidden="true" />}
          </button>
          <button type="button" onClick={replay} aria-label="Spela videon igen" className={CONTROL}>
            <RotateCcw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>}
      </div>
    </div>
  )
}
