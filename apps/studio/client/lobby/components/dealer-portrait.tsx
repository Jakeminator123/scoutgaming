"use client";

import Image from "next/image";
import { useState, type CSSProperties, type PointerEvent, type ReactNode } from "react";
import type { Portrait } from "@/lib/dealer-portraits.mjs";
import { usePortraitVideo } from "@/hooks/use-portrait-video";
import { cn } from "@/lib/utils";
import { DEALER_KEY_FILTER_ID } from "@/components/dealer-key-filter";

type DealerPortraitProps = {
  dealer: Portrait;
  /** Environment painted in behind the dealer when hovered, selected or forced. */
  backdrop: string;
  sizes: string;
  /** Idle clips repeat 45 s after completion, even when the parent is blurred/locked. */
  idle?: boolean;
  /** Hover/focus (via a parent `group`) paints the backdrop and brings colour. */
  interactive?: boolean;
  /** Keep the backdrop painted regardless of hover. */
  painted?: boolean;
  /** Keep the portrait in colour regardless of hover. */
  colored?: boolean;
  /** Play a clip shortly after mounting (used by the detail dialog). */
  playOnMount?: boolean;
  live?: boolean;
  className?: string;
  priority?: boolean;
  alt?: string;
  /** The still failed to load: the caller shows the name placeholder instead of a broken picture. */
  onImageError?: () => void;
  children?: ReactNode;
};

export function DealerPortrait({
  dealer,
  backdrop,
  sizes,
  idle = true,
  interactive = true,
  painted = false,
  colored = false,
  playOnMount = false,
  live = false,
  className,
  priority,
  alt = "",
  onImageError,
  children,
}: DealerPortraitProps) {
  const { rootRef, videoRef, clip, playing, finish, hover, leave, onPlaying } = usePortraitVideo({
    clips: dealer.clips, idle, interactive, playOnMount,
  });
  const [origin, setOrigin] = useState({ x: 50, y: 50 });

  const handlePointerEnter = (event: PointerEvent<HTMLDivElement>) => {
    if (!interactive) return;
    const rect = event.currentTarget.getBoundingClientRect();
    setOrigin({
      x: ((event.clientX - rect.left) / rect.width) * 100,
      y: ((event.clientY - rect.top) / rect.height) * 100,
    });
    if (event.pointerType === "mouse") hover();
  };

  const style = {
    "--x": `${origin.x}%`,
    "--y": `${origin.y}%`,
  } as CSSProperties;

  return (
    <div
      ref={rootRef}
      style={style}
      onPointerEnter={handlePointerEnter}
      onPointerLeave={leave}
      onFocus={hover}
      onBlur={leave}
      className={cn("relative overflow-hidden bg-ink", className)}
    >
      <Image src={backdrop} alt="" fill sizes={sizes} className="object-cover" />
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 bg-ink/40"
      />

      {/* The white studio sheet; wiped away from the cursor to paint the environment in */}
      <div
        aria-hidden
        className={cn(
          "absolute inset-0 bg-[#f6f5f1] transition-[clip-path] duration-700 ease-out motion-reduce:transition-none",
          "[clip-path:circle(150%_at_var(--x)_var(--y))]",
          interactive &&
            "group-hover:[clip-path:circle(0%_at_var(--x)_var(--y))] group-focus-visible:[clip-path:circle(0%_at_var(--x)_var(--y))]",
          painted && "[clip-path:circle(0%_at_var(--x)_var(--y))]",
        )}
      />

      <div
        className={cn(
          "absolute inset-0 transition-[filter,transform] duration-500 motion-reduce:transition-none",
          colored ? "grayscale-0" : "grayscale",
          interactive && "group-hover:scale-[1.03] group-hover:grayscale-0 group-focus-visible:grayscale-0",
        )}
      >
        {/* Oversized by 4px so the edge choke in the filter never opens a seam along the frame */}
        <div className="absolute -inset-1" style={{ filter: `url(#${DEALER_KEY_FILTER_ID})` }}>
          <Image
            src={dealer.image}
            alt={alt}
            fill
            sizes={sizes}
            priority={priority}
            onError={onImageError}
            className={cn("object-cover", playing ? "opacity-0 transition-opacity delay-200 duration-150" : "opacity-100")}
          />
          {clip && (
            <video
              key={clip}
              ref={videoRef}
              tabIndex={-1}
              src={clip}
              muted
              playsInline
              preload="metadata"
              poster={dealer.image}
              onPlaying={onPlaying}
              onEnded={finish}
              onError={finish}
              aria-hidden
              className={cn(
                "absolute inset-0 h-full w-full object-cover transition-opacity duration-300",
                playing ? "opacity-100" : "opacity-0",
              )}
            />
          )}
        </div>
      </div>

      {children}

      {live && (
        <span className="absolute bottom-3 right-3 inline-flex items-center gap-1.5 rounded-full bg-ink/70 px-2 py-1 font-mono text-[9px] uppercase tracking-[0.2em] text-lime backdrop-blur-sm">
          <span className="h-1.5 w-1.5 rounded-full bg-lime animate-pulse-dot" aria-hidden />
          Live
        </span>
      )}
    </div>
  );
}

/** Honest stand-in when the published catalog has no picture for this dealer: the dealer's own name, never
 * another dealer's portrait. On a card the name is also the card title; `showName` is for the detail dialog. */
export function DealerPlaceholder({ name, showName = false, className }: {
  name: string; showName?: boolean; className?: string;
}) {
  return (
    <div
      role={showName ? "img" : undefined}
      aria-label={showName ? `${name}, ingen lobbybild` : undefined}
      aria-hidden={showName ? undefined : true}
      className={cn("relative flex items-center justify-center overflow-hidden bg-secondary", className)}
      style={{ backgroundImage: "radial-gradient(ellipse at 30% 10%, #b49a5633, transparent 70%)" }}
    >
      <span className="absolute inset-5 rounded-full border border-brass/20" />
      {/* On a card the name and status cover the bottom edge, so the content sits above them. */}
      <span className={cn("relative flex max-w-full flex-col items-center gap-2 px-4 text-center", !showName && "pb-16")}>
        <span className="font-serif text-7xl leading-none text-brass md:text-8xl">{Array.from(name)[0]?.toLocaleUpperCase("sv")}</span>
        {showName && <span className="display break-words text-2xl text-off">{name}</span>}
        {/* muted-foreground on secondary is above 4.5:1 in the lobby palette */}
        <span className="font-mono text-[11px] uppercase tracking-[0.14em] text-muted-foreground">Ingen lobbybild</span>
      </span>
    </div>
  );
}
