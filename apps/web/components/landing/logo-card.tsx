import Link from "next/link"
import type { ReactNode } from "react"

// Webbens ordmärke som ett liggande spelkort (packages/ui/motion.css, .sg-flip): vid hover och
// tangentbordsfokus vänds texten till kortets baksida, ett ess med scout-märket. Baksidan är
// aria-hidden, så länkens namn är detsamma som utan kortet. Delas av den stilla sidan och
// skrivbordsvarianten (LogoLaser), så att märket ser likadant ut före och efter effekterna laddats.
export function LogoCard({ children }: { children: ReactNode }) {
  return (
    <Link
      href="/"
      aria-label="Scout Gaming Group, startsida"
      className="sg-flip-host rounded-sm text-xl font-semibold tracking-tight text-off focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-lime"
    >
      <span className="sg-flip sg-flip--wide">
        <span className="sg-flip__card">
          <span className="sg-flip__face">{children}</span>
          <span className="sg-flip__back sg-card-back sg-card-back--wide" aria-hidden="true">
            <span className="sg-card-back__index">A<span className="sg-card-back__suit">♠</span></span>
            <svg className="sg-card-back__pip" viewBox="0 0 100 100" focusable="false">
              <path d="M8 22 V8 H22" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="square" />
              <path d="M78 8 H92 V22" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="square" />
              <path d="M92 78 V92 H78" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="square" />
              <path d="M22 92 H8 V78" fill="none" stroke="currentColor" strokeWidth="8" strokeLinecap="square" />
              <path d="M68 36 C68 28, 60 24, 50 24 C40 24, 32 28, 32 36 C32 50, 68 50, 68 64 C68 72, 60 76, 50 76 C40 76, 32 72, 32 64" fill="none" stroke="currentColor" strokeWidth="9.5" strokeLinecap="square" />
            </svg>
            <span className="sg-card-back__index sg-card-back__index--end">A<span className="sg-card-back__suit">♠</span></span>
          </span>
        </span>
      </span>
    </Link>
  )
}
