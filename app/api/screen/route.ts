import { db, must } from "@/lib/supabase";
import { getPhase, getRevealStep, handle, HttpError, rankedPlayers, revealedAt, REVEAL_LAST_STEP } from "@/lib/game";
import type { Phase } from "@/lib/types";

export const dynamic = "force-dynamic";

// Public, no login: the big screen can run on any device. Results show, and the screen can
// step through them itself, only once the admin has moved the game to the reveal phase.
// Even then it only ever gets places that have already been announced.
const OPEN: Phase[] = ["reveal", "event"];

export async function GET() {
  return handle(async () => {
    const [phase, step] = await Promise.all([getPhase(), getRevealStep()]);
    const open = OPEN.includes(phase);
    const rows = open && step > 0 ? revealedAt(step, await rankedPlayers()) : [];
    return { step: open ? step : 0, lastStep: REVEAL_LAST_STEP, canControl: open, rows };
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    if (!OPEN.includes(await getPhase())) throw new HttpError(403, "ยังไม่ถึงช่วงเฉลย");
    const b = (await req.json().catch(() => ({}))) as { step?: unknown };
    const step = Number(b.step);
    if (!Number.isInteger(step) || step < 0 || step > REVEAL_LAST_STEP) throw new HttpError(400, "สเตปไม่ถูกต้อง");
    must(await db().from("game_state").update({ reveal_step: step, updated_at: new Date().toISOString() }).eq("id", 1));
    return { ok: true };
  });
}
