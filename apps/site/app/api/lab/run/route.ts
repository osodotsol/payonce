import { startRun } from "@/lib/lab/handle";

export const dynamic = "force-dynamic";
/** Seconds. The most that Vercel's free plan allows; a run stops itself well before. */
export const maxDuration = 300;
export const POST = (request: Request) => startRun(request, { env: process.env });
