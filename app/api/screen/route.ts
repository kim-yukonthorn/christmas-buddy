import { getRevealStep, handle, rankedPlayers, revealedAt, REVEAL_LAST_STEP } from "@/lib/game";

export const dynamic = "force-dynamic";

// Public, no login: the big screen can run on any device. It only ever gets places that
// the admin has already announced, so opening the link early shows nobody's score.
export async function GET() {
  return handle(async () => {
    const step = await getRevealStep();
    const rows = step > 0 ? revealedAt(step, await rankedPlayers()) : [];
    return { step, lastStep: REVEAL_LAST_STEP, rows };
  });
}
