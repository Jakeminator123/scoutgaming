import {handleAiMotionLoopRequest} from '@/lib/ai-motion-loop.mjs';

// start submits and returns; collect reads the task once and, when done,
// downloads, measures and registers the clip within this deadline.
export const runtime = 'nodejs';
export const maxDuration = 300;

export async function GET(request: Request) { return handleAiMotionLoopRequest(request); }
export async function POST(request: Request) { return handleAiMotionLoopRequest(request); }
