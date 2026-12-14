import { after, NextResponse, type NextRequest } from "next/server";
import { workAdditions, workerKeyMatches } from "@/lib/snowGlobe/additions";

// Wakes the Snow Globe's worker (see lib/snowGlobe/additions): answers at
// once, then works through the queued additions in the background, for as
// long as this function may run. Called by the app itself — after an
// upload into a globe's inbox, or a Try again — with a key only the server
// knows, so it's left open by the proxy rather than behind a sign-in.
export const maxDuration = 300;

export async function POST(request: NextRequest) {
  if (!workerKeyMatches(request.headers.get("x-worker-key"))) {
    return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  }
  const deadline = Date.now() + (maxDuration - 15) * 1000;
  after(() => workAdditions(deadline, request.nextUrl.origin));
  return NextResponse.json({ ok: true }, { status: 202 });
}
