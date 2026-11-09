import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export function ScoutLogo({ className }: { className?: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-baseline font-sans font-semibold tracking-[-0.045em] text-off",
        className,
      )}
    >
      scout
      <span className="text-lime">/</span>
      gaming
    </span>
  );
}

/** Ordmärket som ett liggande spelkort (packages/ui/motion.css, .sg-flip): framsidan är märket, baksidan ett ess
 * med scout-märket. Föräldern (länken) är värd för hover och fokus med klassen sg-flip-host; baksidan är aria-hidden,
 * så länkens namn ändras inte. */
export function ScoutLogoCard({ children }: { children: ReactNode }) {
  return (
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
  );
}
