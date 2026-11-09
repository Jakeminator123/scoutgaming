"use client"

import { useCallback, useEffect, useRef } from "react"
import { LogoCard } from "./logo-card"

const WORM = 160
const FLIGHT_MS = 1150
const ON_LOAD_MS = 700

/**
 * The logo with a lime "laser worm" that shoots up from the hero's lower left and lands in the
 * slash, once when the page is revealed. Hover and focus belong to the card flip (LogoCard), which
 * turns the slash away; a laser landing on the hidden slash would collide with it, so it no longer
 * fires on hover or focus.
 */
export function LogoLaser() {
  const slashRef = useRef<HTMLSpanElement>(null)
  const svgRef = useRef<SVGSVGElement>(null)
  const glowRef = useRef<SVGPathElement>(null)
  const coreRef = useRef<SVGPathElement>(null)
  const flyingRef = useRef(false)
  const firedOnLoadRef = useRef(false)

  const fire = useCallback(() => {
    const slash = slashRef.current
    const svg = svgRef.current
    const paths = [glowRef.current, coreRef.current]
    if (!slash || !svg || flyingRef.current || paths.some((p) => !p)) return
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return
    // The card is turned (or turning) under the pointer or focus: its slash is hidden.
    if (slash.closest(".sg-flip-host")?.matches(":hover, :focus-within")) return

    const vw = window.innerWidth
    const vh = window.innerHeight
    const box = slash.getBoundingClientRect()
    const endX = box.left + box.width / 2
    const endY = box.top + box.height / 2
    const startX = vw * 0.04
    const startY = vh * 0.92
    const d = `M${startX} ${startY} C${vw * 0.34} ${vh * 0.78} ${endX + vw * 0.22} ${endY + vh * 0.42} ${endX} ${endY}`

    flyingRef.current = true
    svg.setAttribute("viewBox", `0 0 ${vw} ${vh}`)
    svg.style.opacity = "1"
    const timing: KeyframeAnimationOptions = { duration: FLIGHT_MS, easing: "cubic-bezier(0.55, 0, 0.25, 1)", fill: "forwards" }
    const flights = (paths as SVGPathElement[]).map((path) => {
      path.setAttribute("d", d)
      return path.animate([{ strokeDashoffset: WORM }, { strokeDashoffset: -1000 }], timing)
    })
    flights[0].finished
      .catch(() => undefined)
      .then(() => {
        svg.style.opacity = "0"
        for (const flight of flights) flight.cancel()
        flyingRef.current = false
      })

    slash.animate(
      [
        { transform: "scale(1)", textShadow: "0 0 0 transparent", color: "var(--scout-lime)" },
        { transform: "scale(1.35)", textShadow: "0 0 10px var(--scout-lime), 0 0 26px var(--scout-lime)", color: "#f7ffd6", offset: 0.35 },
        { transform: "scale(1)", textShadow: "0 0 6px var(--scout-lime)", color: "var(--scout-lime)" },
      ],
      { duration: 700, delay: FLIGHT_MS * 0.82, easing: "ease-out" },
    )
  }, [])

  useEffect(() => {
    if (firedOnLoadRef.current) return
    const timer = setTimeout(
      () => {
        firedOnLoadRef.current = true
        fire()
      },
      ON_LOAD_MS,
    )
    return () => clearTimeout(timer)
  }, [fire])

  return (
    <>
      <LogoCard>
        scout
        <span ref={slashRef} className="inline-block text-lime">
          /
        </span>
        gaming
      </LogoCard>
      <svg
        ref={svgRef}
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 z-40 h-full w-full opacity-0"
        preserveAspectRatio="none"
      >
        <defs>
          <filter id="logo-laser-blur" x="-20%" y="-20%" width="140%" height="140%">
            <feGaussianBlur stdDeviation="4" />
          </filter>
        </defs>
        <path
          ref={glowRef}
          pathLength={1000}
          fill="none"
          stroke="var(--scout-lime)"
          strokeOpacity={0.7}
          strokeWidth={9}
          strokeLinecap="round"
          strokeDasharray={`${WORM} 2000`}
          strokeDashoffset={WORM}
          filter="url(#logo-laser-blur)"
        />
        <path
          ref={coreRef}
          pathLength={1000}
          fill="none"
          stroke="#f2ffb0"
          strokeWidth={2.2}
          strokeLinecap="round"
          strokeDasharray={`${WORM} 2000`}
          strokeDashoffset={WORM}
        />
      </svg>
    </>
  )
}
