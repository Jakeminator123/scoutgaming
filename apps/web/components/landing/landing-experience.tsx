"use client"

import Link from "next/link"
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react"
import { observeDecorativeMotion } from "@/lib/decorative-motion"
import { CasinoCardFace } from "./casino-card"

type Effects = typeof import("./desktop-effects")
const DesktopContext = createContext<Effects | null>(null)

// The server and every mobile/touch client get the complete, still landing page.
// Importing effects only after the capability check also avoids downloading their JS.
export function LandingExperience({ children }: { children: ReactNode }) {
  const root = useRef<HTMLDivElement>(null)
  const [effects, setEffects] = useState<Effects | null>(null)

  useEffect(() => {
    if (!root.current) return
    let revision = 0
    const stop = observeDecorativeMotion(root.current, enabled => {
      const current = ++revision
      if (!enabled) {
        setEffects(null)
        return
      }
      import("./desktop-effects").then(module => {
        // A resize, pagehide or unmount can happen while the chunk is in flight.
        if (current === revision) setEffects(module)
      }).catch(() => { /* Optional decoration must never block the working page. */ })
    })
    return () => { revision++; stop() }
  }, [])

  return (
    <DesktopContext.Provider value={effects}>
      <div ref={root} data-landing-motion={effects ? "desktop" : "static"}>
        {children}
      </div>
    </DesktopContext.Provider>
  )
}

export function LandingEffects() {
  const effects = useContext(DesktopContext)
  return effects ? <effects.DesktopEffects /> : null
}

export function LandingLogo() {
  const effects = useContext(DesktopContext)
  return effects ? <effects.LogoLaser /> : (
    <Link href="/" aria-label="Scout Gaming Group, startsida" className="text-xl font-semibold tracking-tight text-off">
      scout<span className="text-lime">/</span>gaming
    </Link>
  )
}

export function LandingHero() {
  const effects = useContext(DesktopContext)
  return effects ? <effects.HeroCard /> : (
    <a href="/lobby" aria-label="Välj bolag, spelrum och dealer"
      className="relative block aspect-[33/52] w-full max-w-sm overflow-hidden rounded-[2rem] border border-off/20 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-lime">
      <CasinoCardFace />
    </a>
  )
}
