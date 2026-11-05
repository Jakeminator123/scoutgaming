export function clamp01(value: number): number;
export function smooth(value: number): number;
export function envelope(progress: number, attack?: number, release?: number): number;
export function legPose(cycle: number, side: number): { hip: number; knee: number; ankle: number; footHeight: number };
export function guestMotion(progress: number, peek: boolean, seed: number, index: number): { x: number; cycle: number; bob: number; turn: number; sway: number; moving: number };
